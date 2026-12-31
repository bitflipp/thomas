// Superfluous accidentals: a printed accidental without which the note would read the same (a "courtesy" accidental).
//
// Which accidentals are printed, and which of them change nothing, is decided by the engraver (`assignAccidentals`
// in `engrave/prep.ts`), so this only collects what `prepare` marks. Nothing here draws or edits anything; the
// editor shows the accidentals found as a layer (`ui/layers.ts`) and `thomas check --accidentals` lists them.

import type { EvAddr } from '../editor/addr.ts';
import { indexScore } from '../editor/addr.ts';
import type { HeadL } from '../engrave/prep.ts';
import { prepare } from '../engrave/prep.ts';
import type { Pitch, Score } from '../model.ts';
import { must } from '../util.ts';

/** A printed accidental that changes nothing. */
interface SuperfluousAccidental {
  /** The measure and the tick in it of the note. */
  mi: number;
  tick: number;
  /** The address of the note. */
  ev: EvAddr;
  /** The index of the grace note in front of it that has the accidental; absent: the note itself. */
  gi?: number;
  /** The index of the head in its chord. */
  pi: number;
  pitch: Pitch;
}

/** The superfluous accidentals of the score, in score order. */
export function findSuperfluousAccidentals(score: Score): SuperfluousAccidental[] {
  const index = indexScore(score);
  const out: SuperfluousAccidental[] = [];
  prepare(score).measures.forEach((row, mi) => {
    for (const e of row.flatMap((r) => r.evs).sort((a, b) => a.start - b.start)) {
      const add = (heads: HeadL[], gi?: number) =>
        heads.forEach((h, pi) => {
          if (!h.acc?.superfluous) return;
          const ev = must(index.ev.get(e.ev));
          out.push({ mi, tick: e.start, ev, ...(gi === undefined ? {} : { gi }), pi, pitch: h.pitch });
        });
      e.graces?.forEach((g, gi) => {
        add(g.heads, gi);
      });
      add(e.heads);
    }
  });
  return out;
}
