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
 *   youtube    a YouTube channel, video only  (Google Cloud project, YouTube Data API v3)
 *   tiktok     a TikTok account, video only   (TikTok for Developers app, Content Posting API)
 *
 * Video (2026-12-05): a post can carry a video made from a slideshow podcast
 * (src/podcasts/show/video.js), kept in the org's media. post.video is
 * { type, size, name, url(), stream(), bytes() }: networks that fetch it get
 * a short-lived public address (Instagram Reels, Threads, Facebook); the
 * others are sent the file (YouTube, TikTok).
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
 *   refresh?(secret, ctx) → secret            (tokens that can be renewed; refreshWithin is how long before they run out)
 * ctx carries fetchImpl, creds and publicImage(pic) → a short-lived public address for a picture.
 */
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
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
  // TikTok answers 200 with an error inside.
  if (res.ok && data?.error?.code && data.error.code !== 'ok') throw new HttpError(502, `${what}: ${data.error.message || data.error.code}`);
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error_message ?? data?.message ?? data?.error_description ?? (typeof data?.error === 'string' ? data.error : null) ?? `it said ${res.status}`;
    throw new HttpError(res.status === 401 || res.status === 403 ? 400 : 502, `${what}: ${msg}`);
  }
  return raw ? { data: data ?? {}, headers: res.headers } : (data ?? {});
}

/** Meta's appsecret_proof ties a call to this app, so a token copied elsewhere is no use. */
const proof = (creds, token) => createHmac('sha256', creds.secret).update(token).digest('hex');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Tests set SOCIAL_FAST_WAITS so waiting on a network's processing takes no time. */
const pauseMs = (ms) => (process.env.SOCIAL_FAST_WAITS ? 0 : ms);
/** A video takes a network longer to take in than a picture: up to about four minutes. */
const VIDEO_WAIT = { tries: 80, pause: pauseMs(3000) };
const needsMp4 = (video, label) => { if (video.type !== 'video/mp4') throw new HttpError(400, `${label} takes MP4 video. Make the video again in Chrome, Edge or Safari.`); };

