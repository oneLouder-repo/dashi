// Ontologies for the NS AI tools: packs, tagging, crosswalks, the sector guard and scope check, loaders, the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE, SECTOR_PROFILES, indexPack, pathOf, tagAll, tagText, sectorGuard, scopeCheck, drift, groundedPrompt, parseOntology, parseTable, ontologyPicture } from '../src/ai/ontology.js';
import { SECTOR_CLIENTS } from '../src/platform/clients/sectorOrgs.js';
import { CLIENT_ORGS } from '../src/platform/clients/index.js';
import { policyRules, policyHits } from '../src/ai/proxy.js';

const load = async (ids) => Promise.all(ids.map(async (id) => indexPack(await CATALOGUE.find((c) => c.id === id).load())));

test('every bundled pack loads, names its licence and source, and its concepts hang together', async () => {
  for (const c of CATALOGUE.filter((x) => x.bundled)) {
    const ix = indexPack(await c.load());
    assert.equal(ix.id, c.id);
    assert.ok(ix.licence && ix.name && ix.concepts.length > 10, c.id);
    for (const k of ix.concepts) for (const b of k.broader) assert.ok(ix.byId.has(b), `${c.id}: ${k.id} → ${b}`);
  }
  // Licensed terminologies are never bundled.
  for (const id of ['snomed-ct', 'icd-10-ca', 'loinc']) assert.ok(!CATALOGUE.find((c) => c.id === id).bundled);
});

test('plain words land on the standard through the practice vocabulary', async () => {
  const packs = await load(SECTOR_PROFILES.law.packs);
  const tags = tagAll('Draft a retainer letter for a will and power of attorney.', packs);
  const words = tags.find((t) => t.pack.id === 'law-practice').tags.map((t) => t.label);
  assert.ok(words.includes('Power of attorney') && words.includes('Retainer'));
  const lmss = tags.find((t) => t.pack.id === 'sali-lmss').tags;
  assert.ok(lmss.some((t) => t.label === 'Estates, Gifts, and Trusts Law' && t.via), 'crosswalk to SALI LMSS');
  // Longest first: "power of attorney" is one concept, not "attorney" as well.
  assert.equal(words.filter((w) => /attorney/i.test(w)).length, 1);
});

test('the law guard stops privileged material and masks a SIN', async () => {
  const packs = await load(SECTOR_PROFILES.law.packs);
  const text = 'Our client told us in a privileged meeting; her SIN is 123 456 789.';
  const g = sectorGuard(text, SECTOR_PROFILES.law, tagAll(text, packs));
  assert.ok(g.stopped);
  assert.ok(g.hits.some((x) => x.id === 'privilege'));
  assert.match(g.safer, /\[SIN\]/);
  assert.doesNotMatch(g.safer, /123 456 789/);
});

test('the health guard masks a health card and stops a named patient with a condition', async () => {
  const packs = await load(SECTOR_PROFILES.health.packs);
  const text = SECTOR_PROFILES.health.examples[2];
  const g = sectorGuard(text, SECTOR_PROFILES.health, tagAll(text, packs));
  assert.match(g.safer, /\[health card\]/);
  assert.ok(g.stopped && g.hits.some((x) => x.id === 'patient-record'));
  assert.ok(g.hits.some((x) => x.id === 'dpv-sensitive'), 'DPV sees health data');
  const ok = SECTOR_PROFILES.health.examples[1];
  assert.equal(sectorGuard(ok, SECTOR_PROFILES.health, tagAll(ok, packs)).stopped, false, 'a template with placeholders goes');
});

test('the scope check flags doses, diagnoses, legal advice and citations, line by line', () => {
  const h = scopeCheck('Start metformin 500 mg twice daily.\nBring your glucose log.\nYou have type 2 diabetes.', SECTOR_PROFILES.health);
  assert.deepEqual(h.map((l) => l.flags.map((f) => f.id)), [['dose'], [], ['diagnosis']]);
  const l = scopeCheck('You should sue the landlord.\nSee Smith v. Jones.\nBring your lease.', SECTOR_PROFILES.law);
  assert.deepEqual(l.map((x) => x.flags.map((f) => f.id)), [['advice'], ['citation'], []]);
});

