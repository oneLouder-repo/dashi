/**
 * Looking after which orgs a server keeps (server/orgs-cli.js): a list of
 * every org with what it holds, and a prune that removes every org except
 * the ones named, so a live server can be cleaned out down to its real orgs.
 *
 * A prune never deletes media files unless asked (`media: true`): the rows go
 * with the org, the files stay on disk or in the bucket, so restoring the
 * database snapshot taken just before brings every org back whole. Once the
 * prune has settled, `orphans` finds the files no org owns any more.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const count = (db, sql, ...args) => db.prepare(sql).get(...args)?.n ?? 0;

/** The orgs linked to a hub (pending or active), for keeping a network whole. */
const liveMembers = (db, hubId) => db.prepare("SELECT member_id FROM org_links WHERE hub_id = ? AND status IN ('pending', 'active')").all(hubId).map((r) => r.member_id);

/** Every org, oldest first, with members, documents, media and addresses. */
export function listOrgs(db) {
  return db.prepare('SELECT id, slug, name, plan, status, created_at FROM orgs ORDER BY created_at, slug').all().map((o) => ({
    ...o,
    members: count(db, 'SELECT COUNT(*) AS n FROM memberships WHERE org_id = ?', o.id),
    docs: count(db, 'SELECT COUNT(*) AS n FROM docs WHERE org_id = ?', o.id),
    files: count(db, 'SELECT COUNT(*) AS n FROM media WHERE org_id = ?', o.id),
    bytes: count(db, 'SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE org_id = ?', o.id),
    domains: db.prepare('SELECT host FROM domains WHERE org_id = ?').all(o.id).map((d) => d.host),
    members_of: liveMembers(db, o.id).length,
  }));
}

/**
 * What a prune keeping `keep` (slugs or ids) would remove. Throws when a name
 * in `keep` matches no org, so a typo can never delete the org it meant.
 * Keeping a hub keeps every org linked to it (and theirs), so a network stays whole.
 */
export function prunePlan(db, keep) {
  const names = [...new Set(keep.map((k) => String(k).trim().toLowerCase()).filter(Boolean))];
  if (!names.length) throw new Error('Name at least one org to keep (--keep sjr,kestrel,...).');
  const orgs = listOrgs(db);
  const unknown = names.filter((n) => !orgs.some((o) => o.slug === n || o.id.toLowerCase() === n));
  if (unknown.length) throw new Error(`No org called ${unknown.join(', ')}. Nothing was changed. Run "npm run orgs" for the list.`);
  const keepIds = new Set(orgs.filter((o) => names.includes(o.slug) || names.includes(o.id.toLowerCase())).map((o) => o.id));
  for (const queue = [...keepIds]; queue.length;) {
    for (const id of liveMembers(db, queue.shift())) if (!keepIds.has(id)) { keepIds.add(id); queue.push(id); }
  }
  const kept = orgs.filter((o) => keepIds.has(o.id));
  const gone = orgs.filter((o) => !kept.includes(o));
  const goneIds = new Set(gone.map((o) => o.id));
  // People left with no org once these go (platform admins always stay).
  const users = db.prepare('SELECT id, email, name, is_super FROM users ORDER BY email').all().filter((u) => {
    if (u.is_super) return false;
    const orgsOf = db.prepare('SELECT org_id FROM memberships WHERE user_id = ?').all(u.id).map((m) => m.org_id);
    return orgsOf.length > 0 && orgsOf.every((id) => goneIds.has(id));
  });
  const loose = db.prepare('SELECT u.id, u.email FROM users u WHERE u.is_super = 0 AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id) ORDER BY u.email').all();
  return { kept, gone, users, loose };
}

/**
 * Remove the orgs in `plan.gone` in one transaction (the foreign keys take
 * their documents, members, media rows and the rest with them). With
 * `users`, also removes the people left with no org (plan.users and the
 * loose ones). With `media`, also deletes those orgs' files (`store` from
 * server/media.js). Returns what it did.
 * @param {any} db
 * @param {{ gone: any[], users: any[], loose: any[] }} plan
 * @param {{ users?: boolean, media?: boolean, store?: any }} [opts]
 */
export async function prune(db, plan, { users = false, media = false, store = null } = {}) {
  const ids = plan.gone.map((o) => o.id);
  const people = users ? [...plan.users, ...plan.loose].map((u) => u.id) : [];
  db.exec('BEGIN IMMEDIATE');
  try {
    const delOrg = db.prepare('DELETE FROM orgs WHERE id = ?');
    for (const id of ids) delOrg.run(id);
    const delUser = db.prepare('DELETE FROM users WHERE id = ? AND is_super = 0');
    for (const id of people) delUser.run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (media && store) for (const id of ids) await store.removeOrg(id);
  return { orgs: ids.length, users: people.length, media: Boolean(media && store) };
}

/**
 * Media no org owns any more: folders under data/media and bucket keys under
 * the media prefix whose org id isn't in the database. With `remove`, deletes them.
 * @param {any} db
 * @param {{ dataDir: string, bucket?: any, prefix?: string, remove?: boolean }} opts
 */
export async function orphans(db, { dataDir, bucket = null, prefix = 'media/', remove = false }) {
  const { rmSync } = await import('node:fs');
  const live = new Set(db.prepare('SELECT id FROM orgs').all().map((o) => o.id));
  const out = { disk: [], bucket: {} };
  let dirs = [];
  try { dirs = readdirSync(join(dataDir, 'media'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* no media folder */ }
  for (const name of dirs) {
    // Shared folders (podBeam, trial shows' sources) aren't an org's.
    if (!/^org[-_]/.test(name) || live.has(name)) continue;
    out.disk.push(name);
    if (remove) rmSync(join(dataDir, 'media', name), { recursive: true, force: true });
  }
  if (bucket) {
    for (const key of await bucket.list(prefix)) {
      const orgId = key.slice(prefix.length).split('/')[0];
      if (!orgId || live.has(orgId)) continue;
      (out.bucket[orgId] ??= []).push(key);
    }
    if (remove) for (const keys of Object.values(out.bucket)) for (const key of keys) await bucket.del(key);
  }
  return out;
}
