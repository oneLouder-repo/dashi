import test from 'node:test';
import assert from 'node:assert/strict';
import { blankObject, migrateMobilize } from '../src/mobilize/model.js';
import { windowOf, quarterOf, timeline, laneOf, portfolio, matrix, rhythm, constellation, uptakeReport, levelOf, pathwayOf, storiesOf, reachOf, rollup, rollupMarkdown } from '../src/mobilize/reports.js';
import { actuaMobilize, addMobilizeGoals } from '../src/mobilize/actua.js';
import { addStage2, ACTUA_KEY_ACTORS } from '../src/mobilize/actua2.js';
import { actuaDocs } from '../src/platform/clients/actua.js';
import { CLIENT_TOPUPS } from '../src/platform/clients/index.js';

const TODAY = '2026-11-28';
const actua = () => { const docs = actuaDocs(); addMobilizeGoals(docs.strategy); return { docs, doc: actuaMobilize(docs.strategy) }; };

test('funder quarters follow the fiscal start (April by default)', () => {
  assert.equal(quarterOf('2026-11-28').label, '2026–27 Q3');
  assert.equal(quarterOf('2027-02-01').key, '2026-Q4');
  assert.equal(quarterOf('2027-04-01').label, '2027–28 Q1');
  assert.equal(quarterOf('2027-04-01').start, '2027-04-01');
  assert.equal(quarterOf('2027-03-15').end, '2027-03-31');
  assert.equal(quarterOf('2027-05-01', 1).label, '2027 Q2');
});

test('the window defaults to two years from the first object, and migrate keeps old docs working', () => {
  const doc = migrateMobilize({ objects: { a: blankObject({ id: 'a', createdAt: '2027-03-14T00:00:00Z' }) } });
  assert.deepEqual(doc.deliverables, {});
  assert.deepEqual(doc.practice, {});
  assert.deepEqual(doc.objects.a.reach, { actors: [], places: [] });
  const w = windowOf(doc, TODAY);
  assert.equal(w.start, '2027-03-01');
  assert.equal(w.end, '2029-02-28');
  assert.equal(w.months.length, 24);
});

test('the Actua two-year strategy: window, lanes, deliverables, rhythm', () => {
  const { doc } = actua();
  assert.equal(doc.window.start, '2026-08-01');
  assert.equal(doc.window.end, '2028-07-31');
  assert.equal(laneOf(doc.objects['ko-pipelines-systems']), 'academic');
  assert.equal(laneOf(doc.objects['ko-ai-policy-lessons']), 'internal');
  const tl = timeline(doc, TODAY);
  assert.deepEqual(tl.lanes.map((l) => l.id), ['practice', 'academic', 'learning', 'internal']);
  const gap = tl.lanes[0].rows.find((r) => r.object.id === 'ko-confidence-gap');
  assert.ok(gap.milestones.some((m) => m.type === 'deliverable' && m.size === 'major'), 'major deliverables are milestones');
  assert.ok(gap.reviews.length >= 2);
  const p = portfolio(doc, TODAY);
  assert.ok(p.major >= 4 && p.minor >= 8);
  assert.equal(p.states.done, 3);
  assert.equal(p.rows.find((r) => r.deliverable.id === 'del-share-back').state, 'at-risk', 'held knowledge is not ready, and the share-back is soon');
  assert.equal(p.rows.find((r) => r.deliverable.id === 'del-tour').state, 'on-track', 'waiting on an earlier deliverable is not blocked');
  const r = rhythm(doc, TODAY);
  const ex = r.rows.find((x) => x.item.id === 'pr-exchange');
  assert.equal(ex.past, 3);
  assert.equal(ex.held, 2, 'one circle was missed');
  assert.ok(r.reviews.length > 4);
});

test('blocked means a dependency is late or lands after', () => {
  const doc = migrateMobilize({ objects: {}, deliverables: {
    a: { id: 'a', title: 'A', due: '2027-06-01', dependsOn: ['b'] },
    b: { id: 'b', title: 'B', due: '2027-07-01' },
    c: { id: 'c', title: 'C', due: '2026-10-01' },
  } });
  const p = portfolio(doc, TODAY);
  assert.equal(p.rows.find((x) => x.deliverable.id === 'a').state, 'blocked');
  assert.equal(p.rows.find((x) => x.deliverable.id === 'c').state, 'late');
});

test('the audience × output matrix flags under-served audiences', () => {
  const { doc } = actua();
  const m = matrix(doc);
  assert.ok(m.rows.some((a) => a.id === 'educators'));
  assert.equal(m.cell('educators', 'brief').out, 1);
  assert.ok(m.under.includes('communities'), 'only held knowledge names communities, and nothing is out for them');
});

