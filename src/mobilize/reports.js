/**
 * Mobilize stage 2: the planners and the reports, for a senior lead running
 * a two-year knowledge mobilization strategy. Everything here is pure and
 * works on the mobilize document (model.js), so the pages and the tests
 * call the same functions.
 *
 *   Planning      windowOf, timeline, portfolio, matrix, rhythm, constellation
 *   Reporting     uptakeReport, pathwayOf, storiesOf, reachOf, quarterOf, rollup, rollupMarkdown
 *
 * Dates are YYYY-MM-DD strings (an ISO time is cut to its day).
 */
import { AUDIENCES, OUTPUTS, LEVELS, PRACTICE, audienceLabel, outputById, readiness, signalOf } from './model.js';
import { callKindById, callStatusById } from './academic.js';
import { locale, t } from '../i18n/index.js';

const day = (v) => (v ? String(v).slice(0, 10) : null);
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (iso, n) => { const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const MONTHS = [t('mobilize.auto.reports.jan'), t('mobilize.auto.reports.feb'), t('mobilize.auto.reports.mar'), t('mobilize.auto.reports.apr'), t('mobilize.auto.reports.may'), t('mobilize.auto.reports.jun'), t('mobilize.auto.reports.jul'), t('mobilize.auto.reports.aug'), t('mobilize.auto.reports.sep'), t('mobilize.auto.reports.oct'), t('mobilize.auto.reports.nov'), t('mobilize.auto.reports.dec')];
const objects = (doc) => Object.values(doc.objects ?? {});
const live = (doc) => objects(doc).filter((o) => o.stage !== 'retired');

/* ================================================================ the window */

/**
 * The strategy's span: the document's own window, or two years from the
 * month of the earliest object. Returns its months and funder quarters.
 */
export function windowOf(doc, today = new Date().toISOString().slice(0, 10)) {
  let start = day(doc.window?.start);
  let end = day(doc.window?.end);
  if (!start || !end) {
    const first = objects(doc).map((o) => day(o.start ?? o.createdAt)).filter(Boolean).sort()[0] ?? today;
    start = `${first.slice(0, 7)}-01`;
    end = addDays(addMonths(start, 24), -1);
  }
  const months = [];
  for (let m = `${start.slice(0, 7)}-01`; m <= end; m = addMonths(m, 1)) months.push({ key: m.slice(0, 7), label: MONTHS[Number(m.slice(5, 7)) - 1], year: m.slice(0, 4), start: m });
  const fiscal = doc.settings?.fiscalStart ?? 4;
  const quarters = [];
  for (const m of months) { const q = quarterOf(m.start, fiscal); if (!quarters.some((x) => x.key === q.key)) quarters.push(q); }
  return { start, end, title: doc.window?.title ?? t('mobilize.main.twoYearStrategy'), months, quarters, days: daysBetween(start, end) + 1 };
}

/** Where a day falls along the window, from 0 to 1 (clamped). */
export const fracOf = (w, date) => Math.min(1, Math.max(0, daysBetween(w.start, day(date)) / w.days));

/**
 * The funder quarter a day falls in. `fiscalStart` is the month the year
 * begins (4 = April, as for Canadian federal funders); 1 gives calendar quarters.
 */
export function quarterOf(date, fiscalStart = 4) {
  const d = day(date);
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  const shifted = (m - fiscalStart + 12) % 12;
  const q = Math.floor(shifted / 3) + 1;
  const fy = m >= fiscalStart ? y : y - 1;
  const startMonth = ((fiscalStart - 1 + (q - 1) * 3) % 12) + 1;
  const startYear = fy + (fiscalStart - 1 + (q - 1) * 3 >= 12 ? 1 : 0);
  const start = `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
  const end = addDays(addMonths(start, 3), -1);
  const year = fiscalStart === 1 ? String(fy) : `${fy}–${String(fy + 1).slice(2)}`;
  return { key: `${fy}-Q${q}`, label: `${year} Q${q}`, q, start, end, span: `${MONTHS[startMonth - 1]} ${startYear} – ${MONTHS[Number(end.slice(5, 7)) - 1]} ${end.slice(0, 4)}` };
}

/* ================================================================ pathway timeline */

/** The four lanes of the timeline. */
export const LANES = [
  { id: 'practice', label: t('mobilize.model.practice'), about: t('mobilize.auto.reports.briefsPostsEpisodesStoriesWeeks') },
  { id: 'academic', label: t('mobilize.main.academic'), about: t('mobilize.auto.reports.papersPostersTalksStrictFormats') },
  { id: 'learning', label: t('mobilize.model.learning'), about: t('mobilize.auto.reports.modulesCirclesAndWorkshopsThat') },
  { id: 'internal', label: t('mobilize.model.internal'), about: t('mobilize.auto.reports.policyAndPracticeInsideThe') },
];

/** An object's lane: its own, or read from its stream, sharing and outputs. */
export function laneOf(o) {
  if (LANES.some((l) => l.id === o.lane)) return o.lane;
  if (o.stream === 'academic') return 'academic';
  if (o.consent?.share === 'internal') return 'internal';
  const kinds = o.outputs.map((x) => x.kind);
  if (kinds.length && kinds.every((k) => k === 'module' || k === 'session')) return 'learning';
  return 'practice';
}

/** When an output is (or is meant to be) out. */
const outputDate = (o, x) => day(x.at) ?? day(x.due) ?? (x.status === 'out' ? day(o.updatedAt) : null);

/**
 * The pathway timeline: one lane per stream, a bar per object from its start
 * to its last milestone, outputs and deliverables as milestones (major
 * deliverables large, minor ones small) and reviews as ticks.
 */
export function timeline(doc, today = new Date().toISOString().slice(0, 10)) {
  const w = windowOf(doc, today);
  const dels = Object.values(doc.deliverables ?? {});
  const lanes = LANES.map((l) => ({ ...l, rows: [] }));
  for (const o of live(doc)) {
    const start = day(o.start ?? o.createdAt) ?? w.start;
    const milestones = [
      ...o.outputs.map((x) => ({ type: 'output', id: x.id, at: outputDate(o, x), title: x.title || outputById[x.kind]?.label, kind: x.kind, size: 'small', done: x.status === 'out' })),
      ...dels.filter((d) => d.objectIds.includes(o.id) && d.due).map((d) => ({ type: 'deliverable', id: d.id, at: day(d.due), title: d.title, kind: d.kind, size: d.size === 'major' ? 'major' : 'minor', done: d.status === 'done' })),
    ].filter((m) => m.at).sort((a, b) => a.at.localeCompare(b.at));
    const reviews = [...o.reviews.map((r) => ({ at: day(r.at), done: true })), ...(o.nextReview ? [{ at: day(o.nextReview), done: false }] : [])];
    const ends = [...milestones.map((m) => m.at), ...reviews.map((r) => r.at), addDays(start, 60)].sort();
    lanes.find((l) => l.id === laneOf(o)).rows.push({ object: o, start, end: ends[ends.length - 1], milestones, reviews });
  }
  for (const l of lanes) l.rows.sort((a, b) => a.start.localeCompare(b.start) || a.object.title.localeCompare(b.object.title));
  return { window: w, today, lanes: lanes.filter((l) => l.rows.length), unplaced: dels.filter((d) => !d.due) };
}

/* ================================================================ deliverables portfolio */

const READY_STAGES = new Set(['ready', 'out', 'reviewed', 'revised']);

/**
 * Each deliverable with the knowledge behind it: how many of its objects are
 * ready, what it is waiting on, and a plain state:
 *   done · late (past due) · blocked (waiting on a deliverable that is late or lands after it) ·
 *   at risk (due within 60 days, knowledge not ready) · on track
 */
export function portfolio(doc, today = new Date().toISOString().slice(0, 10)) {
  const all = doc.deliverables ?? {};
  const rows = Object.values(all).map((d) => {
    const objs = d.objectIds.map((id) => doc.objects[id]).filter(Boolean);
    const ready = objs.filter((o) => READY_STAGES.has(o.stage) || readiness(o).ready);
    const waiting = d.dependsOn.map((id) => all[id]).filter((x) => x && x.status !== 'done');
    // Waiting is normal; blocked means a dependency is late, undated, or lands after this one is due.
    const stuck = waiting.filter((x) => !x.due || x.due < today || (d.due && x.due >= d.due));
    const soon = d.due && daysBetween(today, d.due) <= 60;
    let state = 'on-track';
    if (d.status === 'done') state = 'done';
    else if (d.due && d.due < today) state = 'late';
    else if (stuck.length) state = 'blocked';
    else if (soon && ready.length < objs.length) state = 'at-risk';
    return { deliverable: d, objects: objs, ready: ready.length, waiting, stuck, state };
  }).sort((a, b) => String(a.deliverable.due ?? '9999').localeCompare(String(b.deliverable.due ?? '9999')) || a.deliverable.title.localeCompare(b.deliverable.title));
  const count = (pred) => rows.filter(pred).length;
  return {
    rows,
    major: count((r) => r.deliverable.size === 'major'),
    minor: count((r) => r.deliverable.size === 'minor'),
    states: Object.fromEntries(Object.keys(DELIVERABLE_STATES).map((s) => [s, count((r) => r.state === s)])),
  };
}
export const DELIVERABLE_STATES = {
  late: { label: t('mobilize.reports.late'), tone: 'warn' },
  blocked: { label: t('mobilize.reports.blocked'), tone: 'warn' },
  'at-risk': { label: t('mobilize.reports.atRisk'), tone: 'warn' },
  'on-track': { label: t('mobilize.reports.onTrack'), tone: 'muted' },
  done: { label: t('mobilize.reports.done'), tone: 'ok' },
};

/* ================================================================ audience × output matrix */

/** The audience groups an output reaches (its audienceIds point at the object's audience entries). */
const groupsOf = (o, x) => [...new Set((x.audienceIds ?? []).map((a) => o.audiences.find((y) => y.id === a)?.group).filter(Boolean))];

/**
 * Who is reached by which outputs. Rows are audiences, columns output kinds;
 * each cell counts outputs (and how many are out). Flags audiences that are
 * named but under-served (nothing out for them) and any one audience taking
 * more than a third of everything out.
 */
export function matrix(doc) {
  const cells = {};
  const named = new Set();
  for (const o of live(doc)) {
    for (const a of o.audiences) named.add(a.group);
    for (const x of o.outputs) for (const g of groupsOf(o, x)) {
      const c = (cells[`${g}|${x.kind}`] ??= { n: 0, out: 0, objects: new Set() });
      c.n += 1;
      if (x.status === 'out') c.out += 1;
      c.objects.add(o.id);
    }
  }
  const used = (id, at) => Object.keys(cells).some((k) => k.split('|')[at] === id);
  const rows = AUDIENCES.filter((a) => named.has(a.id) || used(a.id, 0));
  const cols = OUTPUTS.filter((x) => used(x.id, 1));
  const cell = (a, x) => cells[`${a}|${x}`] ?? { n: 0, out: 0, objects: new Set() };
  const totals = Object.fromEntries(rows.map((a) => [a.id, cols.reduce((s, x) => ({ n: s.n + cell(a.id, x.id).n, out: s.out + cell(a.id, x.id).out }), { n: 0, out: 0 })]));
  const allOut = Object.values(totals).reduce((s, tt) => s + tt.out, 0);
  const max = Math.max(1, ...Object.values(cells).map((c) => c.n));
  return {
    rows, cols, cell, totals, max,
    under: rows.filter((a) => totals[a.id].out === 0).map((a) => a.id),
    over: allOut >= 6 ? rows.filter((a) => totals[a.id].out / allOut > 1 / 3).map((a) => a.id) : [],
  };
}

/* ================================================================ practice rhythm */

/**
 * The community of practice's cadence, inside the window: each practice item's
 * dates (every N weeks from its start), which have been held, plus the review
 * dates of every object. Returns rows and a per-month count.
 */
export function rhythm(doc, today = new Date().toISOString().slice(0, 10)) {
  const w = windowOf(doc, today);
  const rows = Object.values(doc.practice ?? {}).map((p) => {
    const dates = [];
    const from = day(p.start) ?? w.start;
    const to = day(p.end) ?? w.end;
    for (let d = from; d <= to && d <= w.end && dates.length < 200; d = addDays(d, p.every * 7)) if (d >= w.start) dates.push(d);
    const held = new Set(p.held.map(day));
    const past = dates.filter((d) => d < today);
    return { item: p, kind: PRACTICE.find((k) => k.id === p.kind), dates, held: past.filter((d) => held.has(d)).length, past: past.length, next: dates.find((d) => d >= today) ?? null };
  }).sort((a, b) => String(a.item.start).localeCompare(String(b.item.start)));
  const reviews = live(doc).flatMap((o) => [...o.reviews.map((r) => ({ at: day(r.at), object: o, done: true })), ...(o.nextReview ? [{ at: day(o.nextReview), object: o, done: false }] : [])])
    .filter((r) => r.at >= w.start && r.at <= w.end).sort((a, b) => a.at.localeCompare(b.at));
  const perMonth = Object.fromEntries(w.months.map((m) => [m.key, 0]));
  for (const r of rows) for (const d of r.dates) perMonth[d.slice(0, 7)] = (perMonth[d.slice(0, 7)] ?? 0) + 1;
  for (const r of reviews) perMonth[r.at.slice(0, 7)] = (perMonth[r.at.slice(0, 7)] ?? 0) + 1;
  const quiet = w.months.filter((m) => m.start >= today.slice(0, 7) && !perMonth[m.key]).map((m) => m.key);
  return { window: w, rows, reviews, perMonth, quiet };
}

/* ================================================================ knowledge constellation */

/**
 * The web around the objects: audiences, messengers, ecosystem actors reached,
 * plan items and sources, as nodes and links (the Rhizome graph's shape:
 * { nodes: [{ id, type, label }], links: [{ source, target, type }] }).
 *
 * Gaps: an audience with no messenger carrying it to them, and key actors on
 * the ecosystem map that nothing has reached.
 *
 * `ctx` names things: { staffName(id), actors: { id: { label, kind } }, planTitle(id), sourceTitle(id) }.
 */
export function constellation(doc, ctx = {}) {
  const nodes = new Map();
  const links = [];
  const add = (id, type, label, more = {}) => { if (!nodes.has(id)) nodes.set(id, { id, type, label, ...more }); return id; };
  const link = (source, target, type) => links.push({ source, target, type });
  const gaps = { unheard: [], unreached: [] };
  for (const o of live(doc)) {
    const oid = add(`o:${o.id}`, 'object', o.title || 'Untitled', { objectId: o.id, stage: o.stage });
    for (const a of o.audiences) {
      const aid = add(`a:${a.group}`, 'audience', audienceLabel(a.group));
      link(oid, aid, 'for');
      const carried = o.messengers.some((m) => (m.for ?? []).includes(a.id));
      if (!carried) gaps.unheard.push({ object: o, audience: a });
    }
    for (const m of o.messengers) {
      const mid = add(m.staffId ? `s:${m.staffId}` : `m:${m.name}`, 'messenger', (m.staffId && ctx.staffName?.(m.staffId)) || m.name, { staff: !!m.staffId });
      link(mid, oid, 'carries');
      for (const f of m.for ?? []) { const g = o.audiences.find((a) => a.id === f)?.group; if (g) link(mid, `a:${g}`, 'trusted'); }
    }
    for (const id of o.reach.actors) { add(`x:${id}`, 'actor', ctx.actors?.[id]?.label ?? id, { actorId: id }); link(oid, `x:${id}`, 'reached'); }
    for (const id of o.links.plan) { add(`p:${id}`, 'plan', ctx.planTitle?.(id) ?? 'Plan item', { planId: id }); link(oid, `p:${id}`, 'plan'); }
    for (const id of o.evidence.sources) { add(`e:${id}`, 'source', ctx.sourceTitle?.(id) ?? 'Source', { sourceId: id }); link(`e:${id}`, oid, 'evidence'); }
    for (const id of o.links.related) if (doc.objects[id] && doc.objects[id].stage !== 'retired') link(oid, `o:${id}`, 'related');
  }
  const reached = new Set(live(doc).flatMap((o) => o.reach.actors));
  for (const [id, a] of Object.entries(ctx.actors ?? {})) if ((a.key || ctx.keyActors?.includes(id)) && !reached.has(id)) gaps.unreached.push({ id, label: a.label });
  const valid = links.filter((l) => nodes.has(l.source) && nodes.has(l.target));
  // Unique audience gaps, for the headline.
  const silentAudiences = [...new Set(gaps.unheard.map((g) => g.audience.group))].filter((g) => !live(doc).some((o) => o.audiences.some((a) => a.group === g && o.messengers.some((m) => (m.for ?? []).includes(a.id)))));
  return { nodes: [...nodes.values()], links: valid, gaps: { ...gaps, silentAudiences } };
}

/* ================================================================ uptake dashboard */

/** The Kirkpatrick level a piece of uptake shows: its own, or read from its kind (a pickup or citation has none). */
export function levelOf(u) {
  if (LEVELS.some((l) => l.id === u.level)) return u.level;
  switch (u.kind) {
    case 'count': return 'reaction';
    case 'story': return 'behaviour';
    case 'decision': return 'results';
    default: return null;
  }
}

/** The audience groups a piece of uptake came from: its own, or the audiences of the output it names. */
export function audiencesOf(o, u) {
  if (u.audience) return [u.audience];
  const x = u.outputId && o.outputs.find((y) => y.id === u.outputId);
  return x ? groupsOf(o, x) : [];
}

/**
 * The uptake dashboard: what came back each quarter (by kind, with reach
 * counts summed), by audience, by Kirkpatrick level, and the signals.
 */
export function uptakeReport(doc, today = new Date().toISOString().slice(0, 10)) {
  const w = windowOf(doc, today);
  const fiscal = doc.settings?.fiscalStart ?? 4;
  const items = live(doc).flatMap((o) => o.uptake.map((u) => ({ o, u, at: day(u.at), level: levelOf(u), audiences: audiencesOf(o, u) }))).filter((x) => x.at);
  const quarters = w.quarters.filter((q) => q.start <= today).map((q) => {
    const inQ = items.filter((x) => x.at >= q.start && x.at <= q.end);
    return { ...q, total: inQ.length, reach: inQ.reduce((s, x) => s + (x.u.n ?? 0), 0), kinds: Object.fromEntries(['count', 'story', 'citation', 'decision'].map((k) => [k, inQ.filter((x) => x.u.kind === k).length])) };
  });
  const byAudience = AUDIENCES.map((a) => ({ audience: a, n: items.filter((x) => x.audiences.includes(a.id)).length })).filter((r) => r.n);
  const levels = LEVELS.map((l) => ({ ...l, count: items.filter((x) => x.level === l.id).length }));
  const signals = { heard: 0, quiet: 0, look: 0 };
  for (const o of live(doc)) { const s = signalOf(o, today); if (s) signals[s] += 1; }
  return { window: w, quarters, byAudience, levels, signals, total: items.length, reach: items.reduce((s, x) => s + (x.u.n ?? 0), 0), stories: items.filter((x) => x.u.kind === 'story').length, unknownLevel: items.filter((x) => !x.level).length, fiscal };
}

/* ================================================================ impact pathway */

/** The co-produced pathway (Phipps and colleagues): how far an object has travelled. */
export const PATHWAY = [
  { id: 'research', label: t('mobilize.reports.research'), about: t('mobilize.auto.reports.whereTheKnowledgeComesFrom') },
  { id: 'dissemination', label: t('mobilize.reports.dissemination'), about: t('mobilize.auto.reports.outputsOutInTheWorld') },
  { id: 'uptake', label: t('mobilize.main.uptake'), about: t('mobilize.auto.reports.peopleSawItPickedIt') },
  { id: 'use', label: t('mobilize.reports.use'), about: t('mobilize.auto.reports.someoneDidSomethingDifferently') },
  { id: 'impact', label: t('mobilize.reports.impact'), about: t('mobilize.auto.reports.aDecisionOrAChange') },
];

/** One object's pathway: each step, whether it has been reached, and what shows it. */
export function pathwayOf(o) {
  const out = o.outputs.filter((x) => x.status === 'out');
  const evidence = [...o.evidence.sources.map(() => 'source'), ...(o.evidence.from ? [o.evidence.from] : [])];
  const uptake = o.uptake.filter((u) => u.kind === 'count' || u.kind === 'citation' || levelOf(u) === 'reaction' || levelOf(u) === 'learning');
  const use = o.uptake.filter((u) => levelOf(u) === 'behaviour');
  const impact = o.uptake.filter((u) => levelOf(u) === 'results');
  const shows = { research: evidence, dissemination: out, uptake, use, impact };
  const steps = PATHWAY.map((p) => ({ ...p, reached: shows[p.id].length > 0, n: shows[p.id].length, items: shows[p.id] }));
  let far = 0;
  steps.forEach((s, i) => { if (s.reached) far = i + 1; });
  return { steps, far };
}

/* ================================================================ stories wall */

/**
 * Stories of use and decisions, newest first, for the stories wall. Filter by
 * audience, Kirkpatrick level, object, or Most Significant Change picks.
 */
export function storiesOf(doc, { audience = null, level = null, object = null, msc = false } = {}) {
  return live(doc).flatMap((o) => o.uptake.filter((u) => u.kind === 'story' || u.kind === 'decision').map((u) => ({ object: o, uptake: u, level: levelOf(u), audiences: audiencesOf(o, u), example: /^Example:/.test(u.text ?? '') })))
    .filter((s) => (!audience || s.audiences.includes(audience)) && (!level || s.level === level) && (!object || s.object.id === object) && (!msc || s.uptake.msc))
    .sort((a, b) => String(b.uptake.at).localeCompare(String(a.uptake.at)));
}

/* ================================================================ ecosystem reach */

/**
 * Which actors (on the ecosystem map) and places each object reached, turned
 * around: per actor, the objects that reached it. `actors` is the map's
 * actors by id; the result lists every actor, reached or not.
 */
export function reachOf(doc, actors = {}) {
  const by = new Map(Object.keys(actors).map((id) => [id, []]));
  for (const o of live(doc)) for (const id of o.reach.actors) { if (!by.has(id)) by.set(id, []); by.get(id).push(o); }
  const rows = [...by.entries()].map(([id, objs]) => ({ id, actor: actors[id] ?? null, objects: objs }));
  const places = new Map();
  for (const o of live(doc)) for (const id of o.reach.places) { if (!places.has(id)) places.set(id, []); places.get(id).push(o); }
  return { rows, reached: rows.filter((r) => r.objects.length).length, total: rows.length, places };
}

/* ================================================================ quarterly roll-up */

/**
 * A quarter in one place, for the funder pack: what was shared and with whom,
 * what came back, what changed, what the plan learned (double-loop
 * proposals), deliverables done, and what is due next quarter.
 */
export function rollup(doc, quarterKey, today = new Date().toISOString().slice(0, 10)) {
  const fiscal = doc.settings?.fiscalStart ?? 4;
  const w = windowOf(doc, today);
  const q = w.quarters.find((x) => x.key === quarterKey) ?? quarterOf(today, fiscal);
  const inQ = (d) => !!d && d >= q.start && d <= q.end;
  const shared = live(doc).flatMap((o) => o.outputs.filter((x) => x.status === 'out' && inQ(outputDate(o, x))).map((x) => ({ object: o, output: x, audiences: groupsOf(o, x) })));
  const heard = live(doc).flatMap((o) => o.uptake.filter((u) => inQ(day(u.at))).map((u) => ({ object: o, uptake: u, level: levelOf(u) })));
  const changed = heard.filter((x) => x.level === 'behaviour' || x.level === 'results');
  const reviews = live(doc).flatMap((o) => o.reviews.filter((r) => inQ(day(r.at))).map((r) => ({ object: o, review: r })));
  const proposals = reviews.filter((r) => r.review.loop === 'double' && r.review.planChange);
  const dels = Object.values(doc.deliverables ?? {});
  const done = dels.filter((d) => d.status === 'done' && inQ(day(d.doneAt ?? d.due)));
  const nextQ = quarterOf(addDays(q.end, 1), fiscal);
  const next = dels.filter((d) => d.status !== 'done' && d.due && d.due >= nextQ.start && d.due <= nextQ.end).sort((a, b) => a.due.localeCompare(b.due));
  const audiences = [...new Set(shared.flatMap((s) => s.audiences))];
  // The academic stream (stage 5): calls sent this quarter, and talks or papers that came out in it.
  const calls = Object.values(doc.calls ?? {}).filter((c) => inQ(day(c.submittedAt)) || (['accepted', 'presented'].includes(c.status) && inQ(c.eventStart)))
    .sort((a, b) => String(a.eventStart ?? a.submittedAt).localeCompare(String(b.eventStart ?? b.submittedAt)));
  return { quarter: q, next: nextQ, shared, audiences, heard, changed, reviews, proposals, done, upcoming: next, calls, reach: heard.reduce((s, x) => s + (x.uptake.n ?? 0), 0) };
}

/** Knowledge that stays inside: held by its holders, under OCAP, or for our own staff only. */
const staysIn = (o) => !o || o.consent?.share === 'held' || o.consent?.share === 'internal' || !!o.consent?.ocap;

/**
 * The funder pack: the quarter's roll-up as plain data, safe to print or
 * publish. Plan designer pages keep a copy of it (they never write
 * Mobilize's document). Held, OCAP and internal knowledge is left out,
 * and only counted, so nothing leaves on anyone else's behalf.
 *
 *   { quarter: { key, label, span }, next, stats: { shared, audiences, heard, changed, proposals, reach },
 *     shared: [{ title, kind, from, for }], heard: [{ text, n, from }], changed: [{ level, text }],
 *     learned: [text], done: [{ title, major }], upcoming: [{ title, due, major }],
 *     academic: [{ title, kind, status, host, when }], withheld, takenAt }
 */
export function fundersPack(doc, quarterKey, today = new Date().toISOString().slice(0, 10)) {
  const r = rollup(doc, quarterKey, today);
  const objectOf = (id) => doc.objects?.[id];
  const keep = (x) => !staysIn(x.object);
  const withheld = new Set([...r.shared, ...r.heard, ...r.reviews].filter((x) => !keep(x)).map((x) => x.object.id));
  const shared = r.shared.filter(keep).map((x) => ({ title: x.output.title || outputById[x.output.kind]?.label || x.output.kind, kind: outputById[x.output.kind]?.label ?? x.output.kind, from: x.object.title, for: x.audiences.map(audienceLabel) }));
  const heard = r.heard.filter(keep).map((x) => ({ text: x.uptake.text, n: x.uptake.n ?? null, from: x.object.title, kind: x.uptake.kind }));
  const changed = r.changed.filter(keep).map((x) => ({ level: LEVELS.find((l) => l.id === x.level)?.label ?? x.level, text: x.uptake.text }));
  const learned = [...r.proposals.filter(keep).map((p) => p.review.planChange), ...r.reviews.filter(keep).filter((x) => x.review.loop !== 'double' && x.review.change).map((p) => `${p.object.title}: ${p.review.change}`)];
  // A deliverable or call made only from knowledge that stays inside stays inside too.
  const outward = (ids) => !ids?.length || ids.some((id) => !staysIn(objectOf(id)));
  const academic = r.calls.filter((c) => outward(c.objectIds)).map((c) => ({ title: c.title, kind: callKindById[c.kind]?.label ?? c.kind, status: callStatusById[c.status]?.label ?? c.status, host: c.host ?? '', when: c.eventStart ?? c.submittedAt ?? null }));
  const audiences = [...new Set(r.shared.filter(keep).flatMap((x) => x.audiences))];
  return {
    quarter: { key: r.quarter.key, label: r.quarter.label, span: r.quarter.span }, next: { key: r.next.key, label: r.next.label },
    stats: { shared: shared.length, audiences: audiences.length, heard: heard.length, changed: changed.length, proposals: r.proposals.filter(keep).length, reach: r.heard.filter(keep).reduce((n, x) => n + (x.uptake.n ?? 0), 0) },
    shared, heard, changed, learned,
    done: r.done.filter((d) => outward(d.objectIds)).map((d) => ({ title: d.title, major: d.size === 'major' })),
    upcoming: r.upcoming.filter((d) => outward(d.objectIds)).map((d) => ({ title: d.title, due: d.due, major: d.size === 'major' })),
    academic, withheld: withheld.size, takenAt: today,
  };
}

/** The quarters a funder pack can cover: the strategy's quarters that have begun, newest first. */
export function packQuarters(doc, today = new Date().toISOString().slice(0, 10)) {
  return windowOf(doc, today).quarters.filter((q) => q.start <= today).reverse().map((q) => ({ key: q.key, label: q.label, span: q.span }));
}

/**
 * The roll-up as Markdown, ready for the Plan designer's funder report track or an email.
 * @param {any} r  @param {{ org?: string, staffName?: (id: string) => string | null }} [opts]
 */
export function rollupMarkdown(r, { org = '', staffName = () => null } = {}) {
  const lines = [];
  const bullet = (tt) => lines.push(`- ${tt}`);
  lines.push(`# Knowledge mobilization: ${r.quarter.label}`, '', `${org ? `${org} · ` : ''}${r.quarter.span}`, '');
  lines.push('## What we shared, and with whom', '');
  if (r.shared.length) for (const s of r.shared) bullet(t('mobilize.auto.reports.from', { x: s.output.title || outputById[s.output.kind]?.label, x2: outputById[s.output.kind]?.label ?? s.output.kind, title: s.object.title, x3: s.audiences.length ? t('mobilize.auto.reports.for', { toLowerCase: s.audiences.map(audienceLabel).join(', ').toLowerCase() }) : '' }));
  else lines.push(t('mobilize.auto.reports.nothingWentOutThisQuarter'));
  lines.push('', '## What came back', '');
  lines.push(t('mobilize.auto.reports.cameBack', { n: r.heard.length, x2: r.reach ? t('mobilize.auto.reports.withCountedViewsPlaysOr', { toLocaleString: r.reach.toLocaleString(locale()) }) : '' }), '');
  for (const x of r.heard.filter((h) => h.uptake.kind !== 'count')) bullet(`${x.uptake.text} (${x.object.title})`);
  lines.push('', '## What changed', '');
  if (r.changed.length) for (const x of r.changed) bullet(`${LEVELS.find((l) => l.id === x.level)?.label}: ${x.uptake.text}`);
  else lines.push(t('mobilize.auto.reports.noBehaviourOrResultsSignals'));
  lines.push('', '## What the plan learned', '');
  if (r.proposals.length) for (const p of r.proposals) bullet(t('mobilize.auto.reports.from2', { planChange: p.review.planChange, title: p.object.title }));
  else lines.push(t('mobilize.auto.reports.noDoubleLoopProposalsThis'));
  for (const p of r.reviews.filter((x) => x.review.loop !== 'double')) bullet(t('mobilize.auto.reports.reviewOf', { title: p.object.title, change: p.review.change }));
  lines.push('', '## Deliverables', '');
  for (const d of r.done) bullet(t('mobilize.auto.reports.done', { title: d.title, x: d.size === 'major' ? ` ${t('mobilize.auto.reports.major')}` : '' }));
  for (const d of r.upcoming) bullet(t('mobilize.auto.reports.due', { due: d.due, title: d.title, x: d.size === 'major' ? ` ${t('mobilize.auto.reports.major')}` : '', x2: staffName(d.ownerId) ? `, ${staffName(d.ownerId)}` : '' }));
  if (!r.done.length && !r.upcoming.length) lines.push(t('mobilize.auto.reports.noneDoneThisQuarterOr'));
  if (r.calls?.length) {
    lines.push('', '## Academic stream', '');
    for (const c of r.calls) bullet(`${c.title}: ${callStatusById[c.status]?.label.toLowerCase() ?? c.status}${c.host ? ` (${c.host})` : ''}`);
  }
  lines.push('', t('mobilize.auto.reports.anythingMarkedExampleIsIllustrative'), '');
  return lines.join('\n');
}

/** Small counts for the side nav. */
export function stage2Tally(doc, today) {
  const p = portfolio(doc, today);
  return { deliverables: p.rows.length, flagged: p.states.late + p.states.blocked + p.states['at-risk'], stories: storiesOf(doc).length, practice: Object.keys(doc.practice ?? {}).length };
}

