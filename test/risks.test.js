import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskScore, bandFor, riskBand, blankRisk, riskFromCard, registerOf, heat, reviewDue, roadRisks, threatsNotInRegister } from '../src/platform/risks.js';
import { COLLECTIONS, blankStudio, mergeStudio } from '../src/platform/studio.js';
import { roadBook } from '../src/strategy/Road.js';
import { buildFacts } from '../src/rhizome/facts.js';

test('a risk scores likelihood × impact on the 5 × 5 grid, in four bands', () => {
  assert.equal(riskScore({ likelihood: 3, impact: 5 }), 15);
  assert.equal(riskScore({ likelihood: 9, impact: 0 }), 5, 'clamped to 1-5');
  assert.deepEqual([1, 4, 5, 9, 10, 16, 20, 25].map((s) => bandFor(s).id), ['low', 'low', 'moderate', 'moderate', 'high', 'high', 'severe', 'severe']);
  assert.equal(riskBand({ likelihood: 5, impact: 4 }).id, 'severe');
});

test('the register lives in the studio document and merges like the rest', () => {
  assert.ok(COLLECTIONS.includes('risks'));
  assert.deepEqual(blankStudio().risks, {});
  const a = blankStudio(); const b = blankStudio();
  a.risks.r1 = { id: 'r1', planId: 'p', title: 'Mine', at: 1 };
  b.risks.r2 = { id: 'r2', planId: 'p', title: 'Theirs', at: 2 };
  assert.deepEqual(Object.keys(mergeStudio(a, b).risks).sort(), ['r1', 'r2']);
});

test('worst first, closed last; the heat grid counts open risks by cell', () => {
  const doc = { risks: {
    a: { id: 'a', planId: 'p', likelihood: 2, impact: 2, status: 'open' },
    b: { id: 'b', planId: 'p', likelihood: 5, impact: 5, status: 'closed' },
    c: { id: 'c', planId: 'p', likelihood: 4, impact: 4, status: 'watching' },
    d: { id: 'd', planId: 'q', likelihood: 5, impact: 5, status: 'open' },
  } };
  assert.deepEqual(registerOf(doc, 'p').map((r) => r.id), ['c', 'a', 'b']);
  const g = heat(registerOf(doc, 'p'));
  assert.equal(g[3][3], 1);
  assert.equal(g[4][4], 0, 'closed risks are not counted');
  assert.ok(reviewDue({ review: '2026-01-01', status: 'open' }, '2026-02-01'));
  assert.ok(!reviewDue({ review: '2026-01-01', status: 'closed' }, '2026-02-01'));
});

test('dated risks become traffic warnings; a threat card becomes a risk', () => {
  const doc = { risks: {
    a: blankRisk('p', { id: 'a', title: 'Grant ends', likelihood: 4, impact: 5, from: '2026-05-01', to: '2026-04-01', review: '2026-03-01' }),
    b: blankRisk('p', { id: 'b', title: 'Undated' }),
    c: blankRisk('p', { id: 'c', title: 'Review only', review: '2026-06-01' }),
    d: blankRisk('q', { id: 'd', title: 'Other plan', from: '2026-01-01' }),
    e: blankRisk('p', { id: 'e', title: 'Closed', from: '2026-01-01', status: 'closed' }),
  }, cards: {
    c1: { id: 'c1', planId: 'p', quadrant: 'r', text: 'Funding cut', assets: [{ id: 'x' }] },
    c2: { id: 'c2', planId: 'p', quadrant: 'r', text: 'Policy change' },
    c3: { id: 'c3', planId: 'p', quadrant: 's', text: 'A strength' },
  } };
  const road = roadRisks(doc, ['p']);
  assert.deepEqual(road.map((r) => r.id), ['risk:a', 'risk:c']);
  assert.equal(road[0].to, '2026-05-01', 'an end before the start is ignored');
  assert.equal(road[0].band.id, 'severe');
  assert.equal(road[1].from, '2026-06-01', 'a risk with only a review date stands at it');
  const r = riskFromCard(doc.cards.c1);
  assert.equal(r.cardId, 'c1');
  assert.equal(r.title, 'Funding cut');
  doc.risks.f = { ...r, id: 'f' };
  assert.deepEqual(threatsNotInRegister(doc, 'p').map((c) => c.id), ['c2']);
  const rows = roadBook({ posts: [], tasks: [], milestones: [], objSigns: [], signs: [], plans: [] }, [], {}, road);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].glyph, 'lg-risk');
  assert.equal(roadBook({ posts: [], tasks: [], milestones: [], objSigns: [], signs: [], plans: [] }, [], { risks: false }, road).length, 0);
});

test('risks are graph facts: they threaten their plan and link the assets they involve', () => {
  const studio = blankStudio();
  studio.cards.c1 = { id: 'c1', planId: 'p', quadrant: 'r', text: 'Funding cut', assets: [] };
  studio.risks.r1 = blankRisk('p', { id: 'r1', title: 'Funding cut', likelihood: 4, impact: 4, cardId: 'c1', owner: 's1', assets: [{ id: 'up1', kind: 'upload', ref: 'up1', label: 'Grant letter' }] });
  studio.risks.r2 = blankRisk('p', { id: 'r2', title: 'Closed one', status: 'closed' });
  const strategy = { nodes: { p: { id: 'p', type: 'plan', title: 'Plan', parentId: null } } };
  const facts = buildFacts({ org: { staff: { s1: { id: 's1', name: 'Sam' } } }, strategy, studio });
  assert.equal(facts.entities['risk:r1'].type, 'risk');
  assert.equal(facts.entities['risk:r1'].attrs.band, 'high');
  assert.ok(!facts.entities['risk:r2'], 'closed risks leave the graph');
  const rels = facts.relations.filter((x) => x.from === 'risk:r1' || x.to === 'risk:r1').map((x) => x.rel).sort();
  assert.ok(rels.includes('threatens'));
  assert.ok(rels.includes('registered as'));
  assert.ok(rels.includes('owns risk'));
});
