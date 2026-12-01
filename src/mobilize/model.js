/**
 * Mobilize (alpha 0.5, stage 1): knowledge mobilization. The knowledge
 * object holds one thing worth sharing (a finding, a practice, a lesson, a
 * resource, an open question) and the loop around it: who it is for, who
 * carries it, what is made from it, what comes back, and what changes.
 *
 * Its fields follow Lavis's five questions for knowledge transfer (what,
 * to whom, by whom, how, with what effect), plus its evidence, its links
 * to the plan, and consent: whose knowledge it is and how far it may go.
 *
 * The document "mobilize" (Mobilize owns it and writes no other):
 *
 *   {
 *     id: 'mobilize',
 *     objects: { <id>: KnowledgeObject },
 *     settings: { reviewEvery: 90, fiscalStart: 4, mapId },   review days; the month a funder's year starts; the ecosystem map reach points at
 *     window: { start, end, title },      the strategy's span (stage 2: two years, by default from the first object)
 *     deliverables: { <id>: Deliverable },
 *     practice: { <id>: PracticeItem },   the community of practice's rhythm
 *     calls: { <id>: Call },              the academic stream (stage 5, academic.js)
 *   }
 *
 *   Deliverable  = { id, title, size: 'major'|'minor', kind (an OUTPUTS id), due, ownerId,
 *                    objectIds, dependsOn: [deliverable ids], status: 'planned'|'underway'|'done',
 *                    planIds: [strategy node ids], audiences: [AUDIENCES ids], note, doneAt? }
 *   PracticeItem = { id, title, kind (a PRACTICE id), start, end, every (weeks), ownerId, objectIds, held: [dates], note }
 *
 *   KnowledgeObject = {
 *     id, title, kind, message, summary, strength, stage, stream,
 *     audiences:  [{ id, group, who, use }],          to whom, and what they would do with it
 *     messengers: [{ id, name, staffId?, for? }],     by whom (for: audience ids)
 *     outputs:    [{ id, kind, title, status, audienceIds, ref?, note, due?, at? }],   how (due: planned; at: when it went out)
 *     effect:     { hoped, signs },                   with what effect, and how we'd know
 *     uptake:     [{ id, at, kind, text, n?, outputId?, by?, audience?, level?, msc? }],   what came back
 *                 (audience: an AUDIENCES id; level: a Kirkpatrick LEVELS id; msc: picked as a most significant change story)
 *     reviews:    [{ id, at, by, heard, change, loop, next }],    each look back
 *     evidence:   { sources: [libraryItemId], from, notes },
 *     links:      { plan: [strategyNodeId], related: [objectId] },
 *     consent:    { share, holders, terms, ocap, signedOff },
 *     reach:      { actors: [actor ids on settings.mapId], places: [place ids] },   who and where it reached
 *     lane?, start?,                                  the pathway timeline's lane and start (stage 2)
 *     ownerId, nextReview, tags, createdAt, updatedAt,
 *   }
 *
 * A review's loop is 'single' (change the next output) or 'double'
 * (question the plan itself: it carries a proposed workplan change).
 * Everything here is pure: the page and the tests call the same functions.
 */

import { migrateCall } from './academic.js';
import { t } from '../i18n/index.js';

export const MOBILIZE_DOC = 'mobilize';

export const KINDS = [
  { id: 'finding', label: t('mobilize.model.finding'), icon: 'lightbulb', about: t('mobilize.auto.model.somethingResearchOrEvaluationShowed') },
  { id: 'practice', label: t('mobilize.model.practice'), icon: 'hand', about: t('mobilize.auto.model.aWayOfWorkingWorth') },
  { id: 'lesson', label: t('mobilize.model.lessonLearned'), icon: 'refresh', about: t('mobilize.auto.model.whatWeWouldDoDifferently') },
  { id: 'resource', label: t('mobilize.model.resource'), icon: 'book', about: t('mobilize.auto.model.aToolGuideOrCurriculum') },
  { id: 'question', label: t('mobilize.model.openQuestion'), icon: 'question', about: t('mobilize.auto.model.somethingWeAreStillLearning') },
];

