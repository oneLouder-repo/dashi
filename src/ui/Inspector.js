import { h, options } from './dom.js';
import { columnAt, regionAt } from '../lenses/index.js';
import { STRENGTH_WIDTH } from '../display/ConnectorView.js';
import { linksOf, groupsOf } from './mapInfo.js';
import { t } from '../i18n/index.js';

/**
 * A dialog for whatever is selected on the board: an actor or agent, a
 * connector, a group, or several things. Changes apply as you make them.
 * Opens on double-click, Enter, or the Details button on the selection bar.
 */
export function ItemDetails(ctx) {
  const { store, ops, mapView } = ctx;

  const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);

  const layerSelect = (item, update) =>
    h('select', { onchange: (e) => store.apply(update(item.id, { layerId: e.target.value })) },
      options(store.map.layers.map((l) => ({ id: l.id, label: l.name })), item.layerId ?? store.map.layers[0]?.id));

  const categoryOptions = (lens, current) => {
    const list = lens.actorCategories.map((c) => ({ id: c.id, label: c.label }));
    if (!lens.categoryById[current]) list.push({ id: current, label: t('mapper.inspector.unmapped', { current }) });
    return options(list, current);
  };

  const typeOptions = (lens, current) => {
    const list = lens.connectorTypes.map((tt) => ({ id: tt.id, label: tt.label }));
    if (!lens.typeById[current]) list.push({ id: current, label: t('mapper.inspector.unmapped', { current }) });
    return options(list, current);
  };

  const describeDock = (dock) =>
    dock.actorId ? store.map.actors[dock.actorId]?.label || t('mapper.inspector.untitledActor') : t('mapper.inspector.floatingEnd');

  const segmented = (value, choices, onpick) =>
    h('div', { class: 'segmented', role: 'group' },
      choices.map(([id, label]) => h('button', {
        class: id === value ? 'on' : '',
        'aria-pressed': String(id === value),
        onclick: () => id !== value && onpick(id),
      }, label)));

  function renderActor(a) {
    const lens = mapView.lens;
    const region = regionAt(lens, a.place);
    const column = columnAt(lens, a.place);
    const kind = a.kind ?? 'actor';
    return [
      h('h2', {}, kind === 'agent' ? t('mapper.inspector.agent') : t('mapper.inspector.actor')),
      segmented(kind, [['actor', t('mapper.inspector.actor')], ['agent', t('mapper.inspector.agent')]], (k) => store.apply(ops.updateActor(a.id, { kind: k }))),
      field(t('mapper.mapper.name'), h('input', { value: a.label, onchange: (e) => store.apply(ops.updateActor(a.id, { label: e.target.value })) })),
      field(t('mapper.inspector.descriptionOnTheStickyNote'), h('textarea', { rows: 2, maxlength: 280, value: a.meta?.description ?? '', placeholder: t('mapper.inspector.aLineOrTwoWho'),
        onchange: (e) => store.apply(ops.updateActor(a.id, { meta: { ...a.meta, description: e.target.value.trim() } })) })),
      field(t('mapper.inspector.category'), h('select', { onchange: (e) => store.apply(ops.updateActor(a.id, { category: e.target.value })) }, categoryOptions(lens, a.category))),
      field(t('mapper.inspector.region'), h('output', {}, [region?.label, column?.label].filter(Boolean).join(' · ') || t('mapper.inspector.outsideTheLens'))),
      field(t('mapper.inspector.depth'), h('output', { class: 'muted' }, t('mapper.inspector.fromSurfaceExplicitToDeep', { percent: Math.round(a.place.depth * 100) }))),
      field(t('mapper.hoverCard.layer'), h('select', { onchange: (e) => store.apply(ops.batch(ctx.actions.actorsToLayerOps([a.id], e.target.value))) },
        options(store.map.layers.map((l) => ({ id: l.id, label: l.name })), a.layerId ?? store.map.layers[0]?.id))),
      field(t('mapper.inspector.details'), h('textarea', {
        rows: 7,
        value: a.meta?.notes ?? '',
        placeholder: t('mapper.inspector.everythingWorthKnowingHistoryContacts'),
        onchange: (e) => store.apply(ops.updateActor(a.id, { meta: { ...a.meta, notes: e.target.value } })),
      })),
      LinksList(a),
    ];
  }

  // Who this actor is linked to; click one to go to it.
  function LinksList(a) {
    const links = linksOf(store.map, mapView.lens, a.id);
    const groups = groupsOf(store.map, a.id);
    return h('div', { class: 'details-links' },
      h('h3', {}, t('mapper.inspector.linkedTo', { n: links.length })),
      links.length
        ? h('ul', {}, links.map((l) => h('li', {},
            h('span', { class: 'dl-dir', title: l.direction === 'out' ? t('mapper.inspector.fromThisOne') : l.direction === 'in' ? t('mapper.inspector.toThisOne') : t('mapper.inspector.bothWays') }, l.direction === 'out' ? '→' : l.direction === 'in' ? '←' : '↔'),
            l.other ? h('button', { type: 'button', class: 'link-btn', onclick: () => mapView.select([l.other.id]) }, l.other.label || t('mapper.powerTray.untitled')) : h('span', { class: 'muted' }, t('mapper.hoverCard.aFloatingEnd')),
            h('span', { class: 'muted' }, ` · ${l.type}${l.connector.label ? ` · “${l.connector.label}”` : ''}`))))
        : h('p', { class: 'muted' }, t('mapper.inspector.noLinksYetDragFrom')),
      groups.length ? h('p', { class: 'muted' }, t('mapper.inGroups', { n: groups.length, list: groups.map((g) => `“${g.label}”`).join(', ') })) : null);
  }

  function renderConnector(c) {
    const lens = mapView.lens;
    return [
      h('h2', {}, t('mapper.roles.connector')),
      h('p', { class: 'muted' }, `${describeDock(c.from)} → ${describeDock(c.to)}`),
      field(t('mapper.inspector.label'), h('input', { value: c.label, onchange: (e) => store.apply(ops.updateConnector(c.id, { label: e.target.value })) })),
      field(t('mapper.inspector.type'), h('select', { onchange: (e) => store.apply(ops.updateConnector(c.id, { type: e.target.value })) }, typeOptions(lens, c.type))),
      field(t('mapper.inspector.strength'), h('div', { class: 'strength-picker', role: 'radiogroup', 'aria-label': t('mapper.inspector.strength1To5') },
        [1, 2, 3, 4, 5].map((n) => h('button', {
          class: n === (c.strength ?? 3) ? 'on' : '',
          role: 'radio',
          'aria-checked': String(n === (c.strength ?? 3)),
          title: ['', t('mapper.inspector.veryWeak'), t('mapper.inspector.weak'), t('mapper.inspector.medium'), t('mapper.inspector.strong'), t('mapper.inspector.veryStrong')][n],
          onclick: () => store.apply(ops.updateConnector(c.id, { strength: n })),
        }, h('span', { class: 'strength-line', style: `height:${STRENGTH_WIDTH[n]}px` }), String(n))))),
      field(t('mapper.hoverCard.layer'), layerSelect(c, ops.updateConnector)),
      h('button', {
        class: 'btn btn-sm',
        onclick: () => store.apply(ops.batch([
          ops.dockConnector(c.id, 'from', c.to),
          ops.dockConnector(c.id, 'to', c.from),
        ])),
      }, t('mapper.inspector.reverseDirection')),
    ];
  }

  function renderGroup(g) {
    return [
      h('h2', {}, t('mapper.hoverCard.group')),
      field(t('mapper.mapper.name'), h('input', { value: g.label, onchange: (e) => store.apply(ops.updateGroup(g.id, { label: e.target.value })) })),
      field(t('mapper.inspector.description'), h('textarea', { rows: 4, value: g.description ?? '', placeholder: t('mapper.inspector.whoTheyAreAndWhy'),
        onchange: (e) => store.apply(ops.updateGroup(g.id, { description: e.target.value })) })),
      h('p', { class: 'muted' }, t('mapper.members', { n: g.memberIds.length, list: g.memberIds.map((id) => store.map.actors[id]?.label || t('mapper.untitled')).join(', ') })),
      field(t('mapper.hoverCard.layer'), layerSelect(g, ops.updateGroup)),
      h('div', { class: 'inspector-actions' },
        h('button', { class: 'btn btn-sm', title: t('mapper.inspector.moveTheGroupItsActors'), onclick: () => ctx.actions.groupToLayer(g.id) }, t('mapper.inspector.moveToItsOwnLayer')),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => ctx.actions.ungroup(g.id) }, t('mapper.inspector.ungroupKeepsTheActors'))),
    ];
  }

  function renderMulti({ actorIds, connectorIds, groupIds }) {
    const count = actorIds.length + connectorIds.length + groupIds.length;
    return [
      h('h2', {}, t('mapper.inspector.selected', { count })),
      actorIds.length > 1 && h('button', { class: 'btn btn-sm btn-primary', onclick: () => { ctx.actions.groupSelection(); close(); } }, t('mapper.inspector.groupTheseActorsCtrlG')),
      h('p', { class: 'muted' }, t('mapper.inspector.pressDeleteToRemoveThem')),
    ];
  }

  function render() {
    if (body.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return; // don't clobber a field being typed in
    const sel = mapView.selectedItems();
    const count = sel.actorIds.length + sel.connectorIds.length + sel.groupIds.length;
    if (!count) return close();
    let parts;
    if (count > 1) parts = renderMulti(sel);
    else if (sel.actorIds.length) parts = renderActor(store.map.actors[sel.actorIds[0]]);
    else if (sel.connectorIds.length) parts = renderConnector(store.map.connectors[sel.connectorIds[0]]);
    else parts = renderGroup(store.map.groups[sel.groupIds[0]]);
    body.replaceChildren(...parts.filter(Boolean));
    dialog.classList.toggle('wide', sel.actorIds.length === 1 && count === 1);
  }

  const body = h('div', { class: 'item-details-body' });
  const dialog = h('dialog', { class: 'modal item-details' },
    h('div', { class: 'modal-box' },
      body,
      h('div', { class: 'modal-action' },
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: () => { ctx.actions.deleteSelection(); close(); } }, t('mapper.inspector.delete')),
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => close() }, t('mapper.inspector.done')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('mapper.close'))));
  const close = () => { if (dialog.open) dialog.close(); };
  dialog.addEventListener('close', () => {
    mapView.removeEventListener('selection', render);
    store.removeEventListener('change', render);
    dialog.remove();
  });
  document.body.append(dialog);
  render();
  dialog.showModal();
  dialog.querySelector('input')?.focus();
  mapView.addEventListener('selection', render);
  store.addEventListener('change', render);
  body.addEventListener('focusout', () => setTimeout(render));
}
