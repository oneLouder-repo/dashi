/**
 * dashi.toml: the server's startup settings, as a file (d, 2026-11-29).
 * Each setting has an environment variable too; an environment variable
 * (a Fly secret, say) always wins over the file, and the file wins over
 * the built-in default. Secrets never go in the file: the server ignores
 * them there and says so, because a file gets copied, backed up and
 * committed in ways a secret mustn't be.
 *
 * Where it looks: DASHI_CONFIG if set, else dashi.toml next to
 * package.json, else dashi.toml in the data folder (/data on Fly).
 * See dashi.example.toml for every setting.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Every setting the file can hold: its place in the file, its environment variable, and what it's for. */
export const SETTINGS = [
  { key: 'platform.base_domain', env: 'BASE_DOMAIN', label: 'The platform’s own domain' },
  { key: 'platform.https', env: 'HTTPS', label: 'Serve over https' },
  { key: 'platform.port', env: 'PORT', label: 'Port' },
  { key: 'platform.data_dir', env: 'DATA_DIR', label: 'Data folder' },
  { key: 'platform.trust_proxy', env: 'TRUST_PROXY', label: 'Behind a host’s proxy' },
  { key: 'platform.dns_target', env: 'DNS_TARGET', label: 'Where orgs’ own domains point' },
  { key: 'platform.open_signup', env: 'OPEN_SIGNUP', label: 'Anyone can sign up' },
  { key: 'platform.staging', env: 'STAGING', label: 'Test server banner' },
  { key: 'platform.dev_login', env: 'DEV_LOGIN', label: 'Test sign-in as anyone' },
  { key: 'platform.seed_examples', env: 'SEED_EXAMPLES', label: 'Create the example orgs' },
  { key: 'security.session_days', env: 'SESSION_DAYS', label: 'Longest a sign-in lasts (days)' },
  { key: 'security.idle_minutes', env: 'IDLE_MINUTES', label: 'Sign out after this long idle (minutes, 0 = never)' },
  { key: 'security.admin_two_step', env: 'ADMIN_TWO_STEP', label: 'Platform admins need two-step sign-in' },
  { key: 'admin.email', env: 'SUPER_ADMIN_EMAIL', label: 'Platform admin email' },
  { key: 'admin.name', env: 'SUPER_ADMIN_NAME', label: 'Platform admin name' },
  { key: 'admin.support_email', env: 'SUPPORT_EMAIL', label: 'Where support tickets go' },
  { key: 'storage.backup_days', env: 'BACKUP_DAYS', label: 'Daily backups kept (days)' },
  { key: 'storage.org_storage_mb', env: 'ORG_STORAGE_MB', label: 'Media each org can keep (MB)' },
  { key: 'storage.max_upload_mb', env: 'MAX_UPLOAD_MB', label: 'Largest single upload (MB)' },
  { key: 'mail.provider', env: 'MAIL_PROVIDER', label: 'Email provider' },
  { key: 'mail.from', env: 'MAIL_FROM', label: 'Email from address' },
  { key: 'ai.engine', env: 'AI_ENGINE', label: 'AI engine (mock forces the mock)' },
  // Secrets: listed so the admin can see whether each is set, never read from the file.
  { key: 'secrets.anthropic_api_key', env: 'ANTHROPIC_API_KEY', label: 'Claude key', secret: true },
  { key: 'secrets.social_secret_key', env: 'SOCIAL_SECRET_KEY', label: 'Key that seals saved keys', secret: true },
  { key: 'secrets.stripe_secret_key', env: 'STRIPE_SECRET_KEY', label: 'Stripe secret key', secret: true },
  { key: 'secrets.stripe_webhook_secret', env: 'STRIPE_WEBHOOK_SECRET', label: 'Stripe webhook secret', secret: true },
  { key: 'secrets.mail_api_key', env: 'MAIL_API_KEY', label: 'Email provider key', secret: true },
  { key: 'secrets.postmark_account_token', env: 'POSTMARK_ACCOUNT_TOKEN', label: 'Postmark account token', secret: true },
  { key: 'secrets.super_admin_password', env: 'SUPER_ADMIN_PASSWORD', label: 'First platform admin password', secret: true },
  { key: 'secrets.fly_api_token', env: 'FLY_API_TOKEN', label: 'Fly token (certificates)', secret: true },
  { key: 'secrets.staging_access_code', env: 'STAGING_ACCESS_CODE', label: 'Test server access code', secret: true },
];

