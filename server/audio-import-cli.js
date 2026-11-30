/**
 * Bring an org's episode audio into Dashi from where it lives today
 * (server/audioImport.js). Made for Social Justice Radio's archive, so the
 * old site can be shut down:
 *
 *   npm run audio:import -- --org sjr --dry-run   what it would bring in, and how big
 *   npm run audio:import -- --org sjr             do it
 *
 * On Fly: fly ssh console -C "npm run audio:import -- --org <address> --dry-run"
 * --from <url> sets which links count (default: https://socialjusticeradio.onelouder.ca/).
 * Safe to run again; files already brought in are reused.
 */
import { config } from './config.js';
import { openDb } from './db.js';
import { mediaStore } from './media.js';
import { importLinkedAudio } from './audioImport.js';
import { planFor } from '../src/platform/plans.js';

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const slug = opt('org');
const from = opt('from') ?? 'https://socialjusticeradio.onelouder.ca/';
const dryRun = argv.includes('--dry-run');
if (!slug) {
  console.log('Usage: npm run audio:import -- --org <org address> [--from <url>] [--dry-run]');
  process.exit(1);
}

const db = openDb(config.dataDir);
/** @type {any} */
const org = db.prepare('SELECT * FROM orgs WHERE slug = ?').get(slug);
if (!org) {
  console.error(`There's no org at “${slug}”. These are: ${db.prepare('SELECT slug FROM orgs ORDER BY slug').all().map((o) => o.slug).join(', ')}`);
  process.exit(1);
}
const overrides = JSON.parse(String(db.prepare("SELECT json FROM platform_docs WHERE name = 'plans'").get()?.json ?? '{}'));
const limitMb = planFor(org.plan, overrides, JSON.parse(org.limits || '{}')).limits.storageMb ?? config.orgStorageMb;
const used = Number(db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE org_id = ?').get(org.id).n)
  + Number(db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM uploads WHERE org_id = ?').get(org.id).n);
const store = mediaStore({ q: (sql) => db.prepare(sql), dataDir: config.dataDir, cfg: config.media, log: console.log });

console.log(`${org.name}: ${(used / 1073741824).toFixed(2)} GB of ${(limitMb / 1024).toFixed(1)} GB used. Media bucket: ${store.on ? 'on' : 'off (files stay on disk)'}.`);
const out = await importLinkedAudio(db, { orgId: org.id, from, dataDir: config.dataDir, store, dryRun, roomBytes: limitMb * 1048576 - used, log: console.log });
if (!dryRun && !out.overCap) console.log(`\nBrought in ${out.imported} (${(out.bytes / 1073741824).toFixed(2)} GB), ${out.reused} already here.`);
if (out.missing.length) {
  console.log(`\n${out.missing.length} couldn’t be brought in:`);
  for (const m of out.missing) console.log(`  ${m.name}: ${m.why}`);
}
db.close();
process.exit(out.missing.length || out.overCap ? 2 : 0);
