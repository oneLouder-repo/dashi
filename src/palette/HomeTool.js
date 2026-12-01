import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { measureIndex } from '../platform/strategy.js';
import { dataMonths } from '../platform/data.js';
import { monthLabel } from '../strategy/dates.js';
import { RoadSvg, currentPlan, fitWindow } from '../strategy/Road.js';
import { loadDoc } from '../platform/storage.js';
import { migrateFeedback } from '../platform/feedback.js';
import { linkTo } from '../plugins.js';
import { t } from '../i18n/index.js';

/** The Workbench's front page: what is here, and a way into each mini-tool. */
export function HomeTool(ctx) {
  const dashes = Object.values(ctx.dashboards.doc.dashboards);
  const measures = Object.keys(measureIndex(ctx.strategy));
  const months = dataMonths(ctx.data.doc);
  const answers = Object.keys(migrateFeedback(loadDoc('feedback')).responses).length;
  const reports = Object.values(ctx.dashboards.doc.reports ?? {});
  const plan = currentPlan(ctx.strategy);
  const master = plan;
  const road = master ? RoadSvg(ctx.strategy, master.id, { compact: true, links: false, crop: fitWindow(ctx.strategy, master.id) ?? undefined }) : null;
  const usesStrategy = Object.values(ctx.dashboards.doc.dashboards).filter((d) => d.widgets.some((w) => ['road', 'lights', 'milestones', 'progress'].includes(w.type)));
  const stat = (label, value, hint) => h('div', { class: 'stat-tile' }, h('span', {}, label), h('strong', {}, value), hint && h('small', {}, hint));

  return h('div', {},
    PluginHeader('palette', {
      blurb: t('dashboards.auto.homeTool.toolsForShowingExploringAnd'),
      actions: h('button', { class: 'btn btn-sm btn-primary', onclick: () => ctx.create() }, icon('plus', 14), t('dashboards.auto.homeTool.newDashboard')),
    }),
    h('div', { class: 'stat-tiles' },
      stat(t('dashboards.auto.dashboardsTool.dashboards'), dashes.length, t('dashboards.auto.homeTool.onAPublicSite', { length: dashes.filter((d) => d.visibility === 'public' && d.siteId).length })),
      stat(t('dashboards.auto.homeTool.measures'), measures.length, t('dashboards.auto.homeTool.fromPlan')),
      stat(t('dashboards.auto.homeTool.latestData'), months.length ? monthLabel(months.at(-1)) : t('dashboards.auto.homeTool.noneYet'), t('dashboards.auto.homeTool.monthsRecorded', { length: months.length })),
      stat(t('dashboards.auto.feedbackTool.feedback'), answers, t('dashboards.auto.homeTool.answersToForms', { length: Object.keys(ctx.dashboards.doc.forms ?? {}).length })),
      stat(t('dashboards.auto.funderReportsTool.funderReports'), reports.length, t('dashboards.auto.homeTool.sent', { length: reports.filter((r) => r.status === 'sent').length }))),
    road && h('section', { class: 'wb-strategic card' },
      h('div', {},
        h('h2', {}, t('dashboards.auto.homeTool.yourStrategyInPublic')),
        h('p', {}, t('dashboards.auto.homeTool.theRoadmapTheGoalsTraffic')),
        h('p', { class: 'muted small' }, usesStrategy.length ? t('dashboards.auto.homeTool.inUseOn', { join: usesStrategy.map((d) => d.title).join(', ') }) : t('dashboards.auto.homeTool.notOnADashboardYet')),
        h('div', { class: 'stat-line' },
          h('a', { class: 'btn btn-sm btn-primary', href: `#${usesStrategy[0]?.id ?? 'dashboards'}` }, icon('chart', 14), usesStrategy.length ? t('dashboards.auto.homeTool.open', { title: usesStrategy[0].title }) : t('dashboards.auto.homeTool.pickADashboard')),
          // The roadmap itself lives in Plan: only for people who have it.
          linkTo('strategy', '#roadmap') && h('a', { class: 'btn btn-sm btn-ghost', href: linkTo('strategy', '#roadmap') }, t('dashboards.auto.homeTool.theFullRoadmap')))),
      h('div', { class: 'wb-road' }, road.el)),
    h('h2', {}, t('dashboards.auto.homeTool.miniTools')),
    h('div', { class: 'cards' }, ctx.tools.filter((tx) => tx.id !== 'home').map((tx) =>
      h('a', { class: 'card tool-card', href: `#${tx.id}` },
        h('h3', {}, icon(tx.icon, 22), tx.name),
        h('p', {}, tx.about ?? tx.blurb),
        tx.isNew && h('div', { class: 'stat-line' }, h('span', { class: 'badge badge-sm badge-primary' }, t('dashboards.auto.homeTool.new')))))),
    ctx.coming.length > 0 && h('h2', {}, t('dashboards.auto.homeTool.ideasInTheWorks')),
    ctx.coming.length > 0 && h('ul', { class: 'idea-list' }, ctx.coming.map((tx) => h('li', {}, h('strong', {}, tx.name), ' ', h('span', { class: 'muted' }, tx.blurb)))));
}
