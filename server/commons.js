/**
 * The Dashi Commons on the server (Web Resources, stage 4). The shelf is worked out from each org's
 * public documents (server/public.js and src/platform/commons.js), so it never holds a copy and never
 * shows more than an org's own public site. Only the platform admin's "hidden" marks live here.
 *
 *   GET    /api/commons                       the shelf: every shared toolbox not hidden (open to anyone)
 *   GET    /api/commons/mine                  our org's toolboxes in the Commons, and any the admin hid, with the reason
 *   GET    /api/admin/commons                 every shared toolbox, hidden ones too (platform admin)
 *   POST   /api/admin/commons/hide            { orgId, toolboxId, reason }  hide one, with a reason the org sees
 *   POST   /api/admin/commons/unhide          { orgId, toolboxId }
 */
import { HttpError, json, readJson } from './http.js';
import { commonsEntries } from '../src/platform/commons.js';

export const COMMONS_SCHEMA = [
  `CREATE TABLE commons_hidden (
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     toolbox_id TEXT NOT NULL,
     reason TEXT NOT NULL,
     hidden_by TEXT,
     hidden_at TEXT NOT NULL,
     PRIMARY KEY (org_id, toolbox_id));`,
];

const DOCS = ['org', 'pages', 'dashboards', 'data', 'strategy', 'podcasts', 'place', 'plandocs', 'resources'];
const TTL = 60_000;

/**
 * @param {{ q: (sql: string) => any, now: () => string, today: () => string, publicDocs: (docs: any, today: string) => any,
 *   readDoc: (orgId: string, name: string) => any, siteBase: (org: any) => string }} deps
 */
export function commonsRoutes({ q, now, today, publicDocs, readDoc, siteBase }) {
  let cache = null;
  const hiddenOf = (orgId) => Object.fromEntries(q('SELECT toolbox_id, reason, hidden_at FROM commons_hidden WHERE org_id = ?').all(orgId).map((r) => [r.toolbox_id, { reason: r.reason, at: r.hidden_at }]));
  /** One org's entries, hidden ones marked. */
  const entriesOf = (o) => {
    const res = readDoc(o.id, 'resources');
    if (!Object.values(res?.toolboxes ?? {}).some((t) => t.commons)) return [];
    const docs = Object.fromEntries(DOCS.map((n) => [n, readDoc(o.id, n)]).filter(([, d]) => d));
    try { return commonsEntries({ orgId: o.id, org: { name: o.name }, pub: publicDocs(docs, today()), base: siteBase(o), hidden: hiddenOf(o.id) }); } catch (err) { console.error(`Commons (${o.id}):`, err.message); return []; }
  };
  /** Every shared toolbox on the platform, newest first; worked out at most once a minute. */
  const all = () => {
    if (cache && Date.now() - cache.at < TTL) return cache.entries;
    const entries = q("SELECT id, name, slug FROM orgs WHERE status = 'active'").all().flatMap(entriesOf)
      .sort((a, b) => String(b.toolbox.updatedAt ?? '').localeCompare(String(a.toolbox.updatedAt ?? '')));
    cache = { at: Date.now(), entries };
    return entries;
  };
  const forget = () => { cache = null; };

  async function handle(req, res, a, path) {
    const method = req.method;
    if (path === '/api/commons' && method === 'GET') return json(res, 200, { entries: all().filter((e) => !e.hidden) }, { 'cache-control': 'public, max-age=60' });
    if (path === '/api/commons/mine' && method === 'GET') {
      if (!a.org || !a.member) throw new HttpError(403, 'Members only');
      const hidden = hiddenOf(a.org.id);
      forget();
      return json(res, 200, { shared: entriesOf(a.org).map((e) => ({ toolboxId: e.toolbox.id, hidden: e.hidden ?? null })), hidden });
    }
    if (path === '/api/admin/commons' && method === 'GET') return json(res, 200, { entries: all() });
    if ((path === '/api/admin/commons/hide' || path === '/api/admin/commons/unhide') && method === 'POST') {
      const body = await readJson(req, 4_000);
      const orgId = String(body?.orgId ?? ''), toolboxId = String(body?.toolboxId ?? '');
      if (!q('SELECT 1 FROM orgs WHERE id = ?').get(orgId) || !toolboxId) throw new HttpError(404, 'No such toolbox');
      if (path.endsWith('/unhide')) q('DELETE FROM commons_hidden WHERE org_id = ? AND toolbox_id = ?').run(orgId, toolboxId);
      else {
        const reason = String(body?.reason ?? '').trim().slice(0, 500);
        if (!reason) throw new HttpError(400, 'Say why, in a line: the organisation sees it.');
        q(`INSERT INTO commons_hidden (org_id, toolbox_id, reason, hidden_by, hidden_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(org_id, toolbox_id) DO UPDATE SET reason = excluded.reason, hidden_by = excluded.hidden_by, hidden_at = excluded.hidden_at`).run(orgId, toolboxId, reason, a.user?.id ?? null, now());
      }
      forget();
      return json(res, 200, { ok: true });
    }
    return false;
  }
  return { handle, all, forget };
}
