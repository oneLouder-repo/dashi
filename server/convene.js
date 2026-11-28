/**
 * Convene on the server (alpha 0.6, first slice): events many orgs can see,
 * sign-ups from other orgs and from guests, and each event's board. Events
 * live in the host org's `convene` doc; sign-ups and board posts live here,
 * because they come from people outside the host org.
 *
 *   GET    /api/convene/events                 events I can see: ours, and open ones from my network and federation
 *                                           (a hub also sees what its offices open beyond their own people)
 *   GET    /api/convene/event?host=&id=        one event, its board, and (for the host's editors) who signed up
 *   POST   /api/convene/register               { host, id, consent }      sign me up (a seat, not a membership)
 *   DELETE /api/convene/register?host=&id=     cancel my seat
 *   POST   /api/convene/board                  { host, id, body }         post on the board (signed up, or the host's people)
 *   DELETE /api/convene/board/<postId>         take a post down (its author or the host's editors)
 *   GET    /api/convene/public?id=             a public event at this address, for a guest (no sign-in)
 *   POST   /api/convene/public/register        { id, name, email, consent }  a guest's seat, within the plan's guest seats
 */
import { HttpError, json, readJson } from './http.js';
import { networkOf } from '../src/platform/network.js';
import { ancestorsOf, isHubDoc, unitForOrg } from '../src/platform/federation.js';
import { canSee, migrateConvene, seatsLeft, whoIsComing } from '../src/platform/convene.js';

export const CONVENE_SCHEMA = [
  `CREATE TABLE convene_regs (
     id TEXT PRIMARY KEY,
     host_org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     event_id TEXT NOT NULL,
     user_id TEXT, home_org_id TEXT,
     name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
     role TEXT NOT NULL DEFAULT 'learner', status TEXT NOT NULL DEFAULT 'going',
     consent_at TEXT, created_at TEXT NOT NULL);
   CREATE INDEX convene_regs_event ON convene_regs (host_org_id, event_id);
   CREATE INDEX convene_regs_user ON convene_regs (user_id);
   CREATE TABLE convene_posts (
     id TEXT PRIMARY KEY,
     host_org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     event_id TEXT NOT NULL,
     user_id TEXT, home_org_id TEXT, name TEXT NOT NULL, body TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
   CREATE INDEX convene_posts_event ON convene_posts (host_org_id, event_id);`,
];

