import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRAMEWORKS, framework, frameworkOf, slotsOf, cardSlot, planSlots, QUADRANTS } from '../src/platform/studio.js';
import en from '../src/i18n/en/index.js';
import fr from '../src/i18n/fr/index.js';

test('every situational analysis framework fills the same four slots, so swapping never moves a card', () => {
  for (const fw of FRAMEWORKS) {
    assert.deepEqual(Object.keys(fw.slots).sort(), ['a', 'o', 'r', 's'], fw.id);
    assert.deepEqual([...fw.order].sort(), ['a', 'o', 'r', 's'], fw.id);
    for (const q of QUADRANTS) for (const k of ['label', 'one', 'ask', 'prompt', 'color']) assert.ok(fw.slots[q.id][k], `${fw.id}.${q.id}.${k}`);
  }
  assert.equal(new Set(FRAMEWORKS.map((f) => f.id)).size, FRAMEWORKS.length);
});

test('SWOT reads W in the A slot and T in the R slot; SOAR stays the default', () => {
  const swot = framework('swot');
  assert.deepEqual(slotsOf(swot).map((q) => q.label), ['Strengths', 'Weaknesses', 'Opportunities', 'Threats']);
  assert.equal(swot.slots.a.label, 'Weaknesses');
  assert.equal(swot.slots.r.label, 'Threats');
  assert.equal(framework('scot').slots.a.label, 'Challenges');
  assert.equal(framework('nope').id, 'soar');

  const doc = { plans: { p1: { id: 'p1', framework: 'swot' }, p2: { id: 'p2' } }, cards: {} };
  assert.equal(frameworkOf(doc, 'p1').id, 'swot');
  assert.equal(frameworkOf(doc, 'p2').id, 'soar');
  assert.equal(frameworkOf(doc, 'missing').id, 'soar');
  assert.equal(cardSlot(doc, { planId: 'p1', quadrant: 'a' }).label, 'Weaknesses');
  assert.equal(cardSlot(doc, { planId: 'p2', quadrant: 'a' }).label, 'Aspirations');
  assert.equal(planSlots(doc, 'p2')[3].label, 'Results');
  // Only SOAR's R is the results framework.
  assert.deepEqual(FRAMEWORKS.filter((f) => f.results).map((f) => f.id), ['soar']);
});

test('the screen is called Situational analysis, in English and French', () => {
  assert.equal(en['plan.swNav.soarBoard'], 'Situational analysis');
  assert.equal(fr['plan.swNav.soarBoard'], 'Analyse de situation');
  assert.equal(fr['plan.fw.swot.short'], 'FFOM');
});
