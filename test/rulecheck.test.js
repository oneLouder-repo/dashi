// weaveAI › Rule check: policy rules as small checkable rules, and clashes between them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRules, checkText, contradictions, ruleText, stem } from '../src/ai/rulecheck.js';

const policy = { collections: { rules: {
  r1: { id: 'r1', useCase: 'Thank-you letters to donors', light: 'Green: fine with care', words: 'donor, thank you', safeguards: 'No amounts' },
  r2: { id: 'r2', useCase: 'Donor lists and giving history', light: 'Red: don’t', words: 'donors, giving history' },
  r3: { id: 'r3', useCase: 'Screening job applicants', light: 'Amber: hold', words: 'applicant, résumé' },
  r4: { id: 'r4', useCase: 'Ranking applicants', light: 'Red: don’t', words: 'applicants, rank' },
  r5: { id: 'r5', useCase: 'Health details', light: 'Amber: hold', words: '' },
} } };

test('rule check: compile the policy, with green rules too, and write them out', () => {
  const rules = compileRules(policy);
  assert.equal(rules.length, 5);
  assert.deepEqual(rules.map((r) => r.level), ['go', 'block', 'stop', 'block', 'stop']);
  assert.equal(ruleText(rules[1]), 'refuse(prompt) :- mentions(prompt, "donors") ; mentions(prompt, "giving history").');
  assert.match(ruleText(rules[4]), /never fires/);
  assert.equal(stem('Policies'), 'policy');
  assert.equal(stem('donors'), 'donor');
  assert.equal(stem('class'), 'class');
});

test('rule check: fire on words and on concepts, the strictest wins', () => {
  const rules = compileRules(policy);
  const a = checkText(rules, 'Draft a thank you note to our donor Sam.');
  assert.deepEqual(a.fired.map((f) => f.id).sort(), ['r1', 'r2']);
  assert.equal(a.level, 'block');
  const b = checkText(rules, 'Who should we shortlist?', { concepts: [{ label: 'Job applicant', alt: ['Applicant'] }] });
  assert.deepEqual(b.fired.map((f) => [f.id, f.via]), [['r3', 'concept'], ['r4', 'concept']]);
  assert.equal(checkText(rules, 'Plan the spring newsletter.').level, null);
});

test('rule check: clashes, overlaps and silent rules', () => {
  const found = contradictions(compileRules(policy));
  assert.deepEqual(found.map((x) => x.kind), ['clash', 'overlap', 'silent']);
  assert.equal(found[0].a.id, 'r1');
  assert.equal(found[0].b.id, 'r2');
  assert.match(found[0].why, /can’t hold/);
  assert.equal(found[1].word, 'applicant');
  assert.match(found[2].why, /no flag words/);
});
