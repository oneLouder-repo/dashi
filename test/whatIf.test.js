import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whatIf } from '../src/systems/whatIf.js';

// a - b - c - d, with e hanging off c, and a floating link from d.
const link = (id, s, o) => [id, { id, from: { actorId: s }, to: o ? { actorId: o } : { x: 0, y: 0 } }];
const map = {
  actors: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => [id, { id, label: id }])),
  connectors: Object.fromEntries([link('ab', 'a', 'b'), link('bc', 'b', 'c'), link('cd', 'c', 'd'), link('ce', 'c', 'e'), link('d0', 'd')]),
};

test('whatIf: an actor who bridges leaves people cut off', () => {
  const r = whatIf(map, { actorIds: ['c'] });
  assert.equal(r.cutOff.flat().length, 2, 'a and b stay together; d and e are each on their own');
  assert.deepEqual(r.linksLost.sort(), ['bc', 'cd', 'ce']);
  assert.equal(r.pairsLost, 5, 'of the 6 pairs among a, b, d, e, only a–b can still reach each other');
  assert.ok(r.share > 0.8, 'c sits on most of the shortest ways');
});

test('whatIf: a leaf leaving cuts no one off; a broken link can', () => {
  const leaf = whatIf(map, { actorIds: ['e'] });
  assert.equal(leaf.cutOff.length, 0);
  assert.equal(leaf.pairsLost, 0);
  assert.equal(leaf.share, 0);
  const broken = whatIf(map, { connectorIds: ['bc'] });
  assert.equal(broken.cutOff.length, 1);
  assert.deepEqual(broken.cutOff[0].sort(), ['a', 'b']);
  assert.equal(broken.share, null);
});

test('whatIf: with a second way round, others carry more', () => {
  const m = structuredClone(map);
  Object.assign(m.connectors, Object.fromEntries([link('ae', 'a', 'e'), link('ed', 'e', 'd')]));
  const r = whatIf(m, { actorIds: ['c'] });
  assert.equal(r.cutOff.length, 0);
  assert.ok(r.carriers.some((x) => x.id === 'e'), 'e now carries the in-between work');
});
