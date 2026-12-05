/**
 * Real posting for the Social Media Integrator (d, 2026-11-27: "a first actual
 * build"). The networks that let an organisation post with its own
 * credentials, without an app review first:
 *
 *   bluesky    a handle and an app password (Settings → App passwords), through the AT Protocol
 *   mastodon   the server's address and an access token (Preferences → Development → New application, scope write:statuses write:media)
 *   webhook    a URL that gets each post as JSON: Zapier, Make, Buffer, IFTTT or your own server
 *
 * Instagram, Facebook, LinkedIn, TikTok and YouTube need an approved app on
 * each network's developer platform; they stay in practice mode until then.
 *
 * Credentials never go into an org document: they are kept here, sealed with
 * AES-256-GCM under a server key (SOCIAL_SECRET_KEY, or a key file made once
 * in the data folder). Each post goes to each network at most once
 * (social_pushes), so the page and the scheduler can't post twice.
 *
 *   GET    /api/social/accounts            the org's live accounts (never the secrets)
 *   POST   /api/social/accounts/<network>  connect: checks the credentials with the network first
 *   DELETE /api/social/accounts/<network>  forget them
 *   POST   /api/social/accounts/<network>/check    check the credentials still work (posts nothing public;
 *                                                  a webhook gets a { event: 'dashi.social.ping' })
 *   POST   /api/social/accounts/<network>/options  { visibility } for Mastodon: public, unlisted or private
 *   POST   /api/social/push                { network, postId, text, title?, link?, image?: { dataUrl, alt } }
 *
 * Since 2026-12-05 Facebook Pages, Instagram, Threads and LinkedIn connect
 * with a button (OAuth, server/socialApps.js) once the platform admin has
 * made the network's developer app:
 *
 *   POST   /api/social/oauth/<network>/start     → { url } to send the person to
 *   GET    /auth/social/<network>/callback       ← the network sends them back here, on the platform's own address
 *   GET    /social-media/<token>.jpg             a picture, public for 30 minutes, for networks that fetch it (Instagram, Threads)
 *   GET|PUT /api/admin/social-apps               the platform admin's Social apps card (IDs shown, secrets never)
 */
import { createCipheriv, createDecipheriv, randomBytes, createHash, createHmac } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { HttpError, json, readJson } from './http.js';
import { OAUTH_NETWORKS, OAUTH_IDS } from './socialApps.js';

export const SOCIAL_SCHEMA = [
  `CREATE TABLE social_accounts (
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, network TEXT NOT NULL, handle TEXT NOT NULL,
     secret TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT, last_used_at TEXT, last_error TEXT,
     PRIMARY KEY (org_id, network));
   CREATE TABLE social_pushes (
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, post_id TEXT NOT NULL, network TEXT NOT NULL,
     permalink TEXT, remote_id TEXT, at TEXT NOT NULL, PRIMARY KEY (org_id, post_id, network));`,
];

export const LIVE_NETWORKS = ['bluesky', 'mastodon', 'webhook'];
// eslint-disable-next-line no-control-regex -- strips control characters on purpose
const clip = (s, n) => String(s ?? '').replace(/\u0000/g, '').trim().slice(0, n);
/** Mastodon's post visibility: public, unlisted (public but kept off timelines), or private (followers only). */
export const VISIBILITIES = ['public', 'unlisted', 'private'];
const visibilityOf = (v) => (VISIBILITIES.includes(v) ? v : 'public');
/** Characters as people count them (an emoji is one), which is how Bluesky counts its 300. */
export const graphemes = (s) => { try { return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(String(s ?? ''))].length; } catch { return [...String(s ?? '')].length; } };

/* ---------------------------------------------------------------- sealing */

export function sealer(dataDir, envKey = process.env.SOCIAL_SECRET_KEY) {
  let key;
  if (envKey) key = createHash('sha256').update(envKey).digest();
  else {
    const file = join(dataDir, 'social.key');
    if (!existsSync(file)) { writeFileSync(file, randomBytes(32)); try { chmodSync(file, 0o600); } catch { /* not here */ } }
    key = readFileSync(file);
  }
  return {
    seal(obj) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
    },
    open(str) {
      const buf = Buffer.from(str, 'base64');
      const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      d.setAuthTag(buf.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
    },
  };
}

/* ---------------------------------------------------------------- safe addresses */

