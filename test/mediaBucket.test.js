import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bucketClient } from '../server/bucket.js';

/*
 * A pretend S3 bucket: keeps objects in memory and answers PUT, HEAD, GET
 * (with ranges), DELETE and ListObjectsV2, path-style, refusing anything unsigned.
 */
const objects = new Map();
const seen = [];
const fake = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  seen.push(`${req.method} ${url.pathname}`);
  if (!/^AWS4-HMAC-SHA256 Credential=test-key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[\w;-]+, Signature=[0-9a-f]{64}$/.test(req.headers.authorization ?? '')) {
    res.writeHead(403); return res.end('<Error><Code>AccessDenied</Code></Error>');
  }
  const [, bucket, ...rest] = url.pathname.split('/');
  const key = rest.map(decodeURIComponent).join('/');
  if (bucket !== 'dashi-test') { res.writeHead(404); return res.end('<Error><Code>NoSuchBucket</Code></Error>'); }
  if (req.method === 'PUT') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { objects.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] }); res.writeHead(200); res.end(); });
    return;
  }
  if (req.method === 'GET' && !key) {
    const keys = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix') ?? ''));
    res.writeHead(200, { 'content-type': 'application/xml' });
    return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`);
  }
  const o = objects.get(key);
  if (req.method === 'DELETE') { objects.delete(key); res.writeHead(204); return res.end(); }
  if (!o) { res.writeHead(404); return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
  const r = req.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
  if (r) {
    const [s, e] = [Number(r[1]), Math.min(Number(r[2]), o.body.length - 1)];
    res.writeHead(206, { 'content-length': e - s + 1, 'content-range': `bytes ${s}-${e}/${o.body.length}`, 'content-type': o.type });
    return res.end(req.method === 'HEAD' ? undefined : o.body.subarray(s, e + 1));
  }
  res.writeHead(200, { 'content-length': o.body.length, 'content-type': o.type });
  res.end(req.method === 'HEAD' ? undefined : o.body);
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const endpoint = `http://127.0.0.1:${fake.address().port}`;

// A throwaway Dashi with the bucket switched on.
const dataDir = mkdtempSync(join(tmpdir(), 'dashi-media-'));
Object.assign(process.env, {
  DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test',
  MEDIA_STORAGE: 'bucket', BUCKET_NAME: 'dashi-test', AWS_ENDPOINT_URL_S3: endpoint, AWS_ACCESS_KEY_ID: 'test-key', AWS_SECRET_ACCESS_KEY: 'test-secret',
});
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); fake.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && !Buffer.isBuffer(body) && { 'content-type': 'application/json' }),
      ...(method !== 'GET' && { 'x-toolbox': '1' }), ...headers,
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const raw = Buffer.concat(chunks); let json = null; try { json = JSON.parse(raw.toString('utf8')); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, json, raw }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const EX = 'example.localhost';
async function signIn(email) {
  const user = (await call(EX, 'GET', '/api/auth/options')).json.dev.find((u) => u.email === email);
  return (await call(EX, 'POST', '/api/auth/dev', { body: { userId: user.id } })).headers['set-cookie'][0].split(';')[0];
}

