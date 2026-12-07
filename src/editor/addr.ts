// Addresses: stable ways to name things in a Score across edits.
//
// Immer replaces model objects on every edit, so UI state (selection, hover) cannot hold on to
// events or marks themselves. It holds a `Ref` instead: measure index, staff id, voice id and the
// flat event index within the voice, which survive an edit that does not restructure that voice.
// `indexScore` goes from objects to addresses and the `*Of` functions back.

import type { Event, Mark, Measure, Score, TupletGroup, Voice } from '../model.ts';

import { flattenVoice, marksOf } from '../model.ts';

/** An event: measure, staff id, voice id and its index in the voice's flattened event order. */
export interface EvAddr {
  mi: number;
  staff: string;
  voice: number;
  idx: number;
}

/** A mark: the voice it hangs on, the event (index in the voice; -1 = the voice's end marks) and its place in that list. */
export interface MarkAddr {
  mi: number;
  staff: string;
  voice: number;
  idx: number;
  k: number;
}

/**
 * Anything that can be selected or hovered. The extra fields say which part of an event is meant:
 * `pi` one head of a chord, `id` a slur (several can start at one event), `depth` a tuplet level.
 */
export type Ref =
  | ({ t: 'ev'; pi?: number; stroke?: number } & EvAddr) // This addresses a note or rest; `pi` selects one head of a chord, `stroke` (with `pi`) one stroke of a tremolo head.
  | ({ t: 'tie'; pi: number } & EvAddr)
  | ({ t: 'slur'; id: number } & EvAddr) // A slur is addressed by the event it starts at.
  | ({ t: 'line'; id: number } & EvAddr) // A line is addressed by the event it starts at.
  | ({ t: 'tuplet'; depth: number } & EvAddr) // A tuplet is addressed by its first event; `depth` is its nesting level (0 is the outermost).
  | ({ t: 'mark' } & MarkAddr)
  | ({ t: 'grace'; gi: number } & EvAddr) // A grace note is addressed by the note it precedes and its index in `graces`.
  | { t: 'measure'; mi: number };

/** A string identity for a Ref, for sets and map keys (refs are plain objects and compare by identity). */
export const refKey = (r: Ref): string => {
  switch (r.t) {
    case 'ev':
      return `ev:${r.mi}:${r.staff}:${r.voice}:${r.idx}${r.pi === undefined ? '' : `:${r.pi}`}${r.stroke === undefined ? '' : `#${r.stroke}`}`;
    case 'tie':
      return `tie:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.pi}`;
    case 'slur':
      return `slur:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.id}`;
    case 'line':
      return `line:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.id}`;
    case 'tuplet':
      return `tup:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.depth}`;
    case 'mark':
      return `mark:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.k}`;
    case 'grace':
      return `grace:${r.mi}:${r.staff}:${r.voice}:${r.idx}:${r.gi}`;
    case 'measure':
      return `m:${r.mi}`;
  }
};

/** Reverse lookup of a whole score: where each event, mark and tuplet lives. Rebuilt per score, not per edit. */
export interface ScoreIndex {
  ev: Map<Event, EvAddr>;
  mark: Map<Mark, MarkAddr>;
  tuplet: Map<TupletGroup, EvAddr & { depth: number }>;
}

/** What one measure contributes to the index. */
interface Fragment {
  mi: number;
  evs: [Event, EvAddr][];
  marks: [Mark, MarkAddr][];
  tuplets: [TupletGroup, EvAddr & { depth: number }][];
}

/** The fragment of each measure object (kept for as long as the measure is: edits leave most measures untouched), valid for one measure index. */
const fragments = new WeakMap<Measure, Fragment>();

/**
 * The addresses of the events, marks and tuplets of measure `m`, cached per measure object so that untouched
 * measures are not walked again.
 */
function fragmentOf(m: Measure, mi: number): Fragment {
  const old = fragments.get(m);
  if (old && old.mi === mi) return old;
  const frag: Fragment = { mi, evs: [], marks: [], tuplets: [] };
  const seen = new Set<TupletGroup>();
  for (const [staff, sm] of Object.entries(m.staves)) {
    for (const mk of marksOf(sm)) frag.marks.push([mk, { mi, staff, voice: mk.voice, idx: mk.idx, k: mk.k }]);
    for (const v of sm.voices) {
      for (const te of flattenVoice(v)) {
        const a = { mi, staff, voice: v.id, idx: te.index };
        frag.evs.push([te.ev, a]);
        for (let depth = 0; depth < te.tuplets.length; depth++) {
          const t = te.tuplets[depth];
          if (seen.has(t)) continue;
          seen.add(t);
          frag.tuplets.push([t, { ...a, depth }]);
        }
      }
    }
  }
  fragments.set(m, frag);
  return frag;
}

/**
 * Maps every event, mark and tuplet of `score` to its address (the inverse of `eventOf`, `markOf` and `tupletOf`).
 */
export function indexScore(score: Score): ScoreIndex {
  const ev = new Map<Event, EvAddr>();
  const mark = new Map<Mark, MarkAddr>();
  const tuplet = new Map<TupletGroup, EvAddr & { depth: number }>();
  score.measures.forEach((m, mi) => {
    const frag = fragmentOf(m, mi);
    for (const [k, v] of frag.evs) ev.set(k, v);
    for (const [k, v] of frag.marks) mark.set(k, v);
    for (const [k, v] of frag.tuplets) if (!tuplet.has(k)) tuplet.set(k, v);
  });
  return { ev, mark, tuplet };
}

/** The voice at address `a`, if it exists. */
export function voiceOf(score: Score, a: { mi: number; staff: string; voice: number }): Voice | undefined {
  return score.measures[a.mi]?.staves[a.staff]?.voices.find((v) => v.id === a.voice);
}

/** The event at address `a`, if it exists. */
export function eventOf(score: Score, a: EvAddr): Event | undefined {
  const v = voiceOf(score, a);
  return v ? flattenVoice(v)[a.idx]?.ev : undefined;
}

/** The mark at address `a`, if it exists. */
export function markOf(score: Score, a: MarkAddr): Mark | undefined {
  return marksOf(score.measures[a.mi]?.staves[a.staff]).find(
    (m) => m.voice === a.voice && m.idx === a.idx && m.k === a.k,
  );
}

/** The tuplet group at address `a` (at nesting level `depth` of the event's tuplets), if it exists. */
export function tupletOf(score: Score, a: EvAddr & { depth: number }): TupletGroup | undefined {
  const v = voiceOf(score, a);
  return v ? flattenVoice(v)[a.idx]?.tuplets[a.depth] : undefined;
}
