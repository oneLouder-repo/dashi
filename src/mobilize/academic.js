/**
 * Mobilize stage 5: the academic stream. Practice outputs run in weeks;
 * academic ones run on other people's calendars, with strict formats and
 * named authors. A call is one place to send the work: a conference, a
 * journal issue, a book, a symposium or a grant. Each carries its deadline,
 * its word limit, the abstract being written for it and who the authors are.
 *
 *   doc.calls = { <id>: Call }
 *   Call   = { id, title, kind, host, url, deadline, decision, eventStart, place, limit, format,
 *              objectIds, status, abstract, authors: [Author], note, submittedAt? }
 *   Author = { id, name, staffId?, affiliation, roles: [CREDIT ids], holder, corresponding }
 *
 * Authorship follows CRediT (the Contributor Roles Taxonomy), so every name
 * says what that person did. Knowledge held by a community is authored on its
 * holders' terms: when a call draws on held or OCAP knowledge, the holders are
 * named (as authors, or as they choose) before it goes out.
 * Pure: the page and the tests call the same functions.
 */
import { starterFor } from './starters.js';
import { t } from '../i18n/index.js';

export const CALL_KINDS = [
  { id: 'conference', label: t('mobilize.academic.conference'), icon: 'studio' },
  { id: 'journal', label: t('mobilize.academic.journalOrSpecialIssue'), icon: 'book' },
  { id: 'book', label: t('mobilize.academic.bookOrChapter'), icon: 'notePencil' },
  { id: 'symposium', label: t('mobilize.academic.symposiumOrPanel'), icon: 'users' },
  { id: 'grant', label: t('mobilize.academic.grantOrFellowship'), icon: 'chart' },
];
export const callKindById = Object.fromEntries(CALL_KINDS.map((k) => [k.id, k]));

export const CALL_STATUS = [
  { id: 'watching', label: t('mobilize.academic.watching'), open: true },
  { id: 'drafting', label: t('mobilize.academic.drafting'), open: true },
  { id: 'submitted', label: t('mobilize.academic.submitted'), open: false },
  { id: 'accepted', label: t('mobilize.academic.accepted'), open: false },
  { id: 'presented', label: t('mobilize.academic.presentedOrPublished'), open: false },
  { id: 'declined', label: t('mobilize.academic.notThisTime'), open: false },
  { id: 'withdrawn', label: t('mobilize.academic.withdrawn'), open: false },
];
export const callStatusById = Object.fromEntries(CALL_STATUS.map((s) => [s.id, s]));

/** CRediT: fourteen roles, so authorship says who did what. */
export const CREDIT = [
  { id: 'conceptualization', label: t('mobilize.academic.conceptualization') },
  { id: 'data', label: t('mobilize.academic.dataCuration') },
  { id: 'analysis', label: t('mobilize.academic.formalAnalysis') },
  { id: 'funding', label: t('mobilize.academic.fundingAcquisition') },
  { id: 'investigation', label: t('mobilize.academic.investigation') },
  { id: 'methodology', label: t('mobilize.academic.methodology') },
  { id: 'administration', label: t('mobilize.academic.projectAdministration') },
  { id: 'resources', label: t('mobilize.academic.resources') },
  { id: 'software', label: t('mobilize.academic.software') },
  { id: 'supervision', label: t('mobilize.academic.supervision') },
  { id: 'validation', label: t('mobilize.academic.validation') },
  { id: 'visualization', label: t('mobilize.academic.visualization') },
  { id: 'writing', label: t('mobilize.academic.writingOriginalDraft') },
  { id: 'editing', label: t('mobilize.academic.writingReviewAndEditing') },
];
export const creditById = Object.fromEntries(CREDIT.map((r) => [r.id, r]));

const list = (v) => (Array.isArray(v) ? v : []);
const day = (v) => (v ? String(v).slice(0, 10) : null);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

export function migrateAuthor(a) {
  const x = { name: '', staffId: null, affiliation: '', holder: false, corresponding: false, ...(a ?? {}) };
  x.roles = list(x.roles).filter((r) => creditById[r]);
  x.holder = !!x.holder;
  x.corresponding = !!x.corresponding;
  return x;
}

export function migrateCall(c) {
  const x = { title: '', kind: 'conference', host: '', url: '', deadline: null, decision: null, eventStart: null, place: '', limit: null, format: '', status: 'watching', abstract: '', note: '', ...(c ?? {}) };
  if (!callKindById[x.kind]) x.kind = 'conference';
  if (!callStatusById[x.status]) x.status = 'watching';
  x.limit = Number(x.limit) > 0 ? Math.round(Number(x.limit)) : null;
  for (const k of ['deadline', 'decision', 'eventStart']) x[k] = day(x[k]);
  x.objectIds = list(x.objectIds);
  x.authors = list(x.authors).map(migrateAuthor);
  return x;
}

