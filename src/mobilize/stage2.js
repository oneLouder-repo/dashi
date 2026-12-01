import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { EmptyState } from '../ui/EmptyState.js';
import { loadD3 } from '../ui/Sunburst.js';
import { linkTo } from '../plugins.js';
import { callStatusById } from './academic.js';
import { AUDIENCES, OUTPUTS, outputById, audienceLabel, LEVELS, PRACTICE, DELIVERABLE_STATUS, SIGNALS, stageById, mid, migrateDeliverable, migratePractice } from './model.js';
import {
  windowOf, fracOf, timeline, portfolio, DELIVERABLE_STATES, matrix, rhythm, constellation, uptakeReport, PATHWAY, pathwayOf, storiesOf, reachOf, rollup, rollupMarkdown, LANES,
} from './reports.js';
import { locale, t } from '../i18n/index.js';

/**
 * Mobilize stage 2 pages: the planners (pathway, deliverables, connections)
 * and the reports (uptake, stories, roll-up). main.js routes to these and
 * passes a context:
 *
 *   { doc, org, canEdit, today, page(tab, ...children), Panel, chip, n, when, staffName, planTitle, sourceTitle,
 *     save(note), form, text, area, pick, staffOptions, map }    (map: the ecosystem map reach points at, or null)
 */

const NS = 'http://www.w3.org/2000/svg';
/** A small SVG builder, like h(). */
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, String(v)); }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}
const tip = (text) => s('title', {}, text);
const clip = (tt, n = 34) => (tt.length > n ? `${tt.slice(0, n - 1)}…` : tt);

/** Uptake kinds, in a fixed order (validated: CVD and contrast pass on white). */
const KIND_COLOURS = { count: '#b5532a', story: '#00879e', citation: '#b8860b', decision: '#6b5ca5' };
const KIND_LABELS = { count: t('mobilize.auto.stage2.counts'), story: t('mobilize.auto.stage2.storiesOfUse'), citation: t('mobilize.auto.stage2.pickupsAndCitations'), decision: t('mobilize.auto.stage2.decisions') };

const legend = (items) => h('ul', { class: 'mb-legend' }, items.map(([label, swatch]) => h('li', {}, swatch, label)));
const dot = (colour, shape = 'circle') => h('i', { class: `mb-sw mb-sw-${shape}`, style: `--c:${colour}` });

/* ================================================================ pathway timeline + practice rhythm */

const W = 1200;
const LABEL = 250;
const PLOT = W - LABEL - 20;

function axis(w, top, height) {
  const x = (d) => LABEL + fracOf(w, d) * PLOT;
  const g = s('g', { class: 'mb-axis' });
  w.quarters.forEach((q, i) => { if (i % 2) g.append(s('rect', { x: x(q.start), y: top, width: Math.max(0, x(q.end) - x(q.start)), height, class: 'mb-qband' })); });
  for (const m of w.months) {
    const mx = x(m.start);
    g.append(s('line', { x1: mx, x2: mx, y1: top - 4, y2: top + height, class: m.key.endsWith('-01') ? 'mb-grid mb-grid-year' : 'mb-grid' }));
    g.append(s('text', { x: mx + 3, y: top - 6, class: 'mb-tick' }, m.label.slice(0, 1)));
    if (m.key.endsWith('-01') || m === w.months[0]) g.append(s('text', { x: mx + 3, y: top - 20, class: 'mb-year' }, m.year));
  }
  return { g, x };
}

function todayLine(x, w, today, top, height) {
  if (today < w.start || today > w.end) return null;
  return s('g', { class: 'mb-today' }, s('line', { x1: x(today), x2: x(today), y1: top - 4, y2: top + height }), s('text', { x: x(today) + 4, y: top + height - 4 }, 'Today'));
}

const diamond = (cx, cy, r) => `M${cx},${cy - r} L${cx + r},${cy} L${cx},${cy + r} L${cx - r},${cy} Z`;

function TimelineChart(ctx) {
  const tl = timeline(ctx.doc, ctx.today);
  const w = tl.window;
  const ROW = 26;
  const HEAD = 26;
  const top = 40;
  const height = tl.lanes.reduce((sum, l) => sum + HEAD + l.rows.length * ROW, 0) + 6;
  const { g, x } = axis(w, top, height);
  const svg = s('svg', { viewBox: `0 0 ${W} ${top + height + 8}`, class: 'mb-timeline', role: 'group', 'aria-label': `Pathway timeline, ${w.start} to ${w.end}` }, g);
  let y = top;
  for (const lane of tl.lanes) {
    svg.append(s('text', { x: 4, y: y + 17, class: 'mb-lane' }, lane.label), s('line', { x1: 0, x2: W, y1: y + HEAD - 2, y2: y + HEAD - 2, class: 'mb-lane-rule' }));
    y += HEAD;
    for (const r of lane.rows) {
      const cy = y + ROW / 2;
      const a = s('a', { href: `#object/${r.object.id}`, class: `mb-tl-row mb-tl-${r.object.stage}` });
      a.append(tip(`${r.object.title} · ${stageById[r.object.stage].label}`),
        s('text', { x: 14, y: cy + 4, class: 'mb-tl-label' }, clip(r.object.title, 36)),
        s('rect', { x: x(r.start), y: cy - 5, width: Math.max(4, x(r.end) - x(r.start)), height: 10, rx: 5, class: 'mb-bar' }));
      for (const rv of r.reviews) a.append(s('line', { x1: x(rv.at), x2: x(rv.at), y1: cy - 9, y2: cy + 9, class: rv.done ? 'mb-rv done' : 'mb-rv' }, tip(`${rv.done ? 'Review' : 'Next review'} · ${ctx.when(rv.at)}`)));
      for (const m of r.milestones) {
        const mx = x(m.at);
        const label = `${m.type === 'deliverable' ? t('mobilize.auto.stage2.deliverable', { x: m.size === 'major' ? t('mobilize.auto.stage2.major') : t('mobilize.auto.stage2.minor') }) : outputById[m.kind]?.label ?? t('mobilize.auto.main.output')}: ${m.title} · ${ctx.when(m.at)}${m.done ? ` ${t('mobilize.auto.stage2.done')}` : ''}`;
        a.append(m.type === 'deliverable'
          ? s('path', { d: diamond(mx, cy, m.size === 'major' ? 9 : 6), class: `mb-ms mb-ms-${m.size} ${m.done ? 'done' : ''}` }, tip(label))
          : s('circle', { cx: mx, cy, r: 4, class: `mb-ms mb-ms-out ${m.done ? 'done' : ''}` }, tip(label)));
      }
      svg.append(a);
      y += ROW;
    }
  }
  svg.append(todayLine(x, w, ctx.today, top, height));
  return { svg, tl };
}

