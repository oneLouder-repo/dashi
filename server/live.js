/**
 * Facilitation mode for the Ecosystem mapper (alpha 0.9, stage 5): many
 * people on one map at once, light and spontaneous.
 *
 * While a session is open on a map, pages don't save the whole map. Each
 * change is a small op (src/core/ops.js) sent here; the server applies it
 * with the same code the browser uses, numbers it, and pushes it down the
 * page's existing event stream (/api/events) to everyone else. Ops on the
 * same property land in the server's order, so the last one wins, quietly.
 * An op on something already deleted is refused, and its sender is told.
 * The map is written to the database a couple of seconds after a change,
 * and when the session ends.
 *
 *   GET  /api/live/maps/:id[?doc=1]       → { session }  (null when none), with the session's map and seq
 *   POST /api/live/maps/:id/start         → open a session; you facilitate it
 *   POST /api/live/maps/:id/ops           { cid, ops } → { seq, rejected: [index] }
 *   GET  /api/live/maps/:id/ops?since=N   → { ops: [{ seq, cid, ops }] }, or { reset: true } when too far behind
 *   POST /api/live/maps/:id/presence      { editing: [ids], camera? } → soft presence; no locks
 *   POST /api/live/maps/:id/control       { action, … } → facilitator only: freeze, thaw, follow,
 *                                           unfollow, spotlight, round, endRound, end
 *
 * Events on /api/events (members only): `op` { mapId, seq, cid, ops, by }
 * and `live` { mapId, kind: 'state' | 'presence' | 'camera', … }.
 *
 * Sessions live in this process's memory, so one machine holds a map's
 * session (fine for workshops; several machines would need sticky routing).
 */
import { applyOp } from '../src/core/ops.js';
import { HttpError, json, readJson } from './http.js';

const LOG = 1000;
const FLUSH_MS = 2000;
const COLOURS = ['#1f6fd6', '#c2410c', '#0f8a5f', '#7c3aed', '#b45309', '#be185d', '#0e7490', '#4d7c0f'];
const ADDS = new Set(['addActor', 'addConnector', 'addGroup']);
const EDITS_OWN = new Set(['updateActor', 'moveActor', 'updateConnector', 'dockConnector', 'updateGroup', 'removeActor', 'removeConnector', 'removeGroup']);
const ALLOWED = new Set([...ADDS, ...EDITS_OWN, 'arrange', 'setLens', 'renameMap', 'addLayer', 'updateLayer', 'removeLayer', 'setLoop', 'batch']);

