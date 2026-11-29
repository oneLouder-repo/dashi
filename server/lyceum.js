/**
 * The Lyceum on the server (alpha 0.5): the platform-wide shelf of open carts.
 * Shared carts live here, not in any org's documents, because everyone reads
 * them. Reading is open to anyone (it's open courseware); sharing reads the
 * cartridge from the org's own `teach` doc, so nobody can share what isn't theirs.
 *
 *   GET    /api/lyceum/carts                 the open shelf (no snapshots)
 *   GET    /api/lyceum/carts/<id>            one cart, with its courseware
 *   GET    /api/lyceum/mine                  our org's shared carts, withdrawn ones too
 *   POST   /api/lyceum/share                 { cartridgeId, licence, subjects, level, next }  share or update
 *   POST   /api/lyceum/carts/<id>/withdraw   take it off the shelf (its org's teachers, or the platform admin)
 *   POST   /api/lyceum/carts/<id>/copied     count a copy into Teach
 */
import { HttpError, json, readJson } from './http.js';
import { listingOf, shareCheck } from '../src/learning/lyceum.js';

export const LYCEUM_SCHEMA = [
  `CREATE TABLE lyceum_carts (
     id TEXT PRIMARY KEY,
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     cartridge_id TEXT NOT NULL,
     title TEXT NOT NULL,
     listing TEXT NOT NULL,
     snapshot TEXT NOT NULL,
     version INTEGER NOT NULL DEFAULT 1,
     status TEXT NOT NULL DEFAULT 'open',
     copies INTEGER NOT NULL DEFAULT 0,
     shared_by TEXT,
     published_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     UNIQUE (org_id, cartridge_id));
   CREATE INDEX lyceum_carts_status ON lyceum_carts (status, updated_at);`,
];

/** Share (or update) one cartridge straight away: the client seeds use this too. */
export function shareCart(q, newId, now, { orgId, cartridge, licence, subjects, level, next = [], by = null }) {
  const { snapshot, ...listing } = listingOf(cartridge, { licence, subjects, level, next });
  const row = q('SELECT id, version FROM lyceum_carts WHERE org_id = ? AND cartridge_id = ?').get(orgId, cartridge.id);
  const at = now();
  if (row) {
    q("UPDATE lyceum_carts SET title = ?, listing = ?, snapshot = ?, version = version + 1, status = 'open', shared_by = ?, updated_at = ? WHERE id = ?")
      .run(listing.title, JSON.stringify(listing), JSON.stringify(snapshot), by, at, row.id);
    return row.id;
  }
  const id = newId('lyc');
  q('INSERT INTO lyceum_carts (id, org_id, cartridge_id, title, listing, snapshot, version, status, copies, shared_by, published_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?)')
    .run(id, orgId, cartridge.id, listing.title, JSON.stringify(listing), JSON.stringify(snapshot), 'open', by, at, at);
  return id;
}

/**
 * @param {{ q: (sql: string) => any, now: () => string, newId: (p: string) => string, orgById: (id: string) => any,
 *   readDoc: (orgId: string, name: string) => any, mayShare: (a: any) => boolean, bump: (key: string, max: number) => void,
 *   audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void }} deps
 */
