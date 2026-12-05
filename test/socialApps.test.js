// The networks that connect with a button: Facebook Pages, Instagram, Threads, LinkedIn (server/socialApps.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { openDb, now } from '../server/db.js';
import { socialRoutes } from '../server/social.js';
import { OAUTH_NETWORKS, LINKEDIN_VERSION } from '../server/socialApps.js';

const JPG = `data:image/jpeg;base64,${Buffer.from('fakejpg').toString('base64')}`;
const ENV = {
  SOCIAL_FACEBOOK_APP_ID: 'fb-app', SOCIAL_FACEBOOK_APP_SECRET: 'fb-secret-1234',
  SOCIAL_INSTAGRAM_APP_ID: 'ig-app', SOCIAL_INSTAGRAM_APP_SECRET: 'ig-secret-1234',
  SOCIAL_THREADS_APP_ID: 'th-app', SOCIAL_THREADS_APP_SECRET: 'th-secret-1234',
};

/** Stand-ins for Meta's and LinkedIn's servers, recording what they were sent. */
function fakeNetworks() {
  const sent = [];
  const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const body = typeof opts.body === 'string' ? (opts.headers?.['content-type'] === 'application/json' ? JSON.parse(opts.body) : Object.fromEntries(new URLSearchParams(opts.body))) : opts.body instanceof URLSearchParams ? Object.fromEntries(opts.body) : opts.body;
    sent.push({ url: u.href, host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), method: opts.method ?? 'GET', body, headers: opts.headers });
    const qs = u.searchParams;
    if (u.host === 'graph.facebook.com') {
      if (u.pathname.endsWith('/oauth/access_token')) return qs.get('code') === 'bad' ? reply(400, { error: { message: 'This authorization code has been used.' } }) : reply(200, { access_token: qs.get('grant_type') ? 'fb-long' : 'fb-short' });
      if (u.pathname.endsWith('/me/accounts')) return reply(200, { data: [{ id: '111', name: 'Kestrel Bay Foundation', access_token: 'page-tok-1' }, { id: '222', name: 'Vital Signs', access_token: 'page-tok-2' }] });
      if (u.pathname.endsWith('/111/feed') || u.pathname.endsWith('/222/feed')) return reply(200, { id: `${u.pathname.split('/')[2]}_900` });
      if (u.pathname.endsWith('/photos')) return reply(200, { id: '700', post_id: '111_701' });
      if (/\/(111|222)$/.test(u.pathname)) return reply(200, { id: u.pathname.split('/').pop(), name: 'Kestrel Bay Foundation' });
    }
    if (u.host === 'api.instagram.com') return reply(200, { data: [{ access_token: 'ig-short', user_id: 555 }] });
    if (u.host === 'graph.instagram.com') {
      if (u.pathname === '/access_token') return reply(200, { access_token: 'ig-long', expires_in: 5_184_000 });
      if (u.pathname === '/refresh_access_token') return reply(200, { access_token: 'ig-renewed', expires_in: 5_184_000 });
      if (u.pathname.endsWith('/me')) return reply(200, { user_id: '555', username: 'kestrelbay' });
      if (u.pathname.endsWith('/555/media')) return reply(200, { id: 'c1' });
      if (u.pathname.endsWith('/c1')) return reply(200, { status_code: 'FINISHED' });
      if (u.pathname.endsWith('/555/media_publish')) return reply(200, { id: 'm9' });
      if (u.pathname.endsWith('/m9')) return reply(200, { permalink: 'https://www.instagram.com/p/abc/' });
    }
    if (u.host === 'graph.threads.com') {
      if (u.pathname === '/oauth/access_token') return reply(200, { access_token: 'th-short', user_id: 777 });
      if (u.pathname === '/access_token') return reply(200, { access_token: 'th-long', expires_in: 5_184_000 });
      if (u.pathname === '/refresh_access_token') return reply(200, { access_token: 'th-renewed', expires_in: 5_184_000 });
      if (u.pathname.endsWith('/me')) return reply(200, { id: '777', username: 'kestrelbay' });
      if (u.pathname.endsWith('/777/threads')) return reply(200, { id: 'tc1' });
      if (u.pathname.endsWith('/tc1')) return reply(200, { status: 'FINISHED' });
      if (u.pathname.endsWith('/777/threads_publish')) return reply(200, { id: 't9' });
      if (u.pathname.endsWith('/t9')) return reply(200, { permalink: 'https://www.threads.com/@kestrelbay/post/xyz' });
    }
    if (u.host === 'www.linkedin.com') return reply(200, { access_token: 'li-tok', expires_in: 5_184_000 });
    if (u.host === 'api.linkedin.com') {
      if (u.pathname === '/v2/userinfo') return reply(200, { sub: 'abc123', name: 'Dana Example' });
      if (u.pathname === '/rest/images') return reply(200, { value: { uploadUrl: 'https://upload.linkedin.example/put/1', image: 'urn:li:image:I1' } });
      if (u.pathname === '/rest/posts') return reply(201, {}, { 'x-restli-id': 'urn:li:share:42' });
    }
    if (u.host === 'upload.linkedin.example') return new Response('', { status: 201 });
    return reply(404, { error: 'no' });
  };
  return { sent, fetchImpl };
}

