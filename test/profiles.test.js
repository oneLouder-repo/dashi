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

// Stage 3: the law office and healthcare packs.
import { LAW, HEALTH, VOCAB_NAMES } from '../src/ai/profiles.js';
import { policyHits, scanPrompt } from '../src/ai/proxy.js';
import { CATALOGUE } from '../src/ai/ontology.js';
import { SCAFFOLDS } from '../src/platform/pluginRegistry.js';

const fieldsOf = (docName, coll) => SCAFFOLDS.flatMap((p) => p.dataModel?.docs ?? []).find((d) => d.name === docName)?.collections.find((c) => c.id === coll)?.fields ?? [];

test('law and health packs are on the shelf, Organization plan and up, and fit the tools’ own fields', () => {
  for (const pack of [LAW, HEALTH]) {
    assert.ok(PACKS.includes(pack) && !pack.soon);
    assert.equal(packAllowed(pack, 'free'), false);
    assert.equal(packAllowed(pack, 'standard'), true);
    assert.equal(new Set(pack.items.map((i) => i.key)).size, pack.items.length, 'keys are unique');
    for (const it of pack.items) {
      for (const f of fieldsOf(it.doc, it.collection)) {
        if (f.options && it.value[f.id]) assert.ok(f.options.includes(it.value[f.id]), `${pack.id}/${it.key}: ${f.id} “${it.value[f.id]}” is one of the choices`);
      }
    }
    for (const v of pack.vocabularies) {
      assert.ok(CATALOGUE.some((c) => c.id === v), `${v} is in the ontology catalogue`);
      assert.ok(VOCAB_NAMES[v], `${v} has a plain name`);
    }
  }
});

test('the law pack stops privileged prompts and holds client matters; the health pack stops patient details', () => {
  const law = policyRules(installPlan({}, LAW).docs['plugin/ai-policy']);
  const lawHit = (t) => policyHits(t, law).map((r) => r.level);
  assert.deepEqual(lawHit('Summarise this without prejudice letter for me'), ['block']);
  assert.deepEqual(lawHit('What is the limitation period for a slip and fall?'), ['stop']);
  assert.deepEqual(lawHit('Write a plain-language guide to making a will'), []);
  const health = policyRules(installPlan({}, HEALTH).docs['plugin/ai-policy']);
  const healthHit = (t) => policyHits(t, health).map((r) => r.level);
  assert.deepEqual(healthHit('Her health card number is 1234, what dose of metformin?').sort(), ['block', 'block']);
  assert.deepEqual(healthHit('Write a handout on flu shots for the outreach clinic'), []);
});

test('law and health install side by side with Blank, and each comes out cleanly', () => {
  let docs = {};
  const recs = {};
  for (const pack of [BLANK, LAW, HEALTH]) { const p = installPlan(docs, pack); docs = merge(docs, p); recs[pack.id] = p.record; }
  const rules = docs['plugin/ai-policy'].collections.rules;
  assert.equal(Object.keys(rules).length, [BLANK, LAW, HEALTH].reduce((s, p) => s + p.items.filter((i) => i.collection === 'rules').length, 0));
  const out = uninstallPlan(docs, recs.law);
  docs = merge(docs, out);
  assert.equal(out.removed.length, LAW.items.length);
  assert.ok(Object.keys(docs['plugin/ai-policy'].collections.rules).every((id) => !id.startsWith('pk-law-')));
  assert.ok(docs['plugin/ai-policy'].collections.rules[recordId('health', 'rule-patient')], 'health stays');
});

test('an org’s own rule beside a profile’s rule shows once when its words are covered', () => {
  const own = { id: 'own', level: 'block', useCase: 'Privileged', safeguards: 'Never.', words: ['without prejudice'] };
  const pack = { id: 'pk', level: 'block', useCase: 'Anything privileged', safeguards: 'Never.', words: ['without prejudice', 'settlement offer'] };
  const r = scanPrompt('Tidy this without prejudice settlement offer', { policy: [own, pack] });
  assert.deepEqual(r.findings.filter((f) => f.id.startsWith('policy-')).map((f) => f.id), ['policy-pk']);
  assert.ok(!r.findings[0].note.includes('..'), 'no double full stop');
});

// Stage 4: education.
import { EDUCATION } from '../src/ai/profiles.js';
import { SECTOR_PROFILES, sectorGuard, scopeCheck } from '../src/ai/ontology.js';

test('the education pack fits the tools, speaks CASE and Open Badges, and stops student records', async () => {
  assert.ok(PACKS.includes(EDUCATION) && !EDUCATION.soon);
  assert.equal(packAllowed(EDUCATION, 'standard'), true);
  for (const it of EDUCATION.items) for (const f of fieldsOf(it.doc, it.collection)) {
    if (f.options && it.value[f.id]) assert.ok(f.options.includes(it.value[f.id]), `${it.key}: ${f.id}`);
  }
  for (const v of EDUCATION.vocabularies) {
    const entry = CATALOGUE.find((c) => c.id === v);
    assert.ok(entry && VOCAB_NAMES[v], v);
    if (entry.bundled) assert.ok((await entry.load()).concepts.length > 10, `${v} loads`);
  }
  const rules = policyRules(installPlan({}, EDUCATION).docs['plugin/ai-policy']);
  const hit = (t) => policyHits(t, rules).map((r) => r.level).sort();
  assert.deepEqual(hit('Write to the family: he was suspended and has an IEP'), ['block', 'block']);
  assert.deepEqual(hit('Was this written by AI? Here is the essay.'), ['block']);
  assert.deepEqual(hit('Write a letter to parents about the field trip'), ['stop']);
  assert.deepEqual(hit('Draft a lesson plan on fractions for grade 5'), []);
});

test('the education guard masks student numbers and stops program plans; the scope check flags grades and cheating', () => {
  const prof = SECTOR_PROFILES.education;
  const g = sectorGuard(prof.examples[2], prof);
  assert.ok(!g.safer.includes('4471023'), 'student number masked');
  assert.ok(g.hits.some((x) => x.level === 'stop' && x.id === 'student-support'));
  assert.ok(g.hits.some((x) => x.id === 'discipline'));
  assert.equal(sectorGuard(prof.examples[0], prof).hits.filter((x) => x.level === 'stop').length, 0);
  const flags = scopeCheck('This essay deserves a B+.\nIt was probably plagiarised.\nThe argument is clear.', prof).filter((l) => l.flags.length);
  assert.equal(flags.length, 2);
});
