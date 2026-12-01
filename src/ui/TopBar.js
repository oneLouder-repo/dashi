import { h, options } from './dom.js';
import { exportMap, importMap } from '../persistence/file.js';
import { icon } from './icons.js';
import { MapDetails } from './MapDetails.js';
import { MapHelp } from './MapHelp.js';
import { toast } from './Shell.js';
import { uiAlert, uiPrompt } from './dialog.js';
import { Menu } from './Menu.js';
import { enabledPlugins, linkTo } from '../plugins.js';
import { linkToStrategy, addToAssets, strategyUses } from './MapConnections.js';
import { saveDoc } from '../platform/storage.js';
import { mapDocName } from '../platform/maps.js';
import { t } from '../i18n/index.js';

/**
 * The mapper's top bar, left to right in the order you reach for things:
 *
 *   name · map type        what you're looking at (click the name to rename)
 *   undo redo              history
 *   fit · tidy ▾           arranging the board
 *   View ▾                 the panel and its sections, the board's grid and hover cards, zoom, help
 *   Share ▾                people who can edit it, files and pictures, and the map in
 *                          Strategy, Assets and the Library (File, Connect and People until PR 10)
 *   Works with             Assets and Plan, as in every plugin's ribbon
 *
 * Since PR 10 it is styled like the page ribbon other plugins have, and,
 * like it, has no help button: help is in the top bar (and View ▾).
 */
