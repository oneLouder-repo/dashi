import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { swSections } from '../strategy/swNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp } from '../core/collections.js';
import { autosaveDoc, saveDoc, onDocChange } from '../platform/storage.js';
import { loadOrg, loadStrategy, loadStudio, loadMaps, loadLibrary } from '../platform/docs.js';
import { loadAllMaps } from '../platform/maps.js';
import { migrateStrategy, strategyOps, rootOf } from '../platform/strategy.js';
import { currentUser } from '../platform/session.js';
import { mergeStudio, migrateStudio, plansOf, studioOps, ofPlan, frameworkOf, slotsOf } from '../platform/studio.js';
import { range, today, daysBetween } from '../strategy/dates.js';
import { taskSummary } from '../platform/strategy.js';
import { loadPlanDocs } from '../platform/docs.js';
import { LevelBadge, ProgressRing, AvatarStack, objectiveOrder } from '../ui/strategyLook.js';
import { PlanHome } from './PlanHome.js';
import { SoarMini } from './SoarMini.js';
import { Risks } from './Risks.js';
import { SoarBoard } from './SoarBoard.js';
import { SoarList } from './SoarList.js';
import { Results } from './Results.js';
import { Assemble, assembleLayers } from './Assemble.js';
import { Change } from './Change.js';
import { uiPrompt } from '../ui/dialog.js';
import { EmptyState } from '../ui/EmptyState.js';
import { col } from '../core/collections.js';
import { savePlanFile, openPlanFile, addPlansOp } from '../strategy/planFileUi.js';
import { t } from '../i18n/index.js';

/** Where a plan sits in time: running now, still ahead, or finished. */
const PHASE_LABEL = { now: t('plan.main.runningNow'), ahead: t('plan.main.upNext'), done: t('plan.main.finished') };
const planPhase = (p, now) => (!p.start || !p.end ? null : now < p.start ? 'ahead' : now > p.end ? 'done' : 'now');

/**
 * Planning Studio: facilitating a strategic plan, online and together.
 *
 *   #framework             the org's framework (mission, vision, values) and its plans
 *   #<planId>              a plan's home: context, team, what it serves
 *   #<planId>/soar         the shared situational analysis board (SOAR, SWOT, SCOT…)
 *   #<planId>/s|o|a|r      one corner of it as a list, with assets (r only when it is not SOAR's Results)
 *   #<planId>/results      the results framework, on a grid
 *   #<planId>/assemble     the canvas where ideas are wired into goals and objectives
 *   #<planId>/change       the theory of change: "so that" pathways, assumptions, evidence, signposts
 *   #<planId>/risks        the risk register: likelihood × impact, owners, review dates (warning signs on the roadmap)
 *
 * The side list keeps you inside the Studio: every plan, and under the open
 * one its planning tools in the order a planning season runs. A plan opens
 * where you last left it. Plan and the Plan designer sit apart at
 * the bottom, marked as other plugins.
 *
 * The framework and plans are Plan's (the strategy document);
 * the planning around them is the studio document (platform/studio.js).
 * Other people's saves merge in as they arrive, so a session can run live.
 */
export const TABS = [
  { id: 'home', label: t('plan.swNav.planHome'), icon: 'home', blurb: t('plan.swNav.datesContextAndTeam') },
  { id: 'soar', label: t('plan.swNav.soarBoard'), icon: 'workbench', blurb: t('plan.main.strengthsOpportunitiesAspirationsResults') },
  { id: 's', label: t('plan.main.strengths'), icon: 'star', list: true },
  { id: 'o', label: t('plan.main.opportunities'), icon: 'globe', list: true },
  { id: 'a', label: t('plan.main.aspirations'), icon: 'eye', list: true },
  { id: 'r', label: t('plan.fw.threats'), icon: 'alert', list: true },
  { id: 'assemble', label: t('plan.swNav.assemble'), icon: 'connect', blurb: t('plan.main.wireIdeasIntoObjectivesAnd') },
  { id: 'change', label: t('plan.swNav.theoryOfChange'), icon: 'flow', blurb: t('plan.main.whyItWorksAndWhat') },
  { id: 'results', label: t('plan.swNav.results'), icon: 'chart', blurb: t('plan.swNav.outcomesAndIndicators') },
  { id: 'risks', label: t('plan.risk.title'), icon: 'alert', blurb: t('plan.risk.sub') },
];
const TOOL_TABS = TABS.filter((tt) => !tt.list);
/** The corners of a plan's framework that open as lists: all four, except SOAR's R, which is the Results tab. */
const listSlots = (fw) => slotsOf(fw).filter((q) => !(q.id === 'r' && fw.results));
/** Where each plan was last left, so it opens there again. */
const lastTab = (planId) => { try { return localStorage.getItem(`dashi.studio.last.${planId}`) || 'home'; } catch { return 'home'; } };
const rememberTab = (planId, tab) => { try { localStorage.setItem(`dashi.studio.last.${planId}`, tab); } catch { /* private window */ } };
const tabHref = (planId, tab) => `#${planId}${tab === 'home' ? '' : `/${tab}`}`;

