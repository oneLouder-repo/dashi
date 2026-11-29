import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blankCartridge, addBlock } from '../src/learning/cartridge.js';
import { snapshotOf, shareCheck, listingOf, copyOf, licencesFor, learningGraph, familyOf, search, outline, attribution } from '../src/learning/lyceum.js';
import { LYCEUM_SEED, lyceumId } from '../src/platform/clients/lyceum.js';

/* ------------------------------------------------------------ the pure parts */

function sample() {
  let c = { ...blankCartridge({ title: 'Reading the tide', kind: 'course', weeks: 2 }), id: 'crt_t', summary: 'Two weeks on tide tables, for anyone who walks the shore and wants to stay dry.', competencies: [{ id: 'k', name: 'Tide tables' }] };
  const add = (b) => ({ cartridge: c } = addBlock(c, /** @type {any} */ (b)));
  add({ id: 'b1', type: 'lesson', start: 0, title: 'What a tide is', body: 'The moon pulls.', settings: { url: 'https://private.example/x', questions: [{ q: 'Why?', options: ['Moon', 'Wind'], answer: 0 }], sections: [{ kind: 'image', src: 'media/abc.png', alt: 'A chart' }, { kind: 'image', src: 'https://open.example/t.png', alt: 'Tide' }] } });
  add({ id: 'b2', type: 'reading', start: 7, title: 'Reading a table', body: 'Columns and times.' });
  add({ id: 'b3', type: 'lesson', start: 1, title: 'Marking notes', settings: { visibility: 'teachers' } });
  add({ id: 'b4', type: 'podcast', start: 2, title: 'Our episode', ref: { plugin: 'podcasts', id: 'ep1' } });
  return c;
}

test('a snapshot carries only what can travel', () => {
  const s = snapshotOf(sample());
  const ids = s.blocks.map((b) => b.id);
  assert.ok(!ids.includes('b3'), 'teacher-only blocks stay home');
  const b1 = s.blocks.find((b) => b.id === 'b1');
  assert.ok(!('url' in b1.settings), 'links and logistics stay home');
  assert.equal(b1.settings.questions.length, 1);
  assert.deepEqual(b1.settings.sections.map((x) => x.src), [null, 'https://open.example/t.png'], 'private pictures leave only their words');
  assert.equal(s.blocks.find((b) => b.id === 'b4').needs, 'podcasts');
  assert.equal(s.needs.length, 1);
  assert.deepEqual(outline(s).map((w) => w.blocks.length), [2, 1]);
});

test('sharing asks for a title, summary, two blocks, an open licence and a subject', () => {
  const c = sample();
  assert.equal(shareCheck(c, { licence: 'CC BY 4.0', subjects: ['climate'] }).ok, true);
  const bad = shareCheck({ ...blankCartridge({ title: 'New cartridge' }), summary: 'short' }, { licence: 'All rights reserved' });
  assert.equal(bad.problems.length, 5);
  const sa = { ...c, adaptedFrom: { licence: 'CC BY-SA 4.0' } };
  assert.match(shareCheck(sa, { licence: 'CC BY 4.0', subjects: ['climate'] }).problems[0], /share-alike/);
  assert.deepEqual(licencesFor('CC BY-SA 4.0').map((l) => l.id), ['CC BY-SA 4.0']);
  assert.ok(licencesFor('CC BY 4.0').length > 1);
});

test('a copy is a draft that keeps its credit and says what to link', () => {
  const listing = listingOf(sample(), { licence: 'CC BY 4.0', subjects: ['climate', 'nope'], next: ['x', 'x'] });
  assert.deepEqual(listing.subjects, ['climate']);
  assert.deepEqual(listing.next, ['x']);
  const cart = { id: 'lyc_1', status: 'open', version: 2, org: { name: 'Shore School' }, ...listing };
  const copy = copyOf(cart, { by: 's1' });
  assert.equal(copy.status, 'draft');
  assert.equal(copy.visibility, 'org');
  assert.equal(copy.licence, 'CC BY 4.0');
  assert.equal(copy.adaptedFrom.lyceumId, 'lyc_1');
  assert.equal(copy.adaptedFrom.credit, attribution(cart));
  assert.match(copy.blocks.b4.body, /Link your own/);
  assert.ok(!('needs' in copy.blocks.b4));
});

/** The seed as the shelf would list it. */
const shelf = LYCEUM_SEED.map((ex) => ({
  id: lyceumId(ex.key), status: 'open', version: 1, org: { name: ex.orgId },
  ...listingOf({ ...ex.cartridge, adaptedFrom: ex.from ? { lyceumId: lyceumId(ex.from) } : null }, { licence: ex.licence, subjects: ex.subjects, level: ex.level, next: ex.next.map(lyceumId) }),
}));