/** Words in a piece of text, as a submission system counts them. */
export const wordCount = (text) => (String(text ?? '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Cut text to a word limit, at a sentence end when one is close. */
export function fitWords(text, limit) {
  const tt = String(text ?? '').trim();
  if (!limit || wordCount(tt) <= limit) return tt;
  const words = tt.split(/\s+/);
  const cut = words.slice(0, limit).join(' ');
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return end > cut.length * 0.6 ? cut.slice(0, end + 1) : `${cut.replace(/[,;:]$/, '')}…`;
}

/**
 * How far away a deadline is, in words a lead would say: "Today",
 * "Tomorrow", "In 12 days", "3 days ago". tone: 'late' | 'soon' (under two
 * weeks) | 'ahead' | null (no date).
 */
export function countdown(date, today) {
  if (!date) return { days: null, label: t('mobilize.academic.noDeadlineYet'), tone: null };
  const d = daysBetween(today, date);
  const label = d === 0 ? t('mobilize.auto.academic.today') : d === 1 ? t('mobilize.auto.academic.tomorrow') : d === -1 ? t('mobilize.auto.academic.yesterday') : d > 0 ? t('mobilize.auto.academic.inDays', { d }) : t('mobilize.auto.academic.daysAgo', { x: -d });
  return { days: d, label, tone: d < 0 ? 'late' : d <= 14 ? 'soon' : 'ahead' };
}

/** Calls in the order a lead works them: open ones by deadline, then the rest, newest first. */
export function callsInOrder(doc, today) {
  const all = Object.values(doc.calls ?? {});
  const open = all.filter((c) => callStatusById[c.status].open)
    .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.title.localeCompare(b.title))
    .map((c) => ({ call: c, when: countdown(c.deadline, today) }));
  const closed = all.filter((c) => !callStatusById[c.status].open)
    .sort((a, b) => (b.deadline ?? '').localeCompare(a.deadline ?? ''))
    .map((c) => ({ call: c, when: countdown(c.deadline, today) }));
  return { open, closed, missed: open.filter((r) => r.when.tone === 'late') };
}

/** The knowledge objects a call draws on, and whether any of it is held by a community. */
export function callObjects(doc, call) {
  const objects = call.objectIds.map((id) => doc.objects?.[id]).filter(Boolean);
  return { objects, held: objects.filter((o) => o.consent?.share === 'held' || o.consent?.ocap) };
}

/**
 * An abstract to start from: the paper starter's abstract (the object's
 * message and summary), or the talk's for a conference, fitted to the word
 * limit. With several objects, their messages run together.
 */
export function abstractStarter(doc, call, ctx = {}) {
  const { objects } = callObjects(doc, call);
  if (!objects.length) return '';
  const kind = call.kind === 'conference' || call.kind === 'symposium' ? 'talk' : 'paper';
  const parts = objects.map((o) => {
    const md = starterFor(o, { kind, title: call.title }, ctx);
    const m = kind === 'talk' ? md.match(/\*\*Abstract \(150 words\):\*\* (.*)/) : md.match(/## Abstract\n(.*)/);
    return (m?.[1] ?? `${o.message} ${o.summary}`).trim();
  });
  return fitWords(parts.join(' '), call.limit);
}

/**
 * What stands between a call and sending it. Each problem says plainly what
 * to do. Returns [{ id, ok, label, hint }] and whether it is ready.
 */
export function submissionCheck(doc, call) {
  const { held } = callObjects(doc, call);
  const words = wordCount(call.abstract);
  const roles = new Set(call.authors.flatMap((a) => a.roles));
  const checks = [
    { id: 'knowledge', ok: call.objectIds.length > 0, label: t('mobilize.academic.drawnFromAKnowledgeObject'), hint: t('mobilize.academic.linkTheKnowledgeThisComes') },
    { id: 'abstract', ok: words > 0 && (!call.limit || words <= call.limit), label: call.limit ? t('mobilize.auto.academic.anAbstractWithinWords', { limit: call.limit }) : t('mobilize.academic.anAbstract'), hint: words > (call.limit ?? Infinity) ? t('mobilize.auto.academic.itIsWordsOverCut', { x: words - call.limit }) : t('mobilize.academic.startFromTheObjectThen') },
    { id: 'authors', ok: call.authors.length > 0 && call.authors.every((a) => a.name.trim() && a.roles.length), label: t('mobilize.academic.everyAuthorNamedWithWhat'), hint: t('mobilize.academic.giveEachAuthorAtLeast') },
    { id: 'corresponding', ok: call.authors.some((a) => a.corresponding), label: t('mobilize.academic.aCorrespondingAuthor'), hint: t('mobilize.academic.thePersonTheOrganisersWrite') },
    { id: 'writing', ok: roles.has('writing'), label: t('mobilize.academic.someoneWroteTheFirstDraft'), hint: t('mobilize.academic.giveTheWritingRoleTo') },
  ];
  if (held.length) checks.push({ id: 'holders', ok: call.authors.some((a) => a.holder) && held.every((o) => o.consent.signedOff), label: t('mobilize.academic.theKnowledgeHoldersAreNamed'), hint: t('mobilize.auto.academic.isHeldByItsHolders', { join: held.map((o) => `“${o.title}”`).join(', ') }) });
  if (call.deadline) checks.push({ id: 'deadline', ok: true, label: t('mobilize.academic.aDeadline'), hint: '' });
  else checks.push({ id: 'deadline', ok: false, label: t('mobilize.academic.aDeadline'), hint: t('mobilize.academic.addTheDateTheCall') });
  return { checks, ready: checks.every((c) => c.ok), done: checks.filter((c) => c.ok).length, words };
}

/**
 * The author line ("Ada Lee, Sam Ito*") and a CRediT statement, ready to
 * paste into a submission form. Holders who asked not to be named stay as the
 * call names them (their own words in `name`).
 */
export function creditStatement(call) {
  const authors = call.authors.filter((a) => a.name.trim());
  const line = authors.map((a) => `${a.name.trim()}${a.corresponding ? '*' : ''}`).join(', ');
  const statement = authors.map((a) => `${a.name.trim()}: ${a.roles.map((r) => creditById[r].label).join(', ') || t('mobilize.auto.academic.roleToConfirm')}.`).join(' ');
  const affiliations = [...new Set(authors.map((a) => a.affiliation.trim()).filter(Boolean))];
  return { line, statement, affiliations, corresponding: authors.find((a) => a.corresponding)?.name ?? null };
}

/** Counts for the side nav: open calls, and the next deadline. */
export function academicTally(doc, today) {
  const { open, missed } = callsInOrder(doc, today);
  const next = open.find((r) => r.when.tone && r.when.tone !== 'late');
  return { open: open.length, missed: missed.length, next: next ? { title: next.call.title, when: next.when } : null };
}

/**
 * Mobilize's key dates, for Plan's roadmap: the yellow signs. Major
 * deliverables and call deadlines always; minor deliverables and planned
 * outputs when `minor` is on. Held knowledge shows its title only when the
 * object allows (a deliverable's own title is the org's).
 *
 *   [{ id, date, kind: 'deliverable'|'call'|'output', major, title, label, tag (a word or two for the sign), status, done, hash, planIds }]
 */
export function keyDates(doc, { minor = false, from = null, to = null } = {}) {
  const out = [];
  for (const d of Object.values(doc.deliverables ?? {})) {
    if (!d.due || (!minor && d.size !== 'major')) continue;
    out.push({ id: `del:${d.id}`, date: d.due, kind: 'deliverable', major: d.size === 'major', title: d.title || t('mobilize.academic.deliverable'), label: d.size === 'major' ? t('mobilize.academic.majorDeliverable') : t('mobilize.academic.deliverable'), tag: d.size === 'major' ? 'Major' : 'Minor', status: d.status, done: d.status === 'done', hash: '#deliverables', planIds: d.planIds ?? [] });
  }
  for (const c of Object.values(doc.calls ?? {})) {
    if (!c.deadline || ['declined', 'withdrawn'].includes(c.status)) continue;
    out.push({ id: `call:${c.id}`, date: c.deadline, kind: 'call', major: true, title: c.title || t('mobilize.auto.academic.call'), label: t('mobilize.auto.academic.deadline', { x: callKindById[c.kind]?.label ?? t('mobilize.auto.academic.call') }), tag: 'Call closes', status: c.status, done: !callStatusById[c.status].open, hash: `#call/${c.id}`, planIds: [] });
  }
  if (minor) for (const o of Object.values(doc.objects ?? {})) {
    if (o.stage === 'retired') continue;
    const held = o.consent?.share === 'held' || o.consent?.ocap;
    for (const x of o.outputs ?? []) {
      if (!x.due) continue;
      out.push({ id: `out:${o.id}/${x.id}`, date: x.due, kind: 'output', major: false, title: held ? t('mobilize.auto.academic.heldKnowledge', { kind: x.kind }) : x.title || o.title, label: t('mobilize.academic.plannedOutput'), tag: 'Output', status: x.status, done: x.status === 'out', hash: `#object/${o.id}`, planIds: o.links?.plan ?? [] });
    }
  }
  return out.filter((k) => (!from || k.date >= from) && (!to || k.date <= to)).sort((a, b) => a.date.localeCompare(b.date) || Number(b.major) - Number(a.major));
}
