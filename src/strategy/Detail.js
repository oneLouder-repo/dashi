import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { NODE_TYPES, TASK_STATUSES, ancestors, childrenOf, descendants, dateSpan, strategyOps, taskSummary, statusById } from '../platform/strategy.js';
import { teamList } from '../platform/org.js';
import { range, today, short } from './dates.js';
import { Gantt } from './Gantt.js';
import { Timeline } from './Timeline.js';
import { AssetsPanel } from './Assets.js';
import { Lanes, Board } from './Views.js';
import { LevelBadge, levelIcon, PeoplePicker, objectiveHue, LEVELS } from '../ui/strategyLook.js';
import { loadDashboards, saveDoc } from '../platform/docs.js';
import { dashboardFromNode } from '../platform/dashboards.js';
import { uid } from '../core/ops.js';
import { currentUser } from '../platform/session.js';
import { uiConfirm } from '../ui/dialog.js';
import { col } from '../core/collections.js';
import { draftsOf, acceptDraftOps } from '../platform/studio.js';
import { linkTo, reach } from '../plugins.js';
import { planSignals, SIGNALS, stageById } from '../mobilize/model.js';
import { t } from '../i18n/index.js';

/** The views each level offers, the first is where it opens. */
export const VIEWS = {
  framework: [['details', t('plan.detail.details'), 'notePencil'], ['lanes', t('plan.detail.lanes'), 'rows']],
  plan: [['lanes', t('plan.detail.lanes'), 'rows'], ['details', t('plan.detail.details'), 'notePencil'], ['gantt', t('plan.detail.gantt'), 'timeline']],
  objective: [['lanes', t('plan.detail.lanes'), 'rows'], ['details', t('plan.detail.details'), 'notePencil'], ['gantt', t('plan.detail.gantt'), 'timeline']],
  goal: [['lanes', t('plan.detail.lanes'), 'rows'], ['details', t('plan.detail.details'), 'notePencil'], ['gantt', t('plan.detail.gantt'), 'timeline']],
  workplan: [['board', t('plan.detail.board'), 'tiles'], ['details', t('plan.detail.details'), 'notePencil'], ['gantt', t('plan.detail.gantt'), 'timeline']],
  task: [['details', t('plan.detail.task'), 'checklist']],
};

/** The selected node, in one of its views. */
export function Detail(ctx) {
  const { store, select } = ctx;
  const doc = store.doc;
  const n = doc.nodes[ctx.selectedId];
  if (!n) return h('p', { class: 'muted' }, t('plan.detail.chooseSomethingOnTheLeft'));
  const views = VIEWS[n.type];
  const view = views.some(([id]) => id === ctx.view) ? ctx.view : views[0][0];
  const update = (patch) => store.apply(strategyOps.update(n.id, patch));
  const hue = objectiveHue(doc, n);

  const crumbs = h('nav', { class: 'sw-crumbs', 'aria-label': t('plan.detail.breadcrumb') },
    ancestors(doc, n.id).map((a) => h('button', { onclick: () => select(a.id), title: a.title }, levelIcon(a.type, 13), h('span', {}, a.title))));
  const s = n.type === 'task' ? null : taskSummary(doc, n.id);
  const span = n.type === 'task' ? null : dateSpan(doc, n.id);
  const head = h('header', { class: 'sw-detail-head', style: `--hue:${hue}` },
    h('div', { class: 'sw-detail-title' },
      LevelBadge(n.type, { long: true }),
      h('input', { class: 'title-input detail-title', name: 'title', value: n.title, 'aria-label': t('plan.detail.title'), onchange: (e) => update({ title: e.target.value }) }),
      s && h('p', { class: 'summary' }, span ? `${range(span.start, span.end)} · ` : '', t('plan.detail.tasksDoneInProgressBlocked', { total: s.total, done: s.done, active: s.active, blocked: s.blocked, planned: s.planned }),
        // A plan is planned in the Studio and worked on here: one click between them.
        n.type === 'plan' && h('a', { class: 'sw-studio-link', href: linkTo('studio', `#${n.id}`) }, icon('studio', 13), t('plan.detail.planItWithYourTeam')))),
    views.length > 1 && h('nav', { class: 'sw-views', 'aria-label': t('plan.detail.views') }, views.map(([id, label, ic]) =>
      h('a', { href: `#${n.id}/${id}`, class: id === view ? 'on' : '', 'aria-current': id === view ? 'page' : null }, icon(ic, 15), label))));

  let body;
  if (n.type === 'task') body = TaskView(ctx, n);
  else if (view === 'lanes') body = Lanes(ctx, n);
  else if (view === 'board') body = Board(ctx, n);
  else if (view === 'gantt') body = h('section', { class: 'panel gantt-full' }, Gantt(ctx, n.id));
  else body = DetailsView(ctx, n, update);
  return h('div', { class: `detail view-${view}` }, crumbs, n.draft && DraftBar(ctx, n), head, body);
}