const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'studio', org });
const store = new Store(loadStudio(), applyCollectionOp);
const strategy = new Store(loadStrategy(), applyCollectionOp);
autosaveDoc('strategy', strategy);

// Save our changes; merge other people's as they arrive, saving back only if we had something they didn't.
let saveTimer;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveDoc('studio', store.doc), 200); };
store.addEventListener('change', (e) => { if (e.op?.op !== 'remote') save(); });
onDocChange('studio', (theirs) => {
  theirs = migrateStudio(theirs);
  const merged = mergeStudio(store.doc, theirs);
  const ahead = JSON.stringify(merged) !== JSON.stringify(mergeStudio(theirs, theirs));
  store.map = merged;
  store.dispatchEvent({ type: 'change', op: { op: 'remote' } });
  if (ahead) save();
  live.flash();
});
onDocChange('strategy', (doc) => strategy.load(migrateStrategy(doc)));

const app = document.querySelector('#app');
app.classList.add('frame', 'studio-app');
let side = h('nav');
const main = h('section', { class: 'studio-main' });
app.replaceChildren(side, main);

const live = (() => {
  const el = h('span', { class: 'live-chip', title: t('plan.main.changesOtherPeopleMakeShow') }, h('span', { class: 'live-dot-mini' }), t('plan.main.live'));
  return { el, flash: () => { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); } };
})();

const ctx = {
  org,
  store,
  strategy,
  me: currentUser(org),
  get doc() { return store.doc; },
  get route() {
    const [planId, tab = 'home'] = decodeURIComponent(location.hash.slice(1)).split('/');
    const plans = plansOf(strategy.doc);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return { planId: null, tab: 'framework' };
    return { planId, tab: TABS.some((tt) => tt.id === tab) ? tab : 'home' };
  },
  go(route) { if (location.hash !== `#${route}`) location.hash = route; else render(); },
  add: (collection, data) => store.apply(studioOps.add(collection, data)),
  put: (collection, id, patch) => store.apply(studioOps.update(collection, id, patch)),
  remove: (collection, ids) => store.apply(studioOps.remove(store.doc, collection, ids)),
  /** Documents the asset chooser and asset chips read. */
  get docs() {
    docsCache.strategy = strategy.doc;
    return docsCache;
  },
  // A drag in progress holds redraws until it ends, so the dragged thing doesn't vanish under the pointer.
  dragging: false,
  pending: false,
  render: () => render(),
  live,
};
const docsCache = (() => { const maps = loadMaps(); return { org, maps, mapContents: loadAllMaps(maps), strategy: strategy.doc, library: loadLibrary() }; })();

/** The studio's record for a plan, made the first time someone opens it. */
ctx.planRecord = (planId) => store.doc.plans[planId] ?? { id: planId, team: [], notes: '' };
ctx.savePlan = (planId, patch) => (store.doc.plans[planId] ? ctx.put('plans', planId, patch) : store.apply(studioOps.add('plans', { id: planId, team: [], notes: '', ...patch })));

function drawSide({ planId, tab }) {
  // The same panel on every Plan page (strategy/swNav.js), plus the theory's layers when it's open.
  const extra = planId && tab === 'assemble' ? [assembleLayers(ctx, planId)] : [];
  side = swapSide(side, SideNav({ label: t('plan.road.plan'), sections: swSections({ page: 'studio', tab, planId, strategy: strategy.doc, studio: store.doc, extra, onNewPlan: newPlan }) }));
}

