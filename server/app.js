/**
 * The platform server: every request, in one handler.
 *
 * Addresses. The platform's own domain (config.baseDomain) is the root
 * site: sign-in and the platform admin page. Each org has a subdomain,
 * <slug>.<baseDomain>, which serves both its staff app and its public
 * site: a signed-in member landing on / gets the dashboard; anyone else
 * gets the public site. A `domains` table can map any other host name to
 * an org too, so custom domains later need no change here.
 *
 * Sign-in. A session cookie belongs to one host. To carry a sign-in to
 * another host (switching org, or coming back from Google, whose callback
 * is on the root domain), the server issues a one-time handoff token that
 * the other host exchanges for its own cookie. That works the same for
 * subdomains and for custom domains.
 *
 * Roles (memberships.role, from the org's staff list): admin (everything,
 * including the org's settings), lead and staff (edit), and three that
 * read only: board (board directors), guest (advisors, funders, partners)
 * and viewer. The platform admin (users.is_super) can open and change any org,
 * and can "view as" any staff member.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { createWriteStream, createReadStream, mkdirSync, rmSync, renameSync, unlinkSync, statSync, readFileSync } from 'node:fs';
import { crc32 as zlibCrc32 } from 'node:zlib';
import { join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, Readable } from 'node:stream';
import { config, urlFor, orgHost, settingsFile } from './config.js';
import { settingsView } from './settingsFile.js';
import { now } from './db.js';
import { HttpError, send, json, redirect, page, readJson, readBody, parseCookies, cookie, sendFile, clientIp, securityHeaders, CSP } from './http.js';
import { publicDocs, mediaIsPublic } from './public.js';
import { previewOf, withPreview, coverOf } from './sharePage.js';
import { commonsRoutes } from './commons.js';
import { uploadRoutes } from './uploads.js';
import { mediaStore } from './media.js';
import { domainRoutes } from './domains.js';
import { runAudit } from './audit.js';
import { backupNow, listBackups } from './backup.js';
import { PROVIDERS, authorizeUrl, finish } from './oauth.js';
import { supportRoutes } from './support.js';
import { socialRoutes } from './social.js';
import { networkRoutes, liveLinks, linkOrgs } from './network.js';
import { nationalRoutes, optInNational } from './national.js';
import { tamarackDocs, TAMARACK_MEMBERS, tamarackMemberDocs } from '../src/platform/clients/tamarack.js';
import { conveneRoutes } from './convene.js';
import { lyceumRoutes } from './lyceum.js';
import { badgeRoutes } from './badges.js';
import { xapiRoutes } from './xapi.js';
import { ltiRoutes } from './lti.js';
import { platformKey } from './platformKey.js';
import { aiRoutes } from './ai.js';
import { rateRoutes } from './rates.js';
import { clientRoutes, logBilling } from './clients.js';
import { limitsNote } from '../src/platform/clientRecord.js';
import { orgMailRoutes } from './orgMail.js';
import { blankHub, buildFederation, checkLevels, federationSummary, isHubDoc, parseOffices } from '../src/platform/federation.js';
import { networksOf } from '../src/platform/orgGroups.js';
import { liveRoutes } from './live.js';
import { textFor as socialText } from '../src/platform/social.js';
import { sendMail, letter } from './mail.js';
import { langFor, langOfPerson, mailText, withLang, setLang, currentLang } from './i18n.js';
import { zipStream, zipSize } from '../src/core/zip.js';
import { showArchive } from '../src/platform/showArchive.js';
import { blankOrg, migrateOrg } from '../src/platform/org.js';
import { languageOf, pickable, platformDefault, LANGUAGES } from '../src/i18n/languages.js';
import { planFor, allPlans, overLimit, usageOf, PLAN_IDS, GRASSROOTS, ALPHA_SUPPORTER } from '../src/platform/plans.js';
/** Plans an org can pay for through Stripe. */
const PAID_PLANS = ['basic', 'standard', 'network', 'custom'];
import { siteContent } from '../src/platform/salesSite.js';
import { CMS_PAGES, CMS_LANGS, pageFile, splitPage, composePage, cleanSaved } from '../src/platform/salesCms.js';
import { frenchPage } from '../scripts/sales-fr.js';
import { mergeRegistry, registryView, pausedByRegistry, manifestProblems, cleanManifest, compareVersions, bumpVersion, defaultManifest, manifestFromPackage, blankManifest, SCAFFOLDS } from '../src/platform/pluginRegistry.js';
import { blankStrategy } from '../src/platform/strategySeed.js';
import { BUILT_IN_PLUGINS } from '../src/plugins.js';
import { docMode, orgHas, canUse } from '../src/platform/access.js';
import { buildGraph, EXPORTS as GRAPH_EXPORTS } from '../src/platform/graph.js';
import { cleanResponse, migrateFeedback } from '../src/platform/feedback.js';
import { newSecret, checkCode, otpauthUrl } from './totp.js';
import { digestOf, digestLines, lastMonth } from '../src/ai/rulecards.js';
import { CHECKOUT_VERSION, billingSettings, stripeReady, stripeMode, stripe, verifySignature, eventChange, checkoutParams, BILLING_DEFAULTS, STRIPE_SECRETS, secretProblem, secretHint, syncReport, currentSubOf } from './billing.js';
import { recordError, checkMailDns, mailDomain, litestreamStatus, serverHealth } from './ops.js';
import { LEGAL_KINDS, COMPANY_DEFAULTS, versionsOf, currentVersion, fillLegal, publishLegal, dueFor, securityTxt } from '../src/platform/legal.js';
import { mailEnabled } from './mail.js';

