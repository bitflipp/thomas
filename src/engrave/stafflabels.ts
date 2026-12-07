// Staff labels: the instrument names printed left of the first staves of a system, in full before the
// first system (which is indented to make room) and abbreviated before the others. The room they take
// is part of the page layout (`leftRooms`, used by `engrave`); `drawStaffLabels` draws them when a
// system is finalized, after the staff distances are known. The brace's geometry (`braceGeometry`,
// `BRACE_RIGHT`) lives here too, since a label over a braced group ends at the brace's tip; `finalize.ts`
// draws the brace with the same numbers.

import type { PageSetup, Score, StaffDef } from '../model.ts';
import { groupStaffIndices } from '../model.ts';
import { loadSmufl } from '../smufl.ts';

import type { SysCtx } from './draw.ts';
import type { Prim } from './scene.ts';
import { oid } from './scene.ts';
import { STAFF_HEIGHT } from './staffgap.ts';
import { textWidth } from './textmetrics.ts';

const sm = loadSmufl();

/** The right edge of a brace glyph, in staff spaces left of the barline. */
export const BRACE_RIGHT = -0.35;

/** The scale of a brace glyph spanning `height` staff spaces: its width follows the height up to a maximum. */
export function braceGeometry(height: number): { sx: number; sy: number } {
  const b = sm.bbox('brace');
  const sy = height / (b.y1 - b.y0);
  return { sx: Math.min(3.2, 0.75 * sy), sy };
}

/** The x of the tip of the brace over `height` staff spaces: its leftmost point. */
function braceTip(height: number): number {
  const b = sm.bbox('brace');
  return BRACE_RIGHT - (b.x1 - b.x0) * braceGeometry(height).sx;
}

/** Width of the brace area left of the systems, with and without a braced staff group. */
const BRACE_ROOM = 2.4;

const NO_BRACE_ROOM = 0.8;

/** Free space between a label and what is left of the staff (brace or bracket), in staff spaces. */
const LABEL_GAP = 1;

/** The font size of a label in staff spaces when the page does not say. */
const DEFAULT_LABEL_SIZE = 2;

type LabelMode = NonNullable<PageSetup['labelsFirst']>;

/** The text a staff shows in `mode` (undefined: nothing). */
function labelText(s: StaffDef, mode: LabelMode | undefined): string | undefined {
  const t = mode === 'full' ? s.name : mode === 'abbr' ? s.abbr : undefined;
  return t || undefined;
}

/** The space left of the staves taken by the brace area, by the labels of the first system and by those of the others. */
export interface LeftRooms {
  brace: number;
  first: number;
  later: number;
}

/** The width of the widest label in `mode`, with the gap to the brace; 0 when there is none. */
function roomFor(score: Score, mode: LabelMode | undefined): number {
  const size = score.page.labelSize ?? DEFAULT_LABEL_SIZE;
  let w = 0;
  for (const s of score.staves) {
    const t = labelText(s, mode);
    if (t) w = Math.max(w, textWidth(t, size));
  }
  return w ? w + LABEL_GAP : 0;
}

/** The rooms left of the staves of `score`. */
export function leftRooms(score: Score): LeftRooms {
  const brace = score.groups.some((g) => g.kind === 'brace') ? BRACE_ROOM : NO_BRACE_ROOM;
  return { brace, first: roomFor(score, score.page.labelsFirst), later: roomFor(score, score.page.labelsLater) };
}

/**
 * Where the label of staff `s` sits: `y` is its vertical middle, `x` its right edge. The middle is that of its group
 * when it opens a group in which no other staff has a label (a name over a braced pair), else that of the staff
 * itself. A label centered on a braced group ends at the tip of the brace (whose width follows the group's height),
 * any other one at the edge of the brace area.
 */
function labelPlace(ctx: SysCtx, s: number, mode: LabelMode): { y: number; x: number } {
  const { score } = ctx.prep;
  const edge = -leftRooms(score).brace - LABEL_GAP;
  for (const g of score.groups) {
    const idx = groupStaffIndices(score, g);
    if (idx[0] !== s || idx.length < 2) continue;
    if (idx.slice(1).some((i) => labelText(score.staves[i], mode))) continue;
    const y0 = ctx.staffY[s];
    const y1 = ctx.staffY[idx[idx.length - 1]] + STAFF_HEIGHT;
    return { y: (y0 + y1) / 2, x: g.kind === 'brace' ? braceTip(y1 - y0) - LABEL_GAP : edge };
  }
  return { y: ctx.staffY[s] + STAFF_HEIGHT / 2, x: edge };
}

/** Draws the labels of a system, right-aligned left of the brace area. */
export function drawStaffLabels(P: Prim[], ctx: SysCtx): void {
  const { score } = ctx.prep;
  const mode = ctx.index === 0 ? score.page.labelsFirst : score.page.labelsLater;
  if (!mode) return;
  const size = score.page.labelSize ?? DEFAULT_LABEL_SIZE;
  score.staves.forEach((st, s) => {
    const text = labelText(st, mode);
    if (!text) return;
    const at = labelPlace(ctx, s, mode);
    const y = at.y + size * 0.265; // The baseline sits a little over a quarter of the size below the middle.
    P.push({ t: 'text', x: at.x, y, s: text, size, anchor: 'end', k: 'stafflabel', o: oid({}) });
  });
}
