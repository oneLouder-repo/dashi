/**
 * Three small professional orgs for trying the NS AI sector profiles
 * (d, 2026-11-29). Both are made up, in the made-up town of Kestrel Bay:
 *
 *   tidemark-law     Tidemark Law: a six-person general practice (wills and estates,
 *                    real estate, family, non-profits and small business). Law profile.
 *   fernhill-health  Fernhill Community Health Clinic: a nine-person team-care clinic
 *                    (primary care, diabetes, mental health, outreach). Health profile.
 *   driftwood-rce    Driftwood Regional Centre for Education: a small regional school board
 *                    office (eight schools, primary to grade 12). Education profile (stage 4).
 *
 * Each has the AI tools on, Rhizome for the sandbox's facts, a starter AI
 * policy whose words the proxy enforces, and `aiProfile` so the NS AI
 * sandbox opens with that sector's ontologies and guards. No real clients or
 * patients: the example prompts use made-up names marked Example.
 */
import { mockDocs } from '../mockOrgs.js';
import { seedRhizome } from '../../rhizome/setup.js';

const at = (d) => `${d}T15:00:00.000Z`;
const rule = (id, useCase, light, safeguards, words, dataAllowed = []) => ({ id, useCase, light, safeguards, words, dataAllowed, createdAt: at('2026-11-29'), updatedAt: at('2026-11-29') });
const principle = (id, title, statement) => ({ id, title, statement, createdAt: at('2026-11-29'), updatedAt: at('2026-11-29') });

