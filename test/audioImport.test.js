import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { importLinkedAudio, linkedEpisodes } from '../server/audioImport.js';

const dataDir = mkdtempSync(join(tmpdir(), 'dashi-audio-import-'));
const db = openDb(dataDir);
after(() => { db.close(); rmSync(dataDir, { recursive: true, force: true }); });

const FROM = 'https://archive.example/shows/';
// A tiny mp3 (an ID3 tag, then frames), a wav, an m4a, and a page pretending to be audio.
const mp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'latin1'), Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(4000, 0)]);
const wav = (() => { const b = Buffer.alloc(44 + 8000); b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + 8000, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(8000, 40); return b; })();
const m4a = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A ', 'latin1'), Buffer.alloc(500, 1)]);
const files = { 'S1-E1-Welcome.mp3': mp3, 'S1-E2 Long talk.wav': wav, 'S1-E3.m4a': m4a, 'S1-E4.mp3': Buffer.from('<html>not found</html>') };
const fetches = [];
const fakeFetch = async (url, opts = {}) => {
  fetches.push(`${opts.method ?? 'GET'} ${url}`);
  const name = decodeURIComponent(url.slice(FROM.length));
  const body = files[name];
  if (!body) return new Response('gone', { status: 404 });
  return new Response(opts.method === 'HEAD' ? null : body, { headers: { 'content-length': String(body.length) } });
};

db.prepare("INSERT INTO orgs (id, slug, name, plan, created_at) VALUES ('org-sjr', 'sjr', 'Social Justice Radio', 'standard', '2026-01-01')").run();
const ep = (id, file) => [id, { id, title: id, audio: { url: FROM + encodeURIComponent(file), name: file, duration: null, mimetype: 'audio/mpeg' } }];
const pods = { episodes: Object.fromEntries([ep('e1', 'S1-E1-Welcome.mp3'), ep('e2', 'S1-E2 Long talk.wav'), ep('e3', 'S1-E3.m4a'), ep('e4', 'S1-E4.mp3'), ep('e5', 'S1-E5-missing.mp3'),
  ['e6', { id: 'e6', audio: { url: 'https://elsewhere.example/x.mp3' } }], ['e7', { id: 'e7', audio: { mediaId: 'media_x', url: FROM + 'S1-E1-Welcome.mp3' } }]]) };
db.prepare("INSERT INTO docs (org_id, name, json, version, updated_at) VALUES ('org-sjr', 'podcasts', ?, 1, '2026-01-01')").run(JSON.stringify(pods));
const readPods = () => JSON.parse(db.prepare("SELECT json FROM docs WHERE org_id = 'org-sjr' AND name = 'podcasts'").get().json);

test('only episodes still linking under the archive address count', () => {
  assert.deepEqual(linkedEpisodes(pods, FROM).map((x) => x.ep.id), ['e1', 'e2', 'e3', 'e4', 'e5']);
});

test('a dry run, or too little room, brings nothing in', async () => {
  const dry = await importLinkedAudio(db, { orgId: 'org-sjr', from: FROM, dataDir, fetchImpl: fakeFetch, dryRun: true });
  assert.equal(dry.found, 5);
  assert.equal(dry.totalBytes, mp3.length + wav.length + m4a.length + files['S1-E4.mp3'].length);
  assert.deepEqual(dry.missing.map((m) => m.name), ['S1-E5-missing.mp3']);
  const tight = await importLinkedAudio(db, { orgId: 'org-sjr', from: FROM, dataDir, fetchImpl: fakeFetch, roomBytes: 1000 });
  assert.equal(tight.overCap, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 0);
  assert.ok(!fetches.some((f) => f.startsWith('GET')), 'nothing downloaded yet');
});

test('the import brings in real audio, points episodes at it, and lists what it couldn’t', async () => {
  const moves = [];
  const store = { on: true, move: async () => { moves.push(1); return { moved: 1, failed: 0 }; } };
  const out = await importLinkedAudio(db, { orgId: 'org-sjr', from: FROM, dataDir, fetchImpl: fakeFetch, store });
  assert.equal(out.imported, 3);
  assert.equal(moves.length, 3, 'each file goes to the bucket before the next comes down');
  assert.deepEqual(out.missing.map((m) => m.name).sort(), ['S1-E4.mp3', 'S1-E5-missing.mp3']);
  assert.match(out.missing.find((m) => m.name === 'S1-E4.mp3').why, /isn’t an audio file/);

  const doc = readPods();
  const e2 = doc.episodes.e2.audio;
  assert.ok(e2.mediaId && !e2.url);
  assert.equal(e2.linkedUrl, FROM + encodeURIComponent('S1-E2 Long talk.wav'));
  assert.equal(e2.mimetype, 'audio/wav');
  assert.equal(e2.duration, 1, 'a WAV’s length comes from its header');
  assert.equal(doc.episodes.e3.audio.mimetype, 'audio/mp4');
  assert.ok(doc.episodes.e4.audio.url, 'a failed file keeps its old link');
  assert.equal(doc.episodes.e6.audio.url, 'https://elsewhere.example/x.mp3');
  assert.equal(doc.episodes.e7.audio.mediaId, 'media_x');
  assert.equal(Object.values(doc.files).length, 3, 'the files show in the studio’s Audio files');
  const row = db.prepare('SELECT * FROM media WHERE id = ?').get(e2.mediaId);
  assert.equal(row.size, wav.length);
  assert.ok(existsSync(join(dataDir, 'media', 'org-sjr', row.id)));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media').get().n, 3);
});

test('running it again only retries what failed', async () => {
  files['S1-E4.mp3'] = mp3;
  fetches.length = 0;
  const again = await importLinkedAudio(db, { orgId: 'org-sjr', from: FROM, dataDir, fetchImpl: fakeFetch });
  assert.equal(again.found, 2);
  assert.equal(again.imported, 1);
  assert.equal(fetches.filter((f) => f.startsWith('GET')).length, 1);
  assert.ok(readPods().episodes.e4.audio.mediaId);
});