test('every example cart could be shared for real', () => {
  for (const ex of LYCEUM_SEED) assert.equal(shareCheck(ex.cartridge, { licence: ex.licence, subjects: ex.subjects }).ok, true, ex.key);
  for (const ex of LYCEUM_SEED) assert.match(ex.cartridge.subtitle, /^Example/, `${ex.key} is marked as an example`);
});

test('the learning graph: adapted, follows on to, and shared competencies', () => {
  const { nodes, edges } = learningGraph(shelf);
  assert.equal(nodes.length, LYCEUM_SEED.length);
  const has = (kind, a, b) => edges.some((e) => e.kind === kind && e.from === lyceumId(a) && e.to === lyceumId(b));
  assert.ok(has('adapted', 'waterlab1', 'shorelab'));
  assert.ok(has('adapted', 'sf-plainplans', 'sf-atlantic'));
  assert.ok(has('next', 'waterlab1', 'waterlab2'));
  assert.ok(has('next', 'ai-everyone', 'ai-fairness'));
  assert.ok(edges.some((e) => e.kind === 'shares'));
  const fam = familyOf(shelf.find((c) => c.id === lyceumId('waterlab1')), shelf);
  assert.deepEqual(fam.children.map((c) => c.id), [lyceumId('shorelab')]);
  assert.deepEqual(fam.next.map((c) => c.id), [lyceumId('waterlab2')]);
  assert.equal(learningGraph([{ ...shelf[0], status: 'withdrawn' }]).nodes.length, 0, 'withdrawn carts leave the graph');
});

test('search finds words and subjects on open carts', () => {
  assert.ok(search(shelf, { q: 'seawater' }).some((c) => c.id === lyceumId('waterlab1')));
  assert.ok(search(shelf, { subject: 'ai' }).every((c) => c.subjects.includes('ai')));
  assert.equal(search(shelf, { q: 'zzzz' }).length, 0);
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-lyceum-'));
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

test('a teacher shares a cart; anyone reads it; only its org takes it down', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  for (const slug of ['lyshare', 'lyother']) {
    const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: slug, slug, plan: 'standard', adminEmail: `lead@${slug}.example` } });
    assert.ok(r.status < 300, `${slug}: ${r.json?.error}`);
  }
  const A = 'lyshare.localhost', B = 'lyother.localhost';
  const a = await signIn('lead@lyshare.example', A);
  const b = await signIn('lead@lyother.example', B);

  for (const [host, cookie] of [[A, a], [B, b]]) {
    const org = (await call(host, 'GET', '/api/docs/org', { cookie })).json ?? {};
    assert.equal((await call(host, 'PUT', '/api/docs/org', { cookie, body: { ...org, plugins: { ...org.plugins, teach: true } } })).status, 200, 'switch Teach on');
  }
  const c = sample();
  const put = await call(A, 'PUT', '/api/docs/teach', { cookie: a, body: { cartridges: { [c.id]: c } } });
  assert.equal(put.status, 200, put.json?.error);
  assert.equal((await call(A, 'POST', '/api/lyceum/share', { cookie: a, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: [] } })).status, 400, 'needs a subject');
  assert.equal((await call(B, 'POST', '/api/lyceum/share', { cookie: b, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: ['climate'] } })).status, 400, 'not their cartridge');
  const shared = await call(A, 'POST', '/api/lyceum/share', { cookie: a, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: ['climate'] } });
  assert.equal(shared.status, 200, shared.json?.error);
  const id = shared.json.id;

  const list = (await call('localhost', 'GET', '/api/lyceum/carts')).json;
  assert.ok((list.carts ?? list).some((x) => x.id === id), 'on the public shelf');
  const one = (await call('localhost', 'GET', `/api/lyceum/carts/${id}`)).json;
  assert.ok(!one.snapshot.blocks.some((x) => x.id === 'b3'), 'teacher-only block stays home');

  const again = await call(A, 'POST', '/api/lyceum/share', { cookie: a, body: { cartridgeId: c.id, licence: 'CC BY 4.0', subjects: ['climate'] } });
  assert.equal(again.json.id, id);
  assert.equal(again.json.version, 2, 'sharing again is a new version');

  assert.equal((await call(B, 'POST', `/api/lyceum/carts/${id}/withdraw`, { cookie: b })).status, 403);
  assert.equal((await call(A, 'POST', `/api/lyceum/carts/${id}/withdraw`, { cookie: a })).status, 200);
  const after = (await call('localhost', 'GET', '/api/lyceum/carts')).json;
  assert.ok(!(after.carts ?? after).some((x) => x.id === id), 'off the shelf');
  assert.equal((await call('localhost', 'GET', `/api/lyceum/carts/${id}`)).status, 404);
});
