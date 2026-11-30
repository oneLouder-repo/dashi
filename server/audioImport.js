/**
 * A one-time pull of an org's episode audio from where it lives today
 * (another web server, e.g. socialjusticeradio.onelouder.ca) into Dashi.
 *
 * For every episode whose audio is still a link (audio.url) under `from`, it
 * downloads the file to data/media (one at a time, streamed, so a big WAV
 * never sits in memory), checks it really is audio, adds it to the media
 * table and the studio's Audio files, and points the episode at the new copy
 * (the old link is kept as audio.linkedUrl). With the media bucket on, each
 * file goes up to the bucket before the next one starts, so the disk only
 * ever holds one file.
 *
 * Safe to run again: a file already brought in (same name and size) is
 * reused, and episodes already playing an upload are left alone.
 * The command is server/audio-import-cli.js.
 */
import { createWriteStream, openSync, readSync, closeSync, mkdirSync, rmSync, statSync, renameSync } from 'node:fs';
import { join, basename } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { sniffAudio } from './uploads.js';
import { mimetypeOf, mp3Duration, wavDuration } from './podBeam.js';

const isM4a = (buf) => buf.toString('latin1', 4, 8) === 'ftyp';
const looksRight = (name, head) => (/\.m4a$/i.test(name) ? isM4a(head) : !!sniffAudio(head));

/** About how long a file is, in seconds, from its first 256 KB. */
function durationFrom(file, name, size) {
  const head = Buffer.alloc(Math.min(size, 262_144));
  const fd = openSync(file, 'r');
  try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
  if (/\.wav$/i.test(name)) return wavDuration(head);
  if (!/\.mp3$/i.test(name)) return null;
  const whole = mp3Duration(head);
  if (whole == null || head.length === size) return whole;
  // A Xing header gives the same answer from half the bytes; a constant bit rate scales with size.
  return mp3Duration(head.subarray(0, head.length >> 1)) === whole ? whole : Math.round(whole * (size / head.length));
}

/** The episodes still linking to audio under `from`: [{ ep, url, name }]. */
export function linkedEpisodes(doc, from) {
  return Object.values(doc?.episodes ?? {})
    .filter((ep) => !ep.audio?.mediaId && typeof ep.audio?.url === 'string' && ep.audio.url.startsWith(from))
    .map((ep) => ({ ep, url: ep.audio.url, name: ep.audio.name || decodeURIComponent(basename(new URL(ep.audio.url).pathname)) }));
}

/**
 * `importLinkedAudio(db, { orgId, from, dataDir, store, fetchImpl, dryRun, roomBytes, log })`.
 * `store` is server/media.js's store (its move() sends each file to the bucket).
 * `roomBytes`: how much more the org may keep; the import stops before going over.
 * Returns { found, imported, reused, missing: [{ name, why }], bytes, totalBytes }.
 * @param {any} db
 * @param {{ orgId: string, from: string, dataDir: string, store?: any, fetchImpl?: typeof fetch, dryRun?: boolean, roomBytes?: number, log?: (line: string) => void }} opts
 */