/** How sure we are. Plain words, so a reader outside research can weigh it. */
export const STRENGTHS = [
  { id: 'emerging', label: t('mobilize.model.emerging'), about: t('mobilize.auto.model.earlySignsOneSourceOr') },
  { id: 'tested', label: t('mobilize.model.tested'), about: t('mobilize.auto.model.triedMoreThanOnceOr') },
  { id: 'established', label: t('mobilize.model.established'), about: t('mobilize.auto.model.strongRepeatedEvidence') },
];

/** The lifecycle (plan → act → observe → reflect, then again). */
export const STAGES = [
  { id: 'draft', label: t('mobilize.main.draft'), loop: 'make', about: t('mobilize.auto.model.beingShapedTheMessageWho') },
  { id: 'ready', label: t('mobilize.main.readyToShare'), loop: 'make', about: 'Checked and signed off; outputs can go out' },
  { id: 'out', label: t('mobilize.main.outInTheWorld'), loop: 'share', about: 'Outputs are out; listening for what happens' },
  { id: 'reviewed', label: t('mobilize.main.reviewed'), loop: 'review', about: t('mobilize.auto.model.lookedBackOnWhatWe') },
  { id: 'revised', label: t('mobilize.model.revised'), loop: 'make', about: t('mobilize.auto.model.changedAfterAReviewReady') },
  { id: 'retired', label: t('mobilize.model.retired'), loop: null, about: 'No longer shared; kept for its history' },
];
export const stageById = Object.fromEntries(STAGES.map((s) => [s.id, s]));

/** The four turns of the loop, as the Loop page draws them. */
export const LOOP = [
  { id: 'make', label: t('mobilize.model.make'), step: 'Plan', about: t('mobilize.auto.model.draftTheObjectTheFive') },
  { id: 'share', label: t('mobilize.model.share'), step: t('mobilize.auto.model.act'), about: t('mobilize.auto.model.outputsReachThePeopleWho') },
  { id: 'listen', label: t('mobilize.model.listen'), step: t('mobilize.auto.model.observe'), about: t('mobilize.auto.model.signalsStoriesCitationsAndDecisions') },
  { id: 'review', label: t('mobilize.main.review'), step: t('mobilize.auto.model.reflect'), about: t('mobilize.auto.model.whatChangedForWhomAnd') },
];

/** Two lanes: practice outputs run in weeks, academic ones in months with strict formats. */
export const STREAMS = [
  { id: 'practice', label: t('mobilize.model.practice') },
  { id: 'academic', label: t('mobilize.main.academic') },
  { id: 'both', label: t('mobilize.model.practiceAndAcademic') },
];

export const AUDIENCES = [
  { id: 'staff', label: t('mobilize.model.ourStaffAndInstructors') },
  { id: 'members', label: t('mobilize.model.memberOrganizations') },
  { id: 'educators', label: t('mobilize.model.educators') },
  { id: 'youth', label: t('mobilize.model.youth') },
  { id: 'families', label: t('mobilize.model.familiesAndCaregivers') },
  { id: 'communities', label: t('mobilize.model.communitiesAndPartners') },
  { id: 'funders', label: t('mobilize.model.funders') },
  { id: 'policy', label: t('mobilize.model.policyMakers') },
  { id: 'researchers', label: t('mobilize.model.researchers') },
  { id: 'media', label: t('mobilize.model.mediaAndThePublic') },
];
export const audienceLabel = (id) => AUDIENCES.find((a) => a.id === id)?.label ?? id;

/**
 * What an object can become, and the plugin that makes it. Mobilize starts
 * the draft; the plugin's own editor finishes it (each plugin uses only its
 * own designer).
 */
export const OUTPUTS = [
  { id: 'brief', label: t('mobilize.model.plainLanguageBrief'), plugin: 'pages', alt: 'plandoc', icon: 'fileText', stream: 'practice' },
  { id: 'posts', label: t('mobilize.model.socialPosts'), plugin: 'social', icon: 'news', stream: 'practice' },
  { id: 'episode', label: t('mobilize.model.podcastEpisode'), plugin: 'podcasts', icon: 'mic', stream: 'practice' },
  { id: 'talk', label: t('mobilize.model.conferenceTalk'), plugin: 'studio', icon: 'studio', stream: 'academic' },
  { id: 'poster', label: t('mobilize.model.poster'), plugin: 'studio', icon: 'tiles', stream: 'academic' },
  { id: 'paper', label: t('mobilize.model.paperOrChapter'), plugin: 'plandoc', icon: 'notePencil', stream: 'academic' },
  { id: 'module', label: t('mobilize.model.courseModule'), plugin: 'teach', icon: 'graduation', stream: 'practice' },
  { id: 'story', label: t('mobilize.model.storyCard'), plugin: 'assets', icon: 'story', stream: 'practice' },
  { id: 'report', label: t('mobilize.model.funderReportSection'), plugin: 'strategy', icon: 'chart', stream: 'practice' },
  { id: 'session', label: t('mobilize.model.workshopOrWebinar'), plugin: null, icon: 'users', stream: 'practice' },
];
export const outputById = Object.fromEntries(OUTPUTS.map((o) => [o.id, o]));
export const OUTPUT_STATUS = { idea: t('mobilize.auto.model.idea'), drafting: t('mobilize.academic.drafting'), out: t('mobilize.stage2.out') };

