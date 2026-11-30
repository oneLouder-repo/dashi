import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapLoops, loopKind, loopName, numberLoops, loopKey } from '../src/systems/loops.js';
import { applyOp, ops } from '../src/core/ops.js';

const map = () => ({
  actors: Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, { id, label: id.toUpperCase() }])),
  connectors: {
    ab: { id: 'ab', from: { actorId: 'a' }, to: { actorId: 'b' }, polarity: '+' },
    bc: { id: 'bc', from: { actorId: 'b' }, to: { actorId: 'c' }, polarity: '+' },
    ca: { id: 'ca', from: { actorId: 'c' }, to: { actorId: 'a' }, polarity: '+' },
    bd: { id: 'bd', from: { actorId: 'b' }, to: { actorId: 'd' }, polarity: '-' },
    db: { id: 'db', from: { actorId: 'd' }, to: { actorId: 'b' }, polarity: '+' },
    floating: { id: 'floating', from: { actorId: 'd' }, to: { x: 1, y: 2 }, polarity: '+' },
  },
  layers: [{ id: 'l1' }],
});

test('loopKind: even minus signs reinforce, odd balance, a missing sign leaves it open', () => {
  assert.equal(loopKind(['+', '+']), 'R');
  assert.equal(loopKind(['-', '-', '+']), 'R');
  assert.equal(loopKind(['-', '+']), 'B');
  assert.equal(loopKind(['+', null]), 'unsigned');
});

test('mapLoops: each loop once, shortest first, with its kind', () => {
  const loops = mapLoops(map());
  assert.equal(loops.length, 2, 'a→b→c→a and b→d→b, each found once; the floating link never counts');
  assert.deepEqual(loops[0].actorIds, ['b', 'd']);
  assert.equal(loops[0].kind, 'B');
  assert.deepEqual(loops[1].actorIds, ['a', 'b', 'c']);
  assert.equal(loops[1].kind, 'R');
  assert.equal(loops[1].key, loopKey(['ca', 'ab', 'bc']), 'the key does not depend on where the loop is read from');
});

test('mapLoops: only directed links count; limits hold', () => {
  const m = map();
  delete m.connectors.ca.polarity;
  assert.equal(mapLoops(m).length, 1, 'an unsigned link without an arrow can’t close a loop');
  const withArrows = mapLoops(m, { directed: () => true });
  assert.equal(withArrows.find((l) => l.actorIds.length === 3).kind, 'unsigned');
  assert.equal(mapLoops(map(), { limit: 1 }).length, 1);
  assert.equal(mapLoops(map(), { max: 2 }).length, 1, 'no loop longer than two actors');
});

test('loopName and numberLoops: a given name wins, tags number by kind', () => {
  const m = map();
  const [bd, abc] = numberLoops(mapLoops(m));
  assert.equal(bd.tag, 'B1');
  assert.equal(abc.tag, 'R1');
  assert.equal(loopName(m, abc), 'A → B → C');
  m.loops = { [abc.key]: { name: 'Trust builds trust' } };
  assert.equal(loopName(m, abc), 'Trust builds trust');
});

test('setLoop op: names a loop, and undoes back to nothing', () => {
  const m = map();
  const inverse = applyOp(m, ops.setLoop('k', { name: 'Funding spiral', note: 'n' }));
  assert.deepEqual(m.loops.k, { name: 'Funding spiral', note: 'n' });
  applyOp(m, inverse);
  assert.equal(m.loops.k, undefined);
});
