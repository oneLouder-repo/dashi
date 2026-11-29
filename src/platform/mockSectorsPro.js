/**
 * Two professional sectors for the NS AI sector profiles (d, 2026-11-29):
 * a small law office and a small community health clinic. Everything here
 * is made up: the firms, the people, the findings and the titles. They
 * exist so the law and health ontologies and guards in the NS AI sandbox
 * have a realistic place to be tried. Nothing here is legal or medical advice.
 */
const common = {
  limit: ['the sample is drawn from a single region', 'much of the data is self-reported', 'the follow-up period is short', 'rural and remote clients are under-represented'],
  method: ['interviews with front-line staff and clients', 'a file review of closed matters', 'administrative data from the provincial department', 'a mixed-methods design'],
};

export const PRO_SECTORS = {
  law: {
    ...common,
    mission: 'Plain, affordable legal help for the people and small organisations of Kestrel Bay.',
    vision: 'A town where nobody faces a legal problem alone or in the dark.',
    values: 'Confidentiality · Plain language · Fair fees · Access to justice',
    titles: ['Lawyer', 'Associate Lawyer', 'Paralegal', 'Legal Assistant', 'Law Clerk', 'Office Manager', 'Articling Clerk'],
    teams: [['Wills and Estates', '#5b4b8a'], ['Real Estate', '#2a78d6'], ['Family Law', '#c4622d'], ['Non-profit and Small Business', '#1d7a46'], ['Office', '#59607a']],
    actors: [['Clients', 'community'], ['Provincial courts', 'gatekeeper'], ['Law society', 'gatekeeper'], ['Legal aid', 'resource'], ['Land registry', 'resource'], ['Banks and lenders', 'resource'], ['Opposing counsel', 'other'], ['Community legal clinics', 'ally'], ['Non-profit clients', 'community'], ['Mediators', 'ally'], ['Notaries', 'ally'], ['Court registry', 'gatekeeper'], ['Professional insurer', 'resource'], ['Public library', 'ally'], ['Settlement agencies', 'ally'], ['Accountants', 'ally']],
    tags: ['wills', 'estates', 'powers of attorney', 'real estate', 'family law', 'non-profit governance', 'small business', 'limitation periods', 'privilege', 'conflict check', 'plain language', 'access to justice'],
    facets: { Practice: ['wills and estates', 'real estate', 'family', 'non-profit', 'small business'], Stage: ['intake', 'conflict check', 'retainer', 'open', 'closed'], Use: ['client', 'court', 'internal', 'public'] },
    topic: ['wills and powers of attorney', 'buying a first home', 'separation agreements', 'non-profit bylaws', 'small business leases', 'plain-language retainers'],
    place: ['Kestrel Bay', 'the county', 'the province'],
    finding: ['clients read a one-page retainer twice as often as a long one', 'most estate disputes start with a will that was never updated', 'non-profit boards rarely review their bylaws after incorporation', 'a reminder call halves missed limitation dates'],
    why: ['it is the precedent we start from', 'it explains the rule in plain words', 'it is the law society guidance we follow'],
    journals: ['Small Practice Review', 'Plain Law Quarterly', 'Access to Justice Notes'],
    publishers: ['Tidemark Law', 'Kestrel Bay Legal Information Society (made up)', 'Small Firm Press'],
    refTitles: ['Plain-language retainers', 'Wills that age well', 'Bylaws for small non-profits', 'Limitation periods at a glance', 'Conflict checks in a small office', 'Privilege and email', 'Separation without court', 'A first home, step by step', 'Leases for small businesses', 'Powers of attorney explained'],
    objectives: [
      { title: 'Help people early', measures: [['Free first consultations', 'consultations / yr', 240, 60, 170], ['Clinic nights at the library', 'nights / yr', 24, 4, 14]], goals: ['A monthly legal information night', 'One-page guides for the five commonest problems'] },
      { title: 'Run a careful office', measures: [['Matters with a conflict check before opening', '%', 100, 80, 97], ['Limitation dates diarised', '%', 100, 85, 99]], goals: ['Every matter checked for conflicts before it opens', 'A second diary for every limitation date'] },
      { title: 'Fair, clear fees', measures: [['Matters on a fixed fee', '%', 60, 20, 44]], goals: ['Fixed fees for wills, closings and bylaws'] },
    ],
    tasks: ['Conflict check', 'Retainer letter', 'Will signing', 'Real estate closing', 'Bylaw review', 'Limitation date review', 'Trust account reconciliation', 'Law society filing', 'Library clinic night', 'File closing letter'],
    shows: [['Plain Law', 'Short, plain answers to the legal questions people in Kestrel Bay ask most.']],
    episodes: ['What a will does and doesn’t do', 'Buying your first home', 'Powers of attorney', 'Your non-profit’s bylaws', 'When to call a lawyer'],
    docs: ['Office procedures manual', 'Retainer template', 'Privacy policy', 'AI use policy (draft)'],
    files: ['Retainer template', 'Conflict check form', 'Will instructions checklist', 'Closing checklist', 'Bylaw review checklist', 'File closing letter template'],
    folders: ['Precedents', 'Office procedures', 'Law society', 'Public guides'],
  },
  health: {
    ...common,
    mission: 'Good primary care close to home, for everyone in Kestrel Bay and the county around it.',
    vision: 'A community where everyone has a care team who knows them.',
    values: 'Dignity · Privacy · Equity · Team care · Prevention',
    titles: ['Family Physician', 'Nurse Practitioner', 'Registered Nurse', 'Licensed Practical Nurse', 'Social Worker', 'Dietitian', 'Pharmacist', 'Medical Office Assistant', 'Clinic Manager', 'Mental Health Clinician'],
    teams: [['Primary Care', '#1d7a46'], ['Chronic Disease', '#2a78d6'], ['Mental Health', '#7a5cff'], ['Community Outreach', '#e3a33b'], ['Front Desk and Records', '#59607a']],
    actors: [['Patients', 'community'], ['Regional health authority', 'gatekeeper'], ['Provincial health department', 'gatekeeper'], ['Hospital', 'resource'], ['Pharmacies', 'ally'], ['Home care', 'ally'], ['Specialists', 'resource'], ['Public health', 'ally'], ['Community organisations', 'ally'], ['Mental health services', 'ally'], ['Schools', 'community'], ['Seniors’ groups', 'community'], ['Privacy commissioner', 'gatekeeper'], ['Medical regulator', 'gatekeeper'], ['Electronic records vendor', 'other'], ['Food bank', 'ally']],
    tags: ['primary care', 'chronic disease', 'diabetes', 'mental health', 'immunization', 'referrals', 'consent', 'privacy', 'health equity', 'team care', 'prevention', 'outreach'],
    facets: { Programme: ['primary care', 'chronic disease', 'mental health', 'outreach'], Stage: ['intake', 'assessment', 'plan', 'follow-up'], Use: ['clinical', 'operations', 'community', 'public'] },
    topic: ['diabetes care in a small clinic', 'team-based primary care', 'mental health walk-in hours', 'flu and COVID immunization clinics', 'referral wait times', 'outreach to people without a family doctor'],
    place: ['Kestrel Bay', 'the county', 'the health region'],
    finding: ['team visits cut repeat appointments for people with diabetes', 'evening walk-in hours reach people who work days', 'most referral delays happen before the letter is sent', 'outreach clinics find people who had no family doctor'],
    why: ['it is the guideline we follow', 'it shows how other small clinics organise team care', 'it explains consent in plain words'],
    journals: ['Rural Primary Care Notes', 'Team Care Review', 'Community Health Practice'],
    publishers: ['Fernhill Community Health Clinic', 'County Health Coalition (made up)', 'Primary Care Press'],
    refTitles: ['Team care for diabetes', 'Walk-in hours that work', 'Consent in plain words', 'Referral letters that get read', 'Immunization clinics in small towns', 'Privacy in a small clinic', 'Outreach without a family doctor', 'Mental health first contact', 'Charting for the team', 'Health equity in rural care'],
    objectives: [
      { title: 'Everyone has a care team', measures: [['Patients attached to a provider', 'patients', 4200, 2800, 3650], ['People seen at outreach clinics', 'people / yr', 600, 80, 340]], goals: ['Outreach clinics in three county halls', 'A care team for every new patient within a month'] },
      { title: 'Care that keeps people well', measures: [['Diabetes patients with a care plan', '%', 90, 55, 74], ['Flu immunizations', 'doses / yr', 1800, 900, 1400]], goals: ['A care plan for every diabetes patient', 'Two community immunization days a season'] },
      { title: 'Privacy people can trust', measures: [['Staff privacy training up to date', '%', 100, 70, 92]], goals: ['Yearly privacy training for everyone', 'A plain-language privacy notice at the front desk'] },
    ],
    tasks: ['Flu clinic planning', 'Diabetes care plan review', 'Referral backlog review', 'Privacy training', 'Outreach clinic', 'Records audit', 'Walk-in schedule', 'Community health fair', 'Accreditation self-assessment', 'Annual report'],
    shows: [['Clinic Notes', 'The Fernhill team on staying well, plainly.']],
    episodes: ['Getting the most from your visit', 'Diabetes, day to day', 'Why the flu shot', 'Talking about mental health', 'Your health record and your privacy'],
    docs: ['Clinic procedures manual', 'Privacy policy', 'Consent forms (templates)', 'AI use policy (draft)'],
    files: ['Referral letter template', 'Consent form template', 'Diabetes care plan template', 'Privacy breach checklist', 'Immunization clinic checklist', 'Front desk script'],
    folders: ['Templates', 'Policies', 'Training', 'Public guides'],
  },
};
