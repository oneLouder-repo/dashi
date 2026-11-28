/**
 * Mobilize stage 2 for "Strategic AI at Actua": the two-year knowledge
 * mobilization strategy (August 2026 to July 2028, camps to camps) laid over
 * the stage 1 objects: the strategy window, dates on outputs, the actors on
 * the ecosystem map each object reached, deliverables (major and minor)
 * and the community of practice's rhythm.
 *
 * Deliverables, dates and the rhythm are a starting draft for the knowledge
 * lead to react to, not Actua's commitments. Stories of use stay marked
 * "Example:" as in stage 1. Land-based knowledge stays with its holders: its
 * only deliverable is a share-back on their terms, and it reaches no one else.
 *
 * `addStage2(doc, strategy)` is idempotent: it fills what is missing and
 * leaves anything already changed alone.
 */
import { migrateMobilize } from './model.js';

const SEEDED = '2026-11-28';
const at = (d) => `${d}T15:00:00.000Z`;
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nodeByTitle = (strategy, start) => Object.values(strategy?.nodes ?? {}).find((n) => (n.title ?? '').startsWith(start))?.id ?? null;
const actor = (...keys) => keys.map((k) => `actor-${k}`);

/** Per object: start, lane, output dates, reach, and what is known about each piece of uptake. */
const OBJECTS = {
  'ko-confidence-gap': { start: '2026-08-18', lane: 'practice', outputs: { o1: { at: '2026-10-06' }, o2: { at: '2026-10-08' }, o3: { due: '2027-05-14' }, o4: { due: '2027-02-28' } },
    reach: actor('educators', 'members', 'ised', 'media', 'tmu'), uptake: { u1: { audience: 'members' }, u2: { audience: 'members', level: 'behaviour', msc: true }, u3: { audience: 'media', level: 'reaction' } } },
  'ko-family-literacy': { start: '2026-08-25', lane: 'practice', outputs: { o1: { due: '2027-01-20' }, o2: { at: '2026-09-15' }, o3: { due: '2027-09-30' } },
    reach: actor('parents', 'aistrategy', 'members'), uptake: { u1: { audience: 'policy', level: 'learning' }, u2: { audience: 'members', level: 'reaction' } } },
  'ko-pipelines-systems': { start: '2026-09-08', lane: 'academic', outputs: { o1: { due: '2027-06-30' }, o2: { due: '2027-10-15' }, o3: { at: '2026-11-19' } },
    reach: actor('actua'), uptake: { u1: { audience: 'staff', msc: true } } },
  'ko-land-based': { start: '2026-11-21', lane: 'learning', outputs: {}, reach: [], uptake: {} },
  'ko-ai-policy-lessons': { start: '2026-11-01', lane: 'internal', outputs: { o1: { due: '2027-02-10' } }, reach: [], uptake: {} },
  'ko-apple-guides': { start: '2026-11-21', lane: 'learning', outputs: { o1: { due: '2027-04-20' } }, reach: actor('apple'), uptake: {} },
  'ko-parent-voice': { start: '2026-08-04', lane: 'practice', outputs: { o1: { at: '2026-08-12' }, o2: { due: '2026-12-12' } },
    reach: actor('parents', 'channels'), uptake: { u1: { audience: 'families', level: 'reaction' } } },
  'ko-adult-learning': { start: '2026-10-01', lane: 'learning', outputs: { o1: { due: '2027-01-31' }, o2: { due: '2027-03-25' } }, reach: actor('educators', 'instructors'), uptake: {} },
};

/** A little more that came back this autumn (examples, dated before the seed). */
const MORE_UPTAKE = {
  'ko-confidence-gap': [{ id: 'u4', at: at('2026-11-20'), kind: 'story', text: 'Example: after the AI Exchange circle, three teachers ran the “what do your students already do with AI?” opener in their own classes and shared what students said.', audience: 'educators', level: 'behaviour' }],
  'ko-adult-learning': [{ id: 'u1', at: at('2026-11-06'), kind: 'count', text: 'Member PD leads at the first design clinic (example figure)', n: 18, audience: 'staff', level: 'reaction' }],
  'ko-parent-voice': [{ id: 'u2', at: at('2026-10-17'), kind: 'story', text: 'Example: a library partner added the family question to its own homework club sign-up, so answers now come from outside camps too.', audience: 'communities', level: 'behaviour' }],
};