function RhythmChart(ctx) {
  const r = rhythm(ctx.doc, ctx.today);
  const w = r.window;
  const ROW = 24;
  const top = 40;
  /** @type {any[]} */
  const rows = [...r.rows, { review: true }];
  const height = rows.length * ROW + 6;
  const { g, x } = axis(w, top, height);
  const svg = s('svg', { viewBox: `0 0 ${W} ${top + height + 8}`, class: 'mb-timeline mb-rhythm', role: 'group', 'aria-label': 'Practice rhythm' }, g);
  rows.forEach((row, i) => {
    const cy = top + i * ROW + ROW / 2;
    if (row.review) {
      svg.append(s('text', { x: 4, y: cy + 4, class: 'mb-tl-label' }, 'Object reviews'));
      for (const rv of r.reviews) svg.append(s('a', { href: `#object/${rv.object.id}` }, s('line', { x1: x(rv.at), x2: x(rv.at), y1: cy - 8, y2: cy + 8, class: rv.done ? 'mb-rv done' : 'mb-rv' }, tip(`${rv.object.title} · ${rv.done ? 'reviewed' : 'review due'} ${ctx.when(rv.at)}`))));
      return;
    }
    const held = new Set(row.item.held);
    svg.append(s('text', { x: 4, y: cy + 4, class: 'mb-tl-label' }, clip(row.item.title, 38), tip(`${row.kind?.label ?? ''} · every ${row.item.every} weeks${row.item.note ? ` · ${row.item.note}` : ''}`)));
    for (const d of row.dates) {
      const past = d < ctx.today;
      const cls = !past ? 'mb-beat' : held.has(d) ? 'mb-beat held' : 'mb-beat missed';
      svg.append(s('circle', { cx: x(d), cy, r: 4.5, class: cls }, tip(`${row.item.title} · ${ctx.when(d)} · ${!past ? 'planned' : held.has(d) ? 'held' : 'not held'}`)));
    }
  });
  svg.append(todayLine(x, w, ctx.today, top, height));
  return { svg, r };
}

