/**
 * Sector profiles (AI governance, stage 1): packs an org installs into the
 * AI tools it already has. Pure: no storage, no DOM, so the page and the
 * tests share it.
 *
 * A pack is plain data:
 *   { id, version, name, sector, summary, example: true, plans: ['free', …] | 'all',
 *     licence, sources: [{ label, url }], vocabularies: [ontology pack ids],
 *     items: [{ key, doc, collection, value }] }
 *
 * Each item lands as a record in one of the AI tools' documents (AI Policy
 * Studio, AI Use Register, Prompt Commons), marked with where it came from:
 *   record.fromPack = { id, version, key, hash }
 * `hash` is of the pack's own fields, so Dashi can tell whether the org has
 * changed a record since: changed records are never overwritten or removed.
 *
 * The AI plugin's document keeps what is installed:
 *   ai.profiles[packId] = { version, at, by, signedBy, items: [{ doc, collection, id }] }
 *
 *   installPlan(docs, pack, { at, by, signedBy, installed })
 *     → { docs: { [name]: doc }, record, added, updated, kept, removed }
 *   uninstallPlan(docs, installed) → { docs, removed, kept }
 *   changedFromPack(record) → boolean
 */

/** The tools a pack writes into: document name → what people call it. */
export const PACK_TARGETS = {
  'plugin/ai-policy': 'AI Policy Studio',
  'plugin/ai-register': 'AI Use Register',
  'plugin/prompt-commons': 'Prompt Commons',
};

/** Sector packs need Organization (standard) and up; Blank is on every plan (d, 2026-11-29). */
export const SECTOR_PLANS = ['standard', 'network', 'custom'];

const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
    : JSON.stringify(v ?? null));
/** A short fingerprint of a value (FNV-1a over its stable JSON). */
export function fingerprint(v) {
  let x = 0x811c9dc5;
  for (const ch of stable(v)) { x ^= ch.charCodeAt(0); x = Math.imul(x, 0x01000193) >>> 0; }
  return x.toString(16).padStart(8, '0');
}

/** The record id a pack item gets, the same in every org, so upgrades find it. */
export const recordId = (packId, key) => `pk-${packId}-${key}`;

/** The pack's own fields of a record, as they stand now. */
const fieldsOf = (record, value) => Object.fromEntries(Object.keys(value).map((k) => [k, record?.[k] ?? null]));

/** Whether the org has changed a record since the pack put it there. */
export function changedFromPack(record) {
  const from = record?.fromPack;
  if (!from?.hash || !from.fields) return false;
  return fingerprint(fieldsOf(record, Object.fromEntries(from.fields.map((k) => [k, true])))) !== from.hash;
}

/** Whether an org on this plan may install the pack. */
export const packAllowed = (pack, tier) => pack.plans === 'all' || (pack.plans ?? SECTOR_PLANS).includes(tier);

const blankDoc = (name) => ({ id: name, collections: {} });
const clone = (v) => JSON.parse(JSON.stringify(v));

/**
 * What installing (or upgrading to) a pack changes. `docs` holds the target
 * documents as they are (missing ones start empty); only changed documents
 * come back. Records the org changed are kept as they are, and listed.
 */
