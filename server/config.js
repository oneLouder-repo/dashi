/**
 * Settings, from environment variables (or a .env file next to
 * package.json; see .env.example), then dashi.toml (server/settingsFile.js;
 * an environment variable wins over the file). Everything has a default
 * that works on localhost, so `npm start` runs with no setup.
 */
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { enabledProviders } from './oauth.js';
import { loadSettingsFile } from './settingsFile.js';

const env = process.env;
const root = fileURLToPath(new URL('..', import.meta.url));
/** What dashi.toml added (read before anything below looks at env). */
export const settingsFile = loadSettingsFile(env, root);
const production = env.NODE_ENV === 'production';

export const config = {
  root,
  /** Dashi's version, from package.json: shown in the app and sent with support tickets. */
  version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version,
  production,
  port: Number(env.PORT) || 5173,
  /**
   * The platform's own domain. Orgs live on its subdomains:
   * riverbend.<baseDomain>. On localhost, browsers send *.localhost to
   * this machine, so riverbend.localhost:5173 works with no setup.
   */
  baseDomain: (env.BASE_DOMAIN || 'localhost').toLowerCase(),
  /** http on localhost; https everywhere else (behind the host's TLS). */
  https: env.HTTPS ? env.HTTPS === 'true' : production,
  dataDir: resolve(root, env.DATA_DIR || 'data'),
  /** Sign in as anyone from the sign-in page. Never on in production unless asked for. */
  devLogin: env.DEV_LOGIN ? env.DEV_LOGIN === 'true' : !production || env.STAGING === 'true',
  /**
   * Which test platform a fresh database gets: 'mock' (the six made-up
   * orgs) or 'clients' (Social Justice Radio and Strategic AI at Actua,
   * src/platform/clients). Use its own DATA_DIR: `npm run clients`.
   */
  testPlatform: env.TEST_PLATFORM === 'clients' ? 'clients' : 'mock',
  /** Create the example orgs on first start. */
  seedExamples: env.SEED_EXAMPLES ? env.SEED_EXAMPLES === 'true' : !production || env.STAGING === 'true',
  superAdmin: {
    email: (env.SUPER_ADMIN_EMAIL || 'admin@localhost').toLowerCase(),
    name: env.SUPER_ADMIN_NAME || 'Platform admin',
    password: env.SUPER_ADMIN_PASSWORD || '',
  },
  /** Sign-in with Google, Facebook, Microsoft…: each switched on by its keys (see server/oauth.js). */
  providers: enabledProviders(env),
  /** Where orgs' own domains should point (a CNAME); the platform's domain if not set. */
  dnsTarget: (env.DNS_TARGET || '').toLowerCase(),
  /** Anyone can sign up for a Free org from the platform's site. */
  openSignup: env.OPEN_SIGNUP ? env.OPEN_SIGNUP === 'true' : true,
  /** Behind a host's proxy (Fly.io, Render…): read the visitor's address from X-Forwarded-For. */
  trustProxy: env.TRUST_PROXY === 'true',
  /** Daily database snapshots kept in data/backups. */
  backupDays: Number(env.BACKUP_DAYS) || 14,
  sessionDays: Number(env.SESSION_DAYS) || 30,
  /** Sign out a session nobody has used for this long (minutes; 0 = never). The platform admin can change it in Security. */
  idleMinutes: env.IDLE_MINUTES != null && env.IDLE_MINUTES !== '' && Number.isFinite(Number(env.IDLE_MINUTES)) ? Math.max(0, Number(env.IDLE_MINUTES)) : 30,
  maxJsonMb: 15,
  /** The largest single upload (podcast audio), sent in 8 MB chunks. */
  maxUploadMb: Number(env.MAX_UPLOAD_MB) || 700,
  /** Email (server/mail.js). Without a key, messages go to the server log. */
  mail: {
    provider: (env.MAIL_PROVIDER || (env.MAIL_API_KEY ? 'postmark' : '')).toLowerCase(),
    apiKey: env.MAIL_API_KEY || '',
    from: env.MAIL_FROM || `Dashi <hello@${(env.BASE_DOMAIN || 'localhost').toLowerCase()}>`,
    /** Postmark's account token (not the server token): lets the platform admin set up clients' own sending domains from Dashi. */
    accountToken: env.POSTMARK_ACCOUNT_TOKEN || '',
  },
  /** Where new support tickets are announced; the platform admin's email if not set. */
  // The platform's Claude key (alpha 0.7). The platform admin can also save one, sealed, in Platform › AI.
  ai: { key: env.ANTHROPIC_API_KEY || '' },
  supportEmail: (env.SUPPORT_EMAIL || env.SUPER_ADMIN_EMAIL || 'admin@localhost').toLowerCase(),
  quietMail: env.NODE_ENV === 'test',
  /**
   * A test server for people trying Dashi out: a banner on every page, test
   * sign-in allowed even in production mode, and (with STAGING_ACCESS_CODE)
   * a code to type before anything loads, so the public can't wander in.
   */
  staging: env.STAGING === 'true',
  stagingCode: env.STAGING_ACCESS_CODE || '',
  /** How much media each org can keep. */
  orgStorageMb: Number(env.ORG_STORAGE_MB) || 20480,
  /** Payments (server/billing.js). Without a key, plans are set by hand in the admin. */
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY || '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  },
  /**
   * Off-site copies of the database, kept by Litestream (see deploy/litestream.yml).
   * The start script sets these when a bucket is attached (fly storage create).
   */
  litestream: {
    bucket: env.BUCKET_NAME || env.LITESTREAM_BUCKET || '',
    endpoint: env.AWS_ENDPOINT_URL_S3 || '',
    metrics: env.LITESTREAM_METRICS || 'http://127.0.0.1:9090/metrics',
  },
  /**
   * Where uploaded media (podcast audio, library files, assets) is kept
   * (server/media.js). 'disk' (the default) keeps it in data/media; with
   * MEDIA_STORAGE=bucket it moves to an S3-compatible bucket (Tigris on Fly),
   * by default the same one Litestream uses, under media/. Links stay Dashi
   * addresses: Dashi checks who may see a file, then sends the browser to a
   * short-lived signed link (MEDIA_SERVE=redirect) or streams it itself
   * (MEDIA_SERVE=stream).
   */
  media: {
    storage: env.MEDIA_STORAGE === 'bucket' ? 'bucket' : 'disk',
    bucket: env.MEDIA_BUCKET || env.BUCKET_NAME || '',
    endpoint: env.MEDIA_ENDPOINT || env.AWS_ENDPOINT_URL_S3 || '',
    region: env.MEDIA_REGION || env.AWS_REGION || 'auto',
    accessKey: env.MEDIA_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID || '',
    secretKey: env.MEDIA_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY || '',
    prefix: (env.MEDIA_PREFIX ?? 'media/').replace(/^\/+/, ''),
    serve: env.MEDIA_SERVE === 'stream' ? 'stream' : 'redirect',
    /** How long a signed link works (minutes). */
    linkMinutes: Math.max(1, Number(env.MEDIA_LINK_MINUTES) || 15),
  },
  /** Ask platform admins for a code from an authenticator app as well as a password. */
  adminTwoStep: env.ADMIN_TWO_STEP ? env.ADMIN_TWO_STEP === 'true' : production,
};

const portPart = (scheme) => ((scheme === 'https' && config.port === 443) || (scheme === 'http' && config.port === 80) || config.production ? '' : `:${config.port}`);
const scheme = () => (config.https ? 'https' : 'http');

/** The address of the platform's root site, or of a host on it. */
export const urlFor = (host = config.baseDomain, path = '/') => `${scheme()}://${host}${portPart(scheme())}${path}`;
export const orgHost = (slug) => `${slug}.${config.baseDomain}`;
