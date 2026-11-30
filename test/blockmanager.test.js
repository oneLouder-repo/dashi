import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankCartridge, addBlock, bulkBlocks, outlineOf, BULK_ACTIONS } from '../src/learning/cartridge.js';

function course() {
  let c = blankCartridge({ title: 'Test', start: '2026-12-07', weeks: 4 });
  const ids = [];
  for (const [type, start, title] of [['lesson', 0, 'Welcome'], ['quiz', 3, 'Check in'], ['lesson', 8, 'Week two lesson'], ['resource', 15, 'Reading list']]) {
    const r = addBlock(c, { type, start, title });
    c = r.cartridge; ids.push(r.id);
  }
  c.blocks[ids[2]].after = [ids[0]];
  return { c, ids };
}

test('bulk actions move, hide, require and delete many blocks at once', () => {
  const { c, ids } = course();
  assert.deepEqual(BULK_ACTIONS.includes('remove'), true);
  const later = bulkBlocks(c, [ids[0], ids[1]], 'later');
  assert.equal(later.blocks[ids[0]].start, 7);
  assert.equal(later.blocks[ids[1]].start, 10);
  assert.equal(later.blocks[ids[2]].start, 8, 'unticked blocks stay');
  assert.equal(bulkBlocks(later, [ids[0]], 'earlier').blocks[ids[0]].start, 0);
  const hid = bulkBlocks(c, [ids[3]], 'teachers');
  assert.equal(hid.blocks[ids[3]].settings.visibility, 'teachers');
  assert.equal(bulkBlocks(hid, [ids[3]], 'learners').blocks[ids[3]].settings.visibility, 'learners');
  assert.equal(bulkBlocks(c, [ids[0]], 'optional').blocks[ids[0]].required, false);
  const gone = bulkBlocks(c, [ids[0], 'nope'], 'remove');
  assert.equal(gone.blocks[ids[0]], undefined);
  assert.deepEqual(gone.blocks[ids[2]].after, [], 'nothing waits for a deleted block');
  assert.equal(c.blocks[ids[0]].start, 0, 'the original is untouched');
});

test('the outline lists blocks week by week and filters', () => {
  const { c } = course();
  const weeks = outlineOf(c);
  assert.deepEqual(weeks.map((w) => w.label), ['Week 1', 'Week 2', 'Week 3']);
  assert.deepEqual(weeks[0].blocks.map((b) => b.title), ['Welcome', 'Check in']);
  assert.deepEqual(outlineOf(c, { q: 'reading' }).flatMap((w) => w.blocks.map((b) => b.title)), ['Reading list']);
  assert.equal(outlineOf(c, { type: 'quiz' }).length, 1);
});
