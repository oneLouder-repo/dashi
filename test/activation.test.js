import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Alpha 0.9 stage 7: account activation and the server's words in the reader's language.
// A throwaway server of its own, so sign-in throttling from other tests doesn't reach it.
const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-activate-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
// DNS for the custom-domain tests: what each name resolves to.
const dns = { txt: {}, cname: {}, a: { localhost: ['203.0.113.7'] } };
const resolver = {
  resolveTxt: async (n) => dns.txt[n] ?? [],
  resolveCname: async (n) => dns.cname[n] ?? [],
  resolve4: async (n) => dns.a[n] ?? [],
  resolve6: async () => [],
};
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true, resolver }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

/** A request to the test server, as if to `host`. */
function call(host, method, path, { body, cookie, headers = {}, raw = false } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && !Buffer.isBuffer(body) && { 'content-type': 'application/json' }),
      ...(method !== 'GET' && { 'x-toolbox': '1' }), ...headers,
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text, raw: Buffer.concat(chunks) });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const EX = 'example.localhost';
async function signIn(email, host = EX) {
  const opts = await call(host, 'GET', '/api/auth/options');
  const user = opts.json.dev.find((u) => u.email === email);
  const res = await call(host, 'POST', '/api/auth/dev', { body: { userId: user.id } });
  return res.headers['set-cookie'][0].split(';')[0];
}

test('the platform admin switches French on', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  assert.equal((await call('localhost', 'PUT', '/api/admin/languages', { cookie: admin, body: { on: { fr: true } } })).status, 200);
});

test('an account an admin made is set up at first sign-in and activated from its email, in French', async () => {
  const { outbox } = await import('../server/mail.js');
  const amara = await signIn('amara@example.org');
  const org = (await call(EX, 'GET', '/api/docs/org', { cookie: amara })).json;
  org.staff['s-first'] = { id: 's-first', name: '', roleId: 'staff', email: 'first@colleague.example', teamIds: [] };
  assert.equal((await call(EX, 'PUT', '/api/docs/org', { cookie: amara, body: org })).status, 200);
  const fr = { cookie: 'dashi_lang=fr' };
  const n0 = outbox.length;
  let r = await call(EX, 'POST', '/api/auth/activate', { body: { email: 'nobody@nowhere.example', name: 'N', password: 'long enough pass' }, headers: fr });
  assert.equal(r.status, 200, 'the same answer for an email with no account waiting');
  assert.equal(outbox.length, n0, 'but nothing is sent');
  r = await call(EX, 'POST', '/api/auth/activate', { body: { email: 'first@colleague.example', name: 'Robin Doucet', password: 'short' }, headers: fr });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /au moins 10 caractères/, 'errors come back in the reader’s language');
  r = await call(EX, 'POST', '/api/auth/activate', { body: { email: 'First@Colleague.example', name: 'Robin Doucet', password: 'a long first password' }, headers: fr });
  assert.equal(r.status, 200);
  const mail = outbox.at(-1);
  assert.equal(mail.to, 'first@colleague.example');
  assert.match(mail.subject, /Activez votre compte pour Example STEM Outreach Network/);
  assert.match(mail.html, /Activer mon compte/);
  assert.match(mail.html, /dashi-mark-email\.png/);
  assert.match(mail.html, /<html lang="fr">/);
  r = await call(EX, 'POST', '/api/auth/password', { body: { email: 'first@colleague.example', password: 'a long first password' }, headers: fr });
  assert.equal(r.status, 403, 'no password sign-in before activating');
  assert.equal(r.json.needsActivation, true);
  assert.match(r.json.error, /Activez d’abord votre compte/);
  const link = mail.text.match(/\/auth\/verify\?token=(\S+)/);
  assert.match(mail.text, /example\.localhost/, 'the link opens on the org’s own address');
  r = await call(EX, 'GET', `/auth/verify?token=${link[1]}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, '/?welcome=1');
  assert.ok(r.headers['set-cookie'], 'activating signs them in');
  assert.equal((await call(EX, 'POST', '/api/auth/password', { body: { email: 'first@colleague.example', password: 'a long first password' } })).status, 200);
  assert.equal((await call(EX, 'GET', '/api/docs/org', { cookie: amara })).json.staff['s-first'].name, 'Robin Doucet', 'their name goes on the staff list');
  const n1 = outbox.length;
  await call(EX, 'POST', '/api/auth/activate', { body: { email: 'first@colleague.example', name: 'Someone Else', password: 'another long password' } });
  assert.equal(outbox.length, n1, 'an account that is set up can’t be taken over this way');
});

test('server messages and pages speak the reader’s language', async () => {
  const { says } = await import('../server/i18n.js');
  assert.equal(says('fr', 'That email and password don’t match.'), 'Ce courriel et ce mot de passe ne correspondent pas.');
  assert.equal(says('fr', 'Files can be up to 25 MB on your plan.'), 'Les fichiers peuvent aller jusqu’à 25 Mo avec votre forfait.');
  assert.equal(says('fr', 'A message nobody translated'), 'A message nobody translated');
  assert.equal(says('en', 'No such map'), 'No such map');
  const r = await call(EX, 'POST', '/api/auth/password', { body: { email: 'ben@example.org', password: 'wrong' }, headers: { cookie: 'dashi_lang=fr' } });
  assert.equal(r.json.error, 'Ce courriel et ce mot de passe ne correspondent pas.');
  const en = await call(EX, 'POST', '/api/auth/password', { body: { email: 'ben@example.org', password: 'wrong' } });
  assert.equal(en.json.error, 'That email and password don’t match.');
  const page = await call('nowhere.localhost', 'GET', '/', { headers: { 'accept-language': 'fr-CA,fr;q=0.9' } });
  assert.match(page.text, /Adresse inconnue|Rien ici pour l’instant/, 'a page for a visitor follows their browser');
});