export function installPlan(docs, pack, { at = new Date().toISOString(), by = null, signedBy = null, installed = null } = {}) {
  const out = {};
  const docOf = (name) => (out[name] ??= clone(docs[name] ?? blankDoc(name)));
  const added = []; const updated = []; const kept = []; const removed = [];
  const items = [];
  const touched = new Set();
  for (const it of pack.items ?? []) {
    if (!PACK_TARGETS[it.doc]) continue;
    const id = recordId(pack.id, it.key);
    const d = docOf(it.doc);
    d.collections ??= {};
    const coll = (d.collections[it.collection] ??= {});
    const now = coll[id];
    const fresh = { ...clone(it.value), id, createdAt: now?.createdAt ?? at, updatedAt: at, updatedBy: by,
      fromPack: { id: pack.id, version: pack.version, key: it.key, fields: Object.keys(it.value), hash: fingerprint(it.value) } };
    if (!now) { coll[id] = fresh; added.push(id); touched.add(it.doc); } else if (changedFromPack(now)) kept.push(id);
    else if (now.fromPack?.hash !== fresh.fromPack.hash || now.fromPack?.version !== pack.version) { coll[id] = fresh; updated.push(id); touched.add(it.doc); }
    items.push({ doc: it.doc, collection: it.collection, id });
  }
  // Items an older version had and this one dropped: gone, unless the org changed them.
  const wanted = new Set(items.map((i) => i.id));
  for (const old of installed?.items ?? []) {
    if (wanted.has(old.id)) continue;
    const rec = docs[old.doc]?.collections?.[old.collection]?.[old.id];
    if (!rec) continue;
    if (changedFromPack(rec)) { kept.push(old.id); continue; }
    delete docOf(old.doc).collections[old.collection][old.id];
    removed.push(old.id);
    touched.add(old.doc);
  }
  // Only documents something actually happened to.
  for (const name of Object.keys(out)) if (!touched.has(name)) delete out[name];
  return { docs: out, record: { version: pack.version, at, by, signedBy, items }, added, updated, kept, removed };
}

/** What taking a pack out changes: its records go, except the ones the org changed (they stay, as the org's own). */
export function uninstallPlan(docs, installed) {
  const out = {};
  const removed = []; const kept = [];
  for (const it of installed?.items ?? []) {
    const rec = docs[it.doc]?.collections?.[it.collection]?.[it.id];
    if (!rec) continue;
    out[it.doc] ??= clone(docs[it.doc]);
    if (changedFromPack(rec)) {
      // Theirs now: keep it, and forget where it came from.
      delete out[it.doc].collections[it.collection][it.id].fromPack;
      kept.push(it.id);
    } else {
      delete out[it.doc].collections[it.collection][it.id];
      removed.push(it.id);
    }
  }
  return { docs: out, removed, kept };
}

/** How many of a pack's records sit in each tool, and how many the org changed. */
export function packStatus(docs, installed) {
  const per = {};
  let changed = 0;
  for (const it of installed?.items ?? []) {
    const rec = docs[it.doc]?.collections?.[it.collection]?.[it.id];
    if (!rec) continue;
    per[it.doc] = (per[it.doc] ?? 0) + 1;
    if (changedFromPack(rec)) changed += 1;
  }
  return { per, changed };
}

const P = 'plugin/ai-policy';
const R = 'plugin/ai-register';
const C = 'plugin/prompt-commons';

/**
 * Blank: every org's starting point. Dashi's own literacy checks already run
 * on every prompt; this adds the principles and the few rules almost every
 * organisation agrees on, in plain words, to edit.
 */
