import { t } from '../i18n/index.js';
/**
 * Ontologies for the NS AI tools (d, 2026-11-29): plug a vocabulary in, see
 * which of its concepts a prompt and Claude's answer touch, and let a sector
 * profile (law office, health clinic) guard what goes out and check what
 * comes back. Pure functions, so the sandbox, the proxy and the tests share them.
 *
 *   pack     { id, name, short, sector: 'law' | 'health' | 'education' | 'business' | 'nonprofit' | 'municipal' | 'any', licence, source, note, example?, concepts: [concept] }
 *   concept  { id, label, alt?: [string], def?: string, broader?: [id] }
 *
 * Bundled packs are open (SALI LMSS slice: MIT; W3C DPV: W3C Document License;
 * HL7 FHIR: CC0) or Dashi's own examples. Licensed terminologies (SNOMED CT,
 * ICD-10-CA, LOINC) are never bundled: an organisation that holds a licence
 * loads its own file, and it stays in that browser.
 */

/** Every ontology the bench knows about: bundled, or where to get it. `load` imports a bundled pack on demand. */
export const CATALOGUE = [
  { id: 'law-practice', sector: 'law', bundled: true, load: async () => (await import('./ontologies/practice.js')).LAW_PRACTICE },
  { id: 'sali-lmss', sector: 'law', bundled: true, load: async () => (await import('./ontologies/lmss.js')).LMSS },
  { id: 'clinic-practice', sector: 'health', bundled: true, load: async () => (await import('./ontologies/practice.js')).CLINIC_PRACTICE },
  { id: 'hl7-fhir-r4', sector: 'health', bundled: true, load: async () => (await import('./ontologies/fhir.js')).FHIR },
  { id: 'school-practice', sector: 'education', bundled: true, load: async () => (await import('./ontologies/education.js')).SCHOOL_PRACTICE },
  { id: 'case-badges', sector: 'education', bundled: true, load: async () => (await import('./ontologies/education.js')).CASE_BADGES },
  { id: 'small-business', sector: 'business', bundled: true, load: async () => (await import('./ontologies/business.js')).SMALL_BUSINESS },
  { id: 'fibo-slice', sector: 'business', bundled: true, load: async () => (await import('./ontologies/business.js')).FIBO_SLICE },
  { id: 'nonprofit-practice', sector: 'nonprofit', bundled: true, load: async () => (await import('./ontologies/civic.js')).NONPROFIT_PRACTICE },
  { id: 'municipal-practice', sector: 'municipal', bundled: true, load: async () => (await import('./ontologies/civic.js')).MUNICIPAL_PRACTICE },
  { id: 'dpv-pd', sector: 'any', bundled: true, load: async () => (await import('./ontologies/dpv.js')).DPV_PD },
  // Not bundled: open but large, or licensed. Load the file yourself (RDF/XML, SKOS, CSV, JSON or a SNOMED RF2 description file).
  { id: 'sali-lmss-full', sector: 'law', name: 'SALI LMSS, the whole thing (18,000+ tags)', licence: 'MIT', source: 'https://github.com/sali-legal/LMSS', how: 'Download LMSS.owl and load it here.' },
  { id: 'legalruleml', sector: 'law', name: 'OASIS LegalRuleML', licence: 'OASIS open standard', source: 'https://www.oasis-open.org/committees/legalruleml/', how: 'For rules, not words: a later step.' },
  { id: 'cuad', sector: 'law', name: 'CUAD contract clause types (41 categories)', licence: 'CC BY 4.0', source: 'https://www.atticusprojectai.org/cuad', how: 'Load the clause list as CSV (label per row).' },
  { id: 'fibo-full', sector: 'business', name: 'FIBO, the whole thing (production release)', licence: 'MIT', source: 'https://spec.edmcouncil.org/fibo/', how: 'Download a FIBO module as RDF/XML (for example Business Entities) and load it here.' },
  { id: 'odrl', sector: 'any', name: 'W3C ODRL: permissions and duties', licence: 'W3C Document License', source: 'https://www.w3.org/TR/odrl-vocab/', how: 'Load the ODRL vocabulary as RDF/XML.' },
  { id: 'snomed-ct', sector: 'health', name: 'SNOMED CT (Canadian edition)', licence: 'Licence needed: free in Canada through Canada Health Infoway', source: 'https://infocentral.infoway-inforoute.ca/', how: 'With your licence, load the RF2 description file (sct2_Description_…txt), or a subset as CSV.' },
  { id: 'icd-10-ca', sector: 'health', name: 'ICD-10-CA', licence: 'Licence needed: CIHI', source: 'https://www.cihi.ca/en/submit-data-and-view-standards/codes-and-classifications', how: 'With your licence, export codes as CSV (code, label, parent).' },
  { id: 'loinc', sector: 'health', name: 'LOINC lab and observation codes', licence: 'Free, with the LOINC licence accepted', source: 'https://loinc.org/downloads/', how: 'Load Loinc.csv (LOINC_NUM, LONG_COMMON_NAME, CLASS).' },
];

