import { h } from '../ui/dom.js';
import { svg } from '../core/svg.js';
import { measureIndex, descendants, TASK_STATUSES, statusAt } from '../platform/strategy.js';
import { valueAt, pointsUntil, seriesOf, calcMeasure, dataMonths } from '../platform/data.js';
import { monthLabel, addDays, short, today } from '../strategy/dates.js';
import { RoadSvg, lightFor, LIGHT_COLOR } from '../strategy/Road.js';
import { taskSummary } from '../platform/strategy.js';
import { t, locale } from '../i18n/index.js';

/**
 * Dashboard widgets. Each renders for one moment in time (`ctx.asOf`), so
 * the timeline player can step a whole dashboard through the months.
 *
 *   renderWidget(widget, { strategy, data, asOf, months }) → <figure>
 *
 * Charts follow a few fixed rules: one series per chart in one colour,
 * 2px lines with a 10% area wash, columns no wider than 24px with rounded
 * tops, hairline solid gridlines, text in ink colours (never the series
 * colour), a hover tooltip, and a table view for every chart.
 */
export function renderWidget(w, ctx) {
  const render = RENDERERS[w.type];
  if (!render) return h('figure', { class: 'widget' }, h('p', { class: 'muted' }, t('dashboards.widgets.unknownWidget', { type: w.type })));
  return render(w, ctx);
}

const fmt = (v, unit = '') => {
  if (v == null) return '—';
  if (unit.startsWith('%')) return `${(+v).toFixed(v % 1 ? 1 : 0)}%`;
  if (Math.abs(v) >= 10000) return `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}K`;
  return Number(v).toLocaleString(locale());
};
const unitText = (unit = '') => (unit.startsWith('%') ? '' : unit);
const monthShort = (d) => monthLabel(d).replace(/ (\d\d)(\d\d)$/, ' ’$2');

/** A strategy measure, or a calculated one (Program data → calculated measures). */
function lookup(id, ctx) {
  const calc = ctx.data.calcs?.[id];
  const m = measureIndex(ctx.strategy)[id] ?? (calc && calcMeasure(calc));
  return { m, series: m && seriesOf(id, ctx.data) };
}
const measureOf = (w, ctx) => lookup(w.measureId, ctx);

function figure(w, cls, title, body, table) {
  const tableId = `${w.id}-table`;
  const fig = h('figure', { class: `widget ${cls} size-${w.size ?? 'wide'}` },
    h('figcaption', {},
      h('span', { class: 'widget-title' }, title),
      table && h('button', { class: 'link-button', 'aria-controls': tableId, 'aria-expanded': 'false', onclick: (e) => {
        const tx = fig.querySelector(`#${CSS.escape(tableId)}`);
        tx.hidden = !tx.hidden;
        e.currentTarget.setAttribute('aria-expanded', String(!tx.hidden));
        e.currentTarget.textContent = tx.hidden ? t('dashboards.auto.widgets.table') : t('dashboards.auto.widgets.chartOnly');
      } }, t('dashboards.auto.widgets.table'))),
    body,
    table && h('div', { id: tableId, hidden: true, class: 'widget-table' }, table),
  );
  return fig;
}

function dataTable(points, unit) {
  return h('table', { class: 'list compact' },
    h('thead', {}, h('tr', {}, h('th', {}, t('dashboards.auto.dataGrid.month')), h('th', {}, t('dashboards.auto.widgets.value', { x: unit ? ` (${unit})` : '' })))),
    h('tbody', {}, points.map((p) => h('tr', {}, h('td', {}, monthLabel(p.date)), h('td', {}, fmt(p.value, unit))))));
}

const missing = (w, what) => h('figure', { class: `widget size-${w.size}` }, h('p', { class: 'muted' }, t('dashboards.auto.widgets.chooseAForThisWidget', { what })));

