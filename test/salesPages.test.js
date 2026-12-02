import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frenchPage } from '../scripts/sales-fr.js';
import { siteContent } from '../src/platform/salesSite.js';

// Alpha 0.9 stage 9: Dashi's own pages (home, safe AI, pricing and the rest) in French, with an EN|FR switch.
const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-sales-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host: 'localhost', ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('the French copies of the static pages are up to date and fully translated', () => {
  for (const [en, fr] of [['home.html', 'home.fr.html'], ['safe-ai.html', 'safe-ai.fr.html']]) {
    const { html, missing } = frenchPage(readFileSync(en, 'utf8'));
    assert.deepEqual(missing, [], `${en} has text with no French`);
    assert.equal(readFileSync(fr, 'utf8'), html, `${fr} is out of date: run node scripts/sales-fr.js`);
    assert.match(html, /<html lang="fr"/);
    assert.match(html, /href="\?lang=en"/);
  }
});

test('while French is off, visitors get the English home page with no switch', async () => {
  const res = await call('GET', '/', { cookie: 'dashi_lang=fr' });
  assert.equal(res.status, 200);
  assert.match(res.text, /<html lang="en"/);
  assert.doesNotMatch(res.text, /nav__lang/);
});

test('with French on, the switch keeps the pick and the pages speak French', async () => {
  const opts = await call('GET', '/api/auth/options');
  const admin = opts.json.dev.find((u) => u.email === 'admin@localhost');
  const cookie = (await call('POST', '/api/auth/dev', { body: { userId: admin.id } })).headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('PUT', '/api/admin/languages', { cookie, body: { on: { fr: true } } })).status, 200);

  const en = await call('GET', '/');
  assert.match(en.text, /href="\?lang=fr"/);

  const pick = await call('GET', '/pricing.html?lang=fr&plan=basic');
  assert.equal(pick.status, 302);
  assert.equal(pick.headers.location, '/pricing.html?plan=basic');
  assert.match(pick.headers['set-cookie'][0], /^dashi_lang=fr;/);

  const home = await call('GET', '/', { cookie: 'dashi_lang=fr' });
  assert.match(home.text, /<html lang="fr"/);
  assert.match(home.text, /Commencer gratuitement/);
  const ai = await call('GET', '/safe-ai.html', { cookie: 'dashi_lang=fr' });
  assert.match(ai.text, /Une IA que tout votre organisme peut comprendre/);

  const info = await call('GET', '/api/platform', { cookie: 'dashi_lang=fr' });
  assert.equal(info.json.site.hero.cta, 'Commencer gratuitement');
  assert.equal((await call('GET', '/api/platform')).json.site.hero.cta, 'Start free');
});

test('a French reader keeps the admin\'s contact address', () => {
  const fr = siteContent({ contact: { email: 'bonjour@example.ca' }, hero: { title: 'English words' } }, 'fr');
  assert.equal(fr.contact.email, 'bonjour@example.ca');
  assert.notEqual(fr.hero.title, 'English words');
});

test('an organisation that signs up in French starts in French', async () => {
  const res = await call('POST', '/api/signup', { cookie: 'dashi_lang=fr', body: { orgName: 'Les Amis du Port', slug: 'amis-du-port', name: 'Rémi', email: 'remi@example.ca', password: 'une longue phrase', accept: true } });
  assert.equal(res.status, 201);
  const doc = (name) => JSON.parse(srv.db.prepare('SELECT json FROM docs WHERE org_id = ? AND name = ?').get(res.json.org.id, name).json);
  assert.equal(doc('org').languages.default, 'fr');
  assert.equal(doc('org').sites['site-main'].name, 'Site public');
  assert.ok(Object.values(doc('strategy').nodes).some((n) => n.title === 'Cadre de Les Amis du Port'));
});

test('a platform admin approves translations and leaves notes; others can\'t', async () => {
  const opts = await call('GET', '/api/auth/options');
  const id = (email) => opts.json.dev.find((u) => u.email === email).id;
  const signIn = async (email) => (await call('POST', '/api/auth/dev', { body: { userId: id(email) } })).headers['set-cookie'][0].split(';')[0];
  const admin = await signIn('admin@localhost');
  const res = await call('PUT', '/api/admin/translations', { cookie: admin, body: { lang: 'fr', changes: [{ key: 'core.language', approved: true, text: 'Langue' }, { key: 'core.language.choose', note: 'Plus court' }, { key: 'bad key!', note: 'x' }] } });
  assert.equal(res.status, 200);
  assert.equal(res.json.fr.approved['core.language'], 'Langue');
  assert.equal(res.json.fr.notes['core.language.choose'], 'Plus court');
  assert.equal(Object.keys(res.json.fr.notes).length, 1);
  assert.equal((await call('PUT', '/api/admin/translations', { cookie: admin, body: { lang: 'en', changes: [] } })).status, 400);
  const other = opts.json.dev.find((u) => !u.isSuper);
  const cookie = (await call('POST', '/api/auth/dev', { body: { userId: other.id } })).headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('GET', '/api/admin/translations', { cookie })).status, 403);
});