export async function importLinkedAudio(db, { orgId, from, dataDir, store = null, fetchImpl = fetch, dryRun = false, roomBytes = Infinity, log = () => {} }) {
  const q = (sql) => db.prepare(sql);
  const readPods = () => JSON.parse(q("SELECT json FROM docs WHERE org_id = ? AND name = 'podcasts'").get(orgId)?.json ?? 'null');
  const todo = linkedEpisodes(readPods(), from);
  const out = { found: todo.length, imported: 0, reused: 0, missing: [], bytes: 0, totalBytes: 0 };
  if (!todo.length) return out;

  // First, how big is it all? (One HEAD per file.)
  const sizes = new Map();
  for (const t of todo) {
    try {
      const res = await fetchImpl(t.url, { method: 'HEAD' });
      if (!res.ok) { out.missing.push({ name: t.name, why: `the server said ${res.status}` }); continue; }
      const n = Number(res.headers.get('content-length'));
      sizes.set(t.url, Number.isFinite(n) ? n : 0);
      out.totalBytes += Number.isFinite(n) ? n : 0;
    } catch (err) { out.missing.push({ name: t.name, why: err.message }); }
  }
  const known = (t) => q('SELECT * FROM media WHERE org_id = ? AND filename = ? AND size = ?').get(orgId, t.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120), sizes.get(t.url));
  const fresh = todo.filter((t) => sizes.has(t.url) && !known(t)).reduce((n, t) => n + sizes.get(t.url), 0);
  log(`${todo.length} episodes link to ${from}: ${sizes.size} found, ${(out.totalBytes / 1073741824).toFixed(2)} GB in all, ${(fresh / 1073741824).toFixed(2)} GB still to bring in.`);
  if (fresh > roomBytes) {
    out.overCap = true;
    log(`That's more than the org may keep (${(Math.max(0, roomBytes) / 1073741824).toFixed(2)} GB left). Raise its storage limit in Platform admin → Orgs, then run this again.`);
    return out;
  }
  if (dryRun) return out;

  const dir = join(dataDir, 'media', orgId);
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString();
  const done = new Map(); // url → { mediaId, size, duration, name }
  let n = 0;
  for (const t of todo) {
    if (!sizes.has(t.url)) continue;
    n++;
    const filename = t.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
    const already = known(t);
    if (already) {
      done.set(t.url, { mediaId: already.id, size: already.size, duration: null, name: t.name });
      out.reused++;
      log(`  [${n}/${sizes.size}] already here: ${t.name}`);
      continue;
    }
    const mediaId = `media_${randomBytes(9).toString('base64url')}`;
    const part = join(dir, `${mediaId}.part`);
    try {
      const res = await fetchImpl(t.url);
      if (!res.ok || !res.body) throw new Error(`the server said ${res.status}`);
      await pipeline(Readable.fromWeb(/** @type {any} */ (res.body)), createWriteStream(part));
      const size = statSync(part).size;
      const expected = sizes.get(t.url);
      if (expected && size !== expected) throw new Error(`only ${size} of ${expected} bytes arrived`);
      const head = Buffer.alloc(Math.min(512, size));
      const fd = openSync(part, 'r');
      try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
      if (!looksRight(t.name, head)) throw new Error('it isn’t an audio file (the server may have sent a web page)');
      const duration = durationFrom(part, t.name, size);
      renameSync(part, join(dir, mediaId));
      q('INSERT INTO media (id, org_id, filename, mimetype, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, NULL)').run(mediaId, orgId, filename, mimetypeOf(t.name), size, stamp);
      done.set(t.url, { mediaId, size, duration, name: t.name });
      out.imported++;
      out.bytes += size;
      log(`  [${n}/${sizes.size}] ${t.name} (${(size / 1048576).toFixed(1)} MB)`);
      if (store?.on) {
        const moved = await store.move();
        if (moved.failed) log(`    (not in the bucket yet; the server will try again within the hour)`);
      }
    } catch (err) {
      rmSync(part, { force: true });
      out.missing.push({ name: t.name, why: err.message });
      log(`  [${n}/${sizes.size}] couldn’t bring in ${t.name}: ${err.message}`);
    }
  }

  // Point the episodes at their new copies, reading the document fresh so nobody's edits in the meantime are lost.
  if (done.size) {
    const doc = readPods();
    doc.files ??= {};
    for (const ep of Object.values(doc.episodes ?? {})) {
      const d = ep.audio?.url && !ep.audio.mediaId && done.get(ep.audio.url);
      if (!d) continue;
      const { url, ...rest } = ep.audio;
      ep.audio = { ...rest, mediaId: d.mediaId, name: d.name, mimetype: mimetypeOf(d.name), size: d.size, duration: d.duration ?? rest.duration ?? null, linkedUrl: url };
      if (!Object.values(doc.files).some((f) => f.mediaId === d.mediaId)) {
        const id = `aud_${randomBytes(6).toString('base64url')}`;
        doc.files[id] = { id, name: d.name.replace(/\.[a-z0-9]+$/i, ''), mediaId: d.mediaId, duration: d.duration ?? 0, size: d.size, type: mimetypeOf(d.name), origin: 'import', tags: ['archive'], createdAt: stamp, createdBy: null };
      }
    }
    q("UPDATE docs SET json = ?, version = version + 1, updated_at = ?, updated_by = NULL WHERE org_id = ? AND name = 'podcasts'").run(JSON.stringify(doc), stamp, orgId);
  }
  return out;
}