// ---------------------------------------------------------------- KPI
function kpi(w, ctx) {
  const { m, series } = measureOf(w, ctx);
  if (!m) return missing(w, 'measure');
  const now = valueAt(series, ctx.asOf);
  const before = now && valueAt(series, addDays(now.date, -365));
  const target = parseFloat(m.target);
  const share = now && target ? Math.min(1, now.value / target) : null;
  const change = now && before && before.date !== now.date ? now.value - before.value : null;
  return figure(w, 'kpi', w.title ?? m.name,
    h('div', { class: 'kpi-body' },
      h('div', { class: 'kpi-value' }, fmt(now?.value, m.unit), h('span', { class: 'kpi-unit' }, unitText(m.unit))),
      h('div', { class: 'kpi-meta' }, now ? t('dashboards.auto.widgets.in', { monthLabel: monthLabel(now.date) }) : t('dashboards.auto.widgets.noDataYetForThis')),
      share != null && h('div', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(target), 'aria-valuenow': String(now.value), 'aria-label': t('dashboards.auto.widgets.towardTarget', { name: m.name }) },
        h('div', { class: 'meter-fill', style: `width:${(share * 100).toFixed(1)}%` })),
      h('div', { class: 'kpi-meta' },
        target ? t('dashboards.auto.widgets.ofTheTarget', { round: Math.round((share ?? 0) * 100), fmt: fmt(target, m.unit) }) : '',
        change != null ? ` ${t('dashboards.auto.widgets.onAYearEarlier', { x: change >= 0 ? '▲' : '▼', fmt: fmt(Math.abs(change), m.unit) })}` : ''),
    ));
}

// ---------------------------------------------------------------- line and bar
const W = 640;
const H = 240;
const PAD = { l: 48, r: 56, t: 16, b: 30 };

function frame(ctx, m, series, inset = 0) {
  const months = ctx.months.length ? ctx.months : series.points.map((p) => p.date);
  const all = series.points.map((p) => p.value);
  const target = parseFloat(m.target);
  const top = niceMax(Math.max(...all, Number.isFinite(target) && target < Math.max(...all) * 3 ? target : 0));
  const x = (d) => PAD.l + inset + (months.indexOf(d) / Math.max(1, months.length - 1)) * (W - PAD.l - PAD.r - 2 * inset);
  const y = (v) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  for (const tx of ticks(top)) {
    svg('line', { class: 'grid', x1: PAD.l, x2: W - PAD.r, y1: y(tx), y2: y(tx) }, chart);
    svg('text', { class: 'axis', x: PAD.l - 8, y: y(tx) + 4, 'text-anchor': 'end' }, chart).textContent = fmt(tx, m.unit);
  }
  months.forEach((d, i) => {
    if (i % Math.ceil(months.length / 6) && i !== months.length - 1) return;
    svg('text', { class: 'axis', x: x(d), y: H - 8, 'text-anchor': 'middle' }, chart).textContent = monthShort(d);
  });
  // Target as a reference line, only when it sits within the chart.
  if (Number.isFinite(target) && target <= top) {
    svg('line', { class: 'target', x1: PAD.l, x2: W - PAD.r, y1: y(target), y2: y(target) }, chart);
    svg('text', { class: 'axis target-label', x: PAD.l + 4, y: y(target) - 5 }, chart).textContent = t('dashboards.auto.widgets.target', { fmt: fmt(target, m.unit) });
  }
  return { chart, x, y, months };
}

function line(w, ctx) {
  const { m, series } = measureOf(w, ctx);
  if (!m || !series) return missing(w, 'measure');
  const { chart, x, y } = frame(ctx, m, series);
  const shown = pointsUntil(series, ctx.asOf);
  if (shown.length) {
    const d = shown.map((p, i) => `${i ? 'L' : 'M'} ${x(p.date)} ${y(p.value)}`).join(' ');
    svg('path', { class: 'area', d: `${d} L ${x(shown.at(-1).date)} ${y(0)} L ${x(shown[0].date)} ${y(0)} Z` }, chart);
    svg('path', { class: 'line', d }, chart);
    const last = shown.at(-1);
    svg('circle', { class: 'end-dot', cx: x(last.date), cy: y(last.value), r: 4.5 }, chart);
    svg('text', { class: 'end-label', x: x(last.date) + 9, y: y(last.value) - 8 }, chart).textContent = fmt(last.value, m.unit);
  }
  chart.setAttribute('aria-label', summary(m, shown));
  const wrap = h('div', { class: 'chart-wrap' }, chart);
  hover(wrap, chart, shown, x, y, m);
  return figure(w, 'line-widget', w.title ?? m.name, wrap, dataTable(shown, m.unit));
}

