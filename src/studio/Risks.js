import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Avatar } from '../ui/Shell.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm } from '../ui/dialog.js';
import { openAssetChooser } from '../ui/AssetChooser.js';
import { assetTile } from '../strategy/Assets.js';
import { staffList } from '../platform/org.js';
import { frameworkOf } from '../platform/studio.js';
import {
  RISK_CATEGORIES, RISK_RESPONSES, RISK_STATUSES, RISK_BANDS, LIKELIHOOD, IMPACT,
  riskScore, riskBand, bandFor, blankRisk, riskFromCard, registerOf, heat, reviewDue, threatsNotInRegister,
} from '../platform/risks.js';
import { short, today } from '../strategy/dates.js';
import { t } from '../i18n/index.js';

/**
 * The risk register for a plan: a 5 × 5 heat grid (likelihood across,
 * impact up) that filters the list when a cell is picked, the Threat cards
 * from a SWOT or SCOT board not yet in the register, and the register
 * itself, worst first. A risk opens in the side drawer to edit. Dated risks
 * show on Plan's roadmap as warning signs (see strategy/Road.js).
 */
const labelOf = (list, id) => list.find((x) => x.id === id)?.label ?? '';

/** The score as a Dashi chip: a small rounded rect with the band's colour bar on the right. */
export const ScoreChip = (r) => {
  const band = riskBand(r);
  return h('span', { class: 'risk-chip', style: `--c:${band.color}`, title: t('plan.risk.scoreTitle', { score: riskScore(r), band: band.label }) }, h('b', {}, String(riskScore(r))), band.label);
};

