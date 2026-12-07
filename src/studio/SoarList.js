import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openAssetChooser } from '../ui/AssetChooser.js';
import { assetTile } from '../strategy/Assets.js';
import { frameworkOf, slotsOf, ofPlan, freeSpot } from '../platform/studio.js';
import { uiConfirm } from '../ui/dialog.js';
import { t } from '../i18n/index.js';
import { riskFromCard } from '../platform/risks.js';
import { openRisk } from './Risks.js';

/**
 * One corner of the situational analysis as a list (Strengths,
 * Opportunities, Aspirations; or Weaknesses and Threats under SWOT): the
 * same cards as on the board, most dotted first, with room to say more and to link
 * the assets behind each one (actors on the map, staff, documents…) using
 * the asset chooser the other plugins use.
 */
export function SoarList(ctx, plan, tab) {
  const fw = frameworkOf(ctx.doc, plan.id);
  const q = fw.slots[tab];
  const cards = ofPlan(ctx.doc, 'cards', plan.id).filter((c) => c.quadrant === tab).sort((a, b) => b.votes.length - a.votes.length || (a.at ?? 0) - (b.at ?? 0));
  const onCanvas = new Set(ofPlan(ctx.doc, 'blocks', plan.id).filter((b) => b.kind === 'card').map((b) => b.ref));
  const text = h('input', { class: 'input input-sm', name: `new-${tab}`, placeholder: t('plan.soarList.aNew', { what: q.one }), 'aria-label': t('plan.soarList.new', { label: q.label }) });
  const add = (e) => {
    e.preventDefault();
    if (!text.value.trim()) return;
    ctx.add('cards', { planId: plan.id, quadrant: tab, text: text.value.trim(), detail: '', ...freeSpot(ctx.doc, plan.id, tab), by: ctx.me?.id ?? null, votes: [], assets: [] });
  };
  // Under SWOT or SCOT, a Threat card can go into the plan's risk register.
  const registers = tab === 'r' && !fw.results;
  const inRegister = new Map(Object.values(ctx.doc.risks ?? {}).filter((r) => r.cardId).map((r) => [r.cardId, r.id]));
  const toRegister = (c) => {
    const op = ctx.add('risks', riskFromCard(c));
    if (op?.id) openRisk(ctx, plan, op.id);
  };
  const toCanvas = (c) => {
    const n = ofPlan(ctx.doc, 'blocks', plan.id).length;
    ctx.add('blocks', { planId: plan.id, kind: 'card', ref: c.id, x: 40, y: 40 + (n % 8) * 100, title: null, strategyId: null });
  };

  return h('div', { class: 'soar-list', style: `--q:${q.color}` },
    h('div', { class: 'soar-list-intro' },
      h('span', { class: 'soar-letter big', 'aria-hidden': 'true' }, q.label[0]),
      h('div', {}, h('h2', {}, q.label), h('p', { class: 'muted' }, q.ask, ' ', q.prompt))),
    h('form', { class: 'join soar-add', onsubmit: add }, text, h('button', { class: 'btn btn-sm btn-primary join-item', type: 'submit' }, icon('plus', 14), t('plan.soarList.add'))),
    !cards.length && h('p', { class: 'empty' }, t('plan.soarList.noYetAddSomeHere', { what: q.label.toLowerCase() })),
    h('ol', { class: 'soar-items' }, cards.map((c) => h('li', { class: 'card card-border bg-base-100 soar-item' }, h('div', { class: 'card-body' },
      h('div', { class: 'soar-item-head' },
        h('span', { class: 'badge badge-sm', title: t('plan.soarList.dotsFromTheSoarBoard') }, `● ${c.votes.length}`),
        h('input', { class: 'input input-sm soar-item-text', name: `t-${c.id}`, value: c.text, 'aria-label': t('plan.soarBoard.card'), onchange: (e) => ctx.put('cards', c.id, { text: e.target.value.trim() }) }),
        h('select', { class: 'select select-xs', name: `q-${c.id}`, 'aria-label': t('plan.soarList.moveTo'), title: t('plan.soarList.moveToAnotherQuadrant'), onchange: (e) => ctx.put('cards', c.id, { quadrant: e.target.value, ...freeSpot(ctx.doc, plan.id, e.target.value) }) },
          options(slotsOf(fw).map((x) => ({ id: x.id, label: x.label })), c.quadrant)),
        h('button', { class: 'btn btn-ghost btn-xs', disabled: onCanvas.has(c.id), title: onCanvas.has(c.id) ? t('plan.soarList.alreadyOnTheAssembleCanvas') : t('plan.soarList.putItOnTheAssemble'), onclick: () => toCanvas(c) }, icon('connect', 13), onCanvas.has(c.id) ? t('plan.soarList.onCanvas') : t('plan.soarList.toCanvas')),
        registers && (inRegister.has(c.id)
          ? h('button', { class: 'btn btn-ghost btn-xs', title: t('plan.risk.openRiskInDrawer'), onclick: () => openRisk(ctx, plan, inRegister.get(c.id)) }, icon('alert', 13), t('plan.risk.inRegister'))
          : h('button', { class: 'btn btn-ghost btn-xs', title: t('plan.risk.toRegisterTitle'), onclick: () => toRegister(c) }, icon('alert', 13), t('plan.risk.toRegister'))),
        h('button', { class: 'btn btn-ghost btn-xs btn-square', title: t('plan.detail.remove'), 'aria-label': t('plan.soarBoard.removeCard'), onclick: async () => { if (await uiConfirm(t('plan.soarBoard.removeThisCard'))) ctx.remove('cards', c.id); } }, '×')),
      h('textarea', { class: 'textarea textarea-sm', name: `d-${c.id}`, rows: 2, placeholder: t('plan.soarList.sayMoreEvidenceExamplesWho'), onchange: (e) => ctx.put('cards', c.id, { detail: e.target.value }) }, c.detail ?? ''),
      h('div', { class: 'soar-assets-row' },
        h('ul', { class: 'asset-tiles' }, (c.assets ?? []).map((a) => assetTile(a, ctx.docs, { remove: () => ctx.put('cards', c.id, { assets: c.assets.filter((x) => x.id !== a.id) }) }))),
        h('button', { class: 'btn btn-xs', onclick: () => openAssetChooser({
          docs: ctx.docs, node: { title: c.text || q.label }, current: () => ctx.doc.cards[c.id]?.assets ?? [],
          onPick: (asset) => ctx.put('cards', c.id, { assets: [...(ctx.doc.cards[c.id]?.assets ?? []), asset] }),
        }) }, icon('plus', 13), t('plan.soarList.linkAnAsset'))))))));
}
