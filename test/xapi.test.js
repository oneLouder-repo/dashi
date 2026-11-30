import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blankCartridge, addBlock, publish } from '../src/learning/cartridge.js';
import { enrol, markDone } from '../src/learning/records.js';
import { newLogLines, statementOf, launchUrl, launchData, cmi5Done, VERB } from '../src/learning/xapi.js';

function course() {
  let c = { ...blankCartridge({ title: 'Reading the tide', weeks: 1, start: '2026-01-05' }), id: 'crt_tide' };
  ({ cartridge: c } = addBlock(c, { id: 'b1', type: 'lesson', start: 0, title: 'What a tide is' }));
  ({ cartridge: c } = addBlock(c, { id: 'b2', type: 'cmi5', start: 1, title: 'Tide simulator', settings: { url: 'http://pkg.test/au/index.html', moveOn: 'Passed' } }));
  return publish(c);
}

/* ------------------------------------------------------------ the pure parts */

test('new log lines become statements that name nobody', () => {
  const c = course();
  const a = enrol({ people: {} }, 's1', c, '2026-11-30T10:00:00.000Z');
  const b = markDone(a, 's1', c.id, 'b1', true, '2026-11-30T10:05:00.000Z');
  const lines = newLogLines(a, b);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].line.verb, 'completed');
  assert.equal(newLogLines(null, a).length, 1, 'joining counts');
  const st = statementOf(c, 's1', lines[0].line, 'https://tide.dashiapp.ca/');
  assert.equal(st.actor.account.homePage, 'https://tide.dashiapp.ca/xapi');
  assert.equal(st.actor.account.name, 's1');
  assert.equal(st.verb.id, VERB.completed);
  assert.match(st.object.id, /cartridges\/crt_tide\/blocks\/b1$/);
});

test('cmi5: launch parameters, launch data and moveOn', () => {
  const u = new URL(launchUrl('https://pkg.example/au/index.html?x=1', { endpoint: 'https://d/api/xapi/lrs/', fetch: 'https://d/api/cmi5/fetch/cmi_1', actor: { objectType: 'Agent', account: { homePage: 'h', name: 's1' } }, registration: 'r1', activityId: 'act' }));
  assert.equal(u.searchParams.get('x'), '1');
  assert.equal(JSON.parse(u.searchParams.get('actor')).account.name, 's1');
  assert.deepEqual(['endpoint', 'fetch', 'registration', 'activityId'].map((k) => !!u.searchParams.get(k)), [true, true, true, true]);
  assert.equal(launchData({ moveOn: 'nonsense', registration: 'r', activityId: 'a', parent: 'p' }).moveOn, 'CompletedOrPassed');
  assert.equal(cmi5Done('Passed', [VERB.completed]), false);
  assert.equal(cmi5Done('Passed', [VERB.passed]), true);
  assert.equal(cmi5Done('CompletedAndPassed', [VERB.passed]), false);
  assert.equal(cmi5Done('CompletedOrPassed', [VERB.completed]), true);
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-xapi-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test', SOCIAL_ALLOW_LOCAL: 'true' });
const lrsGot = [];
const fakeLrs = async (url, init = {}) => {
  lrsGot.push({ url: String(url), auth: init.headers?.authorization, body: init.body ? JSON.parse(init.body) : null });
  if (String(url).endsWith('/about')) return new Response(JSON.stringify({ version: ['1.0.3'] }), { status: 200 });
  return new Response(JSON.stringify([]), { status: 200 });
};
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true, xapiFetch: /** @type {any} */ (fakeLrs) }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && !headers.authorization && { 'x-toolbox': '1' }), ...headers,
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* */ } resolve({ status: res.statusCode, json, headers: res.headers }); });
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
  const staffId = (await call(H, 'GET', '/api/session', { cookie: me })).json.staffId;
  return { H, me, staffId };
}

