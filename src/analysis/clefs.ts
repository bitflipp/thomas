// Redundant clef changes: a clef mark that sets the clef already in force on its staff.
//
// The clef in force is the staff's initial clef, then each change in turn. Nothing here draws or edits anything; the
// editor shows the marks found as a layer (`ui/layers.ts`) and `thomas check --clefs` lists them.

import type { MarkAddr } from '../editor/addr.ts';
import { indexScore } from '../editor/addr.ts';
import type { Clef, Score } from '../model.ts';
import { marksOf } from '../model.ts';
import { must } from '../util.ts';

/** A clef change that repeats the clef in force. */
export interface RedundantClef {
  /** The measure and the tick in it of the change. */
  mi: number;
  tick: number;
  /** The index of the staff in `score.staves`. */
  staff: number;
  clef: Clef;
  /** The address of the mark. */
  mark: MarkAddr;
}

/** Whether two clefs are the same sign, line and octave shift. */
function sameClef(a: Clef, b: Clef): boolean {
  return a.sign === b.sign && a.line === b.line && (a.octave ?? 0) === (b.octave ?? 0);
}

/** The clef changes of the score that repeat the clef in force, in score order. */
export function findRedundantClefs(score: Score): RedundantClef[] {
  const index = indexScore(score);
  const now = score.staves.map((st) => st.clef);
  const out: RedundantClef[] = [];
  score.measures.forEach((m, mi) => {
    score.staves.forEach((st, s) => {
      for (const mk of marksOf(m.staves[st.id])) {
        if (mk.type !== 'clef') continue;
        if (sameClef(mk.clef, now[s]))
          out.push({ mi, tick: mk.tick, staff: s, clef: mk.clef, mark: must(index.mark.get(mk)) });
        now[s] = mk.clef;
      }
    });
  });
  return out.sort((a, b) => a.mi - b.mi || a.tick - b.tick || a.staff - b.staff);
}
