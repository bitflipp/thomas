// The superfluous accidental check: printed accidentals without which the note would read the same.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSuperfluousAccidentals } from '../src/analysis/accidentals.ts';
import { plainAlter, spelledName } from '../src/editor/context.ts';
import { prepare } from '../src/engrave/prep.ts';
import { parseText } from '../src/textformat.ts';

const found = (body: string) =>
  findSuperfluousAccidentals(
    parseText(`page 210x297 margin=10 space=1.75
staff rh clef=G2

${body}`),
  ).map((a) => `${a.mi + 1}:${spelledName(a.pitch)}${a.gi === undefined ? '' : ' grace'}`);

test('forced and parenthesized accidentals that change nothing are found', () => {
  const body = `m1 time=4/4 key=1
  rh.1: f#5!:4 c#5!:4 c#5?:4 f5!:4
m2
  rh.1: c5?:4 c5:4 \\grace{d5!:8} d5:2
`;
  assert.deepEqual(found(body), ['1:F#5', '1:C#5', '2:C5', '2:D5 grace']);
});

test('after a tie over the barline, restating the accidental is not superfluous', () => {
  const body = `m1 time=4/4
  rh.1: c#5:1~
m2
  rh.1: c#5:4 c#5!:4 c#5!:2
m3
  rh.1: c#5:1~
m4
  rh.1: c#5!:1
`;
  assert.deepEqual(found(body), ['2:C#5', '4:C#5']);
});

test('a note after a tie over the barline gets its accidental again', () => {
  const s = parseText(`page 210x297 margin=10 space=1.75
staff rh clef=G2

m1 time=4/4
  rh.1: c#5:1~
m2
  rh.1: c#5:4~ c#5:4 c#5:4 c#5:4
`);
  const shown = prepare(s).measures[1][0].evs.map((e) => !!e.heads[0].acc);
  assert.deepEqual(shown, [false, false, true, false]);
  // Note entry reads the same: after the tied notes, a plain c is natural.
  assert.equal(plainAlter(s, 'rh', 1, 2 * 3360, 'c', 5), 0);
});
