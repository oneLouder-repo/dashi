import { h } from '../ui/dom.js';
import { col } from '../core/collections.js';
import { measureIndex } from '../platform/strategy.js';
import { monthLabel } from '../strategy/dates.js';
import { renderWidget } from '../charts/widgets.js';
import { DataGrid } from './DataGrid.js';
import { ChartDesigner } from './ChartDesigner.js';
import { t } from '../i18n/index.js';

/**
 * Program data mini-tool: the monthly values behind each measure. Later
 * these come from program systems; for now staff type or paste them in, and
 * dashboards and public sites update as they do. Three views:
 *   Spreadsheet     every measure and month, Excel-style, with calculated measures
 *   Chart designer  make a chart for a dashboard, a report or a post
 *   One measure     a single measure's chart and months
 */
const VIEWS = [
  { id: 'grid', label: t('dashboards.auto.dataTool.spreadsheet'), render: DataGrid },
  { id: 'design', label: t('dashboards.auto.dataTool.chartDesigner'), render: ChartDesigner },
  { id: 'one', label: t('dashboards.auto.dataTool.oneMeasure'), render: OneMeasure },
];

export function DataTool(ctx) {
  const view = VIEWS.find((v) => v.id === ctx.dataView) ?? VIEWS[0];
  return h('div', { class: 'data-tool' },
    h('div', { class: 'data-title' },
      h('div', {},
        h('h1', {}, t('dashboards.auto.dataTool.programData')),
        h('p', { class: 'lede' }, t('dashboards.auto.dataTool.monthlyValuesForEveryMeasure'))),
      h('div', { role: 'tablist', class: 'seg' }, VIEWS.map((v) =>
        h('button', { role: 'tab', class: v === view ? 'on' : '', 'aria-selected': String(v === view), onclick: () => { ctx.dataView = v.id; ctx.render(); } }, v.label)))),
    view.render(ctx));
}

function OneMeasure(ctx) {
  const { data } = ctx;
  const measures = Object.values(measureIndex(ctx.strategy));
  if (!measures.length) return h('p', { class: 'empty' }, t('dashboards.auto.chartDesigner.addMeasuresToObjectivesOr'));
  ctx.measureId = measures.some((m) => m.id === ctx.measureId) ? ctx.measureId : measures[0].id;
  const m = measures.find((x) => x.id === ctx.measureId);
  const series = data.doc.series[m.id] ?? { id: m.id, points: [] };
  const save = (points) =>
    data.apply(data.doc.series[m.id] ? col.update('series', m.id, { points }) : col.add('series', { id: m.id, points }));

  const nextMonth = () => {
    const last = series.points.at(-1)?.date ?? new Date().toISOString().slice(0, 8) + '01';
    let [y, mo] = [+last.slice(0, 4), +last.slice(5, 7) + (series.points.length ? 1 : 0)];
    if (mo > 12) { mo = 1; y++; }
    return `${y}-${String(mo).padStart(2, '0')}-01`;
  };

  return h('div', {},
    h('div', { class: 'data-head' },
      h('label', {}, `${t('dashboards.auto.chartDesigner.measure')} `,
        h('select', { name: 'measure', onchange: (e) => { ctx.measureId = e.target.value; ctx.render(); } },
          measures.map((x) => h('option', { value: x.id, selected: x.id === m.id }, `${x.name} (${x.nodeTitle})`)))),
      h('span', { class: 'muted' }, t('dashboards.auto.dataTool.target', { x: m.target || '—', x2: m.unit ?? '' }))),
    h('div', { class: 'widget-grid' },
      renderWidget({ id: 'data-preview', type: 'line', size: 'full', measureId: m.id }, { strategy: ctx.strategy, data: data.doc, asOf: '9999', months: [] })),
    h('table', { class: 'list compact data-table', style: 'margin-top:14px;max-width:420px' },
      h('thead', {}, h('tr', {}, h('th', {}, t('dashboards.auto.dataGrid.month')), h('th', {}, t('dashboards.auto.dataTool.value', { x: m.unit || 'number' })), h('th', {}))),
      h('tbody', {}, [...series.points].reverse().map((p) =>
        h('tr', {},
          h('td', {}, monthLabel(p.date)),
          h('td', {}, h('input', { type: 'number', step: 'any', name: `v-${p.date}`, value: p.value, 'aria-label': `${m.name}, ${monthLabel(p.date)}`,
            onchange: (e) => save(series.points.map((q) => (q.date === p.date ? { ...q, value: +e.target.value } : q))) })),
          h('td', {}, h('button', { class: 'icon-button', title: t('dashboards.auto.dataTool.removeMonth'), 'aria-label': t('dashboards.auto.dataTool.remove', { monthLabel: monthLabel(p.date) }),
            onclick: () => save(series.points.filter((q) => q.date !== p.date)) }, '×')))))),
    h('div', { class: 'inline-form' },
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => save([...series.points, { date: nextMonth(), value: series.points.at(-1)?.value ?? 0 }]) }, t('dashboards.auto.dataGrid.add', { monthLabel: monthLabel(nextMonth()) }))));
}
