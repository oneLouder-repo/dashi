// weaveAI › Graph slice: only the part of the graph a prompt is about, with hidden things left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphSlice, hiddenOf, personalRank } from '../src/ai/graphSlice.js';

const facts = {
  entities: {
    a: { id: 'a', type: 'actor', name: 'Harbour Food Bank', attrs: {} },
    b: { id: 'b', type: 'actor', name: 'Northshore Library', attrs: {} },
    c: { id: 'c', type: 'actor', name: 'Youth Council', attrs: {} },
    d: { id: 'd', type: 'actor', name: 'Far Away Club', attrs: {} },
    e: { id: 'e', type: 'asset', name: 'Elders’ fishing grounds', attrs: {} },
    f: { id: 'f', type: 'asset', name: 'Staff salaries', attrs: { sensitivity: 'restricted' } },
    g: { id: 'g', type: 'actor', name: 'Lighthouse Trust', attrs: {} },
  },
  relations: [
    { from: 'a', rel: 'works with', to: 'b' },
    { from: 'b', rel: 'hosts', to: 'c' },
    { from: 'a', rel: 'uses', to: 'e' },
    { from: 'e', rel: 'cared for by', to: 'g' },
    { from: 'a', rel: 'pays', to: 'f' },
    { from: 'd', rel: 'knows', to: 'g' },
  ],
};
const held = [{ id: 'k1', title: 'Elders’ fishing grounds', holders: 'the Elders’ circle' }];

test('graph slice: hidden things are held knowledge and restricted things', () => {
  assert.deepEqual([...hiddenOf(facts, held)].sort(), ['e', 'f']);
});

test('graph slice: personalised PageRank scores what sits near the seeds highest', () => {
  const adj = new Map([['x', new Set(['y'])], ['y', new Set(['x', 'z'])], ['z', new Set(['y'])], ['w', new Set()]]);
  const r = personalRank(adj, ['x']);
  assert.ok(r.get('x') > r.get('z'));
  assert.ok(r.get('y') > r.get('z'));
  assert.equal(r.get('w'), 0);
});

test('graph slice: seeds from the prompt, nothing hidden sent, nothing reached through it', () => {
  const s = graphSlice(facts, 'How could Harbour Food Bank work more with others?', { held });
  assert.deepEqual(s.seeds.map((x) => x.id), ['a']);
  assert.equal(s.hidden, 2);
  const ids = s.nodes.map((n) => n.id);
  assert.equal(ids[0], 'a');
  assert.ok(ids.includes('b') && ids.includes('c'));
  assert.ok(!ids.includes('e') && !ids.includes('f'), 'hidden things are never sent');
  assert.ok(!ids.includes('g'), 'Lighthouse Trust was only reachable through held knowledge');
  assert.ok(s.lines.includes('Harbour Food Bank | works with | Northshore Library'));
  assert.ok(!s.lines.join('\n').includes('fishing'));
  assert.deepEqual(graphSlice(facts, 'Plan the spring newsletter.').nodes, []);
  assert.equal(graphSlice(facts, 'Tell me about the youth council', { max: 2 }).nodes.length, 2);
});
