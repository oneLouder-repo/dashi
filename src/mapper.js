import { Stage } from './core/Stage.js';
import { Store } from './core/Store.js';
import { ops, uid, ACTOR_SIZE } from './core/ops.js';
import { MapView } from './display/MapView.js';
import { lensBounds, loadLenses, unproject, regionAt } from './lenses/index.js';
import { tidyPlaces } from './lenses/tidy.js';
import { ToolRegistry } from './tools/registry.js';
import SelectTool from './tools/SelectTool.js';
import ConnectTool from './tools/ConnectTool.js';
import PanTool from './tools/PanTool.js';
import DataVizTool from './tools/DataVizTool.js';
import { Toolbar } from './ui/Toolbar.js';
import { TopBar } from './ui/TopBar.js';
import { ItemDetails } from './ui/Inspector.js';
import { SideNav, swapSide } from './ui/SideNav.js';
import { InspectorPanel } from './ui/InspectorPanel.js';
import { HoverCard } from './ui/HoverCard.js';
import { Tooltips } from './ui/Tooltip.js';
import { LayersPanel } from './ui/LayersPanel.js';
import { LabelEditor } from './ui/LabelEditor.js';
import { migrateMap } from './seed.js';
import { Shell } from './ui/Shell.js';
import { h } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { EmptyState } from './ui/EmptyState.js';
import { autosaveDoc, saveDoc } from './platform/storage.js';
import { loadOrg, loadMaps, loadLibrary } from './platform/docs.js';
import { putMedia, mediaUrl } from './platform/media.js';
import { mapFile, fileName, parseMapFile } from './persistence/file.js';
import { OpenChoice } from './ui/TopBar.js';
import { toast } from './ui/Shell.js';
import { enabledPlugins } from './plugins.js';
import { loadMapContent, mapDocName, createMapIn } from './platform/maps.js';
import { currentUser } from './platform/session.js';
import { uiPrompt } from './ui/dialog.js';
import { LoopsPanel } from './systems/LoopsPanel.js';
import { PowerTray } from './systems/PowerTray.js';
import { ThenNowTray } from './systems/ThenNowTray.js';
import { LiveClient } from './systems/live.js';
import { FacilitatePanel } from './systems/FacilitatePanel.js';
import { t } from './i18n/index.js';

const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'mapper', org });

// Which map: mapper.html#<mapId>, else the first map this org has (making one if none).
const index = loadMaps();
let mapId = decodeURIComponent(location.hash.slice(1));
// mapper.html#<mapId>/<actor, connector or group id>: open the map with that item chosen (search results land here).
let focusId = null;
if (mapId.includes('/') && !mapId.startsWith('open=')) [mapId, focusId] = mapId.split('/');
// mapper.html#open=<library item>: open a map file kept in the library.
const openFromLibrary = mapId.startsWith('open=') ? mapId.slice(5) : null;
if (!index.maps[mapId]) {
  mapId = Object.keys(index.maps)[0] ?? createMapIn(index, { title: t('mapper.mapper.ourEcosystem'), ownerId: currentUser(org)?.id }).id;
  history.replaceState(null, '', `#${mapId}`);
}
window.addEventListener('hashchange', () => location.reload());

const lenses = await loadLenses();
const store = new Store(migrateMap(loadMapContent(mapId), lenses));
const stage = new Stage(document.querySelector('#board'));
const mapView = new MapView(stage, store, lenses);

/**
 * Zoom and centre so the whole map fits the board: the lens backdrop and
 * every actor, wide or tall, clear of the docked panels.
 */