/** What comes back. */
export const UPTAKE = [
  { id: 'count', label: t('mobilize.model.count'), icon: 'chart', about: t('mobilize.auto.model.viewsPlaysRepliesCompletions') },
  { id: 'story', label: t('mobilize.model.storyOfUse'), icon: 'quotes', about: t('mobilize.auto.model.whatDidYouDoDifferently') },
  { id: 'citation', label: t('mobilize.model.pickupOrCitation'), icon: 'link', about: t('mobilize.auto.model.aTalkAcceptedAPolicy') },
  { id: 'decision', label: t('mobilize.model.decision'), icon: 'check', about: t('mobilize.auto.model.aDecisionThatNamesIt') },
];

/**
 * Consent first: whose knowledge this is and how far it may go. Community
 * and Indigenous knowledge follows its holders' terms (OCAP: ownership,
 * control, access, possession); `held` keeps it with the holders only.
 */
export const SHARES = {
  open: { label: t('mobilize.model.open'), icon: 'globe', about: t('mobilize.auto.model.anyonePublicOutputsAreFine') },
  partners: { label: t('mobilize.model.partners'), icon: 'handshake', about: t('mobilize.auto.model.namedPartnersAndMembersOnly') },
  internal: { label: t('mobilize.model.internal'), icon: 'lock', about: t('mobilize.auto.model.ourOwnStaffOnly') },
  held: { label: t('mobilize.model.heldByItsHolders'), icon: 'shield', about: t('mobilize.auto.model.sharedOnlyAsAndWhen') },
};

/** Kirkpatrick's four levels, read from what comes back (3 and 4 are what a strategy is judged on). */
export const LEVELS = [
  { id: 'reaction', n: 1, label: t('mobilize.model.reaction'), about: t('mobilize.auto.model.theySawItAndResponded') },
  { id: 'learning', n: 2, label: t('mobilize.model.learning'), about: t('mobilize.auto.model.theyKnowOrCanDo') },
  { id: 'behaviour', n: 3, label: t('mobilize.model.behaviour'), about: t('mobilize.auto.model.theyDidSomethingDifferently') },
  { id: 'results', n: 4, label: t('mobilize.model.results'), about: t('mobilize.auto.model.somethingChangedForThePeople') },
];

/** The rhythm of a community of practice: what keeps the practice alive between deliverables. */
export const PRACTICE = [
  { id: 'circle', label: t('mobilize.model.learningCircle'), icon: 'users' },
  { id: 'review', label: t('mobilize.model.reviewCycle'), icon: 'refresh' },
  { id: 'convene', label: t('mobilize.model.conveneSession'), icon: 'handshake' },
  { id: 'teach', label: t('mobilize.model.teachRun'), icon: 'graduation' },
  { id: 'clinic', label: t('mobilize.model.clinicOrOfficeHours'), icon: 'chats' },
];

export const DELIVERABLE_STATUS = { planned: t('mobilize.auto.model.planned'), underway: t('mobilize.auto.model.underway'), done: t('mobilize.reports.done') };

export const blankMobilize = () => ({ id: MOBILIZE_DOC, objects: {}, settings: /** @type {Record<string, any>} */ ({ reviewEvery: 90, fiscalStart: 4 }), window: null, deliverables: {}, practice: {}, calls: {} });

