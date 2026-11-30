/**
 * The operation vocabulary. Every change to a map is a plain JSON op, e.g.
 *   { op: 'moveActor', id: 'actor_x', x: 120, y: 40 }
 *
 * `ops.*` build ops. `reducers.*` apply an op to a map (mutating it) and
 * return the inverse op, which is what undo applies. Later the same ops
 * travel over a websocket for multi-user editing.
 */

let counter = 0;
export function uid(prefix) {
  counter = (counter + 1) % 1e6;
  // crypto.getRandomValues works in every page (secure or not) and in Node.
  const tail = globalThis.crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 4);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${tail}`;
}

export function createMap({ name = 'Untitled map', lensId = 'micro-meso-macro' } = {}) {
  return {
    id: uid('map'),
    name,
    lensId,
    layers: [{ id: uid('layer'), name: 'Layer 1', visible: true, locked: false }],
    actors: {},
    connectors: {},
    groups: {},
  };
}

export const ACTOR_SIZE = { w: 176, h: 108 };
/** The size actors were before they became sticky notes (maps from before alpha.3). */
export const OLD_ACTOR_SIZE = { w: 150, h: 58 };

export const ops = {
  /**
   * An actor's `place` is { depth, spread } on the shared lens scale (see
   * lenses/index.js), not x/y, so it lands in the matching region of every
   * lens. `kind` is 'actor' or 'agent'.
   */
  addActor: ({ id = uid('actor'), ...data }) => ({
    op: 'addActor',
    id,
    data: {
      label: '',
      kind: 'actor',
      category: 'other',
      place: { depth: 0.5, spread: 0 },
      ...ACTOR_SIZE,
      layerId: null,
      meta: {},
      ...data,
    },
  }),
  updateActor: (id, patch) => ({ op: 'updateActor', id, patch }),
  /**
   * Move an actor to a new place. A place you choose by hand is the actor's
   * real place, so it also leaves any tidied arrangement (see `arrange`).
   */
  moveActor: (id, place) => ({ op: 'moveActor', id, place }),
  /**
   * Tidy's result for one lens: { [actorId]: place }, or null to drop it.
   * Kept apart from each actor's own place, so tidying in one lens never
   * flattens the detail it has in the others: the rings' even spacing
   * doesn't line everyone up on one row in a band, and switching back and
   * forth keeps both.
   */
  arrange: (lensId, places) => ({ op: 'arrange', lensId, places }),
  removeActor: (id) => ({ op: 'removeActor', id }),

  /**
   * A dock is { actorId } (attached) or { x, y } (a floating end).
   * `strength` (1–5) is how strong the connection is, drawn as line thickness.
   */
  addConnector: ({ id = uid('conn'), ...data }) => ({
    op: 'addConnector',
    id,
    data: { from: null, to: null, type: 'relationship', label: '', strength: 3, layerId: null, ...data },
  }),
  updateConnector: (id, patch) => ({ op: 'updateConnector', id, patch }),
  dockConnector: (id, end, dock) => ({ op: 'dockConnector', id, end, dock }),
  removeConnector: (id) => ({ op: 'removeConnector', id }),

  /** A soft container: a labelled frame drawn around its member actors. */
  addGroup: ({ id = uid('group'), ...data }) => ({
    op: 'addGroup',
    id,
    data: { label: 'Group', description: '', memberIds: [], layerId: null, ...data },
  }),
  updateGroup: (id, patch) => ({ op: 'updateGroup', id, patch }),
  removeGroup: (id) => ({ op: 'removeGroup', id }),

  /** A loop's own name and note, kept by its key (see systems/loops.js); null data forgets them. */
  setLoop: (key, data) => ({ op: 'setLoop', key, data }),

  setLens: (lensId) => ({ op: 'setLens', lensId }),
  renameMap: (name) => ({ op: 'renameMap', name }),

  addLayer: ({ id = uid('layer'), ...data } = {}) => ({
    op: 'addLayer',
    id,
    data: { name: 'New layer', visible: true, locked: false, ...data },
  }),
  updateLayer: (id, patch) => ({ op: 'updateLayer', id, patch }),
  removeLayer: (id) => ({ op: 'removeLayer', id }),

  batch: (list) => ({ op: 'batch', ops: list }),

  /**
   * Remove actors, connectors and groups together, including connectors
   * docked to removed actors. Removed actors also leave their groups.
   */
  removeItems(map, { actorIds = [], connectorIds = [], groupIds = [] }) {
    const actors = new Set(actorIds);
    const conns = new Set(connectorIds);
    for (const c of Object.values(map.connectors)) {
      if (actors.has(c.from?.actorId) || actors.has(c.to?.actorId)) conns.add(c.id);
    }
    const groups = new Set(groupIds);
    const regroup = Object.values(map.groups ?? {})
      .filter((g) => !groups.has(g.id) && g.memberIds.some((m) => actors.has(m)))
      .map((g) => ops.updateGroup(g.id, { memberIds: g.memberIds.filter((m) => !actors.has(m)) }));
    return ops.batch([
      ...[...groups].filter((id) => map.groups?.[id]).map(ops.removeGroup),
      ...regroup,
      ...[...conns].filter((id) => map.connectors[id]).map(ops.removeConnector),
      ...[...actors].filter((id) => map.actors[id]).map(ops.removeActor),
    ]);
  },
};

function must(item, what, id) {
  if (!item) throw new Error(`${what} not found: ${id}`);
  return item;
}

function patchInPlace(target, patch) {
  const prev = {};
  for (const k of Object.keys(patch)) prev[k] = target[k];
  Object.assign(target, structuredClone(patch));
  return prev;
}

export const reducers = {
  addActor(map, { id, data }) {
    map.actors[id] = { ...structuredClone(data), id };
    return ops.removeActor(id);
  },
  removeActor(map, { id }) {
    const { id: _, ...data } = must(map.actors[id], 'Actor', id);
    delete map.actors[id];
    const was = {};
    for (const [lensId, places] of Object.entries(map.arrangements ?? {})) {
      if (places[id]) { was[lensId] = places[id]; delete places[id]; }
    }
    return Object.keys(was).length
      ? ops.batch([ops.moveActor(id, data.place), { op: 'addActor', id, data }].map((o, i) => (i === 0 ? { ...o, arranged: was } : o)).reverse())
      : { op: 'addActor', id, data };
  },
  updateActor(map, { id, patch }) {
    return ops.updateActor(id, patchInPlace(must(map.actors[id], 'Actor', id), patch));
  },
  moveActor(map, { id, place, arranged }) {
    const a = must(map.actors[id], 'Actor', id);
    // Where it sat in each tidied arrangement, so undo can put it back there.
    const was = {};
    for (const [lensId, places] of Object.entries(map.arrangements ?? {})) {
      if (places[id]) { was[lensId] = places[id]; delete places[id]; }
    }
    for (const [lensId, p] of Object.entries(arranged ?? {})) {
      map.arrangements ??= {};
      (map.arrangements[lensId] ??= {})[id] = { depth: p.depth, spread: p.spread };
    }
    const inverse = { ...ops.moveActor(id, a.place), ...(Object.keys(was).length ? { arranged: was } : {}) };
    a.place = { depth: place.depth, spread: place.spread };
    return inverse;
  },
  arrange(map, { lensId, places }) {
    const before = map.arrangements?.[lensId] ?? null;
    if (places) { map.arrangements ??= {}; map.arrangements[lensId] = structuredClone(places); }
    else if (map.arrangements) delete map.arrangements[lensId];
    return ops.arrange(lensId, before);
  },

  addConnector(map, { id, data }) {
    map.connectors[id] = { ...structuredClone(data), id };
    return ops.removeConnector(id);
  },
  removeConnector(map, { id }) {
    const { id: _, ...data } = must(map.connectors[id], 'Connector', id);
    delete map.connectors[id];
    return { op: 'addConnector', id, data };
  },
  updateConnector(map, { id, patch }) {
    return ops.updateConnector(id, patchInPlace(must(map.connectors[id], 'Connector', id), patch));
  },
  dockConnector(map, { id, end, dock }) {
    const c = must(map.connectors[id], 'Connector', id);
    const inverse = ops.dockConnector(id, end, c[end]);
    c[end] = structuredClone(dock);
    return inverse;
  },

  addGroup(map, { id, data }) {
    map.groups ??= {};
    map.groups[id] = { ...structuredClone(data), id };
    return ops.removeGroup(id);
  },
  removeGroup(map, { id }) {
    const { id: _, ...data } = must(map.groups?.[id], 'Group', id);
    delete map.groups[id];
    return { op: 'addGroup', id, data };
  },
  updateGroup(map, { id, patch }) {
    return ops.updateGroup(id, patchInPlace(must(map.groups?.[id], 'Group', id), patch));
  },

  setLoop(map, { key, data }) {
    const before = map.loops?.[key] ?? null;
    if (data) { map.loops ??= {}; map.loops[key] = structuredClone(data); }
    else if (map.loops) delete map.loops[key];
    return ops.setLoop(key, before && structuredClone(before));
  },

  setLens(map, { lensId }) {
    const inverse = ops.setLens(map.lensId);
    map.lensId = lensId;
    return inverse;
  },
  renameMap(map, { name }) {
    const inverse = ops.renameMap(map.name);
    map.name = name;
    return inverse;
  },

  addLayer(map, { id, data, index = map.layers.length }) {
    map.layers.splice(index, 0, { ...structuredClone(data), id });
    return ops.removeLayer(id);
  },
  updateLayer(map, { id, patch }) {
    const layer = must(map.layers.find((l) => l.id === id), 'Layer', id);
    return ops.updateLayer(id, patchInPlace(layer, patch));
  },
  removeLayer(map, { id }) {
    const index = map.layers.findIndex((l) => l.id === id);
    const { id: _, ...data } = must(map.layers[index], 'Layer', id);
    map.layers.splice(index, 1);
    return { op: 'addLayer', id, data, index };
  },

  batch(map, { ops: list }) {
    return ops.batch(list.map((op) => applyOp(map, op)).reverse());
  },
};

/** Apply one op to a map and return its inverse. */
export function applyOp(map, op) {
  const reducer = reducers[op.op];
  if (!reducer) throw new Error(`Unknown op: ${op.op}`);
  return reducer(map, op);
}
