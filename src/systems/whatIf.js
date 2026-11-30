import { adjacency, betweenness, components } from '../platform/graphAlgo.js';

/**
 * What if… (alpha 0.9, stage 4): what the network loses if an actor left,
 * or a link broke. Nothing is deleted; it is a preview.
 *
 *   const r = whatIf(map, { actorIds: [id] })   // or { connectorIds: [id] }
 *   r.cutOff      [[actorId]]  groups that would lose their way to the rest
 *   r.pairsLost   how many pairs of actors could reach each other before, and couldn't after
 *   r.linksLost   links that would go with it
 *   r.share       for one actor: the share of shortest ways between others it sits on (0–1)
 *   r.carriers    [{ id, gain }] who would carry more of the in-between work after
 *
 * The same broker maths as Rhizome and the graph (graphAlgo.js): links are
 * read both ways, and only links between two actors count.
 */
export function mapGraph(map, { dropActors = new Set(), dropLinks = new Set() } = {}) {
  const nodes = {};
  for (const id of Object.keys(map.actors)) if (!dropActors.has(id)) nodes[id] = { iri: id, kind: 'actor' };
  const edges = [];
  for (const c of Object.values(map.connectors)) {
    const s = c.from?.actorId, o = c.to?.actorId;
    if (!s || !o || s === o || dropLinks.has(c.id) || !nodes[s] || !nodes[o]) continue;
    edges.push({ s, o, id: c.id });
  }
  return { nodes, edges };
}

const reachPairs = (comps) => comps.reduce((n, c) => n + (c.length * (c.length - 1)) / 2, 0);

export function whatIf(map, { actorIds = [], connectorIds = [] } = {}) {
  const dropActors = new Set(actorIds), dropLinks = new Set(connectorIds);
  const g0 = mapGraph(map), g1 = mapGraph(map, { dropActors, dropLinks });
  const adj0 = adjacency(g0), adj1 = adjacency(g1);
  const before = components(g0, { adj: adj0 }), after = components(g1, { adj: adj1 });
  const compOf = new Map(after.flatMap((c, i) => c.map((id) => [id, i])));

  // Each group of actors that were together before: its biggest piece after keeps the name, the rest are cut off.
  const cutOff = [];
  for (const comp of before) {
    const left = comp.filter((id) => !dropActors.has(id));
    const pieces = new Map();
    for (const id of left) { const k = compOf.get(id); if (!pieces.has(k)) pieces.set(k, []); pieces.get(k).push(id); }
    const sorted = [...pieces.values()].sort((a, b) => b.length - a.length);
    cutOff.push(...sorted.slice(1));
  }
  const linksLost = Object.values(map.connectors).filter((c) => dropLinks.has(c.id) || dropActors.has(c.from?.actorId) || dropActors.has(c.to?.actorId)).map((c) => c.id);

  const b0 = betweenness(g0, { adj: adj0 }), b1 = betweenness(g1, { adj: adj1 });
  const n = Object.keys(g0.nodes).length;
  const pairs = n > 2 ? ((n - 1) * (n - 2)) / 2 : 1;
  const share = actorIds.length === 1 ? (b0[actorIds[0]] ?? 0) / pairs : null;
  const carriers = Object.keys(b1).map((id) => ({ id, gain: (b1[id] - (b0[id] ?? 0)) / pairs })).filter((x) => x.gain > 0.005).sort((x, y) => y.gain - x.gain).slice(0, 3);

  // Pairs among those still there that could reach each other before and can't now.
  const keptBefore = before.map((c) => c.filter((id) => !dropActors.has(id)));
  const pairsLost = reachPairs(keptBefore) - reachPairs(after);
  return { cutOff: cutOff.sort((a, b) => b.length - a.length), pairsLost, linksLost, share, carriers };
}
