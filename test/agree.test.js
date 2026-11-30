// weaveAI › Agreement: ask a few times, see how far the answers agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agreement, contentWords, alike } from '../src/ai/agree.js';

test('agreement: content words and how alike two answers are', () => {
  assert.deepEqual([...contentWords('The food bank’s volunteers sort donations on Tuesdays.')], ['food', 'bank', 'volunteers', 'sort', 'donations', 'tuesdays']);
  assert.equal(alike(new Set(['a1', 'b2']), new Set(['a1', 'b2'])), 1);
  assert.equal(alike(new Set(['a1']), new Set(['b2'])), 0);
});

test('agreement: answers that say the same score high and pick the steadiest', () => {
  const r = agreement([
    '- The food bank serves 400 families a week.\n- Volunteers sort donations on Tuesdays.',
    '- The food bank serves about 400 families each week.\n- Donations are sorted by volunteers on Tuesdays.',
    '- Around 400 families a week use the food bank.\n- Volunteers sort donations every Tuesday.',
  ]);
  assert.ok(r.score >= 0.6, `score ${r.score}`);
  assert.equal(r.low, false);
  assert.ok(r.lines.every((l) => l.backed >= 1));
});

test('agreement: answers that differ score low, and an unbacked line is marked', () => {
  const r = agreement([
    'The library opened its makerspace in 2019.\nIt is funded by the Harbour Foundation.',
    'The makerspace opened in 2021 with city money.',
    'Teens run a coding club at the library on Fridays.',
  ]);
  assert.equal(r.low, true, `score ${r.score}`);
  assert.ok(r.lines.some((l) => l.backed === 0));
  assert.equal(agreement(['Only one answer.']).score, 1);
  assert.equal(agreement([]).score, 0);
});