/* ------------------------------------------------------------ a small TOML reader */

const bad = (n, why) => new Error(`dashi.toml line ${n}: ${why}`);

function value(raw, n) {
  const s = raw.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(s)) return JSON.parse(s);
  if (/^'[^']*'$/.test(s)) return s.slice(1, -1);
  if (s === 'true' || s === 'false') return s === 'true';
  if (/^[+-]?\d[\d_]*(\.\d+)?$/.test(s)) return Number(s.replace(/_/g, ''));
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    return inner ? inner.split(/,(?=(?:[^"']|"[^"]*"|'[^']*')*$)/).map((x) => x.trim()).filter(Boolean).map((x) => value(x, n)) : [];
  }
  throw bad(n, `can’t read the value ${s}`);
}

/** Strip a # comment that isn't inside quotes. */
const uncomment = (line) => {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '\\' && q === '"') i++; else if (ch === q) q = null; } else if (ch === '"' || ch === '\'') q = ch; else if (ch === '#') return line.slice(0, i);
  }
  return line;
};

/**
 * The part of TOML a settings file needs: [tables], dotted keys, strings,
 * numbers, booleans and one-line arrays. → a flat map { 'table.key': value }.
 */
export function parseToml(text) {
  const out = {};
  let table = '';
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
    const n = i + 1;
    const s = uncomment(line).trim();
    if (!s) return;
    const t = s.match(/^\[\s*([A-Za-z0-9_.-]+)\s*\]$/);
    if (t) { table = t[1]; return; }
    const kv = s.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
    if (!kv) throw bad(n, 'expected key = value, or a [table]');
    const key = table ? `${table}.${kv[1]}` : kv[1];
    if (key in out) throw bad(n, `${key} is set twice`);
    out[key] = value(kv[2], n);
  });
  return out;
}

/** Where the file is, if there is one. Tests never read one unless DASHI_CONFIG says so. */
export function findSettingsFile(env, root) {
  if (env.DASHI_CONFIG) return resolve(root, env.DASHI_CONFIG);
  if (env.NODE_ENV === 'test' || env.NODE_TEST_CONTEXT) return null;
  for (const p of [join(root, 'dashi.toml'), join(resolve(root, env.DATA_DIR || 'data'), 'dashi.toml')]) if (existsSync(p)) return p;
  return null;
}

/**
 * Read the file into the environment, under whatever is already set there.
 * → { path, applied: [env names taken from the file], refused: [secret keys found in the file], unknown: [keys it doesn't know], error }
 */
export function loadSettingsFile(env, root) {
  const path = findSettingsFile(env, root);
  const info = { path, applied: [], refused: [], unknown: [], error: null };
  if (!path) return info;
  let flat;
  try { flat = parseToml(readFileSync(path, 'utf8')); } catch (err) { info.error = err.message; return info; }
  for (const [key, v] of Object.entries(flat)) {
    const s = SETTINGS.find((x) => x.key === key);
    if (!s) { info.unknown.push(key); continue; }
    if (s.secret) { info.refused.push(key); continue; }
    if (env[s.env] != null && env[s.env] !== '') continue;
    env[s.env] = Array.isArray(v) ? v.join(',') : String(v);
    info.applied.push(s.env);
  }
  return info;
}

/** What the platform admin sees: each setting, its value (never a secret's), and where it came from. */
export function settingsView(env, info) {
  return SETTINGS.map((s) => {
    const set = env[s.env] != null && env[s.env] !== '';
    return {
      key: s.key, env: s.env, label: s.label, secret: !!s.secret,
      value: s.secret ? (set ? 'set' : 'not set') : set ? env[s.env] : null,
      source: !set ? 'default' : info.applied.includes(s.env) ? 'file' : 'environment',
    };
  });
}