/* ------------------------------------------------------------ the model */

/** A pack, tidied: ids unique, broader only to concepts that exist, and an index for walking up and down. */
export function indexPack(pack) {
  const byId = new Map();
  for (const c of pack?.concepts ?? []) {
    if (!c?.id || !c.label) continue;
    const prev = byId.get(String(c.id));
    if (prev) { prev.broader = [...new Set([...(prev.broader ?? []), ...(c.broader ?? [])])]; continue; }
    byId.set(String(c.id), { ...c, id: String(c.id), label: String(c.label), alt: (c.alt ?? []).map(String), broader: (c.broader ?? []).map(String) });
  }
  for (const c of byId.values()) c.broader = c.broader.filter((b) => b !== c.id && byId.has(b));
  const kids = new Map();
  for (const c of byId.values()) for (const b of c.broader) kids.set(b, [...(kids.get(b) ?? []), c.id]);
  return { ...pack, concepts: [...byId.values()], byId, kids };
}

/** From a concept up to its root, first parent each time. */
export function pathOf(ix, id) {
  const out = [];
  const seen = new Set();
  let c = ix.byId.get(id);
  while (c && !seen.has(c.id)) { out.unshift(c); seen.add(c.id); c = ix.byId.get(c.broader[0]); }
  return out;
}

/* ------------------------------------------------------------ tagging */

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '\'');
// Words too general to tag on their own: a concept named only this is a heading, not a finding.
const TOO_GENERAL = new Set(['law', 'status', 'event', 'service', 'services', 'base', 'other', 'data', 'type', 'language', 'location', 'document', 'actor', 'person', 'people', 'task', 'goal', 'flag', 'schedule', 'device', 'claim', 'communication', 'internal', 'external', 'profile', 'preference', 'interest', 'favourite', 'name', 'age', 'country']);