/** Major deliverables carry the strategy; minor ones keep it moving. */
function deliverables(strategy) {
  const plan = (...titles) => titles.map((t) => nodeByTitle(strategy, t)).filter(Boolean);
  const has = (id) => (strategy?.nodes?.[id] ? [id] : []);
  const d = (id, title, size, kind, due, ownerId, objectIds, more = {}) => ({ id, title, size, kind, due, ownerId, objectIds, dependsOn: [], status: 'planned', planIds: [], audiences: [], note: '', ...more });
  return [
    // Major
    d('del-report-2027', 'Ready for AI? 2027: the second national survey', 'major', 'report', '2027-06-15', 'a-research', ['ko-confidence-gap', 'ko-adult-learning'], { audiences: ['educators', 'funders', 'media'], planIds: plan('Ready for AI? 2027'), note: 'Repeat the 2025 questions so the confidence gap can be tracked.' }),
    d('del-practice-paper', 'Practice paper: a national intermediary maps its system', 'major', 'paper', '2027-06-30', 'a-research', ['ko-pipelines-systems'], { audiences: ['researchers'], status: 'underway' }),
    d('del-tour', 'Family AI Literacy Tour: six stops, one national question', 'major', 'session', '2027-10-30', 'a-network', ['ko-family-literacy', 'ko-parent-voice', 'ko-pipelines-systems'], { audiences: ['families', 'communities'], dependsOn: ['del-family-kit'], planIds: plan('Tour design'), note: 'Designed as a three-tier probe (leadership decision, November 2026).' }),
    d('del-cancode-final', 'CanCode Stream 2 final results: what changed for teachers', 'major', 'report', '2028-03-31', 'a-vpd', ['ko-confidence-gap', 'ko-adult-learning', 'ko-apple-guides'], { audiences: ['funders', 'policy'], dependsOn: ['del-pd-module', 'del-report-2027'], note: 'CanCode projects end March 31, 2028, with quarterly results reporting along the way.' }),
    d('del-synthesis', 'Two-year synthesis: what Actua learned about AI literacy', 'major', 'report', '2028-06-30', 'a-research', ['ko-confidence-gap', 'ko-family-literacy', 'ko-pipelines-systems', 'ko-adult-learning'], { audiences: ['members', 'funders', 'policy', 'researchers'], dependsOn: ['del-tour', 'del-cancode-final'], planIds: has('goal-kmb') }),
    // Minor
    d('del-policy-brief', 'Policy brief: AI literacy as family literacy', 'minor', 'brief', '2026-09-15', 'a-vpd', ['ko-family-literacy'], { audiences: ['policy'], status: 'done', doneAt: '2026-09-15' }),
    d('del-one-pager', 'Ready for AI? in one page', 'minor', 'brief', '2026-10-06', 'a-research', ['ko-confidence-gap'], { audiences: ['educators', 'funders'], status: 'done', doneAt: '2026-10-06' }),
    d('del-tier-session', 'Staff session: sorting our work by tier', 'minor', 'session', '2026-11-19', 'a-advisor', ['ko-pipelines-systems'], { audiences: ['staff'], status: 'done', doneAt: '2026-11-19' }),
    d('del-parent-story', 'Story card: one parent’s question', 'minor', 'story', '2026-12-12', 'a-comms', ['ko-parent-voice'], { audiences: ['families', 'members'], status: 'underway' }),
    d('del-share-back', 'Share-back with InSTEM partner communities (their decision how)', 'minor', 'session', '2027-01-25', 'a-network', ['ko-land-based'], { audiences: ['communities'], note: 'Only if and as the knowledge holders choose. Nothing goes further without their sign-off.' }),
    d('del-pd-module', 'Teach module: closing the confidence gap', 'minor', 'module', '2027-02-28', 'a-ai', ['ko-confidence-gap', 'ko-adult-learning'], { audiences: ['educators'], status: 'underway', planIds: has('wp-learning-design') }),
    d('del-ai-policy', 'Staff AI use policy, approved by the board', 'minor', 'brief', '2027-03-31', 'a-research', ['ko-ai-policy-lessons'], { audiences: ['staff'], planIds: plan('AI use policy') }),
    d('del-family-kit', 'Family-night kit for member programs', 'minor', 'brief', '2027-03-31', 'a-comms', ['ko-family-literacy', 'ko-parent-voice'], { audiences: ['members', 'families'], note: 'Proposed by the November review of “AI literacy is family and community literacy”.' }),
    d('del-exchange-talk', 'AI Exchange 2027 talk', 'minor', 'talk', '2027-05-14', 'a-ceo', ['ko-confidence-gap'], { audiences: ['educators', 'members'] }),
    d('del-apple-pilot', 'Apple guide pilot with two member programs', 'minor', 'session', '2027-06-30', 'a-ai', ['ko-apple-guides'], { audiences: ['educators'], dependsOn: ['del-pd-module'], planIds: plan('Apple AI resources pilot') }),
    d('del-poster', 'Poster: three tiers, one probe', 'minor', 'poster', '2027-10-15', 'a-research', ['ko-pipelines-systems'], { audiences: ['researchers', 'funders'], dependsOn: ['del-practice-paper'] }),
  ];
}