function bar(w, ctx) {
  const { m, series } = measureOf(w, ctx);
  if (!m || !series) return missing(w, 'measure');
  const { chart, x, y, months } = frame(ctx, m, series, 14);
  const shown = pointsUntil(series, ctx.asOf);
  const slot = (W - PAD.l - PAD.r - 28) / Math.max(1, months.length - 1);
  const bw = Math.min(24, slot - 2);
  for (const p of shown) {
    const cx = x(p.date);
    const top = y(p.value);
    const base = y(0);
    const r = Math.min(4, (base - top) / 2);
    svg('path', {
      class: 'column',
      d: `M ${cx - bw / 2} ${base} V ${top + r} Q ${cx - bw / 2} ${top} ${cx - bw / 2 + r} ${top} H ${cx + bw / 2 - r} Q ${cx + bw / 2} ${top} ${cx + bw / 2} ${top + r} V ${base} Z`,
    }, chart);
  }
  if (shown.length) {
    const last = shown.at(-1);
    svg('text', { class: 'end-label', x: x(last.date), y: y(last.value) - 6, 'text-anchor': 'middle' }, chart).textContent = fmt(last.value, m.unit);
  }
  chart.setAttribute('aria-label', summary(m, shown));
  const wrap = h('div', { class: 'chart-wrap' }, chart);
  hover(wrap, chart, shown, x, y, m);
  return figure(w, 'bar-widget', w.title ?? m.name, wrap, dataTable(shown, m.unit));
}