function setup(env = ENV) {
  const dir = mkdtempSync(join(tmpdir(), 'social-apps-'));
  const db = openDb(dir);
  const q = (sql) => db.prepare(sql);
  q("INSERT INTO orgs (id, slug, name, plan, status, created_at) VALUES ('org-k', 'kestrel', 'Kestrel', 'custom', 'active', ?)").run(now());
  const nets = fakeNetworks();
  const routes = socialRoutes({ q, now, dataDir: dir, mayPost: () => true, fetchImpl: nets.fetchImpl, envKey: 'test-key', env,
    platformOrigin: () => 'https://dashi.test', backTo: (host, path) => `https://${host === 'kestrel.dashi.test' ? host : 'dashi.test'}${path}` });
  const a = { org: { id: 'org-k' }, member: true, user: { id: 'u1', email: 'dana@kestrel.example', name: 'Dana' }, t: { host: 'kestrel.dashi.test' } };
  return { db, q, dir, routes, a, ...nets, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
/** Call an API route as the page would. */
async function call(s, method, path, body, a = s.a) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, headers: {} });
  let out = null;
  const res = { writeHead(status) { out = { status }; }, setHeader() {}, end(text) { out.body = text ? JSON.parse(text) : null; } };
  await s.routes.handle(req, res, a, path);
  return out.body;
}
/** Press Connect, come back from the network with a code, on the org's own address. */
async function connect(s, network, code = 'good') {
  const { url } = await call(s, 'POST', `/api/social/oauth/${network}/start`);
  const state = new URL(url).searchParams.get('state');
  return { url, state, back: await s.routes.callback(network, new URLSearchParams({ code, state }), s.a) };
}

test('only networks whose app is set up are live, and the page hears which ones', async () => {
  const s = setup();
  try {
    assert.deepEqual(s.routes.liveNetworks(), ['bluesky', 'mastodon', 'webhook', 'facebook', 'instagram', 'threads']);
    const r = await call(s, 'GET', '/api/social/accounts');
    assert.equal(r.oauth.linkedin.ready, false);
    assert.equal(r.oauth.threads.ready, true);
    await assert.rejects(call(s, 'POST', '/api/social/oauth/linkedin/start'), /isn’t set up on this server yet/);
    await assert.rejects(call(s, 'POST', '/api/social/accounts/facebook', { token: 'x' }), /Connect button/);
  } finally { s.done(); }
});