const PRIVATE = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^::1$/, /^f[cd]/i, /^fe80/i, /^::$/, /^::ffff:(127|10|192\.168|169\.254)\./i];
/**
 * An address the server may send to: https (http only when local addresses
 * are allowed, for testing), and not a private or loopback address, so an
 * org can't point the server at its own network.
 */
export async function safeUrl(raw, { allowLocal = false, resolve = lookup } = {}) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw new HttpError(400, 'That isn’t a web address'); }
  if (u.protocol !== 'https:' && !(allowLocal && u.protocol === 'http:')) throw new HttpError(400, 'The address must start with https://');
  if (u.username || u.password) throw new HttpError(400, 'Leave the user name and password out of the address');
  if (!allowLocal) {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = isIP(host) ? [host] : (await resolve(host, { all: true }).catch(() => { throw new HttpError(400, `Couldn’t find ${host}`); })).map((x) => x.address);
    if (host === 'localhost' || ips.some((ip) => PRIVATE.some((re) => re.test(ip)))) throw new HttpError(400, 'That address is on a private network');
  }
  return u;
}

/* ---------------------------------------------------------------- text helpers */

/** Links and hashtags in a Bluesky post, with UTF-8 byte offsets as the AT Protocol wants. */
export function blueskyFacets(text) {
  const enc = new TextEncoder();
  const byteAt = (i) => enc.encode(text.slice(0, i)).length;
  const out = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g)) {
    out.push({ index: { byteStart: byteAt(m.index), byteEnd: byteAt(m.index + m[0].length) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,64})/gu)) {
    const start = m.index + m[1].length;
    out.push({ index: { byteStart: byteAt(start), byteEnd: byteAt(start + 1 + m[2].length) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[2] }] });
  }
  return out;
}
export const firstLink = (text) => String(text ?? '').match(/https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/)?.[0] ?? null;

/** A picture sent from the page: a PNG or JPEG data URL, at most 950 KB (Bluesky's limit is about 1 MB). */
export function pictureOf(image) {
  const m = String(image?.dataUrl ?? '').match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > 950_000) throw new HttpError(413, 'The picture is too big to post (over 950 KB)');
  return { type: m[1], bytes, alt: clip(image.alt, 1000) };
}

/* ---------------------------------------------------------------- the networks */

async function call(fetchImpl, url, { method = 'GET', headers = {}, body, what }) {
  let res;
  try { res = await fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(20_000) }); } catch (e) { throw new HttpError(502, `${what}: couldn’t reach it (${e.cause?.code ?? e.message})`); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) throw new HttpError(res.status === 401 || res.status === 403 ? 400 : 502, `${what}: ${data?.message ?? data?.error_description ?? data?.error ?? `it said ${res.status}`}`);
  return data ?? {};
}

