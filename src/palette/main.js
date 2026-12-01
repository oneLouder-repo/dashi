import { h } from '../ui/dom.js';

import { Shell } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { autosaveDoc, onDocChange } from '../platform/storage.js';
import { loadOrg, loadStrategy, loadData, loadDashboards } from '../platform/docs.js';
import { migrateStrategy } from '../platform/strategy.js';
import { dashboardFromNode, scorecardDashboard, boardDashboard } from '../platform/dashboards.js';
import { uid } from '../core/ops.js';
import { currentUser } from '../platform/session.js';
import { DashboardsTool } from './DashboardsTool.js';
import { DataTool } from './DataTool.js';
import { HomeTool } from './HomeTool.js';
import { PostcardTool } from './PostcardTool.js';
import { ImpactTool } from './ImpactTool.js';
import { StoriesTool } from './StoriesTool.js';
import { FeedbackTool } from './FeedbackTool.js';
import { FunderReportsTool } from './FunderReportsTool.js';
import { t } from '../i18n/index.js';

/**
 * The Workbench: a suite of mini-tools for bringing people into the
 * data dialogue. Each mini-tool is a function (ctx) → element, listed in
 * MINI_TOOLS. To add one, write the function and add an entry; it gets the
 * same ctx (the org, strategy, data and dashboards, plus helpers).
 *
 * `when(org)` limits a mini-tool to orgs with what it needs (a plugin).
 * The route lives in the URL hash: #home, #dashboards, #<dashboard id>,
 * #data, #postcards, #impact, #stories, #feedback, #reports. (0.2: the Workbench lives inside the
 * Web; podcast publishing is in Listen, and each site chooses what it shows in the Portal.)
 */
const MINI_TOOLS = [
  { id: 'home', name: t('dashboards.tool.name.home'), blurb: t('dashboards.auto.main.everythingInTheDataWorkbench'), icon: 'workbench', render: HomeTool },
  { id: 'dashboards', name: t('dashboards.tool.name.dashboards'), blurb: t('dashboards.auto.main.designPrivateAndPublicDashboards'), about: t('dashboards.auto.main.buildDashboardsFromYourStrategy'), icon: 'chart', render: DashboardsTool },
  { id: 'data', name: t('dashboards.tool.name.data'), blurb: t('dashboards.auto.main.theNumbersBehindTheMeasures'), about: t('dashboards.auto.main.keepTheMonthlyNumbersBehind'), icon: 'timeline', render: DataTool },
  { id: 'postcards', name: t('dashboards.tool.name.postcards'), blurb: t('dashboards.auto.main.shareOneNumberBeautifully'), about: t('dashboards.auto.main.turnAMeasureIntoA'), icon: 'media', render: PostcardTool },
  { id: 'impact', name: t('dashboards.tool.name.impact'), blurb: t('dashboards.auto.impactTool.whatAGiftMakesPossible'), about: t('dashboards.auto.main.aSliderForYourSite'), icon: 'gift', render: ImpactTool },
  { id: 'stories', name: t('dashboards.tool.name.stories'), blurb: t('dashboards.auto.main.wordsChartsAndVoices'), about: t('dashboards.auto.main.tellWhatTheNumbersMean'), icon: 'story', render: StoriesTool },
  { id: 'feedback', name: t('dashboards.tool.name.feedback'), blurb: t('dashboards.auto.main.askReadersWhatTheyMake'), about: t('dashboards.auto.main.aFewShortQuestionsUnder'), icon: 'chats', render: FeedbackTool, isNew: true },
  { id: 'reports', name: t('dashboards.tool.name.reports'), blurb: t('dashboards.auto.main.aFirstDraftFromYour'), about: t('dashboards.auto.main.pickAFunderAPeriod'), icon: 'handshake', render: FunderReportsTool, isNew: true },
];
const COMING = [];

const org = loadOrg();
let strategy = loadStrategy();
const dashboards = new Store(loadDashboards(), applyCollectionOp);
// Strategic data (the road, goal lights, milestones) reads the whole strategy.
const data = new Store(loadData(), applyCollectionOp);
autosaveDoc('dashboards', dashboards, 150);
autosaveDoc('data', data, 150);
const tools = MINI_TOOLS.filter((tx) => !tx.when || tx.when(org));
Shell(document.querySelector('#shell'), { current: 'palette', org });

const app = document.querySelector('#app');
app.classList.add('palette', 'frame');
let side = h('nav');
const main = h('section', { class: 'palette-main' });
app.replaceChildren(side, main);