test('Facebook: Connect keeps the Pages sealed, posts to the chosen Page, and never shows a token', async () => {
  const s = setup();
  try {
    const { url, back } = await connect(s, 'facebook');
    const u = new URL(url);
    assert.equal(u.host, 'www.facebook.com');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://dashi.test/auth/social/facebook/callback');
    assert.match(u.searchParams.get('scope'), /pages_manage_posts/);
    assert.equal(back.location, 'https://kestrel.dashi.test/social.html?connected=facebook#channels');
    const row = s.q("SELECT * FROM social_accounts WHERE network = 'facebook'").get();
    assert.equal(row.handle, 'Kestrel Bay Foundation');
    assert.ok(!row.secret.includes('page-tok'), 'the Page tokens are sealed');
    const view = await call(s, 'GET', '/api/social/accounts');
    const acc = view.accounts.find((x) => x.network === 'facebook');
    assert.deepEqual(acc.pages, [{ id: '111', name: 'Kestrel Bay Foundation' }, { id: '222', name: 'Vital Signs' }]);
    assert.ok(!JSON.stringify(view).includes('page-tok'));

    const r = await s.routes.pushOne('org-k', 'facebook', { postId: 'p1', text: 'Vital Signs is out https://kestrel.example/vs' });
    assert.equal(r.permalink, 'https://www.facebook.com/111_900');
    const feed = s.sent.find((x) => x.path.endsWith('/111/feed'));
    assert.equal(feed.body.link, 'https://kestrel.example/vs');
    assert.equal(feed.body.access_token, 'page-tok-1');
    assert.match(feed.body.appsecret_proof, /^[0-9a-f]{64}$/);

    const picked = await call(s, 'POST', '/api/social/accounts/facebook/options', { pageId: '222' });
    assert.equal(picked.handle, 'Vital Signs');
    await assert.rejects(call(s, 'POST', '/api/social/accounts/facebook/options', { pageId: '999' }), /wasn’t shared/);
    const pic = await s.routes.pushOne('org-k', 'facebook', { postId: 'p2', text: 'A chart', image: { dataUrl: JPG, alt: 'A chart' } });
    assert.equal(pic.permalink, 'https://www.facebook.com/111_701');
    assert.ok(s.sent.some((x) => x.path.endsWith('/222/photos')), 'the picture went to the newly chosen Page');
  } finally { s.done(); }
});

test('a connection link only finishes for the person who started it, once, on their org’s address', async () => {
  const s = setup();
  try {
    const start = async () => new URL((await call(s, 'POST', '/api/social/oauth/threads/start')).url).searchParams.get('state');
    // The network sends people to the platform's own address first; they are passed on to the org's.
    let state = await start();
    const hop = await s.routes.callback('threads', new URLSearchParams({ code: 'good', state }), { t: { host: 'dashi.test' } });
    assert.equal(hop.location, `https://kestrel.dashi.test/auth/social/threads/callback?code=good&state=${state}`);
    // Someone else, signed in to the same org, can't finish it.
    const other = await s.routes.callback('threads', new URLSearchParams({ code: 'good', state }), { ...s.a, user: { id: 'u2' } });
    assert.match(other.error, /same browser/);
    assert.equal(s.q('SELECT COUNT(*) AS n FROM social_accounts').get().n, 0);
    // And the link is spent.
    assert.match((await s.routes.callback('threads', new URLSearchParams({ code: 'good', state }), s.a)).error, /run out/);
    // A state made for one network is no use for another.
    state = await start();
    assert.match((await s.routes.callback('instagram', new URLSearchParams({ code: 'good', state }), s.a)).error, /run out/);
    // Saying no on the network's page comes back as a plain message.
    state = await start();
    const no = await s.routes.callback('threads', new URLSearchParams({ error: 'access_denied', error_description: 'The user denied the request', state }), s.a);
    assert.match(no.location, /social_error=The\+user\+denied/);
    // A network's own error is passed on too.
    const fb = await connect(s, 'facebook', 'bad');
    assert.match(fb.back.location, /social_error=Facebook%3A\+This\+authorization\+code/);
  } finally { s.done(); }
});

