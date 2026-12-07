/**
 * Which orgs this server keeps, from the command line (server/orgs.js).
 *
 *   npm run orgs                                  every org: address, members, documents, media
 *   npm run orgs -- prune --keep sjr,kestrel,me   what a clean-out keeping those three would remove
 *        (keeping a hub keeps every org linked to it)
 *   npm run orgs -- prune --keep ... --yes        do it: a database snapshot first, then the orgs go
 *        --users   also remove the people left with no org (platform admins always stay)
 *        --media   also delete the removed orgs' files now (default: keep them, so a restore is whole)
 *   npm run orgs -- orphans                       files on disk or in the bucket that no org owns
 *   npm run orgs -- orphans --delete              delete them (do this once you're sure)
 *
 * On Fly:  fly ssh console -C "npm run orgs"
 * Undo a prune: stop the app, copy the snapshot it names over /data/toolbox.db, start it (DEPLOY.md, Backups).
 */
import { config } from './config.js';
import { openDb } from './db.js';
import { mediaStore, mediaBucket } from './media.js';
import { backupNow } from './backup.js';
import { listOrgs, prunePlan, prune, orphans } from './orgs.js';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const db = openDb(config.dataDir);

const table = (orgs) => {
  for (const o of orgs) {
    console.log(`  ${o.slug.padEnd(22)} ${o.name.slice(0, 32).padEnd(32)} ${o.plan.padEnd(12)} ${String(o.members).padStart(3)} people  ${String(o.docs).padStart(3)} docs  ${String(o.files).padStart(4)} files ${mb(o.bytes).padStart(10)}  ${o.id}${o.members_of ? `  hub of ${o.members_of}` : ''}${o.domains.length ? `  (${o.domains.join(', ')})` : ''}`);
  }
};

try {
  const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'list';
  if (cmd === 'list') {
    const orgs = listOrgs(db);
    console.log(`${orgs.length} orgs on ${config.baseDomain} (data in ${config.dataDir}):`);
    table(orgs);
  } else if (cmd === 'prune') {
    const plan = prunePlan(db, String(opt('keep') ?? '').split(','));
    console.log(`Keeping ${plan.kept.length}:`);
    table(plan.kept);
    console.log(`\nRemoving ${plan.gone.length}:`);
    table(plan.gone);
    const people = [...plan.users, ...plan.loose];
    console.log(`\nPeople left with no org: ${people.length}${has('users') ? ' (removed too, --users)' : ' (kept; add --users to remove them)'}`);
    for (const u of people) console.log(`  ${u.email}`);
    console.log(has('media') ? '\nTheir media files are deleted too (--media).' : '\nTheir media files stay for now, so a restore is whole. Later: npm run orgs -- orphans --delete');
    if (config.seedExamples) console.log(`\nWARNING: example orgs are switched on here (SEED_EXAMPLES / STAGING${config.testPlatform === 'clients' ? ' / TEST_PLATFORM=clients' : ''}). Removed example orgs come back at the next start.`);
    if (!has('yes')) {
      console.log('\nNothing changed (a dry run). Add --yes to do it.');
    } else if (!plan.gone.length) {
      console.log('\nNothing to remove.');
    } else {
      const snap = backupNow(db);
      console.log(`\nSnapshot first: ${config.dataDir}/backups/${snap.name} (${mb(snap.size)})`);
      const store = has('media') ? mediaStore({ q: (sql) => db.prepare(sql), dataDir: config.dataDir, cfg: config.media, log: console.log }) : null;
      const done = await prune(db, plan, { users: has('users'), media: has('media'), store });
      console.log(`Removed ${done.orgs} orgs${done.users ? ` and ${done.users} people` : ''}. Restart the app so open pages pick it up: fly apps restart`);
      console.log(`To undo: stop the app, copy ${snap.name} over toolbox.db, delete toolbox.db-wal and toolbox.db-shm, start it.`);
    }
  } else if (cmd === 'orphans') {
    const bucket = mediaBucket(config.media);
    const out = await orphans(db, { dataDir: config.dataDir, bucket, prefix: config.media.prefix, remove: has('delete') });
    const keys = Object.values(out.bucket).flat().length;
    console.log(`Media no org owns: ${out.disk.length} folders on disk, ${keys} files in ${bucket ? `the bucket (${bucket.bucket})` : 'no bucket (none set up)'}.`);
    for (const id of out.disk) console.log(`  disk   ${id}`);
    for (const [id, list] of Object.entries(out.bucket)) console.log(`  bucket ${id}: ${list.length} files`);
    console.log(has('delete') ? 'Deleted.' : 'Nothing deleted. Add --delete to remove them.');
  } else {
    console.log('Use: npm run orgs [-- prune --keep a,b,c [--yes] [--users] [--media] | orphans [--delete]]');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
