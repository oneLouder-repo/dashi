import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey } from 'node:crypto';
import { blankCartridge, addBlock, publish } from '../src/learning/cartridge.js';
import { enrol, markDone } from '../src/learning/records.js';
import { earnedOf, credentialFor, jwtClaims, decodeJwt, summaryOf } from '../src/learning/badges.js';

function course() {
  let c = { ...blankCartridge({ title: 'Reading the tide', weeks: 1, start: '2026-01-05' }), id: 'crt_tide', summary: 'Tide tables for shore walkers.', credential: { name: 'Tide Reader', rule: 'required-done' }, competencies: [{ id: 'k1', name: 'Tide tables' }] };
  ({ cartridge: c } = addBlock(c, { id: 'b1', type: 'lesson', start: 0, title: 'What a tide is' }));
  ({ cartridge: c } = addBlock(c, { id: 'b2', type: 'lesson', start: 1, title: 'Reading a table' }));
  return publish(c);
}

/* ------------------------------------------------------------ the pure parts */

test('a badge is earned when every required block is done', () => {
  const c = course();
  let learn = enrol({ people: {} }, 's1', c);
  assert.equal(earnedOf(c, learn.people.s1.enrolments[c.id]), false);
  learn = markDone(learn, 's1', c.id, 'b1');
  learn = markDone(learn, 's1', c.id, 'b2');
  assert.equal(earnedOf(c, learn.people.s1.enrolments[c.id]), true);
  assert.equal(earnedOf(c, null), false);
});

test('the credential is an Open Badges 3.0 OpenBadgeCredential that names nobody', () => {
  const cred = credentialFor({ id: 'bdg_x', c: course(), org: 'Shore School', origin: 'https://dashiapp.ca/', recipientHash: 'sha256$abc', salt: 's', issuedOn: '2026-11-30T10:00:00.123Z' });
  assert.deepEqual(cred.type, ['VerifiableCredential', 'OpenBadgeCredential']);
  assert.equal(cred.id, 'https://dashiapp.ca/api/badges/bdg_x');
  assert.equal(cred.validFrom, '2026-11-30T10:00:00Z');
  assert.equal(cred.credentialSubject.identifier[0].hashed, true);
  assert.equal(cred.credentialSubject.achievement.name, 'Tide Reader');
  assert.equal(cred.credentialSubject.achievement.alignment[0].targetName, 'Tide tables');
  const claims = jwtClaims(cred);
  assert.equal(claims.iss, 'https://dashiapp.ca/api/badges/issuer');
  assert.equal(claims.jti, cred.id);
  const s = summaryOf(cred);
  assert.equal(s.from, 'Shore School');
  assert.deepEqual(s.skills, ['Tide tables']);
  assert.ok(!/[\w.]+@[\w.]+\.\w+/.test(JSON.stringify(cred)), 'no email in the badge');
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-badges-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
/** @type {any} */ let verifyJwt;
// The server modules read DATA_DIR when they load, so they load after it is set.
before(async () => { ({ verifyJwt } = await import('../server/badges.js')); srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* */ } resolve({ status: res.statusCode, json }); });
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

test('a learner who finished claims a signed badge; anyone can check it; teachers can take it back', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const made = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'Shore School', slug: 'tideschool', plan: 'standard', adminEmail: 'lead@tideschool.example' } });
  assert.ok(made.status < 300, made.json?.error);
  const H = 'tideschool.localhost';
  const me = await signIn('lead@tideschool.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: me })).json ?? {};
  assert.equal((await call(H, 'PUT', '/api/docs/org', { cookie: me, body: { ...org, plugins: { ...org.plugins, teach: true, learn: true } } })).status, 200);
  const staffId = (await call(H, 'GET', '/api/session', { cookie: me })).json.staffId;
  assert.ok(staffId, 'the lead is on the team');

  const c = course();
  assert.equal((await call(H, 'PUT', '/api/docs/teach', { cookie: me, body: { cartridges: { [c.id]: c } } })).status, 200);
  let learn = enrol({ people: {} }, staffId, c);
  learn = markDone(learn, staffId, c.id, 'b1');
  assert.equal((await call(H, 'PUT', '/api/docs/learn', { cookie: me, body: learn })).status, 200);
  assert.equal((await call(H, 'POST', '/api/badges/claim', { cookie: me, body: { cartridgeId: c.id } })).status, 400, 'not finished yet');

  learn = markDone(learn, staffId, c.id, 'b2');
  assert.equal((await call(H, 'PUT', '/api/docs/learn', { cookie: me, body: learn })).status, 200);
  const got = await call(H, 'POST', '/api/badges/claim', { cookie: me, body: { cartridgeId: c.id } });
  assert.equal(got.status, 200, got.json?.error);
  assert.equal(got.json.check.ok, true);
  assert.equal(got.json.credential.name, 'Tide Reader');
  const again = await call(H, 'POST', '/api/badges/claim', { cookie: me, body: { cartridgeId: c.id } });
  assert.equal(again.json.id, got.json.id, 'one badge per course');

  // Anyone checks it, with the public key the badge points to.
  const pub = await call('localhost', 'GET', `/api/badges/${got.json.id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.check.ok, true);
  const { header } = decodeJwt(pub.json.jwt);
  assert.equal(header.alg, 'RS256');
  assert.match(header.kid, /\/api\/badges\/key$/);
  const jwk = (await call('localhost', 'GET', '/api/badges/key')).json;
  assert.equal(jwk.kty, 'RSA');
  assert.ok(!('d' in jwk), 'never the private half');
  assert.equal(verifyJwt(pub.json.jwt, createPublicKey({ key: jwk, format: 'jwk' })).ok, true);
  const tampered = pub.json.jwt.replace(/\.([^.]+)\./, (_, p) => `.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: 'someone else' })).toString('base64url')}.`);
  assert.equal(verifyJwt(tampered, createPublicKey({ key: jwk, format: 'jwk' })).ok, false, 'a changed badge fails');
  assert.equal((await call('localhost', 'GET', '/api/badges/issuer')).json.type[0], 'Profile');

  assert.equal((await call(H, 'GET', '/api/badges/mine', { cookie: me })).json.badges.length, 1);
  const back = await call(H, 'POST', `/api/badges/${got.json.id}/revoke`, { cookie: me, body: { reason: 'Issued by mistake' } });
  assert.equal(back.status, 200, back.json?.error);
  assert.equal(back.json.check.ok, false);
  assert.equal(back.json.check.signed, true);
  const audit = srv.db.prepare("SELECT action FROM audit_log WHERE action LIKE 'badge.%'").all().map((r) => r.action);
  assert.deepEqual(audit.sort(), ['badge.issue', 'badge.revoke']);
});
