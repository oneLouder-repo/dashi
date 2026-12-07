import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { listOrgs, prunePlan, prune, orphans } from '../server/orgs.js';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'dashi-orgs-'));
  const db = openDb(dir);
  const at = new Date().toISOString();
  const org = (id, slug) => db.prepare('INSERT INTO orgs (id, slug, name, created_at) VALUES (?, ?, ?, ?)').run(id, slug, slug.toUpperCase(), at);
  const user = (id, email, sup = 0) => db.prepare('INSERT INTO users (id, email, is_super, created_at) VALUES (?, ?, ?, ?)').run(id, email, sup, at);
  const member = (u, o) => db.prepare('INSERT INTO memberships (user_id, org_id) VALUES (?, ?)').run(u, o);
  org('org-sjr', 'sjr'); org('org-kestrel', 'kestrel'); org('org_abc', 'dee'); org('org_t1', 'test-one'); org('org_t2', 'test-two');
  user('u-admin', 'admin@x.ca', 1); user('u-d', 'd@x.ca'); user('u-t', 't@x.ca'); user('u-both', 'both@x.ca'); user('u-loose', 'loose@x.ca');
  member('u-admin', 'org_t1'); member('u-d', 'org_abc'); member('u-t', 'org_t1'); member('u-t', 'org_t2'); member('u-both', 'org_t1'); member('u-both', 'org-sjr');
  db.prepare('INSERT INTO docs (org_id, name, json, updated_at) VALUES (?, ?, ?, ?)').run('org_t1', 'org', '{}', at);
  db.prepare('INSERT INTO media (id, org_id, filename, mimetype, size, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('m1', 'org_t1', 'a.mp3', 'audio/mpeg', 500, at);
  db.prepare('INSERT INTO media (id, org_id, filename, mimetype, size, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('m2', 'org-sjr', 'b.mp3', 'audio/mpeg', 700, at);
  db.prepare('INSERT INTO domains (host, org_id) VALUES (?, ?)').run('socialjusticeradio.ca', 'org-sjr');
  return { dir, db };
}

test('listOrgs shows what each org holds', () => {
  const { dir, db } = setup();
  const sjr = listOrgs(db).find((o) => o.slug === 'sjr');
  assert.deepEqual([sjr.members, sjr.files, sjr.bytes, sjr.domains], [1, 1, 700, ['socialjusticeradio.ca']]);
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('a typo in --keep changes nothing', () => {
  const { dir, db } = setup();
  assert.throws(() => prunePlan(db, ['sjr', 'kestral']), /No org called kestral/);
  assert.throws(() => prunePlan(db, ['']), /at least one/);
  assert.equal(listOrgs(db).length, 5);
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('prune keeps the named orgs (by slug or id), their people and media, and leaves files for a restore', async () => {
  const { dir, db } = setup();
  mkdirSync(join(dir, 'media', 'org_t1'), { recursive: true });
  writeFileSync(join(dir, 'media', 'org_t1', 'm1'), 'x');
  const plan = prunePlan(db, ['SJR', 'kestrel', 'org_abc']);
  assert.deepEqual(plan.gone.map((o) => o.slug).sort(), ['test-one', 'test-two']);
  assert.deepEqual(plan.users.map((u) => u.email), ['t@x.ca']);
  assert.deepEqual(plan.loose.map((u) => u.email), ['loose@x.ca']);

  await prune(db, plan);
  assert.deepEqual(listOrgs(db).map((o) => o.slug).sort(), ['dee', 'kestrel', 'sjr']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 5, 'people stay without --users');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM media WHERE org_id = 'org-sjr'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM docs WHERE org_id = 'org_t1'").get().n, 0);
  assert.ok(existsSync(join(dir, 'media', 'org_t1', 'm1')), 'files stay until orphans --delete');

  const seen = await orphans(db, { dataDir: dir });
  assert.deepEqual(seen.disk, ['org_t1']);
  await orphans(db, { dataDir: dir, remove: true });
  assert.ok(!existsSync(join(dir, 'media', 'org_t1')));
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('keeping a hub keeps its member orgs, and theirs', () => {
  const { dir, db } = setup();
  const at = new Date().toISOString();
  const link = (id, hub, member, status = 'active') => db.prepare('INSERT INTO org_links (id, hub_id, member_id, status, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, hub, member, status, 'hub', at);
  link('l1', 'org_t1', 'org_t2'); link('l2', 'org_t2', 'org_abc'); link('l3', 'org_t1', 'org-kestrel', 'ended');
  assert.equal(listOrgs(db).find((o) => o.slug === 'test-one').members_of, 1);
  const plan = prunePlan(db, ['test-one']);
  assert.deepEqual(plan.kept.map((o) => o.slug).sort(), ['dee', 'test-one', 'test-two']);
  assert.deepEqual(plan.gone.map((o) => o.slug).sort(), ['kestrel', 'sjr'], 'an ended link does not keep an org');
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('prune --users removes people left with no org, never a platform admin', async () => {
  const { dir, db } = setup();
  await prune(db, prunePlan(db, ['sjr', 'kestrel', 'dee']), { users: true });
  const left = db.prepare('SELECT email FROM users ORDER BY email').all().map((u) => u.email);
  assert.deepEqual(left, ['admin@x.ca', 'both@x.ca', 'd@x.ca']);
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('orphans finds bucket files of removed orgs', async () => {
  const { dir, db } = setup();
  const keys = ['media/org-sjr/m2', 'media/org_gone/m9', 'media/org_gone/m8'];
  const deleted = [];
  const bucket = { list: async () => keys, del: async (k) => { deleted.push(k); } };
  const out = await orphans(db, { dataDir: dir, bucket, remove: true });
  assert.deepEqual(out.bucket, { org_gone: ['media/org_gone/m9', 'media/org_gone/m8'] });
  assert.deepEqual(deleted, ['media/org_gone/m9', 'media/org_gone/m8']);
  db.close(); rmSync(dir, { recursive: true, force: true });
});
