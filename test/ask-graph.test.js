import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, readIntent } from '../src/platform/intents.js';
import { GRAPH_INTENTS, pathBetween, resolve } from '../src/rhizome/ask.js';
import { buildFacts } from '../src/rhizome/facts.js';
import { graphOf } from '../src/rhizome/rackGraph.js';

const actor = (id, label) => [id, { id, label }];
const link = (id, a, b, type = 'relationship') => [id, { id, type, from: { actorId: a }, to: { actorId: b } }];
const docs = {
  org: { staff: {} },
  maps: { maps: { m: { id: 'm', title: 'Bay' } } },
  mapContents: { m: {
    actors: Object.fromEntries([actor('a', 'Harbour Foundation'), actor('b', 'Food bank'), actor('c', 'School board'), actor('d', 'Youth club'), actor('e', 'Library'), actor('f', 'Island council')]),
    connectors: Object.fromEntries([link('1', 'a', 'b', 'resource-flow'), link('2', 'b', 'c'), link('3', 'c', 'd'), link('4', 'b', 'd'), link('5', 'd', 'e'), link('6', 'b', 'e')]),
  } },
};
const facts = buildFacts(docs, { plugins: new Set(['mapper']) });
const plugins = [{ id: 'mapper' }, { id: 'rhizome' }];
const ask = (q, p = plugins) => answer(q, { docs, plugins: p, facts, today: '2026-11-28', index: [], help: [] }, { extra: GRAPH_INTENTS });

test('graph questions find their intent before the plain ones', () => {
  const id = (q) => readIntent(q, { extra: GRAPH_INTENTS })?.intent.id;
  assert.equal(id('How is Harbour Foundation connected to Library?'), 'connect');
  assert.equal(id('who connects the school board and the library'), 'connect');
  assert.equal(id('who knows Food bank'), 'neighbours');
  assert.equal(id('Who bridges groups?'), 'bridges');
  assert.equal(id('How does our network split?'), 'split');
  assert.equal(id('who should Youth club meet'), 'meet');
  assert.equal(id("what's missing"), 'gaps');
  assert.equal(id('what needs me'), 'due');
});

test('the shortest chain of ties, by name', () => {
  const g = graphOf(facts);
  assert.equal(resolve(facts, 'the food bank').name, 'Food bank');
  assert.deepEqual(pathBetween(g, 'actor:m/a', 'actor:m/e'), ['actor:m/a', 'actor:m/b', 'actor:m/e']);
  const card = ask('how is Harbour Foundation connected to Library').cards[0];
  assert.equal(card.type, 'path');
  assert.deepEqual(card.steps.map((s) => s.label), ['Harbour Foundation', 'Food bank', 'Library']);
  assert.match(card.title, /2 steps/);
  assert.equal(ask('how is Island council connected to Library').cards[0].title, 'No chain of ties');
});

test('ties, brokers, communities and introductions answer from the Lab', () => {
  const ego = ask('who knows food bank').cards[0];
  assert.equal(ego.type, 'ego');
  assert.equal(ego.ring.length, 4);
  assert.equal(ask('who bridges groups').cards[0].items[0].label, 'Food bank');
  assert.ok(ask('how does our network split').cards[0].items.length >= 1);
  const meet = ask('who should Harbour Foundation meet').cards[0];
  assert.ok(meet.items.some((x) => x.label === 'School board' || x.label === 'Youth club' || x.label === 'Library'));
});

test('without Rhizome, graph questions are not answered', () => {
  const a = ask('who bridges groups', [{ id: 'mapper' }]);
  assert.equal(a.cards[0].title, 'Not on for you');
});

import { LAB_INTENTS, patchList } from '../src/rhizome/ask.js';

test('">" runs a Lab console command; ">" alone lists patches; run <name> runs one', () => {
  const extra = [...LAB_INTENTS, ...GRAPH_INTENTS];
  const rhizome = { labPatches: { p1: { id: 'p1', name: 'Loose ends', cmd: 'actors where ties < 2 | say' } }, patches: {} };
  const go = (q) => answer(q, { docs, plugins, facts, rhizome, today: '2026-11-28', index: [], help: [] }, { extra });
  assert.equal(readIntent('> communities', { extra })?.intent.id, 'lab');
  const t = go('> actors | weigh ties | top 3 | say');
  assert.equal(t.cards[0].title, 'In a sentence');
  assert.equal(t.cards[1].type, 'table');
  assert.equal(t.cards[1].rows[0].cells[0], 'Food bank');
  assert.match(t.cards[1].more.href, /#lab\/console\?run=actors%20/);
  const list = go('>');
  assert.equal(list.cards[0].items[0].label, 'Loose ends');
  assert.equal(list.cards[0].items[0].run, '> actors where ties < 2 | say');
  assert.ok(patchList(rhizome).lab.length > 1, 'starter packs are offered too');
  assert.equal(go('run loose ends').cards[0].code, 'actors where ties < 2 | say');
  assert.equal(go('> frobnicate').cards[0].title, 'The Lab didn’t understand');
});

import { starterPatch } from '../src/rhizome/rack.js';

test('run <rack patch> runs the patch live and lists what it says', () => {
  const p = starterPatch();
  const rhizome = { labPatches: {}, patches: { [p.id]: p } };
  const a = answer(`run ${p.name}`, { docs, plugins, facts, rhizome, today: '2026-11-28', index: [], help: [] }, { extra: LAB_INTENTS });
  assert.equal(a.intent.id, 'lab');
  assert.match(a.cards[0].title, new RegExp(`^${p.name}: \\d+ finding`));
  assert.match(a.cards[0].more.href, /#rack\//);
});
