import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Avatar } from '../ui/Shell.js';
import { PeoplePicker } from '../ui/strategyLook.js';
import { strategyOps, rootOf } from '../platform/strategy.js';

import { CONTEXT_KINDS, TEAM_ROLES, QUADRANTS, ofPlan } from '../platform/studio.js';
import { t } from '../i18n/index.js';

/**
 * A plan's home: what it serves (the framework's mission and vision), its
 * dates, the operating context it works in, and the team planning it.
 */
export function PlanHome(ctx, plan) {
  const root = rootOf(ctx.strategy.doc);
  const rec = ctx.planRecord(plan.id);
  const setPlan = (patch) => ctx.strategy.apply(strategyOps.update(plan.id, patch));
  const context = ofPlan(ctx.doc, 'context', plan.id);
  const cards = ofPlan(ctx.doc, 'cards', plan.id);
  const field = (label, control) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, label), control);
  const kindSel = h('select', { class: 'select select-sm', name: 'cx-kind', 'aria-label': t('plan.planHome.kindOfFactor') }, options(CONTEXT_KINDS, 'social'));
  const cxText = h('input', { class: 'input input-sm', name: 'cx-text', placeholder: t('plan.planHome.eGFederalFundingIs'), 'aria-label': t('plan.planHome.contextFactor') });
  const addContext = (e) => {
    e.preventDefault();
    if (!cxText.value.trim()) return;
    ctx.add('context', { planId: plan.id, kind: kindSel.value, text: cxText.value.trim() });
  };
  const inTeam = new Set(rec.team.map((tt) => tt.staffId));
  const setTeam = (team) => ctx.savePlan(plan.id, { team });

  return h('div', { class: 'plan-home' },
    h('section', { class: 'card card-border bg-base-100' }, h('div', { class: 'card-body' },
      h('h2', { class: 'card-title' }, t('plan.planHome.thePlan')),
      h('div', { class: 'plan-fields' },
        field(t('plan.detail.title'), h('input', { class: 'input input-sm', name: 'plan-title', value: plan.title, onchange: (e) => setPlan({ title: e.target.value.trim() || plan.title }) })),
        field(t('plan.detail.starts'), h('input', { class: 'input input-sm', type: 'date', name: 'plan-start', value: plan.start ?? '', onchange: (e) => setPlan({ start: e.target.value || null }) })),
        field(t('plan.planHome.ends'), h('input', { class: 'input input-sm', type: 'date', name: 'plan-end', value: plan.end ?? '', onchange: (e) => setPlan({ end: e.target.value || null }) }))),
      root && h('div', { class: 'serves' },
        h('span', { class: 'fieldset-legend' }, t('plan.planHome.worksToward')),
        root.mission && h('blockquote', {}, h('strong', {}, t('plan.planHome.mission')), root.mission),
        root.vision && h('blockquote', {}, h('strong', {}, t('plan.planHome.vision')), root.vision),
        h('a', { class: 'link small', href: '#framework' }, t('plan.planHome.editTheFramework'))),
      h('div', { class: 'soar-mini big' }, QUADRANTS.map((q) => h('a', { href: `#${plan.id}/${q.id === 'r' ? 'results' : q.id}`, style: `--q:${q.color}` },
        h('strong', {}, cards.filter((c) => c.quadrant === q.id).length), q.label))),
      h('div', { class: 'card-actions' },
        h('a', { class: 'btn btn-sm btn-primary', href: `#${plan.id}/soar` }, icon('workbench', 14), t('plan.planHome.openTheSoarBoard')),
        h('a', { class: 'btn btn-sm', href: `#${plan.id}/assemble` }, icon('connect', 14), t('plan.planHome.assembleObjectivesAndGoals'))))),

    h('section', { class: 'card card-border bg-base-100' }, h('div', { class: 'card-body' },
      h('h2', { class: 'card-title' }, t('plan.planHome.operatingContext')),
      h('p', { class: 'muted' }, t('plan.planHome.whatIsGoingOnAround')),
      h('ul', { class: 'context-list' }, context.map((c) => h('li', {},
        h('select', { class: 'select select-xs', name: `cx-${c.id}-k`, 'aria-label': t('plan.planHome.kind'), onchange: (e) => ctx.put('context', c.id, { kind: e.target.value }) }, options(CONTEXT_KINDS, c.kind)),
        h('input', { class: 'input input-sm', name: `cx-${c.id}`, value: c.text, 'aria-label': t('plan.planHome.contextFactor'), onchange: (e) => ctx.put('context', c.id, { text: e.target.value }) }),
        h('button', { class: 'btn btn-ghost btn-xs btn-square', title: t('plan.detail.remove'), 'aria-label': t('plan.planHome.removeFactor'), onclick: () => ctx.remove('context', c.id) }, '×')))),
      h('form', { class: 'context-add join', onsubmit: addContext }, kindSel, cxText, h('button', { class: 'btn btn-sm join-item', type: 'submit' }, icon('plus', 14), t('plan.soarList.add'))))),

    h('section', { class: 'card card-border bg-base-100' }, h('div', { class: 'card-body' },
      h('h2', { class: 'card-title' }, t('plan.planHome.planningTeam')),
      h('ul', { class: `team-list${rec.team.length > 8 ? ' long' : ''}` }, rec.team.map((tt, i) => {
        const s = ctx.org.staff[tt.staffId];
        return s && h('li', {},
          Avatar(s, 32), h('span', { class: 'team-name', title: [s.name, s.title].filter(Boolean).join(', ') }, h('b', {}, s.name), h('small', { class: 'muted' }, s.title || t('plan.planHome.onTheTeam'))),
          h('select', { class: 'select select-xs team-role', name: `team-${tt.staffId}`, 'aria-label': t('plan.planHome.sRole', { name: s.name }), onchange: (e) => setTeam(rec.team.map((x, j) => (j === i ? { ...x, role: e.target.value } : x))) }, options(TEAM_ROLES, tt.role)),
          h('button', { class: 'btn btn-ghost btn-xs btn-square', title: t('plan.detail.remove'), 'aria-label': t('plan.planHome.remove', { name: s.name }), onclick: () => setTeam(rec.team.filter((_, j) => j !== i)) }, '×'));
      })),
      // Big teams: search and team filters in one picker, instead of a long dropdown.
      PeoplePicker({ org: ctx.org, label: t('plan.planHome.planningTeam'), selected: rec.team.map((tt) => tt.staffId), chips: 0,
        onChange: (ids) => setTeam([...rec.team.filter((tt) => ids.includes(tt.staffId)), ...ids.filter((id) => !inTeam.has(id)).map((staffId) => ({ staffId, role: 'member' }))]) }),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('plan.planHome.facilitationNotes')),
        h('textarea', { class: 'textarea textarea-sm', name: 'plan-notes', rows: 3, placeholder: t('plan.planHome.sessionsAgreementsWhoIsDoing'), onchange: (e) => ctx.savePlan(plan.id, { notes: e.target.value }) }, rec.notes ?? '')))));
}
