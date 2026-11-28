/**
 * Mobilize stage 5 for "Strategic AI at Actua": a few calls in the academic
 * stream, so the page and the roadmap's yellow signs have something to show.
 * Every call here is made up (each title says "Example"): a starting draft
 * for the knowledge lead to replace with real calls. The land-based object
 * stays with its holders: its call waits on their sign-off, and the holders
 * choose how they are named.
 *
 * `addAcademic(doc)` is idempotent: it adds calls that are missing and leaves
 * anything already there alone.
 */
import { migrateMobilize } from './model.js';

const author = (id, name, staffId, roles, more = {}) => ({ id, name, staffId, affiliation: 'Actua', roles, holder: false, corresponding: false, ...more });
const research = (roles, more) => author('au-research', 'Research and evaluation lead (to name)', 'a-research', roles, more);
const ai = (roles, more) => author('au-ai', 'AI programs lead (to name)', 'a-ai', roles, more);

export const ACTUA_CALLS = [
  { id: 'call-forum-2027', title: 'Example: national forum on AI in K-12 education, 2027', kind: 'conference', host: 'Example education research society', deadline: '2026-12-12', decision: '2027-02-15', eventStart: '2027-05-26', place: 'Online and in person',
    limit: 250, format: '20-minute paper, then questions', status: 'drafting', objectIds: ['ko-confidence-gap', 'ko-adult-learning'],
    abstract: 'Across Actua’s 2026 survey of camp participants and the teachers who work with them, young people reported more confidence with AI tools than their teachers did. This paper describes the gap, what educators asked for, and how a short, hands-on professional learning model closed part of it.',
    authors: [research(['conceptualization', 'analysis', 'writing'], { corresponding: true }), ai(['methodology', 'editing'])], note: 'Made up for testing. Replace with a real call.' },
  { id: 'call-issue-families', title: 'Example: special issue on families, communities and AI literacy', kind: 'journal', host: 'Example journal of community education', deadline: '2027-02-15', decision: '2027-05-01', eventStart: '2027-11-01',
    limit: 300, format: 'Abstract first; full article of 7,000 words if invited', status: 'watching', objectIds: ['ko-family-literacy', 'ko-parent-voice'], abstract: '', authors: [], note: 'Made up for testing.' },
  { id: 'call-chapter-systems', title: 'Example: edited volume, systems change in STEM outreach', kind: 'book', host: 'Example university press', deadline: '2027-04-30', eventStart: '2028-03-01',
    limit: 500, format: 'Chapter proposal, then 6,000 words', status: 'watching', objectIds: ['ko-pipelines-systems'], abstract: '', authors: [research(['conceptualization'])], note: 'Made up for testing.' },
  { id: 'call-land-gathering', title: 'Example: land-based learning gathering, hosted by the holders’ community', kind: 'symposium', host: 'The holders’ community, on its own terms', deadline: '2027-06-01', eventStart: '2027-08-20',
    format: 'A sharing circle, not a paper', status: 'watching', objectIds: ['ko-land-based'], abstract: '',
    authors: [author('au-holders', 'Knowledge holders (named as they choose)', null, ['conceptualization', 'resources'], { affiliation: '', holder: true })],
    note: 'Made up for testing. Goes nowhere without the holders’ sign-off on the object.' },
  { id: 'call-teachers-2026', title: 'Example: provincial teachers’ conference, fall 2026', kind: 'conference', host: 'Example teachers’ federation', deadline: '2026-06-15', decision: '2026-08-01', eventStart: '2026-10-22', place: 'Halifax',
    limit: 150, format: 'Workshop, 75 minutes', status: 'presented', objectIds: ['ko-adult-learning'],
    abstract: 'A hands-on workshop for teachers who are new to AI tools, built as adult learning: start from what you already do, try one thing, plan what changes on Monday.',
    authors: [ai(['conceptualization', 'writing'], { corresponding: true }), research(['editing'])], submittedAt: '2026-06-10', note: 'Made up for testing.' },
];

export function addAcademic(input) {
  const doc = migrateMobilize(structuredClone(input));
  for (const c of ACTUA_CALLS) if (!doc.calls[c.id] && c.objectIds.some((id) => doc.objects[id])) doc.calls[c.id] = structuredClone(c);
  return migrateMobilize(doc);
}