function DetailsView(ctx, n, update) {
  const { store, org } = ctx;
  const doc = store.doc;
  const type = NODE_TYPES[n.type];
  const field = (label, control, wide) => h('label', { class: `field${wide ? ' wide' : ''}` }, h('span', {}, label), control);
  const text = (key, label, opts = {}) =>
    field(label, h(opts.area ? 'textarea' : 'input', { name: key, value: n[key] ?? '', rows: opts.rows ?? 3, placeholder: opts.placeholder ?? '',
      onchange: (e) => update({ [key]: e.target.value }) }), opts.wide);
  const date = (key, label) => field(label, h('input', { type: 'date', name: key, value: n[key] ?? '', onchange: (e) => update({ [key]: e.target.value || null }) }));
  const teams = () => field(t('plan.detail.teams'), h('div', { class: 'sw-team-pills' }, teamList(org).map((tt) => {
    const on = n.teamIds.includes(tt.id);
    return h('button', { type: 'button', class: `sw-team${on ? ' on' : ''}`, style: `--c:${tt.color ?? '#999'}`, 'aria-pressed': String(on), onclick: () => update({ teamIds: on ? n.teamIds.filter((x) => x !== tt.id) : [...n.teamIds, tt.id] }) }, tt.name);
  })), true);
  const measures = () =>
    field(t('plan.detail.measuresFeedDashboardsInThe'), h('div', { class: 'measures' },
      n.measures.map((m, i) =>
        h('div', { class: 'measure' },
          ['name', 'target', 'unit'].map((k) =>
            h('input', { value: m[k] ?? '', placeholder: k === 'name' ? t('plan.detail.measure') : k[0].toUpperCase() + k.slice(1), class: `m-${k}`,
              onchange: (e) => update({ measures: n.measures.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) }) })),
          h('button', { class: 'icon-button', title: t('plan.detail.removeMeasure'), onclick: () => update({ measures: n.measures.filter((_, j) => j !== i) }) }, '×'))),
      h('button', { class: 'btn btn-sm', onclick: () => update({ measures: [...n.measures, { id: uid('m'), name: '', target: '', unit: '' }] }) }, t('plan.detail.addMeasure'))), true);
  const milestones = () => field(t('plan.detail.milestonesOnTheRoadmapAs'), h('div', { class: 'measures' },
    (n.milestones ?? []).map((m, i) => h('div', { class: 'measure' },
      h('input', { type: 'date', value: m.date ?? '', class: 'm-date', 'aria-label': t('plan.detail.date'), onchange: (e) => update({ milestones: n.milestones.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) }) }),
      h('input', { value: m.title ?? '', placeholder: t('plan.detail.whatHappens'), class: 'm-name', onchange: (e) => update({ milestones: n.milestones.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }) }),
      h('button', { class: 'icon-button', title: t('plan.detail.remove'), onclick: () => update({ milestones: n.milestones.filter((_, j) => j !== i) }) }, '×'))),
    h('button', { class: 'btn btn-sm', onclick: () => update({ milestones: [...(n.milestones ?? []), { id: uid('ms'), date: today(), title: '' }] }) }, t('plan.detail.addMilestone'))), true);

  const fields = {
    framework: () => [text('mission', t('plan.render.mission'), { area: true, wide: true, rows: 2 }), text('vision', t('plan.render.vision'), { area: true, wide: true, rows: 2 }), text('values', t('plan.render.values'), { wide: true })],
    plan: () => [date('start', t('plan.detail.starts')), date('end', t('plan.planHome.ends')), text('theme', t('plan.detail.theme'), { placeholder: t('plan.detail.eGFoundations') }), milestones()],
    objective: () => [measures()],
    goal: () => [measures(), milestones()],
    workplan: () => [date('start', t('plan.detail.starts')), date('end', t('plan.planHome.ends')), teams(), field(t('plan.detail.staff'), PeoplePicker({ org, selected: n.staffIds, onChange: (ids) => update({ staffIds: ids }), label: t('plan.detail.staff') }), true)],
  }[n.type];

  const showsGantt = ['plan', 'objective', 'goal', 'workplan'].includes(n.type);
  return h('div', { class: 'sw-details' },
    h('div', { class: 'fields' }, fields(), text('notes', t('plan.detail.notes'), { area: true, wide: true, rows: 3 })),
    h('div', { class: 'detail-actions' },
      type.children.map((c) => h('button', { class: 'btn btn-sm', onclick: () => ctx.addChild(n.id, c) }, icon('plus', 14), t('plan.detail.add', { what: NODE_TYPES[c].label.toLowerCase() }))),
      n.parentId && h('button', { class: 'btn btn-sm btn-ghost btn-error', onclick: async () => {
        if (await uiConfirm(t('plan.detail.deleteAndEverythingUnderIt', { title: n.title }))) {
          ctx.select(n.parentId);
          store.apply(strategyOps.removeNode(doc, n.id));
        }
      } }, icon('trash', 16), t('plan.detail.delete'))),
    showsGantt && h('section', { class: 'panel' }, h('h2', {}, n.type === 'workplan' ? t('plan.detail.schedule') : t('plan.detail.workplansUnderThis')), Gantt(ctx, n.id, { compact: true, fullHref: `#${n.id}/gantt` })),
    (n.type === 'objective' || n.type === 'goal') && reach('palette') && DashboardsPanel(ctx, n),
    ['objective', 'goal', 'workplan'].includes(n.type) && KnowledgePanel(ctx, n),
    n.type !== 'framework' && AssetsPanel(ctx, n));
}

