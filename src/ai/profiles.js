import { t } from '../i18n/index.js';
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
  sources: [{ label: t('ai.profiles.w3cDataPrivacyVocabularyDpv'), url: 'https://w3id.org/dpv' }, { label: t('ai.profiles.w3cOdrl'), url: 'https://www.w3.org/TR/odrl-model/' }],
  vocabularies: ['dpv-pd'],
  items: [
    { key: 'principle-people-decide', doc: P, collection: 'principles', value: { title: t('ai.profiles.peopleDecide'), statement: 'AI drafts, summarises and suggests. A person reads it, checks it and decides. Nothing goes out in our name without a person’s yes.', why: 'We answer for what we publish and for decisions about people.' } },
    { key: 'principle-care', doc: P, collection: 'principles', value: { title: t('ai.profiles.careWithPeoplesInformation'), statement: 'Personal, health and community-held information stays out of AI tools unless our policy and the people concerned say otherwise.', why: 'Trust is what lets people share with us at all.' } },
    { key: 'principle-honest', doc: P, collection: 'principles', value: { title: t('ai.profiles.sayWhenAiHelped'), statement: 'When AI helped make something we publish, we say so in plain words.', why: 'People should know what they are reading.' } },
    { key: 'rule-drafting', doc: P, collection: 'rules', value: { useCase: 'Drafting and plain-language rewrites of public text', light: 'Green: go ahead', dataAllowed: ['Public information'], safeguards: 'A person reads it before it goes out.', words: [], owner: '' } },
    { key: 'rule-decisions', doc: P, collection: 'rules', value: { useCase: 'Deciding who gets a service, a grant or a job', light: 'Red: not here', dataAllowed: [], safeguards: 'Decisions about people are made by people. AI may help organise information, never rank or screen people.', words: ['shortlist', 'screen applicants', 'rank applicants', 'rank candidates', 'who should get'], owner: '' } },
    { key: 'rule-personal', doc: P, collection: 'rules', value: { useCase: 'Anything with a named person’s details', light: 'Amber: with care', dataAllowed: ['Information the person agreed to share'], safeguards: 'Take names out first, or check the person agreed. A person who looks after AI reviews it.', words: ['case notes', 'client file', 'personnel file'], owner: '' } },
    { key: 'prompt-plain', doc: C, collection: 'prompts', value: { title: t('ai.profiles.plainLanguageRewrite'), task: 'Plain language', prompt: 'Rewrite this so a 12-year-old could follow it. Keep every fact. Short sentences, everyday words, no jargon:\n\n[paste public text]', tool: '', example: '', tested: false, dataOk: 'Public data only' } },
    { key: 'prompt-summary', doc: C, collection: 'prompts', value: { title: t('ai.profiles.meetingSummaryActionsFirst'), task: 'Summarise', prompt: 'Summarise these meeting notes. Start with decisions and actions (who, what, by when), then a short paragraph of discussion. Leave out names of people who aren’t staff:\n\n[paste notes]', tool: '', example: '', tested: false, dataOk: 'Internal data' } },
    { key: 'tool-claude', doc: R, collection: 'tools', value: { name: 'Claude, through Dashi', vendor: 'Anthropic', url: '', cost: 0, free: false, dataHome: 'United States', status: 'Approved' } },
  ],
};

const rule = (key, useCase, light, safeguards, words = [], dataAllowed = []) => ({ key, doc: P, collection: 'rules', value: { useCase, light, dataAllowed, safeguards, words, owner: '' } });
const principle = (key, title, statement, why) => ({ key, doc: P, collection: 'principles', value: { title, statement, why } });
const prompt = (key, title, task, text, dataOk) => ({ key, doc: C, collection: 'prompts', value: { title, task, prompt: text, tool: '', example: '', tested: false, dataOk } });
const tool = (key, name, vendor, dataHome, status) => ({ key, doc: R, collection: 'tools', value: { name, vendor, url: '', cost: 0, free: false, dataHome, status } });

/** What people call the vocabularies a pack speaks (ids from src/ai/ontology.js CATALOGUE). */
export const VOCAB_NAMES = {
  'dpv-pd': 'W3C DPV (personal data)', 'law-practice': 'Law office words', 'sali-lmss': 'SALI LMSS', cuad: 'CUAD clause types', legalruleml: 'LegalRuleML',
  'school-practice': 'School words', 'case-badges': 'CASE and Open Badges',
  'small-business': 'Small business words', 'fibo-slice': 'FIBO (finance and business)', 'fibo-full': 'FIBO, whole', 'nonprofit-practice': 'Non-profit words', 'municipal-practice': 'Municipal words',
  'clinic-practice': 'Clinic words', 'hl7-fhir-r4': 'HL7 FHIR R4', loinc: 'LOINC', 'icd-10-ca': 'ICD-10-CA (your licence)', 'snomed-ct': 'SNOMED CT (your licence)',
};