export function PathwayPage(ctx) {
  const { doc } = ctx;
  if (!Object.keys(doc.objects).length) return ctx.page('pathway', EmptyState({ icon: 'calendar', title: t('mobilize.stage2.nothingToPlaceYet'), text: t('mobilize.stage2.thePathwayLaysYourKnowledge'), actions: [h('a', { class: 'btn btn-sm', href: '#objects' }, t('mobilize.main.objects'))] }));
  const w = windowOf(doc, ctx.today);
  const { svg, tl } = TimelineChart(ctx);
  const { svg: beat, r } = RhythmChart(ctx);
  const held = r.rows.reduce((a, x) => a + x.held, 0);
  const past = r.rows.reduce((a, x) => a + x.past, 0);
  return ctx.page('pathway',
    doc.settings.stage2Note && h('p', { class: 'mb-seed-note' }, icon('info', 14), doc.settings.stage2Note),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' },
        h('div', {}, h('h3', {}, w.title), h('p', { class: 'mb-note' }, t('mobilize.stage2.toFunderQuartersLanes', { date: ctx.when(w.start), date2: ctx.when(w.end), n: w.quarters.length, join: LANES.filter((l) => tl.lanes.some((x) => x.id === l.id)).map((l) => l.label.toLowerCase()).join(', ') }))),
        ctx.canEdit && h('button', { class: 'btn btn-xs', onclick: () => editWindow(ctx) }, icon('pencil', 13), t('mobilize.stage2.strategyDates'))),
      h('div', { class: 'mb-scroll' }, svg),
      legend([[t('mobilize.auto.stage2.objectFromStartToLast'), h('i', { class: 'mb-sw mb-sw-bar' })], [t('mobilize.auto.stage2.outputFilledWhenOut'), dot('#b5532a')], [t('mobilize.stage2.minorDeliverable'), dot('#16181d', 'diamond-s')], [t('mobilize.academic.majorDeliverable'), dot('#16181d', 'diamond')], [t('mobilize.auto.stage2.reviewDashedNext'), h('i', { class: 'mb-sw mb-sw-tick' })]]),
      tl.unplaced.length > 0 && h('p', { class: 'mb-note' }, `${t('mobilize.stage2.withoutADueDate', { num: ctx.n(tl.unplaced.length, 'deliverable') })} `, h('a', { href: '#deliverables' }, t('mobilize.stage2.giveThemOne')))),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' },
        h('div', {}, h('h3', {}, t('mobilize.stage2.practiceRhythm')), h('p', { class: 'mb-note' }, t('mobilize.stage2.theCommunityOfPracticeBeing'))),
        h('div', { class: 'mb-row' }, past > 0 && ctx.chip(t('mobilize.auto.stage2.ofHeldSoFar', { held, past }), { ic: 'check' }), r.quiet.length > 0 && ctx.chip(t('mobilize.auto.stage2.ahead', { x: ctx.n(r.quiet.length, 'quiet month') }), { ic: 'clock', cls: 'mb-sig-look', title: r.quiet.join(', ') }),
          ctx.canEdit && h('button', { class: 'btn btn-xs', onclick: () => editPractice(ctx, null) }, icon('plus', 13), t('mobilize.stage2.addToTheRhythm')))),
      r.rows.length ? h('div', { class: 'mb-scroll' }, beat) : h('p', { class: 'mb-note' }, t('mobilize.stage2.noRhythmYetAddA')),
      r.rows.length > 0 && legend([[t('mobilize.auto.stage2.held'), dot('#b5532a')], [t('mobilize.auto.stage2.notHeld'), h('i', { class: 'mb-sw mb-sw-missed' })], [t('mobilize.auto.model.planned'), h('i', { class: 'mb-sw mb-sw-planned' })]]),
      r.rows.length > 0 && h('ul', { class: 'mb-list mb-rhythm-list' }, r.rows.map((row) => h('li', {},
        h('span', { class: 'mb-out-icon' }, icon(row.kind?.icon ?? 'users', 14)),
        h('div', {}, h('strong', {}, row.item.title), h('p', { class: 'mb-note' }, t('mobilize.auto.stage2.every', { x: row.kind?.label, x2: ctx.n(row.item.every, 'week'), x3: ctx.staffName(row.item.ownerId) ?? t('mobilize.auto.main.noOwner'), x4: row.next ? ` ${t('mobilize.auto.stage2.next', { when: ctx.when(row.next) })}` : ` ${t('mobilize.auto.stage2.finished')}` }))),
        ctx.canEdit && lastUnheld(row, ctx.today) && h('button', { class: 'btn btn-xs', onclick: () => markHeld(ctx, row.item, lastUnheld(row, ctx.today)), title: t('mobilize.stage2.recordThatTheLastSession') }, icon('check', 13), t('mobilize.stage2.held', { date: ctx.when(lastUnheld(row, ctx.today)) })),
        ctx.canEdit && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.main.edit'), title: t('mobilize.main.edit'), onclick: () => editPractice(ctx, row.item) }, icon('pencil', 12)))))));
}

const lastUnheld = (row, today) => [...row.dates].reverse().find((d) => d < today && !row.item.held.includes(d)) ?? null;
function markHeld(ctx, item, date) {
  ctx.doc.practice[item.id] = { ...item, held: [...item.held, date].sort() };
  ctx.save(t('mobilize.auto.stage2.recorded'));
}

function editWindow(ctx) {
  const w = windowOf(ctx.doc, ctx.today);
  const months = [t('mobilize.auto.stage2.january'), t('mobilize.auto.stage2.february'), t('mobilize.auto.stage2.march'), t('mobilize.auto.stage2.april'), t('mobilize.auto.reports.may'), t('mobilize.auto.stage2.june'), t('mobilize.auto.stage2.july'), t('mobilize.auto.stage2.august'), t('mobilize.auto.stage2.september'), t('mobilize.auto.stage2.october'), t('mobilize.auto.stage2.november'), t('mobilize.auto.stage2.december')].map((label, i) => ({ id: String(i + 1), label }));
  ctx.form([
    ['title', t('mobilize.auto.stage2.name'), ctx.text(w.title)],
    ['start', t('mobilize.auto.stage2.starts'), ctx.text(w.start, { type: 'date' })],
    ['end', t('mobilize.auto.stage2.ends'), ctx.text(w.end, { type: 'date' })],
    ['fiscal', t('mobilize.auto.stage2.theFundersYearStartsIn'), ctx.pick(months, String(ctx.doc.settings.fiscalStart ?? 4)), t('mobilize.auto.stage2.quartersOnTheRollUp')],
  ], (v) => {
    if (!v('start') || !v('end') || v('end') <= v('start')) { toast(t('mobilize.stage2.theEndComesAfterThe')); return false; }
    ctx.doc.window = { title: v('title') || t('mobilize.main.twoYearStrategy'), start: v('start'), end: v('end') };
    ctx.doc.settings.fiscalStart = Number(v('fiscal')) || 4;
    ctx.save(t('mobilize.auto.academicPage.saved'));
  }, { title: t('mobilize.stage2.strategyDates'), sub: t('mobilize.stage2.theSpanThePathwayRhythm') });
}

function checkList(items, selected) {
  const box = h('div', { class: 'mb-picks' }, items.map((it) => h('label', { class: 'mb-pick' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', value: it.id, checked: selected.includes(it.id) }), it.label)));
  return Object.assign(box, { picked: () => [...box.querySelectorAll('input:checked')].map((i) => /** @type {HTMLInputElement} */ (i).value) });
}

function editPractice(ctx, p) {
  const item = p ?? migratePractice({ id: mid('pr'), start: ctx.today, every: 4, ownerId: null });
  const objs = checkList(Object.values(ctx.doc.objects).map((o) => ({ id: o.id, label: o.title })), item.objectIds);
  ctx.form([
    ['title', t('mobilize.auto.stage2.name'), ctx.text(item.title, { placeholder: t('mobilize.stage2.monthlyLearningCircle') })],
    ['kind', t('mobilize.auto.academicPage.kind'), ctx.pick(PRACTICE, item.kind)],
    ['start', t('mobilize.auto.stage2.firstSession'), ctx.text(item.start, { type: 'date' })],
    ['end', t('mobilize.auto.stage2.lastSessionOptional'), ctx.text(item.end, { type: 'date' })],
    ['every', t('mobilize.auto.stage2.everyWeeks'), ctx.text(String(item.every), { type: 'number', min: 1, max: 52 })],
    ['ownerId', t('mobilize.auto.stage2.whoKeepsItGoing'), ctx.pick(ctx.staffOptions(), item.ownerId ?? '')],
    ['note', t('mobilize.auto.stage2.note'), ctx.area(item.note, 2)],
    [null, t('mobilize.auto.stage2.knowledgeObjectsItWorksWith'), objs],
  ], (v) => {
    if (!v('title') || !v('start')) { toast(t('mobilize.stage2.giveItANameAnd')); return false; }
    ctx.doc.practice[item.id] = migratePractice({ ...item, title: v('title'), kind: v('kind'), start: v('start'), end: v('end') || null, every: Number(v('every')), ownerId: v('ownerId') || null, note: v('note'), objectIds: objs.picked() });
    ctx.save(p ? t('mobilize.auto.academicPage.saved') : t('mobilize.auto.stage2.addedToTheRhythm'));
  }, { title: p ? t('mobilize.stage2.editRhythm') : t('mobilize.stage2.addToThePracticeRhythm'), sub: t('mobilize.stage2.whatKeepsThePracticeAlive') });
}

/* ================================================================ deliverables portfolio */

const stateChip = (ctx, st) => ctx.chip(DELIVERABLE_STATES[st].label, { cls: `mb-state-${st}`, ic: st === 'done' ? 'check' : DELIVERABLE_STATES[st].tone === 'warn' ? 'warn' : 'clock' });

export function DeliverablesPage(ctx) {
  const p = portfolio(ctx.doc, ctx.today);
  const addBtn = ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => editDeliverable(ctx, null) }, icon('plus', 13), t('mobilize.stage2.newDeliverable'));
  if (!p.rows.length) return ctx.page('deliverables', EmptyState({ icon: 'fileText', title: t('mobilize.stage2.noDeliverablesYet'), text: t('mobilize.stage2.aDeliverableIsMadeFrom'), actions: [addBtn] }));
  const flagged = p.rows.filter((r) => ['late', 'blocked', 'at-risk'].includes(r.state));
  return ctx.page('deliverables',
    h('section', { class: 'mb-tiles' },
      tile(String(p.major), t('mobilize.auto.stage2.majorDeliverables'), t('mobilize.auto.stage2.carryTheStrategy')),
      tile(String(p.minor), t('mobilize.auto.stage2.minorDeliverables'), t('mobilize.auto.stage2.keepItMoving')),
      tile(String(p.states.done), t('mobilize.reports.done'), t('mobilize.auto.stage2.of', { length: p.rows.length })),
      tile(String(flagged.length), t('mobilize.auto.stage2.needALook'), flagged.length ? flagged.map((r) => DELIVERABLE_STATES[r.state].label.toLowerCase()).filter((v, i, a) => a.indexOf(v) === i).join(', ') : t('mobilize.auto.stage2.nothingLateBlockedOrAt'), flagged.length > 0)),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.portfolio')), h('p', { class: 'mb-note' }, t('mobilize.stage2.eachDeliverableTheKnowledgeBehind'))), addBtn),
      h('div', { class: 'mb-scroll' }, h('table', { class: 'mb-table' },
        h('thead', {}, h('tr', {}, [t('mobilize.auto.stage2.due'), t('mobilize.academic.deliverable'), t('mobilize.auto.stage2.knowledgeReady'), t('mobilize.auto.stage2.waitsOn'), t('mobilize.auto.main.owner'), t('mobilize.auto.stage2.state'), ''].map((tt) => h('th', {}, tt)))),
        h('tbody', {}, p.rows.map((r) => {
          const d = r.deliverable;
          return h('tr', { class: d.size === 'major' ? 'mb-major' : '' },
            h('td', { class: 'mb-nowrap' }, d.due ? ctx.when(d.due) : '–'),
            h('td', {}, h('div', { class: 'mb-row mb-tight' }, h('span', { class: `mb-size mb-size-${d.size}`, title: d.size === 'major' ? t('mobilize.academic.majorDeliverable') : t('mobilize.stage2.minorDeliverable') }, d.size === 'major' ? '◆' : '◇'), h('strong', {}, d.title)),
              h('p', { class: 'mb-note' }, outputById[d.kind]?.label ?? d.kind, d.audiences.length ? ` ${t('mobilize.auto.stage2.for', { toLowerCase: d.audiences.map(audienceLabel).join(', ').toLowerCase() })}` : '', d.note ? ` · ${d.note}` : '')),
            h('td', {}, r.objects.length ? h('div', { class: 'mb-dots' }, h('span', { class: 'mb-ready-n' }, `${r.ready}/${r.objects.length}`), r.objects.map((o) => h('a', { href: `#object/${o.id}`, class: 'mb-obj-link', title: `${o.title} · ${stageById[o.stage].label}` }, clip(o.title, 30)))) : h('span', { class: 'mb-note' }, t('mobilize.stage2.noObjects'))),
            h('td', {}, r.waiting.length ? r.waiting.map((x) => h('div', { class: r.stuck.includes(x) ? 'mb-warn' : 'mb-note' }, clip(x.title, 34), x.due ? ` (${ctx.when(x.due)})` : '')) : h('span', { class: 'mb-note' }, '–')),
            h('td', { class: 'mb-note' }, ctx.staffName(d.ownerId) ?? '–'),
            h('td', {}, stateChip(ctx, r.state)),
            h('td', {}, ctx.canEdit && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.stage2.edit', { title: d.title }), title: t('mobilize.main.edit'), onclick: () => editDeliverable(ctx, d) }, icon('pencil', 12))));
        }))))));
}

function tile(value, label, sub, warn = false) {
  return h('div', { class: `mb-tile ${warn ? 'warn' : ''}` }, h('span', { class: 'mb-tile-n' }, value), h('strong', {}, label), sub && h('span', { class: 'mb-note' }, sub));
}

function editDeliverable(ctx, d) {
  const x = d ?? migrateDeliverable({ id: mid('del'), ownerId: null });
  const objs = checkList(Object.values(ctx.doc.objects).map((o) => ({ id: o.id, label: o.title })), x.objectIds);
  const deps = checkList(Object.values(ctx.doc.deliverables).filter((o) => o.id !== x.id).map((o) => ({ id: o.id, label: o.title })), x.dependsOn);
  const auds = checkList(AUDIENCES, x.audiences);
  const drawer = ctx.form([
    ['title', t('mobilize.auto.main.title'), ctx.text(x.title, { placeholder: t('mobilize.stage2.readyForAi2027Report') })],
    ['size', t('mobilize.auto.stage2.size'), ctx.pick([{ id: 'major', label: t('mobilize.stage2.majorCarriesTheStrategy') }, { id: 'minor', label: t('mobilize.stage2.minorKeepsItMoving') }], x.size)],
    ['kind', t('mobilize.auto.stage2.whatItIs'), ctx.pick(OUTPUTS, x.kind)],
    ['due', t('mobilize.auto.stage2.due'), ctx.text(x.due, { type: 'date' })],
    ['ownerId', t('mobilize.auto.main.owner'), ctx.pick(ctx.staffOptions(), x.ownerId ?? '')],
    ['status', t('mobilize.auto.academicPage.status'), ctx.pick(Object.entries(DELIVERABLE_STATUS).map(([id, label]) => ({ id, label })), x.status)],
    ['note', t('mobilize.auto.stage2.note'), ctx.area(x.note, 2)],
    [null, t('mobilize.auto.stage2.madeFromTheseKnowledgeObjects'), objs],
    [null, t('mobilize.auto.stage2.waitsOnTheseDeliverables'), deps],
    [null, t('mobilize.auto.stage2.for2'), auds],
  ], (v) => {
    if (!v('title')) { toast(t('mobilize.main.giveItATitle')); return false; }
    const status = v('status');
    ctx.doc.deliverables[x.id] = migrateDeliverable({ ...x, title: v('title'), size: v('size'), kind: v('kind'), due: v('due') || null, ownerId: v('ownerId') || null, status, note: v('note'),
      objectIds: objs.picked(), dependsOn: deps.picked(), audiences: auds.picked(), doneAt: status === 'done' ? x.doneAt ?? ctx.today : null });
    ctx.save(d ? t('mobilize.auto.academicPage.saved') : t('mobilize.auto.stage2.deliverableAdded'));
  }, { title: d ? t('mobilize.stage2.editDeliverable') : t('mobilize.stage2.newDeliverable'), sub: t('mobilize.stage2.madeFromKnowledgeObjectsLinked'), wide: true });
  if (d && ctx.canEdit) {
    // Removing sits apart from saving.
    const drop = h('button', { class: 'btn btn-xs btn-ghost mb-danger', onclick: () => { delete ctx.doc.deliverables[x.id]; for (const o of Object.values(ctx.doc.deliverables)) o.dependsOn = o.dependsOn.filter((id) => id !== x.id); drawer.close(); ctx.save(t('mobilize.auto.academicPage.removed')); } }, icon('trash', 13), t('mobilize.stage2.removeThisDeliverable'));
    document.querySelector('dialog .mb-form')?.append(drop);
  }
}

/* ================================================================ connections: constellation, matrix, reach */

const NODE_COLOURS = { object: '#b5532a', audience: '#00879e', messenger: '#b8860b', actor: '#6b5ca5', plan: '#8a8f99', source: '#c2c6cd' };
const NODE_LABELS = { object: t('mobilize.stage2.knowledgeObject'), audience: t('mobilize.stage2.audience'), messenger: t('mobilize.auto.stage2.messenger'), actor: t('mobilize.auto.stage2.ecosystemActorReached'), plan: t('mobilize.auto.main.planItem'), source: t('mobilize.auto.main.source') };

function actorsOf(map) {
  return Object.fromEntries(Object.values(map?.actors ?? {}).map((a) => [a.id, { label: a.label, kind: a.kind, place: a.place, category: a.category }]));
}

function Constellation(ctx, c) {
  const holder = h('div', { class: 'mb-constellation', role: 'group', 'aria-label': t('mobilize.stage2.knowledgeConstellationNodesLinks', { n: c.nodes.length, n2: c.links.length }) }, h('p', { class: 'mb-note' }, t('mobilize.stage2.drawing')));
  const silent = new Set(c.gaps.silentAudiences.map((g) => `a:${g}`));
  loadD3().then((d3) => {
    const width = 760;
    const height = 600;
    const nodes = c.nodes.map((n) => ({ ...n }));
    const links = c.links.map((l) => ({ ...l }));
    const sim = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id((n) => n.id).distance((l) => (l.type === 'related' ? 90 : 60)).strength(0.5))
      .force('charge', d3.forceManyBody().strength((n) => (n.type === 'object' ? -380 : n.type === 'audience' ? -200 : -90)))
      .force('x', d3.forceX(width / 2).strength((n) => (n.type === 'object' ? 0.08 : 0.03)))
      .force('y', d3.forceY(height / 2).strength(0.06))
      .force('collide', d3.forceCollide((n) => (n.type === 'object' ? 26 : n.type === 'audience' ? 18 : 8)))
      .stop();
    for (let i = 0; i < 320; i += 1) sim.tick();
    for (const n of nodes) { n.x = Math.max(16, Math.min(width - 16, n.x)); n.y = Math.max(16, Math.min(height - 16, n.y)); }
    const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'mb-const-svg' });
    for (const l of links) svg.append(s('line', { x1: l.source.x, y1: l.source.y, x2: l.target.x, y2: l.target.y, class: `mb-edge mb-edge-${l.type}` }));
    for (const n of nodes) {
      const r = n.type === 'object' ? 9 : n.type === 'audience' ? 7 : n.type === 'plan' || n.type === 'source' ? 3.5 : 5;
      const g = s(n.type === 'object' ? 'a' : 'g', { href: n.type === 'object' ? `#object/${n.objectId}` : null, class: `mb-node mb-node-${n.type} ${silent.has(n.id) ? 'silent' : ''}` },
        tip(`${NODE_LABELS[n.type]}: ${n.label}${silent.has(n.id) ? ' · no messenger carries anything to them' : ''}`),
        s('circle', { cx: n.x, cy: n.y, r, fill: NODE_COLOURS[n.type] }),
        (n.type === 'object' || n.type === 'audience') && s('text', { x: n.x + r + 3, y: n.y + 4 }, clip(n.label, n.type === 'object' ? 26 : 22)));
      svg.append(g);
    }
    holder.replaceChildren(svg);
  }).catch(() => holder.replaceChildren(h('p', { class: 'mb-note' }, t('mobilize.stage2.theConstellationCouldNotBe'))));
  return holder;
}

function Matrix(ctx, m) {
  if (!m.rows.length) return h('p', { class: 'mb-note' }, t('mobilize.stage2.noAudiencesNamedYet'));
  return h('div', { class: 'mb-scroll' }, h('table', { class: 'mb-matrix' },
    h('thead', {}, h('tr', {}, h('th', {}, t('mobilize.stage2.audience')), m.cols.map((c) => h('th', { title: c.label }, h('span', {}, c.label))), h('th', {}, t('mobilize.stage2.out')))),
    h('tbody', {}, m.rows.map((a) => h('tr', {},
      h('th', { scope: 'row' }, a.label, m.under.includes(a.id) && h('span', { class: 'mb-flag', title: t('mobilize.stage2.namedAsAnAudienceBut') }, icon('warn', 12), t('mobilize.stage2.underServed')), m.over.includes(a.id) && h('span', { class: 'mb-flag', title: t('mobilize.stage2.moreThanAThirdOf') }, icon('info', 12), t('mobilize.stage2.mostServed'))),
      m.cols.map((c) => {
        const cell = m.cell(a.id, c.id);
        const tt = cell.n / m.max;
        return h('td', { class: cell.n ? 'on' : '', style: cell.n ? `--t:${Math.round(16 + tt * 44)}%` : null, title: cell.n ? t('mobilize.auto.stage2.out', { label: a.label, label2: c.label, x: ctx.n(cell.n, 'output'), out: cell.out }) : t('mobilize.auto.stage2.none', { label: a.label, label2: c.label }) }, cell.n ? `${cell.out}/${cell.n}` : '');
      }),
      h('td', { class: 'mb-total' }, String(m.totals[a.id].out)))))));
}

function ReachMap(ctx, actors, reach) {
  const size = 520;
  const c = size / 2;
  const R = c - 20;
  // Micro sits in the middle, macro on the outside; the middle keeps some room so micro actors don't pile up.
  const radius = (depth) => R * (0.14 + 0.86 * (1 - depth));
  const key = new Set(ctx.doc.settings.keyActors ?? []);
  const svg = s('svg', { viewBox: `0 0 ${size} ${size}`, class: 'mb-reach-svg', role: 'img', 'aria-label': `Ecosystem reach: ${reach.reached} of ${reach.total} actors reached` });
  [[t('mobilize.auto.stage2.macro'), 0], [t('mobilize.auto.stage2.meso'), 0.33], [t('mobilize.auto.stage2.micro'), 0.67]].forEach(([label, d]) => svg.append(s('circle', { cx: c, cy: c, r: radius(Number(d)), class: 'mb-ring' }), s('text', { x: c, y: c - radius(Number(d)) + 13, class: 'mb-ring-label' }, String(label))));
  const placed = [];
  const pts = reach.rows.filter((r) => r.actor?.place).map((row) => {
    const a = row.actor;
    const rad = radius(a.place.depth ?? 0.5);
    const ang = (a.place.spread ?? 0) * Math.PI - Math.PI / 2;
    return { row, a, x: c + rad * Math.cos(ang), y: c + rad * Math.sin(ang), hit: row.objects.length };
  }).sort((p, q) => q.hit - p.hit);
  for (const p of pts) {
    const { row, a, x, y, hit } = p;
    const r = hit ? 5 + hit * 2 : 4;
    const labelled = hit || key.has(row.id);
    let ly = y + 4;
    const label = clip(a.label.split(/[:(]/)[0].trim(), 22);
    const lx = x + r + 3;
    const wdt = label.length * 5.6;
    // Nudge a label down or up until it clears the ones already placed.
    if (labelled) {
      for (const dy of [0, 12, -12, 24, -24, 36]) {
        const ty = y + 4 + dy;
        if (!placed.some((b) => lx < b.x + b.w && lx + wdt > b.x && Math.abs(ty - b.y) < 11)) { ly = ty; break; }
      }
      placed.push({ x: lx, y: ly, w: wdt });
    }
    svg.append(s('g', { class: `mb-reach-pt ${hit ? 'hit' : ''} ${key.has(row.id) && !hit ? 'gap' : ''}` },
      tip(`${a.label}${hit ? ` · reached by ${row.objects.map((o) => o.title).join('; ')}` : key.has(row.id) ? ' · a key actor nothing has reached yet' : ' · not reached'}`),
      s('circle', { cx: x, cy: y, r }),
      labelled && s('text', { x: lx, y: ly }, label)));
  }
  return svg;
}

export function ConnectionsPage(ctx) {
  const actors = actorsOf(ctx.map);
  const c = constellation(ctx.doc, { staffName: ctx.staffName, actors, keyActors: ctx.doc.settings.keyActors ?? [], planTitle: ctx.planTitle, sourceTitle: ctx.sourceTitle });
  const m = matrix(ctx.doc);
  const reach = reachOf(ctx.doc, actors);
  return ctx.page('connections',
    h('div', { class: 'mb-two mb-two-wide' },
      h('section', { class: 'mb-panel' },
        h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.knowledgeConstellation')), h('p', { class: 'mb-note' }, t('mobilize.stage2.objectsWithTheirAudiencesMessengers')))),
        Constellation(ctx, c),
        legend(Object.entries(NODE_LABELS).map(([k, label]) => [label, dot(NODE_COLOURS[k])]))),
      h('div', { class: 'mb-stack' },
        ctx.Panel(t('mobilize.auto.stage2.gaps'), t('mobilize.auto.stage2.whereTheWebIsThin'),
          h('h4', { class: 'mb-sub' }, t('mobilize.stage2.audiencesNoMessengerCarriesTo')),
          c.gaps.unheard.length ? h('ul', { class: 'mb-list' }, c.gaps.unheard.slice(0, 8).map((g) => h('li', {}, icon('warn', 13), h('div', {}, h('strong', {}, g.audience.who || audienceLabel(g.audience.group)), h('p', { class: 'mb-note' }, t('mobilize.stage2.in'), h('a', { href: `#object/${g.object.id}` }, g.object.title)))))) : h('p', { class: 'mb-note' }, t('mobilize.stage2.everyAudienceHasAMessenger')),
          c.gaps.unheard.length > 8 && h('p', { class: 'mb-note' }, t('mobilize.stage2.andMore', { num: String(c.gaps.unheard.length - 8) })),
          h('h4', { class: 'mb-sub' }, t('mobilize.stage2.keyActorsNothingHasReached')),
          ctx.map ? (c.gaps.unreached.length ? h('ul', { class: 'mb-chips' }, c.gaps.unreached.map((g) => h('li', {}, ctx.chip(g.label.split(/[:(]/)[0].trim(), { ic: 'target' })))) : h('p', { class: 'mb-note' }, t('mobilize.stage2.everyKeyActorHasBeen'))) : h('p', { class: 'mb-note' }, t('mobilize.stage2.linkAnEcosystemMapTo'))),
        ctx.Panel(t('mobilize.auto.stage2.inRhizome'), null, h('p', { class: 'mb-note' }, t('mobilize.stage2.theConstellationHasTheRhizome'))))),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.audienceOutput')), h('p', { class: 'mb-note' }, t('mobilize.stage2.whoIsReachedByWhich')))),
      Matrix(ctx, m)),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.ecosystemReach')), h('p', { class: 'mb-note' }, ctx.map ? `On “${ctx.map.name ?? t('mobilize.auto.stage2.theEcosystemMap')}”: ${reach.reached} of ${reach.total} actors reached. Bigger dots were reached by more objects; red rings are key actors not reached yet.` : t('mobilize.stage2.noEcosystemMapIsLinked'))),
        ctx.map && linkTo('mapper') && h('a', { class: 'btn btn-xs btn-outline', href: linkTo('mapper') }, icon('mapper', 13), t('mobilize.stage2.openTheMap'))),
      ctx.map ? h('div', { class: 'mb-two' }, h('div', { class: 'mb-reach' }, ReachMap(ctx, actors, reach)),
        h('ul', { class: 'mb-list' }, reach.rows.filter((r) => r.objects.length).sort((a, b) => b.objects.length - a.objects.length).map((r) => h('li', {}, h('span', { class: 'mb-reach-n' }, String(r.objects.length)), h('div', {}, h('strong', {}, r.actor?.label ?? r.id), h('p', { class: 'mb-note' }, r.objects.map((o, i) => [i ? ' · ' : '', h('a', { href: `#object/${o.id}` }, o.title)]))))))) : null));
}

/* ================================================================ uptake dashboard + impact pathways */

function QuarterBars(ctx, rep) {
  const qs = rep.quarters;
  if (!qs.length) return h('p', { class: 'mb-note' }, t('mobilize.stage2.theStrategyHasntStartedYet'));
  const width = 640;
  const height = 220;
  const left = 34;
  const bottom = 34;
  const max = Math.max(1, ...qs.map((q) => q.total));
  const bw = Math.min(70, (width - left - 10) / qs.length - 14);
  const y = (v) => height - bottom - (v / max) * (height - bottom - 14);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'mb-bars', role: 'img', 'aria-label': 'What came back each quarter, by kind' });
  for (let v = 0; v <= max; v += Math.max(1, Math.ceil(max / 4))) svg.append(s('line', { x1: left, x2: width, y1: y(v), y2: y(v), class: 'mb-grid' }), s('text', { x: left - 6, y: y(v) + 4, class: 'mb-tick', 'text-anchor': 'end' }, String(v)));
  qs.forEach((q, i) => {
    const x = left + 10 + i * (bw + 14);
    let base = 0;
    for (const k of Object.keys(KIND_COLOURS)) {
      const v = q.kinds[k];
      if (!v) continue;
      const y0 = y(base);
      const y1 = y(base + v);
      svg.append(s('rect', { x, y: y1 + 1, width: bw, height: Math.max(0, y0 - y1 - 2), rx: 3, fill: KIND_COLOURS[k] }, tip(`${q.label}: ${v} ${KIND_LABELS[k].toLowerCase()}`)));
      base += v;
    }
    svg.append(s('text', { x: x + bw / 2, y: height - bottom + 16, class: 'mb-tick', 'text-anchor': 'middle' }, q.label));
    if (q.total) svg.append(s('text', { x: x + bw / 2, y: y(q.total) - 5, class: 'mb-bar-total', 'text-anchor': 'middle' }, String(q.total)));
  });
  return svg;
}

