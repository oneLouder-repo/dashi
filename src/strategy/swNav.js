import { h } from '../ui/dom.js';
import { linkTo } from '../plugins.js';
import { plansOf, ofPlan } from '../platform/studio.js';
import { t } from '../i18n/index.js';

/**
 * The one left panel of Plan (0.2), the same on every page of it
 * (strategy.html, studio.html, plandoc.html), laid out like the mapper's
 * tool panel: sections of tools that fold, always in the same order, so
 * nothing appears or moves as you go.
 *
 *   Tools             Overview, Framework, Strategic data, Workplan completion, Roadmap, Plan designer
 *   Planning Studio   a plan picker, then that plan's tools: home, SOAR, Assemble, Theory of change, Results
 *   …                 whatever the page adds (the theory's layers, the plan documents)
 *
 *   swSections({ page: 'strategy'|'studio'|'plandoc', tab, planId, strategy, studio, extra })
 */
export const SW_TOOLS = [
  { id: 'overview', label: t('plan.swNav.overview'), icon: 'home', sub: t('plan.swNav.plansObjectivesTheSunburst') },
  { id: 'framework', label: t('plan.swNav.framework'), icon: 'strategy', sub: t('plan.swNav.theOutlineGoalsToTasks') },
  { id: 'data', label: t('plan.swNav.strategicData'), icon: 'chart', sub: t('plan.swNav.measuresAndTheirNumbers') },
  { id: 'completion', label: t('plan.swNav.workplanCompletion'), icon: 'timeline', sub: t('plan.swNav.trafficLightsAndTasksDone') },
  { id: 'roadmap', label: t('plan.swNav.roadmap'), icon: 'mapTrifold', sub: t('plan.swNav.theRoadAheadSignposted') },
];
export const STUDIO_TOOLS = [
  { id: 'home', label: t('plan.swNav.planHome'), icon: 'home', count: null, sub: t('plan.swNav.datesContextAndTeam') },
  { id: 'soar', label: t('plan.swNav.soarBoard'), icon: 'workbench', count: 'cards', sub: t('plan.swNav.strengthsToResults') },
  { id: 'assemble', label: t('plan.swNav.assemble'), icon: 'connect', count: 'blocks', sub: t('plan.swNav.patchIdeasIntoThePlan') },
  { id: 'change', label: t('plan.swNav.theoryOfChange'), icon: 'flow', count: 'toc', sub: t('plan.swNav.whyItWorksAsLayers') },
  { id: 'results', label: t('plan.swNav.results'), icon: 'chart', count: 'results', sub: t('plan.swNav.outcomesAndIndicators') },
  { id: 'risks', label: t('plan.risk.title'), icon: 'alert', count: 'risks', sub: t('plan.risk.sub') },
];

const PLAN_KEY = 'dashi.sw.plan';
/** The plan the studio tools are for: the open one, else the one picked last, else the first. */
export function studioPlan(strategy, planId = null) {
  const plans = plansOf(strategy);
  if (planId && plans.some((p) => p.id === planId)) { try { localStorage.setItem(PLAN_KEY, planId); } catch { /* private window */ } return planId; }
  let last = null;
  try { last = localStorage.getItem(PLAN_KEY); } catch { /* private window */ }
  return plans.find((p) => p.id === last)?.id ?? plans[0]?.id ?? null;
}

export function swSections({ page, tab = null, planId = null, strategy, studio = null, extra = [], onNewPlan = null }) {
  const here = (p) => page === p;
  const toStrategy = (route) => (here('strategy') ? route : linkTo('strategy', route));
  const toStudio = (route) => (here('studio') ? route : linkTo('studio', route));
  const plans = plansOf(strategy);
  const pid = studioPlan(strategy, planId);
  const studioTab = here('studio') ? tab : null;
  const tools = [
    ...SW_TOOLS.map((tt) => ({
      label: tt.label, sub: tt.sub, icon: tt.icon,
      href: toStrategy(tt.id === 'framework' && planId ? `#${planId}` : `#${tt.id}`),
      on: here('strategy') && tab === tt.id,
    })),
    { label: t('plan.swNav.planDesigner'), sub: t('plan.swNav.pagesToPrintOrPublish'), icon: 'brush', href: linkTo('plandoc'), on: here('plandoc') },
  ];
  const tabHref = (tt) => (pid ? toStudio(`#${pid}${tt === 'home' ? '' : `/${tt}`}`) : toStudio('#framework'));
  const picker = plans.length > 0 && typeof document !== 'undefined' && h('select', {
    class: 'select select-sm sw-plan-pick', 'aria-label': t('plan.swNav.thePlanTheseToolsAre'), title: t('plan.swNav.thePlanTheseToolsAre'),
    onchange: (e) => {
      if (e.target.value === '+') { e.target.value = pid ?? ''; onNewPlan?.(); return; }
      studioPlan(strategy, e.target.value);
      const tt = studioTab && studioTab !== 'framework' ? studioTab : 'home';
      location.href = here('studio') ? `#${e.target.value}${tt === 'home' ? '' : `/${tt}`}` : linkTo('studio', `#${e.target.value}`);
    },
  }, plans.map((p) => h('option', { value: p.id, selected: p.id === pid }, p.title)), onNewPlan && h('option', { value: '+' }, t('plan.swNav.newPlan')));
  const studioItems = [
    { label: t('plan.swNav.frameworkAndPlans'), sub: t('plan.swNav.everyPlanWhereItStands'), icon: 'strategy', href: toStudio('#framework'), on: studioTab === 'framework' },
    // No plan yet: the tools have nothing to open, so each one starts a plan (it used to be a dead link).
    ...STUDIO_TOOLS.map((tt) => (!pid ? {
      label: tt.label, sub: t('plan.swNav.startAPlanFirst'), icon: tt.icon, className: 'side-tool',
      ...(onNewPlan ? { onclick: onNewPlan, title: t('plan.swNav.startAPlanToUse', { label: tt.label }) } : { href: toStudio('#framework') }),
    } : {
      label: tt.label, sub: tt.sub, icon: tt.icon, href: tabHref(tt.id),
      on: !!pid && pid === planId && (studioTab === tt.id || (tt.id === 'soar' && ['s', 'o', 'a', 'r'].includes(studioTab))),
      badge: studio && pid && tt.count ? String(ofPlan(studio, tt.count, pid).length || '') || null : null,
      className: 'side-tool',
    })),
  ];
  return [
    { title: t('plan.swNav.tools'), fold: 'sw-tools', className: 'sw-section', items: tools },
    { title: t('plan.swNav.planningStudio'), fold: 'sw-studio', className: 'sw-section', head: picker || null, items: studioItems,
      action: onNewPlan && !plans.length ? { label: t('plan.overview.newPlan'), onclick: onNewPlan } : null },
    ...extra,
  ];
}
