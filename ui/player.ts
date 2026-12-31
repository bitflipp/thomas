// Playback: Web MIDI output, a look-ahead scheduler, and the playhead position (absolute ticks, kept across stops).
//
// The score is turned into a timed message list once (src/playback/sequence.ts). A timer then
// sends every message due within the next LOOKAHEAD seconds with an exact `timestamp`, so that
// timing comes from the MIDI stack rather than from setInterval jitter. There is no built-in synth:
// sound comes from whichever Web MIDI output the user picked (the menu of the MIDI out button, PortMenu.tsx), which also
// chooses whether every staff goes to channel 1 (`oneChannel`), as most digital pianos play only that channel.

import { computed, effect, signal } from '@preact/signals';

import { selectedPitches } from '../src/editor/audition.ts';
import { xOfTick } from '../src/editor/hit.ts';
import type { Score } from '../src/model.ts';
import { buildSequence, measureStarts } from '../src/playback/sequence.ts';
import { must } from '../src/util.ts';
import { docId, engraved, say, score, selection } from './state.ts';

export const playing = signal(false);

/** Where playback resumes, and where the playhead is drawn. Absolute ticks from the start of the score. */
export const playTick = signal(0);

export const midiPorts = signal<{ id: string; name: string }[]>([]);
export const midiOut = signal<string | null>(null);

/** Every staff on MIDI channel 1 instead of one channel per staff (on by default: a digital piano plays only channel 1). */
export const oneChannel = signal(true);

/** Whether selected notes that sound together are sounded on the output, for proof-reading by ear. */
export const auditionSelection = signal(false);

const LOOKAHEAD = 0.12;
const LEAD_IN = 0.06;
const POLL_MS = 25;
let access: MIDIAccess | null = null;

/** The sequence of `seqOf`, built when first needed: an edit that is not heard needs none (and a long piece takes a while to build). */
let seqCache: ReturnType<typeof buildSequence> | undefined;

let seqOf: Score | undefined;
/** The channel choice `seqCache` was built with, so that changing it rebuilds the sequence. */
let seqOne = true;

/** The playback sequence of the current score, rebuilt only when the score object or the channel choice changed. */
function currentSeq(): ReturnType<typeof buildSequence> {
  const s = score.peek();
  const one = oneChannel.peek();
  if (!seqCache || seqOf !== s || seqOne !== one) {
    seqCache = buildSequence(s, { oneChannel: one });
    seqOf = s;
    seqOne = one;
  }
  return seqCache;
}

/** Where the measures of the score start, and its length, in ticks (cheap, unlike the sequence). */
let startsFor: Score | undefined;

let startsValue: ReturnType<typeof measureStarts> | undefined;

/** The measure start ticks of score `s`, cached per score object. */
function startsOf(s: Score): ReturnType<typeof measureStarts> {
  if (!startsValue || startsFor !== s) {
    startsValue = measureStarts(s);
    startsFor = s;
  }
  return startsValue;
}

let timer: ReturnType<typeof setInterval> | undefined;
let raf = 0;

/** Wall clock (ms) at which score time `sec0` (seconds) is heard; `next` is the index of the next message to send. */
let wall0 = 0;

let sec0 = 0;
let next = 0;
let sounding = false;

try {
  midiOut.value = localStorage.getItem('thomas.midiOut');
  oneChannel.value = localStorage.getItem('thomas.oneChannel') !== 'no';
  auditionSelection.value = localStorage.getItem('thomas.audition') === 'yes';
} catch {
  // Storage is unavailable.
}

/** Stores a choice, to be read back at the next start; null forgets it. */
function remember(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // The choice is then not remembered.
  }
}

oneChannel.subscribe((one) => {
  remember('thomas.oneChannel', one ? 'yes' : 'no');
});

auditionSelection.subscribe((on) => {
  remember('thomas.audition', on ? 'yes' : 'no');
});

midiOut.subscribe((id) => {
  remember('thomas.midiOut', id || null);
});

/** Reads the available MIDI outputs into `midiPorts` and keeps or picks the selected one. */
function refreshPorts(): void {
  if (!access) return;
  const outs = [...access.outputs.values()];
  midiPorts.value = outs.map((o) => ({ id: o.id, name: o.name ?? o.id }));
  if (!outs.some((o) => o.id === midiOut.peek())) {
    midiOut.value = (outs.find((o) => !/through/i.test(o.name ?? '')) ?? outs[0])?.id ?? null;
  }
}

