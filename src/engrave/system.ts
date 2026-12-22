// The top level of the engraver: `engrave` runs the whole pipeline.
//
// Prepare the score, space every measure, choose the systems (`planSystems`), justify and draw each
// system's notes, run the spanners over all systems, then finalize each system (staff distances from the
// skylines, staff lines, clefs, barlines, brace) and paginate.

import type { Score, TimeSig } from '../model.ts';

import { must } from '../util.ts';
import type { SysCtx } from './draw.ts';
import type { FinalizedSystem, MeasureNumbering } from './finalize.ts';
import { finalizeSystem } from './finalize.ts';
import { justifySystem } from './justify.ts';
import type { SysPlan } from './linebreak.ts';
import { planSystems } from './linebreak.ts';
import { absorbedSpacing, findMultiRuns, multiRestSpacing } from './multirest.ts';
import type { Layout, PlacedSystem } from './paginate.ts';
import { paginate } from './paginate.ts';
import type { MeasureEntry, Prepared, PrepCache } from './prep.ts';
import { prepare } from './prep.ts';
import type { Page, Prim } from './scene.ts';
import { courtesyTime } from './signatures.ts';
import type { MeasureSpacing } from './spacing.ts';
import { spaceMeasure } from './spacing.ts';
import { drawNotesAndSpanners } from './staffgap.ts';
import { leftRooms } from './stafflabels.ts';

export type { Layout, MeasureGeom, SystemGeom } from './paginate.ts';
export { clefGlyph } from './signatures.ts';

/** What a caller of `engrave` can choose. */
export interface EngraveOptions {
  /** Honor the score's `breakBefore` flags (default true). */
  respectBreaks?: boolean;
  /** Spread the systems of full pages over the page height (default true). */
  justifyVertical?: boolean;
  /** Justify the last system however short it is (editors want room to click in). */
  fillLast?: boolean;
  /** Default 'system': the first measure of every system but the first. */
  measureNumbers?: 'system' | 'all' | 'none';
  warn?: (m: string) => void;
  /** Results of the previous run (see `createEngraveCache`): only what an edit touched is computed again. */
  cache?: EngraveCache;
  /** Editor aid: draw hidden rests as ghosts (`Prim.ghost`) that can be selected; a renderer for output leaves them out. */
  ghostRests?: boolean;
}

/** The part of the previous run that the next one may reuse. Make one with `createEngraveCache` and pass it to every `engrave` of the same document. */
interface EngraveCache {
  prep: PrepCache;
  /** Per system of the previous run: what it was made from and the drawing context holding the result. */
  systems: CachedSystem[];
  /** The parts of the score every system depends on; when one changes nothing is reused. */
  scoreKey: unknown[];
}

/** What a system looked like just before it was finalized, and the result of that: if the next run arrives at the same, the result is still good. */
interface FinalSnapshot {
  key: string;
  /** Copies of the primitives added after the notes (spanners, marks): finalizing moves some of them. */
  post: Prim[][];
  extents: { top: number; bottom: number }[];
  done: FinalizedSystem;
}

interface CachedSystem {
  final?: FinalSnapshot;
  ctx: SysCtx;
  last: boolean;
  width: number;
  fillLast: boolean;
  entries: MeasureEntry[];
}

/** An empty cache for incremental engraving. */
export function createEngraveCache(): EngraveCache {
  return { prep: { entries: [], nextId: 0 }, systems: [], scoreKey: [] };
}

/** Whether two primitives have identical fields (a shallow comparison, with arrays compared element by element). */
function primEqual(a: Prim, b: Prim): boolean {
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  for (const k in x) {
    const u = x[k];
    const v = y[k];
    if (u === v) continue;
    if (!(Array.isArray(u) && Array.isArray(v) && u.length === v.length && u.every((q, i) => q === v[i]))) return false;
  }
  for (const k in y) if (!(k in x)) return false;
  return true;
}

