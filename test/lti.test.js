import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { blankCartridge, addBlock, publish } from '../src/learning/cartridge.js';
import { CLAIM, SCOPE_SCORE, checkLaunch, courseOf, scoreOf, scoresUrl, requiredOf, deepLinkClaims } from '../src/learning/lti.js';

function course() {
  let c = { ...blankCartridge({ title: 'Reading the tide', weeks: 1, start: '2026-01-05' }), id: 'crt_tide', summary: 'Example course: how tides work and how to read a tide table.' };
  ({ cartridge: c } = addBlock(c, { id: 'b1', type: 'lesson', start: 0, title: 'What a tide is' }));
  ({ cartridge: c } = addBlock(c, { id: 'b2', type: 'lesson', start: 1, title: 'Reading a tide table' }));
  return publish(c);
}

/* ------------------------------------------------------------ the pure parts */

const NOW = 1_800_000_000;
const good = (over = {}) => ({
  iss: 'https://lms.example', aud: 'dashi-1', sub: 'u-42', iat: NOW, exp: NOW + 300, nonce: 'n1',
  [CLAIM.version]: '1.3.0', [CLAIM.deploymentId]: 'dep-1', [CLAIM.messageType]: 'LtiResourceLinkRequest', [CLAIM.resourceLink]: { id: 'rl1' }, ...over,
});
const want = { issuer: 'https://lms.example', clientId: 'dashi-1', deploymentIds: ['dep-1'], nonce: 'n1', nowSec: NOW };

test('launch claims: each rule that keeps a launch honest', () => {
  assert.deepEqual(checkLaunch(good(), want), { ok: true, why: '', kind: 'resource' });
  assert.equal(checkLaunch(good({ iss: 'https://other.example' }), want).ok, false);
  assert.equal(checkLaunch(good({ aud: 'someone-else' }), want).ok, false);
  assert.equal(checkLaunch(good({ aud: ['dashi-1', 'x'] }), want).ok, false, 'several audiences need azp');
  assert.equal(checkLaunch(good({ aud: ['dashi-1', 'x'], azp: 'dashi-1' }), want).ok, true);
  assert.equal(checkLaunch(good({ exp: NOW - 600 }), want).ok, false, 'expired');
  assert.equal(checkLaunch(good({ iat: NOW + 3600 }), want).ok, false, 'from the future');
  assert.equal(checkLaunch(good({ nonce: 'other' }), want).ok, false, 'nonce');
  assert.equal(checkLaunch(good({ [CLAIM.version]: '1.1' }), want).ok, false);
  assert.equal(checkLaunch(good({ [CLAIM.deploymentId]: 'dep-9' }), want).ok, false);
  assert.equal(checkLaunch(good({ [CLAIM.deploymentId]: 'dep-9' }), { ...want, deploymentIds: [] }).ok, true, 'no list: any deployment');
  assert.equal(checkLaunch(good({ [CLAIM.messageType]: 'LtiSubmissionReviewRequest' }), want).ok, false);
  const dl = checkLaunch(good({ [CLAIM.messageType]: 'LtiDeepLinkingRequest', [CLAIM.dlSettings]: { deep_link_return_url: 'https://lms.example/dl' } }), want);
  assert.equal(dl.kind, 'deeplink');
});

