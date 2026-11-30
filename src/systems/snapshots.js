/**
 * Then and now (alpha 0.9, stage 4): dated snapshots of a map, and what
 * changed between two of them (or between one and the map as it is now).
 *
 * Snapshots live in their own document per map, `mapsnaps/<mapId>`, as
 * { list: [snapshot] }, newest first, so the map itself stays small. A
 * snapshot keeps what a comparison needs: names, kinds, categories, places,
 * roles, and each link's ends, type, label, sign and strength.
 *
 *   takeSnapshot(map, { label, by })      → snapshot
 *   compareMaps(older, newer)             → { actors: { added, removed, changed }, connectors: { … }, counts }
 */
export const MAX_SNAPSHOTS = 24;
export const snapDocName = (mapId) => `mapsnaps/${mapId}`;

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, structuredClone(o[k])]));
const ACTOR_KEYS = ['label', 'kind', 'category', 'place', 'roles', 'power', 'interest'];
const LINK_KEYS = ['from', 'to', 'type', 'label', 'polarity', 'strength'];

export function takeSnapshot(map, { label = '', by = null, at = new Date().toISOString(), id = `snap_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` } = {}) {
  return {
    id, at, label: String(label).trim().slice(0, 120), by,
    lensId: map.lensId,
    actors: Object.fromEntries(Object.values(map.actors).map((a) => [a.id, pick(a, ACTOR_KEYS)])),
    connectors: Object.fromEntries(Object.values(map.connectors).map((c) => [c.id, pick(c, LINK_KEYS)])),
    groups: Object.fromEntries(Object.values(map.groups ?? {}).map((g) => [g.id, { label: g.label, memberIds: [...g.memberIds] }])),
  };
}

/** Add a snapshot to the list, newest first, keeping at most MAX_SNAPSHOTS. */
export function addSnapshot(doc, snap) {
  const list = [snap, ...(doc?.list ?? [])].slice(0, MAX_SNAPSHOTS);
  return { ...(doc ?? {}), list };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** A place counts as moved only when it shifts enough to see. */
const moved = (p, q) => !p || !q || Math.abs(p.depth - q.depth) > 0.02 || Math.abs(p.spread - q.spread) > 0.02;

function diff(older, newer, keys, { place = false } = {}) {
  const added = Object.keys(newer).filter((id) => !older[id]);
  const removed = Object.keys(older).filter((id) => !newer[id]);
  const changed = [];
  for (const id of Object.keys(newer)) {
    if (!older[id]) continue;
    const fields = keys.filter((k) => (k === 'place' && place ? moved(older[id][k], newer[id][k]) : !same(older[id][k], newer[id][k])));
    if (fields.length) changed.push({ id, fields });
  }
  return { added, removed, changed };
}

/** What changed from `older` to `newer` (each a snapshot, or a live map). */
export function compareMaps(older, newer) {
  // A live map (it has layers) is read the same way as a snapshot.
  const view = (m) => (m.layers ? takeSnapshot(m, { id: 'now', at: null }) : m);
  const a = view(older), b = view(newer);
  const actors = diff(a.actors, b.actors, ACTOR_KEYS, { place: true });
  const connectors = diff(a.connectors, b.connectors, LINK_KEYS);
  const counts = {
    added: actors.added.length + connectors.added.length,
    removed: actors.removed.length + connectors.removed.length,
    changed: actors.changed.length + connectors.changed.length,
  };
  return { actors, connectors, counts, before: a, after: b };
}

export const FIELD_WORDS = { label: 'name', kind: 'actor or agent', category: 'category', place: 'place', roles: 'roles', power: 'power', interest: 'interest', from: 'start', to: 'end', type: 'type', polarity: 'sign', strength: 'strength' };
