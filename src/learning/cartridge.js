/**
 * The cartridge (eLearning stage 1): Dashi's one unit of learning, shared by
 * Teach (the editor) and Learn (the learner's space). A course, a workshop or
 * a professional development block, laid out like a song in a DAW: tracks of
 * blocks on a timeline of course days. Pure functions only (no DOM), so the
 * tests and the server can use them.
 *
 * Times are days relative to day 0 (the start), so a cartridge can run again
 * next term or for another cohort: a run pins day 0 to a real date.
 *
 *   Cartridge { id, title, subtitle, summary, cover, kind, pacing, licence, visibility,
 *               span: { pre, length, post }, run: { start, tz }, hoursPerWeek,
 *               tracks: [{ id, name, kind, tone, muted }], blocks: { [id]: Block },
 *               pace: [{ id, day, text, to, send }], competencies: [{ id, name, framework, level }],
 *               credential: { name, rule }, status, version, publishedAt, updatedAt, by }
 *   Block     { id, trackId, type, title, start, length, at, minutes, required, after: [ids],
 *               body, ref: { plugin, type, id } | null, settings, alts: [kinds], competencies: [ids],
 *               assets?: [{ key, title, kind, icon, href }] }   other things linked to it (teach/LinkPicker.js)
 *
 * A block points at other plugins' things by `ref` (a podcast episode, an
 * asset, a Collab board) and never copies them.
 */
import { WHEEL } from '../ui/wheel.js';
import { t, fmt } from '../i18n/index.js';

export const FORMAT = 'dashi.cartridge';
export const FORMAT_VERSION = 1;

const hex = (id) => WHEEL.find((w) => w.id === id)?.hex ?? '#888888';
const rid = (p) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const edit = (c, fn) => { const x = clone(c); fn(x); tidy(x); x.updatedAt = new Date().toISOString(); return x; };
/**
 * Days of room shown before the pre-start and after the post-end, so a block
 * can always be dropped a little earlier or later. Dropping one there grows
 * the pre-start or post-end to fit it.
 */
export const ROOM = 7;
function tidy(x) {
  if (x.span && x.blocks) {
    let lo = 0, hi = x.span.length;
    for (const b of Object.values(x.blocks)) { lo = Math.min(lo, b.start); hi = Math.max(hi, b.start + b.length); }
    for (const p of x.pace ?? []) { lo = Math.min(lo, p.day); hi = Math.max(hi, p.day + 1); }
    x.span.pre = Math.max(x.span.pre ?? 0, -lo);
    x.span.post = Math.max(x.span.post ?? 0, hi - x.span.length);
  }
  // A stream with fewer than two blocks left is no longer a stream.
  if (x.streams) {
    for (const sid of Object.keys(x.streams)) {
      const members = Object.values(x.blocks ?? {}).filter((b) => b.streamId === sid);
      if (members.length < 2) { for (const b of members) delete b.streamId; delete x.streams[sid]; }
    }
  }
  for (const b of Object.values(x.blocks ?? {})) if (b.streamId && !x.streams?.[b.streamId]) delete b.streamId;
}
const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));

/** The kinds of track, each with its colour from the wheel. */
export const TRACK_KINDS = [
  { id: 'content', label: t('learn.cartridge.learningContent'), tone: hex('teal'), icon: 'book' },
  { id: 'live', label: t('learn.cartridge.liveSessions'), tone: hex('violet'), icon: 'video' },
  { id: 'assess', label: t('learn.cartridge.practiceAndAssessment'), tone: hex('orange'), icon: 'checklist' },
  { id: 'support', label: t('learn.cartridge.dialogueAndCare'), tone: hex('green'), icon: 'chats' },
  { id: 'comms', label: t('learn.cartridge.commsAndPace'), tone: hex('blue'), icon: 'mail' },
  { id: 'custom', label: t('learn.cartridge.other'), tone: hex('orchid'), icon: 'tiles' },
];
export const trackKind = (id) => TRACK_KINDS.find((k) => k.id === id) ?? TRACK_KINDS.at(-1);

/**
 * The block types. `track` is the kind of track a new one goes on, `minutes`
 * a learner's effort by default, `modes` how it carries content (for the UDL
 * check: text, audio, visual, live, hands-on), `presence` which part of a
 * community of inquiry it gives (teaching, social, reflective), `assessed`
 * whether it asks learners to show what they know.
 */