/** Asks for MIDI access on first use (the browser prompts) and reads the outputs; false (explained in the status line) when there is no access. */
async function open(): Promise<boolean> {
  if (!access) {
    if (!navigator.requestMIDIAccess) {
      say('This browser has no Web MIDI support', true);
      return false;
    }
    try {
      access = await navigator.requestMIDIAccess();
    } catch {
      say('MIDI access was refused', true);
      return false;
    }
    access.onstatechange = () => refreshPorts();
  }
  refreshPorts();
  return true;
}

/** Reads the MIDI outputs into `midiPorts` (asking for access the first time), for the output menu. */
export function listOutputs(): void {
  void open();
}

/** Opens MIDI and returns the chosen output, or explains in the status line why there is none. */
async function connect(): Promise<MIDIOutput | null> {
  if (!((await open()) && access)) return null;
  const out = midiOut.peek() ? access.outputs.get(must(midiOut.peek())) : undefined;
  if (!out) say('No MIDI output found. Start a synthesizer (e.g. FluidSynth) and try again.', true);
  return out ?? null;
}

/** The selected MIDI output, if any. */
const outPort = (): MIDIOutput | undefined =>
  access && midiOut.peek() ? access.outputs.get(must(midiOut.peek())) : undefined;

/** The pending note-off of every key that `preview` is sounding. */
const previews = new Map<number, ReturnType<typeof setTimeout>>();

/**
 * Sounds MIDI key `midi` for `ms` on the selected output (feedback while entering or selecting notes); silent when no
 * output was opened yet. A key that is still sounding is struck again and held for the new time.
 */
export function preview(midi: number, ms = 300): void {
  const out = outPort();
  if (!out || playing.peek()) return;
  const off = () => {
    previews.delete(midi);
    out.send([0x80, midi, 0]);
  };
  const old = previews.get(midi);
  if (old !== undefined) {
    clearTimeout(old);
    off();
  }
  out.send([0x90, midi, 80]);
  previews.set(midi, setTimeout(off, ms));
}

/** How long a selected note sounds, in milliseconds. */
const AUDITION_MS = 600;

/** Sounds `midis` together, opening MIDI first if this is its first use. */
async function audition(midis: number[]): Promise<void> {
  if (!(await connect())) return;
  for (const m of midis) preview(m, AUDITION_MS);
}

/** What was sounded last: the refs and their pitches, so that only a change of either sounds again. */
let heard = '';

// The selection is sounded when it, or the pitch of a selected note, changes.
effect(() => {
  const on = auditionSelection.value;
  const sel = selection.value;
  const sc = score.value;
  const midis = on ? selectedPitches(sc, sel) : [];
  const key = midis.length ? JSON.stringify([sel, midis]) : '';
  if (key === heard) return;
  heard = key;
  if (key && !playing.peek()) void audition(midis);
});

/** The score time in seconds that is being heard now. */
const nowSec = (): number => sec0 + (performance.now() - wall0) / 1000;

/** Releases the sustain pedal (CC64) and stops all notes (CC123) on every channel of the sequence being heard, so a stop never leaves hanging notes. */
function silence(): void {
  const out = outPort();
  if (!(out && sounding && seqCache)) return;
  for (const ch of seqCache.channels) {
    out.send([0xb0 | ch, 64, 0]);
    out.send([0xb0 | ch, 123, 0]);
  }
  sounding = false;
}

/** Sends every message due within the look-ahead window, each stamped with the wall-clock time at which it should sound. */
function pump(): void {
  const out = outPort();
  if (!out) {
    stop();
    return;
  }
  const horizon = nowSec() + LOOKAHEAD;
  while (next < currentSeq().msgs.length && currentSeq().msgs[next].sec < horizon) {
    const m = currentSeq().msgs[next++];
    out.send(m.bytes, wall0 + (m.sec - sec0) * 1000);
    sounding = true;
  }
}

