// The redundant clef check: a clef change that sets the clef already in force.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRedundantClefs } from '../src/analysis/clefs.ts';
import { parseText } from '../src/textformat.ts';

test('only changes that repeat the clef in force are found', () => {
  const s = parseText(`page 210x297 margin=10 space=1.75
staff rh clef=G2

m1 time=4/4
  rh.1: \\clef G2 c5:4 d5:4 \\clef F4 e3:4 \\clef F4 f3:4
m2
  rh.1: \\clef F4 c3:1
m3
  rh.1: \\clef G2 c5:1
`);
  const found = findRedundantClefs(s).map((c) => `${c.mi + 1}:${c.clef.sign}${c.clef.line}`);
  assert.deepEqual(found, ['1:G2', '1:F4', '2:F4']);
});