export const BLOCK_TYPES = [
  { id: 'lesson', label: t('learn.cartridge.lesson'), group: 'Content', icon: 'story', track: 'content', minutes: 15, length: 3, modes: ['text', 'visual'], presence: ['teaching'], blurb: t('learn.cartridge.aShortTextWithAn') },
  { id: 'slideshow', label: t('learn.main.slideshowPodcast'), group: 'Content', icon: 'tiles', track: 'content', minutes: 5, length: 3, modes: ['audio', 'visual'], presence: ['teaching'], media: true, blurb: t('learn.cartridge.aPodcastWithSlidesFrom') },
  { id: 'podcast', label: t('learn.cartridge.podcast'), group: 'Content', icon: 'mic', track: 'content', minutes: 20, length: 3, modes: ['audio'], presence: ['teaching'], media: true, blurb: t('learn.cartridge.anEpisodeFromYourStation') },
  { id: 'video', label: t('learn.main.video'), group: 'Content', icon: 'video', track: 'content', minutes: 10, length: 3, modes: ['visual', 'audio'], presence: ['teaching'], media: true, blurb: t('learn.cartridge.aVideoWithCaptions') },
  { id: 'reading', label: t('learn.cartridge.reading'), group: 'Content', icon: 'books', track: 'content', minutes: 30, length: 5, modes: ['text'], presence: ['teaching'], blurb: t('learn.cartridge.aDocumentOrArticleTo') },
  { id: 'resource', label: t('learn.cartridge.resource'), group: 'Content', icon: 'paperclip', track: 'content', minutes: 10, length: 7, modes: ['hands-on'], presence: [], blurb: t('learn.cartridge.anyAssetAMapA') },
  { id: 'live', label: t('learn.cartridge.liveSession'), group: 'Live', icon: 'video', track: 'live', minutes: 60, length: 1, modes: ['live', 'audio', 'visual'], presence: ['teaching', 'social'], blurb: t('learn.cartridge.aZoomOrMeetSession') },
  { id: 'office', label: t('learn.cartridge.officeHours'), group: 'Live', icon: 'clock', track: 'live', minutes: 0, length: 1, modes: ['live'], presence: ['teaching', 'social'], blurb: t('learn.cartridge.dropInTimeWithThe') },
  { id: 'whiteboard', label: t('learn.cartridge.whiteboardSession'), group: 'Live', icon: 'brush', track: 'live', minutes: 45, length: 1, modes: ['live', 'visual', 'hands-on'], presence: ['social'], blurb: t('learn.cartridge.aSharedBoardInCollab') },
  { id: 'meetup', label: t('learn.cartridge.cohortMeetUp'), group: 'Live', icon: 'users', track: 'live', minutes: 60, length: 1, modes: ['live'], presence: ['social'], blurb: t('learn.cartridge.learnersMeetEachOther') },
  { id: 'quiz', label: t('learn.cartridge.quiz'), group: 'Practice and assessment', icon: 'checklist', track: 'assess', minutes: 10, length: 4, modes: ['hands-on'], presence: ['reflective'], blurb: t('learn.cartridge.aShortSelfCheckAs') },
  { id: 'exam', label: t('learn.cartridge.exam'), group: 'Practice and assessment', icon: 'seal', track: 'assess', minutes: 60, length: 3, modes: ['hands-on'], presence: [], assessed: true, blurb: t('learn.cartridge.aMarkedTest') },
  { id: 'assignment', label: t('learn.cartridge.assignment'), group: 'Practice and assessment', icon: 'notePencil', track: 'assess', minutes: 120, length: 7, modes: ['hands-on'], presence: ['reflective'], assessed: true, blurb: t('learn.cartridge.handInADashiDoc') },
  { id: 'peer', label: t('learn.cartridge.peerReview'), group: 'Practice and assessment', icon: 'handshake', track: 'assess', minutes: 45, length: 5, modes: ['hands-on'], presence: ['social', 'reflective'], assessed: true, blurb: t('learn.cartridge.learnersGiveEachOtherFeedback') },
  { id: 'milestone', label: t('learn.cartridge.projectMilestone'), group: 'Practice and assessment', icon: 'flag', track: 'assess', minutes: 0, length: 1, modes: [], presence: [], assessed: true, blurb: t('learn.cartridge.aPointAProjectShould') },
  { id: 'discussion', label: t('learn.cartridge.discussion'), group: 'Dialogue and care', icon: 'chats', track: 'support', minutes: 20, length: 7, modes: ['text'], presence: ['social'], blurb: t('learn.cartridge.aQuestionForTheGroup') },
  { id: 'reflection', label: t('learn.cartridge.reflection'), group: 'Dialogue and care', icon: 'lightbulb', track: 'support', minutes: 15, length: 3, modes: ['text'], presence: ['reflective'], blurb: t('learn.cartridge.aPromptForTheLearners') },
  { id: 'checkin', label: t('learn.cartridge.checkIn'), group: 'Dialogue and care', icon: 'heart', track: 'support', minutes: 2, length: 2, modes: [], presence: ['social', 'reflective'], blurb: t('learn.cartridge.howAreYouDoingAsked') },
  { id: 'feedback', label: t('learn.cartridge.feedback'), group: 'Dialogue and care', icon: 'quotes', track: 'support', minutes: 10, length: 5, modes: ['text'], presence: ['teaching'], feedback: true, blurb: t('learn.cartridge.teacherToLearnerAndLearner') },
  { id: 'announce', label: t('learn.cartridge.announcement'), group: 'Comms', icon: 'news', track: 'comms', minutes: 2, length: 1, modes: ['text'], presence: ['teaching'], blurb: t('learn.cartridge.aNoteToEveryone') },
  { id: 'email', label: t('learn.cartridge.paceEmail'), group: 'Comms', icon: 'mail', track: 'comms', minutes: 0, length: 1, modes: ['text'], presence: ['teaching'], blurb: t('learn.cartridge.sentAutomaticallyOnItsDay') },
  // New in alpha 0.4, mocked: they sit on the timeline and take words and settings; learners see a placeholder for now.
  { id: 'page', label: t('learn.main.webPage'), group: 'Content', icon: 'globe', track: 'content', minutes: 10, length: 3, modes: ['text', 'visual'], presence: ['teaching'], preview: true, blurb: t('learn.cartridge.aPageFromWebEdited') },
  { id: 'case', label: t('learn.cartridge.caseStudy'), group: 'Content', icon: 'fileText', track: 'content', minutes: 25, length: 5, modes: ['text'], presence: ['teaching', 'reflective'], preview: true, blurb: t('learn.cartridge.aRealStoryToWork') },
  { id: 'flashcards', label: t('learn.cartridge.flashcards'), group: 'Practice and assessment', icon: 'collection', track: 'assess', minutes: 10, length: 7, modes: ['text', 'hands-on'], presence: ['reflective'], preview: true, blurb: t('learn.cartridge.spacedPracticeCardsComeBack') },
  { id: 'scenario', label: t('learn.cartridge.branchingScenario'), group: 'Practice and assessment', icon: 'branch', track: 'assess', minutes: 20, length: 5, modes: ['text', 'hands-on'], presence: ['reflective'], preview: true, blurb: t('learn.cartridge.chooseWhatToDoNext') },
  { id: 'mapwalk', label: t('learn.cartridge.ecosystemWalk'), group: 'Practice and assessment', icon: 'mapTrifold', track: 'assess', minutes: 20, length: 5, modes: ['visual', 'hands-on'], presence: ['reflective'], preview: true, blurb: t('learn.cartridge.exploreAnEcosystemMapWith') },
  { id: 'checkpoint', label: t('learn.cartridge.credentialCheckpoint'), group: 'Practice and assessment', icon: 'seal', track: 'assess', minutes: 0, length: 1, modes: [], presence: [], preview: true, blurb: t('learn.cartridge.whereAMicrocredentialIsEarned') },
  { id: 'poll', label: t('learn.cartridge.quickPoll'), group: 'Dialogue and care', icon: 'chart', track: 'support', minutes: 2, length: 3, modes: ['hands-on'], presence: ['social'], preview: true, blurb: t('learn.cartridge.oneQuestionEveryoneAnswersEveryone') },
  { id: 'voice', label: t('learn.cartridge.voiceNote'), group: 'Dialogue and care', icon: 'mic', track: 'support', minutes: 5, length: 4, modes: ['audio'], presence: ['social', 'reflective'], preview: true, blurb: t('learn.cartridge.learnersAnswerOutLoudInstead') },
  { id: 'showcase', label: t('learn.cartridge.showcase'), group: 'Dialogue and care', icon: 'image', track: 'support', minutes: 15, length: 7, modes: ['visual'], presence: ['social'], preview: true, blurb: t('learn.cartridge.aGalleryWhereLearnersShare') },
  // Alpha 0.4.x: a Rhizome Lab experiment as a teaching element (link it with the block's Link button).
  { id: 'experiment', label: t('learn.cartridge.labExperiment'), group: 'Practice and assessment', icon: 'flask', track: 'assess', minutes: 20, length: 5, modes: ['hands-on', 'visual', 'audio'], presence: ['reflective'], preview: true, blurb: t('learn.cartridge.tryARhizomeLabExperiment') },
  // Alpha 0.8: a course package from elsewhere (cmi5), launched from Learn and done when the package says so.
  { id: 'cmi5', label: t('learn.cartridge.cmi5Activity'), group: 'Practice and assessment', icon: 'package', track: 'assess', minutes: 20, length: 5, modes: ['hands-on'], presence: ['reflective'], blurb: t('learn.cartridge.aCmi5CoursePackageHosted') },
  // Final AI stage 7: a weave (a signed-off pipe from AI › Weaves) that learners' words go through, on to Claude.
  { id: 'weave', label: t('learn.cartridge.weaveClaude'), group: 'Practice and assessment', icon: 'flow', track: 'assess', minutes: 10, length: 5, modes: ['text', 'hands-on'], presence: ['reflective'], ai: true, blurb: t('learn.cartridge.learnersWordsGoThroughA') },
  { id: 'release', label: t('learn.cartridge.release'), group: 'Comms', icon: 'unlock', track: 'comms', minutes: 0, length: 1, modes: [], presence: [], blurb: t('learn.cartridge.newLessonsOpenWeek3') },
];
export const blockType = (id) => BLOCK_TYPES.find((tt) => tt.id === id) ?? BLOCK_TYPES[0];
/**
 * Does this block use AI? (d 2026-11-30: a warning triangle on any block, pack or course that is AI or
 * has AI in it.) A block type marked ai (the Weave block), or a block that links to the AI plugin.
 */