let fittedCamera = null;
function fitView() {
  // Fit the notes (so they're as big as they can be), or the whole lens when there are only a few.
  const shown = Object.values(mapView.world.actors);
  const b = shown.length >= 3 ? { x: Infinity, y: Infinity, w: -Infinity, h: -Infinity } : { ...lensBounds(mapView.lens) };
  if (shown.length >= 3) {
    const xs = shown.flatMap((a) => [a.x - a.w / 2, a.x + a.w / 2]), ys = shown.flatMap((a) => [a.y - a.h / 2, a.y + a.h / 2]);
    const m = 40;
    Object.assign(b, { x: Math.min(...xs) - m, y: Math.min(...ys) - m - 30, w: Math.max(...xs) - Math.min(...xs) + m * 2, h: Math.max(...ys) - Math.min(...ys) + m * 2 + 30 });
  }
  for (const a of shown) {
    const x0 = Math.min(b.x, a.x - a.w / 2), y0 = Math.min(b.y, a.y - a.h / 2);
    const x1 = Math.max(b.x + b.w, a.x + a.w / 2), y1 = Math.max(b.y + b.h, a.y + a.h / 2);
    Object.assign(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  const { clientWidth, clientHeight } = stage.svgEl;
  if (!clientWidth || !clientHeight) return;
  const box = stage.svgEl.getBoundingClientRect();
  // The side nav sits beside the board (alpha 0.3), so it covers none of it.
  const left = 0, right = 0;
  void box;
  const pad = 28;
  const w = clientWidth - left - right - pad * 2, h = clientHeight - pad * 2 - 44; // room for the selection bar
  stage.scale = Math.min(1.75, Math.max(0.15, Math.min(w / b.w, h / b.h)));
  stage.moveTo(left + pad + w / 2 - (b.x + b.w / 2) * stage.scale, pad + h / 2 - (b.y + b.h / 2) * stage.scale);
  stage.dispatchEvent('camera');
  fittedCamera = { x: stage.x, y: stage.y, scale: stage.scale };
  // The board stays hidden until it's first fitted, so it never flashes up at full size.
  document.body.classList.remove('board-pending');
}
// Keep it fitted when the window changes size, until someone pans or zooms.
window.addEventListener('resize', () => {
  if (fittedCamera && stage.x === fittedCamera.x && stage.y === fittedCamera.y && stage.scale === fittedCamera.scale) fitView();
});

/**
 * The context every tool and panel receives. Add shared helpers to
 * `actions` rather than reaching into other modules.
 */
/** The board's visible area, in world coordinates. */
function viewRect() {
  const r = stage.svgEl.getBoundingClientRect();
  const a = stage.toWorld(r.left, r.top);
  const b = stage.toWorld(r.right, r.bottom);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

const ctx = {
  stage,
  store,
  ops,
  mapView,
  tools: null,
  ui: { activeLayerId: store.map.layers[0]?.id, editLabel: null },
  /** How the board looks, per browser: the dotted grid and the hover cards. */
  view: (() => { try { return { grid: true, hoverCards: true, ...JSON.parse(localStorage.getItem('dashi.mapper.view') ?? '{}') }; } catch { return { grid: true, hoverCards: true }; } })(),
  actions: {
    addActorAt(x, y, kind = 'actor') {
      const place = unproject(mapView.lens, x, y);
      const op = store.apply(ops.addActor({ place, kind, category: mapView.lens.defaultCategory, layerId: ctx.ui.activeLayerId }));
      mapView.select([op.id]);
      ctx.ui.editLabel(op.id);
    },
    /** Add an actor near the middle of what's on screen, in a free spot. */
    addActorInView(kind = 'actor', near) {
      const v = viewRect();
      const c = near ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
      const taken = Object.values(mapView.world.actors);
      const free = (x, y) => taken.every((a) => Math.abs(a.x - x) > (a.w + ACTOR_SIZE.w) / 2 + 10 || Math.abs(a.y - y) > (a.h + ACTOR_SIZE.h) / 2 + 10);
      let spot = c;
      for (let i = 0, r; i < 400 && !free(spot.x, spot.y); i++) {
        r = 30 + i * 6;
        const tt = i * 2.4;
        spot = { x: c.x + r * Math.cos(tt), y: c.y + r * Math.sin(tt) * 0.6 };
      }
      ctx.actions.addActorAt(spot.x, spot.y, kind);
    },
    /** The lens region under a screen point (for highlighting while dragging a new actor in). */
    regionAtScreen(clientX, clientY) {
      const w = stage.toWorld(clientX, clientY);
      return regionAt(mapView.lens, unproject(mapView.lens, w.x, w.y))?.id ?? null;
    },
    /**
     * Lay the actors out evenly for this lens, each staying in its zone and
     * layer. The layout is kept for this lens only: every actor keeps its own
     * place, so the other lenses (and tidying again) still start from the
     * detail you gave it. One undo puts it back; Untidy drops it.
     */
    tidy() {
      const map = store.map;
      const groupOf = (id) => Object.values(map.groups ?? {}).find((g) => g.memberIds.includes(id))?.id ?? null;
      const actors = Object.values(mapView.world.actors).map((a) => ({ id: a.id, place: a.place, w: a.w, h: a.h }));
      if (!actors.length) return;
      store.apply(ops.arrange(mapView.lens.id, tidyPlaces(mapView.lens, actors, { groupOf })));
    },
    /** Back to where everyone was placed by hand, in this lens. */
    untidy() {
      if (store.map.arrangements?.[mapView.lens.id]) store.apply(ops.arrange(mapView.lens.id, null));
    },
    isTidied: () => !!store.map.arrangements?.[mapView.lens.id],
    /**
     * Ops to move actors to a layer, taking their connectors along: every
     * connector touching one of them that was on that actor's old layer.
     */
    actorsToLayerOps(actorIds, layerId) {
      const map = store.map;
      const base = map.layers[0]?.id;
      const moving = new Set(actorIds);
      const list = actorIds.map((id) => ops.updateActor(id, { layerId }));
      for (const c of Object.values(map.connectors)) {
        const ends = [c.from?.actorId, c.to?.actorId].filter((id) => moving.has(id));
        const travels = ends.some((id) => (map.actors[id].layerId ?? base) === (c.layerId ?? base));
        if (travels && (c.layerId ?? base) !== layerId) list.push(ops.updateConnector(c.id, { layerId }));
      }
      return list;
    },
    /**
     * Move a group, its actors and their connectors onto a new layer named after it.
     * The new layer becomes the active one and pulses, so the move can be seen.
     * A group already alone on a layer of its own isn't given another one.
     */
    groupToLayer(groupId) {
      const map = store.map;
      const g = map.groups[groupId];
      if (!g) return;
      const own = map.layers.find((l) => l.id === g.layerId);
      const alone = own && own.id !== map.layers[0]?.id && Object.values(map.actors).every((a) => (a.layerId === own.id) === g.memberIds.includes(a.id));
      if (alone) {
        mapView.signalLayer(own.id);
        toast(t('mapper.mapper.alreadyHasItsOwnLayer', { group: g.label || t('mapper.mapper.thisGroup'), name: own.name }));
        return;
      }
      const layerId = uid('layer');
      const name = g.label || t('mapper.hoverCard.group');
      const list = [
        ops.addLayer({ id: layerId, name }),
        ...ctx.actions.actorsToLayerOps(g.memberIds, layerId),
        ops.updateGroup(g.id, { layerId }),
      ];
      ctx.ui.activeLayerId = layerId;
      store.apply(ops.batch(list));
      /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog.item-details[open]'))?.close();
      mapView.select([]);
      mapView.signalLayer(layerId);
      toast(t('mapper.mapper.movedToItsOwnLayer', { name }));
    },
    deleteSelection() {
      const items = mapView.selectedItems();
      if (!items.actorIds.length && !items.connectorIds.length && !items.groupIds.length) return;
      store.apply(ops.removeItems(store.map, items));
      mapView.select([]);
    },
    fitView,
    zoom(factor) {
      const r = stage.svgEl.getBoundingClientRect();
      stage.zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2);
    },
    /** Back to actual size (100%), keeping the middle of the board where it is. */
    zoomReset() {
      const r = stage.svgEl.getBoundingClientRect();
      stage.zoomAt(1 / stage.scale, r.left + r.width / 2, r.top + r.height / 2);
    },
    setView(patch) {
      Object.assign(ctx.view, patch);
      try { localStorage.setItem('dashi.mapper.view', JSON.stringify(ctx.view)); } catch { /* private window */ }
      paintGrid();
      if (ctx.hoverCard) ctx.hoverCard.enabled = ctx.view.hoverCards;
    },
    /** The library item holding this map's file copy, if there is one. */
    libraryCopy: () => (ctx.actions.hasLibrary() ? Object.values(loadLibrary().items).find((it) => it.mapId === mapId && it.kind === 'file') ?? null : null),
    groupSelection() {
      const { actorIds } = mapView.selectedItems();
      if (actorIds.length < 2) return;
      const op = store.apply(ops.addGroup({ label: t('mapper.mapper.newGroup'), memberIds: actorIds, layerId: ctx.ui.activeLayerId }));
      mapView.select([op.id]);
    },
    ungroup(id) {
      store.apply(ops.removeGroup(id));
      mapView.select([]);
    },
    migrate: (map) => migrateMap(map, lenses),
    /** Replace this map's contents with a map from a file (keeps its name and place in the list). */
    replaceWith(map) {
      store.load({ ...map, id: mapId, name: index.maps[mapId].title });
      mapView.select([]);
      requestAnimationFrame(fitView);
    },
    /** Add a map from a file to this org, as a new map, and open it. */
    openAsNew(map, entry) {
      const created = createMapIn(index, { title: entry.title || t('mapper.mapper.openedMap'), ownerId: currentUser(org)?.id, content: structuredClone(map) });
      if (entry.description) { index.maps[created.id].description = entry.description; saveDoc('maps', index); }
      saveDoc(mapDocName(mapId), store.map);
      location.hash = created.id;
    },
    openDetails() { if (mapView.selection.size) ItemDetails(ctx); },
    addLayer() {
      // Active first, so the layers list draws with the new one chosen.
      ctx.ui.activeLayerId = uid('layer');
      store.apply(ops.addLayer({ id: ctx.ui.activeLayerId, name: t('mapper.mapper.layer', { num: String(store.map.layers.length + 1) }) }));
    },
    /** Make a new map in this org and open it. */
    newMap(title) {
      const entry = createMapIn(index, { title, ownerId: currentUser(org)?.id, lensId: store.map.lensId });
      saveDoc(mapDocName(mapId), store.map);
      location.hash = entry.id;
    },
    openMap(id) {
      saveDoc(mapDocName(mapId), store.map);
      location.hash = id;
    },
    /** Is the library on for this org (so maps can be kept there as files)? */
    hasLibrary: () => enabledPlugins(org).some((p) => p.id === 'library'),
    /**
     * Keep this map as a file in the library: a Dashi map file, tagged
     * "ecosystem map". Saving again replaces the file on the same item.
     */
    async saveToLibrary() {
      const entry = index.maps[mapId];
      const data = mapFile(store.map, { entry, org });
      const file = new File([JSON.stringify(data, null, 2)], fileName(entry.title), { type: 'application/json' });
      const mediaId = await putMedia(file, { kind: 'document' });
      const lib = loadLibrary();
      const existing = Object.values(lib.items).find((it) => it.mapId === mapId && it.kind === 'file');
      const stamp = Date.now();
      const info = { mediaId, name: file.name, size: file.size, type: 'application/json' };
      if (existing) Object.assign(existing, { file: info, updatedAt: stamp, meta: { ...existing.meta, title: entry.title, abstract: entry.description ?? existing.meta.abstract } });
      else {
        const id = uid('doc');
        lib.items[id] = {
          id, kind: 'file', mapId, folderId: null, tags: ['ecosystem map'], file: info,
          meta: { type: 'dataset', title: entry.title, creators: [], issued: new Date().toISOString().slice(0, 10), keywords: [], language: 'en', abstract: entry.description ?? '', publisher: org.name },
          createdAt: stamp, updatedAt: stamp, createdBy: currentUser(org)?.id ?? null,
        };
      }
      saveDoc('library', lib);
      return existing ? 'replaced' : 'added';
    },
    /** Change the map's title, description, owner or members. */
    updateEntry(patch) {
      Object.assign(index.maps[mapId], patch, { updatedAt: new Date().toISOString().slice(0, 10) });
      saveDoc('maps', index);
      if (patch.title) store.map.name = patch.title;
    },
  },
  org,
  index,
  get mapId() { return mapId; },
};

ctx.tools = new ToolRegistry(ctx).register(SelectTool).register(ConnectTool).register(PanTool).register(DataVizTool);
ctx.ui.editLabel = LabelEditor(ctx);

// Alpha 0.3: the mapper uses the platform side nav, like every other plugin:
// Tools, Layers, Inspector and Maps as folding sections. Folded, it's the
// same icon rail (with tooltips) as everywhere else, so no tuck-away of its own.
const toolsEl = h('ul');
const layersEl = h('div', { class: 'side-layers' });
const inspectorEl = h('div', { class: 'side-inspector' });
const loopsEl = h('div', { class: 'side-loops' });
const facilitateEl = h('div', { class: 'side-facilitate' });
const newMapItem = { label: t('mapper.mapper.newMap'), sub: t('mapper.mapper.startAnEmptyMap'), icon: 'plus', onclick: async () => { const title = await uiPrompt(t('mapper.mapper.name'), t('mapper.mapper.untitledMap'), { title: t('mapper.mapper.newEcosystemMap'), ok: t('mapper.mapper.createMap') }); if (title?.trim()) ctx.actions.newMap(title.trim()); } };
const mapItems = () => Object.values(index.maps).map((m) => ({ label: m.title || t('mapper.mapper.untitledMap'), sub: m.id === mapId ? t('mapper.mapper.openNow') : (m.description || t('mapper.mapper.ecosystemMap')).split(/[.\n]/)[0], icon: 'mapTrifold', href: `#${m.id}`, on: m.id === mapId }));
const sideHost = document.querySelector('#mapside');
let side = null;
const drawSide = () => {
  const next = SideNav({ label: t('mapper.mapper.ecosystem'), sections: [
    { title: t('mapper.mapper.tools'), menu: toolsEl },
    { title: t('mapper.mapper.layers'), body: layersEl, action: { icon: 'plus', label: t('mapper.mapper.addLayer'), onclick: () => ctx.actions.addLayer() } },
    { title: t('mapper.mapper.inspector'), body: inspectorEl },
    { title: t('mapper.mapper.facilitate'), body: facilitateEl },
    { title: t('mapper.mapper.loops'), body: loopsEl },
    // Alpha 0.9: systems views open in a tray beside the board; the map itself doesn't move.
    { title: t('mapper.mapper.views'), items: [
      { label: t('mapper.mapper.powerAndInterest'), sub: t('mapper.mapper.whoShapesThisWorkWho'), icon: 'chart', onclick: () => PowerTray(ctx) },
      { label: t('mapper.mapper.thenAndNow'), sub: t('mapper.mapper.snapshotsAndWhatChangedSince'), icon: 'timeline', onclick: () => ThenNowTray(ctx) },
    ] },
    { title: t('mapper.mapper.maps'), items: [...mapItems(), newMapItem] },
  ] });
  if (side) side = swapSide(side, next); else { side = next; sideHost.append(side); }
};
drawSide();
document.addEventListener('dashi:map-renamed', drawSide);
document.addEventListener('dashi:side-fold', () => requestAnimationFrame(() => { stage.dispatchEvent('camera'); }));
/** What the rest of the mapper asks of its panel: open a section, fold the nav. */
ctx.panel = {
  el: sideHost,
  reveal(title) {
    const nav = sideHost.querySelector('.side-nav');
    if (nav?.classList.contains('folded')) nav.querySelector('.side-fold')?.click();
    const sec = [...sideHost.querySelectorAll('.side-section')].find((s) => s.querySelector('.side-title-text')?.textContent.toLowerCase() === String(title).toLowerCase());
    if (sec?.classList.contains('section-folded')) sec.querySelector('.side-section-fold')?.click();
    sec?.scrollIntoView({ block: 'nearest' });
  },
  collapse() { sideHost.querySelector('.side-fold')?.click(); },
};
Toolbar(toolsEl, ctx);
ctx.inspector = InspectorPanel(inspectorEl, ctx);
TopBar(document.querySelector('#topbar'), ctx);
LayersPanel(layersEl, ctx);
ctx.loops = LoopsPanel(loopsEl, ctx);
// No selection bar at the bottom any more (alpha 0.3): the inspector in the side nav has it all.
ctx.hoverCard = HoverCard(ctx);
ctx.hoverCard.enabled = ctx.view.hoverCards;
Tooltips('#topbar, .selection-bar');

// The dotted grid moves and scales with the board.
function paintGrid() {
  const el = stage.svgEl;
  el.classList.toggle('dotted', !!ctx.view.grid);
  if (!ctx.view.grid) return;
  let step = 28 * stage.scale;
  while (step < 14) step *= 2;
  el.style.backgroundSize = `${step}px ${step}px`;
  el.style.backgroundPosition = `${stage.x % step}px ${stage.y % step}px`;
}
stage.addEventListener('camera', paintGrid);
// Far out, notes show only their names, large; close in, the full note.
const FAR_BELOW = 0.62;
stage.addEventListener('camera', () => stage.svgEl.classList.toggle('far', stage.scale < FAR_BELOW));
paintGrid();

ctx.tools.use('select');
mapView.sync();
fitView();
setTimeout(() => document.body.classList.remove('board-pending'), 800);
// Fonts and the panel can still shift things on the first frames: fit again once they settle.
requestAnimationFrame(() => requestAnimationFrame(() => { if (!fittedCamera || (stage.x === fittedCamera.x && stage.y === fittedCamera.y && stage.scale === fittedCamera.scale)) fitView(); }));
document.fonts?.ready.then(() => { if (fittedCamera && stage.x === fittedCamera.x && stage.y === fittedCamera.y && stage.scale === fittedCamera.scale) fitView(); });
if (focusId && (store.map.actors[focusId] || store.map.connectors[focusId] || store.map.groups?.[focusId])) {
  history.replaceState(null, '', `#${mapId}`);
  setTimeout(() => arriveAt(focusId), 450);
}
/**
 * Opening the map at an item (d, 2026-11-27): bring it to the middle of the
 * board without changing the zoom much, choose it, and for about four seconds
 * let it pulse while everything else dims, so the eye lands on it.
 */
function arriveAt(id) {
  const w = mapView.world;
  const actorIds = w.actors[id] ? [id] : w.connectors[id] ? [w.connectors[id].from, w.connectors[id].to] : w.groups[id]?.memberIds ?? [];
  const boxes = actorIds.map((a) => w.actors[a]).filter(Boolean);
  if (boxes.length) {
    const x0 = Math.min(...boxes.map((a) => a.x - a.w / 2)), x1 = Math.max(...boxes.map((a) => a.x + a.w / 2));
    const y0 = Math.min(...boxes.map((a) => a.y - a.h / 2)), y1 = Math.max(...boxes.map((a) => a.y + a.h / 2));
    const { clientWidth: cw, clientHeight: ch } = stage.svgEl;
    // Arrive close on it, hold a beat, then ease out to take in the map
    // around it (d, 2026-11-27): ending well short of close-up, but never
    // further out than the fitted view.
    const fit = stage.scale;
    const close = Math.max(fit, Math.min(1.2, (cw * 0.6) / Math.max(1, x1 - x0), (ch * 0.6) / Math.max(1, y1 - y0)));
    const far = Math.max(fit, Math.min(close * 0.45, (cw * 0.16) / Math.max(1, x1 - x0)));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const at = (sc) => { stage.scale = sc; stage.moveTo(cw / 2 - cx * sc, ch / 2 - cy * sc); stage.dispatchEvent('camera'); };
    at(close);
    cancelAnimationFrame(arriveAt.frame);
    clearTimeout(arriveAt.hold);
    const reduce = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (far < close - 0.01) {
      if (reduce) at(far);
      else arriveAt.hold = setTimeout(() => {
        const t0 = performance.now(), dur = 2400;
        const ease = (tt) => (tt < 0.5 ? 4 * tt * tt * tt : 1 - (-2 * tt + 2) ** 3 / 2);
        const step = (now) => {
          const tt = Math.min(1, (now - t0) / dur);
          // Zoom in log space, so the speed feels even.
          at(Math.exp(Math.log(close) + (Math.log(far) - Math.log(close)) * ease(tt)));
          if (tt < 1) arriveAt.frame = requestAnimationFrame(step);
        };
        arriveAt.frame = requestAnimationFrame(step);
      }, 900);
      // Any touch or wheel on the board stops the camera where it is.
      const stop = () => { clearTimeout(arriveAt.hold); cancelAnimationFrame(arriveAt.frame); };
      stage.svgEl.addEventListener('pointerdown', stop, { once: true });
      stage.svgEl.addEventListener('wheel', stop, { once: true, passive: true });
    }
  }
  mapView.select([id]);
  ctx.panel?.reveal('inspector');
  if (ctx.tools.active?.id === 'dataviz') { mapView.signalActor(id); return; } // the data view's own focus stays
  mapView.focus([id, ...actorIds]);
  mapView.signalActor(id);
  stage.svgEl.classList.add('arrival');
  clearTimeout(arriveAt.timer);
  const end = () => {
    clearTimeout(arriveAt.timer);
    stage.svgEl.removeEventListener('pointerdown', end);
    if (!stage.svgEl.classList.contains('arrival')) return;
    stage.svgEl.classList.remove('arrival');
    if (ctx.tools.active?.id !== 'dataviz') mapView.focus(null);
  };
  arriveAt.timer = setTimeout(end, 5200);
  stage.svgEl.addEventListener('pointerdown', end);
}
autosaveDoc(mapDocName(mapId), store);
// Alpha 0.9: facilitation mode. While a live session is open, changes travel as small ops instead.
ctx.live = LiveClient(ctx);
FacilitatePanel(facilitateEl, ctx, ctx.live);
// The map's name and its title in the org's list of maps stay the same.
store.map.name = index.maps[mapId].title;
store.addEventListener('change', (e) => {
  // A whole map arriving (a live session joined or left) keeps the title in the list of maps.
  if (e.op?.op === 'load') store.map.name = index.maps[mapId].title;
  else if (store.map.name && store.map.name !== index.maps[mapId].title) ctx.actions.updateEntry({ title: store.map.name });
  drawEmptyHint();
});

/*
 * An empty map (d, 2026-11-27): a card over the board with the first moves,
 * until the first actor goes on. It never blocks the board around it.
 */
const emptyHint = h('div', { class: 'map-empty', hidden: true });
document.querySelector('main').append(emptyHint);
function drawEmptyHint() {
  const empty = !Object.keys(store.map.actors).length;
  emptyHint.hidden = !empty;
  if (!empty || emptyHint.childElementCount) return;
  const key = (k) => h('kbd', {}, k);
  emptyHint.append(EmptyState({ compact: true, icon: 'sec-mapper', title: t('mapper.mapper.mapYourEcosystem'),
    text: t('mapper.mapper.putThePeopleGroupsAnd'),
    steps: [
      { title: t('mapper.mapper.addAnActor'), text: h('span', {}, t('mapper.mapper.press'), key('A'), t('mapper.mapper.overTheBoardOrUse')), action: h('button', { class: 'btn btn-sm btn-primary', onclick: () => ctx.actions.addActorInView('actor') }, t('mapper.mapper.addOne')) },
      { title: t('mapper.mapper.linkTwoActors'), text: h('span', {}, t('mapper.mapper.press'), key('C'), t('mapper.mapper.thenDragFromOneNote')) },
      { title: t('mapper.mapper.chooseALens'), text: t('mapper.mapper.microMesoAndMacroThe') },
    ],
    actions: [h('button', { class: 'btn btn-sm btn-ghost', onclick: () => ctx.openMapFile?.() }, icon('folderOpen', 14), t('mapper.mapper.openAMapFile'))] }));
}
drawEmptyHint();

// Where the pointer last was on the board, so A adds an actor there.
let pointer = null;
stage.svgEl.addEventListener('pointermove', (e) => { pointer = stage.toWorld(e.clientX, e.clientY); });
stage.svgEl.addEventListener('pointerleave', () => { pointer = null; });

// Hold Space to pan with any tool, FigJam-style.
let toolBeforeSpace = null;
document.addEventListener('keyup', (e) => {
  if (e.key === ' ' && toolBeforeSpace) {
    ctx.tools.use(toolBeforeSpace);
    toolBeforeSpace = null;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === ' ') {
    e.preventDefault();
    if (!toolBeforeSpace && ctx.tools.active.id !== 'pan') {
      toolBeforeSpace = ctx.tools.active.id;
      ctx.tools.use('pan');
    }
    return;
  }
  if (e.key.toLowerCase() === 'f' && !mod) {
    fitView();
    return;
  }
  if (e.key === '\\' && !mod) {
    ctx.panel.collapse();
    return;
  }
  if ((e.key === '+' || e.key === '=') && !mod) { ctx.actions.zoom(1.2); return; }
  if ((e.key === '-' || e.key === '_') && !mod) { ctx.actions.zoom(1 / 1.2); return; }
  if (e.key.toLowerCase() === 'a' && !mod && !e.altKey) {
    ctx.actions.addActorInView(e.shiftKey ? 'agent' : 'actor', pointer);
    e.preventDefault();
    return;
  }
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? store.redo() : store.undo();
  } else if (mod && e.key.toLowerCase() === 'g') {
    e.preventDefault();
    ctx.actions.groupSelection();
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redo();
  } else if (e.key === 'Enter' && mapView.selection.size && e.shiftKey) {
    e.preventDefault();
    ctx.panel.reveal('inspector');
    ctx.inspector.focusName();
  } else if (e.key === 'Enter' && mapView.selection.size) {
    e.preventDefault();
    ctx.actions.openDetails();
  } else if (e.key === 'Escape') {
    mapView.select([]);
    ctx.tools.use('select');
  } else if (ctx.tools.handleKey(e)) {
    e.preventDefault();
  }
});

// Opened from the library: read the map file, then open it as a new map or in place of this one.
if (openFromLibrary) {
  history.replaceState(null, '', `#${mapId}`);
  (async () => {
    try {
      const item = loadLibrary().items[openFromLibrary];
      if (!item?.file) throw new Error(t('mapper.mapper.thatMapFileIsntIn'));
      const url = await mediaUrl(item.file.mediaId);
      if (!url) throw new Error(t('mapper.mapper.theFileIsNoLonger'));
      const { map, entry } = parseMapFile(await (await fetch(url)).text());
      OpenChoice(ctx, ctx.actions.migrate(map), { ...entry, title: entry.title || item.meta.title });
    } catch (err) {
      toast(t('mapper.mapper.couldntOpenThatMapFile', { message: err.message }), 'error');
    }
  })();
}

// Handy for poking at things from the browser console.
window.mapper = ctx;