async function newPlan() {
  const root = rootOf(strategy.doc);
  if (!root) { location.href = 'strategy.html'; return; }  // plans sit under the framework: start that in Plan first
  const title = await uiPrompt(t('plan.main.nameOfTheNewStrategic'), t('plan.main.strategicPlan'));
  if (!title?.trim()) return;
  const op = strategy.apply(strategyOps.addNode(strategy.doc, { type: 'plan', parentId: root.id, title: title.trim() }));
  ctx.savePlan(op.id, { team: ctx.me ? [{ staffId: ctx.me.id, role: 'facilitator' }] : [] });
  ctx.go(`${op.id}/soar`);
}

/**
 * The Studio's front page: the framework (editable, in the same look as
 * Plan), then the plans as a tree of cards, each with where its
 * planning stands (SOAR cards, results, team) and where its work stands
 * (tasks done), and the designed plan documents.
 */
function Framework() {
  const root = rootOf(strategy.doc);
  const plans = plansOf(strategy.doc);
  const sdoc = strategy.doc;
  const designs = Object.values(loadPlanDocs().docs ?? {});
  const now = today();
  // Plans sit side by side and can overlap (the old plan winding down as the new one starts).
  const running = plans.filter((x) => planPhase(x, now) === 'now');
  const planCard = (p) => {
    const phase = planPhase(p, now);
    const alongside = phase === 'now' ? running.filter((x) => x.id !== p.id) : [];
    const rec = store.doc.plans[p.id];
    const cards = ofPlan(store.doc, 'cards', p.id);
    const results = ofPlan(store.doc, 'results', p.id).length;
    const objectives = objectiveOrder(sdoc).filter(({ node }) => ancestorsOf(node.id).includes(p.id));
    const tt = taskSummary(sdoc, p.id);
    const total = p.start && p.end ? Math.max(1, daysBetween(p.start, p.end)) : 0;
    const gone = total ? Math.max(0, Math.min(1, daysBetween(p.start, now) / total)) : 0;
    const team = (rec?.team ?? []).map((m) => org.staff[m.staffId]);
    const design = designs.find((d) => d.planId === p.id);
    return h('article', { class: `sw-card studio-plan${p.depth ? ' nested' : ''}`, style: `--depth:${p.depth}` },
      h('header', { class: 'studio-plan-top' },
        LevelBadge('plan', { plain: true }),
        h('a', { class: 'studio-plan-name', href: `#${p.id}` }, p.title),
        h('span', { class: 'muted small' }, range(p.start, p.end)),
        phase && h('span', { class: `studio-phase ${phase}` }, PHASE_LABEL[phase]),
        alongside.length > 0 && h('span', { class: 'muted small' }, t('plan.main.alongside', { list: alongside.map((x) => x.title).join(', ') })),
        h('span', { class: 'spacer' }),
        ProgressRing(tt.total ? tt.done / tt.total : 0, { size: 36, label: t('plan.tasksDone', { done: tt.done, n: tt.total }) })),
      total > 0 && h('div', { class: 'sw-plan-time', title: t('plan.overview.ofTheWayThroughIts', { percent: Math.round(gone * 100) }) }, h('i', { style: `width:${gone * 100}%` }), h('b', { style: `left:${gone * 100}%` })),
      objectives.length > 0 && h('div', { class: 'studio-plan-objs' }, objectives.map(({ node, hue }) => h('a', { class: 'studio-obj-chip', href: `strategy.html#${node.id}`, style: `--hue:${hue}` }, node.title))),
      SoarMini(store.doc, p.id, cards, results),
      h('nav', { class: 'studio-plan-tools', 'aria-label': t('plan.main.planningToolsFor', { title: p.title }) },
        TOOL_TABS.filter((tt) => tt.id !== 'home').map((tt) => h('a', { class: `studio-tool${lastTab(p.id) === tt.id ? ' last' : ''}`, href: tabHref(p.id, tt.id), title: tt.blurb }, icon(tt.icon, 15), h('span', {}, tt.label), badgeFor(p.id, tt.id)))),
      h('footer', { class: 'studio-plan-foot' },
        AvatarStack(team, { max: 6, size: 24 }),
        h('span', { class: 'spacer' }),
        h('a', { class: 'btn btn-xs btn-ghost', href: `strategy.html#${p.id}`, title: t('plan.main.opensPlan') }, icon('share', 13), t('plan.main.work')),
        design ? h('a', { class: 'btn btn-xs btn-ghost', href: `plandoc.html#${design.id}` }, icon('brush', 13), design.status === 'published' ? t('plan.main.designPublished') : t('plan.main.design'))
          : h('a', { class: 'btn btn-xs btn-ghost', href: 'plandoc.html', title: t('plan.main.makeADesignedPlanDocument') }, icon('brush', 13), t('plan.main.designIt')),
        h('a', { class: 'btn btn-xs btn-primary', href: tabHref(p.id, lastTab(p.id)) }, lastTab(p.id) === 'home' ? t('plan.change.openThePlan') : `Continue: ${TABS.find((tt) => tt.id === lastTab(p.id))?.label ?? t('plan.swNav.planHome')}`, icon('chevronRight', 13))));
  };
  const badgeFor = (pid, tt) => {
    const k = { soar: ofPlan(store.doc, 'cards', pid).length, change: ofPlan(store.doc, 'toc', pid).length, results: ofPlan(store.doc, 'results', pid).length, assemble: ofPlan(store.doc, 'blocks', pid).length, risks: ofPlan(store.doc, 'risks', pid).filter((r) => r.status !== 'closed').length }[tt];
    return k ? h('small', {}, String(k)) : null;
  };
  return h('div', { class: 'studio-page-body studio-front' },
    // Not "Planning Studio" any more: it is part of Plan (0.2). Mission and vision live in the Framework.
    PluginHeader('studio', { title: t('plan.swNav.frameworkAndPlans'), blurb: t('plan.main.everyPlanYourOrganisationHas'), actions: [
      h('a', { class: 'btn btn-sm btn-ghost', href: 'plandoc.html', title: t('plan.main.opensThePlanDesigner') }, icon('share', 14), t('plan.swNav.planDesigner')),
      h('button', { class: 'btn btn-sm btn-ghost', title: t('plan.main.savePlansAsADashi'), onclick: () => savePlanFile({ strategy: strategy.doc, studio: store.doc, org }) }, icon('download', 14), t('plan.main.savePlanFile')),
      h('button', { class: 'btn btn-sm btn-ghost', title: t('plan.main.addThePlansInA'), onclick: () => openPlanFile({ strategy: strategy.doc, org, apply: (result) => {
        strategy.apply(addPlansOp(result));
        const ops = Object.entries(result.studio).flatMap(([k, items]) => Object.values(items).map((x) => col.add(k, x)));
        if (ops.length) store.apply(col.batch(ops));
        render();
      } }) }, icon('upload', 14), t('plan.main.openPlanFile')),
      h('button', { class: 'btn btn-sm btn-primary', onclick: newPlan }, icon('plus', 14), t('plan.overview.newPlan'))] }),
    !root ? EmptyState({ icon: 'strategy', title: t('plan.main.startWithYourFramework'), text: t('plan.main.plansSitUnderYourOrganisations'), actions: [h('a', { class: 'btn btn-sm btn-primary', href: 'strategy.html#framework' }, t('plan.main.openPlan'))] })
    : !plans.length ? EmptyState({ icon: 'studio', title: t('plan.main.planTogetherHere'), text: t('plan.main.thePlanningStudioIsWhere'),
      steps: [
        { title: t('plan.road.startAPlan'), text: t('plan.main.aNameIsEnoughYou'), action: h('button', { class: 'btn btn-sm btn-primary', onclick: newPlan }, t('plan.overview.newPlan')) },
        { title: t('plan.main.inviteYourTeam'), text: t('plan.main.addPeopleOnThePlans') },
        { title: t('plan.main.sendItToPlan'), text: t('plan.main.objectivesAndGoalsGoInto') },
      ],
      actions: [h('button', { class: 'btn btn-sm btn-ghost', onclick: () => openPlanFile({ strategy: strategy.doc, org, apply: (result) => { strategy.apply(addPlansOp(result)); const ops = Object.entries(result.studio).flatMap(([k, items]) => Object.values(items).map((x) => col.add(k, x))); if (ops.length) store.apply(col.batch(ops)); render(); } }) }, icon('upload', 14), t('plan.overview.openAPlanFile'))] })
    : [
      h('div', { class: 'sw-section-head' }, h('h2', {}, t('plan.overview.plans')), h('span', { class: 'muted small' }, t('plan.main.planTogetherHereThePlans'))),
      h('div', { class: 'studio-plans' }, plans.map(planCard)),
      h('div', { class: 'sw-section-head' }, h('h2', {}, t('plan.main.designedPlans')), h('a', { class: 'small', href: 'plandoc.html' }, t('plan.main.openThePlanDesigner'))),
      designs.length
        ? h('div', { class: 'studio-designs' }, designs.map((d) => h('a', { class: 'sw-card studio-design', href: `plandoc.html#${d.id}` },
          h('span', { class: `studio-design-thumb pd-thumb-${d.template ?? 'modern'}` }),
          h('div', {}, h('strong', {}, sdoc.nodes[d.planId]?.title ?? t('plan.main.aRemovedPlan')), h('span', { class: 'muted small' }, d.status === 'published' ? t('plan.studio.published', { date: d.publishedAt ?? '' }) : t('plan.tree.draft'))))))
        : h('p', { class: 'muted' }, t('plan.main.noDesignedPlansYetThe')),
    ]);
}
const ancestorsOf = (id) => { const out = []; let n = strategy.doc.nodes[id]; while (n?.parentId) { out.push(n.parentId); n = strategy.doc.nodes[n.parentId]; } return out; };

