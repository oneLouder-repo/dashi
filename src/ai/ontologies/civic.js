// Community and public-sector vocabularies (stage 8, 2026-11-29), both written for Dashi as
// examples (not standards), so plain-language prompts land on a concept.
//
// NONPROFIT_PRACTICE: the everyday words of a non-profit or charity.
// MUNICIPAL_PRACTICE: the everyday words of a municipality or a regional government.
// `same` names the matching concept in another pack ('pack id:label'): the bench draws that crosswalk.
const c = (id, label, broader, alt, same) => ({ id, label, ...(broader ? { broader: [broader] } : {}), ...(alt ? { alt } : {}), ...(same ? { same } : {}) });

export const NONPROFIT_PRACTICE = {
  id: 'nonprofit-practice', name: 'Non-profit or charity: practice words (Example)', short: 'Non-profit words', sector: 'nonprofit', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a non-profit or a registered charity: the people it serves, donors and funders, volunteers, the board and its duties. Not a standard.',
  concepts: [
    c('served', 'People we serve'), c('support', 'Donors and funders'), c('team', 'Volunteers and board'), c('work', 'Programs and impact'), c('duties', 'Duties'),
    c('participant', 'Participant or client', 'served', ['participant', 'participants', 'client', 'clients', 'beneficiary', 'service user', 'member']),
    c('case-notes', 'Case notes and intake', 'served', ['case notes', 'case note', 'intake form', 'client file', 'needs assessment']),
    c('story', 'Participant story', 'served', ['impact story', 'client story', 'testimonial', 'photo consent', 'story consent']),
    c('donor', 'Donor', 'support', ['donor', 'donors', 'giver', 'supporter', 'monthly donor'], ['fibo-slice:Party in a role']),
    c('donor-records', 'Donor records', 'support', ['donor list', 'giving history', 'gift amount', 'donor database', 'major gift prospect']),
    c('receipt', 'Tax receipt', 'support', ['tax receipt', 'charitable receipt', 'charity number', 'registration number']),
    c('funder', 'Funder and grant', 'support', ['funder', 'grant', 'grant application', 'foundation', 'grant report']),
    c('volunteer', 'Volunteer', 'team', ['volunteer', 'volunteers', 'volunteer shift', 'police check']),
    c('board', 'Board', 'team', ['board', 'board of directors', 'board meeting', 'agm', 'bylaws', 'governance']),
    c('program', 'Program', 'work', ['program', 'programs', 'service', 'drop-in', 'workshop']),
    c('outcome', 'Outcome and impact', 'work', ['outcome', 'outcomes', 'impact', 'logic model', 'theory of change', 'evaluation']),
    c('report', 'Funder report', 'work', ['funder report', 'annual report', 'impact report', 'final report']),
    c('t3010', 'Charity return', 'duties', ['t3010', 'charity return', 'registered charity', 'cra charities']),
    c('privacy', 'Privacy and consent', 'duties', ['privacy', 'consent', 'pipeda', 'confidential']),
    c('safeguarding', 'Safeguarding', 'duties', ['safeguarding', 'vulnerable sector', 'duty to report', 'child protection']),
    c('community-data', 'Community-held data', 'duties', ['ocap', 'care principles', 'community data', 'data sovereignty']),
  ],
};

export const MUNICIPAL_PRACTICE = {
  id: 'municipal-practice', name: 'Municipality: practice words (Example)', short: 'Municipal words', sector: 'municipal', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a town, a county or a regional municipality: residents, property, permits, council, procurement, access to information and duties. Not a standard.',
  concepts: [
    c('residents', 'Residents'), c('services', 'Services'), c('council', 'Council and decisions'), c('buying', 'Procurement'), c('duties', 'Duties'),
    c('resident', 'Resident', 'residents', ['resident', 'residents', 'ratepayer', 'citizen', 'taxpayer']),
    c('property', 'Property and assessment', 'residents', ['roll number', 'assessment', 'property tax', 'tax bill', 'tax arrears', 'pid']),
    c('complaint', 'Complaint and bylaw enforcement', 'residents', ['complaint', 'bylaw complaint', 'bylaw enforcement', 'dangerous or unsightly', 'compliance order']),
    c('assistance', 'Social and housing assistance', 'residents', ['social assistance', 'housing assistance', 'rent supplement', 'low-income rebate']),
    c('permit', 'Permit and licence', 'services', ['building permit', 'development permit', 'business licence', 'variance', 'zoning']),
    c('service-request', 'Service request', 'services', ['311', 'service request', 'pothole', 'snow clearing', 'garbage collection']),
    c('emergency', 'Emergency management', 'services', ['emergency management', 'evacuation', 'emergency alert', 'comfort centre']),
    c('meeting', 'Council meeting', 'council', ['council meeting', 'agenda', 'minutes', 'motion', 'staff report']),
    c('in-camera', 'Closed session', 'council', ['in camera', 'in-camera', 'closed session', 'confidential item']),
    c('bylaw', 'Bylaw and policy', 'council', ['bylaw', 'by-law', 'policy', 'municipal planning strategy', 'land use bylaw']),
    c('consultation', 'Public consultation', 'council', ['public consultation', 'public hearing', 'survey results', 'engagement', 'what we heard']),
    c('rfp', 'Tender and RFP', 'buying', ['rfp', 'tender', 'request for proposals', 'bid', 'sole source']),
    c('evaluation', 'Bid evaluation', 'buying', ['bid evaluation', 'scoring the bids', 'award the contract', 'evaluation matrix']),
    c('access', 'Access to information', 'duties', ['access to information', 'foi', 'foipop', 'privacy request', 'information request', 'severing']),
    c('aia', 'Algorithmic impact', 'duties', ['algorithmic impact assessment', 'automated decision', 'aia']),
    c('accessibility', 'Accessibility', 'duties', ['accessibility', 'plain language', 'alternate format', 'translation']),
  ],
};