test('which course, the score, and the scores address', () => {
  assert.equal(courseOf({ [CLAIM.custom]: { cartridge: 'crt_a' } }), 'crt_a');
  assert.equal(courseOf({ [CLAIM.targetLinkUri]: 'https://o.dashiapp.ca/lti/launch?course=crt_b' }), 'crt_b');
  assert.equal(courseOf({}), '');
  const snap = { blocks: [{ id: 'a', required: true }, { id: 'b', required: true }, { id: 'c', required: false }] };
  assert.deepEqual(requiredOf(snap), ['a', 'b']);
  assert.deepEqual(requiredOf({ blocks: [{ id: 'x' }] }), ['x'], 'nothing required: everything counts');
  const half = scoreOf(snap, ['a', 'c'], 'u1', 't');
  assert.deepEqual([half.scoreGiven, half.scoreMaximum, half.activityProgress, half.gradingProgress], [1, 2, 'InProgress', 'Pending']);
  const all = scoreOf(snap, ['a', 'b'], 'u1', 't');
  assert.deepEqual([all.activityProgress, all.gradingProgress], ['Completed', 'FullyGraded']);
  assert.equal(scoresUrl('https://lms.example/ags/lineitems/7/lineitem?type_id=1'), 'https://lms.example/ags/lineitems/7/lineitem/scores?type_id=1');
  const d = deepLinkClaims({ clientId: 'dashi-1', issuer: 'https://lms.example', deploymentId: 'dep-1', nowSec: NOW, nonce: 'z', launchUrl: 'https://o/lti/launch', course: { id: 'crt_a', title: 'A', required: 3 }, data: 'opaque' });
  assert.equal(d.aud, 'https://lms.example');
  assert.equal(d[CLAIM.dlContentItems][0].custom.cartridge, 'crt_a');
  assert.equal(d[CLAIM.dlContentItems][0].lineItem.scoreMaximum, 3);
  assert.equal(d[CLAIM.dlData], 'opaque');
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-lti-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test', SOCIAL_ALLOW_LOCAL: 'true' });

// A pretend LMS with its own key.
const lms = generateKeyPairSync('rsa', { modulusLength: 2048 });
const lmsJwk = { ...createPublicKey(lms.privateKey).export({ format: 'jwk' }), kid: 'lms-key-1', alg: 'RS256', use: 'sig' };
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
const lmsSign = (payload, kid = 'lms-key-1', key = lms.privateKey) => {
  const head = `${b64({ alg: 'RS256', typ: 'JWT', kid })}.${b64(payload)}`;
  return `${head}.${sign('sha256', Buffer.from(head), key).toString('base64url')}`;
};
const lmsGot = [];
const fakeLms = async (url, init = {}) => {
  const u = String(url);
  lmsGot.push({ url: u, headers: init.headers ?? {}, body: init.body ?? null });
  if (u === 'http://lms.test/jwks') return new Response(JSON.stringify({ keys: [lmsJwk] }), { status: 200 });
  if (u === 'http://lms.test/token') return new Response(JSON.stringify({ access_token: 'ags-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200 });
  if (u.startsWith('http://lms.test/ags/')) return new Response('', { status: 200 });
  return new Response('no', { status: 404 });
};
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true, ltiFetch: /** @type {any} */ (fakeLms) }); });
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
const REG = { name: 'Example Moodle', issuer: 'http://lms.test', clientId: 'dashi-1', deploymentIds: 'dep-1', authUrl: 'http://lms.test/auth', tokenUrl: 'http://lms.test/token', jwksUrl: 'http://lms.test/jwks' };

/** Start a login and come back with the state and nonce the LMS would echo. */
async function loginStart(H) {
  const r = await call(H, 'GET', `/lti/login?iss=${encodeURIComponent('http://lms.test')}&login_hint=u-42&client_id=dashi-1&target_link_uri=x&lti_message_hint=m1`);
  assert.equal(r.status, 302, r.text);
  const to = new URL(r.headers.location);
  return { to, state: to.searchParams.get('state'), nonce: to.searchParams.get('nonce'), headers: r.headers };
}
const claims = (nonce, over = {}) => {
  const t = Math.floor(Date.now() / 1000);
  return { iss: 'http://lms.test', aud: 'dashi-1', sub: 'u-42', iat: t, exp: t + 300, nonce,
    [CLAIM.version]: '1.3.0', [CLAIM.deploymentId]: 'dep-1', [CLAIM.messageType]: 'LtiResourceLinkRequest', [CLAIM.resourceLink]: { id: 'rl1' },
    [CLAIM.custom]: { cartridge: 'crt_tide' }, [CLAIM.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
    [CLAIM.ags]: { scope: [SCOPE_SCORE], lineitem: 'http://lms.test/ags/lineitems/7/lineitem' }, ...over };
};

test('LTI 1.3: register an LMS, log in, launch a course, mark it done, and the score goes back', async () => {
  const { H, me } = await orgWith('ltiorg', 'standard');
  const c = course();
  assert.equal((await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } })).status, 200);
  const reg = await call(H, 'POST', '/api/lti/platforms', { cookie: me, body: REG });
  assert.equal(reg.status, 200, reg.json?.error);
  assert.match(reg.json.tool.loginUrl, /\/lti\/login$/);
  assert.equal(reg.json.platforms[0].deploymentIds[0], 'dep-1');
  const pid = reg.json.platforms[0].id;
  assert.equal((await call(H, 'POST', `/api/lti/platforms/${pid}/test`, { cookie: me, body: {} })).json.ok, true);

  const { to, state, nonce, headers } = await loginStart(H);
  assert.equal(to.origin, 'http://lms.test');
  assert.equal(to.searchParams.get('response_mode'), 'form_post');
  assert.equal(to.searchParams.get('lti_message_hint'), 'm1');
  assert.match(to.searchParams.get('redirect_uri'), /\/lti\/launch$/);
  assert.ok(!headers['x-frame-options'], 'the LMS may frame it');
  assert.match(headers['content-security-policy'], /frame-ancestors 'self' http:\/\/lms\.test/);

  // A launch signed by someone else is turned away.
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.equal((await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(nonce), 'lms-key-1', stranger), state } })).status, 400);
  // That used up the state: a fresh login for the real launch.
  const l2 = await loginStart(H);
  assert.equal((await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims('wrong-nonce')), state: l2.state } })).status, 400, 'nonce must match');
  const l3 = await loginStart(H);
  const go = await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(l3.nonce)), state: l3.state } });
  assert.equal(go.status, 302, go.text);
  const token = new URL(go.headers.location, 'http://x').searchParams.get('s');
  assert.ok(token);
  assert.equal((await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(l3.nonce)), state: l3.state } })).status, 400, 'a state works once');

  const page = await call(H, 'GET', `/lti.html?s=${token}`);
  assert.equal(page.status, 200);
  assert.ok(!page.headers['x-frame-options']);
  const s = await call(H, 'GET', `/api/lti/session/${token}`);
  assert.equal(s.json.kind, 'resource');
  assert.equal(s.json.course.title, 'Reading the tide');
  assert.equal(s.json.grades, true);
  assert.ok(!JSON.stringify(s.json).includes('u-42'), 'the learner id stays on the server');

  const d = await call(H, 'POST', `/api/lti/session/${token}/done`, { body: { blockId: 'b1' } });
  assert.equal(d.status, 200, d.json?.error);
  assert.equal(d.json.grade.sent, true, d.json.grade.note);
  const tokenReq = lmsGot.find((x) => x.url === 'http://lms.test/token');
  const assertion = new URLSearchParams(tokenReq.body).get('client_assertion');
  const [h64, p64, s64] = assertion.split('.');
  const jwks = (await call(H, 'GET', '/api/lti/jwks')).json;
  assert.equal(JSON.parse(Buffer.from(h64, 'base64url').toString()).kid, jwks.keys[0].kid);
  assert.ok(verify('sha256', Buffer.from(`${h64}.${p64}`), createPublicKey({ key: jwks.keys[0], format: 'jwk' }), Buffer.from(s64, 'base64url')), 'signed with Dashi’s published key');
  assert.equal(JSON.parse(Buffer.from(p64, 'base64url').toString()).aud, 'http://lms.test/token');
  const score = lmsGot.find((x) => x.url === 'http://lms.test/ags/lineitems/7/lineitem/scores');
  assert.equal(score.headers.authorization, 'Bearer ags-token');
  assert.deepEqual((({ userId, scoreGiven, scoreMaximum }) => ({ userId, scoreGiven, scoreMaximum }))(JSON.parse(score.body)), { userId: 'u-42', scoreGiven: 1, scoreMaximum: 2 });
  await call(H, 'POST', `/api/lti/session/${token}/done`, { body: { blockId: 'b2' } });
  assert.equal(JSON.parse(lmsGot.filter((x) => x.url.endsWith('/scores')).at(-1).body).gradingProgress, 'FullyGraded');
  // Progress is kept for the next launch.
  const l4 = await loginStart(H);
  const again = await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(l4.nonce)), state: l4.state } });
  const t2 = new URL(again.headers.location, 'http://x').searchParams.get('s');
  assert.deepEqual((await call(H, 'GET', `/api/lti/session/${t2}`)).json.done.sort(), ['b1', 'b2']);
  assert.equal((await call(H, 'GET', '/api/lti/setup', { cookie: me })).json.platforms[0].learners, 1);
});

