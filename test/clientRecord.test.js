import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanProfile, timelineOf, billingCsv, billingLine, daysToRenewal, limitsNote } from '../src/platform/clientRecord.js';

/* ------------------------------------------------------------ the pure parts */

test('a client profile keeps only known fields, trimmed', () => {
  const p = cleanProfile({ stage: 'pilot', renewal: '2027-03-01', tags: ['Ocean', 'ocean', ' '], contacts: [{ name: 'Ana', email: 'ana@x.example', extra: 1 }, { role: 'nobody' }], evil: true });
  assert.equal(p.stage, 'pilot');
  assert.deepEqual(p.tags, ['ocean']);
  assert.deepEqual(p.contacts, [{ name: 'Ana', role: '', email: 'ana@x.example', phone: '' }]);
  assert.ok(!('evil' in p));
  assert.equal(cleanProfile({ stage: 'bogus', renewal: 'soon' }).stage, null);
  assert.equal(cleanProfile({ renewal: 'soon' }).renewal, null);
  assert.equal(daysToRenewal({ renewal: '2027-01-11' }, '2027-01-01'), 10);
  assert.equal(daysToRenewal({}, '2027-01-01'), null);
});

test('the timeline merges everything, newest first, and skips bare note lines', () => {
  const t = timelineOf({
    org: { created_at: '2026-01-01T00:00:00Z' },
    notes: [{ id: 'n1', kind: 'call', text: 'Spoke with the ED', at: '2026-03-01T00:00:00Z', by_name: 'D' }],
    billingLog: [{ kind: 'plan', from_value: 'free', to_value: 'standard', at: '2026-02-01T00:00:00Z' }],
    audit: [{ action: 'POST /api/admin/orgs/o1/notes', at: '2026-03-01T00:00:00Z' }, { action: 'POST /api/admin/orgs/o1/plugins', at: '2026-02-15T00:00:00Z', email: 'a@x' }],
    tickets: [{ n: 4, title: 'Help', status: 'new', created_at: '2026-02-20T00:00:00Z' }],
  });
  assert.deepEqual(t.map((e) => e.title), ['Call', 'Ticket #4: Help', 'Plugins changed', 'Plan: free → standard', 'Joined Dashi']);
});

test('the billing log reads well and exports safely', () => {
  assert.equal(billingLine({ kind: 'payment', amount_cents: 11900, currency: 'CAD' }), 'Payment: 119.00 CAD');
  const csv = billingCsv([{ at: '2026-01-01', org_name: '=HYPERLINK("x")', kind: 'note', note: 'a, "b"' }]);
  assert.match(csv, /^When,Organisation/);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/, 'no formulas from a name');
  assert.match(csv, /"a, ""b"""/);
  assert.equal(limitsNote({}), 'Back to the plan’s limits');
  assert.equal(limitsNote({ limits: { users: 50 }, plugins: { ai: false } }), '2 own limits: users 50, ai off');
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-clients-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* */ } resolve({ status: res.statusCode, json, text, headers: res.headers }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function signIn(email, host) {
  const user = (await call(host, 'GET', '/api/auth/options')).json.dev.find((u) => u.email === email);
  const res = await call(host, 'POST', '/api/auth/dev', { body: { userId: user.id } });
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  await call(host, 'POST', '/api/legal/accept', { cookie, body: {} });
  return cookie;
}

test('the platform admin keeps a client record and a billing log; nobody else sees them', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const made = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'Shore Club', slug: 'shoreclub', plan: 'free', adminEmail: 'lead@shoreclub.example' } });
  assert.ok(made.status < 300, made.json?.error);
  const id = made.json.id;

  assert.equal((await call('localhost', 'PATCH', `/api/admin/orgs/${id}`, { cookie: admin, body: { plan: 'standard' } })).status, 200);
  assert.equal((await call('localhost', 'PATCH', `/api/admin/orgs/${id}/billing`, { cookie: admin, body: { comp: true, compUntil: '2027-06-30', compNote: 'Pilot' } })).status, 200);
  const prof = await call('localhost', 'PUT', `/api/admin/orgs/${id}/profile`, { cookie: admin, body: { stage: 'pilot', renewal: '2027-06-30', contacts: [{ name: 'Treasurer', email: 't@shoreclub.example' }] } });
  assert.equal(prof.json.stage, 'pilot');
  const note = await call('localhost', 'POST', `/api/admin/orgs/${id}/notes`, { cookie: admin, body: { kind: 'call', text: 'Kick-off call went well' } });
  assert.equal(note.status, 201);
  assert.equal((await call('localhost', 'POST', `/api/admin/orgs/${id}/notes`, { cookie: admin, body: { text: '  ' } })).status, 400);

  const rec = (await call('localhost', 'GET', `/api/admin/orgs/${id}/record`, { cookie: admin })).json;
  assert.equal(rec.org.name, 'Shore Club');
  assert.equal(rec.profile.contacts[0].name, 'Treasurer');
  assert.deepEqual(rec.billingLog.map((r) => r.kind).sort(), ['comp', 'plan']);
  assert.ok(rec.people.some((p) => p.email === 'lead@shoreclub.example' && p.role === 'admin'));
  assert.ok(rec.timeline.some((e) => e.title === 'Call'));
  assert.ok(rec.timeline.some((e) => e.title === 'Plan: free → standard'));
  assert.ok(rec.limits.some((l) => l.id === 'users'));

  const log = (await call('localhost', 'GET', `/api/admin/billing-log?org=${id}`, { cookie: admin })).json;
  assert.equal(log.rows.length, 2);
  const csv = await call('localhost', 'GET', '/api/admin/billing-log?format=csv', { cookie: admin });
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.text, /Shore Club/);

  assert.equal((await call('localhost', 'DELETE', `/api/admin/orgs/${id}/notes/${note.json.id}`, { cookie: admin })).status, 200);

  const lead = await signIn('lead@shoreclub.example', 'shoreclub.localhost');
  assert.equal((await call('shoreclub.localhost', 'GET', `/api/admin/orgs/${id}/record`, { cookie: lead })).status, 403);
  assert.equal((await call('shoreclub.localhost', 'GET', '/api/admin/billing-log', { cookie: lead })).status, 403);
});
