import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readIntent, answer, keywords } from '../src/platform/intents.js';
import { buildIndex } from '../src/platform/search.js';

const today = '2026-11-28';
const docs = {
  org: { staff: { s1: { id: 's1', name: 'Amara Okafor', title: 'Director of Programs' } } },
  strategy: { nodes: {
    o1: { id: 'o1', type: 'objective', title: 'Reach more young people', measures: [{ id: 'm1', name: 'Youth reached', unit: '', target: 1000 }] },
    t1: { id: 't1', type: 'task', title: 'Draft the grant report', status: 'doing', end: '2026-11-20', assigneeIds: ['s1'], parentId: 'o1' },
    t2: { id: 't2', type: 'task', title: 'Book the hall', status: 'todo', end: '2026-12-05', assigneeIds: [], parentId: 'o1' },
    t3: { id: 't3', type: 'task', title: 'Old thing', status: 'done', end: '2026-10-01', assigneeIds: ['s1'], parentId: 'o1' },
  } },
  data: { series: { m1: { id: 'm1', points: [{ date: '2025-10-01', value: 500 }, { date: '2026-10-01', value: 750 }] } } },
  maps: { maps: { m1: { id: 'm1', title: 'North shore' } } },
  mapContents: { m1: {
    actors: { a: { id: 'a', label: 'Harbour Foundation' }, b: { id: 'b', label: 'Us' }, c: { id: 'c', label: 'Food bank' } },
    connectors: { c1: { id: 'c1', type: 'resource-flow', from: { actorId: 'a' }, to: { actorId: 'b' }, label: 'Core grant' }, c2: { id: 'c2', type: 'relationship', from: { actorId: 'b' }, to: { actorId: 'c' } } },
  } },
  place: { places: { p1: { id: 'p1', name: 'Shelburne', kind: 'community' } }, pins: { x: { placeId: 'p1' } } },
};
const all = ['strategy', 'mapper', 'place', 'library'].map((id) => ({ id }));
const ctx = (plugins = all) => ({ docs, plugins, me: { id: 's1' }, today, index: buildIndex(docs, { plugins: new Set(plugins.map((p) => p.id)) }), help: [{ id: 'h1', kind: 'Help', group: 'help', title: 'Share a dashboard', text: 'Publish a dashboard to your site', tags: [], href: 'help.html#x', hay: 'share a dashboard publish a dashboard to your site' }] });

test('plain words find the right intent', () => {
  const id = (q) => readIntent(q)?.intent.id ?? 'find';
  assert.equal(id('What needs me?'), 'due');
  assert.equal(id("what's overdue"), 'due');
  assert.equal(id('How do I share a dashboard?'), 'help');
  assert.equal(id('who funds us'), 'funds');
  assert.equal(id('Our ecosystem'), 'ecosystem');
  assert.equal(id('new episode'), 'create');
  assert.equal(id('How are we doing on reach?'), 'measure');
  assert.equal(id('near Shelburne'), 'place');
  assert.equal(id('who is Amara'), 'person');
  assert.equal(id('Harbour Foundation'), 'find');
  assert.deepEqual(keywords('How are we doing on the reach?'), ['doing', 'reach']);
});

test('what needs me lists my open tasks, overdue marked, and the team’s due soon', () => {
  const a = answer('what needs me', ctx());
  assert.equal(a.cards[0].items.length, 1);
  assert.equal(a.cards[0].items[0].label, 'Draft the grant report');
  assert.ok(a.cards[0].items[0].late);
  assert.equal(a.cards[1].items[0].label, 'Book the hall');
});

test('funders, measures, places, help and actions answer from the docs', () => {
  const f = answer('who funds us', ctx()).cards[0];
  assert.equal(f.items[0].label, 'Harbour Foundation');
  assert.match(f.items[0].sub, /Core grant/);
  const m = answer('how are we doing on youth', ctx()).cards[0];
  assert.equal(m.type, 'measures');
  assert.equal(m.items[0].value, 750);
  assert.equal(m.items[0].ofTarget, 75);
  assert.equal(m.items[0].change, 50);
  assert.equal(answer('near shelburne', ctx()).cards[0].items[0].sub, 'Community · 1 thing here');
  assert.equal(answer('how do I share a dashboard', ctx()).cards[0].items[0].label, 'Share a dashboard');
  const c = answer('add a task', ctx()).cards[0];
  assert.deepEqual(c.items.map((x) => x.label), ['Add a task']);
  assert.equal(answer('Harbour', ctx()).cards[0].items[0].label, 'Harbour Foundation');
});

test('an intent whose plugin is off says so, and searches instead', () => {
  const a = answer('who funds us', ctx([{ id: 'strategy' }]));
  assert.equal(a.cards[0].title, 'Not on for you');
  assert.ok(!JSON.stringify(a.cards).includes('Core grant'));
});

test('the box understands the same questions in French', () => {
  const id = (q) => readIntent(q)?.intent.id;
  assert.equal(id('Qu’est-ce qui m’attend?'), 'due');
  assert.equal(readIntent('Mes tâches en retard')?.args.late, true);
  assert.equal(id('Où en sommes-nous sur la portée?'), 'measure');
  assert.equal(readIntent('Comment allons-nous avec les repas?')?.args.topic, 'repas');
  assert.equal(id('Qui nous finance?'), 'funds');
  assert.equal(id('Notre écosystème'), 'ecosystem');
  assert.equal(readIntent('Comment partager un tableau de bord?')?.args.topic, 'partager un tableau de bord');
  assert.equal(readIntent('Ajouter une tâche')?.args.what, 'tache');
  assert.equal(readIntent('Près de Halifax')?.args.where, 'halifax');
  assert.equal(readIntent('Qui est Amara')?.args.name, 'amara');
  assert.equal(id('what needs me?'), 'due');
});
