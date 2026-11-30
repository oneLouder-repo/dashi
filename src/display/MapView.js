import { EventDispatcher } from '../core/EventDispatcher.js';
import { project, regionAt } from '../lenses/index.js';
import { ActorView } from './ActorView.js';
import { ConnectorView } from './ConnectorView.js';
import { GroupView } from './GroupView.js';
import { relatedTo } from './related.js';
import { LensView } from './LensView.js';

/**
 * Keeps the display list in step with the store: one view per actor,
 * connector and group, plus the lens backdrop. Also owns the selection,
 * which is view state rather than map data.
 *
 * Actors are stored by place ({ depth, spread }); `world` holds them
 * projected through the active lens, with x and y filled in. Anything that
 * needs board positions reads `mapView.world`, never the raw map.
 *
 * Events: 'selection' when the selection changes.
 */
export class MapView extends EventDispatcher {
  selection = new Set();
  world = { actors: {}, connectors: {}, groups: {} };
  #actors = new Map();
  #connectors = new Map();
  #groups = new Map();
  #glides = new Map();
  #gliding = false;

  /**
   * Call just before applying someone else's move: these actors glide from
   * where they are now to their new place, links following, instead of
   * jumping. Reduced motion, and moves of many at once, just jump.
   */
  glide(ids) {
    if (ids.length > 5 || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now();
    for (const id of ids) { const a = this.world.actors[id]; if (a) this.#glides.set(id, { x: a.x, y: a.y, t0 }); }
  }

  constructor(stage, store, lenses) {
    super();
    this.stage = stage;
    this.store = store;
    this.lenses = lenses;
    this.lensView = stage.lensLayer.addChild(new LensView());
    store.addEventListener('change', () => this.sync());
  }

  get lens() {
    return this.lenses.get(this.store.map.lensId) ?? this.lenses.values().next().value;
  }

  viewFor(id) {
    return this.#actors.get(id) ?? this.#connectors.get(id) ?? this.#groups.get(id) ?? null;
  }

  sync() {
    const { map } = this.store;
    const lens = this.lens;
    if (this.lensView.lensId !== lens.id) this.lensView.render(lens);

    const actors = {};
    // A tidied lens shows its own arrangement; otherwise each actor's own place.
    const arranged = map.arrangements?.[lens.id] ?? {};
    for (const a of Object.values(map.actors)) actors[a.id] = { ...a, ...project(lens, arranged[a.id] ?? a.place), shownAt: arranged[a.id] ?? a.place };
    // Facilitation mode: someone else's move glides there in about a quarter second (see glide()).
    if (this.#glides.size) {
      const t = performance.now();
      for (const [id, g] of this.#glides) {
        const a = actors[id];
        const k = a ? Math.min(1, (t - g.t0) / 260) : 1;
        if (k >= 1) { this.#glides.delete(id); continue; }
        const e = 1 - (1 - k) ** 3; // ease-out: quick, then settling
        a.x = g.x + (a.x - g.x) * e;
        a.y = g.y + (a.y - g.y) * e;
      }
      if (this.#glides.size && !this.#gliding) {
        this.#gliding = true;
        requestAnimationFrame(() => { this.#gliding = false; this.sync(); });
      }
    }
    this.world = { actors, connectors: map.connectors, groups: map.groups ?? {} };

    const layers = new Map(map.layers.map((l) => [l.id, l]));
    const place = (view, item) => {
      const layer = layers.get(item.layerId) ?? map.layers[0];
      view.visible = layer?.visible !== false;
      view.node.classList.toggle('locked', Boolean(layer?.locked));
    };

    syncViews(this.#groups, this.world.groups, GroupView, this.stage.groupLayer, (view, group) => {
      view.update(group, this.world);
      place(view, group);
    });
    syncViews(this.#actors, actors, ActorView, this.stage.actorLayer, (view, actor) => {
      view.update(actor, lens);
      place(view, actor);
    });
    syncViews(this.#connectors, map.connectors, ConnectorView, this.stage.connectorLayer, (view, conn) => {
      view.update(conn, this.world, lens);
      place(view, conn);
    });

    if (this.marks) this.mark(this.marks);
    const before = this.selection.size;
    for (const id of this.selection) if (!this.viewFor(id)) this.selection.delete(id);
    if (this.selection.size !== before) this.dispatchEvent('selection');
  }

  /** Bring these items to the front, each within its kind (actors over connectors, groups over both). */
  raise(ids) {
    for (const id of ids) {
      const view = this.viewFor(id);
      view?.parent?.bringToFront(view);
    }
  }

  select(ids, { add = false } = {}) {
    if (!add) {
      for (const id of this.selection) {
        const view = this.viewFor(id);
        if (view) view.selected = false;
      }
      this.selection.clear();
    }
    for (const id of ids) {
      const view = this.viewFor(id);
      if (!view) continue;
      this.selection.add(id);
      view.selected = true;
      // A clicked actor or connector comes to the front, with what it's tied to.
      if (view.kind !== 'group') this.raise([...relatedTo(this.store.map, id)].filter((x) => x !== id).concat(id));
    }
    this.dispatchEvent('selection');
  }

  deselect(ids) {
    for (const id of ids) {
      const view = this.viewFor(id);
      if (view) view.selected = false;
      this.selection.delete(id);
    }
    this.dispatchEvent('selection');
  }

  /** Every visible actor in a lens region pulses a few times, and the region lights up. */
  signalRegion(regionId) {
    const lens = this.lens;
    this.lensView.flash(regionId, 3300);
    for (const a of Object.values(this.store.map.actors)) {
      const view = this.#actors.get(a.id);
      if (view?.visible && regionAt(lens, a.place)?.id === regionId) view.signal(3);
    }
  }

  /** One actor pings (search results and links from elsewhere land on it). */
  signalActor(id) { const v = this.#actors.get(id); if (v?.visible) v.signal(4); }

  /** Everything on a layer pulses a few times (its actors ping; its connectors and groups glow). */
  signalLayer(layerId) {
    const { map } = this.store;
    const base = map.layers[0]?.id;
    const on = (item) => (item.layerId ?? base) === layerId;
    for (const a of Object.values(map.actors)) if (on(a)) { const v = this.#actors.get(a.id); if (v?.visible) v.signal(3); }
    for (const [list, views] of [[map.connectors, this.#connectors], [map.groups ?? {}, this.#groups]]) {
      for (const item of Object.values(list)) {
        const node = views.get(item.id)?.node;
        if (!node || !on(item)) continue;
        node.classList.remove('layer-glow');
        void node.getBoundingClientRect();
        node.classList.add('layer-glow');
        clearTimeout(node.glowTimer);
        node.glowTimer = setTimeout(() => node.classList.remove('layer-glow'), 3300);
      }
    }
  }

  /**
   * Data viz focus: these actors and connectors pulse, everything else dims.
   * Pass null to clear it.
   */
  focus(ids) {
    const on = ids ? new Set(ids) : null;
    this.stage.svgEl.classList.toggle('dataviz-focus', Boolean(on));
    for (const [id, view] of this.#actors) view.pulsing = Boolean(on?.has(id));
    for (const [id, view] of this.#connectors) view.node.classList.toggle('focus', Boolean(on?.has(id)));
    for (const [id, view] of this.#groups) view.node.classList.toggle('focus', Boolean(on?.has(id)));
  }

  /**
   * Alpha 0.9: mark items on the board for a comparison or a what-if:
   * { [id]: 'added' | 'changed' | 'gone' | 'cut' | 'carry' }, or null to clear.
   * Marks are view state, like the selection; the map isn't touched.
   */
  mark(marks) {
    this.marks = marks ?? null;
    this.stage.svgEl.classList.toggle('marking', Boolean(marks));
    for (const views of [this.#actors, this.#connectors, this.#groups]) {
      for (const [id, view] of views) {
        const m = marks?.[id];
        if (view.node.dataset.mark !== (m ?? undefined)) { if (m) view.node.dataset.mark = m; else delete view.node.dataset.mark; }
      }
    }
  }

  selectedItems() {
    const { map } = this.store;
    return {
      actorIds: [...this.selection].filter((id) => map.actors[id]),
      connectorIds: [...this.selection].filter((id) => map.connectors[id]),
      groupIds: [...this.selection].filter((id) => map.groups?.[id]),
    };
  }
}

function syncViews(views, items, ViewClass, container, update) {
  for (const [id, view] of views) {
    if (!items[id]) {
      container.removeChild(view);
      views.delete(id);
    }
  }
  for (const item of Object.values(items)) {
    let view = views.get(item.id);
    if (!view) {
      view = container.addChild(new ViewClass(item.id));
      views.set(item.id, view);
    }
    update(view, item);
  }
}
