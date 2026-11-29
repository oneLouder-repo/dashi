import { HttpError, json, readJson } from './http.js';
import { LIMITS, usageOf } from '../src/platform/plans.js';
import { CLIENT_STAGES, cleanProfile, timelineOf, billingCsv, BILLING_KINDS } from '../src/platform/clientRecord.js';

/**
 * The platform admin's client records (alpha 0.6): one place per organisation
 * for who they are, what they use, what they pay and what has happened. Only
 * the platform admin reaches these routes (server/app.js puts them under
 * /api/admin/), and nothing here is ever shown to the organisation itself.
 *
 *   GET    /api/admin/orgs/<id>/record          everything for the drawer
 *   PUT    /api/admin/orgs/<id>/profile         stage, renewal, contacts, tags
 *   POST   /api/admin/orgs/<id>/notes           a note, call, email or meeting
 *   DELETE /api/admin/orgs/<id>/notes/<noteId>
 *   GET    /api/admin/billing-log[?org=&kind=&format=csv]
 *
 * The billing log is written by logBilling() wherever a plan, comp, status,
 * limit or payment changes (server/app.js), so it is a history, not a guess.
 */
export const CLIENTS_SCHEMA = [
  `CREATE TABLE client_profiles (
     org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE, json TEXT NOT NULL DEFAULT '{}',
     updated_at TEXT NOT NULL, updated_by TEXT);
   CREATE TABLE client_notes (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     kind TEXT NOT NULL DEFAULT 'note', text TEXT NOT NULL, at TEXT NOT NULL, by_user TEXT, by_name TEXT);
   CREATE INDEX client_notes_org ON client_notes (org_id, at);
   CREATE TABLE billing_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL, org_name TEXT,
     at TEXT NOT NULL, kind TEXT NOT NULL, from_value TEXT, to_value TEXT, amount_cents INTEGER, currency TEXT,
     note TEXT, by_user TEXT, by_name TEXT);
   CREATE INDEX billing_log_org ON billing_log (org_id, at);
   CREATE INDEX billing_log_at ON billing_log (at)`,
];

const NOTE_KINDS = ['note', 'call', 'email', 'meeting'];

/** Write one line of the billing log. `who` is the signed-in admin, or null for a payment or the system. */
export function logBilling(q, now, { org, kind, from = null, to = null, amountCents = null, currency = null, note = null, who = null }) {
  if (!BILLING_KINDS.includes(kind)) return;
  const str = (v) => (v == null ? null : String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 300));
  q('INSERT INTO billing_log (org_id, org_name, at, kind, from_value, to_value, amount_cents, currency, note, by_user, by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    org?.id ?? null, org?.name ?? null, now(), kind, str(from), str(to), Number.isFinite(amountCents) ? Math.round(amountCents) : null,
    currency ? String(currency).slice(0, 8).toUpperCase() : null, str(note), who?.id ?? null, who ? (who.name || who.email || null) : null);
}

/**
 * @param {{ q: any, now: () => string, newId: (p: string) => string, orgById: (id: string) => any, orgPlan: (o: any) => any,
 *   readDocs: (orgId: string) => any, storageUsed: (orgId: string) => number, summary: (o: any) => any }} deps
 */