test('the constellation finds audiences without a messenger, and key actors not reached', () => {
  const { doc, docs } = actua();
  const actors = Object.fromEntries(Object.values(docs['map/map-actua-ai'].actors).map((a) => [a.id, { label: a.label }]));
  const c = constellation(doc, { actors, keyActors: ACTUA_KEY_ACTORS });
  assert.ok(c.nodes.some((n) => n.type === 'actor' && n.label.startsWith('ISED')));
  assert.ok(c.links.every((l) => c.nodes.some((n) => n.id === l.source) && c.nodes.some((n) => n.id === l.target)));
  assert.ok(c.gaps.unreached.some((g) => g.id === 'actor-provinces'));
  assert.ok(!c.gaps.unreached.some((g) => g.id === 'actor-educators'));
  const reach = reachOf(doc, actors);
  assert.equal(reach.rows.find((r) => r.id === 'actor-parents').objects.length, 2);
  assert.ok(!doc.objects['ko-land-based'].reach.actors.length, 'held knowledge reaches no one else');
});

test('uptake: Kirkpatrick levels, quarters, impact pathways and the stories wall', () => {
  const { doc } = actua();
  assert.equal(levelOf({ kind: 'story' }), 'behaviour');
  assert.equal(levelOf({ kind: 'citation' }), null);
  assert.equal(levelOf({ kind: 'citation', level: 'learning' }), 'learning');
  const rep = uptakeReport(doc, TODAY);
  assert.equal(rep.quarters.map((q) => q.label).join(','), '2026–27 Q2,2026–27 Q3');
  assert.equal(rep.quarters.reduce((s, q) => s + q.total, 0), rep.total);
  assert.ok(rep.levels.find((l) => l.id === 'behaviour').count >= 3);
  assert.equal(pathwayOf(doc.objects['ko-land-based']).far, 1);
  assert.equal(pathwayOf(doc.objects['ko-pipelines-systems']).steps.find((s) => s.id === 'impact').reached, true);
  const all = storiesOf(doc);
  assert.ok(all.length >= 5);
  assert.ok(all.every((s) => s.example || s.uptake.kind === 'decision'), 'made-up stories say Example');
  assert.ok(storiesOf(doc, { msc: true }).length >= 2);
  assert.ok(storiesOf(doc, { audience: 'members' }).every((s) => s.audiences.includes('members')));
});

test('the quarterly roll-up gathers a quarter and writes Markdown', () => {
  const { doc } = actua();
  const r = rollup(doc, '2026-Q3', TODAY);
  assert.equal(r.quarter.span, 'Oct 2026 – Dec 2026');
  assert.ok(r.shared.some((x) => x.output.title === 'Ready for AI? in one page'));
  assert.equal(r.proposals.length, 1);
  assert.ok(r.upcoming.some((d) => d.id === 'del-pd-module'));
  const md = rollupMarkdown(r, { org: 'Strategic AI at Actua' });
  assert.match(md, /^# Knowledge mobilization: 2026–27 Q3/);
  assert.match(md, /## What the plan learned/);
  assert.match(md, /Example/);
});

test('stage 2 is idempotent and the top-up lays it over a stage 1 Actua', () => {
  const { doc, docs } = actua();
  const again = addStage2(doc, docs.strategy);
  assert.deepEqual(again, doc);
  const stage1 = structuredClone(doc);
  stage1.deliverables = {}; stage1.practice = {}; stage1.window = null;
  const top = CLIENT_TOPUPS.find((t) => t.id === 'a05-mobilize-2');
  const out = top.run((name) => (name === 'mobilize' ? stage1 : name === 'strategy' ? docs.strategy : null));
  assert.ok(Object.keys(out.mobilize.deliverables).length >= 12);
  assert.equal(out.mobilize.window.start, '2026-08-01');
  assert.deepEqual(top.run(() => null), {});
});

test('output starters build a first draft from the object, and held knowledge carries a warning', async () => {
  const { starterFor } = await import('../src/mobilize/starters.js');
  const { doc } = actua();
  const o = doc.objects['ko-confidence-gap'];
  for (const x of o.outputs) {
    const md = starterFor(o, x, { sourceTitle: () => 'Ready for AI? Report' });
    assert.ok(md.length > 80, x.kind);
    assert.ok(!/undefined|null/.test(md), `${x.kind} has no stray undefined`);
  }
  assert.match(starterFor(o, o.outputs[0]), /71%/);
  const kinds = ['brief', 'posts', 'episode', 'talk', 'poster', 'paper', 'module', 'story', 'report', 'session'];
  const held = doc.objects['ko-land-based'];
  for (const kind of kinds) assert.match(starterFor(held, { id: 'x', kind, title: 'T', audienceIds: [] }), /Held knowledge/, kind);
});

test('signals on the plan: objects under a plan item, with counts and proposals', async () => {
  const { planSignals } = await import('../src/mobilize/model.js');
  const { doc, docs } = actua();
  const families = Object.values(docs.strategy.nodes).find((n) => n.title.startsWith('Families as a community of AI literacy'));
  const sig = planSignals(doc, families.id, [], TODAY);
  assert.ok(sig.rows.some((r) => r.object.id === 'ko-family-literacy'));
  assert.equal(sig.proposals.length, 1);
  const kmb = planSignals(doc, 'goal-kmb', ['wp-kmb'], TODAY);
  assert.equal(kmb.rows.length, 0);
});