function HBars(rows, max) {
  return h('ul', { class: 'mb-hbars' }, rows.map((r) => h('li', { title: r.title ?? null }, h('span', { class: 'mb-hb-label' }, r.label), h('span', { class: 'mb-hb-track' }, h('i', { style: `width:${max ? Math.round((r.n / max) * 100) : 0}%` })), h('span', { class: 'mb-hb-n' }, String(r.n)))));
}

export function UptakePage(ctx) {
  const rep = uptakeReport(ctx.doc, ctx.today);
  const l34 = rep.levels.filter((l) => l.n >= 3).reduce((a, l) => a + l.count, 0);
  const objs = Object.values(ctx.doc.objects).filter((o) => o.stage !== 'retired');
  return ctx.page('uptake',
    h('section', { class: 'mb-tiles' },
      tile(String(rep.total), t('mobilize.auto.stage2.thingsCameBack'), t('mobilize.auto.stage2.since', { when: ctx.when(rep.window.start) })),
      tile(rep.reach.toLocaleString(locale()), t('mobilize.auto.stage2.counted'), t('mobilize.auto.stage2.viewsPlaysResponses')),
      tile(String(rep.stories), t('mobilize.auto.stage2.storiesOfUse'), t('mobilize.auto.stage2.whatPeopleDidDifferently')),
      tile(String(l34), t('mobilize.auto.stage2.behaviourAndResults'), t('mobilize.auto.stage2.kirkpatrickLevels3And4'))),
    h('div', { class: 'mb-two' },
      h('section', { class: 'mb-panel' },
        h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.whatCameBackByQuarter')), h('p', { class: 'mb-note' }, t('mobilize.stage2.funderQuartersTheYearStarts', { value: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][(rep.fiscal - 1) % 12] })))),
        QuarterBars(ctx, rep),
        legend(Object.entries(KIND_LABELS).map(([k, label]) => [label, dot(KIND_COLOURS[k], 'square')]))),
      h('div', { class: 'mb-stack' },
        ctx.Panel(t('mobilize.auto.stage2.kirkpatrickLevels'), t('mobilize.auto.stage2.readFromWhatComesBack'),
          HBars(rep.levels.map((l) => ({ label: `${l.n} · ${l.label}`, n: l.count, title: l.about })), Math.max(1, ...rep.levels.map((l) => l.count))),
          rep.unknownLevel > 0 && h('p', { class: 'mb-note' }, t('mobilize.stage2.notCountedAsALevel', { num: ctx.n(rep.unknownLevel, 'pickup or citation', 'pickups and citations') }))),
        ctx.Panel(t('mobilize.auto.stage2.byAudience'), null, rep.byAudience.length ? HBars(rep.byAudience.map((b) => ({ label: b.audience.label, n: b.n })), Math.max(...rep.byAudience.map((b) => b.n))) : h('p', { class: 'mb-note' }, t('mobilize.stage2.nothingTiedToAnAudience'))),
        ctx.Panel(t('mobilize.auto.stage2.signals'), t('mobilize.auto.stage2.objectsThatAreOut'), h('div', { class: 'mb-row' }, Object.entries(rep.signals).map(([k, v]) => ctx.chip(`${SIGNALS[k].label} · ${v}`, { ic: SIGNALS[k].icon, cls: `mb-sig-${k}` })))))),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.stage2.impactPathways')), h('p', { class: 'mb-note' }, t('mobilize.stage2.howFarEachObjectHas')))),
      h('div', { class: 'mb-scroll' }, h('table', { class: 'mb-table mb-pathways' },
        h('thead', {}, h('tr', {}, h('th', {}, t('mobilize.stage2.knowledgeObject')), PATHWAY.map((p) => h('th', { title: p.about }, p.label)))),
        h('tbody', {}, objs.map((o) => {
          const pw = pathwayOf(o);
          return h('tr', {}, h('td', {}, h('a', { href: `#object/${o.id}` }, o.title), h('p', { class: 'mb-note' }, stageById[o.stage].label)),
            pw.steps.map((st, i) => h('td', { class: `mb-step ${st.reached ? 'on' : ''} ${i < pw.far && !st.reached ? 'skip' : ''}`, title: `${st.label}: ${st.reached ? `${st.n} ${st.n === 1 ? 'sign' : 'signs'}` : t('mobilize.auto.stage2.notYet')}` }, h('i', {}, st.reached ? String(st.n) : ''))));
        }))))));
}