export const isAiBlock = (b) => !!b && (!!BLOCK_TYPES.find((tt) => tt.id === b.type)?.ai || b.ref?.plugin === 'ai');
/** The AI blocks among some blocks (an array, or a cartridge's blocks object). */
export const aiBlocksOf = (blocks) => Object.values(blocks ?? {}).filter(isAiBlock);
const GROUP_KEYS = { Content: 'content', Live: 'live', 'Practice and assessment': 'practice', 'Dialogue and care': 'dialogue', Comms: 'comms' };
/** A block group's heading in the reader's language (the group itself stays an English id). */
export const groupLabel = (g) => (GROUP_KEYS[g] ? t(`learn.cartridge.group.${GROUP_KEYS[g]}`) : g);
export const BLOCK_GROUPS = [...new Set(BLOCK_TYPES.map((tt) => tt.group))];

export const KINDS = [
  { id: 'course', label: t('learn.cartridge.course') },
  { id: 'workshop', label: t('learn.cartridge.workshop') },
  { id: 'pd', label: t('learn.cartridge.professionalDevelopment') },
  { id: 'self', label: t('learn.cartridge.selfPacedModule') },
  { id: 'open', label: t('learn.cartridge.openOffering') },
];
export const kindLabel = (id) => KINDS.find((k) => k.id === id)?.label ?? t('learn.cartridge.course');