/** Index of the first message at or after `sec` (binary search; the messages are sorted by time). */
function firstMsgAt(sec: number): number {
  let lo = 0;
  let hi = currentSeq().msgs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (currentSeq().msgs[mid].sec < sec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Animation loop: moves the playhead along with the sound, and ends playback shortly after the last message. */
function frame(): void {
  if (!playing.peek()) return;
  const sec = nowSec();
  const last = currentSeq().msgs.length ? currentSeq().msgs[currentSeq().msgs.length - 1].sec : 0;
  if (sec > last + 0.25) {
    // Played to the end: the next start is from the top (`stop` would otherwise keep the position
    // at the last note and playing would end immediately again).
    stop();
    playTick.value = 0;
    return;
  }
  playTick.value = Math.min(currentSeq().totalTicks, Math.max(0, currentSeq().secToTick(sec)));
  raf = requestAnimationFrame(frame);
}

/** Start sounding from `playTick` (fresh sequence; also used to carry on after an edit). */
function begin(): void {
  sec0 = currentSeq().tickToSec(playTick.peek());
  wall0 = performance.now() + LEAD_IN * 1000;
  next = firstMsgAt(sec0 - 1e-9);
  playing.value = true;
  clearInterval(timer);
  timer = setInterval(pump, POLL_MS);
  pump();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

/** Starts playback from the playhead (from the start when it is at the end). */
export async function play(): Promise<void> {
  if (playing.peek()) return;
  if (!(await connect())) return;
  if (playTick.peek() >= currentSeq().totalTicks) playTick.value = 0;
  begin();
}

/** Stops playback and keeps the playhead where it was. */
export function stop(): void {
  if (!playing.peek()) return;
  playTick.value = Math.min(currentSeq().totalTicks, Math.max(0, currentSeq().secToTick(nowSec())));
  clearInterval(timer);
  cancelAnimationFrame(raf);
  playing.value = false;
  silence();
}

/** Starts playback from the playhead, or stops it. */
export function toggle(): void {
  if (playing.peek()) {
    stop();
    return;
  }
  void play();
}

/** Stops playback and puts the playhead at the start. */
export function rewind(): void {
  if (playing.peek()) {
    stop();
  }
  playTick.value = 0;
}

/** Moves the playhead to `tick`; playback carries on from there if it was running. */
export function seek(tick: number): void {
  const was = playing.peek();
  if (was) {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    silence();
  }
  playTick.value = Math.max(0, Math.min(currentSeq().totalTicks, tick));
  if (was) begin();
}

/** Switches to MIDI output `id`, restarting playback if it was running. */
export function chooseOutput(id: string): void {
  const was = playing.peek();
  if (was) stop();
  midiOut.value = id;
  if (was) void play();
}

/** An edit (or another channel choice) while playing: rebuild the sequence and carry on from the same place; otherwise just keep the position valid. */
effect(() => {
  const s = score.value;
  // Read only to subscribe: another channel choice rebuilds the sequence like an edit.
  oneChannel.value;
  if (!playing.peek()) {
    playTick.value = Math.max(0, Math.min(startsOf(s).total, playTick.peek()));
    return;
  }
  const tick = (seqCache ?? currentSeq()).secToTick(nowSec()); // The tick is computed by the sequence being heard, which is the old score's.
  clearInterval(timer);
  cancelAnimationFrame(raf);
  silence();
  playTick.value = Math.max(0, Math.min(currentSeq().totalTicks, tick));
  begin();
});

/** A new document starts from the top. */
docId.subscribe(() => {
  if (playing.peek()) stop();
  playTick.value = 0;
});

/** Where the playhead is drawn: a vertical line on a page. */
interface Playhead {
  page: number;
  x: number;
  y0: number;
  y1: number;
  /** The top and bottom of all the system draws, which scrolling brings into view. */
  top: number;
  bottom: number;
}

/** Where the playhead is drawn: on the first staff's measure, from the top of the system to the bottom. */
export const playhead = computed<Playhead | null>(() => {
  const res = engraved.value;
  const tick = playTick.value;
  if (!res || (!playing.value && tick === 0)) return null;
  const { measureStart: starts, total } = startsOf(score.value);
  let mi = starts.length - 1;
  while (mi > 0 && starts[mi] > tick) mi--;
  const g = res.layout.measures.find((m) => m.mi === mi && m.staff === 0);
  const sys = g && res.layout.systems.find((s) => s.sys === g.sys);
  if (!(g && sys)) return null;
  const len = (starts[mi + 1] ?? total) - starts[mi];
  return {
    page: g.page,
    x: xOfTick(g, len, Math.min(len, tick - starts[mi])),
    y0: sys.staffY[0] - 0.5,
    y1: sys.staffY[sys.staffY.length - 1] + 4.5,
    top: sys.top,
    bottom: sys.bottom,
  };
});

/** The measure the playhead is in (null while it is not drawn). */
export const playMeasure = computed<number | null>(() => {
  const tick = playTick.value;
  if (!playing.value && tick === 0) return null;
  const { measureStart: starts } = startsOf(score.value);
  let mi = starts.length - 1;
  while (mi > 0 && starts[mi] > tick) mi--;
  return mi;
});

/** Absolute tick at which measure `mi` starts. */
export const measureTick = (mi: number): number => startsOf(score.peek()).measureStart[mi] ?? 0;