export const NETWORK_CLIENTS = {
  bluesky: {
    label: 'Bluesky',
    async connect(body, { fetchImpl, check }) {
      const identifier = clip(body.identifier ?? body.handle, 200).replace(/^@/, '');
      const password = clip(body.password, 200);
      const service = (await check(body.service || 'https://bsky.social')).origin;
      if (!identifier || !password) throw new HttpError(400, 'Give the handle and an app password');
      const s = await call(fetchImpl, `${service}/xrpc/com.atproto.server.createSession`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }), what: 'Bluesky' });
      return { handle: `@${s.handle ?? identifier}`, secret: { identifier, password, service } };
    },
    async check(secret, { fetchImpl }) {
      const s = await call(fetchImpl, `${secret.service}/xrpc/com.atproto.server.createSession`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: secret.identifier, password: secret.password }), what: 'Bluesky' });
      return { handle: `@${s.handle ?? secret.identifier}` };
    },
    async push(secret, post, { fetchImpl }) {
      const what = 'Bluesky';
      const n = graphemes(post.text);
      if (n > 300) throw new HttpError(400, `Bluesky: the post is ${n} characters, and Bluesky takes 300. Shorten it on the Bluesky tab.`);
      const s = await call(fetchImpl, `${secret.service}/xrpc/com.atproto.server.createSession`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: secret.identifier, password: secret.password }), what });
      const auth = { authorization: `Bearer ${s.accessJwt}` };
      const record = { $type: 'app.bsky.feed.post', text: post.text, createdAt: new Date().toISOString(), langs: ['en'] };
      const facets = blueskyFacets(post.text);
      if (facets.length) record.facets = facets;
      const pic = pictureOf(post.image);
      if (pic) {
        const up = await call(fetchImpl, `${secret.service}/xrpc/com.atproto.repo.uploadBlob`, { method: 'POST', headers: { ...auth, 'content-type': pic.type }, body: pic.bytes, what });
        record.embed = { $type: 'app.bsky.embed.images', images: [{ image: up.blob, alt: pic.alt }] };
      } else if (post.link) {
        record.embed = { $type: 'app.bsky.embed.external', external: { uri: post.link, title: clip(post.title, 300) || post.link, description: clip(post.text, 300) } };
      }
      const r = await call(fetchImpl, `${secret.service}/xrpc/com.atproto.repo.createRecord`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ repo: s.did, collection: 'app.bsky.feed.post', record }), what });
      const rkey = String(r.uri ?? '').split('/').pop();
      return { permalink: `https://bsky.app/profile/${s.handle}/post/${rkey}`, remoteId: r.uri };
    },
  },
  mastodon: {
    label: 'Mastodon',
    async connect(body, { fetchImpl, check }) {
      const raw = clip(body.instance, 300);
      const instance = (await check(/^https?:\/\//.test(raw) ? raw : `https://${raw}`)).origin;
      const token = clip(body.token, 500);
      if (!token) throw new HttpError(400, 'Give the access token');
      const me = await call(fetchImpl, `${instance}/api/v1/accounts/verify_credentials`, { headers: { authorization: `Bearer ${token}` }, what: 'Mastodon' });
      return { handle: `@${me.acct ?? me.username}@${new URL(instance).host}`, secret: { instance, token, visibility: visibilityOf(body.visibility) } };
    },
    async check(secret, { fetchImpl }) {
      const me = await call(fetchImpl, `${secret.instance}/api/v1/accounts/verify_credentials`, { headers: { authorization: `Bearer ${secret.token}` }, what: 'Mastodon' });
      return { handle: `@${me.acct ?? me.username}@${new URL(secret.instance).host}` };
    },
    async push(secret, post, { fetchImpl }) {
      const what = 'Mastodon';
      const auth = { authorization: `Bearer ${secret.token}` };
      const mediaIds = [];
      const pic = pictureOf(post.image);
      if (pic) {
        const form = new FormData();
        form.append('file', new Blob([pic.bytes], { type: pic.type }), pic.type === 'image/png' ? 'post.png' : 'post.jpg');
        if (pic.alt) form.append('description', pic.alt);
        const m = await call(fetchImpl, `${secret.instance}/api/v2/media`, { method: 'POST', headers: auth, body: form, what });
        mediaIds.push(m.id);
      }
      const r = await call(fetchImpl, `${secret.instance}/api/v1/statuses`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': post.idempotencyKey }, body: JSON.stringify({ status: post.text, media_ids: mediaIds, visibility: visibilityOf(secret.visibility) }), what });
      return { permalink: r.url ?? null, remoteId: r.id ?? null };
    },
  },
  webhook: {
    label: 'Webhook',
    async connect(body, { check }) {
      const u = await check(body.url);
      const signingSecret = clip(body.signingSecret, 200);
      return { handle: u.host, secret: { url: u.href, signingSecret } };
    },
    async check(secret, { fetchImpl, check }) {
      await check(secret.url);
      const payload = JSON.stringify({ event: 'dashi.social.ping', sentAt: new Date().toISOString() });
      const headers = { 'content-type': 'application/json', 'user-agent': 'Dashi-Social/1.0' };
      if (secret.signingSecret) headers['x-dashi-signature'] = `sha256=${createHmac('sha256', secret.signingSecret).update(payload).digest('hex')}`;
      await call(fetchImpl, secret.url, { method: 'POST', headers, body: payload, what: 'The webhook' });
      return { handle: new URL(secret.url).host };
    },
    async push(secret, post, { fetchImpl, check }) {
      await check(secret.url);
      const payload = JSON.stringify({ event: 'dashi.social.post', postId: post.postId, title: post.title || null, text: post.text, link: post.link, image: post.image?.dataUrl ? { dataUrl: post.image.dataUrl, alt: post.image.alt ?? '' } : null, sentAt: new Date().toISOString() });
      const headers = { 'content-type': 'application/json', 'user-agent': 'Dashi-Social/1.0', 'idempotency-key': post.idempotencyKey };
      if (secret.signingSecret) headers['x-dashi-signature'] = `sha256=${createHmac('sha256', secret.signingSecret).update(payload).digest('hex')}`;
      const r = await call(fetchImpl, secret.url, { method: 'POST', headers, body: payload, what: 'The webhook' });
      return { permalink: r.url ?? r.permalink ?? null, remoteId: r.id ?? null };
    },
  },
};

/* ---------------------------------------------------------------- routes and the scheduler */

/** Networks that connect with a username and secret pasted on the page, or with a button. */
export const clientOf = (network) => NETWORK_CLIENTS[network] ?? OAUTH_NETWORKS[network] ?? null;
export const labelOf = (network) => clientOf(network)?.label ?? network;

export const NOT_ON_PLAN = 'Posting for real comes with the Organization plan and up. You can still practise every step here.';

/**
 * mayPost(a) says whether a person may post for their org (they can write the
 * social document). mayGoLive(orgId) says whether the org's plan includes
 * posting for real (the liveSocial feature); without it the org can still
 * practise, and its connected accounts stay but nothing is sent.
 * platformOrigin() is the platform's own address (where networks send people
 * back); backTo(host, path) is the address on the org's host to return to, or
 * null if the host isn't one of ours. media is the org's stored files, for
 * posts that carry a video: { row(orgId, id), open(row), serve(req, res, row, opts) }.
 * fetchImpl, allowLocal and env are for tests.
 */
export function socialRoutes({ q, now, dataDir, mayPost, mayGoLive = /** @type {(orgId: string) => boolean} */ (() => true), fetchImpl = fetch, allowLocal = false, envKey, env = process.env,
  platformOrigin = () => '', media = null, backTo = /** @type {(host: string, path: string) => string} */ (() => null), audit = /** @type {(who: object, action: string) => void} */ (() => {}) }) {
  const box = sealer(dataDir, envKey);
  const check = (raw) => safeUrl(raw, { allowLocal });
  const account = (orgId, network) => q('SELECT * FROM social_accounts WHERE org_id = ? AND network = ?').get(orgId, network);

  /* ------------------------------------------------ the developer apps (OAuth networks) */
  const appSecretName = (network) => `social_app_${network}`;
  /** The app's ID and secret: a Fly secret wins, else the pair pasted into Platform admin → Social apps. */
  function appCreds(network) {
    const n = OAUTH_NETWORKS[network];
    if (!n) return null;
    for (const pair of [n.env, n.fallbackEnv].filter(Boolean)) {
      const [id, secret] = pair.map((k) => env[k]);
      if (id && secret) return { id, secret, source: 'env', envNames: pair };
    }
    const r = q('SELECT sealed, set_at, set_by FROM platform_secrets WHERE name = ?').get(appSecretName(network));
    if (!r) return null;
    try { const v = box.open(r.sealed); return v.id && v.secret ? { id: v.id, secret: v.secret, source: 'pasted', setAt: r.set_at, setBy: r.set_by } : null; } catch { return null; }
  }
  const redirectUri = (network) => `${platformOrigin().replace(/\/+$/, '')}/auth/social/${network}/callback`;
  /** Every network that can post for real on this server right now. */
  const liveNetworks = () => [...LIVE_NETWORKS, ...OAUTH_IDS.filter((n) => appCreds(n))];

  /* ------------------------------------------------ pictures the networks fetch themselves */
  const images = new Map();
  /** Instagram and Threads fetch a picture from an address; it is public for 30 minutes, under an unguessable name. */
  function publicImage(pic) {
    const t = randomBytes(18).toString('base64url');
    for (const [k, v] of images) if (v.expires < Date.now()) images.delete(k);
    images.set(t, { bytes: pic.bytes, type: pic.type, expires: Date.now() + 30 * 60_000 });
    return `${platformOrigin().replace(/\/+$/, '')}/social-media/${t}.${pic.type === 'image/png' ? 'png' : 'jpg'}`;
  }
  /** A video kept in the org's media, lent to a network the same way for two hours (they take their time fetching). */
  function publicVideo(row) {
    const t = randomBytes(18).toString('base64url');
    images.set(t, { row, type: row.mimetype, expires: Date.now() + 120 * 60_000 });
    return `${platformOrigin().replace(/\/+$/, '')}/social-media/${t}.${row.mimetype === 'video/webm' ? 'webm' : 'mp4'}`;
  }
  /** The video a post carries, as the networks want it: an address to fetch, or the file itself. */
  function videoOf(orgId, v) {
    const id = clip(v?.mediaId, 80);
    if (!id) return null;
    const row = media?.row(orgId, id);
    if (!row || !/^video\/(mp4|webm)$/.test(row.mimetype)) throw new HttpError(400, 'The post’s video isn’t in your media any more. Make it again.');
    return { type: row.mimetype, size: row.size, name: row.filename, width: Number(v.width) || 0, height: Number(v.height) || 0, duration: Number(v.duration) || 0,
      url: () => publicVideo(row), stream: () => media.open(row) };
  }
  function image(req, res, path) {
    const m = path.match(/^\/social-media\/([\w-]{20,40})\.(jpg|png|mp4|webm)$/);
    const hit = m && images.get(m[1]);
    if (!hit || hit.expires < Date.now()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    if (hit.row) return media.serve(req, res, hit.row, { type: hit.type, cache: 'no-store', disposition: 'inline' });
    res.writeHead(200, { 'content-type': hit.type, 'content-length': hit.bytes.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return res.end(req.method === 'HEAD' ? undefined : hit.bytes);
  }

  const ctxFor = (network) => ({ fetchImpl, check, creds: appCreds(network), picture: pictureOf, publicImage });

  /** Tokens that last 60 days (Instagram, Threads) are renewed when ten days are left; others say when to reconnect. */
  async function freshSecret(orgId, network, secret) {
    const c = clientOf(network);
    if (!c?.refresh || !secret.expiresAt || new Date(secret.expiresAt).getTime() - Date.now() > (c.refreshWithin ?? 10 * 864e5)) return secret;
    try {
      const next = await c.refresh(secret, ctxFor(network));
      q('UPDATE social_accounts SET secret = ? WHERE org_id = ? AND network = ?').run(box.seal(next), orgId, network);
      return next;
    } catch { return secret; }
  }

  /** Post one thing to one network, once. */
  async function pushOne(orgId, network, post) {
    const done = q('SELECT permalink, remote_id, at FROM social_pushes WHERE org_id = ? AND post_id = ? AND network = ?').get(orgId, post.postId, network);
    if (done) return { permalink: done.permalink, remoteId: done.remote_id, at: done.at, already: true };
    const acc = account(orgId, network);
    if (!acc) throw new HttpError(400, `${labelOf(network)} isn’t connected`);
    if (!mayGoLive(orgId)) throw new HttpError(402, NOT_ON_PLAN);
    if (OAUTH_NETWORKS[network] && !appCreds(network)) throw new HttpError(400, `${labelOf(network)} isn’t set up on this server any more. Ask the platform admin about Platform admin → Social apps.`);
    const text = clip(post.text, 10_000);
    if (!text && !post.image && !post.video) throw new HttpError(400, 'The post is empty');
    const video = videoOf(orgId, post.video);
    if (clientOf(network).videoOnly && !video) throw new HttpError(400, `${labelOf(network)} takes video only. Make a video from a slideshow episode first.`);
    const full = { ...post, video, text, link: post.link ?? firstLink(text), idempotencyKey: `${post.postId}:${network}` };
    try {
      const secret = await freshSecret(orgId, network, box.open(acc.secret));
      const r = await clientOf(network).push(secret, full, ctxFor(network));
      const at = now();
      q('INSERT OR IGNORE INTO social_pushes (org_id, post_id, network, permalink, remote_id, at) VALUES (?, ?, ?, ?, ?, ?)').run(orgId, post.postId, network, r.permalink, r.remoteId ? String(r.remoteId) : null, at);
      q('UPDATE social_accounts SET last_used_at = ?, last_error = NULL WHERE org_id = ? AND network = ?').run(at, orgId, network);
      return { ...r, at };
    } catch (e) {
      q('UPDATE social_accounts SET last_error = ? WHERE org_id = ? AND network = ?').run(clip(e.message, 300), orgId, network);
      throw e;
    }
  }

  /** What the page may know about an account's sealed part: options, the Page list, when it runs out. Never a token. */
  function viewOf(r) {
    let s;
    try { s = box.open(r.secret); } catch { return {}; }
    const out = {};
    if (r.network === 'mastodon') out.visibility = visibilityOf(s.visibility);
    if (s.expiresAt) out.expiresAt = s.expiresAt;
    if (clientOf(r.network)?.view) Object.assign(out, clientOf(r.network).view(s));
    if (OAUTH_NETWORKS[r.network]) out.oauth = true;
    return out;
  }

  async function handle(req, res, a, path) {
    if (!path.startsWith('/api/social/')) return false;
    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');
    const method = req.method;
    const ready = liveNetworks();
    let m;
    if (path === '/api/social/accounts' && method === 'GET') {
      const rows = q('SELECT network, handle, secret, created_at, last_used_at, last_error FROM social_accounts WHERE org_id = ?').all(a.org.id);
      return json(res, 200, {
        live: ready, allowed: !!mayGoLive(a.org.id), visibilities: VISIBILITIES,
        // Networks that connect with a button, and whether this server has their app yet.
        oauth: Object.fromEntries(OAUTH_IDS.map((n) => [n, { ready: !!appCreds(n) }])),
        accounts: rows.map((r) => ({ network: r.network, handle: r.handle, connectedAt: r.created_at, lastUsedAt: r.last_used_at, lastError: r.last_error, ...viewOf(r) })),
      });
    }
    if (!mayPost(a)) throw new HttpError(403, 'You can look at the Social Media Integrator, but not post for your organisation');
    // Unplugging an account is always allowed; anything that reaches a network needs the plan.
    if (!mayGoLive(a.org.id) && !(method === 'DELETE' && /^\/api\/social\/accounts\/\w+$/.test(path))) throw new HttpError(402, NOT_ON_PLAN);
    if ((m = path.match(/^\/api\/social\/oauth\/(\w+)\/start$/)) && method === 'POST') {
      const network = m[1];
      const n = OAUTH_NETWORKS[network];
      if (!n) throw new HttpError(404, 'That network connects another way');
      const creds = appCreds(network);
      if (!creds) throw new HttpError(409, `${n.label} isn’t set up on this server yet. The platform admin adds its app in Platform admin → Social apps.`);
      const state = randomBytes(24).toString('base64url');
      q('DELETE FROM oauth_states WHERE expires_at < ?').run(Date.now());
      q('INSERT INTO oauth_states (state, data, expires_at) VALUES (?, ?, ?)').run(state, JSON.stringify({ kind: 'social', network, orgId: a.org.id, userId: a.user?.id ?? null, who: a.user?.email ?? null, host: a.t?.host ?? null }), Date.now() + 15 * 60_000);
      return json(res, 200, { url: n.authorize(creds, { redirectUri: redirectUri(network), state }) });
    }
    if ((m = path.match(/^\/api\/social\/accounts\/(\w+)\/(check|options)$/)) && method === 'POST') {
      const [, network, what] = m;
      const acc = ready.includes(network) ? account(a.org.id, network) : null;
      if (!acc) throw new HttpError(404, `${labelOf(network)} isn’t connected`);
      const secret = box.open(acc.secret);
      if (what === 'options') {
        const body = await readJson(req, 2_000);
        let handle = acc.handle;
        if (network === 'mastodon') secret.visibility = visibilityOf(body?.visibility);
        else if (clientOf(network)?.options) handle = clientOf(network).options(secret, body).handle ?? acc.handle;
        else throw new HttpError(400, `${labelOf(network)} has no options here`);
        q('UPDATE social_accounts SET secret = ?, handle = ? WHERE org_id = ? AND network = ?').run(box.seal(secret), handle, a.org.id, network);
        return json(res, 200, { network, handle, ...viewOf({ network, secret: box.seal(secret) }) });
      }
      try {
        const r = await clientOf(network).check(await freshSecret(a.org.id, network, secret), ctxFor(network));
        q('UPDATE social_accounts SET handle = ?, last_error = NULL WHERE org_id = ? AND network = ?').run(r.handle ?? acc.handle, a.org.id, network);
        return json(res, 200, { network, ok: true, handle: r.handle ?? acc.handle, checkedAt: now() });
      } catch (e) {
        q('UPDATE social_accounts SET last_error = ? WHERE org_id = ? AND network = ?').run(clip(e.message, 300), a.org.id, network);
        throw e;
      }
    }
    if ((m = path.match(/^\/api\/social\/accounts\/(\w+)$/))) {
      const network = m[1];
      if (method === 'DELETE' && clientOf(network)) {
        q('DELETE FROM social_accounts WHERE org_id = ? AND network = ?').run(a.org.id, network);
        return json(res, 200, { ok: true });
      }
      if (!ready.includes(network)) throw new HttpError(404, 'That network can’t be connected for real yet');
      if (method === 'POST') {
        if (OAUTH_NETWORKS[network]) throw new HttpError(400, `${labelOf(network)} connects with its Connect button`);
        const body = await readJson(req, 10_000);
        const { handle, secret } = await NETWORK_CLIENTS[network].connect(body ?? {}, ctxFor(network));
        save(a.org.id, network, handle, secret, a.user?.email ?? null);
        return json(res, 201, { network, handle, connectedAt: now() });
      }
    }
    if (path === '/api/social/push' && method === 'POST') {
      const body = await readJson(req, 2_000_000);
      const network = String(body?.network ?? '');
      if (!ready.includes(network)) throw new HttpError(400, 'Not a network Dashi posts to yet');
      const postId = clip(body?.postId, 80);
      if (!postId) throw new HttpError(400, 'Which post?');
      const r = await pushOne(a.org.id, network, { postId, text: body.text, title: clip(body.title, 300), link: body.link ? (await check(body.link)).href : null, image: body.image ?? null, video: body.video ?? null });
      return json(res, 200, r);
    }
    throw new HttpError(404, 'Not here');
  }

  function save(orgId, network, handle, secret, by) {
    q(`INSERT INTO social_accounts (org_id, network, handle, secret, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (org_id, network) DO UPDATE SET handle = excluded.handle, secret = excluded.secret, created_at = excluded.created_at, created_by = excluded.created_by, last_error = NULL`)
      .run(orgId, network, handle, box.seal(secret), now(), by);
  }

  /**
   * The network sends the person back here, on the platform's own address,
   * with a code. Swap it for the account's token, keep it sealed for the org
   * that started, and send the person back to that org's Channels.
   * a is who is asking (their host, user and org).
   * Returns { location } for the caller to redirect to, or { error, location? }.
   */
  async function callback(network, params, a = {}) {
    const n = OAUTH_NETWORKS[network];
    const st = q('SELECT * FROM oauth_states WHERE state = ?').get(params.get('state') ?? '');
    let saved = null;
    try { saved = st ? JSON.parse(st.data) : null; } catch { /* not ours */ }
    if (!n || !saved || saved.kind !== 'social' || saved.network !== network || st.expires_at < Date.now()) {
      if (st) q('DELETE FROM oauth_states WHERE state = ?').run(st.state);
      return { error: 'That connection link has run out. Start again from Channels.' };
    }
    // Finish on the org's own address, where the person who pressed Connect is signed in:
    // a link made in one org can't be finished by someone else's browser.
    const home = backTo(saved.host, `/auth/social/${network}/callback?${params}`);
    if (a.t?.host && saved.host && a.t.host !== saved.host && new URL(home).hostname !== a.t.host) return { location: home };
    q('DELETE FROM oauth_states WHERE state = ?').run(st.state);
    if (!a.user?.id || a.user.id !== saved.userId || a.org?.id !== saved.orgId) return { error: 'Finish connecting in the same browser, signed in as the person who pressed Connect.' };
    const back = (query) => backTo(saved.host, `/social.html?${new URLSearchParams(query)}#channels`);
    if (params.get('error') || !params.get('code')) return { location: back({ social_error: clip(params.get('error_description') || params.get('error') || 'cancelled', 200), network }) };
    if (!mayGoLive(saved.orgId)) return { location: back({ social_error: NOT_ON_PLAN, network }) };
    const creds = appCreds(network);
    if (!creds) return { location: back({ social_error: `${n.label} isn’t set up on this server`, network }) };
    try {
      const { handle, secret } = await n.finish(creds, { code: params.get('code'), redirectUri: redirectUri(network) }, ctxFor(network));
      save(saved.orgId, network, handle, secret, saved.who);
      audit({ orgId: saved.orgId, who: saved.who }, `Social: ${n.label} connected as ${handle}`);
      return { location: back({ connected: network }) };
    } catch (e) {
      return { location: back({ social_error: clip(e.message, 300), network }) };
    }
  }

  /** Platform admin → Social apps: which apps are set, where from, and the redirect address to give each network. */
  async function admin(req, res, a, path) {
    if (path !== '/api/admin/social-apps') return false;
    const view = () => OAUTH_IDS.map((network) => {
      const n = OAUTH_NETWORKS[network];
      const c = appCreds(network);
      return { network, label: n.label, app: n.app, console: n.console, scope: n.scope, env: n.env, redirectUri: redirectUri(network),
        set: !!c, source: c?.source ?? null, appId: c?.id ?? null, setAt: c?.setAt ?? null, setBy: c?.setBy ?? null };
    });
    if (req.method === 'GET') return json(res, 200, { apps: view() });
    if (req.method === 'PUT') {
      const body = await readJson(req, 4000);
      const network = String(body?.network ?? '');
      if (!OAUTH_NETWORKS[network]) throw new HttpError(400, 'Which network?');
      if (body.clear) {
        q('DELETE FROM platform_secrets WHERE name = ?').run(appSecretName(network));
        return json(res, 200, { apps: view() });
      }
      const id = clip(body.appId, 200);
      const secret = clip(body.appSecret, 400);
      if (!/^[\w.-]{4,200}$/.test(id)) throw new HttpError(400, 'The app ID doesn’t look right');
      if (secret.length < 8 || /\s/.test(secret)) throw new HttpError(400, 'The app secret doesn’t look right');
      q(`INSERT INTO platform_secrets (name, sealed, hint, set_at, set_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET sealed = excluded.sealed, hint = excluded.hint, set_at = excluded.set_at, set_by = excluded.set_by`)
        .run(appSecretName(network), box.seal({ id, secret }), `…${secret.slice(-4)}`, now(), a.user?.name || a.user?.email || null);
      return json(res, 200, { apps: view() });
    }
    throw new HttpError(405, 'Not here');
  }

  /**
   * Scheduled posts go out on time even with nobody on the page: once a
   * minute, each org with a live account gets its due posts sent to its live
   * networks (text and link; pictures go when posted from the page).
   */
  async function sweep({ readDoc, writeDoc, textFor, nowDate = new Date() }) {
    const orgs = q('SELECT DISTINCT org_id FROM social_accounts').all().map((r) => r.org_id).filter((id) => mayGoLive(id));
    const ready = new Set(liveNetworks());
    // Scheduled posts go as words and link, or with their video (it is in the org's media). Pictures are drawn on the page,
    // so a network that must have one waits for the page.
    const hasVideo = (p) => p.media?.kind === 'video' && !!p.media.mediaId;
    const canGo = (p, n) => (n === 'instagram' || clientOf(n)?.videoOnly ? hasVideo(p) : true);
    for (const orgId of orgs) {
      const doc = readDoc(orgId, 'social');
      if (!doc?.posts) continue;
      const connected = new Set(q('SELECT network FROM social_accounts WHERE org_id = ?').all(orgId).map((r) => r.network).filter((n) => ready.has(n)));
      let changed = false;
      for (const p of Object.values(doc.posts)) {
        if (p.status !== 'scheduled' || !p.scheduledAt || new Date(p.scheduledAt) > nowDate) continue;
        const live = new Set([...connected].filter((n) => canGo(p, n)));
        const nets = (p.networks ?? []).filter((n) => live.has(n) && !p.results?.[n]?.at);
        if (!nets.length) continue;
        p.results ??= {};
        const failed = [];
        for (const n of nets) {
          try {
            const r = await pushOne(orgId, n, { postId: p.id, text: textFor(p, n, doc.settings ?? {}), title: p.title, video: hasVideo(p) ? { mediaId: p.media.mediaId, width: p.media.width, height: p.media.height, duration: p.media.duration } : null });
            p.results[n] = { permalink: r.permalink, at: r.at, live: true };
          } catch (e) { failed.push(n); p.results[n] = { error: clip(e.message, 300), at: now(), live: true }; }
        }
        // The page sends any practice networks (and Instagram, which needs the picture) the next time someone opens it.
        const rest = (p.networks ?? []).filter((n) => !live.has(n));
        if (!rest.length) { p.status = failed.length === nets.length ? 'failed' : 'posted'; p.postedAt = now(); p.failed = failed; }
        changed = true;
      }
      if (changed) writeDoc(orgId, 'social', doc);
    }
  }

  return { handle, admin, callback, image, pushOne, sweep, sealer: box, appCreds, liveNetworks };
}