export function TopBar(el, ctx) {
  const { store, ops, mapView } = ctx;
  const has = (id) => enabledPlugins(ctx.org).some((p) => p.id === id);
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { map, entry } = await importMap(file);
      OpenChoice(ctx, ctx.actions.migrate(map), entry);
    } catch (err) {
      uiAlert(t('mapper.topBar.couldntOpenThatFile', { message: err.message }));
    }
  } });
  ctx.openMapFile = () => fileInput.click();

  // The map's name, as a title (0.2): rename it in Share → Owner and members.
  const name = h('h1', { class: 'map-title', title: t('mapper.topBar.renameItInShareOwner') }, ctx.index.maps[ctx.mapId]?.title ?? '');

  const lensSelect = h('select', { class: 'select select-sm lens-select', 'aria-label': t('mapper.inspectorPanel.mapType'), onchange: (e) => { store.apply(ops.setLens(e.target.value)); requestAnimationFrame(() => ctx.actions.fitView()); } });
  const lensWrap = h('label', { class: 'tb-lens', title: t('mapper.topBar.theMapTypeTheSystems') }, icon('mapTrifold', 16), lensSelect);
  const undo = h('button', { class: 'btn btn-sm btn-ghost btn-square', title: t('mapper.topBar.undoCtrlZ'), 'aria-label': t('mapper.topBar.undo'), onclick: () => store.undo() }, icon('undo', 17));
  const redo = h('button', { class: 'btn btn-sm btn-ghost btn-square', title: t('mapper.topBar.redoCtrlShiftZ'), 'aria-label': t('mapper.topBar.redo'), onclick: () => store.redo() }, icon('redo', 17));

  const tidyBtn = h('button', { class: 'btn btn-sm join-item icon-text', onclick: () => ctx.actions.tidy() }, icon('tidy', 16), h('span', {}, t('mapper.topBar.tidy')));
  const tidyMenu = Menu({ title: t('mapper.topBar.moreWaysToArrange'), className: 'join-item btn-square tidy-more', align: 'start', items: () => [
    { heading: t('mapper.topBar.arrange') },
    { label: t('mapper.topBar.tidyThisMapType'), icon: 'tidy', hint: t('mapper.topBar.spaceTheNotesOutEvenly'), onclick: () => ctx.actions.tidy() },
    { label: t('mapper.topBar.backToMyLayout'), icon: 'undo', hint: t('mapper.topBar.dropTheTidyForThis'), disabled: !ctx.actions.isTidied(), onclick: () => ctx.actions.untidy() },
    'sep',
    { note: t('mapper.topBar.tidyingIsKeptForEach') },
  ] });

  // View: the panel, its sections, and how the board looks.
  const panel = () => ctx.panel;
  const viewMenu = Menu({ label: t('mapper.topBar.view'), icon: 'eye', title: t('mapper.topBar.thePanelItsSectionsThe'), items: () => [
    { label: t('mapper.topBar.foldTheSideNav'), icon: 'sidebar', kbd: '\\', onclick: () => panel().collapse() },
    'sep',
    { heading: t('mapper.topBar.board') },
    { label: t('mapper.topBar.dottedGrid'), checked: ctx.view.grid, onclick: () => ctx.actions.setView({ grid: !ctx.view.grid }) },
    { label: t('mapper.topBar.hoverCards'), checked: ctx.view.hoverCards, hint: t('mapper.topBar.restOnANoteOr'), onclick: () => ctx.actions.setView({ hoverCards: !ctx.view.hoverCards }) },
    'sep',
    { label: t('mapper.topBar.fitTheMap'), icon: 'fit', kbd: 'F', onclick: () => ctx.actions.fitView() },
    { label: t('mapper.topBar.zoomIn'), icon: 'zoomIn', kbd: '+', keepOpen: true, onclick: () => ctx.actions.zoom(1.2) },
    { label: t('mapper.topBar.zoomOut'), icon: 'zoomOut', kbd: '−', keepOpen: true, onclick: () => ctx.actions.zoom(1 / 1.2) },
    'sep',
    { label: t('mapper.topBar.aboutThisMapType'), icon: 'help', hint: t('mapper.topBar.howToReadAndUse'), onclick: () => MapHelp(ctx) },
  ] });

  // Share: who can edit it, copies and pictures, and the map in Dashi's other tools.
  const shareMenu = Menu({ label: t('mapper.topBar.share'), icon: 'share', title: t('mapper.topBar.peopleFilesAndPicturesAnd'), align: 'end', className: 'tb-share', items: () => {
    const sel = mapView.selectedItems();
    const actor = sel.actorIds.length === 1 && sel.connectorIds.length === 0 ? store.map.actors[sel.actorIds[0]] : null;
    const uses = has('strategy') ? strategyUses(ctx.mapId) : [];
    return [
      { heading: t('mapper.topBar.people') },
      { label: t('mapper.topBar.ownerAndMembers'), icon: 'users', hint: t('mapper.topBar.whoCanSeeAndEdit'), onclick: () => MapDetails(ctx) },
      { heading: t('mapper.topBar.file') },
      { label: t('mapper.topBar.saveACopyAsA'), icon: 'download', hint: t('mapper.topBar.toKeepOfflineArchiveOr'), onclick: () => exportMap(store.map, { entry: ctx.index.maps[ctx.mapId], org: ctx.org }) },
      { label: t('mapper.topBar.exportAPicturePng'), icon: 'image', hint: t('mapper.topBar.forDocumentsSlidesAndEmails'), onclick: () => exportPicture(ctx) },
      { label: t('mapper.topBar.openAMapFile'), icon: 'folderOpen', hint: t('mapper.topBar.aDashiMapJsonFile'), onclick: () => fileInput.click() },
      { label: t('mapper.topBar.newMap'), icon: 'plus', onclick: async () => { const tt = await uiPrompt(t('mapper.mapper.name'), t('mapper.mapper.untitledMap'), { title: t('mapper.mapper.newEcosystemMap'), ok: t('mapper.mapper.createMap') }); if (tt?.trim()) ctx.actions.newMap(tt.trim()); } },
      (has('strategy') || has('assets') || has('library')) && 'sep',
      has('strategy') && { heading: t('mapper.topBar.plan') },
      has('strategy') && { label: t('mapper.topBar.linkTheMapToWorkplans'), icon: 'sec-strategy', hint: uses.length ? t('mapper.topBar.used', { n: uses.length, list: [...new Set(uses.map((u) => u.node.title))].slice(0, 3).join(', ') }) : t('mapper.topBar.listItAmongTheirAssets'), onclick: () => linkToStrategy(ctx) },
      has('strategy') && actor && { label: t('mapper.topBar.linkToWorkplansOrTasks', { value: actor.label || 'Untitled' }), icon: actor.kind === 'agent' ? 'agent' : 'actor', onclick: () => linkToStrategy(ctx, { actor }) },
      has('assets') && { heading: t('mapper.topBar.assets') },
      has('assets') && { label: t('mapper.topBar.addTheMapToA'), icon: 'sec-assets', hint: t('mapper.topBar.besideTheOrgsFilesPeople'), onclick: () => addToAssets(ctx) },
      has('assets') && actor && { label: t('mapper.topBar.addToACollection', { value: actor.label || 'Untitled' }), icon: actor.kind === 'agent' ? 'agent' : 'actor', onclick: () => addToAssets(ctx, { actor }) },
      has('assets') && { label: t('mapper.topBar.seeItInTheAsset'), icon: 'arrowsIn', onclick: () => { location.href = linkTo('assets', `#key=${encodeURIComponent(`map:${ctx.mapId}`)}`); } },
      has('library') && { heading: t('mapper.topBar.library') },
      has('library') && { label: ctx.actions.libraryCopy() ? t('mapper.topBar.updateTheCopyInThe') : t('mapper.topBar.keepACopyInThe'), icon: 'sec-library', hint: t('mapper.topBar.asAMapFileYou'), onclick: async () => {
        try { toast((await ctx.actions.saveToLibrary()) === 'added' ? t('mapper.topBar.savedToTheLibraryAs') : t('mapper.topBar.updatedTheMapFileIn')); }
        catch (err) { toast(t('mapper.topBar.couldntSaveToTheLibrary', { message: err.message }), 'error'); }
      } },
      (has('strategy') || has('assets') || has('library')) && { note: t('mapper.topBar.theMapStaysLiveWhere') },
    ];
  } });

  // The zoom level, which also puts the board back to actual size.
  const zoomLevel = h('button', { class: 'btn btn-sm btn-ghost tb-zoom-level', title: t('mapper.topBar.zoomLevelClickForActual'), 'aria-label': t('mapper.topBar.actualSize'), onclick: () => ctx.actions.zoomReset() }, '100%');
  const showZoom = () => { zoomLevel.textContent = `${Math.round((ctx.stage?.scale ?? 1) * 100)}%`; };
  ctx.stage?.addEventListener('camera', showZoom);
  requestAnimationFrame(showZoom);
  el.append(
    h('div', { class: 'tb-group tb-what' }, name, lensWrap),
    h('span', { class: 'topbar-sep' }),
    h('div', { class: 'tb-group' }, undo, redo),
    h('span', { class: 'topbar-sep' }),
    h('div', { class: 'tb-group' },
      h('div', { class: 'tb-zoom', role: 'group', 'aria-label': t('mapper.topBar.zoom') },
        h('button', { class: 'btn btn-sm btn-ghost btn-square', title: t('mapper.topBar.zoomOut2'), 'aria-label': t('mapper.topBar.zoomOut'), onclick: () => ctx.actions.zoom(1 / 1.2) }, icon('zoomOut', 16)),
        zoomLevel,
        h('button', { class: 'btn btn-sm btn-ghost btn-square', title: t('mapper.topBar.zoomIn2'), 'aria-label': t('mapper.topBar.zoomIn'), onclick: () => ctx.actions.zoom(1.2) }, icon('zoomIn', 16))),
      h('button', { class: 'btn btn-sm btn-ghost icon-text', title: t('mapper.topBar.fitTheWholeMapOn'), onclick: () => ctx.actions.fitView() }, icon('fit', 16), h('span', {}, t('mapper.topBar.fit'))),
      h('div', { class: 'join tidy-split', title: t('mapper.topBar.spaceTheNotesOutEvenly2') }, tidyBtn, tidyMenu)),
    h('div', { class: 'spacer' }),
    h('div', { class: 'tb-group' }, viewMenu, shareMenu),
    fileInput,
  );

  const render = () => {
    lensSelect.replaceChildren(...options([...mapView.lenses.values()].map((l) => ({ id: l.id, label: l.name })), store.map.lensId));
    name.textContent = store.map.name || ctx.index.maps[ctx.mapId]?.title || t('mapper.mapper.untitledMap');
    name.title = `${name.textContent}. ${t('mapper.topBar.renameItInShareOwner')}.`;
    undo.disabled = !store.undoStack.length;
    redo.disabled = !store.redoStack.length;
    tidyBtn.classList.toggle('tidied', ctx.actions.isTidied());
    tidyBtn.title = ctx.actions.isTidied() ? t('mapper.topBar.tidiedForThisMapType') : t('mapper.topBar.spaceTheNotesOutEvenly3');
  };
  store.addEventListener('change', render);
  render();
}

