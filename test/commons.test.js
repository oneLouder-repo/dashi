import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as R from '../src/platform/resources.js';
import { commonsEntries, searchCommons, toolboxesWithCart } from '../src/platform/commons.js';
import { resourcesFor, commonsFor } from '../src/platform/clients/resources.js';
import { CLIENT_ORGS, CLIENT_TOPUPS } from '../src/platform/clients/index.js';
import { publicDocs } from '../server/public.js';

// Web Resources, stage 4: the Dashi Commons.
const today = '2026-11-30';
const seeded = (id) => {
  const docs = CLIENT_ORGS.find((o) => o.id === id).docs();
  const read = (n) => docs[n] ?? null;
  const resources = resourcesFor(id, read).resources;
  return { ...docs, resources: commonsFor((n) => (n === 'resources' ? resources : read(n))).resources ?? resources };
};

test('the share tick is off by default, and a board toolbox can never be shared', () => {
  const d = R.migrateResources({ toolboxes: { a: { title: 'A' }, b: { title: 'B', visibility: 'board', commons: true }, c: { title: 'C', commons: true } } });
  assert.equal(d.toolboxes.a.commons, false);
  assert.equal(d.toolboxes.b.commons, false);
  assert.equal(d.toolboxes.c.commons, true);
});

test('the Commons takes only shared toolboxes, from public documents, with every link back to the org', () => {
  const docs = seeded('org-kestrel');
  const pub = publicDocs(docs, today);
  const entries = commonsEntries({ orgId: 'org-kestrel', org: { name: 'Kestrel Bay' }, pub, base: 'https://kestrel.dashi.ca/' });
  assert.equal(entries.length, 1, 'the giving toolkit; the board kit is never shared');
  const e = entries[0];
  assert.equal(e.toolbox.id, 'tb-kestrel-giving');
  assert.ok(e.url.startsWith('https://kestrel.dashi.ca/?site=site-main&view=resources&toolbox='));
  assert.ok(e.items.every((x) => x.url.startsWith('https://kestrel.dashi.ca/?')));
  assert.ok(e.items.every((x) => !x.href || /^https?:\/\//.test(x.href)));
  assert.ok(e.items.some((x) => x.lyceumId), 'its open courses say which Lyceum cart they are');
  // Unshared: gone.
  docs.resources.toolboxes['tb-kestrel-giving'].commons = false;
  assert.equal(commonsEntries({ orgId: 'org-kestrel', org: { name: 'K' }, pub: publicDocs(docs, today), base: 'https://k' }).length, 0);
});

test('a hidden toolbox carries its reason; search narrows cards; a cart finds its toolboxes', () => {
  const pub = publicDocs(seeded('org-kestrel'), today);
  const [e] = commonsEntries({ orgId: 'org-kestrel', org: { name: 'Kestrel Bay' }, pub, base: 'https://k', hidden: { 'tb-kestrel-giving': { reason: 'Broken links', at: today } } });
  assert.equal(e.hidden.reason, 'Broken links');
  const found = searchCommons([e], { q: 'vital' });
  assert.ok(found[0].items.length > 0 && found[0].items.length < e.items.length);
  assert.equal(searchCommons([e], { q: 'zzzz' }).length, 0);
  assert.equal(searchCommons([e], { org: 'org-other' }).length, 0);
  const cart = e.items.find((x) => x.lyceumId).lyceumId;
  assert.deepEqual(toolboxesWithCart([e], cart), [{ title: e.toolbox.title, url: e.url, org: 'Kestrel Bay' }]);
});

test('the Commons top-up shares the Example public toolboxes once, and leaves a choice alone', () => {
  const docs = CLIENT_ORGS.find((o) => o.id === 'org-halcyon').docs();
  const res = structuredClone(resourcesFor('org-halcyon', (n) => docs[n] ?? null).resources);
  // As a platform seeded before stage 4: no share tick saved yet.
  for (const t of Object.values(res.toolboxes)) delete t.commons;
  res.toolboxes['tb-halcyon-sea'].commons = false;
  const out = commonsFor((n) => (n === 'resources' ? res : null)).resources;
  const shared = Object.values(out.toolboxes).filter((t) => t.commons).map((t) => t.id).sort();
  assert.deepEqual(shared, ['tb-halcyon-classroom', 'tb-halcyon-data'], 'one someone switched off stays off');
  assert.deepEqual(commonsFor((n) => (n === 'resources' ? out : null)), {});
  assert.ok(CLIENT_TOPUPS.some((t) => t.id === 'web-resources-commons-kestrel'));
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-commons-'));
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

test('an org shares a toolbox; anyone sees it; the platform admin hides it with a reason the org reads', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const made = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'Shore Trust', slug: 'shoretrust', plan: 'standard', adminEmail: 'lead@shoretrust.example' } });
  assert.ok(made.status < 300, made.json?.error);
  const H = 'shoretrust.localhost';
  const lead = await signIn('lead@shoretrust.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json;
  const sites = { 'site-x': { id: 'site-x', name: 'Shore Trust', visibility: 'public' } };
  assert.equal((await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, sites } })).status, 200);
  const box = { id: 'tb1', title: 'Tide tools', siteId: 'site-x', visibility: 'public', status: 'published', commons: true };
  const card = (id, title) => ({ id, toolboxId: 'tb1', ref: { kind: 'link', url: `https://shore.example/${id}` }, type: 'tool', title, status: 'published' });
  const put = await call(H, 'PUT', '/api/docs/resources', { cookie: lead, body: { id: 'resources', toolboxes: { tb1: box, tb2: { ...box, id: 'tb2', title: 'Board kit', visibility: 'board' } }, items: { a: card('a', 'Tide table'), b: card('b', 'Storm plan') } } });
  assert.equal(put.status, 200, put.json?.error);

  const shelf = (await call('localhost', 'GET', '/api/commons')).json.entries;
  const mine = shelf.find((e) => e.orgId === made.json.id || e.org.name === 'Shore Trust');
  assert.ok(mine, 'the shared toolbox is on the shelf');
  assert.equal(mine.items.length, 2);
  assert.equal(new URL(mine.url).hostname, 'shoretrust.localhost');
  assert.ok(!shelf.some((e) => e.toolbox.title === 'Board kit'));

  // Only the platform admin hides, and needs a reason.
  assert.equal((await call(H, 'POST', '/api/admin/commons/hide', { cookie: lead, body: { orgId: mine.orgId, toolboxId: 'tb1', reason: 'x' } })).status, 403);
  assert.equal((await call('localhost', 'POST', '/api/admin/commons/hide', { cookie: admin, body: { orgId: mine.orgId, toolboxId: 'tb1' } })).status, 400);
  assert.equal((await call('localhost', 'POST', '/api/admin/commons/hide', { cookie: admin, body: { orgId: mine.orgId, toolboxId: 'tb1', reason: 'A link asks for payment' } })).status, 200);
  assert.ok(!(await call('localhost', 'GET', '/api/commons')).json.entries.some((e) => e.orgId === mine.orgId));
  const seen = (await call(H, 'GET', '/api/commons/mine', { cookie: lead })).json;
  assert.equal(seen.hidden.tb1.reason, 'A link asks for payment');
  assert.ok((await call('localhost', 'GET', '/api/admin/commons', { cookie: admin })).json.entries.some((e) => e.orgId === mine.orgId && e.hidden));
  assert.equal((await call('localhost', 'POST', '/api/admin/commons/unhide', { cookie: admin, body: { orgId: mine.orgId, toolboxId: 'tb1' } })).status, 200);
  assert.ok((await call('localhost', 'GET', '/api/commons')).json.entries.some((e) => e.orgId === mine.orgId));
  assert.equal((await call(H, 'GET', '/api/commons/mine')).status, 403, 'visitors don’t read an org’s notes');
});