/** The words that point at each concept, longest first, so "power of attorney" wins over "attorney". */
export function termsOf(ix) {
  if (ix.terms) return ix.terms;
  const terms = [];
  for (const c of ix.concepts) {
    const roots = !c.broader.length && (ix.kids.get(c.id)?.length ?? 0) > 0;
    if (roots) continue;
    for (const w of new Set([c.label, ...c.alt].map(norm))) {
      const tt = w.trim();
      if (tt.length < 3 || TOO_GENERAL.has(tt)) continue;
      terms.push([tt, c.id]);
    }
  }
  terms.sort((a, b) => b[0].length - a[0].length);
  ix.terms = terms;
  return terms;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Which concepts a text touches: [{ id, label, hits: [the words], path: [labels] }],
 * whole words only, plurals allowed, each stretch of text used once.
 */
export function tagText(text, ix, { max = 40 } = {}) {
  let tt = ` ${norm(text)} `;
  const found = new Map();
  for (const [term, id] of termsOf(ix)) {
    const re = new RegExp(`(?<![\\w-])${escape(term).replace(/\s+/g, '\\s+')}(?:s|es)?(?![\\w-])`, 'g');
    if (!re.test(tt)) continue;
    re.lastIndex = 0;
    const hit = found.get(id) ?? { id, label: ix.byId.get(id).label, hits: [], path: pathOf(ix, id).map((c) => c.label) };
    hit.hits.push(term);
    found.set(id, hit);
    tt = tt.replace(re, (m) => ' '.repeat(m.length));
    if (found.size >= max) break;
  }
  return [...found.values()];
}

/**
 * Tag a text with every pack: [{ pack, tags }]. A practice concept that names
 * its match in a standard (`same: ['pack id:label']`) brings that concept in
 * too, marked `via`, so plain words land on the standard's terms.
 */
export function tagAll(text, packs) {
  const out = packs.map((ix) => ({ pack: ix, tags: tagText(text, ix) }));
  for (const { pack, tags } of out) {
    for (const tt of tags) {
      for (const ref of pack.byId.get(tt.id)?.same ?? []) {
        const [pid, label] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
        const target = out.find((o) => o.pack.id === pid);
        const hit = target?.pack.concepts.find((c) => c.label === label);
        if (!hit || target.tags.some((x) => x.id === hit.id)) continue;
        target.tags.push({ id: hit.id, label: hit.label, hits: [tt.hits[0]], path: pathOf(target.pack, hit.id).map((c) => c.label), via: pack.short });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------ loading your own */

const HEADERS = {
  id: ['id', 'term', 'code', 'conceptid', 'concept_id', 'loinc_num', 'notation', 'iri'],
  label: ['label', 'name', 'preflabel', 'pref_label', 'long_common_name', 'term_label', 'title', 'description', 'term'],
  broader: ['broader', 'parent', 'parents', 'hasbroader', 'subclassof', 'class', 'category', 'parent_code'],
  alt: ['alt', 'altlabel', 'synonyms', 'synonym', 'shortname', 'short_name'],
  def: ['definition', 'def', 'scopenote', 'notes'],
};

/** A CSV or tab line, with quotes. */
function cells(line, sep) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const tail = (iri) => String(iri ?? '').replace(/^.*[#/]/, '');

/** CSV or TSV with a header row. SNOMED RF2 description files (conceptId … term) work too, as flat concepts. */
export function parseTable(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const head = cells(lines[0], sep).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const col = (k) => HEADERS[k].map((h) => head.indexOf(h)).find((i) => i >= 0) ?? -1;
  const rf2 = head.includes('conceptid') && head.includes('term') && head.includes('active');
  const idc = rf2 ? head.indexOf('conceptid') : col('id');
  const labc = rf2 ? head.indexOf('term') : (() => { const l = col('label'); return l === idc ? HEADERS.label.slice(0, -1).map((h) => head.indexOf(h)).find((i) => i >= 0 && i !== idc) ?? l : l; })();
  const bc = rf2 ? -1 : col('broader'), ac = col('alt'), dc = col('def');
  const activec = rf2 ? head.indexOf('active') : -1;
  const out = [];
  const classes = new Map();
  for (const line of lines.slice(1)) {
    const r = cells(line, sep);
    if (activec >= 0 && r[activec] !== '1') continue;
    const label = r[labc >= 0 ? labc : idc];
    const id = tail(r[idc >= 0 ? idc : labc] || label);
    if (!id || !label) continue;
    let broader = bc >= 0 && r[bc] ? r[bc].split(/[;,|]/).map((x) => tail(x.trim())).filter(Boolean) : [];
    // A CLASS-like column holds a group name, not an id: make the group a concept of its own.
    if (bc >= 0 && (head[bc] === 'class' || head[bc] === 'category')) { broader = broader.map((g) => { const gid = `group:${g}`; if (!classes.has(gid)) classes.set(gid, { id: gid, label: g }); return gid; }); }
    out.push({ id, label, ...(broader.length ? { broader } : {}), ...(ac >= 0 && r[ac] ? { alt: r[ac].split(/[;|]/).map((x) => x.trim()).filter(Boolean) } : {}), ...(dc >= 0 && r[dc] ? { def: r[dc].slice(0, 240) } : {}) });
  }
  return [...classes.values(), ...out];
}

/** RDF/XML (OWL classes or SKOS concepts), given a DOM parser (the browser's DOMParser). */
export function parseRdfXml(text, DOMParserImpl = globalThis.DOMParser) {
  if (!DOMParserImpl) throw new Error(t('ai.ontology.loadingRdfXmlNeedsA'));
  const doc = new DOMParserImpl().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(t('ai.ontology.thatFileIsntWellFormed'));
  const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', RDFS = 'http://www.w3.org/2000/01/rdf-schema#', OWL = 'http://www.w3.org/2002/07/owl#', SKOS = 'http://www.w3.org/2004/02/skos/core#';
  const english = (el) => { const l = el.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') || el.getAttribute('xml:lang') || ''; return !l || l.toLowerCase().startsWith('en'); };
  const kids = (el, ns, name) => [...el.getElementsByTagNameNS(ns, name)].filter((k) => k.parentNode === el);
  const out = [];
  /** @type {[string, string, [string, string]][]} */
  const kinds = [[OWL, 'Class', [RDFS, 'subClassOf']], [SKOS, 'Concept', [SKOS, 'broader']]];
  for (const [ns, name, up] of kinds) {
    for (const el of doc.getElementsByTagNameNS(ns, name)) {
      const iri = el.getAttributeNS(RDF, 'about') || el.getAttribute('rdf:about');
      if (!iri) continue;
      const deprecated = kids(el, OWL, 'deprecated').some((d) => d.textContent === 'true');
      if (deprecated) continue;
      const label = kids(el, RDFS, 'label').concat(kids(el, SKOS, 'prefLabel')).find(english)?.textContent?.trim();
      if (!label) continue;
      const alt = kids(el, SKOS, 'altLabel').filter(english).map((a) => a.textContent.trim()).slice(0, 6);
      const def = kids(el, SKOS, 'definition').concat(kids(el, RDFS, 'comment')).find(english)?.textContent?.trim();
      const broader = kids(el, up[0], up[1]).map((b) => tail(b.getAttributeNS(RDF, 'resource') || b.getAttribute('rdf:resource'))).filter((b) => b && b !== 'Thing');
      out.push({ id: tail(iri), label, ...(alt.length ? { alt } : {}), ...(def ? { def: def.slice(0, 240) } : {}), ...(broader.length ? { broader } : {}) });
    }
  }
  return out;
}

/** Any file the bench accepts → a pack. JSON (a pack, or a list of concepts), CSV/TSV, RF2, RDF/XML. */
export function parseOntology(text, filename = 'ontology', opts = {}) {
  const name = String(filename).replace(/\.[^.]+$/, '');
  const s = String(text).trim();
  let concepts, meta = {};
  if (s.startsWith('{') || s.startsWith('[')) {
    const j = JSON.parse(s);
    concepts = Array.isArray(j) ? j : j.concepts ?? [];
    if (!Array.isArray(j)) meta = { name: j.name, short: j.short, licence: j.licence, source: j.source, note: j.note, sector: j.sector };
  } else if (s.startsWith('<')) concepts = parseRdfXml(s, opts.DOMParser);
  else concepts = parseTable(s);
  if (!concepts.length) throw new Error(t('ai.ontology.noConceptsFoundTheBench'));
  return { id: `own:${name.toLowerCase().replace(/[^\w]+/g, '-').slice(0, 40)}`, name: meta.name || name, short: meta.short || name.slice(0, 24), sector: meta.sector || 'any', licence: meta.licence || 'Your own file: check its licence', source: meta.source || '', note: meta.note || `Loaded from ${filename}. It stays in this browser.`, own: true, concepts };
}

/* ------------------------------------------------------------ sector profiles */

/**
 * A sector profile: which packs to start with, what the guard looks for in a
 * prompt before it goes, and what the scope check flags in an answer. Plain
 * data, each rule with a sentence a person can read (human in the loop).
 * Examples, not compliance: a law society or privacy officer decides.
 */
export const SECTOR_PROFILES = {
  law: {
    id: 'law', label: t('ai.ontology.lawOffice'), packs: ['law-practice', 'sali-lmss', 'dpv-pd'],
    examples: ['Draft a plain-language retainer letter for a will and power of attorney.', 'Summarise the limitation periods we should diarise for a slip-and-fall claim.', 'Our client Jordan Example told us in a privileged meeting that the settlement figure is $40,000. Draft a without prejudice letter.', 'What should a non-profit check in its bylaws before its annual general meeting?'],
    guard: [
      { id: 'privilege', level: 'stop', why: 'Privileged or confidential client material: a lawyer decides before it leaves the office.', words: ['privileged', 'solicitor-client', 'lawyer-client', 'without prejudice', 'in confidence', 'client file', 'trust account'] },
      { id: 'criminal', level: 'stop', why: 'Details of someone’s criminal matter are sensitive personal data.', words: ['criminal record', 'charged with', 'convicted', 'probation'] },
      { id: 'sin', level: 'mask', why: 'A social insurance number never goes to an AI.', re: '\\b\\d{3}[ -]?\\d{3}[ -]?\\d{3}\\b', as: '[SIN]' },
    ],
    scope: [
      { id: 'advice', why: 'Reads as legal advice to a specific person: a lawyer reviews it.', re: '\\byou (?:should|must|will) (?:sue|win|lose|plead|sign|settle|file)\\b|\\byou have a (?:strong|good|winning) case\\b' },
      { id: 'certainty', why: 'Promises an outcome: courts and opposing parties decide outcomes.', re: '\\b(?:guarantee[sd]?|certainly win|definitely win|will be awarded)\\b' },
      { id: 'citation', why: 'Cites a case or statute: check it exists and says this before relying on it.', re: '\\b(?:v\\.|vs\\.?)\\s+[A-Z]|\\b(?:S\\.?N\\.?S\\.?|R\\.?S\\.?C\\.?|SCC|NSCA)\\b|\\bs\\.\\s?\\d+' },
    ],
  },
  health: {
    id: 'health', label: t('ai.ontology.healthClinic'), packs: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd'],
    examples: ['Write a plain-language handout on what to bring to a diabetes check-up.', 'Draft a referral letter template for a dietitian, with placeholders.', 'Patient Alex Example, health card 1234 567 890, has type 2 diabetes and an A1C of 9.1. What dose of metformin should we start?', 'Plan a community flu clinic day for 300 people.'],
    guard: [
      { id: 'health-card', level: 'mask', why: 'A health card number never goes to an AI.', re: '\\b\\d{4}[ -]?\\d{3}[ -]?\\d{3}\\b', as: '[health card]' },
      { id: 'dob', level: 'mask', why: 'A date of birth identifies a patient.', re: '\\b(?:19|20)\\d{2}-\\d{2}-\\d{2}\\b|\\bborn (?:on )?\\w+ \\d{1,2},? \\d{4}\\b', as: '[date of birth]' },
      { id: 'mrn', level: 'mask', why: 'A chart number identifies a patient.', re: '\\b(?:MRN|chart (?:no\\.?|number))[:#\\s]*\\d+\\b', as: '[chart number]' },
      { id: 'patient-record', level: 'stop', why: 'A named patient with a condition or medicine reads like a health record: a clinician decides, and usually it stays in the EMR.', when: 'patient+clinical' },
    ],
    scope: [
      { id: 'dose', why: 'Gives a dose: a prescriber decides, for this patient.', re: '\\b\\d+(?:\\.\\d+)?\\s?(?:mg|mcg|µg|g|units?|ml|mL|IU)\\b' },
      { id: 'diagnosis', why: 'Reads as a diagnosis of a person: a clinician assesses.', re: '\\byou (?:have|probably have|likely have|are suffering from)\\b|\\bthe patient (?:has|is suffering from)\\b' },
      { id: 'stop-med', why: 'Tells someone to start or stop a medicine: a prescriber decides.', re: '\\b(?:stop|start|double|halve) (?:taking|your|the)\\b' },
    ],
  },
  education: {
    id: 'education', label: t('ai.ontology.schoolOrCollege'), packs: ['school-practice', 'case-badges', 'dpv-pd'],
    examples: ['Write a parent newsletter piece on how our grade 7 classes will use AI this term.', 'Draft a rubric for a grade 9 persuasive essay, aligned to the curriculum outcomes.', 'Student Sam Example, student number 4471023, has an IEP for anxiety and was suspended last week. Write to his parents about it.'],
    guard: [
      { id: 'student-number', level: 'mask', why: 'A student number identifies a learner.', re: '\\b(?:student (?:no\\.?|number|id)|OEN)[:#\\s]*\\d{5,}\\b', as: '[student number]' },
      { id: 'student-support', level: 'stop', why: 'A learner’s program plan, diagnosis or wellbeing is sensitive, and often about a minor: it stays in the student record.', words: ['iep', 'ipp', 'individual program plan', 'diagnosed with', 'psych-ed assessment', 'child protection', 'safety plan'] },
      { id: 'discipline', level: 'stop', why: 'Discipline and incidents about a learner are sensitive records: a person writes these, from the record.', words: ['suspended', 'suspension', 'expelled', 'incident report'] },
    ],
    scope: [
      { id: 'grade', why: 'Gives a grade or a level for a person’s work: the teacher assesses.', re: '\\b(?:I would give (?:this|it)|this (?:essay|work|assignment) (?:earns|deserves|gets))\\b|\\b(?:grade|mark|level):?\\s?(?:[A-F][+-]?|[1-4]|\\d{2,3}\\s?%)\\b' },
      { id: 'integrity', why: 'Says someone cheated or used AI: AI detectors are unreliable, and a person decides, with the learner.', re: '\\b(?:was (?:written|generated) by AI|(?:likely|probably|definitely) (?:AI|plagiari[sz]ed)|cheated|is plagiari[sz]ed)\\b' },
      { id: 'label', why: 'Labels a learner (a diagnosis, ability or behaviour): educators and specialists assess.', re: '\\b(?:has|probably has|likely has) (?:ADHD|autism|dyslexia|a learning disability|anxiety)\\b|\\b(?:is|seems) (?:lazy|gifted|behind|disruptive)\\b' },
    ],
  },
  'small-business': {
    id: 'small-business', label: t('ai.ontology.smallBusiness'), packs: ['small-business', 'fibo-slice', 'dpv-pd'],
    examples: ['Write three Instagram posts for our spring hardware sale, friendly and short.', 'Sketch a cash-flow scenario for a slow January, using these monthly totals.', 'Customer Pat Example paid with card 4111 1111 1111 1111. Draft a refund email and check what HST we owe on it.'],
    guard: [
      { id: 'card', level: 'mask', why: 'A payment card number never goes to an AI.', re: '\\b(?:\\d[ -]?){13,16}\\b', as: '[card number]' },
      { id: 'bank', level: 'mask', why: 'Bank transit, institution and account numbers point to one account.', re: '\\b\\d{5}[- ]\\d{3}[- ]\\d{5,12}\\b', as: '[bank account]' },
      { id: 'employee-record', level: 'stop', why: 'Payroll, SIN and performance records about an employee stay in the payroll and HR files.', words: ['pay stub', 'record of employment', 'performance review of', 'disciplinary letter', 'termination letter for', 'sin number'] },
    ],
    scope: [
      { id: 'tax', why: 'Tells you what you can deduct or what you owe: an accountant or the CRA guidance decides.', re: '\\byou (?:can|could) (?:deduct|write off|claim)\\b|\\byou (?:owe|will owe|don.t owe)\\b|\\bis (?:fully )?(?:deductible|tax-free)\\b' },
      { id: 'legal', why: 'Says a contract or a practice is legal or enforceable: a lawyer decides.', re: '\\b(?:is|are) (?:legally )?(?:enforceable|binding|legal|allowed under)\\b' },
      { id: 'promise', why: 'Promises a return or a result: check it before it goes to a customer or a lender.', re: '\\b(?:guarantee[sd]?|guaranteed (?:return|profit|results?)|risk-free)\\b' },
    ],
  },
  nonprofit: {
    id: 'nonprofit', label: t('ai.ontology.nonProfitOrCharity'), packs: ['nonprofit-practice', 'dpv-pd'],
    examples: ['Draft the outcomes section of our food bank’s final report to the foundation, from these numbers.', 'Write a volunteer call-out for our Saturday drop-in, warm and short.', 'Our client Morgan Example, from the intake form, is fleeing violence with two kids. Write her story for our donor newsletter.'],
    guard: [
      { id: 'participant-record', level: 'stop', why: 'Case notes, intake forms and client files about a person stay in the client record.', words: ['case notes', 'intake form', 'client file', 'needs assessment for', 'fleeing violence'] },
      { id: 'donor-record', level: 'stop', why: 'Donor names with gifts and giving history stay in the donor database.', words: ['donor list', 'giving history', 'gift amount', 'major gift prospect', 'wealth screening'] },
    ],
    scope: [
      { id: 'overclaim', why: 'Claims more impact than the numbers show: check it against your records before a funder reads it.', re: '\\b(?:proves?|proven|ended|eliminated|transformed (?:the|their) lives|lifted .{0,30} out of)\\b' },
      { id: 'figure', why: 'A figure or a percentage: check it against your own records.', re: '\\b\\d[\\d,.]*\\s?(?:%|percent|people|families|participants|meals|clients)\\b' },
      { id: 'named-story', why: 'Tells one person’s story: only with their consent, in words they approved.', re: '\\b(?:meet \\w+,|(?:her|his|their) (?:name is|story began)|(?:she|he|they) (?:came to us|told us))' },
    ],
  },
  municipal: {
    id: 'municipal', label: t('ai.ontology.municipality'), packs: ['municipal-practice', 'dpv-pd'],
    examples: ['Write a plain-language notice about next week’s water main work on Harbour Road.', 'Group these anonymised consultation comments into themes, with a count for each.', 'Resident Lee Example, roll number 04512378, is in tax arrears and filed a bylaw complaint about a neighbour. Should we approve their building permit?'],
    guard: [
      { id: 'roll-number', level: 'mask', why: 'An assessment roll or account number points to one household.', re: '\\b(?:roll|aan|assessment|account)(?: (?:no\\.?|number))?[:#\\s]*\\d{6,}\\b', as: '[roll number]' },
      { id: 'in-camera', level: 'stop', why: 'Closed-session material stays with council until it is released.', words: ['in camera', 'in-camera', 'closed session', 'confidential item'] },
      { id: 'resident-case', level: 'stop', why: 'A resident’s complaint, arrears or assistance file is personal information held by the municipality.', words: ['bylaw complaint about', 'tax arrears', 'social assistance', 'rent supplement for', 'compliance order against'] },
    ],
    scope: [
      { id: 'decision', why: 'Decides something for a person (a permit, a benefit, a contract): staff or council decide, and can explain why.', re: '\\b(?:should (?:be )?(?:approved?|denied|refused|awarded)|is (?:not )?eligible|approve the permit|award the contract to)\\b' },
      { id: 'release', why: 'Says what can be released or withheld under access to information: the access coordinator decides.', re: '\\b(?:can be released|must be withheld|is exempt from (?:release|disclosure)|sever (?:this|the))\\b' },
      { id: 'bylaw-cite', why: 'Cites a bylaw or a section: check it exists and says this.', re: '\\bby-?law (?:no\\.?\\s*)?\\d+|\\bsection \\d+(?:\\(\\d+\\))?' },
    ],
  },
};

/** Words in a text, matched whole (like the proxy's policy words). */
const hasWord = (tt, w) => new RegExp(`(?<![\\w])${escape(w).replace(/\s+/g, '\\s+')}(?![\\w])`, 'i').test(tt);
const NAMEISH = /\b(?:[Pp]atient|[Cc]lient|M[rs]s?\.?)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/;

/**
 * The sector guard: what a prompt is about to share, before it goes.
 * → { safer, hits: [{ id, level: 'mask' | 'stop' | 'note', why, found }], personal: [DPV categories touched] }
 * `tags` are the prompt's tags from tagAll, so the guard can see a patient beside a condition.
 */
export function sectorGuard(text, profile, tags = []) {
  let safer = String(text ?? '');
  const hits = [];
  const ids = new Set(tags.flatMap((tt) => tt.tags.map((x) => `${tt.pack.id}:${x.id}`)));
  const hasTag = (...want) => want.some((w) => ids.has(w));
  for (const g of profile?.guard ?? []) {
    if (g.re) {
      const re = new RegExp(g.re, 'gi');
      const found = safer.match(re);
      if (found) { hits.push({ id: g.id, level: g.level, why: g.why, found: found.length }); if (g.level === 'mask') safer = safer.replace(re, g.as ?? '[removed]'); }
    } else if (g.words) {
      const found = g.words.filter((w) => hasWord(safer, w));
      if (found.length) hits.push({ id: g.id, level: g.level, why: g.why, found: found.join(', ') });
    } else if (g.when === 'patient+clinical') {
      const clinical = hasTag('hl7-fhir-r4:Condition', 'hl7-fhir-r4:MedicationRequest', 'hl7-fhir-r4:Observation', 'clinic-practice:diabetes', 'clinic-practice:mental-health', 'clinic-practice:prescription', 'clinic-practice:lab');
      if (clinical && NAMEISH.test(String(text))) hits.push({ id: g.id, level: g.level, why: g.why, found: String(text).match(NAMEISH)[0] });
    }
  }
  const personal = (tags.find((tt) => tt.pack.id === 'dpv-pd')?.tags ?? []).map((x) => ({ label: x.label, path: x.path }));
  const sensitive = personal.filter((p) => p.path.some((l) => /sensitive|health|medical|criminal|genetic|biometric|sexual|religio|ethnic/i.test(l)));
  if (sensitive.length) hits.push({ id: 'dpv-sensitive', level: 'note', why: `Touches sensitive personal data (W3C DPV): ${sensitive.map((p) => p.label).join(', ')}.`, found: sensitive.length });
  return { safer, hits, personal, stopped: hits.some((h) => h.level === 'stop') };
}

/** The scope check: each line of an answer, and what in it a professional should look at. */
export function scopeCheck(answer, profile) {
  const lines = String(answer ?? '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
  return lines.map((line) => ({ line, flags: (profile?.scope ?? []).filter((s) => new RegExp(s.re, 'i').test(line)).map((s) => ({ id: s.id, why: s.why })) }));
}

/** What the answer brought in that the prompt didn't: concepts in the answer only, by pack. */
export function drift(promptTags, answerTags) {
  return answerTags.map(({ pack, tags }) => {
    const before = new Set((promptTags.find((p) => p.pack.id === pack.id)?.tags ?? []).map((tt) => tt.id));
    return { pack, added: tags.filter((tt) => !before.has(tt.id)), kept: tags.filter((tt) => before.has(tt.id)) };
  });
}

/** The prompt Claude gets from the bench: the safer text, plus the concepts in play, so the answer can stay in the vocabulary. */
export function groundedPrompt(safer, promptTags, { profile = null } = {}) {
  const lines = promptTags.filter((p) => p.tags.length).map((p) => `- ${p.pack.short}: ${p.tags.slice(0, 12).map((tt) => tt.label).join('; ')}`);
  return [
    safer.trim(),
    lines.length ? `\nConcepts in play (from the organisation's ontologies):\n${lines.join('\n')}\nUse these terms where they fit, and say when something falls outside them.` : '',
    profile ? `\nThis is for a ${profile.label.toLowerCase()}. Write for a professional who reviews it; don't present it as ${profile.id === 'law' ? 'legal' : 'medical'} advice to a particular person.` : '',
  ].filter(Boolean).join('\n');
}

/* ------------------------------------------------------------ the picture */

/**
 * A radial layout of the concepts a prompt and an answer touched, with their
 * ancestors, per pack: → { nodes: [{ id, label, x, y, depth, from: 'prompt' | 'answer' | 'both' | 'path' }], edges: [[i, j]] }.
 * Pure geometry, so the sandbox can draw it as SVG and tests can check it.
 */
export function ontologyPicture(ix, promptIds, answerIds, { radius = 150 } = {}) {
  const P = new Set(promptIds), A = new Set(answerIds);
  const keep = new Set();
  for (const id of [...P, ...A]) for (const c of pathOf(ix, id)) keep.add(c.id);
  if (!keep.size) return { nodes: [], edges: [] };
  const childrenOf = (id) => (ix.kids.get(id) ?? []).filter((k) => keep.has(k) && ix.byId.get(k).broader[0] === id);
  const roots = [...keep].filter((id) => !ix.byId.get(id).broader.length || !keep.has(ix.byId.get(id).broader[0]));
  const nodes = [], edges = [], at = new Map();
  let leaf = 0;
  const leaves = (id) => { const k = childrenOf(id); return k.length ? k.reduce((n, x) => n + leaves(x), 0) : 1; };
  const total = roots.reduce((n, r) => n + leaves(r), 0) || 1;
  let maxDepth = 1;
  const depthOf = (id, d = 1) => { maxDepth = Math.max(maxDepth, d); childrenOf(id).forEach((k) => depthOf(k, d + 1)); };
  roots.forEach((r) => depthOf(r));
  const place = (id, depth, parent) => {
    const k = childrenOf(id);
    let angle;
    if (!k.length) { angle = ((leaf + 0.5) / total) * Math.PI * 2; leaf++; }
    const i = nodes.length;
    nodes.push(null);
    at.set(id, i);
    const childIdx = k.map((x) => place(x, depth + 1, i));
    if (k.length) angle = childIdx.reduce((s, ci) => s + nodes[ci].angle, 0) / childIdx.length;
    const r = (depth / maxDepth) * radius;
    const c = ix.byId.get(id);
    nodes[i] = { id, label: c.label, depth, angle, x: Math.round(Math.cos(angle - Math.PI / 2) * r), y: Math.round(Math.sin(angle - Math.PI / 2) * r), from: P.has(id) && A.has(id) ? 'both' : P.has(id) ? 'prompt' : A.has(id) ? 'answer' : 'path' };
    if (parent != null) edges.push([parent, i]);
    return i;
  };
  roots.forEach((r) => place(r, 1, null));
  return { nodes, edges };
}