const regOf = (r) => ({ id: r.id, hostOrgId: r.host_org_id, eventId: r.event_id, userId: r.user_id, homeOrgId: r.home_org_id, name: r.name, email: r.email, role: r.role, status: r.status, createdAt: r.created_at });
const postOf = (r) => ({ id: r.id, userId: r.user_id, homeOrgId: r.home_org_id, name: r.name, body: r.body, createdAt: r.created_at });
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** Add a seat straight away (the client seeds use this). */
export function seedRegistration(q, newId, now, { hostOrgId, eventId, userId = null, homeOrgId = null, name, email = '', role = 'learner', at = now() }) {
  q('INSERT INTO convene_regs (id, host_org_id, event_id, user_id, home_org_id, name, email, role, status, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(newId('reg'), hostOrgId, eventId, userId, homeOrgId, name, email, role, 'going', at, at);
}
export function seedPost(q, newId, { hostOrgId, eventId, userId = null, homeOrgId = null, name, body, at }) {
  q('INSERT INTO convene_posts (id, host_org_id, event_id, user_id, home_org_id, name, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(newId('cpost'), hostOrgId, eventId, userId, homeOrgId, name, body, at);
}

/**
 * @param {{ q: (sql: string) => any, now: () => string, newId: (p: string) => string, orgById: (id: string) => any,
 *   readDoc: (orgId: string, name: string) => any, liveLinks: () => { hubId: string, memberId: string, status: string }[],
 *   mayUse: (a: any, pluginId: string) => boolean, planOf: (org: any) => string, bump: (key: string, max: number) => void,
 *   audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void }} deps
 */
export function conveneRoutes({ q, now, newId, orgById, readDoc, liveLinks, mayUse, planOf, bump, audit }) {
  const eventsOf = (orgId) => migrateConvene(readDoc(orgId, 'convene')).events;
  const regsFor = (hostOrgId, eventId) => q('SELECT * FROM convene_regs WHERE host_org_id = ? AND event_id = ?').all(hostOrgId, eventId).map(regOf);
  const card = (o) => (o ? { id: o.id, name: o.name, slug: o.slug } : null);

  /** How org `me` stands to host `host`: 'self' | 'federation' | 'network' | 'none'. */
  function relation(me, host, links = liveLinks()) {
    if (me === host) return 'self';
    const hubDoc = readDoc(host, 'hub');
    if (hubDoc && isHubDoc(hubDoc, host) && unitForOrg(hubDoc, me)) return 'federation';
    // A branch's own hub (one step or more up) also counts as its federation.
    const mine = readDoc(me, 'hub');
    if (mine?.memberOf?.hubOrgId === host) return 'federation';
    // And the hub sees what its offices open beyond their own people.
    if (mine && isHubDoc(mine, me) && unitForOrg(mine, host)) return 'federation';
    return networkOf(me, links.filter((l) => l.status === 'active')).has(host) ? 'network' : 'none';
  }

  /** Orgs whose events I might see: my network, and the orgs above me in a federation. */
  function hostsFor(me, links) {
    const active = links.filter((l) => l.status === 'active');
    const mine = readDoc(me, 'hub');
    const offices = mine && isHubDoc(mine, me) ? Object.values(mine.units).map((u) => u.orgId).filter(Boolean) : [];
    return [...new Set([me, ...networkOf(me, active).keys(), ...ancestorsOf(me, active), ...offices])];
  }

  const findEvent = (a, host, id) => {
    const o = orgById(String(host ?? ''));
    const e = o && o.status === 'active' ? eventsOf(o.id)[String(id ?? '')] : null;
    if (!e || !canSee(e, relation(a.org.id, o.id))) throw new HttpError(404, 'No such event');
    return { o, e };
  };
  const myReg = (a, host, id) => (a.user ? q("SELECT * FROM convene_regs WHERE host_org_id = ? AND event_id = ? AND user_id = ? AND status != 'cancelled'").get(host, id, a.user.id) : null);
  const summary = (o, e, a) => {
    const regs = regsFor(o.id, e.id);
    const who = whoIsComing(regs, o.id);
    const left = seatsLeft(e, regs, planOf(o));
    const going = !!myReg(a, o.id, e.id);
    const mine = o.id === a.org.id;
    // The call link only for the people signed up and the host's own people.
    return { ...e, online: going || mine ? e.online : (e.online ? 'shown once you sign up' : ''), host: card(o), mine, going, count: who.total, from: { ours: who.ours, otherOrgs: who.otherOrgs, orgs: who.orgs.length, guests: who.guests }, seatsLeft: left.seats, guestSeatsLeft: left.guests };
  };

  async function handle(req, res, a, path) {
    if (!path.startsWith('/api/convene')) return false;
    const method = req.method;
    const url = new URL(req.url, 'http://x');

    // Guests: no sign-in, at the host's own address, only events open to anyone.
    if (path === '/api/convene/public' && method === 'GET') {
      if (!a.org) throw new HttpError(404, 'No organisation at this address');
      const e = eventsOf(a.org.id)[url.searchParams.get('id') ?? ''];
      if (!e || e.audience !== 'public' || e.status === 'draft') throw new HttpError(404, 'No such event');
      const left = seatsLeft(e, regsFor(a.org.id, e.id), planOf(a.org));
      const { online: _o, ...shown } = e;
      return json(res, 200, { ...shown, host: card(a.org), seatsLeft: left.seats, guestSeatsLeft: left.guests, open: e.status === 'open' });
    }
    if (path === '/api/convene/public/register' && method === 'POST') {
      if (!a.org) throw new HttpError(404, 'No organisation at this address');
      bump(`convene:${req.socket?.remoteAddress ?? ''}`, 20);
      const body = await readJson(req, 4_000);
      const e = eventsOf(a.org.id)[String(body?.id ?? '')];
      if (!e || e.audience !== 'public' || e.status !== 'open') throw new HttpError(404, 'No such event, or sign-up has closed');
      const name = String(body?.name ?? '').trim().slice(0, 80);
      const email = String(body?.email ?? '').trim().toLowerCase().slice(0, 200);
      if (!name) throw new HttpError(400, 'Your name, please');
      if (!EMAIL.test(email)) throw new HttpError(400, 'That email doesn’t look right');
      if (body?.consent !== true) throw new HttpError(400, 'Tick the box to let the host keep your name and email for this event');
      const regs = regsFor(a.org.id, e.id);
      if (regs.some((r) => r.status !== 'cancelled' && r.email === email)) return json(res, 200, { ok: true, already: true });
      const left = seatsLeft(e, regs, planOf(a.org));
      if (left.seats === 0) throw new HttpError(409, 'This event is full');
      if (left.guests === 0) throw new HttpError(409, 'The guest seats for this event are taken');
      seedRegistration(q, newId, now, { hostOrgId: a.org.id, eventId: e.id, name, email, role: 'guest' });
      return json(res, 201, { ok: true });
    }

    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');
    if (!mayUse(a, 'convene')) throw new HttpError(403, 'Your organisation doesn’t use Convene');
    const me = a.org.id;

    if (path === '/api/convene/events' && method === 'GET') {
      const links = liveLinks();
      const out = [];
      for (const id of hostsFor(me, links)) {
        const o = orgById(id);
        if (!o || o.status !== 'active') continue;
        const rel = relation(me, id, links);
        for (const e of Object.values(eventsOf(id))) if (canSee(e, rel)) out.push({ ...summary(o, e, a), rel });
      }
      return json(res, 200, { events: out });
    }

    if (path === '/api/convene/event' && method === 'GET') {
      const { o, e } = findEvent(a, url.searchParams.get('host'), url.searchParams.get('id'));
      const s = { ...summary(o, e, a), rel: relation(me, o.id) };
      const mayBoard = s.going || s.mine;
      const posts = mayBoard ? q('SELECT * FROM convene_posts WHERE host_org_id = ? AND event_id = ? AND hidden = 0 ORDER BY created_at').all(o.id, e.id).map(postOf) : [];
      const names = new Map();
      const orgName = (id) => { if (!id) return null; if (!names.has(id)) names.set(id, orgById(id)?.name ?? null); return names.get(id); };
      const out = { ...s, board: mayBoard ? posts.map((p) => ({ ...p, home: orgName(p.homeOrgId), yours: p.userId === a.user?.id })) : null };
      // The host's editors see who is coming; nobody else sees another person's email.
      if (s.mine && a.canEdit) out.registrations = regsFor(o.id, e.id).filter((r) => r.status !== 'cancelled').map((r) => ({ ...r, home: orgName(r.homeOrgId), userId: undefined }));
      return json(res, 200, out);
    }

    if (path === '/api/convene/register' && method === 'POST') {
      const body = await readJson(req, 2_000);
      const { o, e } = findEvent(a, body?.host, body?.id);
      if (e.status !== 'open') throw new HttpError(409, 'Sign-up for this event has closed');
      if (body?.consent !== true) throw new HttpError(400, 'Tick the box to share your name and organisation with the host');
      if (myReg(a, o.id, e.id)) return json(res, 200, summary(o, e, a));
      const left = seatsLeft(e, regsFor(o.id, e.id), planOf(o));
      if (left.seats === 0) throw new HttpError(409, 'This event is full');
      seedRegistration(q, newId, now, { hostOrgId: o.id, eventId: e.id, userId: a.user.id, homeOrgId: me, name: a.user.name || a.user.email, email: a.user.email, role: o.id === me && a.canEdit && body?.role === 'facilitator' ? 'facilitator' : 'learner' });
      audit(a, 'convene.register', o.slug, { event: e.id }, req);
      return json(res, 201, summary(o, e, a));
    }
    if (path === '/api/convene/register' && method === 'DELETE') {
      const { o, e } = findEvent(a, url.searchParams.get('host'), url.searchParams.get('id'));
      q("UPDATE convene_regs SET status = 'cancelled' WHERE host_org_id = ? AND event_id = ? AND user_id = ?").run(o.id, e.id, a.user.id);
      return json(res, 200, summary(o, e, a));
    }

    if (path === '/api/convene/board' && method === 'POST') {
      const body = await readJson(req, 8_000);
      const { o, e } = findEvent(a, body?.host, body?.id);
      if (o.id !== me && !myReg(a, o.id, e.id)) throw new HttpError(403, 'Sign up to post on this board');
      const text = String(body?.body ?? '').trim().slice(0, 4000);
      if (!text) throw new HttpError(400, 'Write something first');
      bump(`convene-post:${a.user.id}`, 60);
      seedPost(q, newId, { hostOrgId: o.id, eventId: e.id, userId: a.user.id, homeOrgId: me, name: a.user.name || a.user.email, body: text, at: now() });
      return json(res, 201, { ok: true });
    }
    let m;
    if ((m = path.match(/^\/api\/convene\/board\/([\w-]+)$/)) && method === 'DELETE') {
      const row = q('SELECT * FROM convene_posts WHERE id = ?').get(m[1]);
      if (!row) throw new HttpError(404, 'No such post');
      const hostEditor = row.host_org_id === me && a.canEdit;
      if (row.user_id !== a.user.id && !hostEditor) throw new HttpError(403, 'Only its author or the host can take it down');
      q('UPDATE convene_posts SET hidden = 1 WHERE id = ?').run(row.id);
      return json(res, 200, { ok: true });
    }
    return false;
  }
  return { handle };
}
