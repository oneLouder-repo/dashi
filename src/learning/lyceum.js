/**
 * The Lyceum (alpha 0.5): Dashi's open commons of learning. Any org can share
 * a Teach cartridge here under an open licence; anyone can read it as public
 * courseware, and any Dashi org can copy it into Teach and adapt it. Shared
 * carts form a learning graph:
 *
 *   adapted     a copy remembers the cart it came from (credit flows back)
 *   next        "follows on from": a suggested next cart, so pathways appear
 *   shares      carts that teach the same competencies or subjects
 *
 * Pure functions only (no DOM), so the server, the pages and the tests share them.
 *
 *   Shared cart (what the server keeps and serves)
 *     { id, orgId, org: { name, slug }, cartridgeId, title, subtitle, summary, kind, weeks, hours,
 *       licence, subjects: [ids], level, competencies: [names], adaptedFrom: id | null, next: [ids],
 *       version, status: 'open' | 'withdrawn', copies, publishedAt, updatedAt, snapshot }
 *   Snapshot (the courseware: only what can travel)
 *     { title, subtitle, summary, kind, span, hoursPerWeek, tracks, blocks: [Block], competencies, needs: [{ plugin, label }] }
 *
 * What never travels: run dates and meeting links, learners and their records,
 * teacher-only notes, private media, and refs to another plugin's things
 * (those become "needs", so a copier knows what to bring of their own).
 */
import { blankCartridge, blockType, weekOf, weekLabel, kindLabel, FORMAT, FORMAT_VERSION } from './cartridge.js';
import { badgeName } from './badges.js';
import { requiredOf } from './lti.js';
import { weaveForLyceum } from '../ai/weaveGate.js';
import { fmt, t } from '../i18n/index.js';