test('Instagram: a picture is needed, lent to Instagram at a short-lived public address, then published', async () => {
  const s = setup();
  try {
    const { back } = await connect(s, 'instagram');
    assert.match(back.location, /connected=instagram/);
    assert.equal(s.q("SELECT handle FROM social_accounts WHERE network = 'instagram'").get().handle, '@kestrelbay');
    await assert.rejects(s.routes.pushOne('org-k', 'instagram', { postId: 'p1', text: 'No picture' }), /needs a picture/);
    const r = await s.routes.pushOne('org-k', 'instagram', { postId: 'p2', text: 'Vital Signs', image: { dataUrl: JPG, alt: 'A chart' } });
    assert.equal(r.permalink, 'https://www.instagram.com/p/abc/');
    const made = s.sent.find((x) => x.path.endsWith('/555/media'));
    assert.match(made.body.image_url, /^https:\/\/dashi\.test\/social-media\/[\w-]+\.jpg$/);
    assert.equal(made.body.alt_text, 'A chart');
    assert.equal(s.sent.find((x) => x.path.endsWith('/media_publish')).body.creation_id, 'c1');
    // The picture is there for Instagram to fetch, and nothing else is.
    const got = {};
    const res = { writeHead(status, h) { Object.assign(got, { status, type: h['content-type'] }); }, end(b) { got.bytes = b; } };
    s.routes.image({ method: 'GET' }, res, new URL(made.body.image_url).pathname);
    assert.equal(got.status, 200);
    assert.equal(got.type, 'image/jpeg');
    assert.equal(got.bytes.toString(), 'fakejpg');
    s.routes.image({ method: 'GET' }, res, '/social-media/aaaaaaaaaaaaaaaaaaaaaaaa.jpg');
    assert.equal(got.status, 404);
  } finally { s.done(); }
});

test('Threads: text with a link, a picture post, the 500 limit, and a token renewed before it runs out', async () => {
  const s = setup();
  try {
    await connect(s, 'threads');
    const r = await s.routes.pushOne('org-k', 'threads', { postId: 'p1', text: 'Hello https://kestrel.example/vs' });
    assert.equal(r.permalink, 'https://www.threads.com/@kestrelbay/post/xyz');
    const made = s.sent.find((x) => x.path.endsWith('/777/threads'));
    assert.equal(made.body.media_type, 'TEXT');
    assert.equal(made.body.link_attachment, 'https://kestrel.example/vs');
    await assert.rejects(s.routes.pushOne('org-k', 'threads', { postId: 'p2', text: 'x'.repeat(501) }), /501 characters/);
    await s.routes.pushOne('org-k', 'threads', { postId: 'p3', text: 'With a picture', image: { dataUrl: JPG, alt: '' } });
    assert.equal(s.sent.filter((x) => x.path.endsWith('/777/threads')).pop().body.media_type, 'IMAGE');

    // Nine days left: the next use renews the token and keeps the new one.
    const box = s.routes.sealer;
    const row = s.q("SELECT secret FROM social_accounts WHERE network = 'threads'").get();
    s.q("UPDATE social_accounts SET secret = ? WHERE network = 'threads'").run(box.seal({ ...box.open(row.secret), expiresAt: new Date(Date.now() + 9 * 864e5).toISOString() }));
    await call(s, 'POST', '/api/social/accounts/threads/check');
    assert.ok(s.sent.some((x) => x.path === '/refresh_access_token' && x.query.grant_type === 'th_refresh_token'));
    const after = box.open(s.q("SELECT secret FROM social_accounts WHERE network = 'threads'").get().secret);
    assert.ok(new Date(after.expiresAt) - Date.now() > 50 * 864e5);
  } finally { s.done(); }
});