/** Crosshair and tooltip that follow the nearest month. */
function hover(wrap, chart, points, x, y, m) {
  if (!points.length) return;
  const cross = svg('line', { class: 'crosshair', y1: PAD.t, y2: H - PAD.b, visibility: 'hidden' }, chart);
  const dot = svg('circle', { class: 'hover-dot', r: 5, visibility: 'hidden' }, chart);
  const tip = h('div', { class: 'chart-tip', hidden: true, role: 'status' });
  wrap.append(tip);
  const hit = svg('rect', { x: PAD.l - 10, y: 0, width: W - PAD.l - PAD.r + 20, height: H, fill: 'transparent' }, chart);
  hit.addEventListener('pointermove', (e) => {
    const box = chart.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const p = points.reduce((best, q) => (Math.abs(x(q.date) - vx) < Math.abs(x(best.date) - vx) ? q : best), points[0]);
    for (const el of [cross, dot]) el.setAttribute('visibility', 'visible');
    cross.setAttribute('x1', x(p.date));
    cross.setAttribute('x2', x(p.date));
    dot.setAttribute('cx', x(p.date));
    dot.setAttribute('cy', y(p.value));
    tip.hidden = false;
    tip.textContent = `${monthLabel(p.date)}: ${fmt(p.value, m.unit)} ${unitText(m.unit)}`;
    tip.style.left = `${(x(p.date) / W) * 100}%`;
    tip.style.top = `${(y(p.value) / H) * 100}%`;
  });
  hit.addEventListener('pointerleave', () => {
    for (const el of [cross, dot]) el.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
}

function summary(m, shown) {
  if (!shown.length) return t('dashboards.auto.widgets.noDataYet', { name: m.name });
  const a = shown[0];
  const b = shown.at(-1);
  return t('dashboards.auto.widgets.fromInToIn', { name: m.name, fmt: fmt(a.value, m.unit), monthLabel: monthLabel(a.date), fmt2: fmt(b.value, m.unit), monthLabel2: monthLabel(b.date), x: m.target ? t('dashboards.auto.widgets.target2', { fmt: fmt(+m.target, m.unit) }) : '' });
}

function niceMax(v) {
  if (!v) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v * 1.05) ?? v;
}
const ticks = (top) => [0, 0.25, 0.5, 0.75, 1].map((k) => +(top * k).toPrecision(3));

// ---------------------------------------------------------------- progress
function progress(w, ctx) {
  const node = ctx.strategy.nodes[w.nodeId];
  if (!node) return missing(w, t('dashboards.auto.widgets.strategyItem'));
  const tasks = descendants(ctx.strategy, node.id).filter((n) => n.type === 'task');
  const counts = Object.fromEntries(TASK_STATUSES.map((s) => [s.id, 0]));
  // Status at the end of the player's month; with no player, as things stand today.
  const dated = /^\d{4}-\d\d-\d\d$/.test(ctx.asOf);
  for (const tx of tasks) counts[statusAt(tx, dated ? addDays(ctx.asOf, 30) : '9999-12-31')]++;
  const total = tasks.length || 1;
  const bar = h('div', { class: 'stack', role: 'img', 'aria-label': TASK_STATUSES.map((s) => `${counts[s.id]} ${s.label.toLowerCase()}`).join(', ') },
    TASK_STATUSES.filter((s) => counts[s.id]).map((s) =>
      h('div', { class: 'stack-seg', style: `flex:${counts[s.id] / total};background:${s.color}`, title: `${s.label}: ${counts[s.id]}` })));
  return figure(w, 'progress-widget', w.title ?? t('dashboards.auto.widgets.workOn', { title: node.title }),
    h('div', {},
      bar,
      h('ul', { class: 'legend' }, TASK_STATUSES.map((s) =>
        h('li', {}, h('span', { class: 'swatch', style: `background:${s.color}` }), `${s.label} `, h('strong', {}, String(counts[s.id]))))),
      h('p', { class: 'kpi-meta' }, t('dashboards.auto.widgets.tasksUnder', { length: tasks.length, title: node.title, x: dated ? t('dashboards.auto.widgets.asOf', { monthLabel: monthLabel(ctx.asOf) }) : '' }))));
}

// ---------------------------------------------------------------- text
function text(w) {
  return h('figure', { class: `widget text-widget size-${w.size ?? 'wide'}` },
    w.title && h('h3', {}, w.title),
    h('p', {}, w.text ?? ''));
}

// ---------------------------------------------------------------- compare
/**
 * Up to four measures side by side. Measures in the same unit share one
 * chart, one line each, in fixed categorical colours with a legend and the
 * latest value labelled at each line's end. Measures in different units
 * never share an axis: each gets its own small chart, side by side.
 */
export const SERIES_MAX = 4;
function compare(w, ctx) {
  const items = (w.measureIds ?? []).slice(0, SERIES_MAX).map((id) => ({ id, ...lookup(id, ctx) })).filter((x) => x.m && x.series);
  if (!items.length) return missing(w, t('dashboards.auto.widgets.measureOrTwo'));
  const title = w.title ?? items.map((x) => x.m.name).join(' and ');
  const sameUnit = items.every((x) => (x.m.unit ?? '') === (items[0].m.unit ?? ''));
  if (!sameUnit || items.length === 1) {
    return figure(w, t('dashboards.auto.widgets.compareWidgetMultiples'), title,
      h('div', { class: 'small-multiples' }, items.map((x, i) => {
        const fig = line({ id: `${w.id}-${i}`, type: 'line', size: 'small', measureId: x.id }, { ...ctx, months: ctx.months.length ? ctx.months : [] });
        fig.classList.add(`series-${i + 1}`);
        return fig;
      })));
  }
  const unit = items[0].m.unit ?? '';
  const months = ctx.months.length ? ctx.months : dataMonths({ series: Object.fromEntries(items.map((x) => [x.id, x.series])) });
  const shown = items.map((x) => pointsUntil(x.series, ctx.asOf));
  const top = niceMax(Math.max(1, ...items.flatMap((x) => x.series.points.map((p) => p.value))));
  const x = (d) => PAD.l + (months.indexOf(d) / Math.max(1, months.length - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  for (const tx of ticks(top)) {
    svg('line', { class: 'grid', x1: PAD.l, x2: W - PAD.r, y1: y(tx), y2: y(tx) }, chart);
    svg('text', { class: 'axis', x: PAD.l - 8, y: y(tx) + 4, 'text-anchor': 'end' }, chart).textContent = fmt(tx, unit);
  }
  months.forEach((d, i) => {
    if (i % Math.ceil(months.length / 6) && i !== months.length - 1) return;
    svg('text', { class: 'axis', x: x(d), y: H - 8, 'text-anchor': 'middle' }, chart).textContent = monthShort(d);
  });
  // Lines, then end labels nudged apart so they never overlap.
  const ends = [];
  shown.forEach((pts, i) => {
    if (!pts.length) return;
    svg('path', { class: `line series-${i + 1}`, d: pts.map((p, k) => `${k ? 'L' : 'M'} ${x(p.date)} ${y(p.value)}`).join(' ') }, chart);
    const last = pts.at(-1);
    svg('circle', { class: `end-dot series-${i + 1}`, cx: x(last.date), cy: y(last.value), r: 4 }, chart);
    ends.push({ i, x: x(last.date), y: y(last.value), text: fmt(last.value, unit) });
  });
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 14);
  for (const e of ends) {
    const label = svg('text', { class: 'end-label', x: e.x + 8, y: e.y + 4 }, chart);
    label.textContent = e.text;
  }
  chart.setAttribute('aria-label', items.map((it, i) => summary(it.m, shown[i])).join(' '));
  const wrap = h('div', { class: 'chart-wrap' }, chart);
  // One tooltip for the month under the pointer, every series in it.
  const cross = svg('line', { class: 'crosshair', y1: PAD.t, y2: H - PAD.b, visibility: 'hidden' }, chart);
  const tip = h('div', { class: 'chart-tip chart-tip-multi', hidden: true, role: 'status' });
  wrap.append(tip);
  const hit = svg('rect', { x: PAD.l - 10, y: 0, width: W - PAD.l - PAD.r + 20, height: H, fill: 'transparent' }, chart);
  const live = months.filter((d) => d <= ctx.asOf);
  hit.addEventListener('pointermove', (e) => {
    if (!live.length) return;
    const box = chart.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const d = live.reduce((best, q) => (Math.abs(x(q) - vx) < Math.abs(x(best) - vx) ? q : best), live[0]);
    cross.setAttribute('visibility', 'visible');
    cross.setAttribute('x1', x(d));
    cross.setAttribute('x2', x(d));
    tip.hidden = false;
    tip.replaceChildren(h('strong', {}, monthLabel(d)), ...items.map((it, i) => {
      const p = it.series.points.find((q) => q.date === d);
      return h('div', {}, h('span', { class: `swatch series-${i + 1}` }), `${it.m.name}: ${fmt(p?.value, unit)}`);
    }));
    tip.style.left = `${(x(d) / W) * 100}%`;
    tip.style.top = `${(PAD.t / H) * 100}%`;
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  const table = h('table', { class: 'list compact' },
    h('thead', {}, h('tr', {}, h('th', {}, t('dashboards.auto.dataGrid.month')), items.map((it) => h('th', {}, `${it.m.name}${unitText(unit) ? ` (${unit})` : ''}`)))),
    h('tbody', {}, live.map((d) => h('tr', {}, h('td', {}, monthLabel(d)), items.map((it) => h('td', {}, fmt(it.series.points.find((q) => q.date === d)?.value, unit)))))));
  return figure(w, 'compare-widget', title,
    h('div', {},
      h('ul', { class: 'legend' }, items.map((it, i) => h('li', {}, h('span', { class: `swatch series-${i + 1}` }), it.m.name))),
      wrap),
    table);
}

// ---------------------------------------------------------------- strategic data
/** The plan's road, compact: lights passed and ahead, milestones, today. Strategic data on a public page. */
function road(w, ctx) {
  const node = ctx.strategy.nodes[w.nodeId];
  if (!node) return missing(w, 'plan');
  const r = RoadSvg(ctx.strategy, node.id, { compact: true, links: false });
  if (!r) return h('figure', { class: `widget size-${w.size ?? 'full'}` }, h('p', { class: 'muted' }, t('dashboards.auto.widgets.giveThePlansWorkplansDates')));
  const m = r.model;
  const passed = m.posts.filter((p) => p.date < m.now);
  const n = (l) => passed.filter((p) => p.light === l).length;
  const fig = figure(w, 'road-widget', w.title ?? t('dashboards.auto.widgets.theRoadSoFar', { title: node.title }), h('div', { class: 'road-widget-body' }, r.el,
    h('p', { class: 'kpi-meta road-widget-tally' },
      h('span', {}, h('b', {}, String(passed.length)), ` ${t('dashboards.auto.widgets.workplanPassed', { n: passed.length })} `, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.green}` }), ` ${t('dashboards.auto.widgets.doneOrOnTrack', { x: n('green') })} `, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.amber}` }), ` ${t('dashboards.auto.widgets.behind', { x: n('amber') })} `, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.red}` }), ` ${t('dashboards.auto.widgets.missed', { x: n('red') })}`),
      h('span', {}, h('b', {}, String(m.posts.length - passed.length)), ` ${t('dashboards.auto.widgets.stillAhead')} `, h('i', { class: 'lg-flag' }), ` ${t('dashboards.auto.widgets.milestones', { length: m.milestones.length })}`))),
  null);
  return fig;
}

/** One row per goal under a node: a light per workplan, how far along, and when its work ends. */
function lights(w, ctx) {
  const node = ctx.strategy.nodes[w.nodeId];
  if (!node) return missing(w, t('dashboards.auto.widgets.strategyItem'));
  const now = today();
  const goals = node.type === 'goal' ? [node] : descendants(ctx.strategy, node.id).filter((n) => n.type === 'goal');
  const rows = goals.map((g) => {
    const wps = descendants(ctx.strategy, g.id).filter((n) => n.type === 'workplan' && n.start && n.end).sort((a, b) => a.end.localeCompare(b.end));
    const tx = taskSummary(ctx.strategy, g.id);
    return { g, wps, lights: wps.map((wp) => lightFor(ctx.strategy, wp, now)), pct: tx.total ? Math.round((tx.done / tx.total) * 100) : 0, end: wps.at(-1)?.end ?? g.end };
  });
  const body = h('ul', { class: 'lights-list' }, rows.map((r) => h('li', {},
    h('span', { class: 'lights-dots', role: 'img', 'aria-label': r.lights.map((l) => ({ green: t('dashboards.auto.widgets.doneOrOnTrack2'), amber: 'behind', red: t('dashboards.auto.widgets.stillAheadOrMissed') })[l]).join(', ') || t('dashboards.auto.widgets.noWorkplansYet') },
      r.lights.length ? r.lights.map((l) => h('i', { style: `--c:${LIGHT_COLOR[l]}` })) : h('i', { class: 'none' })),
    h('span', { class: 'lights-title' }, r.g.title),
    h('span', { class: 'lights-meta' }, t('dashboards.auto.widgets.done', { pct: r.pct, x: r.end ? ` ${t('dashboards.auto.widgets.ends', { short: short(r.end) })}` : '' })))));
  const table = h('table', { class: 'list compact' }, h('thead', {}, h('tr', {}, h('th', {}, t('dashboards.auto.widgets.goal')), h('th', {}, t('dashboards.auto.widgets.workplansOnTrack')), h('th', {}, t('dashboards.auto.widgets.tasksDone')), h('th', {}, t('dashboards.auto.widgets.workEnds')))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.g.title), h('td', {}, t('dashboards.auto.widgets.of', { length: r.lights.filter((l) => l === 'green').length, length2: r.lights.length })), h('td', {}, `${r.pct}%`), h('td', {}, short(r.end))))));
  return figure(w, 'lights-widget', w.title ?? t('dashboards.auto.widgets.goalsUnder', { title: node.title }), rows.length ? body : h('p', { class: 'muted' }, t('dashboards.auto.widgets.noGoalsUnderThisYet')), table);
}

/** The next milestones under a node, nearest first. */
function milestones(w, ctx) {
  const node = ctx.strategy.nodes[w.nodeId];
  if (!node) return missing(w, t('dashboards.auto.widgets.strategyItem'));
  const now = today();
  const all = [node, ...descendants(ctx.strategy, node.id)].flatMap((n) => [
    ...(n.milestones ?? []).map((m) => ({ date: m.date, title: m.title, of: n.title })),
    ...(n.events ?? []).filter((e) => e.kind === 'milestone').map((e) => ({ date: e.date, title: e.text, of: n.title })),
  ]).filter((m) => m.date).sort((a, b) => a.date.localeCompare(b.date));
  const ahead = all.filter((m) => m.date >= now);
  const passed = all.length - ahead.length;
  return figure(w, 'milestones-widget', w.title ?? t('dashboards.auto.dashboardsTool.nextMilestones'),
    h('div', {},
      ahead.length ? h('ol', { class: 'ms-list' }, ahead.slice(0, 5).map((m) => h('li', {}, h('time', { datetime: m.date }, short(m.date)), h('span', {}, m.title, h('small', {}, m.of))))) : h('p', { class: 'muted' }, t('dashboards.auto.widgets.noMilestonesAhead')),
      h('p', { class: 'kpi-meta' }, t('dashboards.auto.widgets.passedAhead', { passed, length: ahead.length }))),
    null);
}

const RENDERERS = { kpi, line, bar, progress, text, compare, road, lights, milestones };
