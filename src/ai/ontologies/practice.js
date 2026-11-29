// Two small practice vocabularies, written for Dashi as examples (not standards).
// They hold the everyday words of a small law office and a small clinic, so prompts
// in plain language land on a concept; the standards (SALI LMSS, FHIR, DPV) sit beside them.
// `same` names the matching concept in a standard ('pack id:label'): the bench draws that crosswalk.
const c = (id, label, broader, alt, same) => ({ id, label, ...(broader ? { broader: [broader] } : {}), ...(alt ? { alt } : {}), ...(same ? { same } : {}) });

export const LAW_PRACTICE = {
  id: 'law-practice', name: 'Small law office: practice words (Example)', short: 'Law office words', sector: 'law', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a small general practice: matters, people, steps, duties and documents. Not a standard; pair it with SALI LMSS.',
  concepts: [
    c('matter', 'Matter'), c('people', 'People in a matter'), c('steps', 'Steps in a matter'), c('duties', 'Professional duties'), c('documents', 'Legal documents'),
    c('wills-estates', 'Wills and estates', 'matter', ['will', 'wills', 'estate', 'probate', 'executor', 'inheritance'], ['sali-lmss:Estates, Gifts, and Trusts Law']),
    c('poa', 'Power of attorney', 'wills-estates', ['power of attorney', 'powers of attorney', 'personal directive']),
    c('real-estate', 'Real estate', 'matter', ['closing', 'purchase and sale', 'deed', 'mortgage', 'title search'], ['sali-lmss:Real Property Law']),
    c('family', 'Family law', 'matter', ['separation', 'divorce', 'custody', 'parenting time', 'child support', 'separation agreement'], ['sali-lmss:Personal and Family Law']),
    c('nonprofit', 'Non-profit governance', 'matter', ['bylaws', 'bylaw', 'society', 'incorporation', 'board of directors', 'charity'], ['sali-lmss:Non-Profit and Tax-Exempt Organizations Law']),
    c('small-business', 'Small business', 'matter', ['lease', 'shareholder agreement', 'incorporate', 'partnership agreement'], ['sali-lmss:Business Organizations Law']),
    c('injury', 'Personal injury', 'matter', ['personal injury', 'slip-and-fall', 'slip and fall', 'car accident', 'negligence'], ['sali-lmss:Personal Injury and Tort Law']),
    c('client', 'Client', 'people', ['client', 'clients']),
    c('opposing', 'Opposing party', 'people', ['opposing party', 'other side', 'opposing counsel']),
    c('witness', 'Witness', 'people', ['witness', 'witnesses']),
    c('intake', 'Intake', 'steps', ['intake', 'first consultation', 'initial consultation']),
    c('conflict-check', 'Conflict check', 'steps', ['conflict check', 'conflict of interest', 'conflicts search']),
    c('retainer', 'Retainer', 'steps', ['retainer', 'engagement letter', 'fee agreement']),
    c('limitation', 'Limitation period', 'steps', ['limitation period', 'limitation date', 'deadline to sue', 'time limit']),
    c('undertaking', 'Undertaking', 'steps', ['undertaking', 'undertakings']),
    c('closing-file', 'Closing a file', 'steps', ['close the file', 'file closing', 'closing letter']),
    c('privilege', 'Solicitor-client privilege', 'duties', ['privilege', 'privileged', 'solicitor-client', 'lawyer-client privilege', 'without prejudice']),
    c('confidentiality', 'Confidentiality', 'duties', ['confidential', 'confidentiality']),
    c('trust-account', 'Trust account', 'duties', ['trust account', 'trust funds', 'trust ledger']),
    c('competence', 'Competence', 'duties', ['competence', 'supervision']),
    c('affidavit', 'Affidavit', 'documents', ['affidavit', 'sworn statement', 'statutory declaration']),
    c('contract', 'Contract', 'documents', ['contract', 'agreement', 'clause'], ['sali-lmss:Contract Law']),
    c('pleading', 'Pleading', 'documents', ['statement of claim', 'defence', 'pleading', 'notice of action']),
    c('letter', 'Letter', 'documents', ['demand letter', 'reporting letter', 'opinion letter']),
  ],
};

export const CLINIC_PRACTICE = {
  id: 'clinic-practice', name: 'Small clinic: practice words (Example)', short: 'Clinic words', sector: 'health', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a small community clinic: visits, people, records, programmes and duties. Not a standard; pair it with FHIR, and with SNOMED CT or ICD-10-CA if you hold a licence.',
  concepts: [
    c('care', 'Care'), c('people', 'People in care'), c('records', 'Records'), c('programmes', 'Programmes'), c('duties', 'Duties'),
    c('visit', 'Visit', 'care', ['visit', 'appointment', 'walk-in', 'check-up', 'follow-up'], ['hl7-fhir-r4:Encounter']),
    c('triage', 'Triage', 'care', ['triage', 'urgent', 'same day']),
    c('referral', 'Referral', 'care', ['referral', 'refer', 'specialist', 'wait list', 'waitlist'], ['hl7-fhir-r4:Service Request']),
    c('prescription', 'Prescription', 'care', ['prescription', 'refill', 'medication', 'medications', 'dose'], ['hl7-fhir-r4:Medication Request']),
    c('immunization', 'Immunization', 'care', ['flu shot', 'vaccine', 'immunization', 'booster', 'flu clinic'], ['hl7-fhir-r4:Immunization']),
    c('patient', 'Patient', 'people', ['patient', 'patients'], ['hl7-fhir-r4:Patient']),
    c('caregiver', 'Caregiver', 'people', ['caregiver', 'family member', 'substitute decision-maker']),
    c('provider', 'Provider', 'people', ['physician', 'family doctor', 'nurse practitioner', 'nurse', 'dietitian', 'social worker']),
    c('chart', 'Chart', 'records', ['chart', 'chart note', 'health record', 'emr', 'medical record'], ['hl7-fhir-r4:Composition']),
    c('health-card', 'Health card number', 'records', ['health card', 'health card number', 'msi number'], ['hl7-fhir-r4:Coverage']),
    c('lab', 'Lab result', 'records', ['lab result', 'bloodwork', 'a1c', 'test result'], ['hl7-fhir-r4:Observation']),
    c('diabetes', 'Diabetes care', 'programmes', ['diabetes', 'blood sugar', 'insulin'], ['hl7-fhir-r4:Condition']),
    c('mental-health', 'Mental health', 'programmes', ['mental health', 'anxiety', 'depression', 'counselling'], ['hl7-fhir-r4:Condition']),
    c('outreach', 'Outreach', 'programmes', ['outreach', 'community clinic', 'no family doctor']),
    c('consent', 'Consent', 'duties', ['consent', 'informed consent', 'permission'], ['hl7-fhir-r4:Consent']),
    c('privacy', 'Privacy of health information', 'duties', ['privacy', 'personal health information', 'phi', 'breach']),
    c('scope', 'Scope of practice', 'duties', ['scope of practice', 'delegation']),
  ],
};