/**
 * Signals from Mobilize on this plan item: the knowledge objects linked to it
 * or anything under it (heard back, quiet, needs a look), and double-loop
 * reviews proposing a change to the plan. Read only; changes happen in Mobilize.
 */
function KnowledgePanel(ctx, n) {
  const mb = ctx.docs?.mobilize;
  if (!mb || !Object.keys(mb.objects ?? {}).length) return null;
  const sig = planSignals(mb, n.id, descendants(ctx.store.doc, n.id).map((d) => d.id));
  if (!sig.rows.length) return null;
  const href = (hash) => linkTo('mobilize', hash);
  const chip = (s) => (s ? h('span', { class: `sw-sig sw-sig-${s}` }, icon(SIGNALS[s].icon, 12), SIGNALS[s].label) : h('span', { class: 'sw-sig' }, t('plan.detail.notOutYet')));
  return h('section', { class: 'panel sw-knowledge' },
    h('div', { class: 'panel-head' }, h('h2', {}, t('plan.detail.knowledgeFromThisWork')),
      h('div', { class: 'panel-tools' }, Object.entries(SIGNALS).map(([k, v]) => sig.counts[k] > 0 && h('span', { class: `sw-sig sw-sig-${k}` }, `${v.label} · ${sig.counts[k]}`)))),
    h('p', { class: 'muted' }, t('plan.detail.knowledgeObjectsInMobilizeLinked')),
    h('ul', { class: 'sw-know-list' }, sig.rows.map(({ object: o, signal, held }) => h('li', {},
      chip(signal),
      h('div', {}, href(`#object/${o.id}`) ? h('a', { href: href(`#object/${o.id}`) }, o.title) : h('strong', {}, o.title),
        h('span', { class: 'muted' }, ` · ${stageById[o.stage]?.label ?? o.stage}${held ? ` · ${t('plan.detail.heldByHolders')}` : ''}${o.uptake.length ? ` · ${t('plan.detail.uptakeBack', { n: o.uptake.length })}` : ''}`))))),
    sig.proposals.length > 0 && h('div', { class: 'sw-proposals' }, h('h3', {}, icon('strategy', 14), t('plan.detail.proposedChangesToThePlan')),
      sig.proposals.map(({ object: o, review }) => h('blockquote', {}, review.planChange, h('footer', { class: 'muted' }, t('plan.detail.fromTheReviewOf', { title: o.title }))))));
}

