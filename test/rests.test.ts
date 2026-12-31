// The unclear rest check: rests that are no unit of the meter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findUnclearRests } from '../src/analysis/rests.ts';
import { parseText } from '../src/textformat.ts';

/** The rests found in one-staff measures of time signature `time`, as `measure:event index`. */
function found(time: string, ...measures: string[]): string[] {
  const body = measures.map((m, i) => `m${i + 1}${i ? '' : ` time=${time}`}\n  rh.1: ${m}\n`).join('');
  const s = parseText(`page 210x297 margin=10 space=1.75\nstaff rh clef=G2\n\n${body}`);
  return findUnclearRests(s).map((r) => `${r.mi + 1}:${r.ev.idx}`);
}

test('rests that cross the middle of a 4/4 bar are found', () => {
  assert.deepEqual(found('4/4', 'c5:4 r:2 c5:4'), ['1:1']);
  assert.deepEqual(found('4/4', 'r:2 r:2', 'c5:2 r:2', 'R', 'r:1'), []);
  assert.deepEqual(found('4/4', 'r:2. c5:4', 'c5:4 r:2.'), ['1:0', '2:1']);
});

test('dotted and syncopated rests are found', () => {
  assert.deepEqual(found('4/4', 'r:4. c5:8 c5:2'), ['1:0']);
  assert.deepEqual(found('4/4', 'c5:8 r:4 c5:8 c5:2'), ['1:1']);
  assert.deepEqual(found('4/4', 'c5:8 r:8 r:4 c5:2'), []);
});

test('the beats of triple and compound meters', () => {
  assert.deepEqual(found('3/4', 'r:2 c5:4', 'c5:4 r:2'), ['1:0', '2:1']);
  assert.deepEqual(found('6/8', 'r:4. r:4.'), []);
  assert.deepEqual(found('6/8', 'c5:4 r:4 c5:4', 'r:4 c5:8 c5:4.'), ['1:1', '2:0']);
});

test('a tuplet has its own units', () => {
  assert.deepEqual(found('4/4', '3:2{r:8 c5:8 c5:8} c5:4 c5:2'), []);
  assert.deepEqual(found('4/4', '3:2{r:4 c5:8} c5:4 c5:2'), ['1:0']);
});