export function Risks(ctx, plan) {
  ctx.views ??= {};
  const view = ctx.views[`risks:${plan.id}`] ??= { cell: null, closed: false };
  const now = today();
  const all = registerOf(ctx.doc, plan.id);
  const grid = heat(all);
  const shown = all.filter((r) => (view.closed || r.status !== 'closed') && (!view.cell || (r.likelihood === view.cell[0] && r.impact === view.cell[1] && r.status !== 'closed')));
  const fw = frameworkOf(ctx.doc, plan.id);
  const threats = fw.results ? [] : threatsNotInRegister(ctx.doc, plan.id);
  const add = (data) => {
    const op = ctx.add('risks', data);
    const id = op?.id ?? Object.values(ctx.doc.risks).filter((r) => r.planId === plan.id).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]?.id;
    if (id) openRisk(ctx, plan, id);
  };
  const pickCell = (l, i) => { view.cell = view.cell && view.cell[0] === l && view.cell[1] === i ? null : [l, i]; ctx.render(); };
  const open = all.filter((r) => r.status !== 'closed');
  const due = open.filter((r) => reviewDue(r, now));

  const heatEl = h('section', { class: 'card card-border bg-base-100 risk-heat-card' }, h('div', { class: 'card-body' },
    h('h2', { class: 'card-title' }, t('plan.risk.heatTitle')),
    h('div', { class: 'risk-heat', role: 'grid', 'aria-label': t('plan.risk.heatTitle') },
      h('span', { class: 'risk-axis-y' }, t('plan.risk.impact')),
      h('div', { class: 'risk-cells' },
        [5, 4, 3, 2, 1].map((i) => [1, 2, 3, 4, 5].map((l) => {
          const n = grid[i - 1][l - 1];
          const band = bandFor(l * i);
          const on = view.cell && view.cell[0] === l && view.cell[1] === i;
          return h('button', { type: 'button', class: `risk-cell${n ? ' has' : ''}${on ? ' on' : ''}`, style: `--c:${band.color}`, role: 'gridcell', 'aria-pressed': String(!!on),
            title: t('plan.risk.cellTitle', { l: labelOf(LIKELIHOOD, l), i: labelOf(IMPACT, i), n }), onclick: () => pickCell(l, i) }, n ? String(n) : '');
        }))),
      h('span', { class: 'risk-axis-x' }, t('plan.risk.likelihood'))),
    h('div', { class: 'risk-bands' }, RISK_BANDS.map((b) => h('span', { style: `--c:${b.color}` }, h('i', {}), b.label))),
    h('p', { class: 'muted small' }, view.cell ? h('button', { class: 'link', onclick: () => { view.cell = null; ctx.render(); } }, t('plan.risk.showAll')) : t('plan.risk.pickACell'))));

  const threatsEl = threats.length > 0 && h('section', { class: 'card card-border bg-base-100 risk-threats' }, h('div', { class: 'card-body' },
    h('h2', { class: 'card-title' }, icon('alert', 16), t('plan.risk.fromYourAnalysis', { name: fw.short })),
    h('p', { class: 'muted small' }, t('plan.risk.threatsNotIn', { n: threats.length })),
    h('ul', { class: 'risk-threat-list' }, threats.map((c) => h('li', {},
      h('span', {}, c.text),
      h('button', { class: 'btn btn-xs', onclick: () => add(riskFromCard(c)) }, icon('plus', 12), t('plan.risk.addToRegister')))))));

  const row = (r) => {
    const owner = r.owner ? ctx.org.staff[r.owner] : null;
    const isDue = reviewDue(r, now);
    return h('li', { class: `risk-row${r.status === 'closed' ? ' closed' : ''}` },
      h('button', { type: 'button', class: 'risk-hit', onclick: () => openRisk(ctx, plan, r.id), 'aria-label': t('plan.risk.openRisk', { title: r.title || t('plan.risk.untitled') }) },
        ScoreChip(r),
        h('span', { class: 'risk-main' },
          h('strong', {}, r.title || t('plan.risk.untitled')),
          h('small', { class: 'muted' }, [labelOf(RISK_CATEGORIES, r.category), labelOf(RISK_RESPONSES, r.response), r.status !== 'open' && labelOf(RISK_STATUSES, r.status)].filter(Boolean).join(' · '))),
        h('span', { class: 'risk-when muted small' }, r.from || r.to ? `${short(r.from ?? r.to)} – ${short(r.to ?? r.from)}` : t('plan.risk.noDates')),
        h('span', { class: `risk-review small${isDue ? ' due' : ''}`, title: isDue ? t('plan.risk.reviewDue') : t('plan.risk.nextReview') }, r.review ? [icon('timeline', 12), short(r.review)] : ''),
        owner ? Avatar(owner, 24) : h('span', { class: 'risk-noowner muted small', title: t('plan.risk.noOwner') }, '—')));
  };

  return h('div', { class: 'risk-page' },
    h('div', { class: 'risk-intro' },
      h('div', {},
        h('h2', {}, t('plan.risk.title')),
        h('p', { class: 'muted' }, t('plan.risk.intro'))),
      h('div', { class: 'risk-tally' },
        h('span', {}, h('strong', {}, String(open.length)), t('plan.risk.openCount')),
        h('span', { class: due.length ? 'due' : '' }, h('strong', {}, String(due.length)), t('plan.risk.dueCount')),
        h('span', {}, h('strong', {}, String(open.filter((r) => riskScore(r) >= 10).length)), t('plan.risk.highCount'))),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => add(blankRisk(plan.id)) }, icon('plus', 14), t('plan.risk.newRisk'))),
    h('div', { class: 'risk-layout' },
      h('div', { class: 'risk-side' }, heatEl, threatsEl),
      h('section', { class: 'risk-register' },
        h('header', { class: 'risk-register-head' },
          h('h3', {}, view.cell ? t('plan.risk.inCell', { l: labelOf(LIKELIHOOD, view.cell[0]), i: labelOf(IMPACT, view.cell[1]) }) : t('plan.risk.register')),
          h('label', { class: 'small' }, h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: view.closed, onchange: (e) => { view.closed = e.target.checked; ctx.render(); } }), ' ', t('plan.risk.showClosed'))),
        shown.length ? h('ol', { class: 'risk-list' }, shown.map(row))
          : h('p', { class: 'empty' }, all.length ? t('plan.risk.noneHere') : t('plan.risk.empty')))));
}