test('signed links match the worked example in the S3 documentation', () => {
  const b = bucketClient({ endpoint: 'https://s3.amazonaws.com', bucket: 'examplebucket', region: 'us-east-1', accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', virtualHost: true });
  const url = new URL(b.signedUrl('test.txt', { seconds: 86400, date: new Date('2013-05-24T00:00:00Z') }));
  assert.equal(url.host, 'examplebucket.s3.amazonaws.com');
  assert.equal(url.searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

test('the bucket client puts, checks, reads ranges, lists and deletes', async () => {
  const b = bucketClient({ endpoint, bucket: 'dashi-test', accessKey: 'test-key', secretKey: 'test-secret' });
  const file = join(dataDir, 'probe.bin');
  writeFileSync(file, Buffer.from('0123456789'));
  await b.putFile('probe/a', file, { type: 'audio/mpeg' });
  assert.deepEqual(await b.head('probe/a'), { size: 10, type: 'audio/mpeg' });
  assert.equal(await b.head('probe/none'), null);
  const part = await b.get('probe/a', { range: 'bytes=2-4' });
  let got = '';
  for await (const c of part) got += c;
  assert.equal(got, '234');
  assert.deepEqual(await b.list('probe/'), ['probe/a']);
  await b.del('probe/a');
  assert.equal(await b.head('probe/a'), null);
  const wrong = bucketClient({ endpoint, bucket: 'dashi-test', accessKey: 'other', secretKey: 'x' });
  await assert.rejects(wrong.head('probe/a'), /403/);
});

test('media moves to the bucket once, keeps its Dashi address and its access checks', async () => {
  const amara = await signIn('amara@example.org');
  const audio = Buffer.alloc(5000, 7);
  const up = await call(EX, 'POST', '/api/media', { body: audio, cookie: amara, headers: { 'content-type': 'audio/mpeg', 'x-filename': 'ep.mp3' } });
  assert.equal(up.status, 201);
  const id = up.json.id;
  const disk = join(dataDir, 'media', 'org-example', id);

  // Move everything on disk (the new upload and the example orgs' files).
  const out = await srv.app.media.move();
  assert.equal(out.failed, 0);
  assert.ok(out.moved >= 1);
  assert.equal(srv.db.prepare('SELECT stored FROM media WHERE id = ?').get(id).stored, 'bucket');
  assert.ok(!existsSync(disk), 'the disk copy goes once the bucket has it');
  assert.equal(objects.get(`media/org-example/${id}`).body.length, 5000);
  assert.equal((await srv.app.media.move()).moved, 0, 'nothing moves twice');
  assert.equal(srv.app.media.status().disk.files, 0);

  // Still private until an episode is out.
  assert.equal((await call(EX, 'GET', `/media/${id}`)).status, 404);
  // A member's browser is sent to a short-lived signed link.
  const go = await call(EX, 'GET', `/media/${id}`, { cookie: amara });
  assert.equal(go.status, 302);
  const link = new URL(go.headers.location);
  assert.equal(link.origin, endpoint);
  assert.equal(link.pathname, `/dashi-test/media/org-example/${id}`);
  assert.equal(link.searchParams.get('X-Amz-Expires'), '900');
  assert.equal(go.headers['cache-control'], 'no-store', 'a redirect is never reused for the app’s own fetch()');
  assert.equal(go.headers.vary, 'Sec-Fetch-Dest');
  assert.equal(link.searchParams.get('response-content-type'), 'audio/mpeg');
  assert.match(link.searchParams.get('response-content-disposition'), /^inline; /);
  // The app's own fetch() is streamed through Dashi, ranges and all.
  const part = await call(EX, 'GET', `/media/${id}`, { cookie: amara, headers: { 'sec-fetch-dest': 'empty', range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal(part.raw.length, 100);
  assert.equal(part.headers['content-range'], 'bytes 100-199/5000');
  assert.equal(part.headers['content-type'], 'audio/mpeg');
  assert.equal(part.headers.vary, 'Sec-Fetch-Dest');
  const framed = await call(EX, 'GET', `/media/${id}`, { cookie: amara, headers: { 'sec-fetch-dest': 'iframe' } });
  assert.equal(framed.status, 200, 'a framed preview is streamed too (the page only frames its own address)');
  assert.equal(framed.raw.length, 5000);
  assert.equal((await call(EX, 'GET', `/media/${id}`, { cookie: amara, headers: { 'sec-fetch-dest': 'audio' } })).status, 302, 'an audio player follows the link');

  // Deleting the file deletes it from the bucket.
  await call(EX, 'DELETE', `/api/media/${id}`, { cookie: amara });
  assert.ok(!objects.has(`media/org-example/${id}`));
  assert.equal((await call(EX, 'GET', `/media/${id}`, { cookie: amara })).status, 404);
});

test('a file deleted while on its way up leaves nothing in the bucket', async () => {
  const amara = await signIn('amara@example.org');
  const up = await call(EX, 'POST', '/api/media', { body: Buffer.alloc(300, 1), cookie: amara, headers: { 'content-type': 'audio/mpeg', 'x-filename': 'gone.mp3' } });
  const id = up.json.id;
  const moving = srv.app.media.move();
  srv.db.prepare('DELETE FROM media WHERE id = ?').run(id);
  await moving;
  assert.ok(!objects.has(`media/org-example/${id}`));
});

test('the storage cap covers the one-shot upload too', async () => {
  const amara = await signIn('amara@example.org');
  srv.db.prepare('UPDATE orgs SET limits = ? WHERE id = ?').run(JSON.stringify({ limits: { storageMb: 1 } }), 'org-example');
  const big = await call(EX, 'POST', '/api/media', { body: Buffer.alloc(2 * 1048576, 1), cookie: amara, headers: { 'content-type': 'audio/mpeg', 'x-filename': 'big.mp3' } });
  assert.equal(big.status, 507);
  srv.db.prepare('UPDATE orgs SET limits = ? WHERE id = ?').run('{}', 'org-example');
});

test('with MEDIA_STORAGE unset again, nothing new moves but moved files stay reachable', async () => {
  const { mediaStore } = await import('../server/media.js');
  const bucket = bucketClient({ endpoint, bucket: 'dashi-test', accessKey: 'test-key', secretKey: 'test-secret' });
  const store = mediaStore({ q: (sql) => srv.db.prepare(sql), dataDir, cfg: { storage: 'disk', prefix: 'media/' }, bucket });
  assert.equal(store.on, false);
  assert.equal((await store.move()).off, true);
  const row = srv.db.prepare("SELECT * FROM media WHERE stored = 'bucket' LIMIT 1").get();
  assert.ok(row, 'an example file moved earlier');
  assert.equal(store.sizeOf(row), row.size);
  let n = 0;
  for await (const c of store.open(row)) n += c.length;
  assert.equal(n, row.size);
});