test('LTI deep linking: a teacher picks a course and Dashi signs the answer', async () => {
  const { H } = { H: 'ltiorg.localhost' };
  const l = await loginStart(H);
  const dl = { [CLAIM.messageType]: 'LtiDeepLinkingRequest', [CLAIM.dlSettings]: { deep_link_return_url: 'http://lms.test/dl/return', accept_types: ['ltiResourceLink'], data: 'opaque-7' } };
  const asLearner = await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(l.nonce, dl)), state: l.state } });
  assert.equal(asLearner.status, 400, 'learners can’t pick');
  const l2 = await loginStart(H);
  const go = await call(H, 'POST', '/lti/launch', { form: { id_token: lmsSign(claims(l2.nonce, { ...dl, [CLAIM.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'] })), state: l2.state } });
  assert.equal(go.status, 302, go.text);
  const token = new URL(go.headers.location, 'http://x').searchParams.get('s');
  const page = await call(H, 'GET', `/lti.html?s=${token}`);
  assert.match(page.headers['content-security-policy'], /form-action 'self' http:\/\/lms\.test/);
  const s = await call(H, 'GET', `/api/lti/session/${token}`);
  assert.equal(s.json.kind, 'deeplink');
  assert.deepEqual(s.json.courses.map((x) => x.id), ['crt_tide']);
  const pick = await call(H, 'POST', `/api/lti/session/${token}/pick`, { body: { cartridgeId: 'crt_tide' } });
  assert.equal(pick.status, 200, pick.json?.error);
  assert.equal(pick.json.returnUrl, 'http://lms.test/dl/return');
  const [h64, p64, s64] = pick.json.jwt.split('.');
  const jwks = (await call(H, 'GET', '/api/lti/jwks')).json;
  assert.ok(verify('sha256', Buffer.from(`${h64}.${p64}`), createPublicKey({ key: jwks.keys[0], format: 'jwk' }), Buffer.from(s64, 'base64url')));
  const body = JSON.parse(Buffer.from(p64, 'base64url').toString());
  assert.equal(body[CLAIM.messageType], 'LtiDeepLinkingResponse');
  assert.equal(body[CLAIM.dlData], 'opaque-7');
  assert.equal(body[CLAIM.dlContentItems][0].custom.cartridge, 'crt_tide');
  assert.equal((await call(H, 'POST', `/api/lti/session/${token}/pick`, { body: { cartridgeId: 'crt_tide' } })).status, 400, 'once per window');
});

test('LTI is on the Organization plan and up', async () => {
  const { H, me } = await orgWith('ltibasic', 'basic');
  assert.equal((await call(H, 'GET', '/api/lti/setup', { cookie: me })).status, 403);
  assert.equal((await call(H, 'GET', '/lti/login?iss=x&login_hint=y')).status, 403);
});