async function exportPicture(ctx) {
  try {
    saveDoc(mapDocName(ctx.mapId), ctx.store.map, undefined, { quiet: true });
    const { mapPicture } = await import('../platform/dashiObjects.js');
    const url = await mapPicture(ctx.mapId);
    const a = h('a', { href: url, download: `${(ctx.index.maps[ctx.mapId]?.title || 'map').replace(/[^\w\- ]+/g, '').trim() || 'map'}.png` });
    document.body.append(a);
    a.click();
    a.remove();
  } catch (err) {
    toast(t('mapper.topBar.couldntMakeThePicture', { message: err.message }), 'error');
  }
}

/** After picking a file: open it as a new map, or replace this one. */
export function OpenChoice(ctx, map, entry) {
  const counts = t('mapper.snap.counts', { actors: t('mapper.count.actors', { n: Object.keys(map.actors).length }), links: t('mapper.count.links', { n: Object.keys(map.connectors).length }) });
  const dialog = h('dialog', { class: 'modal' },
    h('div', { class: 'modal-box' },
      h('h3', { class: 'text-lg font-bold' }, t('mapper.topBar.open', { value: entry.title || t('mapper.mapper.untitledMap') })),
      h('p', { class: 'muted' }, `${counts}. ${entry.description || ''}`),
      h('div', { class: 'modal-action' },
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => dialog.close() }, t('mapper.topBar.cancel')),
        h('button', { type: 'button', class: 'btn btn-sm', title: t('mapper.topBar.thisMapsContentsAreReplaced'), onclick: () => { dialog.close(); ctx.actions.replaceWith(map); } }, t('mapper.topBar.replaceThisMap')),
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => { dialog.close(); ctx.actions.openAsNew(map, entry); } }, t('mapper.topBar.openAsANewMap')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('mapper.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