/**
 * Law office: a small general practice. Built from the law-office practice
 * words and SALI LMSS, tried on Tidemark Law (Example). Not legal or
 * professional-conduct advice: the org's law society rules come first.
 */
export const LAW = {
  id: 'law', version: '1.0', name: 'Law office', sector: 'Legal', example: true, plans: SECTOR_PLANS,
  summary: 'For a small law office: privilege and confidences never sent, client and matter details held for a person, limitation dates and legal advice checked by a lawyer, plus starter prompts for plain-language guides and checklists.',
  licence: 'Example, written for Dashi (CC BY 4.0); your law society’s rules come first',
  sources: [
    { label: t('ai.profiles.saliLmss'), url: 'https://sali.org/' },
    { label: t('ai.profiles.cuad'), url: 'https://www.atticusprojectai.org/cuad' },
    { label: t('ai.profiles.oasisLegalruleml'), url: 'https://www.oasis-open.org/committees/legalruleml/' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['law-practice', 'sali-lmss', 'dpv-pd', 'cuad', 'legalruleml'],
  items: [
    principle('principle-confidences', 'Client confidences stay in the office', 'Nothing a client tells us in confidence, and nothing privileged, goes into an AI tool.', 'Privilege belongs to the client, and once it leaks it can’t be taken back.'),
    principle('principle-lawyer', 'A lawyer decides', 'AI drafts and organises. A lawyer reads every word before it reaches a client, a court or the other side, and answers for it.', 'Competence and supervision are a lawyer’s duty, whoever did the first draft.'),
    principle('principle-check-law', 'Check every authority', 'Every case, statute or rule an AI tool names is checked against the source before anyone relies on it.', 'AI tools can invent cases that look real.'),
    rule('rule-privileged', 'Anything privileged, or told in confidence', 'Red: not here', 'Never. It stays in the file.', ['privileged', 'solicitor-client', 'lawyer-client privilege', 'without prejudice', 'in confidence', 'settlement offer', 'settlement figure']),
    rule('rule-trust', 'Trust account records', 'Red: not here', 'Never. The trust ledger stays in the accounting system.', ['trust account', 'trust ledger', 'trust funds']),
    rule('rule-advice', 'Legal advice for a member of the public, without a lawyer’s review', 'Red: not here', 'Legal information in a public guide is fine; advice about someone’s own situation comes from a lawyer.', ['should I sue', 'do I have a case', 'what are my rights', 'legal advice for']),
    rule('rule-client-matter', 'A client’s details with their matter', 'Amber: with care', 'Take out names and file numbers first, or use placeholders. A lawyer reviews it before it is sent.', ['client file', 'file number', 'matter number', 'our client', 'opposing party', 'opposing counsel', 'separation agreement', 'statement of claim'], ['Placeholders', 'Information the client agreed to share']),
    rule('rule-limitation', 'Limitation periods and court deadlines', 'Amber: with care', 'Never rely on an AI date. A lawyer works it out from the statute and the rules of court, and diarises it.', ['limitation period', 'limitation date', 'deadline to sue', 'filing deadline', 'time limit to appeal']),
    rule('rule-research', 'Research questions about the law', 'Amber: with care', 'Check every case and statute it names against the source before relying on it.', ['case law', 'precedent', 'find cases'], ['Public law']),
    rule('rule-guides', 'Plain-language public guides, handouts and checklists', 'Green: go ahead', 'A lawyer checks each one before it is printed or posted.', [], ['Public information', 'Placeholders']),
    rule('rule-contract-review', 'Spotting clause types in a template or a public contract', 'Green: go ahead', 'Templates and public documents only, never a client’s signed agreement; a lawyer decides what any clause means.', [], ['Public information', 'Placeholders']),
    prompt('prompt-statute', 'Plain-language summary of a statute section', 'Plain language', 'Explain this section of the statute in plain language for a member of the public. Say what it covers, who it applies to and what it does not cover. Do not give advice about anyone’s own situation, and end with: “This is legal information, not legal advice.”\n\n[paste the public text of the section]', 'Public data only'),
    prompt('prompt-intake', 'Intake checklist for a new matter type', 'Draft', 'Draft an intake checklist for a new [matter type, such as a simple will] at a small law office. Include the questions to ask, the documents to request, the conflict check, and the limitation dates to note (as blanks for a lawyer to fill). Use placeholders like [client], never real names.', 'No data: general use'),
    prompt('prompt-clauses', 'Find the clause types in a template', 'Analyse data', 'List the clause types in this template agreement (for example: termination, renewal, governing law, limitation of liability, assignment). For each, quote the clause heading and say in one plain sentence what it does. Flag any that seem missing.\n\n[paste a template, not a signed client agreement]', 'Public data only'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-pms-ai', 'The AI built into our practice management system', '', 'Not sure', 'Not approved'),
    tool('tool-research-ai', 'AI in our legal research service', '', 'Not sure', 'Not approved'),
  ],
};

/**
 * Healthcare network: a team-care clinic or a small network of them. Built
 * from the clinic practice words and FHIR, tried on Fernhill clinic (Example).
 * Not clinical or privacy-law advice: the org's privacy officer and
 * regulators come first. SNOMED CT and ICD-10-CA are named, never shipped.
 */
export const HEALTH = {
  id: 'health', version: '1.0', name: 'Healthcare network', sector: 'Health', example: true, plans: SECTOR_PLANS,
  summary: 'For a clinic or a small health network: patient details and charts never sent, doses and diagnoses left to clinicians, templates held for a person, plus starter prompts for plain-language handouts and outreach plans.',
  licence: 'Example, written for Dashi (CC BY 4.0); SNOMED CT and ICD-10-CA need your own licence',
  sources: [
    { label: t('ai.profiles.hl7FhirR4'), url: 'https://hl7.org/fhir/R4/' },
    { label: t('ai.profiles.loinc'), url: 'https://loinc.org/' },
    { label: t('ai.profiles.icd10CaCihi'), url: 'https://www.cihi.ca/en/submit-data-and-view-standards/codes-and-classifications' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd', 'loinc', 'icd-10-ca', 'snomed-ct'],
  items: [
    principle('principle-emr', 'Patient information stays in the record', 'No patient’s name, health card number, chart or condition goes into an AI tool outside the record system.', 'Patients share with us because they trust it stays here.'),
    principle('principle-clinician', 'A clinician decides', 'AI can draft handouts, letters and plans. Diagnosis, treatment and doses are decided by the care team, with the patient.', 'Clinical judgement and accountability stay with people who are licensed for it.'),
    principle('principle-equity', 'Care for everyone', 'We check AI drafts for plain language, for reading level and for who they might leave out.', 'Health information that people can’t use doesn’t help them.'),
    rule('rule-patient', 'Anything about a particular patient', 'Red: not here', 'Never. It stays in the record system.', ['health card', 'health card number', 'chart number', 'chart note', 'diagnosed with', 'his chart', 'her chart', 'their chart']),
    rule('rule-dosing', 'Medication doses or treatment for a particular patient', 'Red: not here', 'A prescriber decides, with the patient, from the clinical references.', ['what dose', 'how much should', 'dosage for', 'should I prescribe', 'increase the dose']),
    rule('rule-diagnosis', 'Diagnosing from symptoms', 'Red: not here', 'Diagnosis is made by a clinician who sees the patient. Public symptom information for a handout is fine.', ['what is wrong with', 'diagnose this', 'could this be cancer', 'differential diagnosis for']),
    rule('rule-results', 'Lab results and test values', 'Amber: with care', 'Take out anything that identifies the patient; a clinician reads any result before it is acted on.', ['lab result', 'test result', 'bloodwork', 'a1c'], ['De-identified information']),
    rule('rule-templates', 'Letter and form templates, with placeholders', 'Amber: with care', 'Placeholders only; the clinician fills them in the record system.', ['referral letter', 'consent form', 'sick note'], ['Placeholders']),
    rule('rule-mental-health', 'Mental health and substance use, about anyone in particular', 'Red: not here', 'Never about a person. General, public information for a handout is fine.', ['suicidal', 'overdose', 'crisis plan for', 'safety plan for']),
    rule('rule-handouts', 'Plain-language handouts and posters', 'Green: go ahead', 'A clinician checks each one before it goes out.', [], ['Public information']),
    rule('rule-ops', 'Planning clinics, schedules and outreach', 'Green: go ahead', 'Numbers and places only, never patients.', [], ['Operations']),
    prompt('prompt-handout', 'Plain-language patient handout', 'Plain language', 'Write a one-page handout about [topic, such as managing blood sugar] for patients of a community clinic. Grade 6 reading level, short sentences, everyday words, a “when to call us” box, and no advice about any one person. Leave a line for the clinician to check sources.', 'Public data only'),
    prompt('prompt-outreach', 'Outreach clinic plan', 'Brainstorm', 'Plan a half-day outreach clinic at [place] for [service, such as flu shots]. List staff roles, supplies, the flow from arrival to leaving, accessibility needs and how we tell the community. Use numbers only, no patient details.', 'Internal data'),
    prompt('prompt-referral', 'Referral letter template', 'Draft', 'Draft a referral letter template from a family practice to a [specialty] clinic. Use placeholders like [patient name], [reason for referral], [relevant history], [current medications] so a clinician fills them in the record system. Keep it to one page.', 'No data: general use'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-emr-ai', 'The AI built into our record system', '', 'Not sure', 'Not approved'),
    tool('tool-scribe', 'AI scribe for visits', '', 'Not sure', 'Not approved'),
  ],
};

/**
 * Education: a school board, a school or a small college. Built from the
 * school practice words and the CASE and Open Badges terms, tried on
 * Driftwood Regional Centre for Education (Example). Not privacy-law
 * advice: the org's privacy officer and the province's rules come first.
 */
export const EDUCATION = {
  id: 'education', version: '1.0', name: 'Education', sector: 'Education', example: true, plans: SECTOR_PLANS,
  summary: 'For a school board, a school or a college: student records, program plans and discipline never sent, grades and integrity decided by teachers, parent letters held for a person, plus starter prompts for lesson plans, rubrics tied to outcomes and parent newsletters.',
  licence: 'Example, written for Dashi (CC BY 4.0); your province’s privacy rules come first',
  sources: [
    { label: t('ai.profiles.n1edtechCase'), url: 'https://www.1edtech.org/standards/case' },
    { label: t('ai.profiles.n1edtechOpenBadges30'), url: 'https://www.1edtech.org/standards/open-badges' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['school-practice', 'case-badges', 'dpv-pd'],
  items: [
    principle('principle-teacher', 'A teacher decides', 'AI can draft lessons, rubrics and letters. Grades, integrity decisions and anything about one learner are decided by educators, with the learner and their family.', 'Learners deserve to be judged by people who know them.'),
    principle('principle-records', 'Student information stays in the record', 'No student’s name, number, program plan, health or discipline goes into an AI tool outside the student information system.', 'Many of our learners are minors, and their families trust us with this.'),
    principle('principle-learn', 'Teach AI, don’t hide it', 'We teach students and staff how AI works, when it helps and where it goes wrong, and we say when AI helped make something we hand out.', 'AI literacy is part of being ready for what comes next.'),
    rule('rule-student-record', 'Anything about a particular student', 'Red: not here', 'Never. It stays in the student information system.', ['student number', 'student id', 'report card for', 'cumulative file', 'transcript for']),
    rule('rule-support', 'Program plans, diagnoses and wellbeing about a learner', 'Red: not here', 'Never about a learner. General, public information for staff learning is fine.', ['iep', 'ipp', 'individual program plan', 'psych-ed assessment', 'child protection', 'safety plan for']),
    rule('rule-discipline', 'Discipline and incidents about a learner', 'Red: not here', 'A person writes these, from the record.', ['suspended', 'suspension', 'expelled', 'incident report']),
    rule('rule-grading', 'Grading or ranking students’ work', 'Amber: with care', 'Take names out first. AI may suggest feedback against a rubric; the teacher decides every grade.', ['grade this', 'mark this', 'grade these essays', 'rank the students'], ['De-identified work']),
    rule('rule-integrity', 'Deciding whether a student cheated or used AI', 'Red: not here', 'AI detectors are unreliable. A person decides, with the student, from the work and a conversation.', ['did this student cheat', 'was this written by ai', 'ai detector', 'is this plagiarised']),
    rule('rule-parents', 'Letters and messages to families', 'Amber: with care', 'Placeholders, not names. A teacher or principal reads it before it goes.', ['letter to parents', 'email to parents', 'message to families'], ['Placeholders']),
    rule('rule-lessons', 'Lesson plans, unit plans and rubrics tied to outcomes', 'Green: go ahead', 'A teacher checks it against the curriculum before using it.', [], ['Public information']),
    rule('rule-newsletters', 'Newsletters, posters and plain-language notices', 'Green: go ahead', 'Someone reads it before it goes out, and we say AI helped.', [], ['Public information']),
    prompt('prompt-rubric', 'Rubric tied to curriculum outcomes', 'Draft', 'Draft a four-level rubric for [assignment, such as a grade 9 persuasive essay]. Tie each criterion to one of these curriculum outcomes and write each level so a student can follow it:\n\n[paste the public outcome statements]', 'Public data only'),
    prompt('prompt-lesson', 'Lesson plan with adaptations', 'Draft', 'Plan a [length] lesson on [topic] for [grade]. Include the outcome it serves, a hook, the main activity, a quick check for understanding, and two adaptations for learners who need more support or more challenge. No student names.', 'No data: general use'),
    prompt('prompt-newsletter', 'Parent newsletter piece', 'Plain language', 'Write a short, warm newsletter piece for families about [topic, such as how our classes will use AI this term]. Plain language, grade 6 reading level, what it means for their child, and who to contact with questions. End with a note that AI helped draft it.', 'Public data only'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-lms-ai', 'The AI built into our learning management system', '', 'Not sure', 'Not approved'),
    tool('tool-detector', 'AI writing detectors', '', 'Not sure', 'Not approved'),
  ],
};

/**
 * Small business: a shop, a trade or a service business with a handful of
 * staff. Built from the small business words and a slice of FIBO (who a
 * business is, its agreements, the money side). Not tax, accounting or legal
 * advice: an accountant, a lawyer and the CRA's guidance come first.
 */
export const SMALL_BUSINESS = {
  id: 'small-business', version: '1.0', name: 'Small business', sector: 'Business', example: true, plans: SECTOR_PLANS,
  summary: 'For a shop, a trade or a service business: card and bank details never sent, payroll and staff records kept in their files, tax and contracts checked by your accountant or lawyer, decisions about customers and applicants left to people, plus starter prompts for posts, quotes and cash-flow scenarios.',
  licence: 'Example, written for Dashi (CC BY 4.0); FIBO terms from the EDM Council (MIT)',
  sources: [
    { label: t('ai.profiles.edmCouncilFibo'), url: 'https://spec.edmcouncil.org/fibo/' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['small-business', 'fibo-slice', 'dpv-pd'],
  items: [
    principle('principle-customers', 'Customers trust us with their details', 'Customers’ card numbers, bank details and contact lists never go into an AI tool.', 'One leak can cost us the customers we worked hardest to keep.'),
    principle('principle-owner', 'A person signs for the money', 'AI can sketch numbers and drafts. Prices, quotes, taxes, loans and contracts are checked and signed by the owner, with an accountant or a lawyer when it matters.', 'The business answers for every number it sends out.'),
    principle('principle-fair', 'People decide about people', 'We don’t let AI decide who gets hired, who gets credit or which customer gets turned away.', 'Those decisions have to be fair, and we have to be able to explain them.'),
    rule('rule-cards', 'Customer card or bank details', 'Red: not here', 'Never. They stay in the payment system.', ['card number', 'credit card number', 'cvv', 'bank details', 'account number', 'transit number']),
    rule('rule-staff', 'Payroll and staff records', 'Red: not here', 'Never. Pay, SIN and performance records stay in payroll and HR files.', ['pay stub', 'payroll for', 'record of employment', 'performance review of', 'disciplinary letter', 'termination letter for']),
    rule('rule-people-decisions', 'Deciding about applicants, customers or credit', 'Red: not here', 'A person decides, and can say why. AI may help write the job posting or the policy.', ['screen applicants', 'rank the applicants', 'which candidate', 'approve credit for', 'refuse service to']),
    rule('rule-customer-list', 'Customer lists and order history', 'Amber: with care', 'Take names, emails and phone numbers out first, or use totals only.', ['customer list', 'mailing list', 'crm export', 'order history', 'loyalty list'], ['Totals', 'Placeholders']),
    rule('rule-tax', 'Tax, payroll deductions and accounting questions', 'Amber: with care', 'Use the answer as a starting point; your accountant or the CRA’s guidance decides.', ['hst', 'gst', 'income tax', 'write off', 'deduction', 'tax return', 'cra'], ['Public information']),
    rule('rule-contracts', 'Contracts, leases and quotes for a named customer', 'Amber: with care', 'Placeholders for names and amounts; the owner, or a lawyer for anything big, reads it before it’s signed.', ['contract for', 'lease agreement', 'quote for', 'service agreement'], ['Placeholders']),
    rule('rule-marketing', 'Posts, product descriptions and newsletters', 'Green: go ahead', 'Someone reads it before it goes out; no customer names or photos without their OK.', [], ['Public information']),
    rule('rule-numbers', 'Pricing and cash-flow scenarios from our own totals', 'Green: go ahead', 'Our own totals only, no customer or staff details; check the sums.', [], ['Totals']),
    prompt('prompt-cashflow', 'Cash-flow scenario for a slow month', 'Analyse data', 'Here are our monthly totals for the last 12 months (sales, cost of goods, wages, rent, other costs). Sketch what happens to cash over the next three months if sales drop 25%, and list three things we could do about it. Show the sums so I can check them.\n\n[paste monthly totals only]', 'Internal data'),
    prompt('prompt-posts', 'Social posts for a sale or event', 'Draft', 'Write three short social posts for [our sale or event] at [business type] in [town]. Friendly, local, one with a question to get replies. No prices I haven’t given you, and no customer names.', 'Public data only'),
    prompt('prompt-quote', 'Quote template', 'Draft', 'Draft a one-page quote template for a [trade or service] business, with placeholders like [customer], [job], [materials], [labour hours], [HST], [valid until] and plain payment terms. Leave the tax rate as a blank for me to fill.', 'No data: general use'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-accounting-ai', 'The AI built into our accounting software', '', 'Not sure', 'Not approved'),
    tool('tool-pos-ai', 'AI in our point-of-sale or customer system', '', 'Not sure', 'Not approved'),
  ],
};

/**
 * Non-profit and charity: a community organisation with programs, donors,
 * volunteers and a board. Built from the non-profit practice words. Not
 * privacy-law or charity-law advice: the org's privacy lead and the CRA's
 * charities guidance come first.
 */
export const NONPROFIT = {
  id: 'nonprofit', version: '1.0', name: 'Non-profit and charity', sector: 'Community', example: true, plans: SECTOR_PLANS,
  summary: 'For a non-profit or a charity: case notes and donor records never sent, decisions about who gets help left to people, participant stories only with consent, funder reports checked against your records, plus starter prompts for reports, volunteer call-outs and plain-language flyers.',
  licence: 'Example, written for Dashi (CC BY 4.0); your privacy rules and the CRA’s charities guidance come first',
  sources: [
    { label: t('ai.profiles.craCharitiesAndGiving'), url: 'https://www.canada.ca/en/services/taxes/charities.html' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['nonprofit-practice', 'dpv-pd'],
  items: [
    principle('principle-dignity', 'Dignity in every story', 'We tell people’s stories only with their consent, in words they have seen, and never with details that could identify them unless they asked.', 'The people we serve are not material for our fundraising.'),
    principle('principle-help', 'People decide who gets help', 'AI can help us plan and write. Who gets a service, a grant or a place is decided by people who can explain why.', 'Those decisions change lives, and need a person accountable for them.'),
    principle('principle-honest', 'Report what really happened', 'Every figure and claim we send a funder or a donor is checked against our own records.', 'Trust is the one thing a charity can’t raise again.'),
    rule('rule-participant', 'Case notes, intake forms and anything about a participant', 'Red: not here', 'Never. It stays in the client record.', ['case notes', 'intake form', 'client file', 'needs assessment for', 'our client named']),
    rule('rule-donors', 'Donor records: names with gifts or giving history', 'Red: not here', 'Never. Use totals, or placeholders, instead.', ['donor list', 'giving history', 'gift amount', 'major gift prospect', 'wealth screening']),
    rule('rule-who-gets', 'Deciding who gets a service, a grant or a place', 'Red: not here', 'A person decides, from the criteria, and can say why.', ['rank the applicants', 'who should get', 'decide who gets', 'screen the applications']),
    rule('rule-stories', 'Participant stories for reports and newsletters', 'Amber: with care', 'Only with consent, with names and details changed, and the person sees it before it goes out.', ['impact story', 'client story', 'testimonial', 'success story'], ['Consented, de-identified stories']),
    rule('rule-funder-reports', 'Funder reports and grant applications', 'Amber: with care', 'Totals, not names. Check every figure against your records before it’s sent.', ['funder report', 'grant application', 'final report', 'annual report'], ['Totals', 'Public information']),
    rule('rule-community-data', 'Data held with or about a community', 'Amber: with care', 'Ask the community first; their data rules (such as OCAP or the CARE principles) come first.', ['community data', 'survey of residents', 'focus group notes'], ['What the community agreed to share']),
    rule('rule-outreach', 'Flyers, volunteer call-outs and social posts', 'Green: go ahead', 'Someone reads it first; plain language; say when AI helped.', [], ['Public information']),
    rule('rule-governance', 'Board agendas, policies and bylaw drafts', 'Green: go ahead', 'Drafts only; the board decides, and a lawyer looks at bylaw changes.', [], ['Internal information']),
    prompt('prompt-report', 'Outcomes section of a funder report', 'Draft', 'Draft the outcomes section of our final report to [funder] for [program]. Use only these totals and quotes (shared with consent). Say what changed, for how many, and what we learned, in plain language. Don’t add any figure I haven’t given you.\n\n[paste totals and consented quotes]', 'Internal data'),
    prompt('prompt-volunteers', 'Volunteer call-out', 'Draft', 'Write a short, warm volunteer call-out for [shift or role] at [program]. Say what volunteers do, when, what support they get, and how to sign up. Plain language, grade 6 reading level.', 'Public data only'),
    prompt('prompt-flyer', 'Plain-language program flyer', 'Plain language', 'Rewrite this program description as a one-page flyer for the people it serves: who it’s for, what happens, when and where, what it costs (if anything), and how to get in touch. Short sentences, everyday words.\n\n[paste the public description]', 'Public data only'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-donor-ai', 'The AI built into our donor database', '', 'Not sure', 'Not approved'),
    tool('tool-grant-ai', 'AI grant-writing tools', '', 'Not sure', 'Trial'),
  ],
};

/**
 * Municipal and local government: a town, a county or a regional
 * municipality. Built from the municipal practice words. Not legal or
 * access-to-information advice: the clerk, the access coordinator and the
 * province's rules come first.
 */
export const MUNICIPAL = {
  id: 'municipal', version: '1.0', name: 'Municipal and local government', sector: 'Public', example: true, plans: SECTOR_PLANS,
  summary: 'For a town, a county or a regional municipality: residents’ files and closed-session material never sent, decisions on permits, benefits and contracts left to staff and council, access requests decided by the coordinator, plus starter prompts for public notices, consultation themes and RFP outlines.',
  licence: 'Example, written for Dashi (CC BY 4.0); your province’s municipal and access-to-information rules come first',
  sources: [
    { label: t('ai.profiles.governmentOfCanadaAlgorithmicImpact'), url: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/algorithmic-impact-assessment.html' },
    { label: t('ai.profiles.w3cDpv'), url: 'https://w3id.org/dpv' },
  ],
  vocabularies: ['municipal-practice', 'dpv-pd'],
  items: [
    principle('principle-residents', 'Residents’ information stays with us', 'No resident’s file, tax account, complaint or assistance record goes into an AI tool.', 'People give us this because the law makes them; we owe them care with it.'),
    principle('principle-accountable', 'Public decisions stay with people', 'AI can draft and sort. Permits, benefits, enforcement and contracts are decided by staff and council, who can explain why. Any automated decision gets an algorithmic impact assessment first.', 'Residents have a right to know who decided, and why.'),
    principle('principle-open', 'Open and accessible', 'Public notices are in plain language, in accessible formats, and we say when AI helped write them.', 'Everyone in the community should be able to follow what their government does.'),
    rule('rule-resident', 'Anything about a particular resident', 'Red: not here', 'Never. It stays in the municipality’s own systems.', ['roll number', 'tax arrears', 'bylaw complaint about', 'social assistance', 'rent supplement for', 'compliance order against']),
    rule('rule-in-camera', 'Closed-session (in camera) material', 'Red: not here', 'Never, until council releases it.', ['in camera', 'in-camera', 'closed session', 'confidential item']),
    rule('rule-decisions', 'Deciding permits, benefits, enforcement or contract awards', 'Red: not here', 'Staff and council decide, from the bylaw and the criteria. AI may help explain the process.', ['approve the permit', 'deny the permit', 'award the contract', 'score the bids', 'is eligible for']),
    rule('rule-access', 'Access-to-information requests', 'Amber: with care', 'AI may help find and list records; the access coordinator decides what is released and severed.', ['access to information', 'foi request', 'foipop', 'information request', 'severing'], ['Records already public']),
    rule('rule-consultation', 'Summarising public consultation comments', 'Amber: with care', 'Take names and addresses out first; check every theme against the comments.', ['consultation comments', 'survey responses', 'what we heard', 'public hearing submissions'], ['De-identified comments']),
    rule('rule-procurement', 'Drafting RFPs and tender documents', 'Amber: with care', 'Procurement and legal review before it goes out; never with a bidder’s confidential information.', ['rfp', 'tender', 'request for proposals', 'sole source'], ['Public information']),
    rule('rule-notices', 'Public notices, web pages and plain-language guides', 'Green: go ahead', 'Someone checks facts and dates; plain language; accessible formats.', [], ['Public information']),
    rule('rule-public-records', 'Summaries of public bylaws, minutes and staff reports', 'Green: go ahead', 'Public records only; check against the original before quoting it.', [], ['Public information']),
    prompt('prompt-notice', 'Plain-language public notice', 'Plain language', 'Write a short public notice about [service change or work, such as water main work on a street]. Say what is happening, where, when, what residents need to do, and who to call. Grade 6 reading level, no jargon, and a line offering other formats.', 'Public data only'),
    prompt('prompt-themes', 'Themes from consultation comments', 'Analyse data', 'Group these de-identified consultation comments into themes. For each theme give a one-line summary, a count, and two short quotes. List anything that doesn’t fit a theme. Don’t add views that aren’t in the comments.\n\n[paste de-identified comments]', 'Internal data'),
    prompt('prompt-rfp', 'RFP outline', 'Draft', 'Draft an outline for a request for proposals for [service]. Include background, scope, deliverables, timeline, evaluation criteria and weights (as blanks for staff to set), questions process and submission rules. Plain language.', 'No data: general use'),
    tool('tool-claude', 'Claude, through Dashi', 'Anthropic', 'United States', 'Approved'),
    tool('tool-records-ai', 'The AI built into our records or permitting system', '', 'Not sure', 'Not approved'),
    tool('tool-chatbot', 'A chatbot on our website', '', 'Not sure', 'Not approved'),
  ],
};

/** The shelf. Packs still to come show as coming, so orgs know what's ahead. */
export const PACKS = [
  BLANK,
  LAW,
  HEALTH,
  EDUCATION,
  NONPROFIT,
  MUNICIPAL,
  SMALL_BUSINESS,
  // A placeholder (d, 2026-11-29): no group or timeline yet; the co-design process is written up, and waits.
  { id: 'codesign', name: 'Starter kits, co-designed', sector: 'Community', soon: true, placeholder: true, plans: 'all', summary: 'A placeholder for kits written with equity-seeking groups, paid for their time and owned by them. Each will name the group that made it and be signed off by them. Nothing is planned yet.' },
];

/**
 * Installed profiles as assets (stage 8, d 2026-11-29): each pack an org has
 * installed is a first-order "AI profile" in the asset manager, with its
 * version, licence, sources and sign-off, so it can be found, tagged, owned
 * and seen by Rhizome. The AI plugin stays where a profile is installed and
 * changed; the asset links back to it. A co-designed kit names its group.
 * → [{ ref: { type: 'profile', id }, card }]
 */
export function profileCards(ai, { packs = PACKS, staffName = (/** @type {string | null} */ id) => id ?? '' } = {}) {
  return Object.entries(ai?.profiles ?? {}).map(([id, rec]) => {
    const pack = packs.find((p) => p.id === id);
    const n = rec?.items?.length ?? 0;
    const owner = pack?.codesign?.group ? `Co-designed with ${pack.codesign.group}` : null;
    const signed = rec?.signedBy ? `signed off by ${staffName(rec.signedBy)}` : null;
    return {
      ref: { type: 'profile', id },
      card: {
        source: 'profile', title: `${pack?.name ?? id} AI profile`,
        description: [pack?.summary ?? '', pack?.licence ? `Licence: ${pack.licence}.` : ''].filter(Boolean).join(' '),
        kindLabel: 'AI profile', icon: 'shield', abcd: 'cultural', sensitivity: 'internal',
        sub: [`Version ${rec?.version ?? '?'}`, `${n} record${n === 1 ? '' : 's'}`, owner, signed].filter(Boolean).join(' · '),
        updatedAt: rec?.at ?? null, by: rec?.by ?? null,
        tagsFrom: ['ai profile', ...(pack?.sector ? [pack.sector.toLowerCase()] : []), ...(pack?.example ? ['example'] : [])],
        url: pack?.sources?.[0]?.url ?? null,
        profile: { id, version: rec?.version ?? null, licence: pack?.licence ?? '', sources: pack?.sources ?? [], vocabularies: pack?.vocabularies ?? [], signedBy: rec?.signedBy ?? null, codesign: pack?.codesign ?? null },
      },
    };
  });
}