/** Is the system, with its spanners and marks added, the same as when `snap` was taken? Only meaningful for a system whose notes were kept. */
function sameAsSnapshot(ctx: SysCtx, snap: FinalSnapshot, key: string): boolean {
  if (snap.key !== key) return false;
  const base = must(ctx.base);
  for (let s = 0; s < ctx.prims.length; s++) {
    const old = snap.post[s];
    const now = ctx.prims[s];
    if (now.length - base.prims[s] !== old.length) return false;
    for (let i = 0; i < old.length; i++) if (!primEqual(now[base.prims[s] + i], old[i])) return false;
    const e = ctx.sky[s].extent();
    if (e.top !== snap.extents[s].top || e.bottom !== snap.extents[s].bottom) return false;
  }
  return true;
}

/**
 * Can the system drawn before as `c` be used again for `plan`? Same measures made from the same inputs at the same width,
 * announcing the same time change at its end (`courtesy`, which depends on the measure after it).
 */
function reusable(
  c: CachedSystem,
  plan: SysPlan,
  entries: MeasureEntry[],
  width: number,
  fillLast: boolean,
  courtesy: TimeSig | undefined,
): boolean {
  const { ctx } = c;
  if (ctx.a !== plan.a || ctx.b !== plan.b || c.last !== plan.last || c.width !== width || c.fillLast !== fillLast)
    return false;
  if (ctx.courtesy?.beats !== courtesy?.beats || ctx.courtesy?.beatType !== courtesy?.beatType) return false;
  if (ctx.widened || !ctx.base) return false;
  for (let mi = plan.a; mi <= plan.b; mi++) if (c.entries[mi - plan.a] !== entries[mi]) return false;
  return true;
}

/** The result of engraving: pages of primitives plus the layout geometry. */
export interface Engraved {
  pages: Page[];
  systems: number;
  staffSpace: number;
  layout: Layout;
  /** The systems' primitives as placed on the pages (also found in `pages`), for caching work per system (see `buildHitIndex`). */
  placed: PlacedSystem[];
}

/**
 * The spacing of every measure, in its two variants (normal and first in a system), with the runs of multi-measure rests
 * folded into their first measure when the page asks for them (which sets `prep.multi` and `prep.absorbed`).
 */
function spaceMeasures(prep: Prepared, forcedBreaks: Set<number>): [MeasureSpacing[], MeasureSpacing[]] {
  /**
   * Both variants of a measure's spacing are made together (they write onto the same records), and kept with its cache entry.
   */
  const spacing = (mi: number): [MeasureSpacing, MeasureSpacing] => {
    const e = prep.entries?.[mi];
    if (!e) {
      const sp = spaceMeasure(prep, mi);
      return [sp, sp];
    }
    if (!(e.spN && e.spF)) e.spN = e.spF = spaceMeasure(prep, mi);
    return [e.spN, e.spF];
  };
  const spacings = prep.score.measures.map((_, mi) => spacing(mi));
  if (prep.score.page.multiRests) {
    const runs = findMultiRuns(prep, forcedBreaks);
    prep.multi = runs.len;
    prep.absorbed = runs.absorbed;
    // The run's spacing is made new every time: the cache entries keep the spacing of the measures on their own.
    for (const [start, n] of runs.len) {
      const last = spacings[start + n - 1][0];
      spacings[start] = [multiRestSpacing(spacings[start][0], n, last), multiRestSpacing(spacings[start][1], n, last)];
      for (let mi = start + 1; mi < start + n; mi++)
        spacings[mi] = [absorbedSpacing(spacings[mi][0]), absorbedSpacing(spacings[mi][1])];
    }
  }
  return [spacings.map((s) => s[0]), spacings.map((s) => s[1])];
}

/**
 * Finalizes the systems (staff distances, staff lines, signatures, barlines). A system kept from the last run that
 * compares equal to its snapshot takes over the finished result; `finals` are the snapshots for the next run.
 */
