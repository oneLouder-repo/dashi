import { h } from './dom.js';
import { t } from '../i18n/index.js';

/** About this map, its lens, and how to use the mapper. */
export function MapHelp(ctx) {
  const lens = ctx.mapView.lens;
  const entry = ctx.index.maps[ctx.mapId] ?? {};
  const regions = (lens.regions ?? []).filter((r) => r.label);
  const tips = [
    [t('tools.auto.assetChooser.add'), 'Click Actor or Agent in Tools to add one, or drag it onto the board. A adds one where the pointer is; double-click empty board adds one there.'],
    [t('tools.auto.mapHelp.connect'), t('tools.auto.mapHelp.dragFromTheSmallBox')],
    [t('tools.auto.mapHelp.details'), t('tools.auto.mapHelp.doubleClickAnActorAgent')],
    [t('tools.auto.mapHelp.select'), t('tools.auto.mapHelp.dragABoxOnEmpty')],
    [t('tools.auto.mapHelp.dataViz'), t('tools.auto.mapHelp.pressDThenClickAnything')],
    [t('tools.auto.mapHelp.moveAround'), t('tools.auto.mapHelp.scrollOrHoldSpaceTo')],
    [t('tools.auto.mapHelp.panels'), t('tools.auto.mapHelp.dragAPanelByIts')],
    [t('tools.auto.mapHelp.files'), 'Save file keeps a copy of the map as a .dashi-map.json file, to work offline or archive. Open brings one back, as a new map or in place of this one.'],
  ];
  const dialog = h('dialog', { class: 'modal' },
    h('div', { class: 'modal-box map-help' },
      h('h3', {}, entry.title || t('tools.auto.mapHelp.thisMap')),
      entry.description && h('p', {}, entry.description),
      h('h4', {}, t('tools.auto.mapHelp.theLens', { name: lens.name })),
      lens.description && h('p', { class: 'muted' }, lens.description),
      regions.length > 0 && h('dl', { class: 'map-help-regions' }, regions.map((r) => [h('dt', {}, r.label), h('dd', {}, r.hint ?? '')])),
      h('h4', {}, t('tools.auto.mapHelp.usingTheMapper')),
      h('dl', { class: 'map-help-tips' }, tips.map(([t, d]) => [h('dt', {}, t), h('dd', {}, d)])),
      h('div', { class: 'modal-action' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => dialog.close() }, t('tools.auto.assetChooser.close')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('shell.dialog.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
