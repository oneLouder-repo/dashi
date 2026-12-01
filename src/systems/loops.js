
import { t } from '../i18n/index.js';/**
 * Feedback loops on an ecosystem map (alpha 0.9, stage 2).
 *
 * A link can carry a sign, `polarity`: '+' (same direction: more here, more
 * there) or '-' (opposite: more here, less there). A closed chain of links
 * is a loop. Count its '-' links: an even number makes a reinforcing loop
 * (R), which keeps growing or keeps shrinking; an odd number makes a
 * balancing loop (B), which pulls back toward a level. A loop with any
 * unsigned link is listed as not yet signed.
 *
 *   const loops = mapLoops(map, { directed })   // [{ key, actorIds, connectorIds, kind, signed }]
 *   loopName(map, loop)                          // the name given, or "A → B → C"
 *
 * `directed(connector)` says which links run one way and so can close a
 * loop: by default those with a sign or an arrow. Links with a floating end
 * never count. Each loop is found once, starting from its first actor in
 * map order, and the search stops at `max` actors per loop and `limit`
 * loops, so a dense map can't stall the board.
 */
export const SIGNS = { '+': t('mapper.loops.sameDirection'), '-': t('mapper.loops.oppositeDirection') };

export function loopKind(polarities) {
  if (polarities.some((p) => p !== '+' && p !== '-')) return 'unsigned';
  return polarities.filter((p) => p === '-').length % 2 ? 'B' : 'R';
}

export function mapLoops(map, { directed = (c) => c.polarity === '+' || c.polarity === '-', max = 8, limit = 60 } = {}) {
  const ids = Object.keys(map.actors);
  const order = new Map(ids.map((id, i) => [id, i]));
  const out = new Map(ids.map((id) => [id, []]));
  for (const c of Object.values(map.connectors)) {
    const a = c.from?.actorId, b = c.to?.actorId;
    if (!a || !b || a === b || !order.has(a) || !order.has(b) || !directed(c)) continue;
    out.get(a).push({ to: b, c });
  }
  const loops = [];
  for (const start of ids) {
    const s = order.get(start);
    const path = [start], via = [], seen = new Set([start]);
    const walk = (at) => {
      if (loops.length >= limit) return;
      for (const { to, c } of out.get(at)) {
        if (loops.length >= limit) return;
        if (to === start) { loops.push(make([...path], [...via, c])); continue; }
        // Only actors after the start, so each loop is found from its first actor and no other.
        if (seen.has(to) || order.get(to) < s || path.length >= max) continue;
        seen.add(to); path.push(to); via.push(c);
        walk(to);
        seen.delete(to); path.pop(); via.pop();
      }
    };
    walk(start);
  }
  // Shortest first: they are the easiest to read on the board.
  return loops.sort((x, y) => x.actorIds.length - y.actorIds.length);
}

function make(actorIds, connectors) {
  const kind = loopKind(connectors.map((c) => c.polarity));
  return { key: loopKey(connectors.map((c) => c.id)), actorIds, connectorIds: connectors.map((c) => c.id), kind, signed: kind !== 'unsigned' };
}

/** The same loop keeps its key (and so its name) whichever link it is read from. */
export const loopKey = (connectorIds) => [...connectorIds].sort().join('|');

export function loopName(map, loop) {
  const given = map.loops?.[loop.key]?.name;
  if (given) return given;
  return loop.actorIds.map((id) => map.actors[id]?.label || t('mapper.untitled')).join(' → ');
}

/** A short label for a list: R1, R2, B1… numbered in list order, by kind. */
export function numberLoops(loops) {
  const n = { R: 0, B: 0, unsigned: 0 };
  return loops.map((l) => ({ ...l, tag: l.kind === 'unsigned' ? '?' : `${l.kind}${++n[l.kind]}` }));
}
