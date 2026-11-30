import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeSnapshot, compareMaps, addSnapshot, MAX_SNAPSHOTS } from '../src/systems/snapshots.js';

const base = () => ({
  lensId: 'iceberg',
  actors: {
    a: { id: 'a', label: 'Alpha', kind: 'actor', category: 'ally', place: { depth: 0.2, spread: 0 }, w: 176, h: 108, meta: { notes: 'long' } },
    b: { id: 'b', label: 'Beta', kind: 'actor', category: 'ally', place: { depth: 0.5, spread: 0.1 } },
  },
  connectors: { ab: { id: 'ab', from: { actorId: 'a' }, to: { actorId: 'b' }, type: 'relationship', label: '', strength: 3 } },
  groups: {},
  layers: [],
});

test('takeSnapshot keeps what a comparison needs, not the long details', () => {
  const s = takeSnapshot(base(), { label: ' Before the summit ', by: 'p1', at: '2026-11-30T12:00:00Z', id: 's1' });
  assert.equal(s.label, 'Before the summit');
  assert.deepEqual(Object.keys(s.actors.a).sort(), ['category', 'kind', 'label', 'place']);
  assert.equal(s.connectors.ab.strength, 3);
});

test('compareMaps: added, removed and changed, and a tiny nudge is not a move', () => {
  const then = takeSnapshot(base(), { id: 's1' });
  const now = base();
  now.actors.a.place = { depth: 0.205, spread: 0 };
  now.actors.b.label = 'Beta Foundation';
  now.actors.b.roles = ['funder'];
  now.actors.c = { id: 'c', label: 'Gamma', place: { depth: 0.9, spread: 0 } };
  delete now.connectors.ab;
  now.connectors.bc = { id: 'bc', from: { actorId: 'b' }, to: { actorId: 'c' }, polarity: '+' };
  const d = compareMaps(then, now);
  assert.deepEqual(d.actors.added, ['c']);
  assert.deepEqual(d.connectors.removed, ['ab']);
  assert.deepEqual(d.connectors.added, ['bc']);
  assert.deepEqual(d.actors.changed, [{ id: 'b', fields: ['label', 'roles'] }]);
  assert.deepEqual(d.counts, { added: 2, removed: 1, changed: 1 });
});

test('addSnapshot: newest first, capped', () => {
  let doc = null;
  for (let i = 0; i < MAX_SNAPSHOTS + 3; i++) doc = addSnapshot(doc, { id: `s${i}` });
  assert.equal(doc.list.length, MAX_SNAPSHOTS);
  assert.equal(doc.list[0].id, `s${MAX_SNAPSHOTS + 2}`);
});