let seq = 0;
export const mid = (prefix) => `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function blankObject(data = {}) {
  const at = new Date().toISOString();
  return migrateObject({ id: mid('ko'), title: '', kind: 'finding', message: '', summary: '', strength: 'emerging', stage: 'draft', stream: 'practice', createdAt: at, updatedAt: at, ...data });
}

const list = (v) => (Array.isArray(v) ? v : []);

export function migrateObject(o) {
  const ob = { ...(o ?? {}) };
  ob.title ??= '';
  ob.kind = KINDS.some((k) => k.id === ob.kind) ? ob.kind : 'finding';
  ob.message ??= '';
  ob.summary ??= '';
  ob.strength = STRENGTHS.some((s) => s.id === ob.strength) ? ob.strength : 'emerging';
  ob.stage = stageById[ob.stage] ? ob.stage : 'draft';
  ob.stream = STREAMS.some((s) => s.id === ob.stream) ? ob.stream : 'practice';
  for (const k of ['audiences', 'messengers', 'outputs', 'uptake', 'reviews', 'tags']) ob[k] = list(ob[k]);
  ob.effect = { hoped: '', signs: '', ...(ob.effect ?? {}) };
  ob.evidence = { from: '', notes: '', ...(ob.evidence ?? {}) };
  ob.evidence.sources = list(ob.evidence.sources);
  ob.links = { ...(ob.links ?? {}) };
  ob.links.plan = list(ob.links.plan);
  ob.links.related = list(ob.links.related);
  ob.consent = { share: 'internal', holders: '', terms: '', ocap: false, signedOff: null, ...(ob.consent ?? {}) };
  if (!SHARES[ob.consent.share]) ob.consent.share = 'internal';
  ob.reach = { ...(ob.reach ?? {}) };
  ob.reach.actors = list(ob.reach.actors);
  ob.reach.places = list(ob.reach.places);
  ob.ownerId ??= null;
  ob.nextReview ??= null;
  return ob;
}

export function migrateMobilize(d) {
  const doc = { ...blankMobilize(), ...(d ?? {}) };
  if (!doc.objects || typeof doc.objects !== 'object') doc.objects = {};
  doc.settings = { reviewEvery: 90, fiscalStart: 4, ...(doc.settings ?? {}) };
  for (const [id, o] of Object.entries(doc.objects)) doc.objects[id] = migrateObject({ ...o, id });
  for (const key of ['deliverables', 'practice', 'calls']) if (!doc[key] || typeof doc[key] !== 'object' || Array.isArray(doc[key])) doc[key] = {};
  for (const [id, d] of Object.entries(doc.deliverables)) doc.deliverables[id] = migrateDeliverable({ ...d, id });
  for (const [id, p] of Object.entries(doc.practice)) doc.practice[id] = migratePractice({ ...p, id });
  for (const [id, c] of Object.entries(doc.calls)) doc.calls[id] = migrateCall({ ...c, id });
  if (doc.window && !(doc.window.start && doc.window.end)) doc.window = null;
  doc.window ??= null;
  return doc;
}

export function migrateDeliverable(d) {
  const x = { title: '', size: 'minor', kind: 'brief', due: null, ownerId: null, status: 'planned', note: '', ...(d ?? {}) };
  x.size = x.size === 'major' ? 'major' : 'minor';
  if (!DELIVERABLE_STATUS[x.status]) x.status = 'planned';
  for (const k of ['objectIds', 'dependsOn', 'planIds', 'audiences']) x[k] = list(x[k]);
  return x;
}

export function migratePractice(p) {
  const x = { title: '', kind: 'circle', start: null, end: null, every: 4, ownerId: null, note: '', ...(p ?? {}) };
  if (!PRACTICE.some((k) => k.id === x.kind)) x.kind = 'circle';
  x.every = Math.max(1, Math.round(Number(x.every) || 4));
  x.objectIds = list(x.objectIds);
  x.held = list(x.held);
  return x;
}

/* ---------------------------------------------------------------- readiness */

/**
 * The readiness check: Lavis's five questions, then consent and a review
 * date. An object is ready to share when every check passes. Each check
 * says plainly what is missing.
 */
export function readiness(o) {
  const checks = [
    { id: 'what', q: t('mobilize.auto.main.what'), label: t('mobilize.model.aMessageInPlainWords'), ok: o.message.trim().length >= 20, hint: t('mobilize.model.writeTheFindingInOne') },
    { id: 'whom', q: t('mobilize.main.toWhom'), label: t('mobilize.model.atLeastOneAudienceWith'), ok: o.audiences.some((a) => a.group && (a.use ?? '').trim()), hint: t('mobilize.model.nameWhoNeedsThisAnd') },
    { id: 'by', q: t('mobilize.auto.main.byWhom'), label: t('mobilize.model.aMessengerEachAudienceTrusts'), ok: o.messengers.length > 0, hint: t('mobilize.model.nameWhoShouldCarryIt') },
    { id: 'how', q: t('mobilize.auto.main.how'), label: t('mobilize.model.atLeastOneOutputPlanned'), ok: o.outputs.length > 0, hint: t('mobilize.model.pickTheRoutesABrief') },
    { id: 'effect', q: t('mobilize.auto.main.withWhatEffect'), label: t('mobilize.model.theChangeHopedForAnd'), ok: !!(o.effect.hoped.trim() && o.effect.signs.trim()), hint: t('mobilize.model.sayWhatShouldChangeAnd') },
    { id: 'evidence', q: t('mobilize.auto.main.evidence'), label: t('mobilize.model.whereItComesFrom'), ok: o.evidence.sources.length > 0 || o.evidence.from.trim().length > 0, hint: t('mobilize.model.linkALibrarySourceOr') },
    { id: 'consent', q: t('mobilize.auto.main.consent'), label: o.consent.share === 'held' || o.consent.ocap ? t('mobilize.model.holdersHaveSignedOff') : t('mobilize.model.sharingLevelSet'), ok: (o.consent.share === 'held' || o.consent.ocap) ? !!o.consent.signedOff : !!o.consent.share, hint: t('mobilize.model.communityKnowledgeIsSharedOn') },
    { id: 'review', q: t('mobilize.main.review'), label: t('mobilize.model.anOwnerAndAReview'), ok: !!(o.ownerId && o.nextReview), hint: t('mobilize.model.someoneKeepsItCurrentAnd') },
  ];
  return { checks, ready: checks.every((c) => c.ok), done: checks.filter((c) => c.ok).length };
}

/* ---------------------------------------------------------------- lifecycle */

const addDays = (iso, days) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

/** Where an object may go next. Ready needs the readiness check; held knowledge never skips sign-off. */
export function nextStages(o) {
  const ok = readiness(o).ready;
  switch (o.stage) {
    case 'draft': return ok ? ['ready'] : [];
    case 'ready': return ['out', 'draft'];
    case 'out': return ['retired'];
    case 'reviewed': return ['revised', 'out', 'retired'];
    case 'revised': return ok ? ['ready', 'out'] : ['draft'];
    case 'retired': return ['draft'];
    default: return [];
  }
}

/** Move an object to a stage, if that move is allowed. Returns a new object. */
export function moveTo(o, stage, at = new Date().toISOString()) {
  if (!nextStages(o).includes(stage)) throw new Error(t('mobilize.auto.model.anObjectCantGoFrom', { stage: o.stage, stage2: stage }));
  return { ...o, stage, updatedAt: at };
}

/**
 * A review: what we heard, what we change, and which loop. A double-loop
 * review carries a proposed change to the plan (`planChange`), so the
 * workplan learns from the work. Sets the next review date.
 */
export function addReview(o, { heard, change, loop = 'single', planChange = '', by = null, at = new Date().toISOString(), every = 90 }) {
  const next = addDays(at, every);
  const review = { id: mid('rv'), at, by, heard: heard ?? '', change: change ?? '', loop: loop === 'double' ? 'double' : 'single', planChange: loop === 'double' ? planChange : '', next };
  return { ...o, reviews: [...o.reviews, review], stage: o.stage === 'retired' ? 'retired' : 'reviewed', nextReview: next, updatedAt: at };
}

export function addUptake(o, { kind = 'story', text = '', n = null, outputId = null, by = null, at = new Date().toISOString() }) {
  const u = { id: mid('up'), at, kind: UPTAKE.some((k) => k.id === kind) ? kind : 'story', text, n: Number.isFinite(n) ? n : null, outputId, by };
  return { ...o, uptake: [...o.uptake, u], updatedAt: at };
}

/* ---------------------------------------------------------------- signals */

/** Reviews that are due on or before a day (YYYY-MM-DD), oldest first. */
export function dueReviews(doc, today = new Date().toISOString().slice(0, 10)) {
  return Object.values(doc.objects)
    .filter((o) => o.stage !== 'retired' && o.nextReview && o.nextReview <= today)
    .sort((a, b) => a.nextReview.localeCompare(b.nextReview));
}

/**
 * An object's signal, as a workplan item would show it: 'heard' (something
 * came back in the last 90 days), 'quiet' (out, but nothing back yet),
 * 'look' (a review is overdue), or null (not out yet).
 */
export function signalOf(o, today = new Date().toISOString().slice(0, 10)) {
  if (o.stage === 'retired' || o.stage === 'draft' || o.stage === 'ready') return null;
  if (o.nextReview && o.nextReview < today) return 'look';
  const recent = addDays(today, -90);
  if (o.uptake.some((u) => (u.at ?? '').slice(0, 10) >= recent)) return 'heard';
  return 'quiet';
}
export const SIGNALS = {
  heard: { label: t('mobilize.model.heardBack'), icon: 'chats', tone: 'ok' },
  quiet: { label: t('mobilize.model.quiet'), icon: 'clock', tone: 'muted' },
  look: { label: t('mobilize.model.needsALook'), icon: 'warn', tone: 'warn' },
};

/** Double-loop findings: reviews that propose changing the plan, newest first. */
export function planProposals(doc) {
  return Object.values(doc.objects)
    .flatMap((o) => o.reviews.filter((r) => r.loop === 'double' && r.planChange).map((r) => ({ object: o, review: r })))
    .sort((a, b) => b.review.at.localeCompare(a.review.at));
}

/** Objects linked to a plan node (or anything under it, when `under` gives the node ids beneath). */
export function objectsForPlan(doc, nodeId, under = []) {
  const ids = new Set([nodeId, ...under]);
  return Object.values(doc.objects).filter((o) => o.links.plan.some((p) => ids.has(p)));
}

/**
 * What Plan shows on a plan item (stage 3, signals on the plan): the knowledge
 * objects linked to it or anything under it, each with its signal, the counts
 * by signal, and any double-loop proposals that name it. Held knowledge shows
 * only its title and stage, never its message.
 */
export function planSignals(doc, nodeId, under = [], today = new Date().toISOString().slice(0, 10)) {
  const objs = objectsForPlan(doc, nodeId, under).filter((o) => o.stage !== 'retired');
  const rows = objs.map((o) => ({ object: o, signal: signalOf(o, today), held: o.consent.share === 'held' || !!o.consent.ocap }))
    .sort((a, b) => (SIGNAL_ORDER[a.signal ?? 'none'] - SIGNAL_ORDER[b.signal ?? 'none']) || a.object.title.localeCompare(b.object.title));
  const counts = { heard: 0, quiet: 0, look: 0, notOut: 0 };
  for (const r of rows) counts[r.signal ?? 'notOut'] += 1;
  const ids = new Set(objs.map((o) => o.id));
  const proposals = planProposals(doc).filter((p) => ids.has(p.object.id));
  return { rows, counts, proposals };
}
const SIGNAL_ORDER = { look: 0, heard: 1, quiet: 2, none: 3 };

/** Counts for the side nav and the dashboard card. */
export function tally(doc, today) {
  const all = Object.values(doc.objects);
  return {
    objects: all.length,
    out: all.filter((o) => o.stage === 'out' || o.stage === 'reviewed').length,
    due: dueReviews(doc, today).length,
    outputs: all.reduce((n, o) => n + o.outputs.length, 0),
    uptake: all.reduce((n, o) => n + o.uptake.length, 0),
  };
}

/** Knowledge objects as cards for the asset library (live, never copied). */
export function assetCards(doc) {
  return Object.values(doc?.objects ?? {}).filter((o) => o.consent.share !== 'held').map((o) => ({
    ref: { type: 'knowledge', id: o.id },
    card: {
      source: 'knowledge', title: o.title || t('mobilize.auto.model.untitledKnowledgeObject'), description: o.message,
      kindLabel: t('mobilize.stage2.knowledgeObject'), icon: 'lightbulb', sub: `${KINDS.find((k) => k.id === o.kind)?.label ?? ''} · ${stageById[o.stage]?.label ?? ''}`,
      updatedAt: o.updatedAt, by: o.ownerId, abcd: 'cultural', tagsFrom: o.tags,
      sensitivity: o.consent.share === 'open' ? 'public' : 'internal', text: o.summary || null,
    },
  }));
}