/** Edit one risk in the side drawer. */
export function openRisk(ctx, plan, id) {
  const r = () => ctx.doc.risks[id];
  if (!r()) return;
  const set = (patch) => { ctx.put('risks', id, patch); d.setBody(body()); };
  const card = () => (r().cardId ? ctx.doc.cards[r().cardId] : null);
  const field = (label, control, hint = null) => h('label', { class: 'rf' }, h('span', {}, label), control, hint && h('small', { class: 'muted' }, hint));
  const sel = (key, list, num = false) => h('select', { class: 'select select-sm w-full', name: `rk-${id}-${key}`, onchange: (e) => set({ [key]: num ? Number(e.target.value) : e.target.value || null }) }, options(list, r()[key]));
  const date = (key) => h('input', { class: 'input input-sm w-full', type: 'date', name: `rk-${id}-${key}`, value: r()[key] ?? '', onchange: (e) => set({ [key]: e.target.value || null }) });
  const staff = [{ id: '', label: t('plan.risk.nobodyYet') }, ...staffList(ctx.org).map((s) => ({ id: s.id, label: s.name }))];
  const body = () => h('div', { class: 'result-edit risk-edit' },
    field(t('plan.risk.theRisk'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 2, name: `rk-${id}-title`, placeholder: t('plan.risk.titlePlaceholder'), onchange: (e) => set({ title: e.target.value.trim() }) }, r().title)),
    card() && h('p', { class: 'muted small risk-from-card' }, icon('link', 12), t('plan.risk.fromCard', { text: card().text })),
    h('div', { class: 'rf-grid2' },
      field(t('plan.risk.likelihood'), sel('likelihood', LIKELIHOOD, true)),
      field(t('plan.risk.impact'), sel('impact', IMPACT, true))),
    h('div', { class: 'risk-score-line' }, ScoreChip(r()), h('span', { class: 'muted small' }, t('plan.risk.scoreHint'))),
    h('div', { class: 'rf-grid2' },
      field(t('plan.risk.category'), sel('category', RISK_CATEGORIES)),
      field(t('plan.risk.owner'), h('select', { class: 'select select-sm w-full', name: `rk-${id}-owner`, onchange: (e) => set({ owner: e.target.value || null }) }, options(staff, r().owner ?? ''))),
      field(t('plan.risk.response'), sel('response', RISK_RESPONSES)),
      field(t('plan.risk.statusLabel'), sel('status', RISK_STATUSES))),
    field(t('plan.risk.mitigation'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 3, name: `rk-${id}-mit`, placeholder: t('plan.risk.mitigationPlaceholder'), onchange: (e) => set({ mitigation: e.target.value }) }, r().mitigation ?? '')),
    h('div', { class: 'rf-grid2' },
      field(t('plan.risk.from'), date('from'), t('plan.risk.datesHint')),
      field(t('plan.risk.to'), date('to'))),
    field(t('plan.risk.review'), date('review'), t('plan.risk.reviewHint')),
    field(t('plan.risk.notes'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 2, name: `rk-${id}-detail`, onchange: (e) => set({ detail: e.target.value }) }, r().detail ?? '')),
    h('div', { class: 'rf' }, h('span', {}, t('plan.risk.involves')),
      h('ul', { class: 'asset-tiles' }, (r().assets ?? []).map((a) => assetTile(a, ctx.docs, { remove: () => set({ assets: r().assets.filter((x) => x.id !== a.id) }) }))),
      h('button', { class: 'btn btn-xs', onclick: () => openAssetChooser({
        docs: ctx.docs, node: { title: r().title || t('plan.risk.title') }, current: () => ctx.doc.risks[id]?.assets ?? [],
        onPick: (asset) => set({ assets: [...(ctx.doc.risks[id]?.assets ?? []), asset] }),
      }) }, icon('plus', 13), t('plan.soarList.linkAnAsset')),
      h('small', { class: 'muted' }, t('plan.risk.involvesHint'))));
  const d = Drawer({ title: t('plan.risk.oneRisk'), sub: plan.title, body: body(),
    actions: [
      h('button', { class: 'btn btn-ghost btn-sm text-error', onclick: async () => { if (await uiConfirm(t('plan.risk.removeThisRisk'))) { ctx.remove('risks', id); d.close(); } } }, icon('trash', 14), t('plan.detail.remove')),
      h('button', { class: 'btn btn-primary btn-sm', onclick: () => d.close() }, t('plan.road.done')),
    ] });
}