export function lyceumRoutes({ q, now, newId, orgById, readDoc, mayShare, bump, audit }) {
  const names = new Map();
  const orgCard = (id) => {
    if (!names.has(id)) { const o = orgById(id); names.set(id, o ? { name: o.name, slug: o.slug, active: o.status === 'active' } : null); }
    return names.get(id);
  };
  const cartOf = (r, { withSnapshot = false } = {}) => {
    const o = orgCard(r.org_id);
    return {
      ...JSON.parse(r.listing), id: r.id, orgId: r.org_id, org: o && { name: o.name, slug: o.slug },
      version: r.version, status: r.status, copies: r.copies, publishedAt: r.published_at, updatedAt: r.updated_at,
      ...(withSnapshot ? { snapshot: JSON.parse(r.snapshot) } : {}),
    };
  };
  // An org that has closed takes its carts off the shelf with it.
  const visible = (r) => r.status === 'open' && orgCard(r.org_id)?.active;

  async function handle(req, res, a, path) {
    if (!path.startsWith('/api/lyceum')) return false;
    const method = req.method;
    names.clear();
    let m;

    if (path === '/api/lyceum/carts' && method === 'GET') {
      const rows = q('SELECT * FROM lyceum_carts WHERE status = ? ORDER BY updated_at DESC').all('open');
      return json(res, 200, { carts: rows.filter(visible).map((r) => cartOf(r)) });
    }
    if ((m = path.match(/^\/api\/lyceum\/carts\/([\w-]+)$/)) && method === 'GET') {
      const r = q('SELECT * FROM lyceum_carts WHERE id = ?').get(m[1]);
      const mine = r && a.org && a.member && r.org_id === a.org.id;
      if (!r || (!visible(r) && !mine && !a.isSuper)) throw new HttpError(404, 'That cart isn’t on the shelf');
      return json(res, 200, cartOf(r, { withSnapshot: true }));
    }

    if (!a.user) throw new HttpError(401, 'Sign in first');

    if ((m = path.match(/^\/api\/lyceum\/carts\/([\w-]+)\/copied$/)) && method === 'POST') {
      bump(`lyceum-copy:${a.user.id}`, 30);
      q("UPDATE lyceum_carts SET copies = copies + 1 WHERE id = ? AND status = 'open'").run(m[1]);
      return json(res, 200, { ok: true });
    }
    if ((m = path.match(/^\/api\/lyceum\/carts\/([\w-]+)\/withdraw$/)) && method === 'POST') {
      const r = q('SELECT * FROM lyceum_carts WHERE id = ?').get(m[1]);
      if (!r) throw new HttpError(404, 'No such cart');
      const owner = a.org && a.member && r.org_id === a.org.id && mayShare(a);
      if (!owner && !a.isSuper) throw new HttpError(403, 'Only its organisation’s teachers can take it down');
      q("UPDATE lyceum_carts SET status = 'withdrawn', updated_at = ? WHERE id = ?").run(now(), r.id);
      audit(a, 'lyceum.withdraw', r.title, { cart: r.id }, req);
      return json(res, 200, cartOf(q('SELECT * FROM lyceum_carts WHERE id = ?').get(r.id)));
    }

    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');
    if (path === '/api/lyceum/mine' && method === 'GET') {
      const rows = q('SELECT * FROM lyceum_carts WHERE org_id = ? ORDER BY updated_at DESC').all(a.org.id);
      return json(res, 200, { carts: rows.map((r) => cartOf(r)) });
    }
    if (path === '/api/lyceum/share' && method === 'POST') {
      if (!mayShare(a)) throw new HttpError(403, 'Sharing needs Teach, with permission to change it');
      const body = await readJson(req, 4_000);
      const cartridge = readDoc(a.org.id, 'teach')?.cartridges?.[String(body?.cartridgeId ?? '')];
      const subjects = Array.isArray(body?.subjects) ? body.subjects.map(String) : [];
      const check = shareCheck(cartridge, { licence: body?.licence, subjects });
      if (!check.ok) throw new HttpError(400, check.problems.join(' '));
      // "Follows on to" may only point at carts that are on the shelf.
      const next = (Array.isArray(body?.next) ? body.next : []).map(String).filter((id) => q("SELECT 1 FROM lyceum_carts WHERE id = ? AND status = 'open'").get(id));
      bump(`lyceum-share:${a.org.id}`, 30);
      const id = shareCart(q, newId, now, { orgId: a.org.id, cartridge, licence: body?.licence, subjects, level: body?.level, next, by: a.user.id });
      audit(a, 'lyceum.share', cartridge.title, { cart: id }, req);
      return json(res, 200, cartOf(q('SELECT * FROM lyceum_carts WHERE id = ?').get(id)));
    }
    return false;
  }
  return { handle };
}
