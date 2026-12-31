import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Ref } from '../src/editor/addr.ts';
import { selectedPitches } from '../src/editor/audition.ts';
import { parseText } from '../src/textformat.ts';

const score = parseText(
  'page 210x297 margin=10 space=1.75\nstaff rh clef=G2\nstaff lh clef=F4\n\nm1 time=4/4 key=0\n  rh.1: <c4 e4>:2 g4\n  lh.1: c3:1\n',
);
const at = (staff: string, idx: number, pi?: number): Ref => ({
  t: 'ev',
  mi: 0,
  staff,
  voice: 1,
  idx,
  ...(pi === undefined ? {} : { pi }),
});

test('a chord, or one of its heads', () => {
  assert.deepEqual(selectedPitches(score, [at('rh', 0)]), [60, 64]);
  assert.deepEqual(selectedPitches(score, [at('rh', 0, 1)]), [64]);
});

test('notes that overlap sound together, notes one after the other do not', () => {
  assert.deepEqual(selectedPitches(score, [at('rh', 1), at('lh', 0)]), [48, 67]);
  assert.deepEqual(selectedPitches(score, [at('rh', 0), at('rh', 1)]), []);
  assert.deepEqual(selectedPitches(score, []), []);
});