/** The four phases of a run, as day ranges: pre-start, in session, post-end, archive (after). */
export function phases(c) {
  const { pre = 7, length = 28, post = 7 } = c.span ?? {};
  return [
    { id: 'pre', label: t('learn.cartridge.preStart'), from: -pre, to: 0 },
    { id: 'session', label: t('learn.cartridge.inSession'), from: 0, to: length },
    { id: 'post', label: t('learn.cartridge.postEnd'), from: length, to: length + post },
  ];
}
export const phaseOf = (c, day) => (day < 0 ? 'pre' : day < (c.span?.length ?? 28) ? 'session' : day < (c.span?.length ?? 28) + (c.span?.post ?? 7) ? 'post' : 'archive');

/* ---------------------------------------------------------------- dates */

const DAY = 864e5;
/** The ISO date of a course day for a run start (day 0 = start). */
export const dateOf = (start, day) => new Date(Date.parse(`${start}T12:00:00Z`) + Math.round(day) * DAY).toISOString().slice(0, 10);
/** The course day of an ISO date. */
export const dayOf = (start, iso) => Math.round((Date.parse(`${String(iso).slice(0, 10)}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / DAY);
/** Week number of a course day: week 1 is days 0 to 6; pre-start days are week 0 ("Before"). */
export const weekOf = (day) => (day < 0 ? 0 : Math.floor(day / 7) + 1);
/** "Jan 11" ("11 janv.") from an ISO date, without time zone surprises. */
export const shortDate = (iso) => fmt.date(`${String(iso).slice(0, 10)}T12:00:00Z`, { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const weekLabel = (w) => (w === 0 ? t('learn.cartridge.beforeWeStart') : t('learn.cartridge.week', { w }));

/* -------------------------------------------------------------- creating */

const TEMPLATE_TRACKS = ['content', 'live', 'assess', 'support', 'comms'];
export const makeTrack = (kind = 'custom', name = null) => ({ id: rid('trk'), name: name ?? trackKind(kind).label, kind, tone: trackKind(kind).tone, muted: false });

export function blankCartridge({ title = t('learn.main.newCartridge'), start = null, kind = 'course', by = null, weeks = 4 } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION,
    id: rid('crt'), title, subtitle: '', summary: '', cover: null, kind, pacing: kind === 'self' ? 'self' : 'cohort',
    licence: 'CC BY 4.0', visibility: 'org',
    span: { pre: 7, length: weeks * 7, post: 7 }, run: { start: start ?? dateOf(today, 14), tz: 'America/Halifax' },
    hoursPerWeek: 3,
    tracks: TEMPLATE_TRACKS.map((k) => makeTrack(k)),
    blocks: {}, pace: [], competencies: [], credential: { name: '', rule: 'required-done' },
    status: 'draft', version: 0, publishedAt: null, updatedAt: new Date().toISOString(), by,
  };
}
export const blankTeach = () => ({ cartridges: {}, offers: {}, version: 1 });

/* ---------------------------------------------------------------- tracks */

export const addTrack = (c, kind = 'custom', name = null) => edit(c, (x) => { x.tracks.push(makeTrack(kind, name)); });
export const updateTrack = (c, id, patch) => edit(c, (x) => { const tt = x.tracks.find((y) => y.id === id); if (tt) Object.assign(tt, patch); });
export function removeTrack(c, id) {
  return edit(c, (x) => {
    x.tracks = x.tracks.filter((tt) => tt.id !== id);
    for (const b of Object.values(x.blocks)) if (b.trackId === id) delete x.blocks[b.id];
  });
}
export function moveTrack(c, id, by) {
  return edit(c, (x) => {
    const i = x.tracks.findIndex((tt) => tt.id === id);
    const j = Math.max(0, Math.min(x.tracks.length - 1, i + by));
    if (i < 0 || i === j) return;
    const [tt] = x.tracks.splice(i, 1);
    x.tracks.splice(j, 0, tt);
  });
}

/* ---------------------------------------------------------------- blocks */

/** A track for a block type: the first of its kind, else the first track. */
export const trackFor = (c, type) => c.tracks.find((tt) => tt.kind === blockType(type).track) ?? c.tracks[0] ?? null;

/** Add a block; returns { cartridge, id }. */
export function addBlock(c, { type = 'lesson', trackId = null, start = 0, ...patch } = {}) {
  const tt = blockType(type);
  const id = patch.id ?? rid('blk');
  const track = trackId ?? trackFor(c, type)?.id ?? null;
  const cartridge = edit(c, (x) => {
    x.blocks[id] = {
      trackId: track, type, title: tt.label, start: clampDay(x, start), length: tt.length, at: null,
      minutes: tt.minutes, required: !['office', 'resource', 'announce', 'email', 'release', 'checkin'].includes(type),
      after: [], body: '', ref: null, settings: {}, alts: [], competencies: [], ...patch, id,
    };
  });
  return { cartridge, id };
}
const clampDay = (c, d) => clampInt(d, -(c.span?.pre ?? 7) - ROOM, (c.span?.length ?? 28) + (c.span?.post ?? 7) + ROOM - 1);
export const updateBlock = (c, id, patch) => edit(c, (x) => { if (x.blocks[id]) Object.assign(x.blocks[id], patch); });
export const removeBlock = (c, id) => edit(c, (x) => {
  delete x.blocks[id];
  for (const b of Object.values(x.blocks)) b.after = (b.after ?? []).filter((a) => a !== id);
});
/** Move a block to a day (and a track). */
export const moveBlock = (c, id, { start, trackId }) => edit(c, (x) => {
  const b = x.blocks[id];
  if (!b) return;
  if (start != null) b.start = clampDay(x, start);
  if (trackId && x.tracks.some((tt) => tt.id === trackId)) b.trackId = trackId;
});
/** Stretch a block by its left or right edge to a day. A block is at least 1 day long. */
export function resizeBlock(c, id, edge, day) {
  return edit(c, (x) => {
    const b = x.blocks[id];
    if (!b) return;
    const end = b.start + b.length;
    if (edge === 'left') { const s = Math.min(clampDay(x, day), end - 1); b.length = end - s; b.start = s; }
    else b.length = Math.max(1, clampDay(x, day) + 1 - b.start);
  });
}
export function duplicateBlock(c, id) {
  const b = c.blocks[id];
  if (!b) return { cartridge: c, id: null };
  const { streamId, ...copy } = clone(b);
  return addBlock(c, { ...copy, id: undefined, start: b.start + 7, title: b.title });
}
/**
 * The block manager (alpha 0.8, stage 1): one change to many blocks at once.
 *   action: 'earlier' | 'later' (a week either way), 'teachers' | 'learners' (who sees them),
 *           'required' | 'optional', 'remove'.
 */
export const BULK_ACTIONS = ['earlier', 'later', 'teachers', 'learners', 'required', 'optional', 'remove'];
export function bulkBlocks(c, ids, action) {
  const want = new Set(ids);
  return edit(c, (x) => {
    for (const id of want) {
      const b = x.blocks[id];
      if (!b) continue;
      if (action === 'earlier' || action === 'later') b.start = clampDay(x, b.start + (action === 'later' ? 7 : -7));
      else if (action === 'teachers' || action === 'learners') b.settings = { ...b.settings, visibility: action };
      else if (action === 'required' || action === 'optional') b.required = action === 'required';
      else if (action === 'remove') delete x.blocks[id];
    }
    if (action === 'remove') for (const b of Object.values(x.blocks)) b.after = (b.after ?? []).filter((a) => !want.has(a));
  });
}
/**
 * Every block in a course, week by week, for the block manager. `q` filters by title or type
 * label; `type` by block type. → [{ week, label, blocks: [Block] }], weeks in order, empty weeks left out.
 */
export function outlineOf(c, { q = '', type = '' } = {}) {
  const words = String(q).trim().toLowerCase();
  const weeks = new Map();
  const list = Object.values(c.blocks ?? {})
    .filter((b) => !type || b.type === type)
    .filter((b) => !words || `${b.title} ${blockType(b.type).label}`.toLowerCase().includes(words))
    .sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
  for (const b of list) {
    const w = weekOf(b.start);
    if (!weeks.has(w)) weeks.set(w, { week: w, label: weekLabel(w), blocks: [] });
    weeks.get(w).blocks.push(b);
  }
  return [...weeks.values()].sort((a, b) => a.week - b.week);
}
export const blocksOn = (c, trackId) => Object.values(c.blocks).filter((b) => b.trackId === trackId).sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
export const blockEnd = (b) => b.start + b.length;

/** A lesson's sections (the lesson builder); older lessons are their words and pictures. */
export function lessonSections(b) {
  if (b.settings?.sections?.length) return b.settings.sections;
  const out = [];
  if (b.body) out.push({ id: 'sec_body', kind: 'text', text: b.body });
  for (const im of b.settings?.images ?? []) if (im.src) out.push({ id: `sec_img_${out.length}`, kind: 'image', src: im.src, alt: im.alt ?? '', decorative: !!im.decorative });
  return out;
}

/* --------------------------------------------------------------- streams */

/**
 * A stream: blocks linked into one composite that moves together, like a
 * group of clips in a music editor ("lesson intro, slideshow, check, discussion,
 * wrap-up"). Blocks can sit on different tracks. A stream can be saved as a
 * template and dropped into any cartridge.
 *
 *   c.streams { [id]: { id, name, tone } }      Block.streamId
 *   Template { id, name, blurb, blocks: [{ type, offset, length, title, body, settings, minutes, required }] }
 */
export const STREAM_TONES = ['teal', 'violet', 'orange', 'green', 'blue', 'coral', 'amber', 'orchid'].map(hex);
export const streamBlocks = (c, sid) => Object.values(c.blocks).filter((b) => b.streamId === sid).sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
export const streamSpan = (c, sid) => { const bs = streamBlocks(c, sid); return bs.length ? { start: Math.min(...bs.map((b) => b.start)), end: Math.max(...bs.map(blockEnd)) } : null; };

/** Link blocks into a new stream; a block leaves any stream it was in. Returns { cartridge, id }. */
export function linkStream(c, blockIds, name = null) {
  const id = rid('str');
  const ids = blockIds.filter((b) => c.blocks[b]);
  const n = Object.keys(c.streams ?? {}).length;
  const cartridge = edit(c, (x) => {
    x.streams ??= {};
    x.streams[id] = { id, name: name ?? t('learn.cartridge.pack', { num: String(n + 1) }), tone: STREAM_TONES[n % STREAM_TONES.length] };
    for (const b of ids) x.blocks[b].streamId = id;
  });
  return { cartridge, id: cartridge.streams?.[id] ? id : null };
}
export const updateStream = (c, sid, patch) => edit(c, (x) => { if (x.streams?.[sid]) Object.assign(x.streams[sid], patch); });
export const unlinkBlock = (c, bid) => edit(c, (x) => { if (x.blocks[bid]) delete x.blocks[bid].streamId; });
export const addToStream = (c, sid, bid) => edit(c, (x) => { if (x.streams?.[sid] && x.blocks[bid]) x.blocks[bid].streamId = sid; });
/** Unlink every block in a stream (the blocks stay). */
export const dissolveStream = (c, sid) => edit(c, (x) => { for (const b of Object.values(x.blocks)) if (b.streamId === sid) delete b.streamId; delete x.streams?.[sid]; });
/** Remove a stream and its blocks. */
export const removeStream = (c, sid) => edit(c, (x) => {
  const gone = new Set(Object.values(x.blocks).filter((b) => b.streamId === sid).map((b) => b.id));
  for (const id of gone) delete x.blocks[id];
  for (const b of Object.values(x.blocks)) b.after = (b.after ?? []).filter((a) => !gone.has(a));
  delete x.streams?.[sid];
});
/** Move every block in a stream by some days, together, keeping their spacing. */
export function moveStream(c, sid, delta) {
  const sp = streamSpan(c, sid);
  if (!sp || !delta) return c;
  const lo = -(c.span?.pre ?? 7) - ROOM;
  const hi = (c.span?.length ?? 28) + (c.span?.post ?? 7) + ROOM;
  const d = Math.max(lo - sp.start, Math.min(hi - sp.end, Math.round(delta)));
  return edit(c, (x) => { for (const b of Object.values(x.blocks)) if (b.streamId === sid) b.start += d; });
}

/** A stream as a reusable template: types, spacing and words, without dates or links. */
export function streamToTemplate(c, sid, { name = null, blurb = '' } = {}) {
  const bs = streamBlocks(c, sid);
  const start = Math.min(...bs.map((b) => b.start));
  return {
    id: rid('tpl'), name: name ?? c.streams?.[sid]?.name ?? t('learn.cartridge.myPack'), blurb, saved: new Date().toISOString(),
    blocks: bs.map((b) => ({ type: b.type, offset: b.start - start, length: b.length, title: b.title, body: b.body ?? '', settings: clone(b.settings ?? {}), minutes: b.minutes, required: b.required, ...(b.at ? { at: b.at } : {}) })),
  };
}
/** Drop a template into a cartridge at a day: each block goes on a track of its kind, all linked. Returns { cartridge, id }. */
export function applyStream(c, tpl, start = 0) {
  let x = c;
  const ids = [];
  for (const tt of tpl.blocks) {
    const kind = blockType(tt.type).track;
    if (!x.tracks.some((tr) => tr.kind === kind)) x = addTrack(x, kind);
    const r = addBlock(x, { type: tt.type, start: start + (tt.offset ?? 0), ...(tt.length ? { length: tt.length } : {}), ...(tt.title ? { title: tt.title } : {}), ...(tt.body ? { body: tt.body } : {}), ...(tt.settings ? { settings: clone(tt.settings) } : {}), ...(tt.minutes != null ? { minutes: tt.minutes } : {}), ...(tt.at ? { at: tt.at } : {}), ...(tt.required != null ? { required: tt.required } : {}) });
    x = r.cartridge;
    ids.push(r.id);
  }
  const r = linkStream(x, ids, tpl.name);
  return { cartridge: r.cartridge, id: r.id, blockIds: ids };
}

/** Streams that come with Teach. */
export const STREAM_TEMPLATES = [
  { id: 'tpl_slideshow', name: t('learn.cartridge.basicSlideshowPack'), blurb: t('learn.cartridge.lessonIntroASlideshowA'), builtIn: true, blocks: [
    { type: 'lesson', offset: 0, length: 2, title: t('learn.cartridge.introWhatThisWeekIs') },
    { type: 'slideshow', offset: 1, length: 3, title: t('learn.cartridge.slideshow') },
    { type: 'quiz', offset: 2, length: 3, title: t('learn.cartridge.checkYourself'), settings: { questions: [{ q: t('learn.cartridge.whatWasTheMainIdea'), options: ['', '', ''], answer: 0 }] } },
    { type: 'discussion', offset: 3, length: 4, title: t('learn.cartridge.talkItThrough'), body: t('learn.cartridge.whatSurprisedYouInThe') },
    { type: 'lesson', offset: 5, length: 2, title: t('learn.cartridge.wrapUpWhatWeLearned') },
  ] },
  { id: 'tpl_live', name: t('learn.cartridge.liveSessionPack'), blurb: t('learn.cartridge.aReadingToPrepareAn'), builtIn: true, blocks: [
    { type: 'reading', offset: 0, length: 3, title: t('learn.cartridge.readBeforeTheSession') },
    { type: 'announce', offset: 1, length: 1, title: t('learn.cartridge.seeYouOnTheCall') },
    { type: 'live', offset: 3, length: 1, title: t('learn.cartridge.liveSession'), at: '19:00' },
    { type: 'reflection', offset: 4, length: 3, title: t('learn.cartridge.whatStayedWithYou') },
  ] },
  { id: 'tpl_assign', name: t('learn.cartridge.assignmentPack'), blurb: t('learn.cartridge.aBriefTheAssignmentPeer'), builtIn: true, blocks: [
    { type: 'lesson', offset: 0, length: 2, title: t('learn.cartridge.theBrief') },
    { type: 'assignment', offset: 1, length: 7, title: t('learn.cartridge.assignment') },
    { type: 'peer', offset: 8, length: 5, title: t('learn.cartridge.swapWithAPartner') },
    { type: 'feedback', offset: 10, length: 5, title: t('learn.cartridge.feedbackOnYourWork') },
  ] },
  { id: 'tpl_week', name: t('learn.cartridge.weekOpener'), blurb: t('learn.cartridge.theWeekOpensANote'), builtIn: true, blocks: [
    { type: 'release', offset: 0, length: 1, title: t('learn.cartridge.theWeekOpens') },
    { type: 'announce', offset: 0, length: 1, title: t('learn.main.thisWeek') },
    { type: 'lesson', offset: 0, length: 3, title: t('learn.cartridge.thisWeeksLesson') },
    { type: 'checkin', offset: 3, length: 2, title: t('learn.cartridge.howsTheWeekGoing') },
  ] },
];

/* ----------------------------------------------------------------- pace */

export const addPace = (c, day, text = t('learn.cartridge.aNoteForThisDay'), to = 'learners') => edit(c, (x) => { x.pace = [...(x.pace ?? []), { id: rid('pace'), day: clampDay(x, day), text, to, send: 'none' }].sort((a, b) => a.day - b.day); });
export const updatePace = (c, id, patch) => edit(c, (x) => { x.pace = x.pace.map((p) => (p.id === id ? { ...p, ...patch } : p)).sort((a, b) => a.day - b.day); });
export const removePace = (c, id) => edit(c, (x) => { x.pace = x.pace.filter((p) => p.id !== id); });

/* ------------------------------------------------------------- reading */

/** Learner effort in minutes per week (week 0 = pre-start), counting a block in the week it starts. */
export function weekLoad(c) {
  const weeks = Math.ceil((c.span?.length ?? 28) / 7) + Math.ceil((c.span?.post ?? 0) / 7);
  const out = Array.from({ length: weeks + 1 }, (_, w) => ({ week: w, minutes: 0, blocks: 0 }));
  for (const b of Object.values(c.blocks)) {
    if (c.tracks.find((tt) => tt.id === b.trackId)?.muted) continue;
    const w = Math.min(weekOf(b.start), weeks);
    out[w].minutes += Number(b.minutes) || 0;
    out[w].blocks += 1;
  }
  return out;
}

/**
 * The cartridge as a learner sees it: weeks in order, each with its blocks
 * by start day (muted tracks and teacher-only blocks left out).
 */
export function pathByWeek(c, { teacher = false } = {}) {
  const muted = new Set(c.tracks.filter((tt) => tt.muted).map((tt) => tt.id));
  const order = new Map(c.tracks.map((tt, i) => [tt.id, i]));
  const blocks = Object.values(c.blocks)
    .filter((b) => teacher || (!muted.has(b.trackId) && b.settings?.visibility !== 'teachers'))
    .sort((a, b) => a.start - b.start || (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.title.localeCompare(b.title));
  const weeks = new Map();
  for (const b of blocks) {
    const w = weekOf(b.start);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(b);
  }
  return [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([week, list]) => ({
    week, label: weekLabel(week),
    from: week === 0 ? -(c.span?.pre ?? 7) : (week - 1) * 7, to: week === 0 ? 0 : week * 7,
    blocks: list,
  }));
}

export function cartridgeStats(c) {
  const blocks = Object.values(c.blocks);
  return {
    blocks: blocks.length,
    weeks: Math.ceil((c.span?.length ?? 28) / 7),
    hours: Math.round(blocks.reduce((n, b) => n + (Number(b.minutes) || 0), 0) / 6) / 10,
    live: blocks.filter((b) => ['live', 'office', 'whiteboard', 'meetup'].includes(b.type)).length,
    assessed: blocks.filter((b) => blockType(b.type).assessed).length,
  };
}

/** Publish: a new version learners can play. */
export const publish = (c, by = null) => edit(c, (x) => { x.status = 'published'; x.version = (x.version ?? 0) + 1; x.publishedAt = new Date().toISOString(); x.publishedBy = by; });
export const unpublish = (c) => edit(c, (x) => { x.status = 'draft'; });
export const updateCartridge = (c, patch) => edit(c, (x) => Object.assign(x, patch));

/** The cartridge in Dashi's own lossless format, ready to save as a .json file. */
export const exportCartridge = (c) => JSON.stringify({ ...clone(c), format: FORMAT, formatVersion: FORMAT_VERSION }, null, 2);
/** Read a cartridge from its JSON, with fresh ids so it never collides with one already here. */
export function importCartridge(text) {
  const raw = typeof text === 'string' ? JSON.parse(text) : text;
  if (raw?.format !== FORMAT) throw new Error(t('learn.cartridge.thatIsntADashiCartridge'));
  const c = { ...blankCartridge(), ...clone(raw), id: rid('crt'), status: 'draft', version: 0, publishedAt: null };
  c.tracks = (c.tracks ?? []).map((tt) => ({ ...makeTrack(tt.kind, tt.name), ...tt }));
  return c;
}