test('drift shows what the answer brought in, and the grounded prompt names the concepts', async () => {
  const packs = await load(['clinic-practice']);
  const p = tagAll('Plan a flu clinic.', packs), a = tagAll('Plan a flu clinic and book follow-up visits for patients.', packs);
  const d = drift(p, a)[0];
  assert.ok(d.added.some((t) => t.label === 'Visit') && d.kept.some((t) => t.label === 'Immunization'));
  const prompt = groundedPrompt('Plan a flu clinic.', p, { profile: SECTOR_PROFILES.health });
  assert.match(prompt, /Concepts in play/);
  assert.match(prompt, /Immunization/);
  assert.match(prompt, /medical advice/);
});

test('own files load: CSV with groups, SNOMED RF2 descriptions, JSON; RDF/XML needs a parser', () => {
  const loinc = parseTable('LOINC_NUM,COMPONENT,LONG_COMMON_NAME,CLASS\n4548-4,Hemoglobin A1c,Hemoglobin A1c/Hemoglobin.total in Blood,CHEM\n2345-7,Glucose,Glucose [Mass/volume] in Serum or Plasma,CHEM');
  assert.equal(loinc.length, 3);
  assert.deepEqual(loinc[1].broader, ['group:CHEM']);
  const rf2 = parseOntology('id\teffectiveTime\tactive\tmoduleId\tconceptId\tlanguageCode\ttypeId\tterm\tcaseSignificanceId\n1\t2026\t1\tm\t44054006\ten\tt\tDiabetes mellitus type 2\tc\n2\t2026\t0\tm\t1\ten\tt\tRetired\tc', 'sct2_Description.txt');
  assert.equal(rf2.concepts.length, 1);
  assert.equal(rf2.concepts[0].id, '44054006');
  assert.ok(rf2.own && rf2.id.startsWith('own:'));
  const ix = indexPack(parseOntology(JSON.stringify({ name: 'Mine', concepts: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta clinic', broader: ['a'] }] }), 'mine.json'));
  assert.equal(ix.name, 'Mine');
  assert.deepEqual(pathOf(ix, 'b').map((c) => c.label), ['Alpha', 'Beta clinic']);
  assert.equal(tagText('the beta clinic opens', ix)[0].label, 'Beta clinic');
  assert.throws(() => parseOntology('<rdf:RDF/>', 'x.owl', { DOMParser: null }), /browser/);
  assert.throws(() => parseOntology('nothing,here', 'x.csv'), /No concepts/);
});

test('the picture places prompt and answer concepts with their branches', async () => {
  const [fhir] = await load(['hl7-fhir-r4']);
  const pic = ontologyPicture(fhir, ['Patient', 'Condition'], ['Condition', 'CarePlan']);
  const from = Object.fromEntries(pic.nodes.map((n) => [n.id, n.from]));
  assert.equal(from.Patient, 'prompt');
  assert.equal(from.Condition, 'both');
  assert.equal(from.CarePlan, 'answer');
  assert.equal(from.Clinical, 'path');
  assert.equal(pic.edges.length, pic.nodes.length - new Set(pic.nodes.filter((n) => n.depth === 1).map((n) => n.id)).size);
  assert.deepEqual(ontologyPicture(fhir, [], []), { nodes: [], edges: [] });
});

test('the law office, the clinic, the school board and the hardware store are made-up client orgs with their profile and an enforced AI policy', () => {
  for (const c of SECTOR_CLIENTS) {
    assert.ok(CLIENT_ORGS.some((o) => o.id === c.id));
    const { docs } = c.bundle();
    assert.ok(['law', 'health', 'education', 'small-business'].includes(docs.org.aiProfile));
    assert.ok(docs.org.plugins.ai && docs.org.plugins.rhizome);
    assert.match(docs.org.description, /made up/);
    assert.ok(Object.values(docs.org.staff).every((s) => s.email.endsWith('.example')));
    const rules = policyRules(docs['plugin/ai-policy']);
    assert.ok(rules.some((r) => r.level === 'block'));
  }
  const law = policyRules(SECTOR_CLIENTS[0].bundle().docs['plugin/ai-policy']);
  assert.ok(policyHits('This is without prejudice.', law).some((r) => r.level === 'block'), 'the proxy blocks privileged words');
});
