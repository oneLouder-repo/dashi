/**
 * Media storage from the command line (server/media.js).
 *
 *   npm run media              how many files are on disk and in the bucket
 *   npm run media -- move      copy everything still on disk up to the bucket, now
 *
 * The running server does the same move by itself (soon after it starts, then
 * hourly), so `move` is for watching it happen, e.g. the first time:
 *   fly ssh console -C "npm run media -- move"
 * Running both at once is safe: each file is copied, checked and marked once.
 */
import { config } from './config.js';
import { openDb } from './db.js';
import { mediaStore } from './media.js';

const db = openDb(config.dataDir);
const store = mediaStore({ q: (sql) => db.prepare(sql), dataDir: config.dataDir, cfg: config.media, log: console.log });
const gb = (n) => `${(n / 1073741824).toFixed(2)} GB`;
const show = () => {
  const s = store.status();
  console.log(`Media bucket: ${s.on ? s.bucket : 'off (MEDIA_STORAGE=bucket switches it on)'}`);
  console.log(`  on disk:    ${s.disk.files} files, ${gb(s.disk.bytes)}`);
  console.log(`  in bucket:  ${s.inBucket.files} files, ${gb(s.inBucket.bytes)}`);
};

show();
if (process.argv[2] === 'move') {
  if (!store.on) { console.log('Nothing to do: the bucket is off.'); process.exit(1); }
  let n = 0;
  const total = store.status().disk.files;
  const out = await store.move({ onFile: (row, what) => console.log(`  [${++n}/${total}] ${what}: ${row.org_id} ${row.filename}`) });
  console.log(`Moved ${out.moved} (${gb(out.bytes)}), ${out.missing} missing from disk, ${out.failed} to try again.`);
  show();
}
db.close();
