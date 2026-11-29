import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// AI governance stage 2: the monthly digest goes to an org's AI leads (or admins), once a month, counts only.
const dataDir = mkdtempSync(join(tmpdir(), 'dashi-aidigest-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test', SUPER_ADMIN_PASSWORD: 'a long test passphrase' });

let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

test('the digest goes once, in the first week, to admins when no AI lead is named, without prompt text', async () => {
  const { outbox } = await import('../server/mail.js');
  const org = srv.db.prepare("SELECT o.* FROM orgs o JOIN memberships m ON m.org_id = o.id AND m.role = 'admin' JOIN users u ON u.id = m.user_id AND u.email != '' LIMIT 1").get();
  assert.ok(org, 'a seeded org with an admin');
  srv.app.writeDoc(org.id, 'ai', { id: 'ai', log: {}, settings: { review: 'stop' }, flags: {} });
  srv.db.prepare("INSERT INTO ai_requests (id, org_id, at, text, level, findings, status) VALUES ('r1', ?, '2026-11-12T10:00:00Z', 'SECRET TEXT', 'stop', ?, 'blocked')").run(org.id, JSON.stringify([{ id: 'health' }]));
  const before = outbox.length;
  assert.equal(await srv.app.aiDigests('2026-12-15'), 0, 'not after the first week');
  const n = await srv.app.aiDigests('2026-12-02');
  assert.ok(n >= 1);
  const mail = outbox.slice(before).find((m) => /AI at .*: 2026-11 in brief/.test(m.subject));
  assert.ok(mail, 'sent');
  assert.match(mail.text, /Health information \(1\)/);
  assert.ok(!mail.text.includes('SECRET TEXT'));
  assert.equal(await srv.app.aiDigests('2026-12-03'), 0, 'once a month');
});