test('LinkedIn: the app pasted by the platform admin is sealed, and posts go to the member’s profile', async () => {
  const s = setup({});
  try {
    assert.deepEqual(s.routes.liveNetworks(), ['bluesky', 'mastodon', 'webhook']);
    const admin = async (method, body) => {
      const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, headers: {} });
      let out;
      await s.routes.admin(req, { writeHead() {}, setHeader() {}, end(t) { out = JSON.parse(t); } }, s.a, '/api/admin/social-apps');
      return out;
    };
    const before = await admin('GET');
    const li = before.apps.find((x) => x.network === 'linkedin');
    assert.equal(li.set, false);
    assert.equal(li.redirectUri, 'https://dashi.test/auth/social/linkedin/callback');
    await assert.rejects(admin('PUT', { network: 'linkedin', appId: '86abc', appSecret: 'short' }), /secret/);
    const after = await admin('PUT', { network: 'linkedin', appId: '86abcdef', appSecret: 'WPL_AP1.secret-value' });
    assert.deepEqual({ set: true, source: 'pasted', appId: '86abcdef' }, (({ set, source, appId }) => ({ set, source, appId }))(after.apps.find((x) => x.network === 'linkedin')));
    assert.ok(!JSON.stringify(after).includes('secret-value'), 'the secret never comes back');
    assert.ok(!s.q("SELECT sealed FROM platform_secrets WHERE name = 'social_app_linkedin'").get().sealed.includes('secret-value'));

    const { url, back } = await connect(s, 'linkedin');
    assert.equal(new URL(url).searchParams.get('scope'), 'openid profile w_member_social');
    assert.match(back.location, /connected=linkedin/);
    const r = await s.routes.pushOne('org-k', 'linkedin', { postId: 'p1', title: 'Vital Signs', text: 'Read it https://kestrel.example/vs' });
    assert.equal(r.permalink, 'https://www.linkedin.com/feed/update/urn:li:share:42/');
    const post = s.sent.find((x) => x.path === '/rest/posts');
    assert.equal(post.headers['linkedin-version'], LINKEDIN_VERSION);
    assert.equal(post.body.author, 'urn:li:person:abc123');
    assert.equal(post.body.content.article.source, 'https://kestrel.example/vs');
    await s.routes.pushOne('org-k', 'linkedin', { postId: 'p2', text: 'A chart', image: { dataUrl: JPG, alt: 'A chart' } });
    assert.equal(s.sent.filter((x) => x.path === '/rest/posts').pop().body.content.media.id, 'urn:li:image:I1');

    // Taking the app away stops posting, with a message that says where to look.
    await admin('PUT', { network: 'linkedin', clear: true });
    await assert.rejects(s.routes.pushOne('org-k', 'linkedin', { postId: 'p3', text: 'x' }), /Social apps/);
  } finally { s.done(); }
});

test('the scheduler sends due posts to button networks too, and leaves Instagram for the page', async () => {
  const s = setup();
  try {
    await connect(s, 'threads');
    await connect(s, 'instagram');
    const docs = { social: { posts: { a: { id: 'a', title: 'A', text: 'Due now', networks: ['threads', 'instagram'], status: 'scheduled', scheduledAt: '2026-01-01T10:00:00Z', results: {} } }, settings: {} } };
    await s.routes.sweep({ readDoc: (o, n) => docs[n], writeDoc: (o, n, d) => { docs[n] = d; }, textFor: (p) => p.text });
    assert.ok(docs.social.posts.a.results.threads.permalink);
    assert.equal(docs.social.posts.a.results.instagram, undefined);
    assert.equal(docs.social.posts.a.status, 'scheduled', 'Instagram still to go, with its picture, from the page');
  } finally { s.done(); }
});

test('every button network says which app it needs', () => {
  for (const [id, n] of Object.entries(OAUTH_NETWORKS)) {
    assert.equal(n.env.length, 2, id);
    assert.ok(n.scope && n.console && n.app, id);
  }
});

/* ------------------------------------------------------------ video (2026-12-05) */
process.env.SOCIAL_FAST_WAITS = '1';
const VIDEO_ENV = { ...ENV, SOCIAL_YOUTUBE_CLIENT_ID: 'yt-app', SOCIAL_YOUTUBE_CLIENT_SECRET: 'yt-secret-1234', SOCIAL_TIKTOK_CLIENT_KEY: 'tt-app', SOCIAL_TIKTOK_CLIENT_SECRET: 'tt-secret-1234' };

