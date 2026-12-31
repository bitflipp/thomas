// What the editor sounds when something is selected (proof-reading by ear): the pitches of the selected notes, as long
// as they all sound at one time in the notation.

import type { Score } from '../model.ts';
import { flattenVoice, pitchMidi } from '../model.ts';
import { measureStarts } from '../playback/sequence.ts';
import type { EvAddr, Ref } from './addr.ts';
import { eventOf, voiceOf } from './addr.ts';
import { selectedHeads } from './expression.ts';

/**
 * The MIDI keys of the heads and grace notes that `refs` select, ascending and without doubles, if there is an instant at
 * which all of their notes sound; otherwise (or with no note selected) none. A tied note counts by its own written value,
 * and a grace note as sounding with the note it precedes.
 */
export function selectedPitches(score: Score, refs: readonly Ref[]): number[] {
  const { measureStart } = measureStarts(score);
  const keys = new Set<number>();
  let from = 0;
  let to = Number.POSITIVE_INFINITY;
  /** Takes in the keys of one note and narrows [from, to), the span in which all notes taken in sound. */
  const add = (r: EvAddr, midis: number[]) => {
    const voice = voiceOf(score, r);
    const te = voice && flattenVoice(voice)[r.idx];
    if (!(te && midis.length)) return;
    from = Math.max(from, measureStart[r.mi] + te.start);
    to = Math.min(to, measureStart[r.mi] + te.start + te.ticks);
    for (const m of midis) keys.add(m);
  };
  for (const h of selectedHeads(score, refs)) {
    const e = eventOf(score, h);
    if (e?.kind === 'note') add(h, [pitchMidi(e.pitches[h.pi].pitch)]);
  }
  for (const r of refs) {
    if (r.t !== 'grace') continue;
    const e = eventOf(score, r);
    const grace = e?.kind === 'note' ? e.graces?.[r.gi] : undefined;
    if (grace)
      add(
        r,
        grace.pitches.map((p) => pitchMidi(p.pitch)),
      );
  }
  return from < to ? [...keys].filter((m) => m >= 0 && m <= 127).sort((a, b) => a - b) : [];
}