export function clientRoutes({ q, now, newId, orgById, orgPlan, readDocs, storageUsed, summary }) {
  const profileOf = (orgId) => JSON.parse(q('SELECT json FROM client_profiles WHERE org_id = ?').get(orgId)?.json ?? '{}');
  const notesOf = (orgId) => q('SELECT * FROM client_notes WHERE org_id = ? ORDER BY at DESC LIMIT 200').all(orgId);

  function record(org) {
    const plan = orgPlan(org);
    const used = { ...usageOf(readDocs(org.id)), storageMb: Math.round(storageUsed(org.id) / 1048576) };
    const people = q(`SELECT u.id, u.name, u.email, m.role, (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen
      FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY (m.role = 'admin') DESC, u.name`).all(org.id);
    const billingLog = q('SELECT * FROM billing_log WHERE org_id = ? ORDER BY at DESC, id DESC LIMIT 200').all(org.id);
    // What the admin did to this org: the automatic audit line names its path; named actions carry its name.
    const audit = q(`SELECT at, email, action, target FROM audit_log
      WHERE action LIKE ? OR action LIKE ? OR target = ? ORDER BY at DESC LIMIT 100`).all(`%/orgs/${org.id}`, `%/orgs/${org.id}/%`, org.name);
    const requests = q('SELECT id, kind, status, created_at, data FROM requests WHERE org_id = ? ORDER BY created_at DESC LIMIT 50').all(org.id)
      .map((r) => ({ ...r, data: JSON.parse(r.data || '{}') }));
    const tickets = q('SELECT id, n, title, status, kind, created_at FROM tickets WHERE org_id = ? ORDER BY created_at DESC LIMIT 50').all(org.id);
    const payments = q('SELECT id, type, at FROM stripe_events WHERE org_id = ? ORDER BY at DESC LIMIT 50').all(org.id);
    const notes = notesOf(org.id);
    return {
      org: summary(org),
      plan: { id: plan.id, label: plan.label },
      limits: LIMITS.map((l) => ({ id: l.id, label: l.label, unit: l.unit ?? null, max: plan.limits[l.id] ?? null, used: used[l.id] ?? null })),
      billing: JSON.parse(org.billing || '{}'),
      profile: cleanProfile(profileOf(org.id)),
      stages: CLIENT_STAGES,
      people,
      notes,
      billingLog,
      timeline: timelineOf({ org, notes, billingLog, audit, requests, tickets, payments }),
    };
  }

  async function handle(req, res, a, path, url) {
    const method = req.method;
    let m;
    if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/record$/)) && method === 'GET') {
      const org = orgById(m[1]);
      if (!org) throw new HttpError(404, 'No such organisation');
      return json(res, 200, record(org));
    }
    if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/profile$/)) && method === 'PUT') {
      const org = orgById(m[1]);
      if (!org) throw new HttpError(404, 'No such organisation');
      const profile = cleanProfile(await readJson(req, 20_000));
      q(`INSERT INTO client_profiles (org_id, json, updated_at, updated_by) VALUES (?, ?, ?, ?)
         ON CONFLICT (org_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(org.id, JSON.stringify(profile), now(), a.user.id);
      return json(res, 200, profile);
    }
    if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/notes$/)) && method === 'POST') {
      const org = orgById(m[1]);
      if (!org) throw new HttpError(404, 'No such organisation');
      const body = await readJson(req, 10_000);
      const text = String(body?.text ?? '').trim().slice(0, 4000);
      if (!text) throw new HttpError(400, 'Write the note first');
      const id = newId('cnote');
      q('INSERT INTO client_notes (id, org_id, kind, text, at, by_user, by_name) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        id, org.id, NOTE_KINDS.includes(body?.kind) ? body.kind : 'note', text, now(), a.user.id, a.user.name || a.user.email);
      return json(res, 201, q('SELECT * FROM client_notes WHERE id = ?').get(id));
    }
    if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/notes\/([\w-]+)$/)) && method === 'DELETE') {
      const gone = q('DELETE FROM client_notes WHERE id = ? AND org_id = ?').run(m[2], m[1]).changes;
      if (!gone) throw new HttpError(404, 'No such note');
      return json(res, 200, { ok: true });
    }
    if (path === '/api/admin/billing-log' && method === 'GET') {
      const org = url.searchParams.get('org') ?? '';
      const kind = url.searchParams.get('kind') ?? '';
      const rows = q(`SELECT * FROM billing_log WHERE (? = '' OR org_id = ?) AND (? = '' OR kind = ?) ORDER BY at DESC, id DESC LIMIT 2000`).all(org, org, kind, kind);
      if (url.searchParams.get('format') === 'csv') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="dashi-billing-log-${now().slice(0, 10)}.csv"` });
        return res.end(billingCsv(rows));
      }
      return json(res, 200, { rows, kinds: BILLING_KINDS });
    }
    return false;
  }
  return { handle, record };
}