/* ================================================================ stories wall */

export function StoriesPage(ctx, arg) {
  const [aud = '', lvl = '', msc = ''] = (arg || '').split('/');
  const list = storiesOf(ctx.doc, { audience: aud || null, level: lvl || null, msc: msc === 'msc' });
  const go = (a, l, m) => { location.hash = `#stories/${a}/${l}/${m}`; };
  const used = [...new Set(storiesOf(ctx.doc).flatMap((x) => x.audiences))];
  return ctx.page('stories',
    h('div', { class: 'mb-row mb-filters' },
      h('label', { class: 'mb-row mb-tight' }, h('span', { class: 'mb-note' }, t('mobilize.stage2.audience')), h('select', { class: 'select select-xs', onchange: (e) => go(e.target.value, lvl, msc) }, h('option', { value: '' }, t('mobilize.stage2.everyone')), AUDIENCES.filter((a) => used.includes(a.id)).map((a) => h('option', { value: a.id, selected: a.id === aud }, a.label)))),
      h('label', { class: 'mb-row mb-tight' }, h('span', { class: 'mb-note' }, t('mobilize.stage2.level')), h('select', { class: 'select select-xs', onchange: (e) => go(aud, e.target.value, msc) }, h('option', { value: '' }, t('mobilize.stage2.any')), LEVELS.filter((l) => l.n >= 2).map((l) => h('option', { value: l.id, selected: l.id === lvl }, `${l.n} · ${l.label}`)))),
      h('label', { class: 'mb-row mb-tight' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: msc === 'msc', onchange: (e) => go(aud, lvl, e.target.checked ? 'msc' : '') }), h('span', { class: 'mb-note' }, t('mobilize.stage2.mostSignificantChangePicksOnly'))),
      h('span', { class: 'mb-note mb-push' }, ctx.n(list.length, 'story', 'stories'))),
    list.length ? h('div', { class: 'mb-wall' }, list.map((st) => StoryCard(ctx, st))) : EmptyState({ icon: 'quotes', title: t('mobilize.stage2.noStoriesHereYet'), text: t('mobilize.stage2.storiesOfUseAreLogged') }));
}

