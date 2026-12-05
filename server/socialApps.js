/**
 * The networks that connect through a "Connect" button (OAuth), for the
 * Social Media Integrator (d, 2026-12-05: "make them real").
 *
 * Each needs a developer app that the platform admin makes once, on the
 * network's own site, for the whole platform. Until Meta or LinkedIn
 * approve the app for everyone, it works for the people who have a role on
 * it (Meta's Development mode) or for the member who signs in (LinkedIn's
 * self-serve Share on LinkedIn). That is enough for an organisation running
 * its own new accounts, which is what d is trying first.
 *
 *   facebook   a Facebook Page          (Meta app, "Manage everything on your Page" use case)
 *   instagram  an Instagram professional account (Meta app, "Instagram API with Instagram Login")
 *   threads    a Threads profile        (Meta app, "Access the Threads API" use case)
 *   linkedin   the member's own profile (LinkedIn app, Share on LinkedIn + Sign In with OpenID Connect)
 *
 * The app's ID and secret come from the environment (a Fly secret) or are
 * pasted into Platform admin → Social apps, where they are sealed like the
 * Stripe keys. The redirect address to give each network is
 *   https://<BASE_DOMAIN>/auth/social/<network>/callback
 *
 * A network module here has:
 *   authorize(creds, { redirectUri, state })   where to send the person
 *   finish(creds, { code, redirectUri }, ctx) → { handle, secret }
 *   check(secret, ctx) → { handle }
 *   push(secret, post, ctx) → { permalink, remoteId }
 *   refresh?(secret, ctx) → secret            (tokens that last 60 days and can be renewed)
 * ctx carries fetchImpl, creds and publicImage(pic) → a short-lived public address for a picture.
 */
import { createHmac } from 'node:crypto';
import { HttpError } from './http.js';

export const META_VERSION = 'v25.0';
// Threads moved to threads.com in 2025; Meta's docs give these hosts (checked 2026-12-05).
export const THREADS_GRAPH = 'https://graph.threads.com';
export const LINKEDIN_VERSION = '202611';
const FB = `https://graph.facebook.com/${META_VERSION}`;
const IG = `https://graph.instagram.com/${META_VERSION}`;
const DAY = 864e5;

// eslint-disable-next-line no-control-regex -- strips control characters on purpose
const clip = (s, n) => String(s ?? '').replace(/\u0000/g, '').trim().slice(0, n);
const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]));
const expiresAt = (seconds, fallbackDays = 60) => new Date(Date.now() + (Number(seconds) > 0 ? Number(seconds) * 1000 : fallbackDays * DAY)).toISOString();

/** A call to a network: JSON back, or a plain error that says which network and why. */
export async function request(fetchImpl, url, { method = 'GET', headers = {}, body = undefined, what, raw = false }) {
  let res;
  try { res = await fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(30_000) }); } catch (e) { throw new HttpError(502, `${what}: couldn’t reach it (${e.cause?.code ?? e.message})`); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error_message ?? data?.message ?? data?.error_description ?? (typeof data?.error === 'string' ? data.error : null) ?? `it said ${res.status}`;
    throw new HttpError(res.status === 401 || res.status === 403 ? 400 : 502, `${what}: ${msg}`);
  }
  return raw ? { data: data ?? {}, headers: res.headers } : (data ?? {});
}

/** Meta's appsecret_proof ties a call to this app, so a token copied elsewhere is no use. */
const proof = (creds, token) => createHmac('sha256', creds.secret).update(token).digest('hex');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Wait for an Instagram or Threads container to be ready (pictures usually are within seconds). */
async function waitReady(fetchImpl, url, what, { field = 'status_code', tries = 6, pause = 1500 } = {}) {
  for (let i = 0; i < tries; i++) {
    const s = await request(fetchImpl, url, { what });
    const st = s[field] ?? s.status;
    if (st === 'FINISHED' || st === 'PUBLISHED' || st == null) return;
    if (st === 'ERROR' || st === 'EXPIRED') throw new HttpError(502, `${what}: the network couldn’t use the picture (${s.error_message ?? st})`);
    await sleep(pause);
  }
}