/** A task, laid out for the person doing it: status first, then dates and people, the toolbox, and its lifetime. */
function TaskView(ctx, n) {
  const { store, org, select } = ctx;
  const doc = store.doc;
  const update = (patch) => store.apply(strategyOps.update(n.id, patch));
  const wp = doc.nodes[n.parentId];
  const siblings = wp ? descendants(doc, wp.id).filter((tt) => tt.type === 'task').sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.order - b.order) : [];
  const at = siblings.indexOf(n);
  const prev = siblings[at - 1];
  const next = siblings[at + 1];
  const now = today();
  const late = n.status !== 'done' && n.end && n.end < now;
  return h('div', { class: 'task-view' },
    h('div', { class: 'task-status', role: 'radiogroup', 'aria-label': t('plan.detail.status') }, TASK_STATUSES.map((s) =>
      h('button', { type: 'button', class: `task-status-btn${n.status === s.id ? ' on' : ''}`, style: `--c:${s.color}`, role: 'radio', 'aria-checked': String(n.status === s.id),
        onclick: () => { if (n.status !== s.id) store.apply(strategyOps.setStatus(doc, n.id, s.id, now)); } }, s.label))),
    h('div', { class: 'task-grid' },
      h('div', { class: 'task-main' },
        h('div', { class: 'task-dates' },
          h('label', {}, h('span', {}, t('plan.detail.starts')), h('input', { type: 'date', name: 'start', value: n.start ?? '', onchange: (e) => update({ start: e.target.value || null }) })),
          h('span', { class: 'task-arrow' }, '→'),
          h('label', {}, h('span', {}, t('plan.detail.due')), h('input', { type: 'date', name: 'end', value: n.end ?? '', onchange: (e) => update({ end: e.target.value || null }) })),
          late && h('span', { class: 'task-late' }, icon('warn', 13), t('plan.detail.due2', { date: short(n.end) }))),
        h('label', { class: 'field wide' }, h('span', {}, t('plan.detail.notes')), h('textarea', { name: 'notes', rows: 3, placeholder: t('plan.detail.whatThisTaskInvolvesAnd'), onchange: (e) => update({ notes: e.target.value }) }, n.notes ?? '')),
        h('section', { class: 'panel' }, h('h2', {}, t('plan.detail.lifetime')), Timeline(ctx, n)),
        AssetsPanel(ctx, n)),
      h('aside', { class: 'task-side' },
        h('div', { class: 'task-side-block' }, h('h3', {}, t('plan.detail.assignedTo')), PeoplePicker({ org, selected: n.assigneeIds, onChange: (ids) => update({ assigneeIds: ids }), label: t('plan.detail.people') })),
        wp && h('div', { class: 'task-side-block' }, h('h3', {}, t('plan.detail.inTheWorkplan')),
          h('a', { class: 'task-wp', href: `#${wp.id}` }, levelIcon('workplan', 15), h('span', {}, h('strong', {}, wp.title), h('small', { class: 'muted' }, t('plan.detail.ofTasks', { num: String(at + 1), n: siblings.length, date: range(wp.start, wp.end) })))),
          h('ol', { class: 'task-siblings' }, siblings.map((tt) => h('li', { class: tt === n ? 'on' : '' },
            h('span', { class: 'dot', style: `background:${statusById[tt.status]?.color}` }),
            h('a', { href: `#${tt.id}` }, tt.title)))),
          h('div', { class: 'task-nav' },
            h('button', { class: 'btn btn-xs', disabled: !prev, onclick: () => select(prev.id) }, icon('chevronLeft', 13), t('plan.detail.previous')),
            h('button', { class: 'btn btn-xs', disabled: !next, onclick: () => select(next.id) }, t('plan.detail.next'), icon('chevronRight', 13)))),
        h('div', { class: 'task-side-block' },
          h('button', { class: 'btn btn-xs btn-ghost btn-error', onclick: async () => {
            if (await uiConfirm(t('plan.detail.deleteYouCanUndo', { title: n.title }))) { select(n.parentId); store.apply(strategyOps.removeNode(doc, n.id)); }
          } }, icon('trash', 14), t('plan.detail.deleteTask'))))));
}