function finalizeSystems(
  systems: SysCtx[],
  kept: Set<SysCtx>,
  numbering: MeasureNumbering,
  cache: EngraveCache | undefined,
): { done: FinalizedSystem[]; finals: (FinalSnapshot | undefined)[] } {
  const oldFinal = new Map<SysCtx, FinalSnapshot | undefined>(cache?.systems.map((c) => [c.ctx, c.final]));
  const finals: (FinalSnapshot | undefined)[] = [];
  const done: FinalizedSystem[] = systems.map((ctx, i) => {
    if (!cache) return finalizeSystem(ctx, numbering);
    const key = `${ctx.index}|${numbering}|${ctx.prep.score.measures.length}`;
    const old = kept.has(ctx) ? oldFinal.get(ctx) : undefined;
    if (old && sameAsSnapshot(ctx, old, key)) {
      finals[i] = old;
      return old.done;
    }
    const base = ctx.base;
    const post = ctx.prims.map((p, s) => p.slice(base?.prims[s] ?? 0).map((q) => ({ ...q })));
    const extents = ctx.sky.map((k) => k.extent());
    const d = finalizeSystem(ctx, numbering);
    finals[i] = { key, post, extents, done: d };
    return d;
  });
  return { done, finals };
}

/** Engraves the whole score. Vertical sizes are only known after the spanners are placed, so the staff distances come last. */
export function engrave(score: Score, opts: EngraveOptions = {}): Engraved {
  const respectBreaks = opts.respectBreaks ?? true;
  const cache = opts.cache;
  const prep = prepare(score, cache?.prep);
  prep.ghostRests = opts.ghostRests;
  const S = score.page.staffSpace;
  const rooms = leftRooms(score);
  const lineWidth = (score.page.width - 2 * score.page.margin) / S - rooms.brace - rooms.later;
  // The first system is indented (or, with shorter labels than the others, pulled out) by the difference of the label rooms.
  const indent = rooms.first - rooms.later;
  const widthOf = (plan: SysPlan) => (plan.a === 0 ? lineWidth - indent : lineWidth);

  const forcedBreaks = new Set<number>();
  if (respectBreaks)
    score.measures.forEach((m, mi) => {
      if (m.breakBefore) forcedBreaks.add(mi);
    });
  const [spacingNormal, spacingFirstInSystem] = spaceMeasures(prep, forcedBreaks);
  const plans = planSystems(prep, spacingNormal, spacingFirstInSystem, lineWidth, forcedBreaks, indent);

  const warn = opts.warn ?? (() => undefined);
  const justifyOpts = { fillLast: opts.fillLast, warn };
  const fillLast = opts.fillLast ?? false;
  const scoreKey = [score.page, score.groups, score.staves, !!opts.ghostRests];
  if (cache?.scoreKey.some((x, i) => x !== scoreKey[i])) cache.systems = [];
  const kept = new Set<SysCtx>();
  const systems: SysCtx[] = plans.map((plan, index) => {
    const old = cache?.systems.find((c) => c.ctx.a === plan.a);
    if (old && prep.entries && reusable(old, plan, prep.entries, widthOf(plan), fillLast, courtesyTime(prep, plan.b))) {
      const ctx = old.ctx;
      ctx.prep = prep;
      ctx.index = index;
      if (ctx.overflow) warn(`system ${index + 1}: content exceeds width ${widthOf(plan).toFixed(1)}`);
      kept.add(ctx);
      return ctx;
    }
    return justifySystem(prep, plan, index, spacingNormal, spacingFirstInSystem, widthOf(plan), justifyOpts);
  });
  drawNotesAndSpanners(systems, kept);

  const numbering: MeasureNumbering = opts.measureNumbers ?? 'system';
  const { done, finals } = finalizeSystems(systems, kept, numbering, cache);
  if (cache && prep.entries) {
    const entries = prep.entries;
    cache.scoreKey = scoreKey;
    cache.systems = systems.map((ctx, i) => ({
      final: finals[i],
      ctx,
      last: plans[i].last,
      width: widthOf(plans[i]),
      fillLast,
      entries: entries.slice(ctx.a, ctx.b + 1),
    }));
  }
  const { pages, layout, placed } = paginate(score, systems, done, {
    respectBreaks,
    justifyVertical: opts.justifyVertical ?? true,
    braceRoom: rooms.brace + rooms.later,
    firstIndent: indent,
  });
  return { pages, systems: systems.length, staffSpace: S, layout, placed };
}