function StoryCard(ctx, st) {
  const { object: o, uptake: u } = st;
  const lvl = LEVELS.find((l) => l.id === st.level);
  const text = (u.text ?? '').replace(/^Example:\s*/, '');
  return h('article', { class: `mb-story ${u.msc ? 'msc' : ''}` },
    h('header', { class: 'mb-row mb-tight' },
      lvl && ctx.chip(`${lvl.n} · ${lvl.label}`, { title: lvl.about }),
      st.example && ctx.chip(t('mobilize.auto.stage2.example'), { title: t('mobilize.stage2.illustrativeReplaceWithWhatReally'), cls: 'mb-example' }),
      u.msc && ctx.chip(t('mobilize.auto.stage2.mostSignificantChange'), { ic: 'star', cls: 'mb-msc' }),
      ctx.canEdit && h('button', { class: 'btn btn-ghost btn-xs btn-square mb-push', 'aria-label': u.msc ? t('mobilize.auto.stage2.unpickAsMostSignificantChange') : t('mobilize.auto.stage2.pickAsMostSignificantChange'), title: u.msc ? t('mobilize.stage2.unpick') : t('mobilize.stage2.pickAsAMostSignificant'), onclick: () => {
        const ob = ctx.doc.objects[o.id];
        ob.uptake = ob.uptake.map((x) => (x.id === u.id ? { ...x, msc: !x.msc } : x));
        ctx.save(u.msc ? t('mobilize.auto.stage2.unpicked') : t('mobilize.auto.stage2.picked'));
      } }, icon('star', 13))),
    h('blockquote', {}, text),
    h('footer', {}, h('a', { href: `#object/${o.id}` }, o.title), h('span', { class: 'mb-note' }, ` · ${ctx.when(u.at)}${st.audiences.length ? ` · ${st.audiences.map(audienceLabel).join(', ')}` : ''}`)));
}