export const BLANK = {
  id: 'blank', version: '1.0', name: 'Blank', sector: 'Any organisation', example: true, plans: 'all',
  summary: 'The starting point for any organisation: three principles, the uses nearly everyone agrees on, and two starter prompts. Dashi’s own checks for personal data run on every prompt either way.',
  licence: 'Example, written for Dashi (CC BY 4.0)',
  sources: [{ label: 'W3C Data Privacy Vocabulary (DPV)', url: 'https://w3id.org/dpv' }, { label: 'W3C ODRL', url: 'https://www.w3.org/TR/odrl-model/' }],
  vocabularies: ['dpv'],
  items: [
    { key: 'principle-people-decide', doc: P, collection: 'principles', value: { title: 'People decide', statement: 'AI drafts, summarises and suggests. A person reads it, checks it and decides. Nothing goes out in our name without a person’s yes.', why: 'We answer for what we publish and for decisions about people.' } },
    { key: 'principle-care', doc: P, collection: 'principles', value: { title: 'Care with people’s information', statement: 'Personal, health and community-held information stays out of AI tools unless our policy and the people concerned say otherwise.', why: 'Trust is what lets people share with us at all.' } },
    { key: 'principle-honest', doc: P, collection: 'principles', value: { title: 'Say when AI helped', statement: 'When AI helped make something we publish, we say so in plain words.', why: 'People should know what they are reading.' } },
    { key: 'rule-drafting', doc: P, collection: 'rules', value: { useCase: 'Drafting and plain-language rewrites of public text', light: 'Green: go ahead', dataAllowed: ['Public information'], safeguards: 'A person reads it before it goes out.', words: [], owner: '' } },
    { key: 'rule-decisions', doc: P, collection: 'rules', value: { useCase: 'Deciding who gets a service, a grant or a job', light: 'Red: not here', dataAllowed: [], safeguards: 'Decisions about people are made by people. AI may help organise information, never rank or screen people.', words: ['shortlist', 'screen applicants', 'rank applicants', 'rank candidates', 'who should get'], owner: '' } },
    { key: 'rule-personal', doc: P, collection: 'rules', value: { useCase: 'Anything with a named person’s details', light: 'Amber: with care', dataAllowed: ['Information the person agreed to share'], safeguards: 'Take names out first, or check the person agreed. A person who looks after AI reviews it.', words: ['case notes', 'client file', 'personnel file'], owner: '' } },
    { key: 'prompt-plain', doc: C, collection: 'prompts', value: { title: 'Plain-language rewrite', task: 'Plain language', prompt: 'Rewrite this so a 12-year-old could follow it. Keep every fact. Short sentences, everyday words, no jargon:\n\n[paste public text]', tool: '', example: '', tested: false, dataOk: 'Public data only' } },
    { key: 'prompt-summary', doc: C, collection: 'prompts', value: { title: 'Meeting summary, actions first', task: 'Summarise', prompt: 'Summarise these meeting notes. Start with decisions and actions (who, what, by when), then a short paragraph of discussion. Leave out names of people who aren’t staff:\n\n[paste notes]', tool: '', example: '', tested: false, dataOk: 'Internal data' } },
    { key: 'tool-claude', doc: R, collection: 'tools', value: { name: 'Claude, through Dashi', vendor: 'Anthropic', url: '', cost: 0, free: false, dataHome: 'United States', status: 'Approved' } },
  ],
};

/** The shelf. Sector packs land in later stages; they show as coming so orgs know what's ahead. */
export const PACKS = [
  BLANK,
  { id: 'law', name: 'Law office', sector: 'Legal', soon: true, plans: SECTOR_PLANS, summary: 'Privilege, client and matter names, limitation dates. SALI LMSS, CUAD, Accord Project, LegalRuleML.' },
  { id: 'health', name: 'Healthcare network', sector: 'Health', soon: true, plans: SECTOR_PLANS, summary: 'Patient details, diagnoses, clinical decisions. FHIR, LOINC, ICD-10-CA; SNOMED CT with your own licence.' },
  { id: 'education', name: 'Education', sector: 'Education', soon: true, plans: SECTOR_PLANS, summary: 'Student records, minors, assessment, academic integrity. CASE and Open Badges.' },
  { id: 'nonprofit', name: 'Non-profit and charity', sector: 'Community', soon: true, plans: SECTOR_PLANS, summary: 'Donor data, beneficiary stories, funder reporting.' },
  { id: 'municipal', name: 'Municipal and local government', sector: 'Public', soon: true, plans: SECTOR_PLANS, summary: 'Citizen records, access requests, procurement, council minutes, algorithmic impact.' },
  { id: 'indigenous', name: 'Indigenous-led organisations', sector: 'Community', soon: true, plans: SECTOR_PLANS, summary: 'OCAP and CARE first; community-held knowledge never sent. Co-designed with communities, not a template.' },
];
