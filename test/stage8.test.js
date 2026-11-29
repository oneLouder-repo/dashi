import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, SMALL_BUSINESS, NONPROFIT, MUNICIPAL, VOCAB_NAMES, installPlan, packAllowed, profileCards } from '../src/ai/profiles.js';
import { policyHits, policyRules } from '../src/ai/proxy.js';
import { CATALOGUE, SECTOR_PROFILES, sectorGuard, scopeCheck, indexPack } from '../src/ai/ontology.js';
import { SCAFFOLDS } from '../src/platform/pluginRegistry.js';
import { gatherAssets, blankAssets } from '../src/platform/assetHub.js';

const fieldsOf = (docName, coll) => SCAFFOLDS.flatMap((p) => p.dataModel?.docs ?? []).find((d) => d.name === docName)?.collections.find((c) => c.id === coll)?.fields ?? [];

test('the small business, non-profit and municipal packs are on the shelf and fit the tools’ own fields', async () => {
  for (const pack of [SMALL_BUSINESS, NONPROFIT, MUNICIPAL]) {
    assert.ok(PACKS.includes(pack) && !pack.soon && pack.example);
    assert.equal(packAllowed(pack, 'free'), false);
    assert.equal(packAllowed(pack, 'standard'), true);
    assert.equal(new Set(pack.items.map((i) => i.key)).size, pack.items.length);
    for (const it of pack.items) for (const f of fieldsOf(it.doc, it.collection)) {
      if (f.options && it.value[f.id]) assert.ok(f.options.includes(it.value[f.id]), `${pack.id}/${it.key}: ${f.id}`);
    }
    for (const v of pack.vocabularies) {
      const entry = CATALOGUE.find((c) => c.id === v);
      assert.ok(entry && VOCAB_NAMES[v], v);
      if (entry.bundled) assert.ok((await entry.load()).concepts.length > 15, `${v} loads`);
    }
  }
  assert.ok(!PACKS.some((p) => p.id === 'indigenous'), 'the Indigenous-led pack is left for co-design on its own terms');
  assert.equal(PACKS.find((p) => p.id === 'codesign').plans, 'all');
  assert.ok(PACKS.find((p) => p.id === 'codesign').placeholder, 'the co-designed kit is a placeholder for now');
});

test('crosswalks from the small business words land on FIBO concepts', async () => {
  const sb = await CATALOGUE.find((c) => c.id === 'small-business').load();
  const fibo = indexPack(await CATALOGUE.find((c) => c.id === 'fibo-slice').load());
  const labels = new Set([...fibo.byId.values()].map((x) => x.label));
  const same = sb.concepts.flatMap((x) => x.same ?? []);
  assert.ok(same.length >= 4);
  for (const s of same) assert.ok(labels.has(s.split(':').slice(1).join(':')), s);
});

test('each pack stops what it should and lets everyday work through', () => {
  const hits = (pack, t) => policyHits(t, policyRules(installPlan({}, pack).docs['plugin/ai-policy'])).map((r) => r.level).sort();
  assert.deepEqual(hits(SMALL_BUSINESS, 'Here is the card number and CVV, draft a refund email'), ['block']);
  assert.deepEqual(hits(SMALL_BUSINESS, 'What can I write off on my HST return?'), ['stop']);
  assert.deepEqual(hits(SMALL_BUSINESS, 'Write three posts for our spring sale'), []);
  assert.deepEqual(hits(NONPROFIT, 'Summarise these case notes for the board'), ['block']);
  assert.deepEqual(hits(NONPROFIT, 'Rank the applicants for the bursary'), ['block']);
  assert.deepEqual(hits(NONPROFIT, 'Draft our final report to the foundation'), ['stop']);
  assert.deepEqual(hits(MUNICIPAL, 'Summarise the in camera discussion'), ['block']);
  assert.deepEqual(hits(MUNICIPAL, 'Help with this FOI request'), ['stop']);
  assert.deepEqual(hits(MUNICIPAL, 'Write a notice about snow clearing'), []);
});

test('the sector guards mask and stop, and the scope checks flag what a person should decide', () => {
  const sb = SECTOR_PROFILES['small-business'];
  const g = sectorGuard(sb.examples[2], sb);
  assert.ok(!g.safer.includes('4111'), 'card number masked');
  assert.equal(sectorGuard(sb.examples[0], sb).hits.length, 0);
  assert.equal(scopeCheck('You can write off the whole truck.\nSales were up in May.', sb).filter((l) => l.flags.length).length, 1);
  const np = SECTOR_PROFILES.nonprofit;
  assert.ok(sectorGuard(np.examples[2], np).stopped);
  assert.equal(sectorGuard(np.examples[1], np).stopped, false);
  assert.ok(scopeCheck('Our program ended hunger in the county.', np)[0].flags.some((f) => f.id === 'overclaim'));
  const mu = SECTOR_PROFILES.municipal;
  const m = sectorGuard(mu.examples[2], mu);
  assert.ok(!m.safer.includes('04512378') && m.stopped);
  assert.equal(sectorGuard(mu.examples[0], mu).stopped, false);
  assert.ok(scopeCheck('The permit should be approved.', mu)[0].flags.some((f) => f.id === 'decision'));
});

test('installed profiles are first-order assets, with version, licence and sign-off', () => {
  const ai = { profiles: { 'small-business': { ...installPlan({}, SMALL_BUSINESS, { at: '2026-11-29T12:00:00Z', by: 'a', signedBy: 'a' }).record } } };
  const [pc] = profileCards(ai, { staffName: () => 'Alex' });
  assert.deepEqual(pc.ref, { type: 'profile', id: 'small-business' });
  assert.equal(pc.card.kindLabel, 'AI profile');
  assert.match(pc.card.sub, /Version 1\.0 · 17 records · signed off by Alex/);
  assert.match(pc.card.description, /MIT/);
  const cards = gatherAssets(blankAssets(), { ai, org: { staff: {} } }, { plugins: new Set(['ai']) });
  const asset = cards.find((c) => c.key === 'profile:small-business');
  assert.ok(asset && asset.source === 'profile' && asset.tagsFrom.includes('ai profile'));
  assert.equal(gatherAssets(blankAssets(), { ai }, { plugins: new Set(['mapper']) }).some((c) => c.source === 'profile'), false, 'only with the AI plugin on');
});
