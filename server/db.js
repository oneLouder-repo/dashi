/**
 * The database: one SQLite file, using the SQLite built into Node (22.13+),
 * so there is nothing to install or run beside the app. Back it up by
 * copying the data folder.
 *
 *   users        everyone who can sign in (is_super: the platform admin)
 *   identities   sign-in methods linked to a user (google subject ids)
 *   orgs         each org: its subdomain slug, plan and status
 *   domains      an org's own domains (pending, verified, active; server/domains.js)
 *   memberships  who belongs to which org, as which staff record and role
 *   docs         each org's documents (org, strategy, maps, podcasts...), as JSON
 *   media        uploaded files (audio, library files); on disk in data/media/ or in a bucket (stored)
 *   uploads      chunked uploads still arriving, in data/uploads/
 *   platform_docs  the platform's own documents (the help library, plans, the sales site)
 *   requests     sign-ups, plan changes and messages for the platform admin
 *   sessions     signed-in browsers; handoffs: one-time tokens to carry a
 *                sign-in to another of the platform's hosts
 */
import { BADGES_SCHEMA } from './badges.js';
import { XAPI_SCHEMA } from './xapi.js';
import { LTI_SCHEMA } from './lti.js';
import { SUPPORT_SCHEMA } from './support.js';
import { SOCIAL_SCHEMA } from './social.js';
import { NETWORK_SCHEMA } from './network.js';
import { CONVENE_SCHEMA } from './convene.js';
import { LYCEUM_SCHEMA, LYCEUM_OPEN_SCHEMA } from './lyceum.js';
import { COMMONS_SCHEMA } from './commons.js';
import { AI_SCHEMA, AI_ENGINES_SCHEMA } from './ai.js';
import { RATES_SCHEMA } from './rates.js';
import { NATIONAL_SCHEMA } from './national.js';
import { CLIENTS_SCHEMA } from './clients.js';
import { ORG_MAIL_SCHEMA } from './orgMail.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const SCHEMA = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '',
     password_hash TEXT, is_super INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE identities (
     provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     PRIMARY KEY (provider, subject))`,
  `CREATE TABLE orgs (
     id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
     plan TEXT NOT NULL DEFAULT 'free', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL)`,
  `CREATE TABLE domains (host TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE)`,
  `CREATE TABLE memberships (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     staff_id TEXT, role TEXT NOT NULL DEFAULT 'staff', PRIMARY KEY (user_id, org_id))`,
  `CREATE TABLE docs (
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, name TEXT NOT NULL, json TEXT NOT NULL,
     version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by TEXT, PRIMARY KEY (org_id, name))`,
  `CREATE TABLE media (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, filename TEXT NOT NULL,
     mimetype TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL, created_by TEXT)`,
  `CREATE TABLE sessions (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     view_as TEXT NOT NULL DEFAULT '{}', expires_at INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE handoffs (
     token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     host TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE oauth_states (state TEXT PRIMARY KEY, data TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  // Plugins the platform admin has paused for an org, e.g. {"podcasts": true}.
  `ALTER TABLE orgs ADD COLUMN paused_plugins TEXT NOT NULL DEFAULT '{}'`,
  // Documents that belong to the platform, not an org (the help library).
  `CREATE TABLE platform_docs (name TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT)`,
  // Chunked uploads in progress (server/uploads.js).
  `CREATE TABLE uploads (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, filename TEXT NOT NULL,
     size INTEGER NOT NULL, received INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  // Session and handoff tokens are now kept hashed (SHA-256); older plain ones are cleared, so everyone signs in once more.
  `DELETE FROM sessions; DELETE FROM handoffs; DELETE FROM oauth_states;`,
  // A Custom org's own limits and plugins, over its tier's (src/platform/plans.js).
  `ALTER TABLE orgs ADD COLUMN limits TEXT NOT NULL DEFAULT '{}'`,
  // Custom domains are checked before they work (server/domains.js).
  `ALTER TABLE domains ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
   ALTER TABLE domains ADD COLUMN token TEXT;
   ALTER TABLE domains ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE domains ADD COLUMN checked_at INTEGER;
   ALTER TABLE domains ADD COLUMN note TEXT;
   ALTER TABLE domains ADD COLUMN created_at INTEGER;`,
  // Sign-ups, plan changes and messages from the public site, for the platform admin.
  `CREATE TABLE requests (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL, email TEXT, name TEXT,
     data TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL)`,
  // Support tickets and their conversations (server/support.js).
  ...SUPPORT_SCHEMA,
  // One-time links to set a password: forgotten passwords and invitations. Only a hash of each token is kept.
  `CREATE TABLE password_tokens (
     token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     purpose TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  // When each person last signed in, so an admin can see who hasn't yet.
  `ALTER TABLE users ADD COLUMN last_sign_in TEXT`,
  // The control centre (alpha.8). Who changed what, for the platform admin.
  `CREATE TABLE audit_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, email TEXT,
     action TEXT NOT NULL, target TEXT, detail TEXT NOT NULL DEFAULT '{}', ip TEXT);
   CREATE INDEX audit_log_at ON audit_log (at)`,
  // Server errors, newest kept, so the admin sees them without reading logs.
  `CREATE TABLE error_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, method TEXT, path TEXT, message TEXT NOT NULL, stack TEXT)`,
  // Two-step sign-in (a code from an authenticator app) and checked email addresses.
  // People who signed up before this count as checked: they already signed in by email.
  `ALTER TABLE users ADD COLUMN totp_secret TEXT;
   ALTER TABLE users ADD COLUMN totp_on INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN totp_step INTEGER NOT NULL DEFAULT -1;
   ALTER TABLE users ADD COLUMN email_verified_at TEXT;
   UPDATE users SET email_verified_at = created_at;`,
  // Where each session came from, so a person (or the admin) can sign it out.
  `ALTER TABLE sessions ADD COLUMN ip TEXT;
   ALTER TABLE sessions ADD COLUMN agent TEXT;
   ALTER TABLE sessions ADD COLUMN two_step INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE handoffs ADD COLUMN two_step INTEGER NOT NULL DEFAULT 0;`,
  // Payments through Stripe: an org's customer and subscription, and each event handled once.
  `ALTER TABLE orgs ADD COLUMN billing TEXT NOT NULL DEFAULT '{}';
   CREATE TABLE stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, org_id TEXT, at TEXT NOT NULL);`,
  // Who accepted which version of the terms and privacy policy, and when.
  `CREATE TABLE legal_acceptances (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, doc TEXT NOT NULL, version INTEGER NOT NULL,
     at TEXT NOT NULL, ip TEXT, PRIMARY KEY (user_id, doc, version))`,
  // 0.2: an org that changes its subdomain keeps the old one as a redirect for a while.
  `CREATE TABLE slug_aliases (slug TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, until INTEGER NOT NULL)`,
  // 0.2: read-only keys for the asset graph's API (/api/graph/export). Only a hash of each key is kept.
  `CREATE TABLE api_keys (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, name TEXT NOT NULL,
     hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'graph:read',
     created_at TEXT NOT NULL, created_by TEXT, last_used_at TEXT, revoked_at TEXT)`,
  // 0.4: real posting for the Social Media Integrator (server/social.js): sealed credentials, and each post sent once.
  ...SOCIAL_SCHEMA,
  // 0.5: linked organisations (server/network.js): a hub org and its members.
  ...NETWORK_SCHEMA,
  // 0.6: Convene (server/convene.js): sign-ups and board posts from people outside the host org.
  ...CONVENE_SCHEMA,
  // 0.5: the Lyceum (server/lyceum.js): open carts shared across the platform.
  ...LYCEUM_SCHEMA,
  // 0.6: the platform admin's client records and billing log (server/clients.js).
  ...CLIENTS_SCHEMA,
  // 0.6: each org's sender name, reply-to and own sending domain (server/orgMail.js).
  ...ORG_MAIL_SCHEMA,
  // 0.7: the Claude proxy's requests (server/ai.js): checked, recorded, held for review, answered.
  ...AI_SCHEMA,
  // APPEND ONLY from here: entries run by position, so a new one always goes last. AI_SCHEMA above is
  // frozen at its two entries; later AI tables get their own entry down here.
  // The custom domain workflow (src/platform/domainSteps.js): steps people ticked, the certificate and the HTTPS check.
  `ALTER TABLE domains ADD COLUMN steps TEXT NOT NULL DEFAULT '{}';
   ALTER TABLE domains ADD COLUMN cert_status TEXT;
   ALTER TABLE domains ADD COLUMN https_at INTEGER;
   ALTER TABLE domains ADD COLUMN https_note TEXT;`,
  // Idle sign-out: when each session was last used (ms). A session idle longer than the platform's limit ends.
  'ALTER TABLE sessions ADD COLUMN last_seen INTEGER;',
  // Stripe billing: the platform's own secrets pasted in Platform admin (the Stripe card), sealed under
  // SOCIAL_SECRET_KEY; only the last four characters (hint) are ever shown. A Fly secret wins over these.
  'CREATE TABLE platform_secrets (name TEXT PRIMARY KEY, sealed TEXT NOT NULL, hint TEXT, set_at TEXT NOT NULL, set_by TEXT);',
  // AI governance (rule cards): the monthly digest each org's AI leads got, so it goes once a month.
  'CREATE TABLE ai_digests (org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, month TEXT NOT NULL, sent_at TEXT NOT NULL, sent_to INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (org_id, month));',
  // Alpha 0.8: signed Open Badges (server/badges.js), one row per badge issued.
  ...BADGES_SCHEMA,
  // Alpha 0.8: the LRS link, statements waiting to go, and cmi5 sessions (server/xapi.js).
  ...XAPI_SCHEMA,
  // Alpha 0.8: LTI 1.3 (server/lti.js): registered LMSs, login states, launches and LTI learners' progress.
  ...LTI_SCHEMA,
  // Alpha 0.8 stage 6: open courses on the Lyceum: learners' marks, and badges earned from the shelf.
  ...LYCEUM_OPEN_SCHEMA,
  // Web Resources stage 4: toolboxes the platform admin hid from the Dashi Commons (server/commons.js).
  ...COMMONS_SCHEMA,
  // Media storage: where each file is kept, 'disk' (data/media) or 'bucket' (server/media.js).
  "ALTER TABLE media ADD COLUMN stored TEXT NOT NULL DEFAULT 'disk';",
  // Alpha 0.9 (i18n): each person's chosen interface language ('en', 'fr'), kept with their account. NULL = not chosen.
  'ALTER TABLE users ADD COLUMN lang TEXT;',
  // Alpha 0.9 (stage 7): every account is activated from its email before a password sign-in. Accounts that
  // already have a password were in use before this rule, so they count as activated.
  'UPDATE users SET email_verified_at = COALESCE(last_sign_in, created_at) WHERE email_verified_at IS NULL AND password_hash IS NOT NULL;',
  // Alpha 0.10: Claude, Gemini or ChatGPT per org (server/ai.js, src/ai/providers.js). Each request keeps the
  // provider, the model that answered and its cost in US dollars, worked out when it was answered.
  ...AI_ENGINES_SCHEMA,
  // Alpha 0.10: the daily AI rates check (server/rates.js): a row per model per day, hand-set rates, each run.
  ...RATES_SCHEMA,
  // Tamarack stage 5b: Dashi National, one opt-in card per org (server/national.js).
  ...NATIONAL_SCHEMA,
];

export function openDb(dataDir) {
  mkdirSync(join(dataDir, 'media'), { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'toolbox.db'));
  // Only the server's own account may read the data.
  try { chmodSync(dataDir, 0o700); chmodSync(join(dataDir, 'toolbox.db'), 0o600); } catch { /* not on this system */ }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  // Schema versions: add new statements to SCHEMA; each runs once.
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (n INTEGER NOT NULL)');
  const done = db.prepare('SELECT n FROM schema_version').get()?.n ?? 0;
  if (!done) db.prepare('INSERT INTO schema_version (n) VALUES (0)').run();
  for (let i = done; i < SCHEMA.length; i++) {
    db.exec(SCHEMA[i]);
    db.prepare('UPDATE schema_version SET n = ?').run(i + 1);
  }
  return db;
}

export const now = () => new Date().toISOString();