/* ================================================================ quarterly roll-up */

export function RollupPage(ctx, arg) {
  const w = windowOf(ctx.doc, ctx.today);
  const started = w.quarters.filter((q) => q.start <= ctx.today);
  const current = started[started.length - 1] ?? w.quarters[0];
  const key = w.quarters.some((q) => q.key === arg) ? arg : current.key;
  const r = rollup(ctx.doc, key, ctx.today);
  const md = rollupMarkdown(r, { org: ctx.org.name, staffName: ctx.staffName });
  const download = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([md], { type: 'text/markdown' })), download: `kmb-${r.quarter.key}.md` });
    document.body.append(a); a.click(); a.remove();
  };
  const sec = (title, items, empty) => h('section', { class: 'mb-roll-sec' }, h('h3', {}, title), items.length ? h('ul', {}, items) : h('p', { class: 'mb-note' }, empty));
  return ctx.page('rollup',
    h('div', { class: 'mb-row mb-filters' },
      h('label', { class: 'mb-row mb-tight' }, h('span', { class: 'mb-note' }, t('mobilize.stage2.quarter')), h('select', { class: 'select select-xs', onchange: (e) => { location.hash = `#rollup/${e.target.value}`; } }, w.quarters.map((q) => h('option', { value: q.key, selected: q.key === key }, `${q.label} · ${q.span}${q.start > ctx.today ? ` ${t('mobilize.auto.stage2.ahead2')}` : ''}`)))),
      h('div', { class: 'mb-row mb-push' },
        h('button', { class: 'btn btn-xs', onclick: () => navigator.clipboard?.writeText(md).then(() => toast(t('mobilize.stage2.copiedAsMarkdown')), () => toast(t('mobilize.academicPage.couldntCopy'))) }, icon('copy', 13), t('mobilize.stage2.copyAsMarkdown')),
        h('button', { class: 'btn btn-xs', onclick: download }, icon('download', 13), t('mobilize.stage2.downloadMd')),
        linkTo('plandoc') && h('a', { class: 'btn btn-xs btn-primary', href: linkTo('plandoc', `#knowledge:${key}`), title: t('mobilize.stage2.aDesignedFunderPackIn') }, icon('brush', 13), t('mobilize.stage2.makeAFunderPack')))),
    h('article', { class: 'mb-panel mb-rollup' },
      h('header', {}, h('p', { class: 'mb-kind' }, t('mobilize.stage2.funderPack')), h('h2', {}, t('mobilize.stage2.knowledgeMobilization', { label: r.quarter.label })), h('p', { class: 'mb-note' }, `${ctx.org.name} · ${r.quarter.span}`)),
      h('div', { class: 'mb-roll-stats' }, [[r.shared.length, t('mobilize.auto.stage2.outputsShared')], [r.audiences.length, 'audiences'], [r.heard.length, t('mobilize.auto.stage2.thingsCameBack2')], [r.changed.length, t('mobilize.auto.stage2.signsOfChange')], [r.proposals.length, t('mobilize.auto.stage2.planProposals')]].map(([v, l]) => h('div', {}, h('strong', {}, String(v)), h('span', {}, String(l))))),
      sec(t('mobilize.auto.stage2.whatWeSharedAndWith'), r.shared.map((x) => h('li', {}, h('strong', {}, x.output.title || outputById[x.output.kind]?.label), ` ${t('mobilize.auto.stage2.from', { x: outputById[x.output.kind]?.label ?? '' })} `, h('a', { href: `#object/${x.object.id}` }, x.object.title), x.audiences.length ? t('mobilize.auto.reports.for', { toLowerCase: x.audiences.map(audienceLabel).join(', ').toLowerCase() }) : '')), t('mobilize.auto.reports.nothingWentOutThisQuarter')),
      sec(t('mobilize.auto.main.whatCameBack'), r.heard.map((x) => h('li', {}, x.uptake.text, x.uptake.n ? ` (${x.uptake.n.toLocaleString(locale())})` : '', h('span', { class: 'mb-note' }, ` · ${x.object.title}`))), t('mobilize.auto.stage2.nothingCameBackThisQuarter')),
      sec(t('mobilize.auto.stage2.whatChanged'), r.changed.map((x) => h('li', {}, h('strong', {}, `${LEVELS.find((l) => l.id === x.level)?.label}: `), x.uptake.text)), t('mobilize.auto.stage2.noBehaviourOrResultsSignals')),
      sec(t('mobilize.auto.stage2.whatThePlanLearned'), [...r.proposals.map((p) => h('li', { class: 'mb-plan-change' }, p.review.planChange, h('span', { class: 'mb-note' }, ` ${t('mobilize.stage2.from', { title: p.object.title })}`))), ...r.reviews.filter((x) => x.review.loop !== 'double').map((p) => h('li', {}, t('mobilize.stage2.reviewOf', { title: p.object.title, change: p.review.change })))], t('mobilize.auto.stage2.noReviewsThisQuarter')),
      sec(t('mobilize.main.deliverables'), [...r.done.map((d) => h('li', {}, icon('check', 13), ` ${t('mobilize.auto.reports.done', { title: d.title, x: d.size === 'major' ? ` ${t('mobilize.auto.reports.major')}` : '' })}`)), ...r.upcoming.map((d) => h('li', {}, icon('clock', 13), ` ${t('mobilize.auto.stage2.due2', { when: ctx.when(d.due), title: d.title, x: d.size === 'major' ? ` ${t('mobilize.auto.reports.major')}` : '', x2: ctx.staffName(d.ownerId) ? `, ${ctx.staffName(d.ownerId)}` : '' })}`))], t('mobilize.auto.stage2.noneDoneThisQuarterOr', { label: r.next.label })),
      r.calls.length > 0 && sec(t('mobilize.academicPage.academicStream'), r.calls.map((c) => h('li', {}, h('a', { href: `#call/${c.id}` }, c.title), h('span', { class: 'mb-note' }, ` · ${callStatusById[c.status]?.label ?? c.status}${c.host ? ` · ${c.host}` : ''}`))), ''),
      h('p', { class: 'mb-note' }, t('mobilize.stage2.anythingMarkedExampleIsIllustrative'))));
}
