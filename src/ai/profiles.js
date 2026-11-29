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
  vocabularies: ['dpv-pd'],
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

const rule = (key, useCase, light, safeguards, words = [], dataAllowed = []) => ({ key, doc: P, collection: 'rules', value: { useCase, light, dataAllowed, safeguards, words, owner: '' } });
const principle = (key, title, statement, why) => ({ key, doc: P, collection: 'principles', value: { title, statement, why } });
const prompt = (key, title, task, text, dataOk) => ({ key, doc: C, collection: 'prompts', value: { title, task, prompt: text, tool: '', example: '', tested: false, dataOk } });
const tool = (key, name, vendor, dataHome, status) => ({ key, doc: R, collection: 'tools', value: { name, vendor, url: '', cost: 0, free: false, dataHome, status } });

/** What people call the vocabularies a pack speaks (ids from src/ai/ontology.js CATALOGUE). */
export const VOCAB_NAMES = {
  'dpv-pd': 'W3C DPV (personal data)', 'law-practice': 'Law office words', 'sali-lmss': 'SALI LMSS', cuad: 'CUAD clause types', legalruleml: 'LegalRuleML',
  'school-practice': 'School words', 'case-badges': 'CASE and Open Badges',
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
    { label: 'SALI LMSS', url: 'https://sali.org/' },
    { label: 'CUAD', url: 'https://www.atticusprojectai.org/cuad' },
    { label: 'OASIS LegalRuleML', url: 'https://www.oasis-open.org/committees/legalruleml/' },
    { label: 'W3C DPV', url: 'https://w3id.org/dpv' },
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
    { label: 'HL7 FHIR R4', url: 'https://hl7.org/fhir/R4/' },
    { label: 'LOINC', url: 'https://loinc.org/' },
    { label: 'ICD-10-CA (CIHI)', url: 'https://www.cihi.ca/en/submit-data-and-view-standards/codes-and-classifications' },
    { label: 'W3C DPV', url: 'https://w3id.org/dpv' },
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
    { label: '1EdTech CASE', url: 'https://www.1edtech.org/standards/case' },
    { label: '1EdTech Open Badges 3.0', url: 'https://www.1edtech.org/standards/open-badges' },
    { label: 'W3C DPV', url: 'https://w3id.org/dpv' },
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

/** The shelf. Packs still to come show as coming, so orgs know what's ahead. */
export const PACKS = [
  BLANK,
  LAW,
  HEALTH,
  EDUCATION,
  { id: 'nonprofit', name: 'Non-profit and charity', sector: 'Community', soon: true, plans: SECTOR_PLANS, summary: 'Donor data, beneficiary stories, funder reporting.' },
  { id: 'municipal', name: 'Municipal and local government', sector: 'Public', soon: true, plans: SECTOR_PLANS, summary: 'Citizen records, access requests, procurement, council minutes, algorithmic impact.' },
  { id: 'indigenous', name: 'Indigenous-led organisations', sector: 'Community', soon: true, plans: SECTOR_PLANS, summary: 'OCAP and CARE first; community-held knowledge never sent. Co-designed with communities, not a template.' },
];