test('an org links its LRS; Learn saves go there as statements, sealed and named by staff id', async () => {
  const { H, me, staffId } = await orgWith('lrsorg', 'standard');
  const c = course();
  assert.equal((await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } })).status, 200);
  assert.equal((await call(H, 'PUT', '/api/xapi/link', { cookie: me, body: { endpoint: 'http://lrs.test/xapi', username: 'key1' } })).status, 400, 'needs the secret');
  const put = await call(H, 'PUT', '/api/xapi/link', { cookie: me, body: { endpoint: 'http://lrs.test/xapi', username: 'key1', password: 'shh-secret-9876' } });
  assert.equal(put.status, 200, put.json?.error);
  assert.equal(put.json.link.hint, '…9876');
  assert.ok(!JSON.stringify(put.json).includes('shh-secret'), 'never the secret');
  const t = await call(H, 'POST', '/api/xapi/link/test', { cookie: me, body: {} });
  assert.equal(t.json.ok, true, t.json.note);

  let learn = enrol({ people: {} }, staffId, c);
  learn = markDone(learn, staffId, c.id, 'b1');
  assert.equal((await call(H, 'PUT', '/api/docs/learn', { cookie: me, body: learn })).status, 200);
  await srv.app.xapi.sweep();
  const sent = lrsGot.filter((x) => x.url === 'http://lrs.test/xapi/statements');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.length, 2, 'joined + completed');
  assert.equal(sent[0].auth, `Basic ${Buffer.from('key1:shh-secret-9876').toString('base64')}`);
  assert.equal(sent[0].body[0].actor.account.name, staffId);
  // Saving the same doc again sends nothing new.
  assert.equal((await call(H, 'PUT', '/api/docs/learn', { cookie: me, body: learn })).status, 200);
  await srv.app.xapi.sweep();
  assert.equal(lrsGot.filter((x) => x.url === 'http://lrs.test/xapi/statements').length, 1);
  assert.equal((await call(H, 'GET', '/api/xapi/link', { cookie: me })).json.link.sent, 2);
});

test('the LRS link is on the Organization plan and up', async () => {
  const { H, me } = await orgWith('lrsbasic', 'basic');
  assert.equal((await call(H, 'GET', '/api/xapi/link', { cookie: me })).status, 403);
});

test('cmi5: launch, fetch the token once, read launch data, pass, and the block is done', async () => {
  const { H, me, staffId } = await orgWith('cmiorg', 'standard');
  const c = course();
  await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } });
  assert.equal((await call(H, 'POST', '/api/cmi5/launch', { cookie: me, body: { cartridgeId: c.id, blockId: 'b2' } })).status, 403, 'join first');
  await call(H, 'PUT', '/api/docs/learn', { cookie: me, body: enrol({ people: {} }, staffId, c) });
  const go = await call(H, 'POST', '/api/cmi5/launch', { cookie: me, body: { cartridgeId: c.id, blockId: 'b2' } });
  assert.equal(go.status, 200, go.json?.error);
  const u = new URL(go.json.url);
  assert.equal(u.origin, 'http://pkg.test');
  const fetchPath = new URL(u.searchParams.get('fetch')).pathname;
  const tok = await call('localhost', 'POST', fetchPath, { headers: { authorization: 'none' } });
  assert.ok(tok.json['auth-token']);
  assert.equal((await call('localhost', 'POST', fetchPath, { headers: { authorization: 'none' } })).json['error-code'], '1', 'only once');
  const auth = { authorization: `Basic ${tok.json['auth-token']}`, origin: 'http://pkg.test' };
  const ld = await call('localhost', 'GET', `/api/xapi/lrs/activities/state?stateId=LMS.LaunchData&activityId=x&registration=${u.searchParams.get('registration')}`, { headers: auth });
  assert.equal(ld.status, 200);
  assert.equal(ld.json.moveOn, 'Passed');
  assert.equal(ld.headers['access-control-allow-origin'], '*');
  const reg = u.searchParams.get('registration');
  const st = (verb) => ({ actor: JSON.parse(u.searchParams.get('actor')), verb: { id: verb }, object: { id: u.searchParams.get('activityId') }, context: { registration: reg } });
  assert.equal((await call('localhost', 'POST', '/api/xapi/lrs/statements', { headers: auth, body: [st(VERB.initialized), st(VERB.completed)] })).status, 200);
  let learn = (await call(H, 'GET', '/api/docs/learn', { cookie: me })).json;
  assert.ok(!learn.people[staffId].enrolments[c.id].done.b2, 'completed is not enough when it must be passed');
  assert.equal((await call('localhost', 'POST', '/api/xapi/lrs/statements', { headers: auth, body: st(VERB.passed) })).status, 200);
  learn = (await call(H, 'GET', '/api/docs/learn', { cookie: me })).json;
  assert.ok(learn.people[staffId].enrolments[c.id].done.b2, 'passed: done');
  assert.equal((await call('localhost', 'POST', '/api/xapi/lrs/statements', { headers: { authorization: `Basic ${Buffer.from('cmi5:wrong').toString('base64')}` }, body: st(VERB.passed) })).status, 401);
});