/** A file name for Content-Disposition: an ASCII fallback plus the real name (RFC 6266), so names like "2024–2027" don't break the header. */
export const dispositionName = (name = 'file') => {
  const plain = String(name).normalize('NFKD').replace(/[^\x20-\x7e]/g, '-').replace(/["\\]/g, '');
  return `filename="${plain}"; filename*=UTF-8''${encodeURIComponent(String(name)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
};

const scrypt = promisify(scryptCb);
const COOKIE = 'tb_session';
const ROLES = ['admin', 'lead', 'staff', 'board', 'guest', 'viewer'];
/** Roles that read but never change anything. */
const READ_ONLY = new Set(['board', 'guest', 'viewer']);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const RESERVED = new Set(['www', 'api', 'admin', 'app', 'auth', 'mail', 'static', 'platform']);
const DOC_NAME = /^[\w-]{1,64}(\/[\w-]{1,64})?$/;
const today = () => new Date().toISOString().slice(0, 10);
export const newId = (prefix) => `${prefix}_${randomBytes(9).toString('base64url')}`;
const token = () => randomBytes(32).toString('base64url');
/**
 * Session and handoff tokens are kept as their SHA-256 in the database, so a
 * copy of the database (a backup, a leak) holds nothing anyone can sign in with.
 */
export const digest = (t) => createHash('sha256').update(String(t)).digest('base64url');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function checkPassword(password, stored) {
  if (!stored?.startsWith('scrypt$')) return false;
  const [, salt, key] = stored.split('$');
  const want = Buffer.from(key, 'base64url');
  const got = await scrypt(password, Buffer.from(salt, 'base64url'), want.length);
  return timingSafeEqual(want, got);
}

export function createApp(db, options = {}) {
  const q = (sql) => db.prepare(sql);
  /** Uploaded files, on disk or in the media bucket (server/media.js). */
  const media = options.media ?? mediaStore({ q, dataDir: config.dataDir, cfg: config.media, bucket: options.mediaBucket });
  /** Copy new files up to the bucket soon, without holding up the request. */
  const settleMedia = () => { if (media.on) setTimeout(() => media.move().catch((err) => console.warn('Media move:', err.message)), 50).unref?.(); };

  /* ------------------------------------------------------------------ data */

  const orgById = (id) => q('SELECT * FROM orgs WHERE id = ?').get(id);
  const userById = (id) => q('SELECT * FROM users WHERE id = ?').get(id);
  const userByEmail = (email) => q('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
  const membership = (userId, orgId) => q('SELECT * FROM memberships WHERE user_id = ? AND org_id = ?').get(userId, orgId);
  const hostOf = (org) => q("SELECT host FROM domains WHERE org_id = ? AND status = 'active' ORDER BY is_primary DESC, host LIMIT 1").get(org.id)?.host ?? orgHost(org.slug);

  /** The platform admin's changes to the plans (Platform admin → Plans). */
  const planOverrides = () => JSON.parse(q("SELECT json FROM platform_docs WHERE name = 'plans'").get()?.json ?? '{}');
  /** An org's plan: its tier, the admin's changes to it, and its own limits. */
  const orgPlan = (o) => planFor(o?.plan, planOverrides(), JSON.parse(o?.limits || '{}'));
  /** The plugin registry (Platform admin → Plugins): what is stored, and the whole of it with the built-ins. */
  const storedRegistry = () => JSON.parse(q("SELECT json FROM platform_docs WHERE name = 'plugins'").get()?.json ?? '{}');
  const registry = () => mergeRegistry(storedRegistry());
  const saveRegistry = (doc, by) => {
    q(`INSERT INTO platform_docs (name, json, updated_at, updated_by) VALUES ('plugins', ?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(JSON.stringify(doc), now(), by ?? null);
    for (const o of q('SELECT id FROM orgs').all()) announce(o.id, 'org', null);
  };
  /** What the platform admin decides for an org, carried on its org document (read only for the org). */
  const platformPart = (orgId) => {
    const o = orgById(orgId);
    const plan = orgPlan(o);
    // A plugin the plan doesn't include is paused, as if the admin had paused it.
    const paused = { ...JSON.parse(o?.paused_plugins || '{}') };
    for (const [id, on] of Object.entries(plan.plugins)) if (!on) paused[id] = true;
    // So is one the platform has switched off, or (installed from a package) left out of this tier.
    Object.assign(paused, pausedByRegistry(registry(), plan.id));
    return { tier: plan.id, plan, paused };
  };
  const withPlatform = (orgId, name, doc) => (name === 'org' && doc ? { ...doc, platform: platformPart(orgId) } : doc);
  function readDocs(orgId) {
    const docs = {};
    for (const row of q('SELECT name, json FROM docs WHERE org_id = ?').all(orgId)) docs[row.name] = withPlatform(orgId, row.name, JSON.parse(row.json));
    return docs;
  }
  /**
   * Plugin access (platform/access.js): the registry's plugins with what each
   * owns and reads, so every document read and write can be checked against
   * the plugins this person can use, not just what the menus show.
   */
  const accessPlugins = () => Object.values(registry().plugins).map((m) => {
    const b = BUILT_IN_PLUGINS.find((p) => p.id === m.id);
    return {
      id: m.id, core: !!m.core, defaultOff: !!m.defaultOff, platformOff: !m.core && m.status !== 'installed',
      parent: b ? b.parent ?? null : m.parent ?? null,
      superOnly: !!b?.superOnly,
      owns: b ? b.owns ?? [] : (m.dataModel?.docs ?? []).map((d) => d.name).filter(Boolean),
      reads: b ? b.reads ?? [] : [],
    };
  });
  /** Whose plugins count: the member's role and staff record (or, viewing as someone, theirs). */
  const whoOf = (a, orgDoc) => {
    const viewing = a.isSuper && a.s?.viewAs?.[a.org.id];
    return { role: viewing ? orgDoc?.staff?.[a.staffId]?.roleId ?? 'viewer' : a.role, staffId: a.staffId, isSuper: !!a.isSuper };
  };
  /** 'write' | 'read' | 'public' for one document; visitors always get 'public'. */
  function modeOf(a, name, orgDoc = readDoc(a.org.id, 'org'), plugins = accessPlugins()) {
    if (!a.member) return 'public';
    return docMode(plugins, orgDoc, name, whoOf(a, orgDoc), { canEdit: a.canEdit });
  }
  /** The documents a person gets: in full where they may read, as the public sees them elsewhere. */
  function docsFor(a) {
    const all = readDocs(a.org.id);
    if (!a.member) return { docs: publicDocs(all, today()), modes: {} };
    const plugins = accessPlugins();
    const modes = {};
    let pub = null;
    const docs = {};
    // Every document a plugin owns gets a mode, saved yet or not, so pages don't try to start one they can't.
    for (const name of plugins.flatMap((p) => p.owns ?? []).filter((n) => !n.endsWith('/*'))) modes[name] = modeOf(a, name, all.org, plugins);
    for (const [name, doc] of Object.entries(all)) {
      modes[name] = modeOf(a, name, all.org, plugins);
      if (modes[name] !== 'public') docs[name] = doc;
      else if ((pub ??= publicDocs(all, today()))[name]) docs[name] = pub[name];
    }
    return { docs, modes };
  }

  /** An org's language settings (src/i18n/languages.js) and region, for the session: safe for visitors too. */
  const orgLanguageJson = (orgId) => {
    const doc = readDoc(orgId, 'org');
    return { languages: doc?.languages ?? null, region: doc?.region ?? null };
  };
  const readDoc = (orgId, name) => {
    const row = q('SELECT json FROM docs WHERE org_id = ? AND name = ?').get(orgId, name);
    return row ? withPlatform(orgId, name, JSON.parse(row.json)) : null;
  };
  function writeDoc(orgId, name, doc, userId = null) {
    if (name === 'org' && doc?.platform) { doc = { ...doc }; delete doc.platform; }
    q(`INSERT INTO docs (org_id, name, json, version, updated_at, updated_by) VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT (org_id, name) DO UPDATE SET json = excluded.json, version = version + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(orgId, name, JSON.stringify(doc), now(), userId);
    return docVersion(orgId, name);
  }
  /** Each document's version: it goes up by one with every save. A save names the version it started from. */
  const docVersion = (orgId, name) => q('SELECT version FROM docs WHERE org_id = ? AND name = ?').get(orgId, name)?.version ?? 0;
  const docVersions = (orgId) => Object.fromEntries(q('SELECT name, version FROM docs WHERE org_id = ?').all(orgId).map((r) => [r.name, r.version]));

  /**
   * Fields a staff member may change on their own staff record (My page),
   * without being the org's admin. Everything else in the org document is
   * the admin's.
   */
  const OWN_PROFILE_FIELDS = ['name', 'title', 'avatar', 'interests', 'bio', 'pronouns', 'phone', 'location'];
  function ownProfileOnly(current, doc, staffId) {
    if (!staffId || !current?.staff?.[staffId] || !doc?.staff?.[staffId]) return null;
    const strip = (d) => { const c = { ...d, staff: { ...d.staff } }; delete c.platform; delete c.staff[staffId]; return JSON.stringify(c); };
    if (strip(current) !== strip(doc)) return null;
    const mine = { ...current.staff[staffId] };
    for (const k of OWN_PROFILE_FIELDS) if (k in doc.staff[staffId]) mine[k] = doc.staff[staffId][k];
    if (typeof mine.name === 'string') mine.name = mine.name.slice(0, 200);
    if (typeof mine.title === 'string') mine.title = mine.title.slice(0, 200);
    const next = { ...current, staff: { ...current.staff, [staffId]: mine } };
    delete next.platform;
    return next;
  }

  function ensureUser({ email, name = '', isSuper = false }) {
    email = String(email).trim().toLowerCase();
    let user = userByEmail(email);
    if (!user) {
      const id = newId('user');
      q('INSERT INTO users (id, email, name, is_super, created_at) VALUES (?, ?, ?, ?, ?)').run(id, email, name || email.split('@')[0], isSuper ? 1 : 0, now());
      user = userById(id);
    } else if (isSuper && !user.is_super) {
      q('UPDATE users SET is_super = 1 WHERE id = ?').run(user.id);
      user = userById(user.id);
    }
    return user;
  }

  /**
   * Keep memberships in step with an org's staff list: everyone with an
   * email can sign in, with their staff record's role. Removing someone
   * from the staff list removes their access.
   */
  function syncStaff(orgId, orgDoc) {
    const staff = Object.values(orgDoc.staff ?? {}).filter((s) => /^[^@\s]+@[^@\s]+$/.test(s.email ?? ''));
    const keep = new Set();
    for (const s of staff) {
      const user = ensureUser({ email: s.email, name: s.name });
      keep.add(user.id);
      const role = ROLES.includes(s.roleId) ? s.roleId : 'staff';
      q(`INSERT INTO memberships (user_id, org_id, staff_id, role) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, org_id) DO UPDATE SET staff_id = excluded.staff_id, role = excluded.role`).run(user.id, orgId, s.id, role);
    }
    for (const m of q('SELECT user_id FROM memberships WHERE org_id = ?').all(orgId)) {
      if (!keep.has(m.user_id)) q('DELETE FROM memberships WHERE user_id = ? AND org_id = ?').run(m.user_id, orgId);
    }
  }

  /**
   * An org's Dashi address (its subdomain, the namespace for everything it
   * has on Dashi). One word: letters and numbers, with a dash only inside,
   * 3 to 40 characters, not case sensitive. Unique across every org, and
   * an address someone just left stays theirs (a redirect) for 30 days.
   */
  const ALIAS_DAYS = 30;
  function slugProblem(raw, orgId = null) {
    const slug = String(raw ?? '').trim().toLowerCase();
    if (!slug) return 'Write the address you’d like.';
    if (slug.length < 3) return 'At least 3 characters.';
    if (!/^[a-z0-9-]+$/.test(slug)) return 'Only letters and numbers (and a dash between words): no spaces, dots or other signs.';
    if (!SLUG.test(slug)) return 'It can’t start or end with a dash, and can be up to 40 characters.';
    if (RESERVED.has(slug)) return 'That word is kept for Dashi itself.';
    const owner = q('SELECT id FROM orgs WHERE slug = ?').get(slug);
    if (owner && owner.id !== orgId) return 'Another organisation on Dashi has that address.';
    if (owner) return 'That’s your address now.';
    const alias = q('SELECT org_id FROM slug_aliases WHERE slug = ? AND until > ?').get(slug, Date.now());
    if (alias && alias.org_id !== orgId) return 'That address was in use until recently. Try another, or ask Dashi support.';
    return null;
  }
  /** Move an org to a new address; the old one redirects for ALIAS_DAYS. */
  function changeSlug(org, raw) {
    const slug = String(raw).trim().toLowerCase();
    const why = slugProblem(slug, org.id);
    if (why) throw new HttpError(slug === org.slug ? 400 : 409, why);
    q('DELETE FROM slug_aliases WHERE slug = ? OR until < ?').run(slug, Date.now());
    q('INSERT OR REPLACE INTO slug_aliases (slug, org_id, until) VALUES (?, ?, ?)').run(org.slug, org.id, Date.now() + ALIAS_DAYS * 864e5);
    q('UPDATE orgs SET slug = ? WHERE id = ?').run(slug, org.id);
    return { slug, url: urlFor(hostOf({ ...org, slug }), '/'), dashiHost: orgHost(slug), oldHost: orgHost(org.slug), redirectDays: ALIAS_DAYS };
  }

  /** Make an org, with its first documents (an example org's, or blank ones). */
  function createOrg({ id = newId('org'), slug, name, plan = 'free', docs, admin }) {
    slug = String(slug).toLowerCase();
    if (!SLUG.test(slug) || RESERVED.has(slug)) throw new HttpError(400, 'The address must be 1 to 40 letters, numbers or dashes, and not a reserved word.');
    if (q('SELECT 1 FROM orgs WHERE slug = ?').get(slug)) throw new HttpError(409, 'That address is taken.');
    q('INSERT INTO orgs (id, slug, name, plan, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, slug, name, plan, 'active', now());
    if (!docs) {
      // A new org starts in the language it signed up in: its words, and its default language.
      const lang = currentLang();
      const tx = mailText(lang);
      const org = blankOrg({ id, name, adminName: admin?.name || 'Admin' });
      org.staff['s-admin'].email = admin?.email?.toLowerCase() ?? '';
      const strategy = blankStrategy(name);
      if (lang !== 'en') {
        org.staff['s-admin'].title = tx('org.starter.adminTitle');
        if (org.sites['site-main']) org.sites['site-main'].name = tx('org.starter.publicSite');
        for (const n of Object.values(strategy.nodes)) if (n.type === 'framework') n.title = tx('org.starter.framework', { name });
        org.languages = { default: lang };
      }
      docs = { org, strategy };
    }
    for (const [docName, doc] of Object.entries(docs)) writeDoc(id, docName, doc);
    syncStaff(id, docs.org);
    return orgById(id);
  }

  /** Bytes an org keeps: audio, library files and uploads in progress. */
  const storageUsed = (orgId) => q('SELECT COALESCE(SUM(size), 0) AS n FROM media WHERE org_id = ?').get(orgId).n
    + q('SELECT COALESCE(SUM(size), 0) AS n FROM uploads WHERE org_id = ?').get(orgId).n;

  function deleteOrg(id) {
    q('DELETE FROM orgs WHERE id = ?').run(id);
    media.removeOrg(id).catch(() => {});
    rmSync(join(config.dataDir, 'uploads', id), { recursive: true, force: true });
  }

  /* ------------------------------------------------------------- requests */

  /** Which org (if any) an address belongs to. */
  function tenant(req) {
    const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
    if (host === config.baseDomain || host === `www.${config.baseDomain}` || host === '127.0.0.1' || host === '[::1]') return { host, root: true };
    const custom = q("SELECT org_id FROM domains WHERE host = ? AND status = 'active'").get(host);
    if (custom) return { host, org: orgById(custom.org_id) };
    if (host.endsWith(`.${config.baseDomain}`)) {
      const slug = host.slice(0, -config.baseDomain.length - 1);
      const org = q('SELECT * FROM orgs WHERE slug = ?').get(slug) ?? null;
      const moved = !org && q('SELECT o.slug FROM slug_aliases a JOIN orgs o ON o.id = a.org_id WHERE a.slug = ? AND a.until > ?').get(slug, Date.now());
      return { host, org, slug, ...(moved ? { movedTo: orgHost(moved.slug) } : {}) };
    }
    return { host, unknown: true };
  }

  function sessionOf(req) {
    const id = parseCookies(req.headers.cookie)[COOKIE];
    if (!id) return null;
    const s = q('SELECT * FROM sessions WHERE id = ?').get(digest(id));
    if (!s || s.expires_at < Date.now()) return null;
    // Idle sign-out: a session nobody has used for longer than the limit ends here, on the server.
    const t = Date.now();
    const idle = idleMinutes();
    if (idle > 0 && s.last_seen && t - s.last_seen > idle * 60_000) {
      q('DELETE FROM sessions WHERE id = ?').run(s.id);
      return null;
    }
    // Requests the page makes on its own (x-dashi-quiet) don't count as someone being here. Written at most once a minute.
    if (!req.headers['x-dashi-quiet'] && (!s.last_seen || t - s.last_seen > 60_000)) q('UPDATE sessions SET last_seen = ? WHERE id = ?').run(t, s.id);
    const user = userById(s.user_id);
    return user ? { ...s, user, viewAs: JSON.parse(s.view_as || '{}') } : null;
  }

  /**
   * Sign someone in on this address. `twoStep` says the session has passed
   * the authenticator-code step; a platform admin who uses two-step sign-in
   * has no admin rights until it has.
   */
  function startSession(res, userId, { req = null, twoStep = false } = {}) {
    const id = token();
    q('INSERT INTO sessions (id, user_id, expires_at, created_at, ip, agent, two_step, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      digest(id), userId, Date.now() + config.sessionDays * 864e5, now(), req ? clientIp(req) : null, req ? String(req.headers['user-agent'] ?? '').slice(0, 300) : null, twoStep ? 1 : 0, Date.now());
    q('UPDATE users SET last_sign_in = ? WHERE id = ?').run(now(), userId);
    res.setHeader('set-cookie', cookie(COOKIE, id, { maxAge: config.sessionDays * 86400, secure: config.https }));
  }

  /**
   * Who changed what: admin actions, sign-ins to admin accounts, and
   * security changes. Kept for a year.
   */
  function audit(a, action, target = null, detail = {}, req = null) {
    try {
      q('INSERT INTO audit_log (at, user_id, email, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        now(), a?.user?.id ?? null, a?.user?.email ?? null, String(action).slice(0, 120), target == null ? null : String(target).slice(0, 200), JSON.stringify(detail).slice(0, 4000), req ? clientIp(req) : null);
    } catch (err) { console.error('Audit log:', err.message); }
  }
  setInterval(() => q('DELETE FROM audit_log WHERE at < ?').run(new Date(Date.now() - 365 * 864e5).toISOString()), 864e5).unref();

  const platformDocOf = (name) => JSON.parse(q('SELECT json FROM platform_docs WHERE name = ?').get(name)?.json ?? 'null');
  const billing = () => billingSettings(platformDocOf('billing') ?? {});
  const legalDoc = () => platformDocOf('legal') ?? {};
  const opsDoc = () => platformDocOf('ops') ?? {};
  /** Idle sign-out, in minutes (0 = never): what the platform admin saved, else dashi.toml or IDLE_MINUTES, else 30. */
  const idleSaved = () => platformDocOf('security')?.idleMinutes;
  function idleMinutes() { const v = idleSaved(); return Number.isFinite(v) ? v : config.idleMinutes; }
  /** The maintenance banner, when the admin has switched it on. */
  // Alpha 0.9: the platform admin's language settings: { default, on: { fr: true } } (src/i18n/languages.js pickable).
  const platformLanguages = () => platformDocOf('languages');
  const banner = () => { const b = opsDoc().banner; return b?.on && b.text ? { text: b.text, level: b.level ?? 'info' } : null; };

  /** Everything a request may do, worked out once. */
  function access(req) {
    const t = tenant(req);
    const s = sessionOf(req);
    const user = s?.user ?? null;
    // A platform admin who uses two-step sign-in is an ordinary user until this session has passed it.
    const needsCode = !!(user?.totp_on && !s.two_step);
    const isSuper = !!user?.is_super && !needsCode;
    const org = t.org && (t.org.status === 'active' || isSuper) ? t.org : null;
    const m = user && org ? membership(user.id, org.id) : null;
    const role = isSuper ? 'admin' : m?.role ?? null;
    return {
      t, s, user, isSuper, org, role, needsCode,
      member: !!(org && (m || isSuper)),
      canEdit: !!(org && (isSuper || (m && !READ_ONLY.has(m.role)))),
      canAdmin: !!(org && (isSuper || m?.role === 'admin')),
      staffId: (org && (s?.viewAs?.[org.id] ?? m?.staff_id)) ?? null,
      tag: s ? createHash('sha256').update(s.id).digest('base64url').slice(0, 12) : null,
    };
  }

  const userJson = (u) => u && { id: u.id, email: u.email, name: u.name, isSuper: !!u.is_super, lang: u.lang ?? null };
  function orgsFor(user) {
    if (!user) return [];
    const rows = user.is_super
      ? q('SELECT * FROM orgs ORDER BY name').all()
      : q("SELECT o.* FROM orgs o JOIN memberships m ON m.org_id = o.id WHERE m.user_id = ? AND o.status = 'active' ORDER BY o.name").all(user.id);
    return rows.map((o) => ({ id: o.id, slug: o.slug, name: o.name, plan: o.plan, status: o.status, url: urlFor(hostOf(o), '/') }));
  }

  /** Hand a sign-in to another host: a one-time token, good for a minute. */
  function handoff(res, userId, host, next = '/', twoStep = false) {
    const t = token();
    q('INSERT INTO handoffs (token, user_id, host, expires_at, two_step) VALUES (?, ?, ?, ?, ?)').run(digest(t), userId, host, Date.now() + 60_000, twoStep ? 1 : 0);
    redirect(res, urlFor(host, `/auth/handoff?${new URLSearchParams({ token: t, next })}`));
  }
  // www.<base> counts too: the platform answers there (see tenant), so Caddy may get it a certificate.
  const knownHost = (host) => host === config.baseDomain || host === `www.${config.baseDomain}` || !!q("SELECT 1 FROM domains WHERE host = ? AND status = 'active'").get(host)
    || (host.endsWith(`.${config.baseDomain}`) && !!q('SELECT 1 FROM orgs WHERE slug = ?').get(host.slice(0, -config.baseDomain.length - 1)));
  const safeNext = (next) => (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/');

  /* Live updates: each open page listens for "this document changed". */
  const listeners = new Map(); // orgId → Set of { res, member }
  function announce(orgId, name, by) {
    for (const l of listeners.get(orgId) ?? []) {
      // Visitors only hear about documents that can change what they see.
      if (!l.member && name.startsWith('map')) continue;
      l.res.write(`event: doc\ndata: ${JSON.stringify({ name, by })}\n\n`);
    }
  }
  /** Any other event to an org's members (facilitation mode: `op` and `live`). */
  function tell(orgId, event, data) {
    const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const l of listeners.get(orgId) ?? []) if (l.member) l.res.write(line);
  }
  // Facilitation mode on the mapper (server/live.js).
  const live = liveRoutes({ readDoc: (o, n) => readDoc(o, n), writeDoc: (o, n, d, u) => writeDoc(o, n, d, u), announce: (o, n, b) => announce(o, n, b), tell, modeOf: (a, n) => modeOf(a, n) });

  const uploads = uploadRoutes({ q, newId, limitsOf: (org) => orgPlan(org).limits, onMedia: settleMedia });
  const support = supportRoutes({ q, newId, now, bump: (key, max) => bump(key, max) });
  // Real posting to Bluesky, Mastodon and webhooks (server/social.js); scheduled posts go out once a minute.
  const social = socialRoutes({ q, now, dataDir: config.dataDir, mayPost: (a) => modeOf(a, 'social') === 'write', mayGoLive: (orgId) => !!orgPlan(orgById(orgId)).features.liveSocial, fetchImpl: options.fetch ?? fetch, allowLocal: options.socialAllowLocal ?? process.env.SOCIAL_ALLOW_LOCAL === 'true',
    // Facebook Pages, Instagram, Threads and LinkedIn connect with a button (server/socialApps.js); the network sends people back to the platform's own address.
    media: { row: (orgId, id) => q('SELECT * FROM media WHERE id = ? AND org_id = ?').get(id, orgId), open: (row) => media.open(row), serve: (req, res, row, opts) => media.serve(req, res, row, opts) },
    env: options.socialEnv ?? process.env, platformOrigin: () => urlFor(config.baseDomain, '').replace(/\/+$/, ''),
    backTo: (host, path) => urlFor(host && knownHost(host) ? host : config.baseDomain, path),
    audit: (who, action) => audit({ user: { id: null, email: who.who } }, action, who.orgId) });
  // Linked organisations (server/network.js): hub and member orgs, and what each lets its network see.
  const network = networkRoutes({
    q, now, newId, orgById, orgBySlug: (slug) => q('SELECT * FROM orgs WHERE slug = ?').get(slug), readDoc, writeDoc,
    mayLink: (org) => !!orgPlan(org).features.linkedOrgs, audit, announce,
    mayUse: (a, pluginId) => { const orgDoc = readDoc(a.org.id, 'org'); return canUse(accessPlugins(), orgDoc, pluginId, whoOf(a, orgDoc)); },
  });
  // Dashi National (server/national.js): opt-in org cards, seen by the platform admin and hubs.
  const national = nationalRoutes({
    q, now, orgById, readDoc, liveLinks: () => liveLinks(q), audit,
    mayUse: (a, pluginId) => { const orgDoc = readDoc(a.org.id, 'org'); return canUse(accessPlugins(), orgDoc, pluginId, whoOf(a, orgDoc)); },
  });
  // Convene (server/convene.js): events many orgs see, sign-ups from other orgs and guests, each event's board.
  const convene = conveneRoutes({
    q, now, newId, orgById, readDoc, liveLinks: () => liveLinks(q), planOf: (org) => org.plan, bump: (key, max) => bump(key, max), audit,
    mayUse: (a, pluginId) => { const orgDoc = readDoc(a.org.id, 'org'); return canUse(accessPlugins(), orgDoc, pluginId, whoOf(a, orgDoc)); },
  });
  // The Lyceum (server/lyceum.js): the platform's shelf of open carts, read by anyone, shared from Teach.
  /** One org as the platform admin's lists and drawer show it. */
  function orgSummary(o, nets = networksOf(q('SELECT * FROM orgs').all(), liveLinks(q))) {
    const members = o.members ?? q('SELECT COUNT(*) AS n FROM memberships WHERE org_id = ?').get(o.id).n;
    const paused = JSON.parse(o.paused_plugins || '{}');
    const chosen = readDoc(o.id, 'org')?.plugins ?? {};
    return { ...o, members, paused_plugins: undefined, network: nets.get(o.id), limits: JSON.parse(o.limits || '{}'), included: orgPlan(o).plugins, paused, chosen, url: urlFor(hostOf(o), '/'),
      usage: { ...usageOf(readDocs(o.id)), storageMb: Math.round(storageUsed(o.id) / 1048576) }, domains: q('SELECT host, status FROM domains WHERE org_id = ?').all(o.id) };
  }
  const clients = clientRoutes({ q, now, newId, orgById, orgPlan, readDocs, storageUsed: (id) => storageUsed(id), summary: (o) => orgSummary(o) });
  const orgMail = orgMailRoutes({ q, now, orgById, sendMail, letter, resolver: options.resolver });
  const billingLog = (entry) => { try { logBilling(q, now, entry); } catch (err) { console.error('Billing log:', err.message); } };
  const commons = commonsRoutes({ q, now, today, publicDocs, readDoc, siteBase: (o) => urlFor(hostOf(o), '') });
  const lyceum = lyceumRoutes({ q, now, newId, orgById, readDoc, bump: (key, max) => bump(key, max), audit, mayShare: (a) => modeOf(a, 'teach') === 'write', badges: () => badges });
  // Signed Open Badges (server/badges.js, alpha 0.8): one platform key, sealed like the Stripe keys.
  const badges = badgeRoutes({ q, now, newId, readDoc, orgById, origin: () => urlFor(config.baseDomain, '').replace(/\/+$/, ''), sealer: social.sealer,
    mayRevoke: (a) => modeOf(a, 'teach') === 'write', audit });
  // xAPI out to an org's own LRS, and cmi5 packages in (server/xapi.js, alpha 0.8): Organization plan and up.
  const xapi = xapiRoutes({ q, now, newId, readDoc, writeDoc, announce, orgById, originOf: (o) => urlFor(hostOf(o), '').replace(/\/+$/, ''),
    platformOrigin: () => urlFor(config.baseDomain, '').replace(/\/+$/, ''), sealer: social.sealer,
    mayLink: (org) => !!orgPlan(org).features.learningInterop, mayManage: (a) => modeOf(a, 'teach') === 'write', audit,
    fetchImpl: options.xapiFetch ?? options.fetch ?? fetch, allowLocal: options.socialAllowLocal ?? process.env.SOCIAL_ALLOW_LOCAL === 'true' });
  // LTI 1.3 (server/lti.js, alpha 0.8): Dashi as a tool in an org's own LMS. Organization plan and up.
  const lti = ltiRoutes({ q, now, newId, readDoc, orgById, originOf: (o) => urlFor(hostOf(o), '').replace(/\/+$/, ''),
    key: platformKey({ q, now, sealer: social.sealer, name: 'lti_signing_key', envKey: process.env.LTI_SIGNING_KEY || null, what: 'LTI signing' }),
    mayLink: (org) => !!org && !!orgPlan(org).features.learningInterop, mayManage: (a) => modeOf(a, 'teach') === 'write', audit,
    fetchImpl: options.ltiFetch ?? options.fetch ?? fetch, allowLocal: options.socialAllowLocal ?? process.env.SOCIAL_ALLOW_LOCAL === 'true' });
  // The daily AI rates check (server/rates.js, alpha 0.10): prices per model, hand-set rates win.
  const rates = rateRoutes({ q, now, audit, fetchImpl: options.ratesFetch ?? options.fetch ?? fetch, log: (m) => console.log(m) });
  if (!process.env.NODE_TEST_CONTEXT && process.env.NODE_ENV !== 'test' && options.ratesSchedule !== false) rates.schedule();
  // The AI proxy (server/ai.js): prompts checked, recorded and held for a person before any engine sees them.
  const ai = aiRoutes({
    q, now, newId, readDoc, bump: (key, max) => bump(key, max), audit, orgById, box: social.sealer, envKey: config.ai.key,
    billingLog: (entry) => billingLog(entry), orgPlan, pricesNow: () => rates.pricesNow(), engineFetch: options.engineFetch,
    mayAsk: (a) => { const orgDoc = readDoc(a.org.id, 'org'); return canUse(accessPlugins(), orgDoc, 'ai', whoOf(a, orgDoc)); },
    mayReview: (a) => modeOf(a, 'ai') === 'write',
  });
  /*
   * Stripe's two secrets: a Fly secret (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET) wins; otherwise the one
   * pasted into the Stripe card in Payments, sealed with the same box as Claude keys. Never sent to a browser.
   */
  const ENV_SECRET = { stripe_secret: () => config.stripe.secretKey, stripe_webhook: () => config.stripe.webhookSecret };
  const savedSecret = (name) => {
    const r = q('SELECT sealed, hint, set_at, set_by FROM platform_secrets WHERE name = ?').get(name);
    if (!r) return null;
    let value = null;
    try { value = social.sealer.open(r.sealed).v ?? null; } catch { /* sealed under another SOCIAL_SECRET_KEY */ }
    return { value, hint: r.hint, setAt: r.set_at, setBy: r.set_by };
  };
  const secretOf = (name) => ENV_SECRET[name]() || savedSecret(name)?.value || '';
  const stripeKeys = () => ({ secretKey: secretOf('stripe_secret'), webhookSecret: secretOf('stripe_webhook') });
  /** What the Stripe card shows about one secret: where it comes from and its last four, never the secret. */
  const secretInfo = (name) => {
    const env = ENV_SECRET[name]();
    const saved = savedSecret(name);
    return { env: STRIPE_SECRETS[name].env, source: env ? 'env' : saved?.value ? 'saved' : null, hint: env ? secretHint(env) : saved?.value ? saved.hint : null,
      saved: !!saved, unreadable: !!saved && !saved.value, shadowed: !!(env && saved), setAt: saved?.setAt ?? null, setBy: saved?.setBy ?? null };
  };
  const stripeInfo = () => {
    const k = stripeKeys();
    return { connected: stripeReady(k.secretKey), mode: stripeMode(k.secretKey), webhook: !!k.webhookSecret,
      secret: secretInfo('stripe_secret'), signing: secretInfo('stripe_webhook') };
  };
  /** One call to Stripe with whichever secret key is in force. */
  const callStripe = (path, params = null, opts = {}) => stripe(path, params, { ...opts, key: stripeKeys().secretKey, ...(options.stripeFetch && { fetcher: options.stripeFetch }) });
  /** Every subscription on the Stripe account (any status), a page of 100 at a time. */
  async function allSubscriptions() {
    const out = [];
    let after = null;
    for (let page = 0; page < 50; page++) {
      const r = await callStripe(`subscriptions?status=all&limit=100${after ? `&starting_after=${encodeURIComponent(after)}` : ''}`);
      out.push(...(r.data ?? []));
      if (!r.has_more || !r.data?.length) break;
      after = r.data.at(-1).id;
    }
    return out;
  }

  let sweeping = false;
  setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try { await social.sweep({ readDoc, writeDoc, textFor: socialText }); } catch (e) { console.error('social sweep', e.message); }
    try { await xapi.sweep(); } catch (e) { console.error('xapi sweep', e.message); } finally { sweeping = false; }
  }, 60_000).unref();

  /**
   * A one-time link to set a password: for a forgotten one (an hour) or an
   * invitation to an org (a week). The database keeps only its hash.
   */
  function passwordLink(user, purpose, host = config.baseDomain) {
    const t = token();
    const hours = purpose === 'invite' ? 24 * 7 : 1;
    q('DELETE FROM password_tokens WHERE user_id = ? AND purpose = ?').run(user.id, purpose);
    q('INSERT INTO password_tokens (token, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(digest(t), user.id, purpose, Date.now() + hours * 3600_000, now());
    return urlFor(host, `/reset.html?${new URLSearchParams({ token: t, ...(purpose === 'invite' && { invite: '1' }) })}`);
  }
  /** Email someone an invitation to an org: who added them, and a link to set their password. */
  function invite(user, org, by) {
    const link = passwordLink(user, 'invite', hostOf(org));
    const lang = langOfUser(user, org);
    const tx = mailText(lang);
    return sendTemplate('invite', user.email, { name: user.name, org: org.name, by: by?.name || tx('mail.invite.by') }, {
      link, org, lang, footer: tx(config.providers.google ? 'mail.invite.footerGoogle' : 'mail.invite.footer', { url: urlFor(hostOf(org), '/login.html') }),
    });
  }
  /** The language an email to this person goes out in: their own pick, else their org's or the platform's default. */
  const langOfUser = (user, org = null) => langOfPerson({ user, orgLanguages: org ? orgLanguageJson(org.id).languages : null, platform: platformLanguages() });

  /**
   * Emails the platform sends, each with words the platform admin can change
   * (Platform admin → Email). {name}, {org}, {by}, {amount} are filled in.
   */
  const MAIL_TEMPLATES = {
    invite: { label: 'Invitation to an organisation', subject: 'You’re invited to {org} on Dashi', lines: '{by} added you to {org} on Dashi, where the team keeps its plans, maps, data and documents.\nSet a password to sign in. The link works for a week.', button: 'Set your password' },
    reset: { label: 'Forgotten password', subject: 'Set a new Dashi password', lines: 'Someone (we hope you) asked to set a new password for Dashi. The link works for an hour, once.\nIf it wasn’t you, ignore this email; your password stays as it is.', button: 'Set a new password' },
    verify: { label: 'Activate an account', subject: 'Activate your Dashi account', lines: 'Welcome to Dashi. Please confirm this is your email address, and your account is ready to use.\nThe link works for two days. If you didn’t ask for a Dashi account, ignore this email and nothing happens.', button: 'Activate my account' },
    aiDigest: { label: 'Monthly AI rules digest', subject: 'AI at {org}: {month} in brief', lines: '{digest}\nOpen the rule cards to answer flags and review rules.', button: 'Open the rule cards' },
    paymentFailed: { label: 'A payment didn’t go through', subject: 'Your Dashi payment didn’t go through', lines: 'We couldn’t take the payment of ${amount} for {org}’s Dashi plan.\nPlease update the card on file. We’ll try again over the next few days; your plan carries on meanwhile.', button: 'Update payment' },
  };
  const templateOf = (kind) => ({ ...MAIL_TEMPLATES[kind], ...(platformDocOf('mail')?.templates?.[kind] ?? {}) });
  /**
   * Alpha 0.9 (stage 7): each email goes out in its reader's language. English uses the words the
   * platform admin set (Platform admin → Email); other languages use src/i18n/<lang>/mail.js.
   */
  function sendTemplate(kind, to, vars = {}, { link = null, footer, org = null, lang = 'en' } = {}) {
    const key = kind === 'verify' ? 'activate' : kind;
    const tx = mailText(lang);
    const own = platformDocOf('mail')?.templates?.[kind];
    // An account made for someone in an organisation says so (unless the platform admin wrote their own words).
    const inOrg = key === 'activate' && org && !(lang === 'en' && own);
    const t = lang === 'en' && !inOrg ? templateOf(kind) : {
      subject: tx(inOrg ? 'mail.activate.subjectOrg' : `mail.${key}.subject`), lines: tx(inOrg ? 'mail.activate.linesOrg' : `mail.${key}.lines`), button: tx(`mail.${key}.button`),
    };
    const fill = (s) => String(s ?? '').replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? (k === 'org' && org ? org.name : m));
    // Mail about one organisation goes out under its name (and its own domain, once verified).
    const sender = org ? orgMail.senderOf(org) : {};
    return sendMail({ to, subject: fill(t.subject), from: sender.from, replyTo: sender.replyTo, ...letter({
      heading: fill(tx(`mail.${key}.heading`)),
      greeting: vars.name ? tx('mail.greeting', { name: vars.name }) : tx('mail.greetingNoName'),
      lines: fill(t.lines).split('\n').map((l) => l.trim()).filter(Boolean),
      link, linkLabel: fill(t.button), org: org?.name ?? null, lang,
      pasteLink: tx('mail.pasteLink'), signoff: tx('mail.signoff'),
      footer: footer ?? (org ? tx('mail.sentFor', { org: org.name }) : tx('mail.sentByDashi')),
    }) });
  }
  /** A link to confirm an email address (two days). */
  function verifyLink(user, host = null) {
    const t = token();
    q("DELETE FROM password_tokens WHERE user_id = ? AND purpose = 'verify'").run(user.id);
    q('INSERT INTO password_tokens (token, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(digest(t), user.id, 'verify', Date.now() + 2 * 864e5, now());
    // The link opens on the org's own address when there is one, so activating signs them in right there.
    return urlFor(host ?? config.baseDomain, `/auth/verify?${new URLSearchParams({ token: t })}`);
  }

  /** Stripe's webhook: check the signature, handle each event once, set the org's plan. */
  async function stripeWebhook(req, res) {
    const raw = (await readBody(req, 1_000_000)).toString('utf8');
    if (!verifySignature(raw, req.headers['stripe-signature'], stripeKeys().webhookSecret)) throw new HttpError(400, 'Bad signature');
    const event = JSON.parse(raw);
    const fresh = q('INSERT OR IGNORE INTO stripe_events (id, type, at) VALUES (?, ?, ?)').run(String(event.id), String(event.type), now()).changes;
    if (!fresh) return json(res, 200, { ok: true, repeat: true });
    const settings = billing();
    const findOrg = ({ orgId, customerId }) => (orgId && orgById(orgId))
      || (customerId && q("SELECT * FROM orgs WHERE json_extract(billing, '$.customerId') = ?").get(customerId)) || null;
    const change = eventChange(event, { settings, findOrg });
    if (!change) return json(res, 200, { ok: true, ignored: true });
    const org = orgById(change.orgId);
    q('UPDATE stripe_events SET org_id = ? WHERE id = ?').run(org.id, String(event.id));
    await applyStripeChange(org, change, event);
    return json(res, 200, { ok: true });
  }
  /**
   * What a Stripe event changes, written down: the org's billing record, the billing log, its plan, and
   * an email to its admins when a payment failed. The webhook and the sync check's "Use Stripe's" both use it.
   */
  async function applyStripeChange(org, change, event, who = null) {
    q('UPDATE orgs SET billing = ? WHERE id = ?').run(JSON.stringify(change.billing), org.id);
    const amount = event.data?.object?.amount_paid ?? event.data?.object?.amount_total;
    if (event.type === 'invoice.paid' || event.type === 'checkout.session.completed') billingLog({ org, kind: 'payment', amountCents: Number.isFinite(amount) ? amount : null, currency: event.data?.object?.currency ?? null, note: event.type });
    if (change.notify?.kind === 'payment_failed') billingLog({ org, kind: 'payment_failed', amountCents: Math.round((change.notify.amount ?? 0) * 100), note: event.type });
    const why = who ? 'Stripe sync check' : `Stripe: ${event.type}`;
    if (/^customer\.subscription\./.test(event.type)) billingLog({ org, kind: 'subscription', to: change.billing?.status ?? null, note: who ? why : event.type, who });
    if (change.plan && change.plan !== org.plan) {
      billingLog({ org, kind: 'plan', from: org.plan, to: change.plan, note: why, who });
      q('UPDATE orgs SET plan = ? WHERE id = ?').run(change.plan, org.id);
      audit(who ? { user: who } : null, who ? 'Plan set from Stripe (sync check)' : 'Plan changed by a payment', org.name, { from: org.plan, to: change.plan, event: event.type });
      announce(org.id, 'org', null);
    }
    if (change.notify?.kind === 'payment_failed') {
      q('INSERT INTO requests (id, kind, org_id, data, created_at) VALUES (?, ?, ?, ?, ?)').run(newId('req'), 'payment_failed', org.id, JSON.stringify({ amount: change.notify.amount }), now());
      const admins = q("SELECT u.* FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.org_id = ? AND m.role = 'admin'").all(org.id);
      for (const u of admins) await sendTemplate('paymentFailed', u.email, { name: u.name, org: org.name, amount: change.notify.amount.toFixed(2) }, { link: change.notify.url ?? urlFor(hostOf(org), '/org.html#plan'), lang: langOfUser(u, org) });
    }
  }
  const domains = domainRoutes({ q, planOf: orgPlan, announce: (...x) => announce(...x), resolver: options.resolver, log: (entry) => billingLog(entry), ...(options.fetcher ? { fetcher: options.fetcher } : {}), ...(options.certs ? { certs: options.certs } : {}) });
  setInterval(() => domains.sweep().catch(() => {}), 3600_000).unref();
  /**
   * The monthly AI digest (rule cards): in the first week of a month, each org that uses AI rules gets
   * last month in brief, counts only, sent to its AI leads (or its admins when none are named). Once per month.
   */
  async function aiDigests(today = now().slice(0, 10)) {
    if (Number(today.slice(8, 10)) > 7) return 0;
    const month = lastMonth(today);
    const next = `${today.slice(0, 7)}-01`;
    let sent = 0;
    for (const org of q('SELECT * FROM orgs').all()) {
      if (q('SELECT 1 FROM ai_digests WHERE org_id = ? AND month = ?').get(org.id, month)) continue;
      const aiDoc = readDoc(org.id, 'ai');
      const policy = readDoc(org.id, 'plugin/ai-policy');
      if (!aiDoc && !policy) continue;
      const requests = q('SELECT findings FROM ai_requests WHERE org_id = ? AND at >= ? AND at < ?').all(org.id, `${month}-01`, next)
        .map((r) => { try { return { findings: JSON.parse(r.findings) }; } catch { return { findings: [] }; } });
      const d = digestOf({ policy, ai: aiDoc, requests, month, today });
      const orgDoc = readDoc(org.id, 'org');
      const leads = new Set(aiDoc?.settings?.leads ?? []);
      let people = q('SELECT u.email, u.name, u.lang, m.staff_id, m.role FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.org_id = ?').all(org.id)
        .filter((u) => u.email && leads.has(u.staff_id));
      if (!people.length) people = q("SELECT u.email, u.name, u.lang FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.org_id = ? AND m.role = 'admin'").all(org.id).filter((u) => u.email);
      for (const u of people) {
        try { await sendTemplate('aiDigest', u.email, { name: u.name || orgDoc?.staff?.[u.staff_id]?.name || '', org: org.name, month, digest: digestLines(d, { org: org.name }).join('\n') }, { link: urlFor(hostOf(org), '/ai.html#rules'), org, lang: langOfUser(u, org) }); } catch (err) { console.error('AI digest:', err.message); }
      }
      q('INSERT OR IGNORE INTO ai_digests (org_id, month, sent_at, sent_to) VALUES (?, ?, ?, ?)').run(org.id, month, now(), people.length);
      sent += people.length;
    }
    return sent;
  }
  setInterval(() => aiDigests().catch((err) => console.error('AI digest:', err.message)), 3600_000).unref();
  uploads.sweep();
  setInterval(uploads.sweep, 3600_000).unref();
  // Files still on disk (imports, the example orgs, anything a failed copy left) go up to the bucket: soon after start, then hourly.
  if (media.on) {
    setTimeout(settleMedia, 5000).unref();
    setInterval(settleMedia, 3600_000).unref();
  }

  /*
   * Sign-in attempts, to slow down guessing: 20 per address and 10 per
   * account every 15 minutes. The per-account limit stops one person being
   * targeted from many addresses.
   */
  const attempts = new Map();
  function bump(key, max) {
    const a = attempts.get(key) ?? { n: 0, until: Date.now() + 15 * 60_000 };
    if (a.until < Date.now()) { a.n = 0; a.until = Date.now() + 15 * 60_000; }
    a.n += 1;
    attempts.set(key, a);
    if (a.n > max) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
  }
  function throttle(req, email) {
    bump(`ip:${clientIp(req)}`, 20);
    if (email) bump(`email:${String(email).toLowerCase()}`, 10);
  }
  setInterval(() => { for (const [k, a] of attempts) if (a.until < Date.now()) attempts.delete(k); }, 15 * 60_000).unref();
  /* Expired sessions, handoffs and sign-in states, cleared hourly. */
  function clearExpired() {
    for (const t of ['sessions', 'handoffs', 'oauth_states', 'password_tokens']) q(`DELETE FROM ${t} WHERE expires_at < ?`).run(Date.now());
  }
  clearExpired();
  setInterval(clearExpired, 3600_000).unref();

  /* ---------------------------------------------------------------- routes */

  async function api(req, res, a, path, url) {
    const method = req.method;
    const mutating = method !== 'GET' && method !== 'HEAD';
    // Stripe tells us about payments here; its signature, not a header, proves it's Stripe.
    if (path === '/api/stripe/webhook' && method === 'POST') return stripeWebhook(req, res);
    // Pages on this platform add this header; other sites' forms can't.
    // cmi5 packages call Dashi's small LRS from their own sites, with a token instead of a cookie.
    if (xapi.open(path)) return xapi.handle(req, res, a, path, url);
    if (mutating && req.headers['x-toolbox'] !== '1') throw new HttpError(403, 'Missing x-toolbox header');
    const needOrg = () => { if (!a.org) throw new HttpError(404, 'No organisation at this address'); };
    const needSuper = () => { if (!a.isSuper) throw new HttpError(403, 'Platform admin only'); };

    if (path === '/api/session' && method === 'GET') {
      const { docs, modes } = a.org ? docsFor(a) : { docs: {}, modes: {} };
      return json(res, 200, {
        user: userJson(a.user),
        org: a.org && { id: a.org.id, slug: a.org.slug, name: a.org.name, plan: a.org.plan, status: a.org.status, ...orgLanguageJson(a.org.id) },
        role: a.role, staffId: a.staffId, member: a.member, canEdit: a.canEdit, canAdmin: a.canAdmin,
        canViewAs: a.member && (a.isSuper || config.devLogin),
        canEditHelp: a.isSuper,
        orgs: orgsFor(a.user),
        platformUrl: a.isSuper ? '/auth/root' : null,
        sessionTag: a.tag,
        versions: a.org && a.member ? docVersions(a.org.id) : {},
        docModes: modes,
        version: config.version,
        staging: config.staging,
        mail: !!config.mail.apiKey,
        needsCode: a.needsCode,
        banner: banner(),
        platformLanguages: platformLanguages(),
        idleMinutes: a.user ? idleMinutes() : 0,
        emailVerified: a.user ? !!a.user.email_verified_at : null,
        legalDue: a.user && !a.needsCode ? dueFor(legalDoc(), q('SELECT doc, version FROM legal_acceptances WHERE user_id = ?').all(a.user.id)) : [],
        limits: { uploadMb: a.org ? Math.min(config.maxUploadMb, orgPlan(a.org).limits.uploadMb ?? config.maxUploadMb) : config.maxUploadMb },
        plugins: registryView(registry(), { includeDrafts: !!a.isSuper }),
        docs,
      });
    }

    // Alpha 0.9 (i18n): a person's interface language, kept with their account (src/i18n/index.js setLanguage).
    if (path === '/api/me/language' && method === 'PUT') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      const { lang } = await readJson(req);
      if (lang !== null && !pickable(platformLanguages()).includes(lang)) throw new HttpError(400, languageOf(lang) ? 'That language isn’t switched on' : 'Unknown language');
      q('UPDATE users SET lang = ? WHERE id = ?').run(lang, a.user.id);
      return json(res, 200, { ok: true, lang });
    }

    if (path.startsWith('/api/tickets') && (await support.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/social/') && (await social.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/network') && (await network.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/national') && (await national.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/convene') && (await convene.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/lyceum') && (await lyceum.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/commons') && (await commons.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/badges') && (await badges.handle(req, res, a, path)) !== false) return;
    if ((path.startsWith('/api/xapi/') || path.startsWith('/api/cmi5/')) && (await xapi.handle(req, res, a, path, url)) !== false) return;
    if (path.startsWith('/api/lti/') && (await lti.api(req, res, a, path)) !== false) return;
    if (path === '/api/ai/rates' && (await rates.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/ai/') && (await ai.handle(req, res, a, path, url)) !== false) return;

    // Forgot your password: email a link. The answer is the same whether or not the email has an account.
    if (path === '/api/auth/reset/request' && method === 'POST') {
      const { email } = await readJson(req, 10_000);
      throttle(req, String(email ?? ''));
      const user = userByEmail(String(email ?? '').trim());
      if (user) {
        const link = passwordLink(user, 'reset', a.t.host && knownHost(a.t.host) ? a.t.host : config.baseDomain);
        await sendTemplate('reset', user.email, { name: user.name }, { link, lang: user.lang ?? currentLang() });
      }
      return json(res, 200, { ok: true, mail: !!config.mail.apiKey });
    }
    // Set a password from an emailed link (a reset or an invitation), then sign in.
    if (path === '/api/auth/reset' && method === 'POST') {
      const body = await readJson(req, 10_000);
      throttle(req);
      const row = q('SELECT * FROM password_tokens WHERE token = ?').get(digest(String(body?.token ?? '')));
      if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'That link has expired or was already used. Ask for a new one.');
      if (String(body?.password ?? '').length < 10) throw new HttpError(400, 'Choose a password of at least 10 characters');
      q('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(String(body.password)), row.user_id);
      q('DELETE FROM password_tokens WHERE user_id = ?').run(row.user_id);
      q('DELETE FROM sessions WHERE user_id = ?').run(row.user_id); // Signed out everywhere else.
      // The emailed link proves the address is theirs.
      q('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(now(), row.user_id);
      startSession(res, row.user_id, { req });
      return json(res, 200, { ok: true });
    }
    // An org admin (re)sends someone on the staff list an invitation.
    if (path === '/api/invite' && method === 'POST') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only the organisation’s admin can invite people');
      bump(`invite:${a.user.id}`, 30);
      const { staffId } = await readJson(req, 10_000);
      const s = readDoc(a.org.id, 'org')?.staff?.[staffId];
      if (!s?.email) throw new HttpError(400, 'Add their email to the staff list first');
      const user = userByEmail(s.email);
      if (!user) throw new HttpError(400, 'Save the staff list first');
      const sent = await invite(user, a.org, a.user);
      return json(res, sent.ok ? 200 : 502, sent.ok ? { ok: true, mail: !!config.mail.apiKey } : { error: `The email didn’t go: ${sent.error}` });
    }
    if (path === '/api/people/status' && method === 'GET') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Admins only');
      const rows = q('SELECT m.staff_id, u.last_sign_in, u.password_hash IS NOT NULL AS has_password FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ?').all(a.org.id);
      return json(res, 200, Object.fromEntries(rows.map((r) => [r.staff_id, { lastSignIn: r.last_sign_in, hasPassword: !!r.has_password }])));
    }

    /*
     * The asset graph's read-only API (0.2, experimental). An admin makes a
     * key in Asset Graph → Export and API; another tool then reads the graph
     * as linked data with it. Keys only read, only the graph, never restricted
     * assets, and only a hash of each is kept, so a lost key is revoked, not recovered.
     */
    if (path === '/api/graph/export' && method === 'GET') {
      needOrg();
      const given = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || String(req.headers['x-api-key'] ?? '') || url.searchParams.get('key') || '';
      const key = given && q('SELECT * FROM api_keys WHERE hash = ? AND org_id = ? AND revoked_at IS NULL').get(digest(given), a.org.id);
      if (!key && !a.member) throw new HttpError(401, 'An API key is needed: an admin makes one in Asset Graph → Export and API');
      const all = readDocs(a.org.id);
      const plugins = accessPlugins();
      if (!orgHas(plugins, all.org, 'graph')) throw new HttpError(404, 'The asset graph is switched off for this organisation');
      const use = new Set(plugins.filter((p) => orgHas(plugins, all.org, p.id)).map((p) => p.id));
      const fmt = GRAPH_EXPORTS[url.searchParams.get('format') ?? 'turtle'];
      if (!fmt) throw new HttpError(400, 'format is turtle, jsonld or ntriples');
      if (key) q('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), key.id);
      const g = buildGraph(all, all.graph ?? undefined, { plugins: use, restricted: false });
      return send(res, 200, fmt.make(g, { base: urlFor(hostOf(a.org), '/id/') }), { 'content-type': `${fmt.type}; charset=utf-8`, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    }
    if (path === '/api/graph/keys' && method === 'GET') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Admins only');
      const rows = q('SELECT id, name, prefix, scope, created_at, created_by, last_used_at, revoked_at FROM api_keys WHERE org_id = ? ORDER BY created_at DESC').all(a.org.id);
      return json(res, 200, rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, scope: r.scope, createdAt: r.created_at, createdBy: r.created_by, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at })));
    }
    if (path === '/api/graph/keys' && method === 'POST') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only an admin makes API keys');
      const body = await readJson(req);
      const name = String(body?.name ?? '').trim().slice(0, 80) || 'API key';
      const secret = `dk_${randomBytes(24).toString('base64url')}`;
      const id = newId('key');
      q('INSERT INTO api_keys (id, org_id, name, hash, prefix, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, a.org.id, name, digest(secret), secret.slice(0, 9), now(), a.user?.email ?? null);
      // The key itself is shown this once.
      return json(res, 201, { id, name, prefix: secret.slice(0, 9), key: secret });
    }
    let mk;
    if ((mk = path.match(/^\/api\/graph\/keys\/([\w-]+)$/)) && method === 'DELETE') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only an admin revokes API keys');
      q('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND org_id = ? AND revoked_at IS NULL').run(now(), mk[1], a.org.id);
      return json(res, 200, { ok: true });
    }

    let m;
    if ((m = path.match(/^\/api\/docs\/(.+)$/))) {
      needOrg();
      const name = decodeURIComponent(m[1]);
      if (!DOC_NAME.test(name)) throw new HttpError(400, 'Bad document name');
      if (method === 'GET') {
        const full = modeOf(a, name) !== 'public';
        const doc = full ? readDoc(a.org.id, name) : publicDocs(readDocs(a.org.id), today())[name];
        if (doc && full) res.setHeader('x-doc-version', String(docVersion(a.org.id, name)));
        return doc ? json(res, 200, doc) : json(res, 404, { error: 'No such document' });
      }
      if (method === 'PUT') {
        if (!a.canEdit) throw new HttpError(403, 'You can’t change this');
        // The plugin that owns this document must be one this person can use (Organisation → Plugins).
        if (name !== 'org' && modeOf(a, name) !== 'write') throw new HttpError(403, 'This belongs to a plugin that isn’t switched on for you.');
        let doc = await readJson(req, config.maxJsonMb * 1048576);
        if (!doc || typeof doc !== 'object') throw new HttpError(400, 'Not a document');
        // A live session holds this map: its changes go through the session, not a whole-map save.
        if (live.isLive(a.org.id, name)) return json(res, 409, { error: 'This map is in a live session now. Reload to join it; your last change wasn’t saved.', conflict: true, live: true });
        // Someone else saved since this page loaded it: say so rather than overwrite their work.
        const base = req.headers['x-doc-version'];
        const current = docVersion(a.org.id, name);
        if (base != null && base !== '' && Number(base) !== current) {
          return json(res, 409, { error: 'Someone else saved changes here while you were working. Reload to see them; your last change wasn’t saved.', conflict: true, version: current });
        }
        // Staff who aren't the admin can still change their own profile (My page), and nothing else in the org document.
        if (name === 'org' && !a.canAdmin) {
          doc = ownProfileOnly(readDoc(a.org.id, 'org'), doc, a.staffId);
          if (!doc) throw new HttpError(403, 'You can’t change this');
        }
        // The plan: nothing new past its limits (what's already there can stay).
        const why = overLimit(orgPlan(a.org), name, readDoc(a.org.id, name), doc);
        if (why) throw new HttpError(403, why);
        if (name === 'org') {
          doc.id = a.org.id;
          migrateOrg(doc);
          const before = new Set(q('SELECT user_id FROM memberships WHERE org_id = ?').all(a.org.id).map((r) => r.user_id));
          syncStaff(a.org.id, doc);
          // Someone new on the staff list gets an invitation (an admin's change, not someone editing their own profile).
          if (a.canAdmin) {
            for (const r of q('SELECT user_id FROM memberships WHERE org_id = ?').all(a.org.id)) {
              if (before.has(r.user_id)) continue;
              const u = userById(r.user_id);
              if (u && !u.is_super) invite(u, a.org, a.user);
            }
          }
          if (doc.name && doc.name !== a.org.name) q('UPDATE orgs SET name = ? WHERE id = ?').run(String(doc.name).slice(0, 200), a.org.id);
        }
        const learnBefore = name === 'learn' ? readDoc(a.org.id, 'learn') : null;
        const version = writeDoc(a.org.id, name, doc, a.user.id);
        announce(a.org.id, name, a.tag);
        // New lines in Learn's log go to the org's LRS, if it linked one.
        if (name === 'learn') xapi.learnSaved(a.org.id, learnBefore, doc);
        return json(res, 200, { ok: true, version });
      }
    }

    /* A visitor answers a feedback form (Data Workbench → Feedback forms). Anyone may answer a
       public form on a site that isn't private; members may answer any form. Answers append to
       the org's "feedback" document, which visitors never read. */
    if (path === '/api/feedback' && method === 'POST') {
      needOrg();
      bump(`feedback:${clientIp(req)}`, 30);
      const body = await readJson(req, 20_000);
      if (body?.website) throw new HttpError(400, 'Something went wrong');
      const all = readDocs(a.org.id);
      const form = all.dashboards?.forms?.[String(body?.formId ?? '')];
      const site = form && all.org?.sites?.[form.siteId];
      const open = form && site && (a.member || (form.visibility === 'public' && site.visibility !== 'private'));
      if (!open) throw new HttpError(404, 'No such form');
      const r = cleanResponse(form, body?.answers, { siteId: form.siteId, at: new Date().toISOString() });
      if (!r) throw new HttpError(400, 'Nothing to send');
      const fb = migrateFeedback(readDoc(a.org.id, 'feedback'));
      fb.responses[r.id] = r;
      // Keep the document a sensible size: the newest two thousand answers.
      const ids = Object.keys(fb.responses);
      if (ids.length > 2000) for (const id of ids.slice(0, ids.length - 2000)) delete fb.responses[id];
      writeDoc(a.org.id, 'feedback', fb, a.user?.id ?? null);
      announce(a.org.id, 'feedback', a.tag);
      return json(res, 201, { ok: true });
    }

    // The org's plan and how much of it is used (Organisation → Plan).
    if (path === '/api/plan' && method === 'GET') {
      needOrg();
      if (!a.member) throw new HttpError(403, 'Members only');
      return json(res, 200, { plan: orgPlan(a.org), usage: { ...usageOf(readDocs(a.org.id)), storageMb: Math.round(storageUsed(a.org.id) / 1048576) }, plans: allPlans(planOverrides()) });
    }

    if (path === '/api/events' && method === 'GET') {
      needOrg();
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 5000\n\n');
      const l = { res, member: a.member };
      if (!listeners.has(a.org.id)) listeners.set(a.org.id, new Set());
      listeners.get(a.org.id).add(l);
      const beat = setInterval(() => res.write(': still here\n\n'), 25_000);
      req.on('close', () => { clearInterval(beat); listeners.get(a.org.id)?.delete(l); });
      return;
    }

    /* Organisation → Domain: the org's Dashi address (subdomain). The admin checks one as they type, then moves. */
    if (path === '/api/domains/address' && method === 'GET') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only the organisation’s admin changes its address');
      const slug = String(url.searchParams.get('slug') ?? '').trim().toLowerCase();
      const why = slugProblem(slug, a.org.id);
      return json(res, 200, { slug, ok: !why, why, current: a.org.slug, host: slug && !why ? orgHost(slug) : null, base: config.baseDomain });
    }
    if (path === '/api/domains/address' && method === 'POST') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only the organisation’s admin changes its address');
      const out = changeSlug(a.org, (await readJson(req, 2000))?.slug);
      audit(a, 'org.address', a.org.id, { from: a.org.slug, to: out.slug }, req);
      return json(res, 200, out);
    }
    if (path.startsWith('/api/domains') && (await domains.handle(req, res, a, path)) !== false) return;
    if (path.startsWith('/api/live/')) {
      needOrg();
      if ((await live.handle(req, res, a, path)) !== false) return;
    }
    if (path.startsWith('/api/uploads')) {
      needOrg();
      if ((await uploads.handle(req, res, a, path)) !== false) return;
    }
    if (path === '/api/media' && method === 'POST') {
      needOrg();
      if (!a.canEdit) throw new HttpError(403, 'You can’t upload here');
      const type = String(req.headers['content-type'] ?? '').split(';')[0];
      const filename = decodeURIComponent(String(req.headers['x-filename'] ?? 'upload')).replace(/[^\w.\- ]+/g, '_').slice(0, 120);
      if (!/^audio\/(mpeg|mp3|wav|x-wav|wave|vnd\.wave)$/.test(type) && !/\.(mp3|wav)$/i.test(filename)) throw new HttpError(415, 'Upload an .mp3 or .wav file');
      // The org's storage cap, checked before and while the file arrives (it may come without a length).
      const room = (orgPlan(a.org).limits.storageMb ?? config.orgStorageMb) * 1048576 - storageUsed(a.org.id);
      const full = () => new HttpError(507, 'Your organisation’s storage is full. Remove old files or ask about a larger plan.');
      if ((Number(req.headers['content-length']) || 0) > room) throw full();
      const id = newId('media');
      const dir = join(config.dataDir, 'media', a.org.id);
      mkdirSync(dir, { recursive: true });
      const tmp = join(dir, `${id}.part`);
      let size = 0;
      const limit = config.maxUploadMb * 1048576;
      const counter = new Transform({ transform(chunk, _e, cb) { size += chunk.length; cb(size > limit ? new HttpError(413, 'Too large') : size > room ? full() : null, chunk); } });
      try {
        await pipeline(req, counter, createWriteStream(tmp));
      } catch (err) {
        try { unlinkSync(tmp); } catch { /* already gone */ }
        throw err instanceof HttpError ? err : new HttpError(400, 'The upload stopped');
      }
      renameSync(tmp, join(dir, id));
      const mimetype = /\.wav$/i.test(filename) || /wav/.test(type) ? 'audio/wav' : 'audio/mpeg';
      q('INSERT INTO media (id, org_id, filename, mimetype, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, a.org.id, filename, mimetype, size, now(), a.user.id);
      settleMedia();
      return json(res, 201, { id, size, mimetype });
    }
    if ((m = path.match(/^\/api\/media\/([\w-]+)$/)) && method === 'DELETE') {
      needOrg();
      if (!a.canEdit) throw new HttpError(403, 'You can’t delete this');
      const row = q('SELECT * FROM media WHERE id = ? AND org_id = ?').get(m[1], a.org.id);
      if (row) {
        q('DELETE FROM media WHERE id = ?').run(row.id);
        await media.remove(row);
      }
      return json(res, 200, { ok: true });
    }

    if (path === '/api/view-as' && method === 'POST') {
      needOrg();
      if (!a.s || !a.member || !(a.isSuper || config.devLogin)) throw new HttpError(403, 'Only the platform admin can view as someone else');
      const { staffId } = await readJson(req, 10_000);
      const org = readDoc(a.org.id, 'org');
      if (staffId && !org?.staff?.[staffId]) throw new HttpError(400, 'No such person');
      const viewAs = { ...a.s.viewAs, [a.org.id]: staffId || undefined };
      q('UPDATE sessions SET view_as = ? WHERE id = ?').run(JSON.stringify(viewAs), a.s.id);
      return json(res, 200, { ok: true });
    }

    /* The help library: everyone reads it; the platform admin edits it. */
    // The tip harvester's library and review queue (Rhizome): platform-wide; only the platform admin reviews.
    if (path === '/api/tips') {
      if (method === 'GET') {
        const row = q("SELECT json FROM platform_docs WHERE name = 'tips'").get();
        const doc = row ? JSON.parse(row.json) : null;
        // Everyone sees the approved public tips; the queue and private tips are the reviewer's.
        if (doc && !a.isSuper) return json(res, 200, { ...doc, queue: [], rejected: [], approved: (doc.approved ?? []).filter((t) => t.visibility !== 'private') });
        return json(res, 200, doc);
      }
      if (method === 'PUT') {
        needSuper();
        const doc = await readJson(req, config.maxJsonMb * 1048576);
        if (!Array.isArray(doc?.queue) || !Array.isArray(doc?.approved)) throw new HttpError(400, 'Not a tips library');
        q(`INSERT INTO platform_docs (name, json, updated_at, updated_by) VALUES ('tips', ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(JSON.stringify(doc), now(), a.user.id);
        return json(res, 200, { ok: true });
      }
    }
    if (path === '/api/help') {
      if (method === 'GET') {
        const row = q("SELECT json FROM platform_docs WHERE name = 'help'").get();
        // Null until the platform admin first edits it: the app then shows its built-in library.
        return json(res, 200, row ? JSON.parse(row.json) : null);
      }
      if (method === 'PUT') {
        needSuper();
        const doc = await readJson(req, config.maxJsonMb * 1048576);
        if (!Array.isArray(doc?.sections)) throw new HttpError(400, 'Not a help library');
        q(`INSERT INTO platform_docs (name, json, updated_at, updated_by) VALUES ('help', ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(JSON.stringify(doc), now(), a.user.id);
        return json(res, 200, { ok: true });
      }
    }

    /* Signing in. */
    /* Dashi's own public site: plans, prices and its words; sign-up; messages. */
    const platformDoc = (name) => JSON.parse(q('SELECT json FROM platform_docs WHERE name = ?').get(name)?.json ?? 'null');
    const savePlatformDoc = (name, doc) => q(`INSERT INTO platform_docs (name, json, updated_at, updated_by) VALUES (?, ?, ?, ?)
      ON CONFLICT (name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(name, JSON.stringify(doc), now(), a.user?.id ?? null);
    const request = (kind, { orgId = null, email = null, name = null, data = {} } = {}) => {
      const id = newId('req');
      q('INSERT INTO requests (id, kind, org_id, email, name, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, kind, orgId, email, name, JSON.stringify(data), now());
      return id;
    };
    if (path === '/api/platform' && method === 'GET') {
      return json(res, 200, { plans: allPlans(planOverrides()), site: siteContent(platformDoc('site'), currentLang()), signup: config.openSignup, baseDomain: config.baseDomain, tax: { label: billing().taxLabel, rate: billing().taxRate }, banner: banner() });
    }
    if (path === '/api/signup' && method === 'POST') {
      if (!a.t.root) throw new HttpError(404, 'Sign up on the platform’s own site');
      if (!config.openSignup) throw new HttpError(403, 'Sign-up is closed for now. Write to us instead.');
      bump(`signup:${clientIp(req)}`, 5);
      const body = await readJson(req, 10_000);
      if (body?.website) throw new HttpError(400, 'Something went wrong'); // a field only robots fill in
      const orgName = String(body?.orgName ?? '').trim().slice(0, 120);
      const email = String(body?.email ?? '').trim().toLowerCase();
      const name = String(body?.name ?? '').trim().slice(0, 120);
      const plan = PLAN_IDS.includes(body?.plan) ? body.plan : 'free';
      if (!orgName) throw new HttpError(400, 'What is your organisation called?');
      let user = a.user;
      if (!user) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Give an email address you can sign in with');
        if (userByEmail(email)) throw new HttpError(409, 'There’s already an account with that email. Sign in first, then add your organisation.');
        if (String(body?.password ?? '').length < 10) throw new HttpError(400, 'Choose a password of at least 10 characters');
      }
      if (!body?.accept) throw new HttpError(400, 'Please read and accept the terms of service and privacy policy');
      const org = createOrg({ slug: body?.slug, name: orgName, plan: 'free', admin: { email: user?.email ?? email, name: user?.name ?? name } });
      user ??= userByEmail(email);
      if (!a.user) {
        q('UPDATE users SET password_hash = ?, name = ?, email_verified_at = NULL WHERE id = ?').run(await hashPassword(String(body.password)), name || user.name, user.id);
        startSession(res, user.id, { req });
        await sendTemplate('verify', user.email, { name: name || user.name }, { link: verifyLink(user, a.t.host && knownHost(a.t.host) ? a.t.host : null), lang: currentLang() });
      }
      // A record of which terms and privacy policy they accepted.
      const legal = legalDoc();
      for (const k of LEGAL_KINDS.filter((x) => x.accept)) {
        q('INSERT OR IGNORE INTO legal_acceptances (user_id, doc, version, at, ip) VALUES (?, ?, ?, ?, ?)').run(user.id, k.id, currentVersion(legal, k.id).v, now(), clientIp(req));
      }
      // The grassroots rate is self-declared; it rides on the org's billing record.
      if (body?.grassroots) q('UPDATE orgs SET billing = ? WHERE id = ?').run(JSON.stringify({ grassroots: { declared: true, at: now(), by: user.email } }), org.id);
      request('signup', { orgId: org.id, email: user.email, name: user.name, data: { plan, grassroots: !!body?.grassroots, note: String(body?.note ?? '').slice(0, 2000) } });
      return json(res, 201, { org: { id: org.id, name: org.name, url: urlFor(hostOf(org), '/') }, plan, open: `/auth/switch?org=${encodeURIComponent(org.id)}&next=/` });
    }
    if (path === '/api/contact' && method === 'POST') {
      bump(`contact:${clientIp(req)}`, 10);
      const body = await readJson(req, 20_000);
      if (body?.website) throw new HttpError(400, 'Something went wrong');
      const message = String(body?.message ?? '').trim().slice(0, 5000);
      if (!message || !/@/.test(body?.email ?? '')) throw new HttpError(400, 'Add your email and a message');
      request('contact', { email: String(body.email).slice(0, 200), name: String(body?.name ?? '').slice(0, 200), data: { org: String(body?.org ?? '').slice(0, 200), message, plan: body?.plan ?? null } });
      return json(res, 201, { ok: true });
    }
    if (path === '/api/plan/request' && method === 'POST') {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only the organisation’s admin can change its plan');
      const body = await readJson(req, 10_000);
      if (!PLAN_IDS.includes(body?.plan)) throw new HttpError(400, 'Which plan?');
      request('upgrade', { orgId: a.org.id, email: a.user.email, name: a.user.name, data: { from: a.org.plan, plan: body.plan, note: String(body?.note ?? '').slice(0, 2000) } });
      return json(res, 201, { ok: true });
    }

    /* Openly licensed pictures for plan documents and pages, from Openverse. Members only. */
    if (path === '/api/images' && method === 'GET') {
      if (!a.member) throw new HttpError(403, 'Members only');
      const term = String(url.searchParams.get('q') ?? '').trim().slice(0, 100);
      if (!term) return json(res, 200, { results: [] });
      bump(`images:${a.user.id}`, 150);
      let data;
      try {
        const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(term)}&page_size=18&mature=false`, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Dashi (https://dashi.app)' } });
        if (!r.ok) throw new Error(String(r.status));
        data = await r.json();
      } catch {
        throw new HttpError(502, 'The open picture library couldn’t be reached just now');
      }
      const results = (data.results ?? []).filter((x) => /^https:/.test(x.url ?? '')).map((x) => ({
        url: x.url, thumbnail: /^https:/.test(x.thumbnail ?? '') ? x.thumbnail : null, title: String(x.title ?? '').slice(0, 200),
        creator: String(x.creator ?? '').slice(0, 120), license: `${String(x.license ?? '').toUpperCase()} ${x.license_version ?? ''}`.trim(), source: x.foreign_landing_url ?? null,
      }));
      return json(res, 200, { results });
    }
    if (path === '/api/auth/options' && method === 'GET') {
      const dev = config.devLogin
        ? q('SELECT id, email, name, is_super FROM users ORDER BY is_super DESC, name').all().map((u) => ({
            ...userJson(u),
            orgs: q('SELECT o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.name').all(u.id).map((r) => `${r.name} (${r.role})`),
            memberships: q('SELECT o.id AS orgId, o.name AS org, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.name').all(u.id),
          }))
        : null;
      // Sign-in with other accounts comes with Basic and up; the platform's own site always has it.
      const social = !a.org || orgPlan(a.org).features.socialLogin;
      const providers = social ? Object.values(config.providers).map((x) => ({ id: x.id, label: x.label })) : [];
      return json(res, 200, { providers, google: social && !!config.providers.google, password: true, dev, org: a.org && { id: a.org.id, name: a.org.name } });
    }
    if (path === '/api/auth/password' && method === 'POST') {
      const { email, password } = await readJson(req, 10_000);
      throttle(req, email);
      const user = email && userByEmail(email);
      if (!user || !(await checkPassword(String(password ?? ''), user.password_hash))) throw new HttpError(401, 'That email and password don’t match.');
      // Every account is activated from its email before it signs in with a password (platform admins excepted,
      // so a server set up from SUPER_ADMIN_* secrets can't lock its own admin out).
      if (!user.email_verified_at && !user.is_super) {
        const fresh = !q("SELECT 1 FROM password_tokens WHERE user_id = ? AND purpose = 'verify' AND created_at > ?").get(user.id, now().replace(/T.*/, ''));
        if (fresh) await sendTemplate('verify', user.email, { name: user.name }, { link: verifyLink(user, a.org ? hostOf(a.org) : null), org: a.org, lang: user.lang ?? currentLang() });
        return json(res, 403, { error: fresh ? 'Activate your account first. We’ve sent the link again to your email.' : 'Activate your account first. The link is in your email.', needsActivation: true, mail: mailEnabled() });
      }
      startSession(res, user.id, { req });
      // Two-step sign-in: the session waits for a code from their app (POST /api/auth/code).
      if (user.totp_on) return json(res, 200, { ok: true, needCode: true });
      if (user.is_super) audit({ user }, 'Platform admin signed in', null, {}, req);
      return json(res, 200, { ok: true });
    }
    /*
     * First sign-in for an account someone made for you (an admin put your email on the staff list):
     * give your name and choose a password, then activate from the email. The answer is the same whether
     * or not there is such an account, so no one can test which emails have one.
     */
    if (path === '/api/auth/activate' && method === 'POST') {
      const body = await readJson(req, 10_000);
      const email = String(body?.email ?? '').trim().toLowerCase();
      throttle(req, email);
      const name = String(body?.name ?? '').trim().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'That email doesn’t look right');
      if (!name) throw new HttpError(400, 'Give your name');
      if (String(body?.password ?? '').length < 10) throw new HttpError(400, 'Choose a password of at least 10 characters');
      const user = userByEmail(email);
      // Only an account that is still waiting (no password yet) takes this path; here, in this org when there is one.
      const waiting = user && !user.password_hash && !user.is_super && (!a.org || membership(user.id, a.org.id));
      if (waiting) {
        q('UPDATE users SET password_hash = ?, name = ?, email_verified_at = NULL, lang = COALESCE(lang, ?) WHERE id = ?').run(await hashPassword(String(body.password)), name, currentLang() === 'en' ? null : currentLang(), user.id);
        // Their name on the staff list too, if the admin left it blank or wrote it differently.
        if (a.org) {
          const doc = readDoc(a.org.id, 'org');
          const sid = membership(user.id, a.org.id)?.staff_id;
          if (doc?.staff?.[sid] && !doc.staff[sid].name) { doc.staff[sid].name = name; writeDoc(a.org.id, 'org', doc); }
        }
        await sendTemplate('verify', user.email, { name }, { link: verifyLink(user, a.org ? hostOf(a.org) : null), org: a.org, lang: currentLang() });
      }
      return json(res, 200, { ok: true, mail: mailEnabled() });
    }
    // The second step: a six-digit code from an authenticator app.
    if (path === '/api/auth/code' && method === 'POST') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      if (!a.needsCode) return json(res, 200, { ok: true });
      bump(`code:${a.user.id}`, 8);
      const { code } = await readJson(req, 1000);
      const step = checkCode(a.user.totp_secret, code, { after: a.user.totp_step });
      if (step == null) { audit(a, 'Wrong two-step code', null, {}, req); throw new HttpError(401, 'That code didn’t work. Use the newest one in your app.'); }
      q('UPDATE users SET totp_step = ? WHERE id = ?').run(step, a.user.id);
      q('UPDATE sessions SET two_step = 1 WHERE id = ?').run(a.s.id);
      audit(a, 'Platform admin signed in with two-step', null, {}, req);
      return json(res, 200, { ok: true });
    }
    /* Two-step sign-in for platform admins: set it up, switch it on, switch it off. */
    if (path.startsWith('/api/auth/two-step')) {
      if (!a.user?.is_super || a.needsCode) throw new HttpError(403, 'Platform admins only');
      if (path === '/api/auth/two-step' && method === 'GET') {
        return json(res, 200, { on: !!a.user.totp_on, required: config.adminTwoStep });
      }
      if (path === '/api/auth/two-step/setup' && method === 'POST') {
        if (a.user.totp_on) throw new HttpError(409, 'Two-step sign-in is already on');
        const secret = newSecret();
        q('UPDATE users SET totp_secret = ?, totp_on = 0 WHERE id = ?').run(secret, a.user.id);
        return json(res, 200, { secret, url: otpauthUrl(secret, a.user.email) });
      }
      if (path === '/api/auth/two-step/enable' && method === 'POST') {
        bump(`code:${a.user.id}`, 8);
        const { code } = await readJson(req, 1000);
        const step = checkCode(a.user.totp_secret, code);
        if (step == null) throw new HttpError(400, 'That code didn’t match. Check your phone’s clock is right, and use the newest code.');
        q('UPDATE users SET totp_on = 1, totp_step = ? WHERE id = ?').run(step, a.user.id);
        q('UPDATE sessions SET two_step = 1 WHERE id = ?').run(a.s.id);
        audit(a, 'Two-step sign-in switched on', a.user.email, {}, req);
        return json(res, 200, { on: true });
      }
      if (path === '/api/auth/two-step/disable' && method === 'POST') {
        if (config.adminTwoStep) throw new HttpError(403, 'Two-step sign-in is required for platform admins on this server (ADMIN_TWO_STEP).');
        const { code } = await readJson(req, 1000);
        if (checkCode(a.user.totp_secret, code) == null) throw new HttpError(400, 'Type a current code from your app to switch it off');
        q('UPDATE users SET totp_on = 0, totp_secret = NULL WHERE id = ?').run(a.user.id);
        audit(a, 'Two-step sign-in switched off', a.user.email, {}, req);
        return json(res, 200, { on: false });
      }
    }
    // Send the email-checking link again.
    if (path === '/api/auth/verify' && method === 'POST') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      bump(`verify:${a.user.id}`, 5);
      if (!a.user.email_verified_at) await sendTemplate('verify', a.user.email, { name: a.user.name }, { link: verifyLink(a.user, a.org ? hostOf(a.org) : null), org: a.org, lang: a.user.lang ?? currentLang() });
      return json(res, 200, { ok: true, mail: mailEnabled() });
    }
    // Every signed-in person: where they're signed in, and signing out everywhere else.
    if (path === '/api/auth/sessions' && method === 'GET') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      return json(res, 200, q('SELECT id, created_at, ip, agent, two_step FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC').all(a.user.id, Date.now())
        .map((x) => ({ ...x, id: x.id.slice(0, 12), current: x.id === a.s.id })));
    }
    if (path === '/api/auth/sessions/others' && method === 'POST') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      const n = q('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(a.user.id, a.s.id).changes;
      audit(a, 'Signed out everywhere else', a.user.email, { sessions: n }, req);
      return json(res, 200, { ok: true, signedOut: n });
    }

    /* The legal pages: anyone reads them; signed-in people accept the current terms. */
    if (path === '/api/legal' && method === 'GET') {
      const stored = legalDoc();
      return json(res, 200, { company: { ...COMPANY_DEFAULTS, ...(stored.company ?? {}) }, docs: LEGAL_KINDS.map((k) => { const c = currentVersion(stored, k.id); return { ...k, v: c.v, at: c.at }; }) });
    }
    if ((m = path.match(/^\/api\/legal\/(\w+)$/)) && method === 'GET') {
      const kind = LEGAL_KINDS.find((k) => k.id === m[1]);
      if (!kind) throw new HttpError(404, 'No such page');
      const stored = legalDoc();
      const all = versionsOf(stored, kind.id);
      const want = Number(url.searchParams.get('v')) || all.at(-1).v;
      const ver = all.find((x) => x.v === want) ?? all.at(-1);
      const updated = ver.at ? new Date(ver.at).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
      return json(res, 200, { ...kind, v: ver.v, at: ver.at, latest: all.at(-1).v, versions: all.map((x) => ({ v: x.v, at: x.at, note: x.note })), body: fillLegal(ver.body, stored.company, updated) });
    }
    if (path === '/api/legal/accept' && method === 'POST') {
      if (!a.user) throw new HttpError(401, 'Sign in first');
      const stored = legalDoc();
      for (const k of LEGAL_KINDS.filter((x) => x.accept)) {
        q('INSERT OR IGNORE INTO legal_acceptances (user_id, doc, version, at, ip) VALUES (?, ?, ?, ?, ?)').run(a.user.id, k.id, currentVersion(stored, k.id).v, now(), clientIp(req));
      }
      return json(res, 200, { ok: true });
    }

    /* Paying for a plan: the org's admin goes to Stripe's checkout, or its billing portal. */
    if (path.startsWith('/api/billing')) {
      needOrg();
      if (!a.canAdmin) throw new HttpError(403, 'Only the organisation’s admin can see its billing');
      const settings = billing();
      const own = JSON.parse(a.org.billing || '{}');
      const online = stripeReady(stripeKeys().secretKey) && settings.checkoutOn;
      if (path === '/api/billing' && method === 'GET') {
        const prices = Object.fromEntries(Object.entries(settings.prices).map(([plan, p]) => [plan, { month: !!p?.month, year: !!p?.year }]));
        return json(res, 200, { online, prices, taxLabel: settings.taxLabel, taxRate: settings.taxRate, trialDays: own.hadTrial ? 0 : settings.trialDays,
          grassroots: { ...GRASSROOTS, declared: !!own.grassroots?.declared, declaredAt: own.grassroots?.at ?? null, online: !!settings.grassrootsCoupon },
          alpha: own.alphaSupporter ? { ...ALPHA_SUPPORTER, online: !!settings.alphaCoupon } : null,
          billing: { status: own.status ?? null, plan: own.plan ?? null, interval: own.interval ?? null, periodEnd: own.periodEnd ?? null, trialEnd: own.trialEnd ?? null, cancelAtPeriodEnd: !!own.cancelAtPeriodEnd, comp: !!own.comp, failedAt: own.failedAt ?? null, lastInvoice: own.lastInvoice ?? null, portal: !!own.customerId } });
      }
      // The grassroots rate is self-declared: a tick that says the budget is under the line.
      if (path === '/api/billing/grassroots' && method === 'PUT') {
        const { declared } = await readJson(req, 1000);
        const next = { ...own, grassroots: { declared: !!declared, at: now(), by: a.user.email } };
        q('UPDATE orgs SET billing = ? WHERE id = ?').run(JSON.stringify(next), a.org.id);
        return json(res, 200, { declared: !!declared });
      }
      if (!online) throw new HttpError(409, 'Paying online isn’t switched on yet. Ask for the plan instead.');
      const returnUrl = urlFor(hostOf(a.org), '/org.html#plan');
      if (path === '/api/billing/checkout' && method === 'POST') {
        bump(`checkout:${a.org.id}`, 20);
        const { plan, interval, currency } = await readJson(req, 1000);
        if (!['month', 'year'].includes(interval)) throw new HttpError(400, 'Monthly or yearly?');
        let params;
        try { params = checkoutParams({ settings, org: a.org, billing: own, user: a.user, plan, interval, returnUrl, currency: currency === 'usd' ? 'usd' : 'cad', grassrootsPlans: GRASSROOTS.plans }); } catch (err) { throw new HttpError(400, err.message); }
        try {
          const session = await callStripe('checkout/sessions', params, { version: CHECKOUT_VERSION });
          return json(res, 200, { url: session.url });
        } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
      }
      if (path === '/api/billing/portal' && method === 'POST') {
        if (!own.customerId) throw new HttpError(409, 'There’s no billing account yet');
        try {
          const session = await callStripe('billing_portal/sessions', { customer: own.customerId, return_url: returnUrl });
          return json(res, 200, { url: session.url });
        } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
      }
    }
    if (path === '/api/auth/dev' && method === 'POST') {
      if (!config.devLogin) throw new HttpError(404, 'Not here');
      const { userId } = await readJson(req, 10_000);
      const user = userById(userId);
      if (!user) throw new HttpError(404, 'No such user');
      startSession(res, user.id, { req, twoStep: true });
      return json(res, 200, { ok: true });
    }
    // The page says someone is still here (typing, reading) when nothing else has reached the server lately.
    if (path === '/api/auth/ping' && method === 'POST') {
      if (!a.user) throw new HttpError(401, 'Signed out');
      return json(res, 200, { ok: true, idleMinutes: idleMinutes() });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      if (a.s) q('DELETE FROM sessions WHERE id = ?').run(a.s.id);
      res.setHeader('set-cookie', cookie(COOKIE, '', { maxAge: 0, secure: config.https }));
      return json(res, 200, { ok: true });
    }

    /* The platform admin's console. */
    if (path.startsWith('/api/admin/')) {
      needSuper();
      // On a live server, platform admins switch on two-step sign-in before anything else.
      if (config.adminTwoStep && !a.user.totp_on && !['/api/admin/health'].includes(path)) throw new HttpError(403, 'Switch on two-step sign-in first: Platform admin → Security.');
      if (path === '/api/admin/social-apps' && (await social.admin(req, res, a, path)) !== false) return;
      if (path.startsWith('/api/admin/ai/rates') && (await rates.admin(req, res, a, path)) !== false) return;
      if ((path === '/api/admin/ai' || /^\/api\/admin\/orgs\/[\w-]+\/ai$/.test(path)) && (await ai.admin(req, res, a, path)) !== false) return;
      if (path.startsWith('/api/admin/commons') && (await commons.handle(req, res, a, path)) !== false) return;
      if (/^\/api\/admin\/orgs\/[\w-]+\/mail(\/|$)/.test(path) && (await orgMail.handle(req, res, a, path)) !== false) return;
      if ((/^\/api\/admin\/orgs\/[\w-]+\/(record|profile|notes)(\/|$)/.test(path) || path === '/api/admin/billing-log') && (await clients.handle(req, res, a, path, url)) !== false) return;
      if (path === '/api/admin/orgs' && method === 'GET') {
        const all = q('SELECT o.*, (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id) AS members FROM orgs o ORDER BY o.name').all();
        // Which network each org sits in, so the home page can fold linked orgs into one group.
        const nets = networksOf(all, liveLinks(q));
        return json(res, 200, all.map((o) => orgSummary(o, nets)));
      }
      if (path === '/api/admin/orgs' && method === 'POST') {
        const body = await readJson(req, 10_000);
        if (!body?.name?.trim()) throw new HttpError(400, 'Give the organisation a name');
        const org = createOrg({ slug: body.slug, name: body.name.trim(), plan: body.plan || 'free', admin: body.adminEmail ? { email: body.adminEmail, name: body.adminName } : null });
        return json(res, 201, { ...org, url: urlFor(hostOf(org), '/') });
      }
      if (path === '/api/admin/examples/tamarack' && method === 'GET') {
        const hub = q('SELECT * FROM orgs WHERE id = ?').get('org-tamarack');
        const members = TAMARACK_MEMBERS.filter((m) => q('SELECT 1 FROM orgs WHERE id = ?').get(m.id)).length;
        return json(res, 200, { exists: !!hub, url: hub ? urlFor(hostOf(hub), '/') : null, members, of: TAMARACK_MEMBERS.length });
      }
      if (path === '/api/admin/examples/tamarack' && method === 'POST') {
        // The Tamarack pitch example (Example, 2026-12-05) on any platform, a live one included: the hub org with its
        // ecosystem map, Place map and public network site; with members: true, its member orgs too, linked to the hub.
        // Nothing already there is changed: an org that exists is left as it is.
        const body = await readJson(req, 2_000);
        const made = [];
        if (!q('SELECT 1 FROM orgs WHERE id = ?').get('org-tamarack')) {
          if (q('SELECT 1 FROM orgs WHERE slug = ?').get('tamarack')) throw new HttpError(409, 'The address tamarack is taken by another org.');
          createOrg({ id: 'org-tamarack', slug: 'tamarack', name: 'Tamarack Institute (Example)', plan: 'network', docs: tamarackDocs(), admin: null });
          optInNational(q, now, { id: 'org-tamarack', name: 'Tamarack Institute (Example)', slug: 'tamarack' }, readDoc('org-tamarack', 'org'), readDoc('org-tamarack', 'practice'));
          made.push('org-tamarack');
        }
        if (body?.members) {
          for (const m of TAMARACK_MEMBERS) {
            if (q('SELECT 1 FROM orgs WHERE id = ? OR slug = ?').get(m.id, m.slug)) continue;
            createOrg({ id: m.id, slug: m.slug, name: m.name, plan: 'basic', docs: tamarackMemberDocs(m), admin: null });
            linkOrgs(q, now, newId, 'org-tamarack', m.id);
            optInNational(q, now, { id: m.id, name: m.name, slug: m.slug }, readDoc(m.id, 'org'), null);
            made.push(m.id);
          }
        }
        const hub = q('SELECT * FROM orgs WHERE id = ?').get('org-tamarack');
        return json(res, 200, { made: made.length, url: urlFor(hostOf(hub), '/') });
      }
      if (path === '/api/admin/federations' && method === 'GET') {
        // Federations at a glance: every org whose Hub doc puts it at the top of its own tree.
        const all = q('SELECT * FROM orgs ORDER BY name').all();
        const out = [];
        for (const o of all) {
          const doc = readDoc(o.id, 'hub');
          if (!doc || !isHubDoc(doc, o.id)) continue;
          const units = Object.values(doc.units).filter((u) => u.orgId && u.orgId !== o.id);
          const joined = units.filter((u) => readDoc(u.orgId, 'hub')?.memberOf?.hubOrgId === o.id).length;
          out.push({ hub: { id: o.id, name: o.name, slug: o.slug, plan: o.plan, status: o.status, url: urlFor(hostOf(o), '/') }, ...federationSummary(doc), branchOrgs: units.length, joined });
        }
        return json(res, 200, out);
      }
      if (path === '/api/admin/federations' && method === 'POST') {
        // A federation in one go: the hub org, an org for each office (groupings excepted), their Hub docs and links.
        const body = await readJson(req, 200_000);
        const name = String(body?.name ?? '').trim().slice(0, 120);
        const hubSlug = String(body?.slug ?? '').toLowerCase();
        if (!name) throw new HttpError(400, 'Give the federation a name');
        const levels = (Array.isArray(body?.levels) ? body.levels : []).map((l, i) => ({ id: /^[a-z][\w-]{0,30}$/.test(l?.id ?? '') ? l.id : `level${i + 1}`, name: String(l?.name ?? '').trim().slice(0, 40), plural: String(l?.plural ?? l?.name ?? '').trim().slice(0, 40) }));
        const lp = checkLevels(levels);
        if (lp.length) throw new HttpError(400, lp[0]);
        const { offices, problems } = parseOffices(body?.outline, levels);
        if (problems.length) throw new HttpError(400, problems[0]);
        if (!offices.length) throw new HttpError(400, 'List at least one office under the hub');
        const plan = (x, d) => (PLAN_IDS.includes(x) ? x : d);
        const plans = Object.fromEntries(levels.map((l) => [l.id, plan(body?.plans?.[l.id], 'basic')]));
        const f = buildFederation({ name, hubSlug, levels, offices, mode: body?.mode, plans, hubPlan: plan(body?.hubPlan, 'network') });
        // Check every address before making anything, so a clash never leaves half a federation.
        for (const o of f.orgs) {
          if (!SLUG.test(o.slug) || RESERVED.has(o.slug)) throw new HttpError(400, `“${o.slug}” can’t be an address: 1 to 40 letters, numbers or dashes.`);
          if (q('SELECT 1 FROM orgs WHERE slug = ?').get(o.slug)) throw new HttpError(409, `The address ${o.slug} is taken. Change the hub’s address or that office’s name.`);
        }
        const ids = new Map();
        for (const o of f.orgs) {
          const made = createOrg({ slug: o.slug, name: o.name, plan: o.plan, docs: null, admin: o.key === 'hub' && body?.adminEmail ? { email: String(body.adminEmail), name: String(body.adminName ?? '') } : null });
          ids.set(o.slug, made.id);
          const orgDoc = readDoc(made.id, 'org');
          writeDoc(made.id, 'org', { ...orgDoc, plugins: { ...(orgDoc.plugins ?? {}), hub: true } }, a.user.id);
        }
        const doc = structuredClone(f.doc);
        for (const u of Object.values(doc.units)) if (u.orgId) u.orgId = ids.get(u.orgId);
        const hubId = ids.get(hubSlug);
        writeDoc(hubId, 'hub', doc, a.user.id);
        const upOf = new Map(f.links.map(([up, m]) => [m, up]));
        for (const o of f.orgs.filter((x) => x.key !== 'hub')) {
          const up = ids.get(upOf.get(o.slug) ?? hubSlug);
          writeDoc(ids.get(o.slug), 'hub', { ...blankHub(name), memberOf: { hubOrgId: hubId, unitId: o.key, reportsTo: up }, adopted: {}, local: { name: o.name.slice(name.length + 2), contacts: {}, photos: [] } }, a.user.id);
          linkOrgs(q, now, newId, up, ids.get(o.slug));
        }
        audit(a, 'federation.create', hubSlug, { offices: offices.length, orgs: f.orgs.length }, req);
        return json(res, 201, { hub: { id: hubId, slug: hubSlug, url: urlFor(hostOf(orgById(hubId)), '/') }, orgs: f.orgs.length, offices: offices.length });
      }
      if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/plugins$/)) && method === 'POST') {
        // Switch a plugin on for an org (and in its own settings), or pause it.
        const org = orgById(m[1]);
        if (!org) throw new HttpError(404, 'No such organisation');
        const { plugin, on } = await readJson(req, 10_000);
        if (!/^[\w-]{1,40}$/.test(plugin ?? '')) throw new HttpError(400, 'Which plugin?');
        const paused = JSON.parse(org.paused_plugins || '{}');
        if (on) delete paused[plugin]; else paused[plugin] = true;
        q('UPDATE orgs SET paused_plugins = ? WHERE id = ?').run(JSON.stringify(paused), org.id);
        const doc = readDoc(org.id, 'org');
        if (doc && on && doc.plugins?.[plugin] !== true) writeDoc(org.id, 'org', { ...doc, plugins: { ...doc.plugins, [plugin]: true } }, a.user.id);
        announce(org.id, 'org', null);
        return json(res, 200, { paused });
      }
      if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)$/))) {
        const org = orgById(m[1]);
        if (!org) throw new HttpError(404, 'No such organisation');
        if (method === 'PATCH') {
          const body = await readJson(req, 10_000);
          if (body.plan && !PLAN_IDS.includes(body.plan)) throw new HttpError(400, 'No such plan');
          // A new address follows the same rules as the org admin's (and the old one redirects).
          if (body.slug && String(body.slug).toLowerCase() !== org.slug) changeSlug(org, body.slug);
          const nextPlan = body.plan ?? org.plan;
          const nextStatus = ['active', 'suspended'].includes(body.status) ? body.status : org.status;
          const nextLimits = body.limits && typeof body.limits === 'object' ? JSON.stringify(body.limits) : org.limits;
          if (nextPlan !== org.plan) billingLog({ org, kind: 'plan', from: org.plan, to: nextPlan, who: a.user });
          if (nextStatus !== org.status) billingLog({ org, kind: 'status', from: org.status, to: nextStatus, who: a.user });
          if (nextLimits !== org.limits) billingLog({ org, kind: 'limits', note: limitsNote(JSON.parse(nextLimits || '{}')), who: a.user });
          q('UPDATE orgs SET name = ?, plan = ?, status = ?, limits = ? WHERE id = ?').run(
            body.name ?? org.name, body.plan ?? org.plan, ['active', 'suspended'].includes(body.status) ? body.status : org.status,
            body.limits && typeof body.limits === 'object' ? JSON.stringify(body.limits) : org.limits, org.id);
          announce(org.id, 'org', null);
          if (body.name && body.name !== org.name) {
            const doc = readDoc(org.id, 'org');
            if (doc) writeDoc(org.id, 'org', { ...doc, name: body.name });
          }
          return json(res, 200, orgById(org.id));
        }
        if (method === 'DELETE') {
          deleteOrg(org.id);
          return json(res, 200, { ok: true });
        }
      }
      // The live check as the platform admin types a new address for an org.
      if (path === '/api/admin/address' && method === 'GET') {
        const slug = String(url.searchParams.get('slug') ?? '').trim().toLowerCase();
        const why = slugProblem(slug, url.searchParams.get('org'));
        return json(res, 200, { slug, ok: !why, why, host: slug && !why ? orgHost(slug) : null });
      }
      if ((path.startsWith('/api/admin/domains') || /^\/api\/admin\/orgs\/[\w-]+\/domains$/.test(path)) && (await domains.admin(req, res, path, a)) !== false) return;
      if (path === '/api/admin/site' && method === 'PUT') {
        const body = await readJson(req, 200_000);
        if (!body || typeof body !== 'object') throw new HttpError(400, 'Not the site’s words');
        savePlatformDoc('site', body);
        return json(res, 200, siteContent(body));
      }
      // The sales site's page editor (src/pages/salesCms.js): one page in one language, as parts.
      if ((m = path.match(/^\/api\/admin\/sales-pages\/([\w-]+)$/)) && CMS_PAGES[m[1]]) {
        const page = m[1];
        const lang = CMS_LANGS.includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : 'en';
        const all = platformDoc('salesPages') ?? {};
        const shellOf = (l) => readFileSync(join(config.root, pageFile(page, l)), 'utf8');
        if (method === 'GET') {
          // ?from=en: the English page (as saved) put through the French phrase list, to start French from.
          if (lang === 'fr' && url.searchParams.get('from') === 'en') {
            const en = all[page]?.en;
            const { html, missing } = frenchPage(en ? composePage(shellOf('en'), en) : shellOf('en'));
            return json(res, 200, { page, lang, shell: shellOf('fr'), ...splitPage(html), custom: !!all[page]?.fr, savedAt: all[page]?.fr?.savedAt ?? null, missing });
          }
          const saved = all[page]?.[lang];
          const original = splitPage(shellOf(lang));
          return json(res, 200, { page, lang, shell: shellOf(lang), ...original, ...(saved && { sections: saved.sections, nav: saved.nav ?? original.nav, cta: saved.cta ?? original.cta, footer: saved.footer ?? original.footer }), custom: !!saved, savedAt: saved?.savedAt ?? null, otherCustom: !!all[page]?.[lang === 'en' ? 'fr' : 'en'] });
        }
        if (method === 'PUT') {
          let clean;
          try { clean = cleanSaved(await readJson(req, 1_500_000)); } catch (err) { throw new HttpError(400, err.message); }
          if (!clean.sections.length) throw new HttpError(400, 'A page needs at least one section');
          const savedAt = now();
          savePlatformDoc('salesPages', { ...all, [page]: { ...all[page], [lang]: { ...clean, savedAt } } });
          return json(res, 200, { ok: true, savedAt, ...clean });
        }
        if (method === 'DELETE') {
          const next = { ...all, [page]: { ...all[page] } };
          delete next[page][lang];
          savePlatformDoc('salesPages', next);
          return json(res, 200, { ok: true });
        }
      }
      if (path === '/api/admin/requests' && method === 'GET') {
        return json(res, 200, q('SELECT r.*, o.name AS org_name, o.plan AS org_plan FROM requests r LEFT JOIN orgs o ON o.id = r.org_id ORDER BY r.created_at DESC LIMIT 200').all()
          .map((r) => ({ ...r, data: JSON.parse(r.data) })));
      }
      if ((m = path.match(/^\/api\/admin\/requests\/([\w-]+)$/)) && method === 'PATCH') {
        const { status } = await readJson(req, 2000);
        if (!['open', 'done', 'declined'].includes(status)) throw new HttpError(400, 'Which status?');
        q('UPDATE requests SET status = ? WHERE id = ?').run(status, m[1]);
        return json(res, 200, { ok: true });
      }
      if (path === '/api/admin/plans' && method === 'GET') return json(res, 200, { plans: allPlans(planOverrides()), overrides: planOverrides() });
      if (path === '/api/admin/plans' && method === 'PUT') {
        const body = await readJson(req, 100_000);
        const clean = {};
        for (const id of PLAN_IDS) if (body?.[id] && typeof body[id] === 'object') clean[id] = body[id];
        q(`INSERT INTO platform_docs (name, json, updated_at, updated_by) VALUES ('plans', ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(JSON.stringify(clean), now(), a.user.id);
        for (const o of q('SELECT id FROM orgs').all()) announce(o.id, 'org', null);
        return json(res, 200, { plans: allPlans(clean) });
      }
      /* Plugins: the registry, the designer's saves, releases, packages. */
      if (path === '/api/admin/plugins' && method === 'GET') {
        const reg = registry();
        const orgRows = q('SELECT id, plan, paused_plugins FROM orgs').all();
        const usage = Object.fromEntries(Object.keys(reg.plugins).map((id) => [id, orgRows.filter((o) => {
          const paused = { ...JSON.parse(o.paused_plugins || '{}'), ...pausedByRegistry(reg, orgPlan(o).id) };
          for (const [pid, on] of Object.entries(orgPlan(o).plugins)) if (!on) paused[pid] = true;
          const chosen = readDoc(o.id, 'org')?.plugins?.[id];
          return !paused[id] && (reg.plugins[id]?.defaultOff ? chosen === true : chosen !== false);
        }).length]));
        return json(res, 200, { plugins: reg.plugins, history: Object.fromEntries(Object.entries(reg.history).map(([id, h]) => [id, h.map((x) => ({ version: x.version, savedAt: x.savedAt }))])), usage, orgs: orgRows.length });
      }
      if (path === '/api/admin/plugins/install' && method === 'POST') {
        // Install a package, or update an installed plugin to a newer version from one.
        const body = await readJson(req, 400_000);
        const raw = manifestFromPackage(body?.package ?? body);
        const problems = manifestProblems(raw, { installing: true });
        if (problems.length) throw new HttpError(400, problems.join(' '));
        const stored = storedRegistry();
        stored.plugins ??= {};
        stored.history ??= {};
        const reg = mergeRegistry(stored);
        const current = reg.plugins[raw.id];
        if (current && compareVersions(raw.version, current.version) <= 0 && !body.force) {
          throw new HttpError(409, `${current.name} is already at ${current.version}. A package must carry a newer version to update it.`);
        }
        const next = cleanManifest({ ...raw, builtIn: !!current?.builtIn, core: !!current?.core, href: current?.href });
        if (current) {
          (stored.history[raw.id] ??= []).unshift({ ...current, savedAt: now() });
          stored.history[raw.id].length = Math.min(stored.history[raw.id].length, 10);
          next.status = body.status ?? current.status;
        } else next.status = body.status ?? 'installed';
        next.changelog = [{ version: next.version, date: today(), notes: current ? `Updated from ${current.version} by package.` : 'Installed from a package.', by: a.user.email }, ...(raw.changelog ?? []).filter((c) => c.version !== next.version)].slice(0, 100);
        stored.plugins[raw.id] = next;
        saveRegistry(stored, a.user.id);
        return json(res, current ? 200 : 201, { plugin: next, updated: !!current, from: current?.version ?? null });
      }
      if (path === '/api/admin/plugins/new' && method === 'POST') {
        const { id, name } = await readJson(req, 10_000);
        const m = blankManifest({ id: String(id ?? '').trim(), name: String(name ?? '').trim() });
        const problems = manifestProblems(m, { installing: true });
        if (problems.length) throw new HttpError(400, problems.join(' '));
        const stored = storedRegistry();
        if (mergeRegistry(stored).plugins[m.id]) throw new HttpError(409, `There is already a plugin called ${m.id}.`);
        (stored.plugins ??= {})[m.id] = m;
        saveRegistry(stored, a.user.id);
        return json(res, 201, { plugin: m });
      }
      if ((m = path.match(/^\/api\/admin\/plugins\/([\w-]+)(?:\/(release|rollback|reset))?$/))) {
        const [, id, action] = m;
        const stored = storedRegistry();
        stored.plugins ??= {};
        stored.history ??= {};
        const reg = mergeRegistry(stored);
        const current = reg.plugins[id];
        if (!current) throw new HttpError(404, 'No such plugin');
        if (!action && method === 'GET') return json(res, 200, { plugin: current, history: reg.history[id] ?? [] });
        if (!action && method === 'PUT') {
          // The designer saves the working copy: same version until it is released.
          const body = await readJson(req, 400_000);
          const asked = manifestProblems({ ...body, id, version: current.version });
          if (asked.length) throw new HttpError(400, asked.join(' '));
          const next = cleanManifest({ ...body, id, version: current.version, builtIn: current.builtIn, core: current.core, href: current.href, changelog: current.changelog });
          if (current.core) next.status = 'installed';
          const problems = manifestProblems(next);
          if (problems.length) throw new HttpError(400, problems.join(' '));
          stored.plugins[id] = next;
          saveRegistry(stored, a.user.id);
          return json(res, 200, { plugin: mergeRegistry(stored).plugins[id] });
        }
        if (action === 'release' && method === 'POST') {
          const { part = 'minor', notes = '' } = await readJson(req, 20_000);
          if (!['major', 'minor', 'patch'].includes(part)) throw new HttpError(400, 'Major, minor or patch?');
          (stored.history[id] ??= []).unshift({ ...current, savedAt: now() });
          stored.history[id].length = Math.min(stored.history[id].length, 10);
          const version = bumpVersion(current.version, part);
          stored.plugins[id] = { ...current, version, changelog: [{ version, date: today(), notes: String(notes).slice(0, 2000) || 'Changes from the designer.', by: a.user.email }, ...(current.changelog ?? [])].slice(0, 100) };
          if (stored.plugins[id].status === 'draft' && part !== 'patch') stored.plugins[id].status = 'installed';
          saveRegistry(stored, a.user.id);
          return json(res, 200, { plugin: stored.plugins[id] });
        }
        if (action === 'rollback' && method === 'POST') {
          const { version } = await readJson(req, 2000);
          const list = stored.history[id] ?? [];
          const at = list.findIndex((x) => x.version === version);
          if (at < 0) throw new HttpError(404, 'That version isn’t kept');
          const { savedAt, ...back } = list[at];
          list.splice(at, 1);
          list.unshift({ ...current, savedAt: now() });
          stored.plugins[id] = { ...back, changelog: [{ version: back.version, date: today(), notes: `Rolled back from ${current.version}.`, by: a.user.email }, ...(back.changelog ?? [])].slice(0, 100) };
          saveRegistry(stored, a.user.id);
          return json(res, 200, { plugin: stored.plugins[id] });
        }
        if (action === 'reset' && method === 'POST') {
          if (!current.builtIn) throw new HttpError(400, 'Only built-in plugins go back to Dashi’s defaults');
          (stored.history[id] ??= []).unshift({ ...current, savedAt: now() });
          delete stored.plugins[id];
          saveRegistry(stored, a.user.id);
          return json(res, 200, { plugin: defaultManifest(id) });
        }
        if (!action && method === 'DELETE') {
          if (current.builtIn) throw new HttpError(400, 'Built-in plugins can be switched off, not removed');
          delete stored.plugins[id];
          // A scaffolded draft would come back on its own: remember it was removed.
          if (SCAFFOLDS.some((sc) => sc.id === id)) stored.dismissed = [...new Set([...(stored.dismissed ?? []), id])];
          delete stored.history[id];
          saveRegistry(stored, a.user.id);
          return json(res, 200, { ok: true });
        }
      }
      if (path === '/api/admin/audit' && method === 'GET') return json(res, 200, runAudit(db, { req, cookieName: COOKIE, stripe: stripeKeys() }));
      if (path === '/api/admin/backups' && method === 'GET') return json(res, 200, listBackups());
      if (path === '/api/admin/backups' && method === 'POST') return json(res, 201, backupNow(db));
      if (path === '/api/admin/users' && method === 'GET') {
        return json(res, 200, q('SELECT id, email, name, is_super, password_hash IS NOT NULL AS has_password, totp_on, email_verified_at IS NOT NULL AS email_verified, created_at FROM users ORDER BY name').all().map((u) => ({
          ...u,
          memberships: q('SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ?').all(u.id),
          google: !!q("SELECT 1 FROM identities WHERE user_id = ? AND provider = 'google'").get(u.id),
          providers: q('SELECT provider FROM identities WHERE user_id = ?').all(u.id).map((r) => PROVIDERS[r.provider]?.label ?? r.provider),
        })));
      }
      if (path === '/api/admin/users' && method === 'POST') {
        const body = await readJson(req, 10_000);
        if (!/^[^@\s]+@[^@\s]+$/.test(body?.email ?? '')) throw new HttpError(400, 'Give an email address');
        const user = ensureUser({ email: body.email, name: body.name, isSuper: !!body.isSuper });
        if (body.password) q('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(String(body.password)), user.id);
        return json(res, 201, userJson(userById(user.id)));
      }
      if ((m = path.match(/^\/api\/admin\/users\/([\w-]+)\/password$/)) && method === 'POST') {
        const { password } = await readJson(req, 10_000);
        if (String(password ?? '').length < 10) throw new HttpError(400, 'Use at least 10 characters');
        q('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(String(password)), m[1]);
        return json(res, 200, { ok: true });
      }

      /* ------------------------------------------------ the control centre */
      // Health: the server, its disk and database, backups, off-site copies, email, payments.
      if (path === '/api/admin/health' && method === 'GET') {
        const settings = billing();
        const admins = q('SELECT email, totp_on FROM users WHERE is_super = 1').all();
        return json(res, 200, {
          ...serverHealth(db),
          litestream: await litestreamStatus(),
          mediaStorage: media.status(),
          mail: { provider: config.mail.provider || null, enabled: mailEnabled(), from: config.mail.from },
          stripe: { ...stripeInfo(), checkoutOn: settings.checkoutOn },
          twoStep: { required: config.adminTwoStep, admins: admins.map((x) => ({ email: x.email, on: !!x.totp_on })), you: !!a.user.totp_on },
          banner: opsDoc().banner ?? null,
          https: config.https, baseDomain: config.baseDomain, openSignup: config.openSignup, devLogin: config.devLogin,
        });
      }
      // Server settings: each one, where it came from (dashi.toml, the environment, or the default), and the idle sign-out.
      if (path === '/api/admin/settings' && method === 'GET') {
        const saved = idleSaved();
        return json(res, 200, {
          file: { path: settingsFile.path, applied: settingsFile.applied, refused: settingsFile.refused, unknown: settingsFile.unknown, error: settingsFile.error },
          settings: settingsView(process.env, settingsFile),
          idle: { minutes: idleMinutes(), source: Number.isFinite(saved) ? 'admin' : settingsView(process.env, settingsFile).find((x) => x.env === 'IDLE_MINUTES').source, fromConfig: config.idleMinutes },
        });
      }
      if (path === '/api/admin/settings' && method === 'PUT') {
        const body = await readJson(req, 10_000);
        const before = idleMinutes();
        const raw = body?.idleMinutes;
        // null puts it back to the server's setting; otherwise 0 (never) or 5 minutes to 24 hours.
        const minutes = raw == null ? null : Math.round(Number(raw));
        if (minutes != null && !(minutes === 0 || (minutes >= 5 && minutes <= 1440))) throw new HttpError(400, 'Use 0 (never), or between 5 and 1440 minutes');
        const doc = { ...(platformDocOf('security') ?? {}) };
        if (minutes == null) delete doc.idleMinutes; else doc.idleMinutes = minutes;
        savePlatformDoc('security', doc);
        audit(a, 'Changed idle sign-out', null, { from: before, to: idleMinutes() }, req);
        return json(res, 200, { ok: true, minutes: idleMinutes() });
      }
      // Alpha 0.9: the translator view. A reviewer approves each translated string (kept with the text it
      // approved, so a later change asks again) or leaves a note on what to fix.
      if (path === '/api/admin/translations' && method === 'GET') return json(res, 200, platformDocOf('translations') ?? {});
      if (path === '/api/admin/translations' && method === 'PUT') {
        const body = await readJson(req, 50_000);
        const lang = String(body?.lang ?? '');
        if (!languageOf(lang) || lang === 'en') throw new HttpError(400, 'Pick a language to review');
        const changes = Array.isArray(body?.changes) ? body.changes.slice(0, 500) : [];
        const doc = platformDocOf('translations') ?? {};
        const mine = (doc[lang] ??= { approved: {}, notes: {} });
        for (const c of changes) {
          const key = String(c?.key ?? '');
          if (!/^[\w.-]{1,200}$/.test(key)) continue;
          if ('approved' in c) { if (c.approved && typeof c.text === 'string') mine.approved[key] = c.text.slice(0, 5000); else delete mine.approved[key]; }
          if ('note' in c) { const note = String(c.note ?? '').trim().slice(0, 2000); if (note) mine.notes[key] = note; else delete mine.notes[key]; }
        }
        savePlatformDoc('translations', doc);
        return json(res, 200, doc);
      }
      // Alpha 0.9: which languages the platform offers, and its default (an org's own settings win).
      if (path === '/api/admin/languages' && method === 'GET') {
        const set = platformLanguages();
        return json(res, 200, { languages: LANGUAGES, on: pickable(set), default: platformDefault(set), saved: set });
      }
      if (path === '/api/admin/languages' && method === 'PUT') {
        const body = await readJson(req, 10_000);
        const on = {};
        for (const l of LANGUAGES) if (l.status !== 'building' && l.id !== 'en' && typeof body?.on?.[l.id] === 'boolean') on[l.id] = body.on[l.id];
        const next = { on, default: typeof body?.default === 'string' ? body.default : null };
        if (next.default && !pickable(next).includes(next.default)) throw new HttpError(400, 'The default must be a language that is switched on');
        const before = platformLanguages();
        savePlatformDoc('languages', next);
        audit(a, 'Changed platform languages', null, { from: before, to: next }, req);
        return json(res, 200, { ok: true, on: pickable(next), default: platformDefault(next) });
      }
      if (path === '/api/admin/ops' && method === 'PUT') {
        const body = await readJson(req, 10_000);
        const b = body?.banner ?? {};
        savePlatformDoc('ops', { ...opsDoc(), banner: { on: !!b.on, text: String(b.text ?? '').slice(0, 300), level: ['info', 'warning'].includes(b.level) ? b.level : 'info' } });
        return json(res, 200, { ok: true });
      }
      if (path === '/api/admin/errors' && method === 'GET') return json(res, 200, q('SELECT * FROM error_log ORDER BY id DESC LIMIT 100').all());
      if (path === '/api/admin/errors' && method === 'DELETE') { q('DELETE FROM error_log').run(); return json(res, 200, { ok: true }); }
      if (path === '/api/admin/audit-log' && method === 'GET') {
        const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
        return json(res, 200, q('SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT 100').all(before).map((r) => ({ ...r, detail: JSON.parse(r.detail || '{}') })));
      }
      // Sessions on the whole platform: who is signed in where; sign one out, or someone everywhere.
      if (path === '/api/admin/sessions' && method === 'GET') {
        return json(res, 200, q('SELECT s.id, s.created_at, s.ip, s.agent, s.two_step, u.totp_on, u.id AS user_id, u.email, u.name, u.is_super FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.created_at DESC LIMIT 300').all(Date.now())
          .map((x) => ({ ...x, id: x.id.slice(0, 16), current: x.id === a.s.id })));
      }
      if ((m = path.match(/^\/api\/admin\/sessions\/([\w-]{16})$/)) && method === 'DELETE') {
        q("DELETE FROM sessions WHERE substr(id, 1, 16) = ? AND id != ?").run(m[1], a.s.id);
        return json(res, 200, { ok: true });
      }
      if ((m = path.match(/^\/api\/admin\/users\/([\w-]+)\/signout$/)) && method === 'POST') {
        const n = q('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(m[1], a.s.id).changes;
        return json(res, 200, { ok: true, signedOut: n });
      }
      // Someone lost their phone: switch their two-step sign-in off so they can set it up again.
      if ((m = path.match(/^\/api\/admin\/users\/([\w-]+)\/two-step$/)) && method === 'DELETE') {
        if (m[1] === a.user.id) throw new HttpError(400, 'Switch your own off from your security settings');
        q('UPDATE users SET totp_on = 0, totp_secret = NULL WHERE id = ?').run(m[1]);
        q('DELETE FROM sessions WHERE user_id = ?').run(m[1]);
        return json(res, 200, { ok: true });
      }
      // An org's everything, as one JSON file: its documents, people and the list of its files.
      if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/export$/)) && method === 'GET') {
        const org = orgById(m[1]);
        if (!org) throw new HttpError(404, 'No such organisation');
        audit(a, 'Exported an organisation', org.name, {}, req);
        res.setHeader('content-disposition', `attachment; filename="${org.slug}-dashi-export-${today()}.json"`);
        return json(res, 200, {
          exportedAt: now(), version: config.version,
          org: { id: org.id, slug: org.slug, name: org.name, plan: org.plan, status: org.status, createdAt: org.created_at },
          people: q('SELECT u.email, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ?').all(org.id),
          domains: q('SELECT host, status FROM domains WHERE org_id = ?').all(org.id),
          files: q('SELECT id, filename, mimetype, size, created_at FROM media WHERE org_id = ?').all(org.id),
          docs: readDocs(org.id),
        });
      }

      // Email: the provider, a test message, the words of each email, and the sending domain's DNS.
      if (path === '/api/admin/email' && method === 'GET') {
        return json(res, 200, { provider: config.mail.provider || null, enabled: mailEnabled(), from: config.mail.from, domain: mailDomain(), support: config.supportEmail,
          templates: Object.fromEntries(Object.keys(MAIL_TEMPLATES).map((k) => [k, templateOf(k)])), defaults: MAIL_TEMPLATES });
      }
      if (path === '/api/admin/email/test' && method === 'POST') {
        const { to } = await readJson(req, 2000);
        const address = String(to || a.user.email);
        if (!/^[^@\s]+@[^@\s]+$/.test(address)) throw new HttpError(400, 'Give an email address');
        const r = await sendMail({ to: address, subject: 'A test email from Dashi', ...letter({ greeting: 'Hello,', lines: ['This is a test from Platform admin → Email. If you can read it, email from Dashi is working.', `Sent ${new Date().toUTCString()} from ${config.mail.from}.`] }) });
        return json(res, r.ok ? 200 : 502, r.ok ? { ok: true, logged: !!r.logged } : { error: r.error });
      }
      if (path === '/api/admin/email/dns' && method === 'GET') {
        return json(res, 200, await checkMailDns(mailDomain(), { selector: String(url.searchParams.get('selector') ?? '').trim().replace(/\._domainkey.*$/i, '').replace(/[^\w-]/g, ''), resolver: options.resolver?.resolveTxt ? options.resolver : undefined }));
      }
      if (path === '/api/admin/email/templates' && method === 'PUT') {
        const body = await readJson(req, 50_000);
        const templates = {};
        for (const k of Object.keys(MAIL_TEMPLATES)) {
          const t = body?.[k];
          if (t) templates[k] = { subject: String(t.subject ?? '').slice(0, 200) || MAIL_TEMPLATES[k].subject, lines: String(t.lines ?? '').slice(0, 3000) || MAIL_TEMPLATES[k].lines, button: String(t.button ?? '').slice(0, 60) || MAIL_TEMPLATES[k].button };
        }
        savePlatformDoc('mail', { ...(platformDoc('mail') ?? {}), templates });
        return json(res, 200, { ok: true });
      }

      // Payments: Stripe's connection, which price is which plan, tax, trials, and each org's billing.
      if (path === '/api/admin/billing' && method === 'GET') {
        const settings = billing();
        const orgsBilling = q("SELECT id, name, slug, plan, billing FROM orgs ORDER BY name").all().map((o) => ({ id: o.id, name: o.name, slug: o.slug, plan: o.plan, billing: JSON.parse(o.billing || '{}') }));
        return json(res, 200, { settings, defaults: BILLING_DEFAULTS, plans: allPlans(planOverrides()),
          stripe: { ...stripeInfo(), webhookUrl: urlFor(config.baseDomain, '/api/stripe/webhook') },
          orgs: orgsBilling, events: q('SELECT e.*, o.name AS org FROM stripe_events e LEFT JOIN orgs o ON o.id = e.org_id ORDER BY e.at DESC LIMIT 20').all() });
      }
      if (path === '/api/admin/billing' && method === 'PUT') {
        const body = await readJson(req, 20_000);
        const cur = billing();
        const priceId = (x) => (/^price_\w+$/.test(x ?? '') ? x : '');
        const prices = {};
        for (const plan of PAID_PLANS) {
          const p = body?.prices?.[plan] ?? cur.prices[plan] ?? {};
          if (p.month || p.year) prices[plan] = { month: priceId(p.month), year: priceId(p.year) };
        }
        const next = {
          ...cur,
          taxLabel: String(body?.taxLabel ?? cur.taxLabel).slice(0, 20),
          taxRate: Math.max(0, Math.min(30, Number(body?.taxRate ?? cur.taxRate) || 0)),
          taxNumber: String(body?.taxNumber ?? cur.taxNumber).slice(0, 40),
          taxMode: ['fixed', 'managed'].includes(body?.taxMode) ? body.taxMode : 'automatic',
          taxRateId: /^txr_\w+$/.test(body?.taxRateId ?? '') ? body.taxRateId : '',
          trialDays: Math.max(0, Math.min(90, Math.round(Number(body?.trialDays ?? cur.trialDays) || 0))),
          graceDays: Math.max(0, Math.min(60, Math.round(Number(body?.graceDays ?? cur.graceDays) || 0))),
          checkoutOn: !!(body?.checkoutOn ?? cur.checkoutOn),
          alphaCoupon: body && 'alphaCoupon' in body ? (/^[\w-]{1,60}$/.test(body.alphaCoupon ?? '') ? body.alphaCoupon : '') : cur.alphaCoupon,
          grassrootsCoupon: body && 'grassrootsCoupon' in body ? (/^[\w-]{1,60}$/.test(body.grassrootsCoupon ?? '') ? body.grassrootsCoupon : '') : cur.grassrootsCoupon,
          prices,
        };
        savePlatformDoc('billing', next);
        return json(res, 200, next);
      }
      // Ask Stripe about each price: does it exist, is it the right amount, does it include tax?
      if (path === '/api/admin/billing/check' && method === 'POST') {
        const settings = billing();
        const plans = allPlans(planOverrides());
        const results = [];
        for (const [plan, p] of Object.entries(settings.prices)) {
          for (const interval of ['month', 'year']) {
            if (!p?.[interval]) continue;
            try {
              const pr = await callStripe(`prices/${p[interval]}?expand[]=currency_options`);
              const amount = (pr.unit_amount ?? 0) / 100;
              const problems = [];
              if (pr.tax_behavior !== 'inclusive') problems.push(`Its tax behaviour is “${pr.tax_behavior ?? 'unspecified'}”. Prices must include tax: make a new price with “Include tax in price” set.`);
              if (pr.recurring?.interval !== interval) problems.push(`It bills every ${pr.recurring?.interval ?? 'once'}, not every ${interval}.`);
              if (pr.currency !== settings.currency) problems.push(`It is in ${String(pr.currency).toUpperCase()}, not ${settings.currency.toUpperCase()}.`);
              if (!pr.active) problems.push('It is archived in Stripe.');
              const shown = interval === 'year' ? plans[plan]?.price?.yearly : plans[plan]?.price?.monthly;
              if (shown != null && Math.abs(amount - shown) > 0.5) problems.push(`The pricing page shows $${shown} ${interval === 'year' ? 'a year' : 'a month'}, but this price is $${amount}.`);
              const usd = interval === 'year' ? plans[plan]?.price?.usdYearly : plans[plan]?.price?.usdMonthly;
              if (usd && !pr.currency_options?.usd) problems.push(`It has no US dollar option (US$${usd}). Make the prices again from here to add one.`);
              results.push({ plan, interval, id: p[interval], amount, ok: !problems.length, problems });
            } catch (err) {
              results.push({ plan, interval, id: p[interval], ok: false, problems: [err.message] });
            }
          }
        }
        return json(res, 200, { results });
      }
      // Make a plan's product and prices in Stripe, with tax included, and remember their ids.
      if (path === '/api/admin/billing/create-prices' && method === 'POST') {
        const { plan, month, year, usdMonth, usdYear } = await readJson(req, 2000);
        const plans = allPlans(planOverrides());
        if (!PAID_PLANS.includes(plan)) throw new HttpError(400, 'Which plan?');
        const settings = billing();
        try {
          const product = await callStripe('products', { name: `Dashi ${plans[plan].label}`, description: plans[plan].tagline, metadata: { plan }, tax_code: 'txcd_10103001' });
          const made = {};
          const usdOf = { month: usdMonth ?? plans[plan].price?.usdMonthly, year: usdYear ?? plans[plan].price?.usdYearly };
          for (const [interval, dollars] of [['month', month], ['year', year]]) {
            const cents = Math.round(Number(dollars) * 100);
            if (!cents) continue;
            const usdCents = Math.round(Number(usdOf[interval]) * 100);
            const price = await callStripe('prices', { product: product.id, currency: settings.currency, unit_amount: cents, tax_behavior: 'inclusive', recurring: { interval }, lookup_key: `dashi_${plan}_${interval}`, transfer_lookup_key: true, metadata: { plan },
              ...(usdCents > 0 && { currency_options: { usd: { unit_amount: usdCents, tax_behavior: 'inclusive' } } }) });
            made[interval] = price.id;
          }
          settings.prices[plan] = { ...(settings.prices[plan] ?? {}), ...made };
          savePlatformDoc('billing', settings);
          return json(res, 201, { product: product.id, prices: made });
        } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
      }
      // The grassroots coupon: 30% off Community and Organization, for as long as they pay.
      if (path === '/api/admin/billing/create-coupon' && method === 'POST') {
        const settings = billing();
        const { kind } = await readJson(req, 500).catch(() => ({}));
        try {
          if (kind === 'alpha') {
            const coupon = await callStripe('coupons', { percent_off: ALPHA_SUPPORTER.percent, duration: 'repeating', duration_in_months: ALPHA_SUPPORTER.months, name: `Alpha supporter (${ALPHA_SUPPORTER.percent}% off the first year)`, metadata: { dashi: 'alpha' } });
            settings.alphaCoupon = coupon.id;
            savePlatformDoc('billing', settings);
            return json(res, 201, { coupon: coupon.id });
          }
          const coupon = await callStripe('coupons', { percent_off: GRASSROOTS.percent, duration: 'forever', name: `Grassroots rate (${GRASSROOTS.percent}% off)`, metadata: { dashi: 'grassroots' } });
          settings.grassrootsCoupon = coupon.id;
          savePlatformDoc('billing', settings);
          return json(res, 201, { coupon: coupon.id });
        } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
      }
      // The Stripe card: paste, swap or remove the secret key and the webhook signing secret (sealed; last four shown).
      if (path === '/api/admin/billing/keys' && method === 'PUT') {
        const body = await readJson(req, 4000);
        const who = a.user.name || a.user.email;
        for (const [name, field] of [['stripe_secret', 'secretKey'], ['stripe_webhook', 'webhookSecret']]) {
          if (body?.clear === name || body?.clear === field) {
            if (q('DELETE FROM platform_secrets WHERE name = ?').run(name).changes) audit(a, `Stripe ${STRIPE_SECRETS[name].label.toLowerCase()} removed`, null, {}, req);
            continue;
          }
          if (body?.[field] == null || body[field] === '') continue;
          const problem = secretProblem(name, body[field]);
          if (problem) throw new HttpError(400, problem);
          const v = String(body[field]).trim();
          q(`INSERT INTO platform_secrets (name, sealed, hint, set_at, set_by) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (name) DO UPDATE SET sealed = excluded.sealed, hint = excluded.hint, set_at = excluded.set_at, set_by = excluded.set_by`)
            .run(name, social.sealer.seal({ v }), secretHint(v), now(), who);
          audit(a, `Stripe ${STRIPE_SECRETS[name].label.toLowerCase()} saved`, null, { hint: secretHint(v), ...(name === 'stripe_secret' && { mode: stripeMode(v) }) }, req);
        }
        return json(res, 200, { stripe: stripeInfo() });
      }
      // Ask Stripe who the key belongs to: proves the key works without changing anything.
      if (path === '/api/admin/billing/keys/check' && method === 'POST') {
        try {
          const acct = await callStripe('account');
          return json(res, 200, { ok: true, account: acct.id ?? null, name: acct.settings?.dashboard?.display_name || acct.business_profile?.name || acct.email || null, country: acct.country ?? null, mode: stripeMode(stripeKeys().secretKey) });
        } catch (err) { return json(res, 200, { ok: false, problem: err.message }); }
      }
      // The Stripe sync check: each org's plan beside its Stripe subscription, and where they disagree.
      if (path === '/api/admin/billing/sync' && method === 'POST') {
        const orgsNow = q('SELECT id, name, slug, plan, billing FROM orgs ORDER BY name').all().map((o) => ({ ...o, billing: JSON.parse(o.billing || '{}') }));
        let subs;
        try { subs = await allSubscriptions(); } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
        return json(res, 200, { at: now(), mode: stripeMode(stripeKeys().secretKey), subscriptions: subs.length, ...syncReport({ orgs: orgsNow, subs, settings: billing() }) });
      }
      // "Use Stripe's": make one org's billing record and plan what its Stripe subscription says (as a webhook would).
      if (path === '/api/admin/billing/sync/apply' && method === 'POST') {
        const { orgId } = await readJson(req, 500);
        const org = orgById(String(orgId ?? ''));
        if (!org) throw new HttpError(404, 'No such organisation');
        let subs;
        try { subs = await allSubscriptions(); } catch (err) { throw new HttpError(502, `Stripe: ${err.message}`); }
        const sub = currentSubOf({ ...org, billing: JSON.parse(org.billing || '{}') }, subs);
        if (!sub) throw new HttpError(409, 'Stripe has no subscription for this organisation, so there is nothing to copy. Set its plan by hand.');
        const event = { id: `sync_${Date.now()}`, type: sub.status === 'canceled' ? 'customer.subscription.deleted' : 'customer.subscription.updated', data: { object: sub } };
        const change = eventChange(event, { settings: billing(), findOrg: () => org });
        if (!change) throw new HttpError(409, 'Nothing to change');
        await applyStripeChange(org, change, event, a.user);
        const after = orgById(org.id);
        return json(res, 200, { ok: true, plan: after.plan, billing: JSON.parse(after.billing || '{}') });
      }
      // A free account for a pilot partner, or a note: payments then never change its plan.
      if ((m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/billing$/)) && method === 'PATCH') {
        const org = orgById(m[1]);
        if (!org) throw new HttpError(404, 'No such organisation');
        const body = await readJson(req, 5000);
        const b = JSON.parse(org.billing || '{}');
        if ('comp' in body) b.comp = !!body.comp;
        if ('alphaSupporter' in body) b.alphaSupporter = !!body.alphaSupporter;
        if ('compNote' in body) b.compNote = String(body.compNote ?? '').slice(0, 300);
        if ('compUntil' in body) b.compUntil = /^\d{4}-\d\d-\d\d$/.test(body.compUntil ?? '') ? body.compUntil : null;
        const was = JSON.parse(org.billing || '{}');
        if (!!was.comp !== !!b.comp || (b.comp && (was.compUntil ?? null) !== (b.compUntil ?? null))) billingLog({ org, kind: 'comp', from: was.comp ? 'on' : 'off', to: b.comp ? `on${b.compUntil ? ` until ${b.compUntil}` : ''}` : 'off', note: b.compNote || null, who: a.user });
        if (!!was.alphaSupporter !== !!b.alphaSupporter) billingLog({ org, kind: 'supporter', from: was.alphaSupporter ? 'yes' : 'no', to: b.alphaSupporter ? 'yes' : 'no', who: a.user });
        q('UPDATE orgs SET billing = ? WHERE id = ?').run(JSON.stringify(b), org.id);
        return json(res, 200, b);
      }

      // Legal: the company's details, each page's versions, and who accepted which.
      if (path === '/api/admin/legal' && method === 'GET') {
        const stored = legalDoc();
        const counts = q('SELECT doc, version, COUNT(*) AS n FROM legal_acceptances GROUP BY doc, version').all();
        const users = q('SELECT COUNT(*) AS n FROM users').get().n;
        return json(res, 200, { company: { ...COMPANY_DEFAULTS, ...(stored.company ?? {}) }, users,
          docs: LEGAL_KINDS.map((k) => ({ ...k, versions: versionsOf(stored, k.id).map((v) => ({ ...v, accepted: counts.find((c) => c.doc === k.id && c.version === v.v)?.n ?? 0 })) })) });
      }
      if (path === '/api/admin/legal' && method === 'PUT') {
        const body = await readJson(req, 10_000);
        const c = body?.company ?? {};
        const company = Object.fromEntries(Object.keys(COMPANY_DEFAULTS).map((k) => [k, String(c[k] ?? '').slice(0, 300)]));
        savePlatformDoc('legal', { ...legalDoc(), company });
        return json(res, 200, { ok: true });
      }
      if ((m = path.match(/^\/api\/admin\/legal\/(\w+)$/)) && method === 'POST') {
        if (!LEGAL_KINDS.some((k) => k.id === m[1])) throw new HttpError(404, 'No such page');
        const { body, note } = await readJson(req, 300_000);
        if (!String(body ?? '').trim()) throw new HttpError(400, 'The page is empty');
        const before = legalDoc();
        const after = publishLegal(before, m[1], body, { note });
        if (after === before) return json(res, 200, { unchanged: true });
        savePlatformDoc('legal', after);
        return json(res, 201, { v: currentVersion(after, m[1]).v });
      }
    }
    throw new HttpError(404, 'Not found');
  }

  async function auth(req, res, a, path, url) {
    const p = url.searchParams;
    let m;
    if (path === '/auth/handoff') {
      const row = q('SELECT * FROM handoffs WHERE token = ?').get(digest(p.get('token') ?? ''));
      if (row) q('DELETE FROM handoffs WHERE token = ?').run(row.token);
      if (!row || row.expires_at < Date.now() || row.host !== a.t.host) return page(res, 400, 'That sign-in link has expired', 'Sign in again.', { href: '/login.html', label: 'Sign in' });
      startSession(res, row.user_id, { req, twoStep: !!row.two_step });
      return redirect(res, safeNext(p.get('next')));
    }
    if (path === '/auth/verify') {
      const row = q("SELECT * FROM password_tokens WHERE token = ? AND purpose = 'verify'").get(digest(p.get('token') ?? ''));
      if (!row || row.expires_at < Date.now()) return page(res, 400, 'That link has expired', 'Sign in and ask for a new one from your profile.', { href: '/login.html', label: 'Sign in' });
      q('DELETE FROM password_tokens WHERE token = ?').run(row.token);
      q('UPDATE users SET email_verified_at = ? WHERE id = ?').run(now(), row.user_id);
      // Activating an account signs them in here, unless someone else is signed in on this browser.
      if (!a.user || a.user.id === row.user_id) {
        const u = userById(row.user_id);
        if (!a.user) startSession(res, row.user_id, { req });
        if (u?.totp_on) return redirect(res, '/login.html?code=1');
        return redirect(res, '/?welcome=1');
      }
      return page(res, 200, 'Email confirmed', 'Thanks. Your email address is confirmed.', { href: '/', label: 'Go to Dashi' });
    }
    if (path === '/auth/switch') {
      if (!a.user) return redirect(res, `/login.html?next=${encodeURIComponent(`${path}${url.search}`)}`);
      const org = orgById(p.get('org') ?? '');
      if (!org || !(a.isSuper || (membership(a.user.id, org.id) && org.status === 'active'))) return page(res, 403, 'Not available', 'You aren’t a member of that organisation.');
      return handoff(res, a.user.id, hostOf(org), safeNext(p.get('next')), !!a.s?.two_step);
    }
    if (path === '/auth/root') {
      // Back to the platform's own site (the admin page), signed in.
      if (!a.user) return redirect(res, urlFor(config.baseDomain, '/login.html'));
      return handoff(res, a.user.id, config.baseDomain, '/', !!a.s?.two_step);
    }
    // A social network sending someone back after "Connect" in the Social Media Integrator (server/social.js).
    if ((m = path.match(/^\/auth\/social\/(\w+)\/callback$/))) {
      const r = await social.callback(m[1], p, a);
      if (r.location) return redirect(res, r.location);
      return page(res, 400, 'The connection didn’t finish', r.error ?? 'Start again from Channels.', { href: '/social.html#channels', label: 'Back to Channels' });
    }
    if ((m = path.match(/^\/auth\/(\w+)(\/callback)?$/)) && PROVIDERS[m[1]]) {
      const id = m[1];
      const provider = config.providers[id];
      if (!provider) return page(res, 404, `${PROVIDERS[id].label} sign-in is not set up`, `Ask the platform admin to add ${PROVIDERS[id].env.join(' and ')}.`);
      const redirectUri = urlFor(config.baseDomain, `/auth/${id}/callback`);
      if (!m[2]) {
        if (a.org && !orgPlan(a.org).features.socialLogin) return page(res, 403, `${PROVIDERS[id].label} sign-in isn’t on this plan`, `${a.org.name} signs in with a password.`, { href: '/login.html', label: 'Sign in' });
        const state = token();
        q('INSERT INTO oauth_states (state, data, expires_at) VALUES (?, ?, ?)').run(state, JSON.stringify({ host: a.t.host, next: safeNext(p.get('next')), provider: id }), Date.now() + 10 * 60_000);
        return redirect(res, authorizeUrl(provider, { redirectUri, state }));
      }
      const st = q('SELECT * FROM oauth_states WHERE state = ?').get(p.get('state') ?? '');
      if (st) q('DELETE FROM oauth_states WHERE state = ?').run(st.state);
      const saved = st ? JSON.parse(st.data) : null;
      if (!st || st.expires_at < Date.now() || !p.get('code') || (saved.provider ?? 'google') !== id) return page(res, 400, 'Sign-in didn’t finish', 'Try again.', { href: '/login.html', label: 'Sign in' });
      let info;
      try {
        info = await finish(provider, { code: p.get('code'), redirectUri });
      } catch (err) {
        console.warn(`Sign-in with ${provider.label} failed:`, err.message);
        return page(res, 502, `${provider.label} didn’t confirm the sign-in`, 'Try again in a moment.', { href: '/login.html', label: 'Sign in' });
      }
      if (!info.sub || !info.email || !info.verified) return page(res, 400, 'No verified email', `${provider.label} didn’t share a verified email address. Sign in another way, or check the email on that account.`);
      const linked = q('SELECT user_id FROM identities WHERE provider = ? AND subject = ?').get(id, String(info.sub));
      let user = linked ? userById(linked.user_id) : userByEmail(info.email);
      if (!user && info.email.toLowerCase() === config.superAdmin.email) user = ensureUser({ email: info.email, name: info.name, isSuper: true });
      if (!user) return page(res, 403, `No account for ${info.email}`, 'Ask your organisation’s admin to add you, with this email, to the staff list in Organisation settings.');
      if (!linked) q('INSERT OR IGNORE INTO identities (provider, subject, user_id) VALUES (?, ?, ?)').run(id, String(info.sub), user.id);
      q('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(now(), user.id);
      // Two-step sign-in still asks for the code, on the sign-in page, before admin rights.
      const back = knownHost(saved.host) ? saved.host : config.baseDomain;
      return handoff(res, user.id, back, user.totp_on ? `/login.html?${new URLSearchParams({ code: '1', next: saved.next })}` : saved.next);
    }
    throw new HttpError(404, 'Not found');
  }

  /**
   * A featured show as a .zip to listen to offline (see src/platform/showArchive.js).
   * Anyone can download a featured show that is on the public station;
   * members can download any show. Audio streams straight from disk into
   * the archive, so even a show of several GB needs no extra memory.
   */
  async function showZip(req, res, a, showId) {
    if (!a.org) return send(res, 404, 'Not found');
    const all = readDocs(a.org.id);
    const docs = a.member && modeOf(a, 'podcasts', all.org) !== 'public' ? all : publicDocs(all, today());
    const pods = docs.podcasts;
    const show = pods?.podcasts?.[showId];
    if (!show || (docs !== all && !show.featured)) return send(res, 404, 'Not found');
    const rowOf = (e) => (e.audio?.mediaId ? q('SELECT * FROM media WHERE id = ? AND org_id = ?').get(e.audio.mediaId, a.org.id) : null);
    const fileOf = (e) => {
      if (e.audio?.mediaId) return null;
      const rel = normalize(String(e.audio?.url ?? '')).replace(/^([/\\])+/, '');
      const file = join(config.root, rel);
      return rel.startsWith(`media${sep}`) && file.startsWith(join(config.root, 'media') + sep) ? file : null;
    };
    const sizes = new Map();
    const sizeOf = (e) => {
      if (!sizes.has(e.id)) {
        const row = rowOf(e);
        let n = -1;
        if (row) n = media.sizeOf(row);
        else { const f = fileOf(e); try { n = f ? statSync(f).size : -1; } catch { /* missing */ } }
        sizes.set(e.id, n);
      }
      return sizes.get(e.id);
    };
    const plan = showArchive({ doc: pods, org: docs.org, showId, today: today(), audioSize: sizeOf, sourceUrl: urlFor(a.t.host, `/?site#show=${showId}`) });
    const enc = new TextEncoder();
    const entries = [
      ...plan.texts.map((t) => { const data = enc.encode(t.text); return { name: t.name, size: data.length, data }; }),
      ...plan.binaries.map((b) => ({ name: b.name, size: b.bytes.length, data: b.bytes })),
      // Episodes whose audio is missing are left out rather than breaking the download.
      ...plan.audio.filter((x) => x.size >= 0).map((x) => ({ name: x.name, size: x.size, data: rowOf(x.episode) ? media.open(rowOf(x.episode)) : createReadStream(fileOf(x.episode), { highWaterMark: 1 << 20 }) })),
    ];
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-length': zipSize(entries),
      'content-disposition': `attachment; ${dispositionName(plan.filename)}`,
      'cache-control': a.member ? 'private, no-store' : 'public, max-age=600',
    });
    if (req.method === 'HEAD') return res.end();
    try {
      await pipeline(Readable.from(zipStream(entries, { crc: zlibCrc32 })), res);
    } catch (err) {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.warn('Show download stopped:', err.message);
      for (const e of entries) e.data.destroy?.();
    }
  }

  /* Files: the app's pages and modules, and uploaded media. */
  const PUBLIC_DIRS = ['src/', 'vendor/', 'media/', 'kit/'];
  function files(req, res, a, path) {
    let m;
    if ((m = path.match(/^\/media\/(media_[\w-]+)$/))) {
      const row = a.org && q('SELECT * FROM media WHERE id = ? AND org_id = ?').get(m[1], a.org.id);
      if (!row) return send(res, 404, 'Not found');
      if (!a.member && !mediaIsPublic(readDocs(a.org.id), row.id, today())) return send(res, 404, 'Not found');
      return media.serve(req, res, row, {
        type: row.mimetype, cache: a.member ? 'private, max-age=3600' : 'public, max-age=3600',
        // Audio, video, PDFs, images and plain text open in the browser; anything else downloads.
        disposition: `${/^(audio|image|video)\/|^application\/pdf|^text\/plain/.test(row.mimetype) && !new URL(req.url, 'http://x').searchParams.has('download') ? 'inline' : 'attachment'}; ${dispositionName(row.filename)}`,
      });
    }
    if ((m = path.match(/^\/podcasts\/([\w-]+)\.zip$/))) return showZip(req, res, a, m[1]);
    if (path === '/favicon.ico') return send(res, 204);
    if (path === '/') {
      // The root site is the platform's own page; an org's address is its app (for members) or its public site.
      // Visitors get Dashi's home page (home.html, built with the taste kit in kit/); anyone signed in gets the platform page.
      if (a.t.root) return a.user ? sendFile(req, res, join(config.root, 'platform.html')) : salesPage(req, res, 'home.html');
      if (!a.org) return page(res, 404, 'Nothing here yet', `There is no organisation at ${a.t.host}.`, { href: urlFor(config.baseDomain, '/'), label: 'Go to the platform' });
      const site = new URL(req.url, 'http://x').searchParams.has('site');
      return a.member && !site ? sendFile(req, res, join(config.root, 'index.html')) : sitePage(req, res, a);
    }
    if (path === '/site.html' && a.org) return sitePage(req, res, a);
    if (path === '/safe-ai.html' || path === '/home.html') return salesPage(req, res, path.slice(1));
    if (path === '/og/cover' && a.org) {
      // A preview's picture (server/sharePage.js): a public cover, as a file.
      const sp = new URL(req.url, 'http://x').searchParams;
      const c = coverOf(publicDocs(readDocs(a.org.id), today()), { res: sp.get('res'), toolbox: sp.get('toolbox') });
      if (!c) return send(res, 404, 'Not found');
      res.writeHead(200, { 'content-type': c.type, 'content-length': c.body.length, 'cache-control': 'public, max-age=3600' });
      return res.end(req.method === 'HEAD' ? undefined : c.body);
    }
    const rel = path.slice(1);
    const allowed = (/^[\w-]+\.(html|css)$/.test(rel) && rel !== 'index.html') || rel === 'index.html' || PUBLIC_DIRS.some((d) => rel.startsWith(d));
    if (!allowed) return send(res, 404, 'Not found');
    const file = normalize(join(config.root, rel));
    if (!file.startsWith(config.root.endsWith(sep) ? config.root : config.root + sep)) return send(res, 404, 'Not found');
    return sendFile(req, res, file);
  }

  /**
   * The public site page, with its link preview written in (server/sharePage.js). With &embed=1 any
   * site may frame it: an embed shows only public content, and a frame elsewhere never carries a
   * sign-in (the session cookie is SameSite=Lax), so it is what any visitor sees.
   */
  function sitePage(req, res, a) {
    const url = new URL(req.url, 'http://x');
    const params = Object.fromEntries(url.searchParams);
    let html;
    try { html = readFileSync(join(config.root, 'site.html'), 'utf8'); } catch { return send(res, 404, 'Not found'); }
    const origin = urlFor(a.t.host, '');
    const clean = new URLSearchParams(url.search);
    clean.delete('embed');
    const here = `${origin}${url.pathname}${clean.size ? `?${clean}` : ''}`;
    try { html = withPreview(html, previewOf(publicDocs(readDocs(a.org.id), today()), params, origin), here); } catch (e) { console.error('Link preview:', e.message); }
    if (params.embed === '1') {
      res.removeHeader('x-frame-options');
      res.setHeader('content-security-policy', CSP.replace("frame-ancestors 'self'", 'frame-ancestors *'));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }

  /**
   * Dashi's own static sales pages (home, safe AI) in the reader's language: the French copies are built
   * by scripts/sales-fr.js. The EN|FR switch shows only while French is on for the platform.
   */
  function salesPage(req, res, name) {
    const fr = currentLang() === 'fr';
    let html;
    try { html = readFileSync(join(config.root, fr ? name.replace(/\.html$/, '.fr.html') : name), 'utf8'); } catch { return send(res, 404, 'Not found'); }
    // A version saved in the page editor (Platform admin → Sales site → Pages) goes into the file's shell.
    const page = Object.keys(CMS_PAGES).find((k) => CMS_PAGES[k].file === name);
    const saved = page && platformDocOf('salesPages')?.[page]?.[fr ? 'fr' : 'en'];
    if (saved) try { html = composePage(html, saved); } catch (err) { console.error('Sales page:', err.message); }
    if (!pickable(platformLanguages()).includes('fr')) html = html.replace(/\s*<a class="nav__link nav__lang"[^>]*>[A-Z]{2}<\/a>/, '');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'Cookie, Accept-Language' });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }

  /** Every request runs with its reader's language, so errors and pages speak it (server/i18n.js). */
  function handle(req, res) {
    return withLang(langFor(req, { platform: platformLanguages() }), () => handleIn(req, res));
  }

  async function handleIn(req, res) {
    securityHeaders(res);
    const url = new URL(req.url, 'http://x');
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'Bad address');
    }
    // Place's street map (alpha 0.4 triage): OpenStreetMap's tile servers ask for a Referer and may refuse
    // tiles without one. Its page and MapLibre's worker send just the site's origin to other sites.
    if (path === '/place.html' || path === '/site.html' || path.startsWith('/vendor/maplibre/')) res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    try {
      // Where to report a security problem (RFC 9116), on every address, staging included.
      if (path === '/.well-known/security.txt' || path === '/security.txt') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'max-age=86400' });
        return res.end(req.method === 'HEAD' ? undefined : securityTxt(legalDoc().company, urlFor(config.baseDomain, '')));
      }
      if (config.stagingCode && (await stagingGate(req, res, path))) return;
      const a = access(req);
      setLang(langFor(req, { user: a.user, orgLanguages: a.org ? orgLanguageJson(a.org.id).languages : null, platform: platformLanguages() }));
      // ?lang=fr (the EN|FR switch on public pages): keep the visitor's pick on this device, then show the page without it.
      const pick = url.searchParams.get('lang');
      if (pick && req.method === 'GET' && !path.startsWith('/api/') && languageOf(pick)) {
        url.searchParams.delete('lang');
        res.writeHead(302, { location: `${path}${url.search}`, 'set-cookie': `dashi_lang=${pick}; Path=/; Max-Age=31536000; SameSite=Lax` });
        return res.end();
      }
      if (a.t.unknown) return page(res, 404, 'Unknown address', `This platform doesn’t serve ${a.t.host}.`);
      // An org that changed its address: the old one sends people on, for a while.
      if (a.t.movedTo) { res.writeHead(301, { location: urlFor(a.t.movedTo, `${path}${url.search}`) }); return res.end(); }
      if (path.startsWith('/api/')) {
        await api(req, res, a, path, url);
        // Every change made in the platform admin goes in the audit log.
        if (a.isSuper && path.startsWith('/api/admin/') && req.method !== 'GET' && res.statusCode < 400) audit(a, `${req.method} ${path}`, null, {}, req);
        return;
      }
      if (path.startsWith('/auth/')) return await auth(req, res, a, path, url);
      // A post's picture, public for 30 minutes under an unguessable name, for the networks that fetch it (Instagram, Threads).
      if (path.startsWith('/social-media/') && (req.method === 'GET' || req.method === 'HEAD')) return social.image(req, res, path);
      // LTI 1.3: the LMS starts sign-in and posts launches here, inside its own frame (server/lti.js).
      if (path.startsWith('/lti/')) return await lti.pages(req, res, a, path, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      if (path === '/lti.html') lti.frameable(res, a.org, url.searchParams.get('s'));
      return files(req, res, a, path);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) { console.error(err); recordError(db, err, req); }
      if (res.headersSent) return res.end();
      return path.startsWith('/api/') ? json(res, status, { error: status === 500 ? 'Something went wrong' : err.message }) : page(res, status, 'Something went wrong', status === 500 ? 'Try again in a moment.' : err.message);
    }
  }

  /**
   * A test server's access code (STAGING_ACCESS_CODE): until someone types it,
   * every address shows a small form. The cookie it sets holds only a hash.
   */
  const ACCESS = 'dashi_access';
  async function stagingGate(req, res, path) {
    const want = digest(`access:${config.stagingCode}`);
    if (parseCookies(req.headers.cookie)[ACCESS] === want) return false;
    if (path === '/staging-access' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) { chunks.push(c); if (chunks.length > 4) break; }
      const code = new URLSearchParams(Buffer.concat(chunks).toString('utf8').slice(0, 1000)).get('code') ?? '';
      bump(`access:${clientIp(req)}`, 20);
      const ok = code.length === config.stagingCode.length && timingSafeEqual(Buffer.from(code), Buffer.from(config.stagingCode));
      if (ok) {
        res.setHeader('set-cookie', cookie(ACCESS, want, { maxAge: 30 * 86400, secure: config.https }));
        redirect(res, '/');
        return true;
      }
    }
    if (path.startsWith('/api/')) { json(res, 401, { error: 'This is a test server. Enter its access code first.' }); return true; }
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashi test server</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 16px;color:#222">
<h1 style="font-size:24px">Dashi test server</h1><p>This server is for people testing Dashi. Type the access code you were given.</p>
<form method="post" action="/staging-access"><input name="code" type="password" autocomplete="off" aria-label="Access code" autofocus style="font:inherit;padding:8px;width:100%;box-sizing:border-box;border:1px solid #bbb;border-radius:8px">
<button style="margin-top:12px;font:inherit;padding:8px 16px;border:0;border-radius:8px;background:#1f6f5c;color:#fff">Continue</button></form></body></html>`);
    return true;
  }

  return { handle, social, xapi, media, createOrg, deleteOrg, ensureUser, syncStaff, writeDoc, readDocs, hostOf, knownHost, aiDigests };
}