/** Past dates of a rhythm (every `weeks` from `start`, before the seed date), less any that were missed. */
function heldDates(start, weeks, end = SEEDED, missed = []) {
  const out = [];
  for (let d = start; d < SEEDED && d <= end; d = addDays(d, weeks * 7)) if (!missed.includes(d)) out.push(d);
  return out;
}

const PRACTICE_ITEMS = [
  { id: 'pr-exchange', title: 'AI Exchange learning circle (educators)', kind: 'circle', start: '2026-09-17', end: '2028-06-29', every: 4, ownerId: 'a-ai', objectIds: ['ko-confidence-gap', 'ko-adult-learning'], missed: ['2026-10-15'], note: 'The community of practice from AI Exchange 2026, monthly online.' },
  { id: 'pr-review', title: 'Quarterly knowledge review', kind: 'review', start: '2026-09-30', end: '2028-07-31', every: 13, ownerId: 'a-research', objectIds: [], note: 'Every object due for review, and what the plan should learn.' },
  { id: 'pr-convene', title: 'Member network Convene: what’s working', kind: 'convene', start: '2026-10-21', end: '2028-06-30', every: 8, ownerId: 'a-network', objectIds: ['ko-family-literacy', 'ko-parent-voice'], note: 'Member program leads swap what is working with AI in camps and clubs.' },
  { id: 'pr-clinic', title: 'Design clinic for member PD leads', kind: 'clinic', start: '2026-11-06', end: '2027-12-17', every: 6, ownerId: 'a-ai', objectIds: ['ko-adult-learning'], note: 'The four-beat module, worked through on a real PD plan.' },
  { id: 'pr-staff-circle', title: 'Staff learning circle: our AI use policy', kind: 'circle', start: '2027-02-03', end: '2027-03-31', every: 2, ownerId: 'a-research', objectIds: ['ko-ai-policy-lessons'], note: '' },
  { id: 'pr-teach', title: 'Teach run: closing the confidence gap', kind: 'teach', start: '2027-03-03', end: '2028-05-31', every: 8, ownerId: 'a-ai', objectIds: ['ko-confidence-gap', 'ko-adult-learning'], note: 'Cohorts of educators through the Teach module, after it ships.' },
];

export const ACTUA_WINDOW = { start: '2026-08-01', end: '2028-07-31', title: 'Knowledge mobilization strategy, 2026–28' };
export const ACTUA_KEY_ACTORS = actor('educators', 'parents', 'youth', 'priority', 'members', 'instructors', 'alumni', 'ised', 'provinces', 'unions', 'amii', 'media');

/** Lay the two-year strategy over a mobilize doc (the stage 1 set). */
export function addStage2(input, strategy) {
  const doc = migrateMobilize(structuredClone(input));
  doc.window ??= { ...ACTUA_WINDOW };
  doc.settings.mapId ??= 'map-actua-ai';
  doc.settings.keyActors ??= ACTUA_KEY_ACTORS;
  doc.settings.fiscalStart ??= 4;
  doc.settings.stage2Note ??= 'Deliverables, dates and the practice rhythm are a starting draft for the knowledge lead to react to, not Actua’s commitments.';
  for (const [id, more] of Object.entries(OBJECTS)) {
    const o = doc.objects[id];
    if (!o) continue;
    o.start ??= more.start;
    o.lane ??= more.lane;
    o.outputs = o.outputs.map((x) => ({ ...(more.outputs[x.id] ?? {}), ...x }));
    if (!o.reach.actors.length) o.reach.actors = [...more.reach];
    o.uptake = o.uptake.map((u) => ({ ...(more.uptake[u.id] ?? {}), ...u }));
    for (const u of MORE_UPTAKE[id] ?? []) if (!o.uptake.some((x) => x.id === u.id)) o.uptake.push(u);
  }
  for (const d of deliverables(strategy)) doc.deliverables[d.id] ??= d;
  for (const { missed = [], ...p } of PRACTICE_ITEMS) doc.practice[p.id] ??= { ...p, held: heldDates(p.start, p.every, p.end, missed) };
  return migrateMobilize(doc);
}
