/**
 * Where uploaded media lives, and how it gets to people.
 *
 * Every file lands on the server's disk first (data/media/<org>/<id>), as it
 * always has: uploads, imports and the example orgs all write there. With a
 * bucket switched on (MEDIA_STORAGE=bucket, see config.media), the mover
 * below copies each file up to the bucket, checks the copy, marks the row
 * `stored = 'bucket'` and only then removes the disk copy. So a file is
 * always in exactly one known place, and a failed copy just tries again.
 *
 * Links never change: /media/<id> is still the address. Dashi checks who may
 * see the file (server/app.js), then either sends the file from disk, sends
 * the browser to a signed bucket link that works for a few minutes, or
 * streams it from the bucket itself (for the app's own fetch() calls, which
 * would otherwise need the bucket to allow cross-site reads).
 */
import { createReadStream, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { bucketClient } from './bucket.js';
import { send, sendFile } from './http.js';

/** Requests that can follow a redirect to the bucket: players, images and plain opening. */
const REDIRECTABLE = new Set(['audio', 'video', 'track', 'image', 'document']);

/**
 * The bucket client for config.media, or null when media stays on disk.
 * @param {any} cfg
 * @param {{ log?: (...args: any[]) => void, agent?: any }} [opts]
 */
export function mediaBucket(cfg, { log = console.warn, agent } = {}) {
  const missing = ['bucket', 'endpoint', 'accessKey', 'secretKey'].filter((k) => !cfg?.[k]);
  if (missing.length) {
    if (cfg?.storage === 'bucket') log(`MEDIA_STORAGE=bucket, but the bucket's ${missing.join(', ')} isn't set (fly storage create sets them). Media stays on disk.`);
    return null;
  }
  // With keys but MEDIA_STORAGE unset, the client is still made, so files already moved keep playing; nothing new moves.
  return bucketClient({ ...cfg, agent });
}

/**
 * `mediaStore({ q, dataDir, cfg, bucket })`: q is the app's prepared-query
 * helper; `bucket` overrides the client (tests).
 * @param {{ q: (sql: string) => any, dataDir: string, cfg?: any, bucket?: any, log?: (...args: any[]) => void }} opts
 */
export function mediaStore({ q, dataDir, cfg = {}, bucket = mediaBucket(cfg), log = console.warn }) {
  const prefix = cfg.prefix ?? 'media/';
  const keyOf = (row) => `${prefix}${row.org_id}/${row.id}`;
  const diskPath = (row) => join(dataDir, 'media', row.org_id, row.id);
  const inBucket = (row) => row.stored === 'bucket' && bucket;
  /** New files go up to the bucket only when MEDIA_STORAGE=bucket. */
  const moving = !!bucket && cfg.storage === 'bucket';

  /**
   * Send a file someone may see. `opts`: { type, cache, disposition }.
   * Players, images, opened files and podcast apps (no Sec-Fetch-Dest) go
   * to the signed link. The app's own fetch() calls and framed previews are
   * streamed through Dashi, so the bucket needs no cross-site rules and the
   * page's Content-Security-Policy stays 'self'.
   */
  async function serve(req, res, row, { type, cache, disposition }) {
    if (row.stored !== 'bucket') return sendFile(req, res, diskPath(row), /** @type {any} */ ({ type, cache, headers: { 'content-disposition': disposition } }));
    if (!bucket) return send(res, 503, 'This file is in the media bucket, which isn’t set up on this server.');
    const dest = req.headers['sec-fetch-dest'];
    if (cfg.serve !== 'stream' && (!dest || REDIRECTABLE.has(String(dest)))) {
      const seconds = (cfg.linkMinutes ?? 15) * 60;
      const url = bucket.signedUrl(keyOf(row), { seconds, response: { type, disposition, cache } });
      // The redirect itself must not outlive the link it points to.
      // Never cached: the browser keys its cache by address alone, so a cached redirect from the player
      // would send the Studio's own fetch() to the bucket too, where the page's rules block it ("Failed to fetch").
      res.writeHead(302, { location: url, 'cache-control': 'no-store', vary: 'Sec-Fetch-Dest', 'referrer-policy': 'no-referrer' });
      return res.end();
    }
    let up;
    try {
      up = await bucket.get(keyOf(row), { range: req.headers.range });
    } catch (err) {
      log(`Media ${row.id}: the bucket said ${err.message}`);
      return send(res, err.status === 404 ? 404 : 502, err.status === 404 ? 'Not found' : 'The file couldn’t be fetched just now.');
    }
    if (up.statusCode === 416) { up.resume(); return send(res, 416, '', { 'content-range': up.headers['content-range'] ?? `bytes */${row.size}` }); }
    res.writeHead(up.statusCode, {
      'content-type': type, 'accept-ranges': 'bytes', 'cache-control': cache, 'content-disposition': disposition, vary: 'Sec-Fetch-Dest',
      'content-length': up.headers['content-length'],
      ...(up.headers['content-range'] && { 'content-range': up.headers['content-range'] }),
      ...(up.headers['last-modified'] && { 'last-modified': up.headers['last-modified'] }),
    });
    if (req.method === 'HEAD') { up.destroy(); return res.end(); }
    up.pipe(res);
    res.on('close', () => up.destroy());
  }

  /** The file's size in bytes, or -1 when it is missing (disk) or unknown. */
  function sizeOf(row) {
    if (inBucket(row)) return row.size;
    try { return statSync(diskPath(row)).size; } catch { return -1; }
  }

  /** A stream of the whole file that only opens when first read (so a zip of 50 episodes opens one at a time). */
  function open(row) {
    if (!inBucket(row)) return createReadStream(diskPath(row), { highWaterMark: 1 << 20 });
    return Readable.from((async function* () {
      const res = await bucket.get(keyOf(row));
      for await (const chunk of res) yield chunk;
    })());
  }

  /** Remove one file (its row is already gone or going). */
  async function remove(row) {
    rmSync(diskPath(row), { force: true });
    if (bucket && row.stored === 'bucket') await bucket.del(keyOf(row)).catch((err) => log(`Media ${row.id}: couldn’t delete from the bucket (${err.message}).`));
  }

  /** Remove everything an org kept (when the org is deleted). */
  async function removeOrg(orgId) {
    rmSync(join(dataDir, 'media', orgId), { recursive: true, force: true });
    if (!bucket) return;
    try {
      for (const key of await bucket.list(`${prefix}${orgId}/`)) await bucket.del(key);
    } catch (err) { log(`Org ${orgId}: couldn’t clear its media from the bucket (${err.message}).`); }
  }

  let running = null;
  /**
   * Copy files still on disk up to the bucket, oldest first. One run at a
   * time; a second call while one runs waits for it. Returns
   * { moved, missing, failed, bytes }.
   * @param {{ limit?: number, onFile?: (row: any, what: string, err?: Error) => void }} [opts]
   */
  function move({ limit = Infinity, onFile = () => {} } = {}) {
    if (!moving) return Promise.resolve({ moved: 0, missing: 0, failed: 0, bytes: 0, off: true });
    if (running) return running;
    running = (async () => {
      const out = { moved: 0, missing: 0, failed: 0, bytes: 0 };
      const rows = q("SELECT * FROM media WHERE stored = 'disk' ORDER BY created_at, id").all();
      for (const row of rows.slice(0, limit)) {
        const file = diskPath(row);
        let size;
        try { size = statSync(file).size; } catch { out.missing++; onFile(row, 'missing'); continue; }
        try {
          await bucket.putFile(keyOf(row), file, { type: row.mimetype });
          const there = await bucket.head(keyOf(row));
          if (!there || there.size !== size) throw new Error(`the copy is ${there ? `${there.size} bytes, not ${size}` : 'missing'}`);
          const changed = q("UPDATE media SET stored = 'bucket', size = ? WHERE id = ? AND stored = 'disk'").run(size, row.id).changes;
          if (changed) rmSync(file, { force: true });
          else await bucket.del(keyOf(row)); // deleted while it was on its way up
          out.moved++;
          out.bytes += size;
          onFile(row, 'moved');
        } catch (err) {
          out.failed++;
          log(`Media ${row.id} (${row.filename}): not moved yet (${err.message}).`);
          onFile(row, 'failed', err);
        }
      }
      return out;
    })().finally(() => { running = null; });
    return running;
  }

  /** How much is where: { disk: {files, bytes}, bucket: {files, bytes}, on }. */
  function status() {
    const by = Object.fromEntries(q('SELECT stored, COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM media GROUP BY stored').all().map((r) => [r.stored, { files: r.files, bytes: r.bytes }]));
    return { on: moving, bucket: bucket?.bucket ?? null, disk: by.disk ?? { files: 0, bytes: 0 }, inBucket: by.bucket ?? { files: 0, bytes: 0 } };
  }

  return { on: moving, keyOf, diskPath, serve, sizeOf, open, remove, removeOrg, move, status };
}
