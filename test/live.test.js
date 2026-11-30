import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Facilitation mode (server/live.js) on a throwaway server with the example orgs.
const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-live-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

const EX = 'example.localhost';
function call(method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: { host: EX, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function signIn(email) {
  const opts = await call('GET', '/api/auth/options');
  const user = opts.json.dev.find((u) => u.email === email);
  const res = await new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify({ userId: user.id }));
    const req = request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: '/api/auth/dev', headers: { host: EX, 'content-type': 'application/json', 'x-toolbox': '1' } }, resolve);
    req.on('error', reject); req.write(data); req.end();
  });
  res.resume();
  return res.headers['set-cookie'][0].split(';')[0];
}
/** Listen on the event stream and collect events. */
function stream(cookie) {
  const got = [];
  return new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port: srv.port, method: 'GET', path: '/api/events', headers: { host: EX, cookie } }, (res) => {
      let buf = '';
      res.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.+)$/m.exec(block)?.[1], data = /^data: (.+)$/m.exec(block)?.[1];
          if (ev && data) got.push({ event: ev, data: JSON.parse(data) });
        }
      });
      resolve({ got, close: () => req.destroy() });
    });
    req.end();
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a live session: ops are applied in order, pushed to others, and saved', async () => {
  const admin = await signIn('amara@example.org');
  const map = (await call('GET', '/api/docs/maps', { cookie: admin })).json;
  const mapId = Object.keys(map.maps)[0];
  const base = `/api/live/maps/${mapId}`;
  assert.equal((await call('GET', base, { cookie: admin })).json.session, null);

  const ears = await stream(admin);
  const start = await call('POST', `${base}/start`, { cookie: admin });
  assert.equal(start.status, 201);
  assert.equal(start.json.session.seq, 0);

  const doc = (await call('GET', `${base}?doc=1`, { cookie: admin })).json.doc;
  const actorId = Object.keys(doc.actors)[0];
  const r1 = await call('POST', `${base}/ops`, { cookie: admin, body: { cid: 'c1', ops: [{ op: 'updateActor', id: actorId, patch: { label: 'Renamed live' } }] } });
  assert.equal(r1.json.seq, 1);
  assert.deepEqual(r1.json.rejected, []);
  // An edit to something that isn't there is refused, quietly, without breaking the session.
  const r2 = await call('POST', `${base}/ops`, { cookie: admin, body: { cid: 'c2', ops: [{ op: 'updateActor', id: 'actor_gone', patch: { label: 'x' } }, { op: 'nonsense' }] } });
  assert.deepEqual(r2.json.rejected, [0, 1]);
  assert.equal(r2.json.seq, null);

  // The whole-map save is refused while the session holds the map.
  const put = await call('PUT', `/api/docs/map/${mapId}`, { cookie: admin, body: doc });
  assert.equal(put.status, 409);
  assert.equal(put.json.live, true);

  // Catching up after a gap.
  const since = (await call('GET', `${base}/ops?since=0`, { cookie: admin })).json;
  assert.equal(since.ops.length, 1);
  assert.equal(since.ops[0].cid, 'c1');

  await wait(60);
  const op = ears.got.find((e) => e.event === 'op');
  assert.ok(op, 'the op went down the event stream');
  assert.equal(op.data.mapId, mapId);
  assert.equal(op.data.ops[0].patch.label, 'Renamed live');
  assert.ok(ears.got.some((e) => e.event === 'live' && e.data.kind === 'state'));

  // Freeze: changes wait; rounds: add only.
  await call('POST', `${base}/control`, { cookie: admin, body: { action: 'freeze' } });
  assert.equal((await call('GET', base, { cookie: admin })).json.session.frozen, true);
  await call('POST', `${base}/control`, { cookie: admin, body: { action: 'thaw' } });
  const round = await call('POST', `${base}/control`, { cookie: admin, body: { action: 'round', minutes: 5, addOnly: true, anonymous: true } });
  assert.equal(round.json.session.round.addOnly, true);
  // In an anonymous round nobody is told who made a change.
  await call('POST', `${base}/ops`, { cookie: admin, body: { cid: 'c3', ops: [{ op: 'addActor', id: 'actor_live1', data: { label: 'Sticky', place: { depth: 0.5, spread: 0 }, w: 176, h: 108 } }] } });
  await wait(60);
  const anon = ears.got.filter((e) => e.event === 'op').at(-1);
  assert.equal(anon.data.by, null);

  // Ending writes the map and tells everyone.
  const endRes = await call('POST', `${base}/control`, { cookie: admin, body: { action: 'end' } });
  assert.equal(endRes.json.session, null);
  const saved = (await call('GET', `/api/docs/map/${mapId}`, { cookie: admin })).json;
  assert.equal(saved.actors[actorId].label, 'Renamed live');
  assert.equal(saved.actors.actor_live1.label, 'Sticky');
  await wait(60);
  assert.ok(ears.got.some((e) => e.event === 'live' && e.data.session === null && e.data.ended));
  ears.close();
});

test('read-only members can watch a session but not change the map', async () => {
  const opts = await call('GET', '/api/auth/options');
  const viewer = opts.json.dev.find((u) => ['viewer', 'board', 'guest'].includes(u.role));
  if (!viewer) return; // the example org has no read-only member
  const admin = await signIn('amara@example.org');
  const mapId = Object.keys((await call('GET', '/api/docs/maps', { cookie: admin })).json.maps)[0];
  await call('POST', `/api/live/maps/${mapId}/start`, { cookie: admin });
  const v = await signIn(viewer.email);
  assert.notEqual((await call('GET', `/api/live/maps/${mapId}`, { cookie: v })).json.session, null);
  assert.equal((await call('POST', `/api/live/maps/${mapId}/ops`, { cookie: v, body: { cid: 'v', ops: [] } })).status, 403);
  assert.equal((await call('POST', `/api/live/maps/${mapId}/start`, { cookie: v })).status, 403);
  await call('POST', `/api/live/maps/${mapId}/control`, { cookie: admin, body: { action: 'end' } });
});

test('visitors hear nothing and can do nothing', async () => {
  const r = await call('GET', '/api/live/maps/anything');
  assert.equal(r.status, 403);
});
