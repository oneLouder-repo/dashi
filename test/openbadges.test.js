import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blankCartridge, addBlock, publish } from '../src/learning/cartridge.js';
import { listingOf, openCourseOf, countedOf } from '../src/learning/lyceum.js';
import { LYCEUM_SEED } from '../src/platform/clients/lyceum.js';

function course() {
  let c = { ...blankCartridge({ title: 'Reading the tide', weeks: 1, start: '2026-01-05' }), id: 'crt_tide', licence: 'CC BY 4.0',
    summary: 'Example course: how tides work, and how to read a tide table before you head out.', credential: { name: 'Tide Reader' } };
  ({ cartridge: c } = addBlock(c, { id: 'b1', type: 'lesson', start: 0, title: 'What a tide is', required: true }));
  ({ cartridge: c } = addBlock(c, { id: 'b2', type: 'lesson', start: 1, title: 'Reading a tide table', required: true }));
  ({ cartridge: c } = addBlock(c, { id: 'b3', type: 'reflection', start: 2, title: 'Your own beach' }));
  c.blocks.b3 = { ...c.blocks.b3, required: false };
  c.blocks.b1 = { ...c.blocks.b1, required: true };
  c.blocks.b2 = { ...c.blocks.b2, required: true };
  return publish(c);
}

test('an open cart carries its badge; the open course names it', () => {
  const c = course();
  const l = listingOf(c, { licence: 'CC BY 4.0', subjects: ['climate'], badge: true });
  assert.deepEqual(l.badge, { name: 'Tide Reader', parts: 2 });
  assert.equal(listingOf(c, { licence: 'CC BY 4.0' }).badge, null, 'off unless asked');
  const cart = { id: 'lyc_1', ...l };
  assert.deepEqual(countedOf(cart), ['b1', 'b2']);
  const oc = openCourseOf(cart);
  assert.equal(oc.id, 'lyc_1');
  assert.equal(oc.credential.name, 'Tide Reader');
});

test('the four AI literacy courses are on the example shelf with badges, marked Example', () => {
  const lit = LYCEUM_SEED.filter((e) => e.key.startsWith('ai-lit-'));
  assert.equal(lit.length, 4);
  for (const e of lit) {
    assert.equal(e.badge, true);
    assert.match(e.cartridge.subtitle, /^Example/);
    assert.ok(listingOf(e.cartridge, { licence: e.licence, subjects: e.subjects, badge: true }).badge.parts > 0);
  }
  assert.ok(!JSON.stringify(lit).includes('Your AI rules will appear here'), 'the rules course is built from example rules');
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-openbadge-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, form, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = form ? Buffer.from(new URLSearchParams(form).toString()) : body == null ? null : Buffer.from(JSON.stringify(body));
    const type = form ? 'application/x-www-form-urlencoded' : 'application/json';
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': type }), ...(method !== 'GET' && !form && { 'x-toolbox': '1' }), ...headers,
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
  const res = await new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify({ userId: user.id }));
    const req = request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: '/api/auth/dev', headers: { host, 'content-type': 'application/json', 'x-toolbox': '1' } }, (r) => { r.resume(); r.on('end', () => resolve(r)); });
    req.on('error', reject); req.write(data); req.end();
  });
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  await call(host, 'POST', '/api/legal/accept', { cookie, body: {} });
  return cookie;
}
async function orgWith(slug, plan) {
  const admin = await signIn('admin@localhost', 'localhost');
  const made = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: slug, slug, plan, adminEmail: `lead@${slug}.example` } });
  assert.ok(made.status < 300, made.json?.error);
  const H = `${slug}.localhost`;
  const me = await signIn(`lead@${slug}.example`, H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: me })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: me, body: { ...org, plugins: { ...org.plugins, teach: true, learn: true } } });
  return { H, me };
}

test('anyone signed in can take an open course and claim its signed badge', async () => {
  const { H, me } = await orgWith('tideorg', 'standard');
  const c = course();
  assert.equal((await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } })).status, 200);
  const shared = await call(H, 'POST', '/api/lyceum/share', { cookie: me, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: ['climate'], badge: true } });
  assert.equal(shared.status, 200, shared.json?.error);
  assert.equal(shared.json.badge.name, 'Tide Reader');
  const cid = shared.json.id;

  // A reader from another organisation.
  const { H: H2, me: other } = await orgWith('otherorg', 'basic');
  assert.equal((await call(H2, 'GET', `/api/lyceum/carts/${cid}/progress`)).status, 401, 'marks need an account');
  const p = await call(H2, 'GET', `/api/lyceum/carts/${cid}/progress`, { cookie: other });
  assert.equal(p.status, 200, p.json?.error);
  assert.deepEqual(p.json, { done: [], counted: ['b1', 'b2'], badge: null });
  assert.equal((await call(H2, 'POST', `/api/lyceum/carts/${cid}/done`, { cookie: other, body: { blockId: 'b1' } })).status, 200);
  assert.equal((await call(H2, 'POST', `/api/lyceum/carts/${cid}/badge`, { cookie: other, body: {} })).status, 400, 'not yet');
  assert.equal((await call(H2, 'POST', `/api/lyceum/carts/${cid}/done`, { cookie: other, body: { blockId: 'nope' } })).status, 404);
  await call(H2, 'POST', `/api/lyceum/carts/${cid}/done`, { cookie: other, body: { blockId: 'b2' } });
  const b = await call(H2, 'POST', `/api/lyceum/carts/${cid}/badge`, { cookie: other, body: {} });
  assert.equal(b.status, 200, b.json?.error);
  assert.equal(b.json.check.ok, true);
  assert.equal(b.json.credential.credentialSubject.achievement.creator.name, 'tideorg');
  assert.match(b.json.credential.credentialSubject.achievement.id, new RegExp(`/achievements/${cid}$`));
  assert.ok(!JSON.stringify(b.json.credential).includes('lead@otherorg'), 'the email is only a salted hash');
  const again = await call(H2, 'POST', `/api/lyceum/carts/${cid}/badge`, { cookie: other, body: {} });
  assert.equal(again.json.id, b.json.id, 'once per person');
  assert.equal((await call('localhost', 'GET', `/api/badges/${b.json.id}`)).json.check.ok, true, 'the public check page agrees');
  assert.deepEqual((await call(H2, 'GET', '/api/lyceum/badges', { cookie: other })).json.badges.map((x) => x.id), [b.json.id]);
  assert.equal((await call(H2, 'GET', `/api/lyceum/carts/${cid}/progress`, { cookie: other })).json.badge.id, b.json.id);
  // The sharing org's teachers can take it back.
  assert.equal((await call(H, 'POST', `/api/badges/${b.json.id}/revoke`, { cookie: me, body: { reason: 'Example' } })).status, 200);
});

test('a cart shared without its badge has nothing to earn', async () => {
  const { H, me } = await orgWith('nobadge', 'standard');
  const c = { ...course(), id: 'crt_nobadge' };
  await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } });
  const shared = await call(H, 'POST', '/api/lyceum/share', { cookie: me, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: ['climate'] } });
  assert.equal(shared.json.badge, null);
  assert.equal((await call(H, 'GET', `/api/lyceum/carts/${shared.json.id}/progress`, { cookie: me })).status, 400);
});