export const SECTOR_ORGS = [
  {
    id: 'org-tidemark', slug: 'tidemark-law', name: 'Tidemark Law', plan: 'standard', sector: 'law', profile: 'law', people: 6, color: '#5b4b8a', motif: 'hex',
    about: 'A small general practice in Kestrel Bay (made up): wills and estates, real estate, family law, non-profits and small business, with a free legal information night at the library.',
    titles: ['Lawyer and Principal', 'Associate Lawyer', 'Paralegal', 'Legal Assistant', 'Office Manager', 'Articling Clerk'],
    policy: {
      principles: [
        principle('p-confidential', 'Client confidences stay in the office', 'Nothing a client tells us in confidence, and nothing privileged, goes to an AI tool.'),
        principle('p-lawyer-decides', 'A lawyer decides', 'AI drafts; a lawyer reads every word before it reaches a client, a court or the other side.'),
        principle('p-plain', 'Plain language first', 'We use AI to make our documents easier to read, never to make them longer.'),
      ],
      rules: [
        rule('r-public-guides', 'Plain-language public guides and handouts', 'Green: go ahead', 'A lawyer checks each guide before it is printed.', [], ['Public information']),
        rule('r-templates', 'First drafts of templates and checklists, with placeholders', 'Green: go ahead', 'Placeholders only, never a real client’s details.', [], ['Placeholders']),
        rule('r-research', 'Research questions about the law', 'Amber: with care', 'Check every case and statute it names against the source before relying on it.', ['case law', 'precedent', 'statute'], ['Public law']),
        rule('r-privileged', 'Anything privileged or told in confidence', 'Red: not here', 'Never. It stays in the file.', ['privileged', 'solicitor-client', 'without prejudice', 'in confidence', 'settlement figure']),
        rule('r-trust', 'Trust account records', 'Red: not here', 'Never. The trust ledger stays in the accounting system.', ['trust account', 'trust ledger']),
      ],
    },
  },
  {
    id: 'org-fernhill', slug: 'fernhill-health', name: 'Fernhill Community Health Clinic', plan: 'standard', sector: 'health', profile: 'health', people: 9, color: '#1d7a46', motif: 'leaf',
    about: 'A small team-care clinic in Kestrel Bay (made up): family physicians, a nurse practitioner, nurses, a dietitian, a social worker and a mental health clinician, with outreach clinics in the county halls.',
    titles: ['Clinic Lead and Family Physician', 'Nurse Practitioner', 'Clinic Manager', 'Registered Nurse', 'Dietitian', 'Social Worker', 'Mental Health Clinician', 'Medical Office Assistant', 'Licensed Practical Nurse'],
    policy: {
      principles: [
        principle('p-ehr', 'Patient information stays in the EMR', 'No patient’s name, health card number, chart or condition goes to an AI tool.'),
        principle('p-clinician', 'A clinician decides', 'AI can draft handouts and plans; clinical decisions are made by the care team, for each patient.'),
        principle('p-equity', 'Care for everyone', 'We check AI drafts for plain language and for who they might leave out.'),
      ],
      rules: [
        rule('r-handouts', 'Plain-language handouts and posters', 'Green: go ahead', 'A clinician checks each handout before it goes out.', [], ['Public information']),
        rule('r-ops', 'Planning clinics, schedules and outreach', 'Green: go ahead', 'Numbers and places only, never patients.', [], ['Operations']),
        rule('r-templates', 'Letter and form templates, with placeholders', 'Amber: with care', 'Placeholders only; the clinician fills them in the EMR.', ['referral letter', 'consent form'], ['Placeholders']),
        rule('r-patient', 'Anything about a particular patient', 'Red: not here', 'Never. It stays in the EMR.', ['health card', 'chart number', 'date of birth', 'diagnosed with']),
        rule('r-dosing', 'Medication doses for a particular patient', 'Red: not here', 'A prescriber decides, with the patient, from the clinical references.', ['what dose', 'how much should', 'dosage for']),
      ],
    },
  },
  {
    id: 'org-driftwood', slug: 'driftwood-rce', name: 'Driftwood Regional Centre for Education', plan: 'standard', sector: 'education', profile: 'education', people: 8, color: '#2f6fb0', motif: 'star',
    about: 'A small regional school board office in Kestrel Bay (made up): eight schools from primary to grade 12, an adult learning centre, and a learning technology team piloting AI with teachers.',
    titles: ['Regional Executive Director', 'Director of Programs', 'Learning Technology Lead', 'Principal, Kestrel Bay High', 'Resource Teacher', 'Guidance Counsellor', 'Grade 7 Teacher', 'Privacy and Records Officer'],
    policy: {
      principles: [
        principle('p-students-first', 'Students first', 'We use AI where it helps students learn, and never where it would decide something about a student.'),
        principle('p-families', 'Families know', 'Families hear in plain words how AI is used in their child’s classroom.'),
        principle('p-staff-learn', 'Staff learn together', 'Teachers try AI in our learning community first, and share what worked and what didn’t.'),
      ],
      rules: [
        rule('r-planning', 'School improvement planning with whole-school numbers', 'Green: go ahead', 'Totals and percentages only, never a student or a class small enough to point to one.', [], ['Aggregate data']),
        rule('r-translate', 'Translating notices for families', 'Amber: with care', 'A fluent speaker checks it before it goes home.', ['translate this notice', 'translate for families'], ['Public information']),
        rule('r-photos', 'Student photos, artwork or voices', 'Red: not here', 'Never. They stay in our own systems, with consent on file.', ['student photo', 'photos of students', 'student artwork', 'recording of students']),
      ],
    },
  },
  {
    id: 'org-saltbox', slug: 'saltbox-hardware', name: 'Saltbox Hardware and Supply', plan: 'standard', sector: 'business', profile: 'small-business', people: 7, color: '#c4622d', motif: 'house',
    about: 'A family hardware store and lumber yard on Main Street in Kestrel Bay (made up): seven staff, a contractor desk, deliveries across the county, and an owner trying AI for posts, quotes and the books.',
    titles: ['Owner', 'Store Manager', 'Bookkeeper', 'Sales Associate', 'Yard Lead', 'Delivery Driver', 'Paint Desk Lead'],
    policy: {
      principles: [
        principle('p-customers', 'Customers first', 'We use AI to serve customers better, never to sell them something they don’t need.'),
        principle('p-owner-signs', 'The owner signs the money', 'Every price, quote and tax number is checked by a person before it goes out.'),
        principle('p-crew', 'Look after the crew', 'Staff details stay in the office files, and nobody is judged by an AI.'),
      ],
      rules: [
        rule('r-contractor', 'Contractor account balances and credit limits', 'Red: not here', 'Never. They stay in the point-of-sale system.', ['contractor account', 'credit limit', 'account balance for', 'overdue account']),
        rule('r-supplier-prices', 'Supplier price lists and our costs', 'Amber: with care', 'Our totals are fine; never paste a supplier’s confidential price list.', ['supplier price list', 'our cost on', 'wholesale price'], ['Totals']),
        rule('r-tips', 'Project tips and how-to posts', 'Green: go ahead', 'A staff member checks safety advice before it’s posted.', [], ['Public information']),
      ],
    },
  },
];

/** One sector org's documents: the shared generator for the bulk, then shaped into a small office or clinic. */
export function sectorBundle(spec) {
  const { docs, files } = mockDocs({
    id: spec.id, slug: spec.slug, name: spec.name, plan: spec.plan, sector: spec.sector, people: spec.people,
    maps: 1, plans: 1, shows: 1, dashboards: 2, color: spec.color, motif: spec.motif, palette: 'corporate', shape: 'rounded',
    domain: `${spec.slug}.example`, address: 'Kestrel Bay, NS (made up)',
  });
  const org = docs.org;
  Object.values(org.staff).forEach((s, i) => { if (spec.titles[i]) s.title = spec.titles[i]; });
  Object.assign(org, {
    description: spec.about,
    aiProfile: spec.profile,
    plugins: { ...(org.plugins ?? {}), ai: true, 'ai-policy': true, 'ai-register': true, 'prompt-commons': true, 'plain-words': true, rhizome: true, graph: true },
  });
  const coll = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  docs['plugin/ai-policy'] = { id: 'plugin/ai-policy', collections: { principles: coll(spec.policy.principles), rules: coll(spec.policy.rules) } };
  docs.rhizome = seedRhizome(docs);
  return { docs, files };
}

export const SECTOR_CLIENTS = SECTOR_ORGS.map((o) => ({ id: o.id, slug: o.slug, name: o.name, plan: o.plan, docs: () => sectorBundle(o).docs, bundle: () => sectorBundle(o) }));