/** Dashboards made from this objective or goal, and a button to make one. */
function DashboardsPanel(ctx, n) {
  const doc = loadDashboards();
  const made = Object.values(doc.dashboards).filter((d) => d.sourceNodeId === n.id);
  const create = () => {
    const id = uid('dashboard');
    doc.dashboards[id] = { ...dashboardFromNode(ctx.store.doc, n.id, currentUser(ctx.org)?.id ?? null), id };
    saveDoc('dashboards', doc);
    saveDoc('strategy', ctx.store.doc);
    location.href = linkTo('palette', `#${id}`);
  };
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('h2', {}, t('plan.detail.dashboards')),
      h('button', { class: 'btn btn-sm btn-primary', onclick: create }, icon('chart', 16), t('plan.detail.createDashboard'))),
    h('p', { class: 'muted' }, n.measures.length
      ? t('plan.detail.makesDashboard', { n: n.measures.length })
      : t('plan.detail.addAMeasureAboveTo')),
    made.length > 0 && h('ul', { class: 'asset-list' }, made.map((d) =>
      h('li', { class: 'asset' },
        icon('chart', 18),
        h('div', { class: 'asset-text' }, h('a', { href: linkTo('palette', `#${d.id}`) }, d.title), h('small', {}, t('plan.detail.widgets', { n: d.widgets.length }))),
        h('span', { class: `badge ${d.visibility}` }, d.visibility),
        d.siteId && h('a', { href: `site.html?site=${d.siteId}#${d.id}`, target: '_blank' }, t('plan.detail.viewOnSite'))))));
}
export { LEVELS, childrenOf, options };

/**
 * A draft the theory of change sent: keep it (and the drafts above it, so
 * nothing real hangs off a draft) or discard it with what is under it.
 * "Accept all" keeps every draft in the strategy.
 */
function DraftBar(ctx, n) {
  const doc = ctx.store.doc;
  const all = draftsOf(doc);
  const under = descendants(doc, n.id).length;
  return h('div', { class: 'sw-draft-bar', role: 'note' },
    icon('spark', 15),
    h('div', {}, h('strong', {}, t('plan.detail.draftFromTheTheoryOf')),
      h('span', { class: 'muted small' }, t('plan.detail.keptOutOfReportsUntil'), all.length > 1 ? ` ${t('plan.detail.draftsInAll', { n: all.length })}` : '')),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn btn-ghost btn-xs text-error', onclick: async () => {
      if (!await uiConfirm(t(under ? 'plan.detail.discardUnder' : 'plan.detail.discardOne', { title: n.title, under }), { danger: true, ok: t('plan.detail.discard') })) return;
      const parent = n.parentId;
      ctx.store.apply(strategyOps.removeNode(doc, n.id));
      ctx.select(parent);
    } }, t('plan.detail.discard')),
    all.length > 1 && h('button', { class: 'btn btn-xs', onclick: () => ctx.store.apply(col.batch(all.map((d) => strategyOps.update(d.id, { draft: false })))) }, t('plan.detail.acceptAll')),
    h('button', { class: 'btn btn-primary btn-xs', onclick: () => ctx.store.apply(col.batch(acceptDraftOps(doc, n.id))) }, t('plan.detail.accept')));
}