const VIEWS = { home: PlanHome, soar: SoarBoard, s: SoarList, o: SoarList, a: SoarList, r: SoarList, results: Results, assemble: Assemble, change: Change, risks: Risks };

function render() {
  if (ctx.dragging) { ctx.pending = true; return; }
  const route = ctx.route;
  drawSide(route);
  const scroll = main.scrollTop;
  const focused = main.contains(document.activeElement) ? document.activeElement.name : null;
  const sel = focused && document.activeElement.selectionStart;
  if (route.tab === 'framework') main.replaceChildren(Framework());
  else {
    const plan = strategy.doc.nodes[route.planId];
    main.replaceChildren(h('div', { class: `studio-page-body tab-${route.tab}` },
      h('header', { class: 'studio-plan-head' },
        h('div', { class: 'studio-plan-title' },
          h('span', { class: 'plugin-header-icon', 'aria-hidden': 'true' }, icon('studio', 22)),
          h('div', {}, h('div', { class: 'studio-plan-kicker' }, LevelBadge('plan', { long: true }), h('a', { class: 'small', href: '#framework' }, t('plan.main.frameworkAndPlans'))), h('h1', {}, plan.title)),
          h('span', { class: 'spacer' }),
          live.el,
          AvatarStack(ctx.planRecord(plan.id).team.map((tt) => org.staff[tt.staffId]), { max: 8, size: 28 })),
        // The plan's tools are in the left panel (swNav.js), so there are no tabs here to repeat them.
        (route.tab === 'soar' || listSlots(frameworkOf(store.doc, plan.id)).some((q) => q.id === route.tab)) && h('div', { class: 'device-toggle xs studio-soar-views', role: 'radiogroup', 'aria-label': t('plan.main.soarView') },
          [['soar', t('plan.detail.board')], ...listSlots(frameworkOf(store.doc, plan.id)).map((q) => [q.id, q.label])].map(([id, label]) =>
            h('button', { type: 'button', role: 'radio', 'aria-checked': String(route.tab === id), class: route.tab === id ? 'on' : '', onclick: () => ctx.go(tabHref(plan.id, id).slice(1)) }, label)))),
      VIEWS[route.tab](ctx, plan, route.tab)));
    rememberTab(plan.id, route.tab);
  }
  main.scrollTop = scroll;
  if (focused) {
    const el = main.querySelector(`[name="${focused}"]`);
    el?.focus();
    if (el && sel != null && 'setSelectionRange' in el) try { el.setSelectionRange(sel, sel); } catch { /* not a text field */ }
  }
}
ctx.endDrag = () => { ctx.dragging = false; if (ctx.pending) { ctx.pending = false; render(); } };

store.addEventListener('change', render);
strategy.addEventListener('change', render);
window.addEventListener('hashchange', () => { main.scrollTop = 0; render(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    try { e.shiftKey ? store.redo() : store.undo(); } catch { /* someone else removed what that undo touches */ }
  }
});
// Open on the framework and its plans.
if (!location.hash) history.replaceState(null, '', '#framework');
render();
window.studio = ctx;
