// Rests that hide the meter: rests that are correct in length but hard to read, because they do not stand for one
// unit of the metrical hierarchy (a half rest on beats 2 and 3 of 4/4).
//
// Nothing here draws or edits anything; the editor shows the rests found as a layer (`ui/layers.ts`) and
// `thomas check --rests` lists them.

import type { EvAddr } from '../editor/addr.ts';
import type { Score, TimedEvent, TimeSig, TupletGroup } from '../model.ts';
import { flattenVoice, lengthOf, measureTicks, timeAt } from '../model.ts';

/** A rest that does not stand for a unit of the meter. */
interface UnclearRest {
  /** The measure and the tick in it where the rest starts. */
  mi: number;
  tick: number;
  /** The address of the rest. */
  ev: EvAddr;
}

/** How a span of `n` equal units divides, level by level: in halves where it can (4 = 2 x 2, 6 = 2 x 3). */
function divisions(n: number): number[] {
  if (n < 2) return [];
  return n > 2 && n % 2 === 0 ? [2, ...divisions(n / 2)] : [n];
}

/**
 * Whether the span [a, b) is exactly one node of the tree that divides [0, len) into `parts[0]` equal parts, each of
 * those into `parts[1]`, and so on, in halves once `parts` is used up.
 */
function isUnit(a: number, b: number, len: number, parts: number[]): boolean {
  let from = 0;
  let size = len;
  for (let level = 0; ; level++) {
    if (a === from && b === from + size) return true;
    const n = parts[level] ?? 2;
    size /= n;
    from += Math.floor((a - from) / size) * size;
    // A span that is longer than the part it starts in, or runs into the next one, is no node.
    if (b > from + size) return false;
  }
}

/** The length of a full bar of `ts` and how it divides: groups of beats, then the three parts of a compound beat. */
function barTree(ts: TimeSig): { len: number; parts: number[] } {
  const compound = ts.beats % 3 === 0 && ts.beats > 3;
  const parts = compound ? [...divisions(ts.beats / 3), 3] : divisions(ts.beats);
  return { len: measureTicks(ts), parts };
}

/**
 * Whether a rest inside the tuplet `t` is one unit of it. A tuplet has a meter of its own, its `actual` units, in
 * which positions are written ticks.
 */
function isTupletUnit(rest: TimedEvent, t: TupletGroup, voice: TimedEvent[]): boolean {
  const inside = voice.filter((e) => e.tuplets.includes(t));
  const depth = rest.tuplets.indexOf(t) + 1;
  const scale = rest.tm.slice(0, depth).reduce((f, r) => (f * r.actual) / r.normal, 1);
  const written = (ticks: number) => Math.round(ticks * scale);
  const from = written(rest.start - inside[0].start);
  const total = written(inside.reduce((sum, e) => sum + e.ticks, 0));
  return isUnit(from, from + written(rest.ticks), total, divisions(t.actual));
}

/**
 * The printed rests of the score that are no unit of the meter (or of their tuplet), in score order. A rest that
 * fills its measure is always clear, and hidden rests are not looked at.
 */
export function findUnclearRests(score: Score): UnclearRest[] {
  const out: UnclearRest[] = [];
  score.measures.forEach((m, mi) => {
    const { len, parts } = barTree(timeAt(score, mi));
    const own = lengthOf(score, mi);
    // A pickup is the end of a bar; every other short measure is the start of one.
    const offset = mi === 0 && own < len ? len - own : 0;
    for (const st of score.staves) {
      for (const v of m.staves[st.id].voices) {
        const flat = flattenVoice(v);
        for (const te of flat) {
          if (te.ev.kind !== 'rest' || te.ev.style !== 'normal') continue;
          if (te.start === 0 && te.ticks === own) continue;
          const tuplet = te.tuplets.at(-1);
          const a = offset + te.start;
          const clear = tuplet ? isTupletUnit(te, tuplet, flat) : isUnit(a, a + te.ticks, Math.max(len, own), parts);
          if (!clear) out.push({ mi, tick: te.start, ev: { mi, staff: st.id, voice: v.id, idx: te.index } });
        }
      }
    }
  });
  return out.sort((a, b) => a.mi - b.mi || a.tick - b.tick);
}