const colourOf = (tag) => COLOURS[[...String(tag)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLOURS.length];

export function liveRoutes({ readDoc, writeDoc, announce, tell, modeOf, now = () => Date.now() }) {
  const sessions = new Map(); // `${orgId}:${mapId}` → session
  const keyOf = (orgId, mapId) => `${orgId}:${mapId}`;

  const view = (s) => (!s ? null : {
    mapId: s.mapId, startedAt: s.startedAt, seq: s.seq,
    facilitator: { name: s.by.name, tag: s.by.tag },
    frozen: s.frozen, follow: s.follow, spotlight: s.spotlight,
    round: s.round && s.round.endsAt > now() ? { endsAt: s.round.endsAt, addOnly: s.round.addOnly, anonymous: s.round.anonymous } : null,
  });
  const facilitates = (s, a) => s.by.userId === a.user?.id || a.canAdmin;

  function flush(s) {
    clearTimeout(s.timer);
    s.timer = null;
    if (!s.dirty) return;
    s.dirty = false;
    writeDoc(s.orgId, `map/${s.mapId}`, s.doc, s.lastUserId);
    // Other pages (Rhizome, the graph) hear that the map changed; people in the session ignore it.
    announce(s.orgId, `map/${s.mapId}`, 'live');
  }
  const soon = (s) => { s.dirty = true; s.timer ??= setTimeout(() => flush(s), FLUSH_MS); };

  function state(s) { tell(s.orgId, 'live', { mapId: s.mapId, kind: 'state', session: view(s) }); }

  /** May this person send this op in this session? Freeze and add-only rounds limit everyone but the facilitator. */
  function allowed(s, a, op) {
    if (!op || typeof op !== 'object' || !ALLOWED.has(op.op)) return false;
    if (op.op === 'batch') return Array.isArray(op.ops) && op.ops.every((o) => allowed(s, a, o));
    const round = s.round && s.round.endsAt > now() ? s.round : null;
    if (!round?.addOnly || facilitates(s, a)) return true;
    if (ADDS.has(op.op)) return true;
    // In an add-only round you may still tidy up what you added in it.
    return EDITS_OWN.has(op.op) && round.made.get(op.id) === a.tag;
  }

  function sessionFor(a, mapId) {
    const s = sessions.get(keyOf(a.org.id, mapId));
    if (!s) throw new HttpError(404, 'No live session on this map. Reload to carry on.');
    return s;
  }

  return {
    /** Is a session open on this document? The ordinary whole-map save is refused while it is. */
    isLive: (orgId, name) => name.startsWith('map/') && sessions.has(keyOf(orgId, name.slice(4))),
    sessions,

    async handle(req, res, a, path) {
      const m = path.match(/^\/api\/live\/maps\/([\w-]{1,64})(?:\/(start|ops|presence|control))?$/);
      if (!m) return false;
      if (!a.org || !a.member) throw new HttpError(403, 'Members only');
      const [, mapId, part] = m;
      const name = `map/${mapId}`;
      const mode = modeOf(a, name);
      if (mode === 'public') throw new HttpError(403, 'Members only');
      const method = req.method;

      // With ?doc=1, the map as the session holds it now, and the op number it's at: how a page joins.
      if (!part && method === 'GET') {
        const s = sessions.get(keyOf(a.org.id, mapId));
        const withDoc = s && new URL(req.url, 'http://x').searchParams.get('doc') === '1';
        return json(res, 200, { session: view(s), ...(withDoc ? { doc: s.doc, seq: s.seq } : {}) });
      }

      if (part === 'start' && method === 'POST') {
        if (!a.canEdit || mode !== 'write') throw new HttpError(403, 'Only someone who can edit this map can open a session on it.');
        const key = keyOf(a.org.id, mapId);
        if (sessions.has(key)) return json(res, 200, { session: view(sessions.get(key)) });
        const doc = readDoc(a.org.id, name);
        if (!doc) throw new HttpError(404, 'No such map');
        const s = { orgId: a.org.id, mapId, doc, seq: 0, log: [], startedAt: new Date(now()).toISOString(), by: { userId: a.user?.id, name: a.user?.name ?? 'Facilitator', tag: a.tag }, frozen: false, follow: null, spotlight: null, round: null, dirty: false, timer: null, lastUserId: a.user?.id ?? null };
        sessions.set(key, s);
        state(s);
        return json(res, 201, { session: view(s) });
      }

      if (part === 'ops' && method === 'GET') {
        const s = sessionFor(a, mapId);
        const since = Number(new URL(req.url, 'http://x').searchParams.get('since') ?? 0);
        if (since < s.seq - s.log.length) return json(res, 200, { reset: true, seq: s.seq });
        return json(res, 200, { ops: s.log.filter((e) => e.seq > since), seq: s.seq });
      }

      if (part === 'ops' && method === 'POST') {
        const s = sessionFor(a, mapId);
        if (!a.canEdit || mode !== 'write') throw new HttpError(403, 'You can watch this session, but not change the map.');
        if (s.frozen && !facilitates(s, a)) throw new HttpError(423, 'The facilitator has paused changes for a moment.');
        const body = await readJson(req, 512_000);
        const list = Array.isArray(body?.ops) ? body.ops.slice(0, 200) : [];
        const cid = String(body?.cid ?? '').slice(0, 64);
        const applied = [], rejected = [];
        const round = s.round && s.round.endsAt > now() ? s.round : null;
        list.forEach((op, i) => {
          if (!allowed(s, a, op)) { rejected.push(i); return; }
          try {
            // A batch is tried on a copy first, so a bad step can't leave the map half changed.
            if (op.op === 'batch') { const copy = structuredClone(s.doc); applyOp(copy, op); s.doc = copy; } else applyOp(s.doc, op);
            applied.push(op);
            if (round && ADDS.has(op.op)) round.made.set(op.id, a.tag);
          } catch {
            rejected.push(i); // e.g. an edit to something someone else just deleted
          }
        });
        if (applied.length) {
          const entry = { seq: ++s.seq, cid, ops: applied };
          s.log.push(entry);
          if (s.log.length > LOG) s.log.splice(0, s.log.length - LOG);
          s.lastUserId = a.user?.id ?? s.lastUserId;
          soon(s);
          // In an anonymous round nobody, the facilitator included, is told who made a change.
          tell(a.org.id, 'op', { mapId, ...entry, by: round?.anonymous ? null : { tag: a.tag, name: a.user?.name ?? null } });
        }
        return json(res, 200, { seq: applied.length ? s.seq : null, rejected });
      }

      if (part === 'presence' && method === 'POST') {
        const s = sessionFor(a, mapId);
        const body = await readJson(req, 8000);
        const anonymous = s.round?.anonymous && s.round.endsAt > now();
        const editing = Array.isArray(body?.editing) ? body.editing.slice(0, 20).map(String) : [];
        tell(a.org.id, 'live', { mapId, kind: 'presence', who: { tag: a.tag, name: anonymous ? null : a.user?.name ?? null, colour: colourOf(a.tag) }, editing });
        // The facilitator's view, for Follow me.
        const c = body?.camera;
        if (c && s.follow && facilitates(s, a) && [c.x, c.y, c.scale].every(Number.isFinite)) tell(a.org.id, 'live', { mapId, kind: 'camera', camera: { x: c.x, y: c.y, scale: c.scale } });
        return json(res, 200, { ok: true });
      }

      if (part === 'control' && method === 'POST') {
        const s = sessionFor(a, mapId);
        if (!facilitates(s, a)) throw new HttpError(403, 'Only the facilitator can do that.');
        const body = await readJson(req, 8000);
        switch (body?.action) {
          case 'freeze': s.frozen = true; break;
          case 'thaw': s.frozen = false; break;
          case 'follow': s.follow = { since: now() }; break;
          case 'unfollow': s.follow = null; break;
          case 'spotlight': s.spotlight = Array.isArray(body.ids) && body.ids.length ? body.ids.slice(0, 50).map(String) : null; break;
          case 'round': {
            const minutes = Math.min(60, Math.max(1, Number(body.minutes) || 5));
            s.round = { endsAt: now() + minutes * 60_000, addOnly: !!body.addOnly, anonymous: !!body.anonymous, made: new Map() };
            break;
          }
          case 'endRound': s.round = null; break;
          case 'end': {
            flush(s);
            sessions.delete(keyOf(a.org.id, mapId));
            tell(a.org.id, 'live', { mapId, kind: 'state', session: null, ended: true });
            return json(res, 200, { session: null });
          }
          default: throw new HttpError(400, 'Unknown action');
        }
        state(s);
        return json(res, 200, { session: view(s) });
      }
      throw new HttpError(405, 'Not here');
    },

    /** Write every open session's map (on shutdown). */
    flushAll() { for (const s of sessions.values()) flush(s); },
  };
}
