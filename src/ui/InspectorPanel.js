import { h, options } from './dom.js';
import { icon } from './icons.js';
import { ItemDetails } from './Inspector.js';
import { whereIs, linksOf, endName, groupsOf } from './mapInfo.js';
import { ROLES } from '../systems/roles.js';
import { whatIf } from '../systems/whatIf.js';
import { boardNote, stopBoardNote } from '../systems/boardNote.js';
import { t } from '../i18n/index.js';

/**
 * The Inspector section of the mapper's panel: edit whatever is selected
 * without leaving the board. An actor or agent shows its name and short
 * description (both show on its sticky note), its category and layer;
 * the longer details, links and the rest are in the larger details window
 * (More details, Enter, or double-click). With nothing selected it shows
 * the map itself.
 */
export function InspectorPanel(el, ctx) {
  const { store, ops, mapView } = ctx;
  el.classList.add('inspector-panel');

  const field = (label, control, hint) => h('label', { class: 'ip-field' }, h('span', { class: 'ip-label' }, label), control, hint && h('small', { class: 'ip-hint' }, hint));
  const input = (value, onchange, extra = {}) => h('input', { class: 'input input-sm w-full', value: value ?? '', onchange: (e) => onchange(e.target.value), ...extra });
  const area = (value, onchange, extra = {}) => h('textarea', { class: 'textarea textarea-sm w-full', rows: 3, value: value ?? '', onchange: (e) => onchange(e.target.value), ...extra });
  const select = (opts, value, onchange) => h('select', { class: 'select select-sm w-full', onchange: (e) => onchange(e.target.value) }, options(opts, value));
  const layerOpts = () => store.map.layers.map((l) => ({ id: l.id, label: l.name }));
  const more = () => h('button', { type: 'button', class: 'btn btn-sm btn-ghost ip-more', onclick: () => ItemDetails(ctx) }, icon('notePencil', 15), t('mapper.inspectorPanel.moreDetails'), h('kbd', { class: 'kbd kbd-xs' }, '↵'));

  function actor(a) {
    const lens = mapView.lens;
    const kind = a.kind ?? 'actor';
    const cats = lens.actorCategories.map((c) => ({ id: c.id, label: c.label }));
    if (!lens.categoryById[a.category]) cats.push({ id: a.category, label: t('mapper.inspectorPanel.unmapped', { category: a.category }) });
    const links = linksOf(store.map, lens, a.id);
    const groups = groupsOf(store.map, a.id);
    return [
      h('div', { class: 'ip-kind' },
        h('span', { class: `ip-swatch${kind === 'agent' ? ' agent' : ''}`, style: `background:${lens.categoryById[a.category]?.color ?? '#fff'}` }),
        h('div', { class: 'segmented ip-seg', role: 'group', 'aria-label': t('mapper.inspectorPanel.actorOrAgent') },
          [['actor', t('mapper.inspector.actor')], ['agent', t('mapper.inspector.agent')]].map(([id, label]) => h('button', { type: 'button', class: id === kind ? 'on' : '', 'aria-pressed': String(id === kind), onclick: () => id !== kind && store.apply(ops.updateActor(a.id, { kind: id })) }, label)))),
      field(t('mapper.mapper.name'), input(a.label, (v) => store.apply(ops.updateActor(a.id, { label: v.trim() })), { 'data-focus': 'name' })),
      field(t('mapper.inspector.description'), area(a.meta?.description, (v) => store.apply(ops.updateActor(a.id, { meta: { ...a.meta, description: v.trim() } })), { rows: 3, placeholder: t('mapper.inspector.aLineOrTwoWho'), maxlength: 280 }), t('mapper.inspectorPanel.showsOnTheStickyNote')),
      field(t('mapper.inspector.category'), select(cats, a.category, (v) => store.apply(ops.updateActor(a.id, { category: v })))),
      h('div', { class: 'ip-field' }, h('span', { class: 'ip-label', id: 'ip-roles' }, t('mapper.inspectorPanel.roles')),
        h('div', { class: 'role-toggles', role: 'group', 'aria-labelledby': 'ip-roles' }, ROLES.map((r) => {
          const on = (a.roles ?? []).includes(r.id);
          return h('button', { type: 'button', class: 'chip role-chip', style: `--bar:${r.color}`, 'aria-pressed': String(on), title: r.hint,
            onclick: () => store.apply(ops.updateActor(a.id, { roles: on ? a.roles.filter((x) => x !== r.id) : [...(a.roles ?? []), r.id] })) }, r.label);
        }))),
      field(t('mapper.hoverCard.layer'), select(layerOpts(), a.layerId ?? store.map.layers[0]?.id, (v) => store.apply(ops.batch(ctx.actions.actorsToLayerOps([a.id], v))))),
      h('dl', { class: 'ip-facts' },
        h('dt', {}, t('mapper.hoverCard.zone')), h('dd', {}, whereIs(lens, a)),
        h('dt', {}, t('mapper.inspectorPanel.links')), h('dd', {}, links.length ? `${links.length} · ${links.slice(0, 3).map((l) => l.other?.label || 'floating').join(', ')}${links.length > 3 ? '…' : ''}` : t('mapper.inspectorPanel.noneYet')),
        groups.length ? [h('dt', {}, t('mapper.hoverCard.groups')), h('dd', {}, groups.map((g) => g.label).join(', '))] : null,
        a.meta?.notes ? [h('dt', {}, t('mapper.inspector.details')), h('dd', { class: 'ip-clip' }, a.meta.notes)] : null),
      whatIfPart({ actorIds: [a.id] }, t('mapper.inspectorPanel.whatIfTheyLeft')),
      more(),
    ];
  }

  function connector(c) {
    const lens = mapView.lens;
    const types = lens.connectorTypes.map((tt) => ({ id: tt.id, label: tt.label }));
    if (!lens.typeById[c.type]) types.push({ id: c.type, label: t('mapper.inspectorPanel.unmapped2', { type: c.type }) });
    return [
      h('p', { class: 'ip-title' }, icon('connect', 15), h('span', {}, endName(store.map, c.from), ' → ', endName(store.map, c.to))),
      field(t('mapper.inspector.label'), input(c.label, (v) => store.apply(ops.updateConnector(c.id, { label: v })), { 'data-focus': 'name' })),
      field(t('mapper.inspector.type'), select(types, c.type, (v) => store.apply(ops.updateConnector(c.id, { type: v })))),
      field(t('mapper.inspector.strength'), h('div', { class: 'ip-strength', role: 'radiogroup', 'aria-label': t('mapper.inspector.strength1To5') }, [1, 2, 3, 4, 5].map((n) =>
        h('button', { type: 'button', role: 'radio', class: n === (c.strength ?? 3) ? 'on' : '', 'aria-checked': String(n === (c.strength ?? 3)), title: t('mapper.inspectorPanel.strength', { num: n }), onclick: () => store.apply(ops.updateConnector(c.id, { strength: n })) }, String(n))))),
      field(t('mapper.inspectorPanel.effect'), h('div', { class: 'segmented ip-seg ip-effect', role: 'radiogroup', 'aria-label': t('mapper.inspectorPanel.effectAlongThisLink') },
        [['', t('mapper.inspectorPanel.notSet')], ['+', '+ Same'], ['-', '− Opposite']].map(([id, label]) => {
          const on = (c.polarity ?? '') === id;
          return h('button', { type: 'button', role: 'radio', class: on ? 'on' : '', 'aria-checked': String(on), onclick: () => !on && store.apply(ops.updateConnector(c.id, { polarity: id || null })) }, label);
        })), c.polarity === '-' ? t('mapper.inspectorPanel.moreHereMeansLessThere') : c.polarity === '+' ? t('mapper.inspectorPanel.moreHereMeansMoreThere') : t('mapper.inspectorPanel.forLoopsDoesMoreHere')),
      field(t('mapper.hoverCard.layer'), select(layerOpts(), c.layerId ?? store.map.layers[0]?.id, (v) => store.apply(ops.updateConnector(c.id, { layerId: v })))),
      c.from?.actorId && c.to?.actorId && whatIfPart({ connectorIds: [c.id] }, t('mapper.inspectorPanel.whatIfThisLinkBroke')),
      more(),
    ];
  }

  /*
   * What if… (alpha 0.9, stage 4): a preview of what the network loses if
   * this actor left or this link broke. The board marks it; nothing is deleted.
   */
  let asked = null; // the item whose what-if is showing
  function whatIfPart(drop, label) {
    const id = drop.actorIds?.[0] ?? drop.connectorIds[0];
    if (asked !== id) return h('button', { type: 'button', class: 'btn btn-sm btn-ghost ip-whatif-go', onclick: () => { showWhatIf(drop); asked = id; render(); } }, icon('eyeOff', 15), label);
    const r = whatIf(store.map, drop);
    const name = (x) => store.map.actors[x]?.label || t('mapper.untitled');
    const cut = r.cutOff.flat();
    return h('div', { class: 'ip-whatif', role: 'status' },
      h('p', { class: 'ip-title' }, label),
      h('small', { class: 'ip-hint' }, t('mapper.inspectorPanel.aPreviewOnTheBoard')),
      h('ul', {},
        r.share != null && h('li', {}, r.share >= 0.05 ? h('span', {}, t('mapper.inspectorPanel.sitsOn'), h('b', {}, `${Math.round(r.share * 100)}%`), t('mapper.inspectorPanel.ofTheShortestWaysBetween')) : t('mapper.inspectorPanel.fewOthersGoThroughThem')),
        h('li', {}, cut.length ? h('span', {}, h('b', {}, t('mapper.inspectorPanel.cutOff', { n: cut.length })), `: ${cut.slice(0, 6).map(name).join(', ')}${cut.length > 6 ? '…' : ''}`) : t('mapper.inspectorPanel.noOneWouldBeCut')),
        r.pairsLost > 0 && h('li', {}, t('mapper.inspectorPanel.pairsCouldNoLongerReach', { pairsLost: r.pairsLost })),
        drop.actorIds && h('li', {}, t('mapper.inspectorPanel.linksWouldGoWithThem', { n: r.linksLost.length })),
        r.carriers.length > 0 && h('li', {}, t('mapper.inspectorPanel.moreWouldGoThrough'), r.carriers.map((x) => name(x.id)).join(', '), '.')),
      h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => stopBoardNote() }, t('mapper.inspectorPanel.stopThePreview')));
  }
  function showWhatIf(drop) {
    const r = whatIf(store.map, drop);
    const marks = {};
    for (const x of [...(drop.actorIds ?? []), ...(drop.connectorIds ?? []), ...r.linksLost]) marks[x] = 'gone';
    for (const x of r.cutOff.flat()) marks[x] = 'cut';
    for (const x of r.carriers) marks[x.id] = 'carry';
    mapView.mark(marks);
    boardNote({ text: t('mapper.inspectorPanel.whatIfAPreviewNothing'), key: [['gone', t('mapper.thenNowTray.gone2')], ['cut', t('mapper.inspectorPanel.cutOff2')], ['carry', t('mapper.inspectorPanel.carriesMore')]], onStop: () => { asked = null; mapView.mark(null); render(); } });
  }

  function group(g) {
    return [
      field(t('mapper.inspectorPanel.groupName'), input(g.label, (v) => store.apply(ops.updateGroup(g.id, { label: v })), { 'data-focus': 'name' })),
      field(t('mapper.inspector.description'), area(g.description, (v) => store.apply(ops.updateGroup(g.id, { description: v })), { placeholder: t('mapper.inspector.whoTheyAreAndWhy') })),
      h('p', { class: 'ip-hint' }, t('mapper.members', { n: g.memberIds.length, list: g.memberIds.map((id) => store.map.actors[id]?.label || t('mapper.untitled')).join(', ') })),
      h('div', { class: 'ip-actions' },
        h('button', { type: 'button', class: 'btn btn-sm', title: t('mapper.inspector.moveTheGroupItsActors'), onclick: () => ctx.actions.groupToLayer(g.id) }, t('mapper.inspector.moveToItsOwnLayer'))),
      more(),
    ];
  }

  function several({ actorIds, connectorIds, groupIds }) {
    const n = actorIds.length + connectorIds.length + groupIds.length;
    return [
      h('p', { class: 'ip-title' }, t('mapper.inspectorPanel.selected', { num: n })),
      h('p', { class: 'ip-hint' }, [actorIds.length && t('mapper.count.actors', { n: actorIds.length }), connectorIds.length && t('mapper.count.links', { n: connectorIds.length }), groupIds.length && t('mapper.count.groups', { n: groupIds.length })].filter(Boolean).join(' · ')),
      actorIds.length > 1 && field(t('mapper.inspectorPanel.moveToLayer'), select([{ id: '', label: t('mapper.inspectorPanel.chooseALayer') }, ...layerOpts()], '', (v) => v && store.apply(ops.batch(ctx.actions.actorsToLayerOps(actorIds, v))))),
      h('div', { class: 'ip-actions' },
        actorIds.length > 1 && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => ctx.actions.groupSelection() }, t('mapper.inspectorPanel.groupThem')),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => ctx.actions.deleteSelection() }, icon('trash', 14), t('mapper.inspector.delete'))),
    ];
  }

  function nothing() {
    const entry = ctx.index.maps[ctx.mapId] ?? {};
    const map = store.map;
    const actors = Object.values(map.actors);
    return [
      h('p', { class: 'ip-title' }, icon('mapTrifold', 15), h('span', {}, entry.title || t('mapper.inspectorPanel.thisMap'))),
      field(t('mapper.inspectorPanel.mapDescription'), area(entry.description, (v) => ctx.actions.updateEntry({ description: v }), { rows: 3, placeholder: t('mapper.inspectorPanel.whatThisMapIsFor') })),
      h('dl', { class: 'ip-facts' },
        h('dt', {}, t('mapper.inspectorPanel.mapType')), h('dd', {}, mapView.lens.name),
        h('dt', {}, t('mapper.inspectorPanel.onTheMap')), h('dd', {}, t('mapper.inspectorPanel.actorsAgentsLinks', { n: actors.filter((a) => a.kind !== 'agent').length, n2: actors.filter((a) => a.kind === 'agent').length, n3: Object.keys(map.connectors).length })),
        h('dt', {}, t('mapper.inspectorPanel.layout')), h('dd', {}, ctx.actions.isTidied() ? t('mapper.inspectorPanel.tidiedForThisMapType') : t('mapper.inspectorPanel.asPlacedByHand'))),
      h('p', { class: 'ip-hint' }, t('mapper.inspectorPanel.selectAStickyNoteLink')),
    ];
  }

  function render() {
    // Don't redraw under someone typing.
    if (el.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const sel = mapView.selectedItems();
    const n = sel.actorIds.length + sel.connectorIds.length + sel.groupIds.length;
    const parts = n > 1 ? several(sel)
      : sel.actorIds.length ? actor(store.map.actors[sel.actorIds[0]])
        : sel.connectorIds.length ? connector(store.map.connectors[sel.connectorIds[0]])
          : sel.groupIds.length ? group(store.map.groups[sel.groupIds[0]])
            : nothing();
    el.replaceChildren(...parts.flat(Infinity).filter(Boolean));
  }

  mapView.addEventListener('selection', () => { if (asked && !mapView.selection.has(asked)) stopBoardNote(); render(); });
  store.addEventListener('change', render);
  el.addEventListener('focusout', () => setTimeout(render));
  render();
  return { render, focusName: () => el.querySelector('[data-focus="name"]')?.focus() };
}
