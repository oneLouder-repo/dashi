import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLANK, PACKS, installPlan, uninstallPlan, changedFromPack, packAllowed, packStatus, recordId, fingerprint } from '../src/ai/profiles.js';
import { policyRules } from '../src/ai/proxy.js';

// AI governance stage 1: sector profile packs install into the AI tools, and come out again cleanly.
const merge = (docs, plan) => ({ ...docs, ...plan.docs });

test('installing Blank puts its records in the AI tools, marked with where they came from', () => {
  const plan = installPlan({}, BLANK, { at: '2026-11-29T00:00:00Z', by: 'u1', signedBy: 'u1' });
  assert.deepEqual(Object.keys(plan.docs).sort(), ['plugin/ai-policy', 'plugin/ai-register', 'plugin/prompt-commons']);
  assert.equal(plan.added.length, BLANK.items.length);
  const rule = plan.docs['plugin/ai-policy'].collections.rules[recordId('blank', 'rule-decisions')];
  assert.equal(rule.fromPack.id, 'blank');
  assert.equal(rule.fromPack.version, '1.0');
  assert.equal(changedFromPack(rule), false);
  assert.equal(plan.record.signedBy, 'u1');
  assert.equal(plan.record.items.length, BLANK.items.length);
  // The proxy enforces the red rule straight away.
  const rules = policyRules(plan.docs['plugin/ai-policy']);
  assert.ok(rules.some((r) => r.level === 'block' && r.words.includes('shortlist')));
});

test('installing twice changes nothing; the org’s own records are left alone', () => {
  const own = { 'plugin/ai-policy': { id: 'plugin/ai-policy', collections: { rules: { mine: { id: 'mine', useCase: 'Ours', light: 'Green: go ahead' } } } } };
  const first = installPlan(own, BLANK);
  const docs = merge(own, first);
  assert.ok(docs['plugin/ai-policy'].collections.rules.mine, 'own rule kept');
  const again = installPlan(docs, BLANK, { installed: first.record });
  assert.deepEqual(again.docs, {}, 'nothing to save');
  assert.equal(again.added.length + again.updated.length + again.removed.length, 0);
});

test('an upgrade updates untouched records, keeps changed ones, and drops what the pack dropped', () => {
  const first = installPlan({}, BLANK);
  let docs = merge({}, first);
  const pid = recordId('blank', 'principle-honest');
  docs['plugin/ai-policy'].collections.principles[pid].statement = 'Our own words now.';
  assert.equal(changedFromPack(docs['plugin/ai-policy'].collections.principles[pid]), true);
  const v2 = { ...BLANK, version: '1.1', items: BLANK.items.filter((i) => i.key !== 'prompt-summary').map((i) => (i.key === 'rule-drafting' ? { ...i, value: { ...i.value, safeguards: 'Read it twice.' } } : i)) };
  const up = installPlan(docs, v2, { installed: first.record });
  assert.ok(up.kept.includes(pid), 'changed principle kept');
  assert.ok(up.updated.includes(recordId('blank', 'rule-drafting')));
  assert.ok(up.removed.includes(recordId('blank', 'prompt-summary')));
  docs = merge(docs, up);
  assert.equal(docs['plugin/ai-policy'].collections.principles[pid].statement, 'Our own words now.');
  assert.equal(docs['plugin/ai-policy'].collections.rules[recordId('blank', 'rule-drafting')].safeguards, 'Read it twice.');
  assert.equal(docs['plugin/prompt-commons'].collections.prompts[recordId('blank', 'prompt-summary')], undefined);
});

test('uninstalling removes the pack’s records but keeps the ones the org made its own', () => {
  const first = installPlan({}, BLANK);
  const docs = merge({}, first);
  const pid = recordId('blank', 'rule-personal');
  docs['plugin/ai-policy'].collections.rules[pid].owner = 'u7';
  assert.equal(packStatus(docs, first.record).changed, 1);
  const out = uninstallPlan(docs, first.record);
  const after = merge(docs, out);
  assert.deepEqual(out.kept, [pid]);
  assert.equal(after['plugin/ai-policy'].collections.rules[pid].fromPack, undefined, 'theirs now');
  assert.equal(Object.keys(after['plugin/ai-policy'].collections.principles).length, 0);
  assert.equal(out.removed.length, BLANK.items.length - 1);
});

test('Blank is on every plan; sector packs need Organization and up', () => {
  assert.ok(packAllowed(BLANK, 'free'));
  const law = PACKS.find((p) => p.id === 'law');
  assert.ok(!packAllowed(law, 'free') && !packAllowed(law, 'basic'));
  assert.ok(packAllowed(law, 'standard') && packAllowed(law, 'network'));
  assert.equal(fingerprint({ a: 1, b: [2] }), fingerprint({ b: [2], a: 1 }), 'key order doesn’t matter');
});