/** Wait for an Instagram or Threads container to be ready (pictures usually are within seconds). */
async function waitReady(fetchImpl, url, what, { field = 'status_code', tries = 6, pause = pauseMs(1500) } = {}) {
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
      if (post.video) {
        needsMp4(post.video, what);
        const r = await request(fetchImpl, `${FB}/${p.id}/videos`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ ...auth, file_url: post.video.url(), description: post.text, title: clip(post.title, 250) }), what });
        return { permalink: `https://www.facebook.com/${p.id}/videos/${r.id}`, remoteId: r.id };
      }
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
      let made;
      if (post.video) {
        // A video goes out as a Reel.
        needsMp4(post.video, what);
        made = { media_type: 'REELS', video_url: post.video.url(), caption: post.text, share_to_feed: 'true', access_token: secret.token };
      } else {
        const pic = picture(post.image);
        if (!pic) throw new HttpError(400, 'Instagram: a post needs a picture or a video. Push it from the page, where Dashi draws one.');
        if (pic.type !== 'image/jpeg') throw new HttpError(400, 'Instagram takes JPEG pictures only');
        made = { image_url: publicImage(pic), caption: post.text, alt_text: pic.alt, access_token: secret.token };
      }
      const c = await request(fetchImpl, `${IG}/${secret.userId}/media`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(made), what });
      await waitReady(fetchImpl, `${IG}/${c.id}?${form({ fields: 'status_code', access_token: secret.token })}`, what, post.video ? VIDEO_WAIT : undefined);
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
      if (post.video) needsMp4(post.video, what);
      const pic = post.video ? null : picture(post.image);
      const body = post.video
        ? { media_type: 'VIDEO', video_url: post.video.url(), text: post.text, access_token: secret.token }
        : pic
        ? { media_type: 'IMAGE', image_url: publicImage(pic), alt_text: pic.alt, text: post.text, access_token: secret.token }
        : { media_type: 'TEXT', text: post.text, link_attachment: post.link, access_token: secret.token };
      const c = await request(fetchImpl, `${THREADS_GRAPH}/v1.0/${secret.userId}/threads`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(body), what });
      if (pic || post.video) await waitReady(fetchImpl, `${THREADS_GRAPH}/v1.0/${c.id}?${form({ fields: 'status,error_message', access_token: secret.token })}`, what, { field: 'status', ...(post.video && VIDEO_WAIT) });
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

  youtube: {
    label: 'YouTube',
    app: 'Google Cloud project with the YouTube Data API v3 and an OAuth client (Web application)',
    env: ['SOCIAL_YOUTUBE_CLIENT_ID', 'SOCIAL_YOUTUBE_CLIENT_SECRET'],
    console: 'https://console.cloud.google.com/apis/credentials',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
    videoOnly: true,
    refreshWithin: 5 * 60_000,
    privacies: ['private', 'unlisted', 'public'],
    authorize(creds, { redirectUri, state }) {
      // offline + consent: Google only hands out the lasting (refresh) token then.
      return `https://accounts.google.com/o/oauth2/v2/auth?${form({ client_id: creds.id, redirect_uri: redirectUri, response_type: 'code', scope: this.scope, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })}`;
    },
    async channel(fetchImpl, token) {
      const r = await request(fetchImpl, `https://www.googleapis.com/youtube/v3/channels?${form({ part: 'snippet', mine: 'true' })}`, { headers: { authorization: `Bearer ${token}` }, what: 'YouTube' });
      const ch = r.items?.[0];
      if (!ch) throw new HttpError(400, 'YouTube: this Google account has no channel yet. Open youtube.com, choose Create a channel, then connect again.');
      return { id: ch.id, title: clip(ch.snippet?.title, 120), handle: clip(ch.snippet?.customUrl, 80) };
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const what = 'YouTube';
      const tok = await request(fetchImpl, 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ code, client_id: creds.id, client_secret: creds.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }), what });
      if (!tok.refresh_token) throw new HttpError(400, 'YouTube: Google didn’t give a lasting sign-in. Remove Dashi at myaccount.google.com/permissions, then connect again.');
      const ch = await this.channel(fetchImpl, tok.access_token);
      return { handle: ch.handle || ch.title, secret: { token: tok.access_token, refreshToken: tok.refresh_token, expiresAt: expiresAt(tok.expires_in, 0), channelId: ch.id, privacy: 'private' } };
    },
    async refresh(secret, { fetchImpl, creds }) {
      const tok = await request(fetchImpl, 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: creds.id, client_secret: creds.secret, refresh_token: secret.refreshToken, grant_type: 'refresh_token' }), what: 'YouTube' });
      return { ...secret, token: tok.access_token, expiresAt: expiresAt(tok.expires_in, 0) };
    },
    async check(secret, { fetchImpl }) {
      const ch = await this.channel(fetchImpl, secret.token);
      return { handle: ch.handle || ch.title };
    },
    async push(secret, post, { fetchImpl }) {
      const what = 'YouTube';
      const v = post.video;
      if (!v) throw new HttpError(400, 'YouTube takes video only. Make a video from a slideshow episode first.');
      const lines = String(post.text ?? '').split('\n');
      const meta = {
        snippet: { title: clip(post.title || lines[0], 100).replace(/[<>]/g, '') || 'A new video', description: clip(post.text, 4900).replace(/[<>]/g, ''), categoryId: '22' },
        status: { privacyStatus: this.privacies.includes(secret.privacy) ? secret.privacy : 'private', selfDeclaredMadeForKids: false },
      };
      const start = await request(fetchImpl, 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
        method: 'POST', headers: { authorization: `Bearer ${secret.token}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(v.size), 'x-upload-content-type': v.type },
        body: JSON.stringify(meta), what, raw: true });
      const to = start.headers.get('location');
      if (!to) throw new HttpError(502, 'YouTube: it didn’t say where to send the video');
      let res;
      try {
        res = await fetchImpl(to, { method: 'PUT', headers: { authorization: `Bearer ${secret.token}`, 'content-type': v.type, 'content-length': String(v.size) }, body: Readable.toWeb(v.stream()), duplex: 'half', signal: AbortSignal.timeout(15 * 60_000) });
      } catch (e) { throw new HttpError(502, `YouTube: the video didn’t upload (${e.cause?.code ?? e.message})`); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) throw new HttpError(502, `YouTube: ${data.error?.message ?? `the video didn’t upload (${res.status})`}`);
      const short = v.height > v.width && v.duration <= 180;
      return { permalink: short ? `https://www.youtube.com/shorts/${data.id}` : `https://youtu.be/${data.id}`, remoteId: data.id };
    },
    options(secret, body) {
      if (!this.privacies.includes(body?.privacy)) throw new HttpError(400, 'Private, unlisted or public?');
      secret.privacy = body.privacy;
      return { secret };
    },
    view(secret) { return { privacy: secret.privacy ?? 'private', privacies: this.privacies }; },
  },

  tiktok: {
    label: 'TikTok',
    app: 'TikTok for Developers app with Login Kit and the Content Posting API (Direct Post)',
    env: ['SOCIAL_TIKTOK_CLIENT_KEY', 'SOCIAL_TIKTOK_CLIENT_SECRET'],
    console: 'https://developers.tiktok.com/apps',
    scope: 'user.info.basic,video.publish',
    videoOnly: true,
    refreshWithin: 10 * 60_000,
    authorize(creds, { redirectUri, state }) {
      return `https://www.tiktok.com/v2/auth/authorize/?${form({ client_key: creds.id, scope: this.scope, response_type: 'code', redirect_uri: redirectUri, state })}`;
    },
    tokens(tok, old = {}) {
      return { ...old, token: tok.access_token, refreshToken: tok.refresh_token ?? old.refreshToken, openId: tok.open_id ?? old.openId, expiresAt: expiresAt(tok.expires_in, 0) };
    },
    async who(fetchImpl, token) {
      const r = await request(fetchImpl, 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', { headers: { authorization: `Bearer ${token}` }, what: 'TikTok' });
      return clip(r.data?.user?.display_name, 120) || 'TikTok account';
    },
    async finish(creds, { code, redirectUri }, { fetchImpl }) {
      const tok = await request(fetchImpl, 'https://open.tiktokapis.com/v2/oauth/token/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_key: creds.id, client_secret: creds.secret, code, grant_type: 'authorization_code', redirect_uri: redirectUri }), what: 'TikTok' });
      if (!tok.access_token) throw new HttpError(400, `TikTok: ${tok.error_description ?? 'it didn’t confirm the sign-in'}`);
      return { handle: await this.who(fetchImpl, tok.access_token), secret: this.tokens(tok) };
    },
    async refresh(secret, { fetchImpl, creds }) {
      const tok = await request(fetchImpl, 'https://open.tiktokapis.com/v2/oauth/token/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_key: creds.id, client_secret: creds.secret, grant_type: 'refresh_token', refresh_token: secret.refreshToken }), what: 'TikTok' });
      if (!tok.access_token) throw new HttpError(400, `TikTok: ${tok.error_description ?? 'connect again'}`);
      return this.tokens(tok, secret);
    },
    async check(secret, { fetchImpl }) { return { handle: await this.who(fetchImpl, secret.token) }; },
    async push(secret, post, { fetchImpl }) {
      const what = 'TikTok';
      const v = post.video;
      if (!v) throw new HttpError(400, 'TikTok takes video only. Make a video from a slideshow episode first.');
      needsMp4(v, what);
      const headers = { authorization: `Bearer ${secret.token}`, 'content-type': 'application/json; charset=UTF-8' };
      // What this account may do: until TikTok has audited the app, only "Only me" (SELF_ONLY) posts.
      const info = await request(fetchImpl, 'https://open.tiktokapis.com/v2/post/publish/creator_info/query/', { method: 'POST', headers, body: '{}', what });
      const levels = info.data?.privacy_level_options ?? ['SELF_ONLY'];
      const privacy = levels.includes(secret.privacy) ? secret.privacy : levels.includes('SELF_ONLY') ? 'SELF_ONLY' : levels[0];
      if (info.data?.max_video_post_duration_sec && v.duration > info.data.max_video_post_duration_sec) throw new HttpError(400, `TikTok: this account takes videos up to ${Math.floor(info.data.max_video_post_duration_sec / 60)} minutes`);
      // Pieces of 10 MB; a small file goes whole, and the last piece takes what is left over.
      const MB = 1048576;
      const chunk = v.size < 10 * MB ? v.size : 10 * MB;
      const count = Math.max(1, Math.floor(v.size / chunk));
      const init = await request(fetchImpl, 'https://open.tiktokapis.com/v2/post/publish/video/init/', { method: 'POST', headers, what,
        body: JSON.stringify({ post_info: { title: clip(post.text, 2200), privacy_level: privacy, disable_duet: false, disable_comment: false, disable_stitch: false }, source_info: { source: 'FILE_UPLOAD', video_size: v.size, chunk_size: chunk, total_chunk_count: count } }) });
      const to = init.data?.upload_url;
      const publishId = init.data?.publish_id;
      if (!to) throw new HttpError(502, 'TikTok: it didn’t say where to send the video');
      let at = 0;
      let n = 0;
      for await (const piece of pieces(v.stream(), chunk, count)) {
        let res;
        try {
          res = await fetchImpl(to, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-length': String(piece.length), 'content-range': `bytes ${at}-${at + piece.length - 1}/${v.size}` }, body: piece, signal: AbortSignal.timeout(5 * 60_000) });
        } catch (e) { throw new HttpError(502, `TikTok: the video didn’t upload (${e.cause?.code ?? e.message})`); }
        if (!res.ok) throw new HttpError(502, `TikTok: the video didn’t upload (${res.status})`);
        await res.arrayBuffer().catch(() => {});
        at += piece.length;
        n++;
      }
      if (at !== v.size) throw new HttpError(502, `TikTok: only ${n} of ${count} pieces of the video were read`);
      // TikTok takes the video in before it is a post; ask a few times for its address.
      let postId = null;
      for (let i = 0; i < 10 && !postId; i++) {
        await sleep(pauseMs(3000));
        const st = await request(fetchImpl, 'https://open.tiktokapis.com/v2/post/publish/status/fetch/', { method: 'POST', headers, body: JSON.stringify({ publish_id: publishId }), what }).catch(() => ({}));
        if (st.data?.status === 'FAILED') throw new HttpError(502, `TikTok: it couldn’t use the video (${st.data.fail_reason ?? 'no reason given'})`);
        postId = st.data?.publicaly_available_post_id?.[0] ?? st.data?.publicly_available_post_id?.[0] ?? null;
        if (st.data?.status === 'PUBLISH_COMPLETE') break;
      }
      return { permalink: postId ? `https://www.tiktok.com/@${encodeURIComponent(secret.username ?? '')}/video/${postId}` : null, remoteId: publishId, privacy };
    },
  },
};

export const OAUTH_IDS = Object.keys(OAUTH_NETWORKS);

/** A stream cut into `count` pieces of `size` bytes; the last piece carries whatever is left. */
async function* pieces(stream, size, count) {
  let held = [];
  let have = 0;
  let sent = 0;
  for await (const buf of stream) {
    held.push(buf);
    have += buf.length;
    while (have >= size && sent < count - 1) {
      const all = Buffer.concat(held);
      yield all.subarray(0, size);
      held = [all.subarray(size)];
      have -= size;
      sent++;
    }
  }
  if (have) yield Buffer.concat(held);
}