export const OAUTH_NETWORKS = {
  facebook: {
    label: 'Facebook',
    app: 'Meta app (Facebook Pages)',
    env: ['SOCIAL_FACEBOOK_APP_ID', 'SOCIAL_FACEBOOK_APP_SECRET'],
    fallbackEnv: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
    console: 'https://developers.facebook.com/apps/',
    scope: 'pages_show_list,pages_manage_posts,pages_read_engagement',
    authorize(creds, { redirectUri, state }) {
      return `https://www.facebook.com/${META_VERSION}/dialog/oauth?${form({ client_id: creds.id, redirect_uri: redirectUri, state, scope: this.scope, response_type: 'code' })}`;
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const what = 'Facebook';
      const short = await request(fetchImpl, `${FB}/oauth/access_token?${form({ client_id: creds.id, client_secret: creds.secret, redirect_uri: redirectUri, code })}`, { what });
      // A long-lived person token makes Page tokens that don't run out.
      const long = await request(fetchImpl, `${FB}/oauth/access_token?${form({ grant_type: 'fb_exchange_token', client_id: creds.id, client_secret: creds.secret, fb_exchange_token: short.access_token })}`, { what });
      const pages = await request(fetchImpl, `${FB}/me/accounts?${form({ fields: 'id,name,access_token', limit: 50, access_token: long.access_token, appsecret_proof: proof(creds, long.access_token) })}`, { what });
      const list = (pages.data ?? []).filter((p) => p.id && p.access_token).map((p) => ({ id: String(p.id), name: clip(p.name, 120), token: p.access_token }));
      if (!list.length) throw new HttpError(400, 'Facebook: no Page came back. Make a Facebook Page for the organisation first, then tick it when Facebook asks which Pages Dashi may use.');
      return { handle: list[0].name, secret: { pages: list, pageId: list[0].id } };
    },
    page(secret) {
      const p = secret.pages?.find((x) => x.id === secret.pageId) ?? secret.pages?.[0];
      if (!p) throw new HttpError(400, 'Facebook: no Page is chosen. Connect again.');
      return p;
    },
    async check(secret, { fetchImpl, creds }) {
      const p = this.page(secret);
      const me = await request(fetchImpl, `${FB}/${p.id}?${form({ fields: 'id,name', access_token: p.token, appsecret_proof: proof(creds, p.token) })}`, { what: 'Facebook' });
      return { handle: me.name ?? p.name };
    },
    async push(secret, post, { fetchImpl, creds, picture }) {
      const what = 'Facebook';
      const p = this.page(secret);
      const auth = { access_token: p.token, appsecret_proof: proof(creds, p.token) };
      const pic = picture(post.image);
      if (pic) {
        const body = new FormData();
        for (const [k, v] of Object.entries({ ...auth, caption: post.text, alt_text_custom: pic.alt || undefined, published: 'true' })) if (v) body.append(k, v);
        body.append('source', new Blob([pic.bytes], { type: pic.type }), pic.type === 'image/png' ? 'post.png' : 'post.jpg');
        const r = await request(fetchImpl, `${FB}/${p.id}/photos`, { method: 'POST', body, what });
        const id = r.post_id ?? r.id;
        return { permalink: `https://www.facebook.com/${id}`, remoteId: id };
      }
      const r = await request(fetchImpl, `${FB}/${p.id}/feed`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ ...auth, message: post.text, link: post.link }), what });
      return { permalink: `https://www.facebook.com/${r.id}`, remoteId: r.id };
    },
    /** Which of the person's Pages to post to. */
    options(secret, body) {
      if (body?.pageId != null) {
        if (!secret.pages?.some((x) => x.id === String(body.pageId))) throw new HttpError(400, 'That Page wasn’t shared with Dashi');
        secret.pageId = String(body.pageId);
      }
      return { secret, handle: this.page(secret).name };
    },
    view: (secret) => ({ pages: (secret.pages ?? []).map((p) => ({ id: p.id, name: p.name })), pageId: secret.pageId }),
  },

  instagram: {
    label: 'Instagram',
    app: 'Instagram app (Instagram API with Instagram Login)',
    env: ['SOCIAL_INSTAGRAM_APP_ID', 'SOCIAL_INSTAGRAM_APP_SECRET'],
    console: 'https://developers.facebook.com/apps/',
    scope: 'instagram_business_basic,instagram_business_content_publish',
    authorize(creds, { redirectUri, state }) {
      return `https://www.instagram.com/oauth/authorize?${form({ client_id: creds.id, redirect_uri: redirectUri, state, scope: this.scope, response_type: 'code' })}`;
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const what = 'Instagram';
      const r = await request(fetchImpl, 'https://api.instagram.com/oauth/access_token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: creds.id, client_secret: creds.secret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }), what });
      const short = r.data?.[0] ?? r;
      const long = await request(fetchImpl, `https://graph.instagram.com/access_token?${form({ grant_type: 'ig_exchange_token', client_secret: creds.secret, access_token: short.access_token })}`, { what });
      const me = await request(fetchImpl, `${IG}/me?${form({ fields: 'user_id,username', access_token: long.access_token })}`, { what });
      return { handle: `@${me.username}`, secret: { userId: String(me.user_id ?? short.user_id), token: long.access_token, expiresAt: expiresAt(long.expires_in) } };
    },
    async check(secret, { fetchImpl }) {
      const me = await request(fetchImpl, `${IG}/me?${form({ fields: 'user_id,username', access_token: secret.token })}`, { what: 'Instagram' });
      return { handle: `@${me.username}` };
    },
    async refresh(secret, { fetchImpl }) {
      const r = await request(fetchImpl, `https://graph.instagram.com/refresh_access_token?${form({ grant_type: 'ig_refresh_token', access_token: secret.token })}`, { what: 'Instagram' });
      return { ...secret, token: r.access_token, expiresAt: expiresAt(r.expires_in) };
    },
    async push(secret, post, { fetchImpl, picture, publicImage }) {
      const what = 'Instagram';
      const pic = picture(post.image);
      if (!pic) throw new HttpError(400, 'Instagram: a post needs a picture. Push it from the page, where Dashi draws one.');
      if (pic.type !== 'image/jpeg') throw new HttpError(400, 'Instagram takes JPEG pictures only');
      const imageUrl = publicImage(pic);
      const c = await request(fetchImpl, `${IG}/${secret.userId}/media`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ image_url: imageUrl, caption: post.text, alt_text: pic.alt, access_token: secret.token }), what });
      await waitReady(fetchImpl, `${IG}/${c.id}?${form({ fields: 'status_code', access_token: secret.token })}`, what);
      const r = await request(fetchImpl, `${IG}/${secret.userId}/media_publish`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ creation_id: c.id, access_token: secret.token }), what });
      const m = await request(fetchImpl, `${IG}/${r.id}?${form({ fields: 'permalink', access_token: secret.token })}`, { what }).catch(() => ({}));
      return { permalink: m.permalink ?? null, remoteId: r.id };
    },
  },

  threads: {
    label: 'Threads',
    app: 'Threads app (Access the Threads API)',
    env: ['SOCIAL_THREADS_APP_ID', 'SOCIAL_THREADS_APP_SECRET'],
    console: 'https://developers.facebook.com/apps/',
    scope: 'threads_basic,threads_content_publish',
    authorize(creds, { redirectUri, state }) {
      return `https://www.threads.com/oauth/authorize?${form({ client_id: creds.id, redirect_uri: redirectUri, state, scope: this.scope, response_type: 'code' })}`;
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const what = 'Threads';
      const short = await request(fetchImpl, `${THREADS_GRAPH}/oauth/access_token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: creds.id, client_secret: creds.secret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }), what });
      const long = await request(fetchImpl, `${THREADS_GRAPH}/access_token?${form({ grant_type: 'th_exchange_token', client_secret: creds.secret, access_token: short.access_token })}`, { what });
      const me = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/me?${form({ fields: 'id,username', access_token: long.access_token })}`, { what });
      return { handle: `@${me.username}`, secret: { userId: String(me.id ?? short.user_id), token: long.access_token, expiresAt: expiresAt(long.expires_in) } };
    },
    async check(secret, { fetchImpl }) {
      const me = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/me?${form({ fields: 'id,username', access_token: secret.token })}`, { what: 'Threads' });
      return { handle: `@${me.username}` };
    },
    async refresh(secret, { fetchImpl }) {
      const r = await request(fetchImpl, `${THREADS_GRAPH}/refresh_access_token?${form({ grant_type: 'th_refresh_token', access_token: secret.token })}`, { what: 'Threads' });
      return { ...secret, token: r.access_token, expiresAt: expiresAt(r.expires_in) };
    },
    async push(secret, post, { fetchImpl, picture, publicImage }) {
      const what = 'Threads';
      const n = [...String(post.text ?? '')].length;
      if (n > 500) throw new HttpError(400, `Threads: the post is ${n} characters, and Threads takes 500. Shorten it on the Threads tab.`);
      const pic = picture(post.image);
      const body = pic
        ? { media_type: 'IMAGE', image_url: publicImage(pic), alt_text: pic.alt, text: post.text, access_token: secret.token }
        : { media_type: 'TEXT', text: post.text, link_attachment: post.link, access_token: secret.token };
      const c = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/${secret.userId}/threads`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(body), what });
      if (pic) await waitReady(fetchImpl, `${THREADS_GRAPH}/v1.0/${c.id}?${form({ fields: 'status,error_message', access_token: secret.token })}`, what, { field: 'status' });
      const r = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/${secret.userId}/threads_publish`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ creation_id: c.id, access_token: secret.token }), what });
      const m = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/${r.id}?${form({ fields: 'permalink', access_token: secret.token })}`, { what }).catch(() => ({}));
      return { permalink: m.permalink ?? null, remoteId: r.id };
    },
  },

  linkedin: {
    label: 'LinkedIn',
    app: 'LinkedIn app (Share on LinkedIn + Sign In with LinkedIn using OpenID Connect)',
    env: ['SOCIAL_LINKEDIN_CLIENT_ID', 'SOCIAL_LINKEDIN_CLIENT_SECRET'],
    console: 'https://www.linkedin.com/developers/apps',
    scope: 'openid profile w_member_social',
    authorize(creds, { redirectUri, state }) {
      return `https://www.linkedin.com/oauth/v2/authorization?${form({ response_type: 'code', client_id: creds.id, redirect_uri: redirectUri, state, scope: this.scope })}`;
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const what = 'LinkedIn';
      const tok = await request(fetchImpl, 'https://www.linkedin.com/oauth/v2/accessToken', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: creds.id, client_secret: creds.secret }), what });
      const me = await request(fetchImpl, 'https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` }, what });
      // LinkedIn's member tokens last 60 days and can't be renewed without signing in again.
      return { handle: clip(me.name, 120) || 'LinkedIn member', secret: { token: tok.access_token, personId: String(me.sub), expiresAt: expiresAt(tok.expires_in) } };
    },
    async check(secret, { fetchImpl }) {
      const me = await request(fetchImpl, 'https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${secret.token}` }, what: 'LinkedIn' });
      return { handle: clip(me.name, 120) };
    },
    async push(secret, post, { fetchImpl, picture }) {
      const what = 'LinkedIn';
      const author = `urn:li:person:${secret.personId}`;
      const headers = { authorization: `Bearer ${secret.token}`, 'linkedin-version': LINKEDIN_VERSION, 'x-restli-protocol-version': '2.0.0', 'content-type': 'application/json' };
      const body = { author, commentary: post.text, visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false };
      const pic = picture(post.image);
      if (pic) {
        const up = await request(fetchImpl, 'https://api.linkedin.com/rest/images?action=initializeUpload', { method: 'POST', headers, body: JSON.stringify({ initializeUploadRequest: { owner: author } }), what });
        const res = await fetchImpl(up.value.uploadUrl, { method: 'PUT', headers: { authorization: `Bearer ${secret.token}`, 'content-type': pic.type }, body: pic.bytes, signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new HttpError(502, `LinkedIn: the picture didn’t upload (${res.status})`);
        body.content = { media: { id: up.value.image, altText: pic.alt || undefined } };
      } else if (post.link) {
        body.content = { article: { source: post.link, title: clip(post.title, 200) || post.link, description: clip(post.text, 250) } };
      }
      const { data, headers: rh } = await request(fetchImpl, 'https://api.linkedin.com/rest/posts', { method: 'POST', headers, body: JSON.stringify(body), what, raw: true });
      const urn = rh.get('x-restli-id') ?? data.id ?? null;
      return { permalink: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null, remoteId: urn };
    },
  },
};

export const OAUTH_IDS = Object.keys(OAUTH_NETWORKS);