/** Open licences a cart can be shared under (Creative Commons 4.0 and CC0). */
export const LICENCES = [
  { id: t('learn.lyceum.ccBy40'), label: t('learn.lyceum.ccBy40'), blurb: t('learn.lyceum.anyoneCanShareAndAdapt'), url: 'https://creativecommons.org/licenses/by/4.0/' },
  { id: t('learn.lyceum.ccBySa40'), label: t('learn.lyceum.ccBySa40'), blurb: t('learn.lyceum.shareAndAdaptWithCredit'), url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  { id: t('learn.lyceum.ccByNc40'), label: t('learn.lyceum.ccByNc40'), blurb: t('learn.lyceum.shareAndAdaptWithCredit2'), url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
  { id: t('learn.lyceum.ccByNcSa4'), label: t('learn.lyceum.ccByNcSa4'), blurb: t('learn.lyceum.notCommercialAdaptationsStayUnder'), url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
  { id: t('learn.lyceum.cc010'), label: t('learn.lyceum.cc0PublicDomain'), blurb: t('learn.lyceum.noRightsKeptUseIt'), url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
];
export const licenceById = Object.fromEntries(LICENCES.map((l) => [l.id, l]));
/** An adaptation of a share-alike cart must keep that licence. */
export const licencesFor = (source) => (source && /-SA /.test(source) ? LICENCES.filter((l) => l.id === source) : LICENCES);

/** Subjects for finding carts (a cart picks up to four). */
export const SUBJECTS = [
  { id: 'community', label: t('learn.lyceum.communityDevelopment') },
  { id: 'governance', label: t('learn.lyceum.boardsAndGovernance') },
  { id: 'funding', label: t('learn.lyceum.fundingAndGrants') },
  { id: 'data', label: t('learn.lyceum.dataAndEvaluation') },
  { id: 'ai', label: t('learn.lyceum.aiLiteracy') },
  { id: 'stem', label: t('learn.lyceum.stemAndMaking') },
  { id: 'climate', label: t('learn.lyceum.climateAndEnvironment') },
  { id: 'equity', label: t('learn.lyceum.equityAndInclusion') },
  { id: 'health', label: t('learn.lyceum.healthAndWellbeing') },
  { id: 'media', label: t('learn.lyceum.mediaAndStorytelling') },
  { id: 'volunteers', label: t('learn.lyceum.volunteersAndStaff') },
  { id: 'facilitation', label: t('learn.lyceum.teachingAndFacilitation') },
];
export const subjectById = Object.fromEntries(SUBJECTS.map((s) => [s.id, s]));
export const LEVELS = [
  { id: 'intro', label: t('learn.lyceum.gettingStarted') },
  { id: 'practice', label: t('learn.lyceum.inPractice') },
  { id: 'deep', label: t('learn.lyceum.goingDeeper') },
];
export const levelLabel = (id) => LEVELS.find((l) => l.id === id)?.label ?? t('learn.lyceum.gettingStarted');

/** Block settings that are learning, not logistics (no links, templates or slugs). */
const KEEP_SETTINGS = ['questions', 'cards', 'choices', 'options', 'timeLimit', 'handIn', 'showResults', 'repeat'];
/** Pictures travel only when they're already on the open web. */
const openSrc = (src) => typeof src === 'string' && /^https:\/\//.test(src);
const PLUGIN_WORDS = { podcasts: t('learn.tpl.needs.podcasts'), assets: t('learn.tpl.needs.assets'), library: t('learn.tpl.needs.library'), pages: t('learn.tpl.needs.pages'), rhizome: t('learn.tpl.needs.rhizome'), maps: t('learn.tpl.needs.maps'), collab: t('learn.tpl.needs.collab') };

/** What a block keeps when it travels; null for teacher-only blocks. */
function travel(b, needs) {
  if (b.settings?.visibility === 'teachers') return null;
  const settings = {};
  for (const k of KEEP_SETTINGS) if (b.settings?.[k] != null) settings[k] = b.settings[k];
  if (b.settings?.sections?.length) {
    settings.sections = b.settings.sections
      .map((s) => (s.kind === 'image' ? (openSrc(s.src) ? { kind: 'image', src: s.src, alt: s.alt ?? '' } : { kind: 'image', src: null, alt: s.alt ?? '' }) : { ...s }))
      .filter((s) => s.kind !== 'image' || s.src || s.alt);
  }
  if (b.settings?.images?.length) settings.images = b.settings.images.filter((im) => openSrc(im.src)).map((im) => ({ src: im.src, alt: im.alt ?? '' }));
  if (b.ref) needs.push({ plugin: b.ref.plugin, label: `${b.title}: ${PLUGIN_WORDS[b.ref.plugin] ?? t('learn.tpl.needs.other')}` });
  // A Weave block travels with its weave only when an AI lead signed it off for open use; the author's tick never travels.
  if (b.type === 'weave') {
    Object.assign(settings, weaveForLyceum(b.settings));
    if (!settings.weave) needs.push({ plugin: 'ai', label: t('learn.tpl.weaveSignOff', { title: b.title }) });
  }
  return {
    id: b.id, trackId: b.trackId, type: b.type, title: b.title, start: b.start, length: b.length,
    minutes: b.minutes, required: !!b.required, body: b.body ?? '', settings, competencies: b.competencies ?? [],
    needs: b.ref ? b.ref.plugin : null,
  };
}

/** The courseware a cart carries: only what can travel. */
export function snapshotOf(c) {
  const needs = [];
  const blocks = Object.values(c.blocks ?? {}).map((b) => travel(b, needs)).filter(Boolean).sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
  const usedTracks = new Set(blocks.map((b) => b.trackId));
  return {
    title: c.title, subtitle: c.subtitle ?? '', summary: c.summary ?? '', kind: c.kind, span: { ...c.span }, hoursPerWeek: c.hoursPerWeek ?? null,
    tracks: (c.tracks ?? []).filter((tt) => usedTracks.has(tt.id)).map((tt) => ({ id: tt.id, name: tt.name, kind: tt.kind, tone: tt.tone })),
    blocks, competencies: (c.competencies ?? []).map((x) => ({ id: x.id, name: x.name, framework: x.framework ?? '', level: x.level ?? '' })),
    needs,
  };
}

/**
 * Can this cartridge be shared? Problems are written for the person sharing it.
 * @param {any} c @param {{ licence?: string, subjects?: string[] }} [pick]
 */
export function shareCheck(c, { licence, subjects = [] } = {}) {
  const problems = [];
  if (!c) return { ok: false, problems: [t('learn.lyceum.thatCartridgeIsntThereAny')] };
  if (!String(c.title ?? '').trim() || /^new cartridge$/i.test(c.title)) problems.push(t('learn.lyceum.giveItARealTitle'));
  if (String(c.summary ?? '').trim().length < 40) problems.push(t('learn.lyceum.writeASummaryOfA'));
  const shown = Object.values(c.blocks ?? {}).filter((b) => b.settings?.visibility !== 'teachers');
  if (shown.length < 2) problems.push(t('learn.lyceum.addAtLeastTwoBlocks'));
  if (!licenceById[licence ?? c.licence]) problems.push(t('learn.lyceum.pickAnOpenLicence'));
  if (!subjects.length) problems.push(t('learn.lyceum.pickAtLeastOneSubject'));
  if (c.adaptedFrom?.licence && /-SA /.test(c.adaptedFrom.licence) && (licence ?? c.licence) !== c.adaptedFrom.licence) problems.push(t('learn.lyceum.itsAdaptedFromAShare', { licence: c.adaptedFrom.licence }));
  return { ok: problems.length === 0, problems };
}

/**
 * The listing fields for a shared cart, from its cartridge and the sharer's choices.
 * @param {any} c @param {{ licence?: string, subjects?: string[], level?: string, next?: string[], badge?: boolean }} [pick]
 */
export function listingOf(c, { licence, subjects = [], level = 'intro', next = [], badge = false } = {}) {
  const snap = snapshotOf(c);
  const weeks = Math.max(1, Math.round((c.span?.length ?? 28) / 7));
  return {
    cartridgeId: c.id, title: c.title, subtitle: c.subtitle ?? '', summary: c.summary ?? '', kind: c.kind,
    weeks, hours: c.hoursPerWeek ? c.hoursPerWeek * weeks : null,
    licence: licenceById[licence] ? licence : (licenceById[c.licence] ? c.licence : t('learn.lyceum.ccBy40')),
    subjects: subjects.filter((s) => subjectById[s]).slice(0, 4), level: LEVELS.some((l) => l.id === level) ? level : 'intro',
    competencies: snap.competencies.map((x) => x.name).filter(Boolean),
    adaptedFrom: c.adaptedFrom?.lyceumId ?? null, next: [...new Set(next)].slice(0, 3),
    // An open badge (alpha 0.8): anyone signed in to Dashi can earn it by finishing the counted parts here.
    badge: badge && requiredOf(snap).length ? { name: badgeName(c), parts: requiredOf(snap).length } : null,
    snapshot: snap,
  };
}

/** TASL credit: title, author, source, licence. */
export function attribution(cart) {
  const l = licenceById[cart.licence];
  return t('learn.lyceum.attribution', { title: cart.title, org: cart.org?.name ?? t('learn.lyceum.aDashiOrg'), licence: l?.label ?? cart.licence });
}

/** A new draft cartridge in Teach, copied from a shared cart (the copier's to change). */
export function copyOf(cart, { by = null, start = null } = {}) {
  const s = cart.snapshot;
  const base = blankCartridge({ title: s.title, kind: s.kind, by, start });
  const tracks = s.tracks.length ? s.tracks.map((tt) => ({ ...tt, muted: false })) : base.tracks;
  const blocks = Object.fromEntries(s.blocks.map((b) => [b.id, {
    ...b, at: null, after: [], ref: null, alts: [], settings: { ...b.settings },
    // What it pointed at stays behind: say so, so the copier can link their own.
    ...(b.needs ? { body: [b.body, PLUGIN_WORDS[b.needs] ? t('learn.lyceum.originalLinked', { what: PLUGIN_WORDS[b.needs] }) : t('learn.lyceum.originalLinkedOwn')].filter(Boolean).join('\n\n') } : {}),
    needs: undefined,
  }]));
  for (const b of Object.values(blocks)) delete b.needs;
  // A copied Weave block needs this org's own say: the author's tick and an AI lead's open-use sign-off.
  for (const b of Object.values(blocks)) if (b.type === 'weave') { delete b.settings.ack; delete b.settings.openOk; }
  return {
    ...base, format: FORMAT, formatVersion: FORMAT_VERSION,
    subtitle: s.subtitle, summary: s.summary, span: { ...base.span, ...s.span }, hoursPerWeek: s.hoursPerWeek ?? base.hoursPerWeek,
    tracks, blocks, competencies: s.competencies.map((x) => ({ ...x })),
    licence: cart.licence, visibility: 'org', status: 'draft', version: 0, publishedAt: null,
    adaptedFrom: { lyceumId: cart.id, title: cart.title, org: cart.org?.name ?? '', licence: cart.licence, version: cart.version, credit: attribution(cart) },
  };
}

/** The courseware as weeks: [{ week, label, blocks }], pre-start first. */
export function outline(snapshot) {
  const by = new Map();
  for (const b of snapshot.blocks) {
    const w = weekOf(b.start);
    if (!by.has(w)) by.set(w, []);
    by.get(w).push(b);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([week, blocks]) => ({ week, label: weekLabel(week), blocks }));
}

/** Plain facts for a card: "4 weeks · about 12 hours · Course". */
export function factsOf(cart) {
  return [`${cart.weeks} week${cart.weeks === 1 ? '' : 's'}`, cart.hours ? t('learn.tpl.aboutHours', { n: cart.hours }) : null, kindLabel(cart.kind)].filter(Boolean).join(' · ');
}
export const blockLabel = (b) => blockType(b.type).label;

/** Search the shelf: words in the title, summary, org or competencies; and a subject. */
export function search(carts, { q = '', subject = '' } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return carts.filter((c) => c.status === 'open')
    .filter((c) => !subject || c.subjects.includes(subject))
    .filter((c) => words.every((w) => [c.title, c.subtitle, c.summary, c.org?.name, ...(c.competencies ?? [])].join(' ').toLowerCase().includes(w)));
}

/**
 * The learning graph over the open carts:
 *   nodes [{ id, title, org, subjects }]
 *   edges [{ from, to, kind: 'adapted' | 'next' | 'shares', weight, why }]
 * `shares` links carts with a competency in common (weight = how many), or
 * failing that, two subjects in common.
 */
export function learningGraph(carts) {
  const open = carts.filter((c) => c.status === 'open');
  const ids = new Set(open.map((c) => c.id));
  const nodes = open.map((c) => ({ id: c.id, title: c.title, org: c.org?.name ?? '', subjects: c.subjects }));
  const edges = [];
  for (const c of open) {
    if (c.adaptedFrom && ids.has(c.adaptedFrom)) edges.push({ from: c.adaptedFrom, to: c.id, kind: 'adapted', weight: 1, why: t('learn.main.adaptedFrom') });
    for (const n of c.next ?? []) if (ids.has(n) && n !== c.id) edges.push({ from: c.id, to: n, kind: 'next', weight: 1, why: t('learn.main.followsOnTo') });
  }
  const norm = (s) => String(s).trim().toLowerCase();
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i], b = open[j];
      if (edges.some((e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id))) continue;
      const comp = (a.competencies ?? []).map(norm).filter((x) => (b.competencies ?? []).map(norm).includes(x));
      const subj = a.subjects.filter((x) => b.subjects.includes(x));
      if (comp.length) edges.push({ from: a.id, to: b.id, kind: 'shares', weight: comp.length, why: t('learn.lyceum.bothTeach', { list: comp.join(', ') }) });
      else if (subj.length >= 2) edges.push({ from: a.id, to: b.id, kind: 'shares', weight: 0.5, why: t('learn.lyceum.bothAbout', { list: fmt.list(subj.map((s) => subjectById[s]?.label ?? s)) }) });
    }
  }
  return { nodes, edges };
}

/** A cart's family: where it came from, and the carts adapted from it. */
export function familyOf(cart, carts) {
  const byId = new Map(carts.map((c) => [c.id, c]));
  const from = cart.adaptedFrom ? byId.get(cart.adaptedFrom) ?? null : null;
  const children = carts.filter((c) => c.adaptedFrom === cart.id && c.status === 'open');
  const next = (cart.next ?? []).map((id) => byId.get(id)).filter((c) => c && c.status === 'open');
  const before = carts.filter((c) => c.status === 'open' && (c.next ?? []).includes(cart.id));
  return { from, children, next, before };
}

/**
 * An open course as the badge code sees a cartridge (alpha 0.8, stage 6): its achievement id is the
 * shelf id, so the same course shared by two organisations makes two different badges.
 */
export function openCourseOf(cart) {
  const s = cart.snapshot ?? {};
  return { id: cart.id, title: cart.title, subtitle: cart.subtitle ?? '', summary: cart.summary ?? s.summary ?? '',
    competencies: (s.competencies ?? []).map((x) => ({ ...x })), credential: { name: cart.badge?.name ?? cart.title } };
}
/** The parts of an open course that count toward its badge. */
export const countedOf = (cart) => requiredOf(cart.snapshot);