/** As setup(), with a video in the org's media and stand-ins for YouTube and TikTok. */
function videoSetup({ size = 12 * 1048576 + 5, type = 'video/mp4' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'social-video-'));
  const db = openDb(dir);
  const q = (sql) => db.prepare(sql);
  q("INSERT INTO orgs (id, slug, name, plan, status, created_at) VALUES ('org-k', 'kestrel', 'Kestrel', 'custom', 'active', ?)").run(now());
  const base = fakeNetworks();
  const sent = base.sent;
  const got = { youtube: 0, tiktok: [] };
  const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const rec = () => sent.push({ url: u.href, host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), method: opts.method ?? 'GET', body: typeof opts.body === 'string' && opts.body.startsWith('{') ? JSON.parse(opts.body) : opts.body instanceof URLSearchParams ? Object.fromEntries(opts.body) : null, headers: opts.headers });
    if (u.host === 'oauth2.googleapis.com') { rec(); return reply(200, opts.body.get('grant_type') === 'refresh_token' ? { access_token: 'yt-renewed', expires_in: 3600 } : { access_token: 'yt-tok', refresh_token: 'yt-refresh', expires_in: 3600 }); }
    if (u.host === 'www.googleapis.com' && u.pathname === '/youtube/v3/channels') { rec(); return reply(200, { items: [{ id: 'UC1', snippet: { title: 'Kestrel Bay', customUrl: '@kestrelbay' } }] }); }
    if (u.host === 'www.googleapis.com' && u.pathname === '/upload/youtube/v3/videos') { rec(); return reply(200, {}, { location: 'https://upload.youtube.example/session/1' }); }
    if (u.host === 'upload.youtube.example') { rec(); for await (const c of opts.body) got.youtube += c.length; return reply(200, { id: 'vid123' }); }
    if (u.host === 'open.tiktokapis.com') {
      rec();
      if (u.pathname === '/v2/oauth/token/') return reply(200, { access_token: 'tt-tok', refresh_token: 'tt-refresh', open_id: 'o1', expires_in: 86400 });
      if (u.pathname === '/v2/user/info/') return reply(200, { data: { user: { display_name: 'Kestrel Bay' } }, error: { code: 'ok' } });
      if (u.pathname.endsWith('/creator_info/query/')) return reply(200, { data: { privacy_level_options: ['SELF_ONLY'], max_video_post_duration_sec: 600 }, error: { code: 'ok' } });
      if (u.pathname.endsWith('/video/init/')) return reply(200, { data: { publish_id: 'pub1', upload_url: 'https://upload.tiktok.example/v/1' }, error: { code: 'ok' } });
      if (u.pathname.endsWith('/status/fetch/')) return reply(200, { data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: ['7001'] }, error: { code: 'ok' } });
    }
    if (u.host === 'upload.tiktok.example') { got.tiktok.push({ range: opts.headers['content-range'], bytes: opts.body.length }); return new Response('', { status: 201 }); }
    if (u.host === 'graph.facebook.com' && u.pathname.endsWith('/111/videos')) { rec(); return reply(200, { id: 'fbv1' }); }
    return base.fetchImpl(url, opts);
  };
  const row = { id: 'media_v1', org_id: 'org-k', filename: 'food-hub.mp4', mimetype: type, size };
  const served = [];
  const media = { row: (orgId, id) => (orgId === 'org-k' && id === row.id ? row : null), open: () => Readable.from([Buffer.alloc(8 * 1048576, 1), Buffer.alloc(size - 8 * 1048576, 2)]), serve: (req, res, r, opts) => { served.push({ id: r.id, ...opts }); res.end(); } };
  const routes = socialRoutes({ q, now, dataDir: dir, mayPost: () => true, fetchImpl, envKey: 'test-key', env: VIDEO_ENV, media,
    platformOrigin: () => 'https://dashi.test', backTo: (host, path) => `https://${host === 'kestrel.dashi.test' ? host : 'dashi.test'}${path}` });
  const a = { org: { id: 'org-k' }, member: true, user: { id: 'u1', email: 'dana@kestrel.example', name: 'Dana' }, t: { host: 'kestrel.dashi.test' } };
  return { db, q, dir, routes, a, sent, got, served, row, fetchImpl, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const VIDEO = { mediaId: 'media_v1', width: 1080, height: 1920, duration: 32 };

test('YouTube: connect keeps a lasting sign-in, the video is streamed up, and an upright short gets a Shorts link', async () => {
  const s = videoSetup();
  try {
    const { url, back } = await connect(s, 'youtube');
    const u = new URL(url);
    assert.equal(u.searchParams.get('access_type'), 'offline');
    assert.match(u.searchParams.get('scope'), /youtube\.upload/);
    assert.match(back.location, /connected=youtube/);
    assert.equal(s.q("SELECT handle FROM social_accounts WHERE network = 'youtube'").get().handle, '@kestrelbay');
    await assert.rejects(s.routes.pushOne('org-k', 'youtube', { postId: 'p0', text: 'Words only' }), /video only/);
    const picked = await call(s, 'POST', '/api/social/accounts/youtube/options', { privacy: 'unlisted' });
    assert.equal(picked.privacy, 'unlisted');
    await assert.rejects(call(s, 'POST', '/api/social/accounts/youtube/options', { privacy: 'everyone' }), /Private, unlisted or public/);
    const r = await s.routes.pushOne('org-k', 'youtube', { postId: 'p1', title: 'The food hub <in a minute>', text: 'More than hampers.\n#KestrelBay', video: VIDEO });
    assert.equal(r.permalink, 'https://www.youtube.com/shorts/vid123');
    const start = s.sent.find((x) => x.path === '/upload/youtube/v3/videos');
    assert.equal(start.body.snippet.title, 'The food hub in a minute');
    assert.equal(start.body.status.privacyStatus, 'unlisted');
    assert.equal(start.headers['x-upload-content-length'], String(s.row.size));
    assert.equal(s.got.youtube, s.row.size, 'every byte of the video arrived');
    // An hour later the sign-in is renewed with the lasting token, and kept.
    const box = s.routes.sealer;
    const sec = box.open(s.q("SELECT secret FROM social_accounts WHERE network = 'youtube'").get().secret);
    s.q("UPDATE social_accounts SET secret = ? WHERE network = 'youtube'").run(box.seal({ ...sec, expiresAt: new Date(Date.now() - 1000).toISOString() }));
    await call(s, 'POST', '/api/social/accounts/youtube/check');
    assert.equal(box.open(s.q("SELECT secret FROM social_accounts WHERE network = 'youtube'").get().secret).token, 'yt-renewed');
    assert.ok(!JSON.stringify(await call(s, 'GET', '/api/social/accounts')).includes('yt-refresh'));
  } finally { s.done(); }
});

test('TikTok: the video goes up in pieces that add up, at the privacy the account allows', async () => {
  const s = videoSetup();
  try {
    await connect(s, 'tiktok');
    const r = await s.routes.pushOne('org-k', 'tiktok', { postId: 'p1', text: 'More than hampers #KestrelBay', video: VIDEO });
    assert.equal(r.remoteId, 'pub1');
    assert.match(r.permalink, /\/video\/7001$/);
    const init = s.sent.find((x) => x.path.endsWith('/video/init/')).body;
    assert.equal(init.post_info.privacy_level, 'SELF_ONLY');
    assert.deepEqual(init.source_info, { source: 'FILE_UPLOAD', video_size: s.row.size, chunk_size: 10 * 1048576, total_chunk_count: 1 });
    assert.deepEqual(s.got.tiktok, [{ range: `bytes 0-${s.row.size - 1}/${s.row.size}`, bytes: s.row.size }], 'one piece, since a second would be under the smallest size');
  } finally { s.done(); }
  const big = videoSetup({ size: 25 * 1048576 + 7 });
  try {
    await connect(big, 'tiktok');
    await big.routes.pushOne('org-k', 'tiktok', { postId: 'p2', text: 'Longer', video: VIDEO });
    assert.deepEqual(big.got.tiktok.map((x) => x.bytes), [10 * 1048576, 15 * 1048576 + 7]);
    assert.equal(big.got.tiktok[1].range, `bytes ${10 * 1048576}-${big.row.size - 1}/${big.row.size}`);
  } finally { big.done(); }
});

test('a video goes to Instagram as a Reel, to Threads and to a Facebook Page by a short-lived address', async () => {
  const s = videoSetup();
  try {
    for (const n of ['instagram', 'threads', 'facebook']) await connect(s, n);
    const ig = await s.routes.pushOne('org-k', 'instagram', { postId: 'p1', text: 'A Reel', video: VIDEO });
    assert.equal(ig.permalink, 'https://www.instagram.com/p/abc/');
    const made = s.sent.find((x) => x.path.endsWith('/555/media')).body;
    assert.equal(made.media_type, 'REELS');
    assert.match(made.video_url, /^https:\/\/dashi\.test\/social-media\/[\w-]+\.mp4$/);
    // The address serves the org's file, through the media store.
    s.routes.image({ method: 'GET', headers: {} }, { end() {} }, new URL(made.video_url).pathname);
    assert.deepEqual(s.served, [{ id: 'media_v1', type: 'video/mp4', cache: 'no-store', disposition: 'inline' }]);
    await s.routes.pushOne('org-k', 'threads', { postId: 'p1', text: 'A thread', video: VIDEO });
    assert.equal(s.sent.filter((x) => x.path.endsWith('/777/threads')).pop().body.media_type, 'VIDEO');
    const fb = await s.routes.pushOne('org-k', 'facebook', { postId: 'p1', title: 'Food hub', text: 'On the Page', video: VIDEO });
    assert.equal(fb.permalink, 'https://www.facebook.com/111/videos/fbv1');
    assert.match(s.sent.find((x) => x.path.endsWith('/111/videos')).body.file_url, /\.mp4$/);
    // Someone else's media id, or one that is gone, is refused.
    await assert.rejects(s.routes.pushOne('org-k', 'threads', { postId: 'p9', text: 'x', video: { mediaId: 'media_other' } }), /isn’t in your media/);
  } finally { s.done(); }
  const webm = videoSetup({ type: 'video/webm' });
  try {
    await connect(webm, 'instagram');
    await assert.rejects(webm.routes.pushOne('org-k', 'instagram', { postId: 'p1', text: 'x', video: VIDEO }), /takes MP4/);
  } finally { webm.done(); }
});

test('the scheduler sends a post’s video on time, Instagram and the video-only networks included', async () => {
  const s = videoSetup();
  try {
    for (const n of ['instagram', 'youtube', 'threads']) await connect(s, n);
    const docs = { social: { posts: {
      a: { id: 'a', title: 'A', text: 'With video', networks: ['instagram', 'youtube', 'threads'], status: 'scheduled', scheduledAt: '2026-01-01T10:00:00Z', results: {}, media: { kind: 'video', mediaId: 'media_v1', width: 1080, height: 1920, duration: 32 } },
      b: { id: 'b', title: 'B', text: 'Words only', networks: ['youtube', 'threads'], status: 'scheduled', scheduledAt: '2026-01-01T10:00:00Z', results: {} },
    }, settings: {} } };
    await s.routes.sweep({ readDoc: (o, n) => docs[n], writeDoc: (o, n, d) => { docs[n] = d; }, textFor: (p) => p.text });
    const { a, b } = docs.social.posts;
    assert.equal(a.status, 'posted');
    assert.ok(a.results.instagram.permalink && a.results.youtube.permalink && a.results.threads.permalink);
    assert.equal(b.results.youtube, undefined, 'YouTube waits: there is no video');
    assert.ok(b.results.threads.permalink);
    assert.equal(b.status, 'scheduled');
  } finally { s.done(); }
});