const ctx = {
  org,
  dashboards,
  data,
  tools,
  coming: COMING,
  get strategy() { return strategy; },
  get route() { return decodeURIComponent(location.hash.slice(1)) || 'home'; },
  go(route) {
    if (location.hash !== `#${route}`) location.hash = route;
    else render();
  },
  /** Make a dashboard (blank, or from an objective or goal) and open it. */
  create(nodeId, { template = null, copyOf = null } = {}) {
    const me = currentUser(org)?.id ?? null;
    const dash = copyOf
      ? (({ id, ...rest }) => ({ ...structuredClone(rest), title: t('dashboards.auto.main.copy', { title: copyOf.title }), visibility: 'private', createdBy: me, widgets: rest.widgets.map((w) => ({ ...w, id: uid('w') })) }))(copyOf)
      : template === 'scorecard'
      ? scorecardDashboard(strategy, me)
      : template === 'board'
      ? boardDashboard(strategy, me, { sites: org.sites })
      : nodeId
      ? dashboardFromNode(strategy, nodeId, me)
      : { title: t('dashboards.auto.dashboardsTool.untitledDashboard'), description: '', visibility: 'private', siteId: null, createdBy: me, widgets: [] };
    const op = dashboards.apply(col.add('dashboards', dash));
    ctx.go(op.id);
  },
  asOf: {},
  render: () => render(),
};

function render() {
  const route = ctx.route;
  const dashList = Object.values(dashboards.doc.dashboards);
  const tool = tools.find((tx) => tx.id === route) ?? (dashboards.doc.dashboards[route] ? tools.find((tx) => tx.id === 'dashboards') : tools[0]);
  const next = SideNav({ label: 'Web', sections: [
    { title: 'Web', items: [
      { label: t('dashboards.auto.main.overview'), sub: t('dashboards.auto.main.everySiteAndWhatIs'), icon: 'home', href: 'pages.html#sites' },
      { label: t('dashboards.auto.main.lookAndFeel'), sub: t('dashboards.auto.main.coloursAndShapes'), icon: 'palette', href: 'pages.html#look' },
    ] },
    { title: t('dashboards.auto.main.data'), items: [
      ...tools.map((tx) => ({ label: tx.name, sub: tx.blurb, icon: tx.icon, href: `#${tx.id}`, on: tx === tool, badge: tx.isNew ? t('dashboards.auto.homeTool.new') : null, badgeClass: 'badge-primary badge-soft' })),
      ...COMING.map((tx) => ({ label: tx.name, sub: t('dashboards.auto.main.comingSoon'), icon: 'plus', disabled: true, title: tx.blurb })),
    ] },
    { title: t('dashboards.auto.dashboardsTool.dashboards'), action: { label: t('dashboards.tool.newDashboard'), onclick: () => ctx.create() }, items: dashList.map((d) => ({
      label: d.title, href: `#${d.id}`, on: route === d.id, badge: d.visibility === 'public' ? t('dashboards.auto.dashboardsTool.public') : t('dashboards.auto.impactTool.private'), badgeClass: d.visibility === 'public' ? 'badge-success badge-soft' : 'badge-ghost',
    })) },
  ] });
  side = swapSide(side, next);

  // Keep the focused field and scroll position across the redraw.
  const scroll = main.scrollTop;
  const active = main.contains(document.activeElement) ? document.activeElement : null;
  const focused = active?.name ?? null;
  const sel = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  // Inner panes that scroll on their own (data-keep-scroll="key") keep their place too.
  const inner = Object.fromEntries([...main.querySelectorAll('[data-keep-scroll]')].map((el) => [el.dataset.keepScroll, el.scrollTop]));
  main.replaceChildren(tool.render(ctx));
  main.scrollTop = scroll;
  for (const el of main.querySelectorAll('[data-keep-scroll]')) el.scrollTop = inner[el.dataset.keepScroll] ?? 0;
  if (focused) {
    const el = main.querySelector(`[name="${focused}"]`);
    el?.focus({ preventScroll: true });
    try { if (sel && el) el.setSelectionRange(...sel); } catch { /* not a text field */ }
  }
}

dashboards.addEventListener('change', render);
data.addEventListener('change', render);
window.addEventListener('hashchange', () => { main.scrollTop = 0; render(); });
// Measures edited in Plan in another tab show up here.
onDocChange('strategy', (doc) => { strategy = migrateStrategy(doc); render(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    const store = ctx.route === 'data' ? data : dashboards;
    e.shiftKey ? store.redo() : store.undo();
  }
});
render();

window.palette = ctx;
