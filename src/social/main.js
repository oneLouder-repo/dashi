import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell } from '../ui/Shell.js';
import { toast } from '../ui/toast.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { uiConfirm, uiPrompt, uiForm, uiAlert } from '../ui/dialog.js';
import { Drawer } from '../ui/drawer.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { uid } from '../core/ops.js';
import { autosaveDoc, canWriteDoc, isHosted } from '../platform/storage.js';
import { loadOrg, loadPodcasts, loadPages, loadData, loadStrategy, loadDashboards, loadSocial } from '../platform/docs.js';
import { measureIndex } from '../platform/strategy.js';
import { valueAt } from '../platform/data.js';
import { published } from '../platform/podcasts.js';
import { currentUser } from '../platform/session.js';
import { enabledPlugins } from '../plugins.js';
import { scheme, inkOn, INK, tint } from '../ui/wheel.js';
import {
  NETWORKS, networkById, POST_KINDS, kindById, STATUSES,
  textFor, problemsFor, mockPush, statsFor, totalStats, duePosts,
} from '../platform/social.js';
import { KIT_FIELDS, kitPostsOf, fillLocal, missingLocal, kitWhen, addKit, kitState } from '../platform/campaignKit.js';
import { fmt, locale, t } from '../i18n/index.js';
import { showFor } from '../podcasts/show/resolve.js';
import { makeVideo, videoSupport } from '../podcasts/show/video.js';
import { putMedia, mediaUrl, maxUploadMb } from '../platform/media.js';

// The shared lists (also read on the server) are English; this page shows them in its own language.
for (const k of POST_KINDS) Object.assign(k, { label: t(`critique.kind.${k.id}`), sub: t(`critique.kindSub.${k.id}`) });
for (const s of STATUSES) s.label = t(`critique.status.${s.id}`);
for (const n of NETWORKS) n.shape = t(`critique.shape.${n.id}`);
for (const f of KIT_FIELDS) Object.assign(f, { label: t(`critique.kitField.${f.id}`), example: t(`critique.kitExample.${f.id}`) });

/**
 * The Social Media Integrator (alpha 0.3, experimental), inside the Public
 * Portal. Create here, from what Dashi already holds (episodes, blog
 * posts, data, dashboards), fit each post to each network, then schedule
 * it or push it now.
 *
 * LIVE where it can be (d, 2026-11-27): Bluesky, Mastodon and webhooks
 * connect for real through the server (server/social.js), which keeps the
 * credentials and posts; it also sends scheduled posts on time. The other
 * networks need an approved app first, so they stay in PRACTICE mode: a
 * push stores a pretend permalink and pretend numbers.
 *
 *   #compose[/<post id>]  make or edit a post (#compose/new/<kind>/<source id> starts from something)
 *   #queue                drafts and scheduled posts
 *   #calendar             the month, with what goes out when
 *   #posted               what went out, with its numbers
 *   #channels             connect networks (live or practice)
 *   #insights             reach by network, the posts that did best
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'social', org });
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const store = new Store(loadSocial(), applyCollectionOp);
autosaveDoc('social', store, 200);
const canEdit = canWriteDoc('social');
const me = currentUser(org);
const doc = () => store.doc;

const app = document.querySelector('#app');
app.classList.add('frame', 'social-app');
let side = h('nav');
const main = h('section', { class: 'palette-main so-main' });
app.replaceChildren(side, main);

// What posts are made from.
// Episodes only for people with the podcast plugin: the integrator doesn't read podcasts on its own, so a role with podcasts off doesn't see them here.
const src = {
  podcasts: plugins.has('podcasts') ? loadPodcasts() : null,
  pages: loadPages(),
  data: loadData(),
  strategy: plugins.has('strategy') ? loadStrategy() : null,
  dashboards: loadDashboards(),
};
const today = new Date().toISOString().slice(0, 10);
const measures = src.strategy ? Object.values(measureIndex(src.strategy)) : [];
const episodes = src.podcasts ? Object.values(src.podcasts.episodes).filter((e) => published(e, today) && src.podcasts.podcasts[e.podcastId]).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)) : [];
const articles = Object.values(src.pages.pages ?? {}).filter((p) => p.status === 'published').sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
const dashboards = Object.values(src.dashboards.dashboards ?? {}).filter((d) => d.visibility === 'public');
const siteUrl = (p) => org.sites[p.siteId]?.url ? `${org.sites[p.siteId].url.replace(/\/$/, '')}/${p.slug}` : '';

/* ----------------------------------------------------------- the pictures a post carries */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const svgUrl = (inner, w = 1080, hgt = 1080) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${hgt}" width="${w}" height="${hgt}">${inner}</svg>`)}`;
const wrapWords = (text, n) => { const out = []; let line = ''; for (const w of String(text).split(/\s+/)) { if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ` ${w}`; } if (line.trim()) out.push(line.trim()); return out; };
const hueFor = (seed) => scheme('square', [...String(seed)].reduce((a, c) => a + c.charCodeAt(0), 0) % 12, 4)[0];

/** An audiogram card for an episode: colour, title, show and a waveform (an upright video when pushed for real). */
function audiogram(e) {
  const show = src.podcasts?.podcasts[e.podcastId];
  const bg = hueFor(e.id); const ink = inkOn(bg);
  const bars = Array.from({ length: 46 }, (_, i) => { const v = 40 + Math.abs(Math.sin(i * 1.7 + e.title.length) * 150) + (i % 5) * 12; return `<rect x="${110 + i * 19}" y="${1330 - v / 2}" width="10" height="${v}" rx="5" fill="${ink}" opacity="${0.55 + (i % 3) * 0.15}"/>`; }).join('');
  const lines = wrapWords(e.title, 18).slice(0, 4).map((l, i) => `<text x="110" y="${640 + i * 104}" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="92" fill="${ink}">${esc(l)}</text>`).join('');
  return svgUrl(`<rect width="1080" height="1920" fill="${bg}"/><rect x="60" y="60" width="960" height="1800" rx="48" fill="none" stroke="${ink}" stroke-width="6"/><text x="110" y="300" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="40" letter-spacing="6" fill="${ink}">${esc((show?.title ?? t('critique.main.podcast')).toUpperCase())}</text><text x="110" y="370" font-family="Inter,Arial,sans-serif" font-size="40" fill="${ink}" opacity=".8">${e.season ? `${t('critique.main.season', { season: e.season })} ` : ''}Episode ${e.number ?? ''}</text>${lines}${bars}<circle cx="540" cy="1620" r="78" fill="${ink}"/><path d="M515 1580 L585 1620 L515 1660 Z" fill="${bg}"/>`, 1080, 1920);
}
/** A data card: one number, big, on a wheel colour, with a black rule. */
function dataCard(m) {
  const series = src.data.series?.[m.id];
  const last = series?.points?.at(-1);
  const first = series?.points?.[0];
  const value = last?.value ?? m.target ?? '';
  const bg = hueFor(m.id); const ink = inkOn(bg);
  const change = first && last && first.value ? Math.round(((last.value - first.value) / Math.abs(first.value)) * 100) : null;
  const name = wrapWords(m.name, 22).slice(0, 3).map((l, i) => `<text x="90" y="${700 + i * 76}" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="64" fill="${ink}">${esc(l)}</text>`).join('');
  return svgUrl(`<rect width="1080" height="1080" fill="${bg}"/><rect x="90" y="150" width="140" height="14" fill="${INK}"/><text x="90" y="520" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="300" fill="${ink}">${esc(Number(value).toLocaleString(locale()))}</text>${name}<text x="90" y="960" font-family="Inter,Arial,sans-serif" font-size="40" fill="${ink}" opacity=".85">${esc(m.unit ?? '')}${change != null ? ` · ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% since ${first.date.slice(0, 7)}` : ''}</text><rect x="0" y="1040" width="1080" height="40" fill="#fff"/><text x="1000" y="1070" text-anchor="end" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="28" fill="${INK}">${esc(org.name)}</text>`);
}
/** A dashboard snapshot: its title and a few of its numbers as bars, in wheel colours. */
function dashCard(d) {
  const hues = scheme('analogous', hueFor(d.id), 5);
  const ms = measures.slice(0, 5);
  const bars = ms.map((m, i) => { const v = src.data.series?.[m.id]?.points?.at(-1)?.value ?? 0; const tt = Number(m.target) || v || 1; const w = Math.max(40, Math.min(880, (v / tt) * 880)); return `<rect x="100" y="${380 + i * 120}" width="880" height="64" rx="10" fill="${tint(hues[i], 0.75)}"/><rect x="100" y="${380 + i * 120}" width="${w}" height="64" rx="10" fill="${hues[i]}"/><text x="120" y="${424 + i * 120}" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="30" fill="${inkOn(hues[i])}">${esc(m.name.slice(0, 44))}</text>`; }).join('');
  return svgUrl(`<rect width="1080" height="1080" fill="#fff"/><rect x="40" y="40" width="1000" height="1000" rx="36" fill="none" stroke="${INK}" stroke-width="5"/><text x="100" y="200" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="62" fill="${INK}">${esc(d.title.slice(0, 26))}</text><text x="100" y="270" font-family="Inter,Arial,sans-serif" font-size="34" fill="${INK}" opacity=".7">Live from our numbers · ${esc(org.name)}</text>${bars}`);
}
/** A blog post's card: the cover if it has one, else its title on a colour. */
function articleCard(p) {
  if (p.cover?.url || p.cover?.src) return p.cover.url ?? p.cover.src;
  const bg = hueFor(p.id); const ink = inkOn(bg);
  const lines = wrapWords(p.title, 20).slice(0, 4).map((l, i) => `<text x="90" y="${420 + i * 96}" font-family="Georgia,serif" font-weight="700" font-size="84" fill="${ink}">${esc(l)}</text>`).join('');
  return svgUrl(`<rect width="1080" height="1080" fill="${bg}"/><text x="90" y="250" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="34" letter-spacing="5" fill="${ink}">ON THE BLOG</text>${lines}<rect x="90" y="900" width="200" height="12" fill="${INK}"/>`);
}

/** Start a post from something in Dashi: the words and the picture are drafted for you. */
function draftFrom(kind, id) {
  const base = { id: uid('post'), kind, title: '', text: '', source: null, media: null, networks: Object.values(doc().channels).filter((c) => c.connected).map((c) => c.network), perNetwork: {}, status: 'draft', scheduledAt: null, postedAt: null, results: {}, createdBy: me?.id ?? null, createdAt: new Date().toISOString(), campaign: '' };
  if (kind === 'episode') {
    const e = episodes.find((x) => x.id === id) ?? episodes[0];
    if (!e) return base;
    const show = src.podcasts.podcasts[e.podcastId];
    return { ...base, title: e.title, source: { type: 'episode', id: e.id }, media: { kind: 'audiogram', src: audiogram(e), alt: `${e.title}, ${show?.title}` },
      text: t('critique.tpl.newEpisode', { show: show?.title ?? t('critique.tpl.thePodcast'), title: e.title, first: (e.description ?? '').split(/(?<=\.)\s/)[0] ?? '' }) };
  }
  if (kind === 'article') {
    const p = articles.find((x) => x.id === id) ?? articles[0];
    if (!p) return base;
    return { ...base, title: p.title, source: { type: 'page', id: p.id }, media: { kind: 'image', src: articleCard(p), alt: p.title },
      text: `${p.title}\n\n${p.summary ?? ''}${siteUrl(p) ? `\n\n${t('critique.main.readIt', { siteUrl: siteUrl(p) })}` : ''}` };
  }
  if (kind === 'datacard') {
    const m = measures.find((x) => x.id === id) ?? measures[0];
    if (!m) return base;
    const v = valueAt(src.data.series?.[m.id], today)?.value ?? src.data.series?.[m.id]?.points?.at(-1)?.value;
    return { ...base, title: m.name, source: { type: 'measure', id: m.id }, media: { kind: 'image', src: dataCard(m), alt: `${m.name}: ${v ?? ''} ${m.unit ?? ''}` },
      text: `${v != null ? Number(v).toLocaleString(locale()) : t('critique.main.newNumbers')} ${m.unit ?? ''}: ${m.name.toLowerCase()}.\n\n${t('critique.tpl.communityBuilt')}` };
  }
  if (kind === 'dashboard') {
    const d = dashboards.find((x) => x.id === id) ?? dashboards[0];
    if (!d) return base;
    return { ...base, title: d.title, source: { type: 'dashboard', id: d.id }, media: { kind: 'image', src: dashCard(d), alt: d.title },
      text: t('critique.tpl.ourNumbers', { title: d.title, about: d.description ?? '' }) };
  }
  return { ...base, title: t('critique.main.aNote'), text: '' };
}

/* ----------------------------------------------------------- routing */
const route = () => { const parts = location.hash.slice(1).split('/'); return { view: parts[0] || 'compose', a: parts[1] ?? '', b: parts[2] ?? '', c: parts[3] ?? '' }; };
store.addEventListener('change', () => { if (!editing) render(); });
window.addEventListener('hashchange', render);
let editing = null;

/*
 * Live accounts, from the server (never their secrets). Without a server
 * (the local demo) every network is practice.
 */
const live = { networks: [], accounts: {}, oauth: {} };
const api = async (method, path, body) => {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || t('critique.main.itDidntWork', { status: res.status }));
  return data;
};
async function loadLive() {
  if (!isHosted()) return;
  try {
    const r = await api('GET', '/api/social/accounts');
    live.networks = r.live ?? [];
    live.oauth = r.oauth ?? {};
    live.accounts = Object.fromEntries((r.accounts ?? []).map((x) => [x.network, x]));
  } catch { /* no server: practice only */ }
}
const isLive = (nw) => !!live.accounts[nw] && !!doc().channels[nw]?.live;

// Scheduled posts whose time has come go out when anyone opens the page (the server sends the live ones on time).
// Posts saved without their picture (seeded ones, say) draw it from their source, here only; it is saved if the post is edited.
for (const p of Object.values(doc().posts)) if (!p.media && p.source) p.media = draftFrom(p.kind, p.source.id).media ?? null;
loadLive().then(() => { backFromNetwork(); for (const p of duePosts(doc())) push(p, { quiet: true }); if (route().view === 'channels') render(); });

/**
 * Back from a network's own sign-in page (Facebook, Instagram, Threads,
 * LinkedIn): the address says which network connected, or what went wrong.
 */
function backFromNetwork() {
  const q = new URLSearchParams(location.search);
  const nw = q.get('connected') ?? q.get('network');
  if (!q.has('connected') && !q.has('social_error')) return;
  history.replaceState(null, '', `${location.pathname}${location.hash || '#channels'}`);
  const n = networkById[nw];
  if (q.has('social_error')) { uiAlert(q.get('social_error'), { title: t('critique.oauth.didntConnect', { label: n?.label ?? '' }) }); return; }
  const acc = live.accounts[nw];
  if (!n || !acc) return;
  setChannel(nw, { network: nw, handle: acc.handle, connected: true, live: true, connectedAt: acc.connectedAt, auto: doc().channels[nw]?.auto ?? false });
  toast(t('critique.auto.main.connectedAs', { label: n.label, handle: acc.handle }), 'ok');
}

/*
 * Campaign kits (alpha 0.6 Networks): a branch of a federation sees the timed
 * campaigns its hub sent down (GET /api/network/federation) and adds them to
 * its queue as drafts, with its own name, town and contact filled in.
 */
const fed = { hub: null, kits: [], unit: null, waiting: 0 };
async function loadFederation() {
  if (!isHosted() || !plugins.has('hub')) return;
  try {
    const r = await api('GET', '/api/network/federation');
    if (r.role !== 'branch') return;
    fed.hub = r.hub;
    fed.unit = r.federation.units[r.federation.unitId] ?? null;
    fed.kits = Object.values(r.federation.published).filter((i) => i.kind === 'campaign').sort((a, b) => String(b.at).localeCompare(String(a.at)));
    fed.waiting = fed.kits.filter((k) => kitState(doc(), k) !== 'current').length;
    render();
  } catch { /* not in a federation, or no server */ }
}
loadFederation();
const kitLocal = () => ({ office: fed.unit?.name ?? org.name, town: (fed.unit?.city ?? org.contact?.address ?? '').split(',')[0].trim(), contact: org.contact?.email ?? '', ...(doc().settings.kitLocal ?? {}) });

const count = (status) => Object.values(doc().posts).filter((p) => p.status === status).length;
function drawSide(view) {
  const connected = Object.values(doc().channels).filter((c) => c.connected);
  side = swapSide(side, SideNav({ label: t('critique.main.socialMedia'), sections: [
    { title: t('critique.main.socialMedia'), items: [
      { label: t('critique.main.createAPost'), sub: t('critique.main.episodesBlogPostsDataDashboards'), icon: 'plus', href: '#compose', on: view === 'compose' },
      { label: t('critique.main.queue'), sub: t('critique.auto.main.draftsScheduled', { count: count('draft'), count2: count('scheduled') }), icon: 'listBullets', href: '#queue', on: view === 'queue' },
      { label: t('critique.main.calendar'), sub: t('critique.main.whatGoesOutWhen'), icon: 'calendar', href: '#calendar', on: view === 'calendar' },
      { label: t('critique.main.posted'), sub: t('critique.auto.main.postsWithTheirNumbers', { count: count('posted') }), icon: 'share', href: '#posted', on: view === 'posted' },
      { label: t('critique.main.channels'), sub: connected.length ? connected.map((c) => networkById[c.network]?.label).join(', ') : t('critique.main.connectYourNetworks'), icon: 'plug', href: '#channels', on: view === 'channels' },
      { label: t('critique.main.insights'), sub: t('critique.main.reachAndWhatWorked'), icon: 'chart', href: '#insights', on: view === 'insights' },
      fed.kits.length > 0 && { label: t('critique.main.campaignKits'), sub: fed.waiting ? t('critique.auto.main.from2', { waiting: fed.waiting, x: fed.hub?.name ?? t('critique.tpl.yourHub') }) : t('critique.auto.main.from', { x: fed.hub?.name ?? t('critique.tpl.yourHub') }), icon: 'flag', href: '#kits', on: view === 'kits' },
    ].filter(Boolean) },
    { title: t('critique.main.startFrom'), items: [
      { label: t('critique.main.anEpisode'), sub: t('critique.auto.main.published', { length: episodes.length }), icon: 'mic', href: '#compose/new/episode' },
      { label: t('critique.main.aBlogPost'), sub: t('critique.auto.main.articles', { length: articles.filter((p) => p.kind === 'article').length }), icon: 'news', href: '#compose/new/article' },
      { label: t('critique.main.aDataCard'), sub: t('critique.auto.main.measures', { length: measures.length }), icon: 'chart', href: '#compose/new/datacard' },
      { label: t('critique.main.aDashboard'), sub: t('critique.auto.main.public', { length: dashboards.length }), icon: 'dataviz', href: '#compose/new/dashboard' },
    ] },
  ] }));
}

const header = (current) => PluginHeader('social', {
  title: t('critique.main.socialMediaIntegrator'),
  blurb: t('critique.main.experimentalMakeAPostOnce'),
  tabs: [
    { id: 'compose', label: t('critique.main.create'), icon: 'plus' },
    { id: 'queue', label: t('critique.main.queue'), icon: 'listBullets' },
    { id: 'calendar', label: t('critique.main.calendar'), icon: 'calendar' },
    { id: 'posted', label: t('critique.main.posted'), icon: 'share' },
    { id: 'channels', label: t('critique.main.channels'), icon: 'plug' },
    { id: 'insights', label: t('critique.main.insights'), icon: 'chart' },
  ],
  current,
});

function render() {
  const r = route();
  drawSide(r.view);
  if (r.view !== 'compose') editing = null;
  let page;
  if (r.view === 'queue') page = Queue();
  else if (r.view === 'calendar') page = Calendar();
  else if (r.view === 'posted') page = Posted();
  else if (r.view === 'channels') page = Channels();
  else if (r.view === 'insights') page = Insights();
  else if (r.view === 'kits') page = Kits();
  else page = Compose(r);
  main.replaceChildren(header(r.view === 'compose' || !r.view ? 'compose' : r.view === 'kits' ? 'queue' : r.view), h('div', { class: 'so-body' }, page));
}

/* ----------------------------------------------------------- pieces */
const chip = (network, { on = true, small = false } = {}) => { const n = networkById[network]; return h('span', { class: `so-net${on ? '' : ' off'}${small ? ' sm' : ''}`, style: `--net:${n?.colour ?? INK}`, title: n?.label }, n?.short ?? '?'); };
const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const num = (n) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : Number(n).toLocaleString(locale()));

/** A post's picture as a JPEG data URL the networks take (ours are SVG), or null. */
async function rasterise(media) {
  if (!media?.src) return null;
  // A video's still (networks that take no video get it as the picture).
  if (media.kind === 'video') return /^data:image\/jpeg;/.test(media.src) ? media.src : null;
  if (/^data:image\/(png|jpeg);/.test(media.src)) return media.src;
  try {
    const img = new Image();
    img.src = media.src;
    await img.decode();
    const w = Math.min(1080, img.naturalWidth || 1080);
    const hgt = Math.round(w * ((img.naturalHeight || 1080) / (img.naturalWidth || 1080)));
    const c = Object.assign(document.createElement('canvas'), { width: w, height: hgt });
    c.getContext('2d').drawImage(img, 0, 0, w, hgt);
    for (const qual of [0.9, 0.75, 0.6]) { const url = c.toDataURL('image/jpeg', qual); if (url.length * 0.75 < 900_000) return url; }
  } catch { /* leave the picture out */ }
  return null;
}

/**
 * Before a person pushes for real: say which accounts it goes to, publicly,
 * and that Dashi can't take it back. Practice pushes need no question.
 */
async function confirmLive(post) {
  const nets = post.networks.filter((nw) => isLive(nw) && !(post.results?.[nw]?.live && post.results[nw].permalink));
  if (!nets.length) return true;
  const where = nets.map((nw) => {
    const vis = nw === 'mastodon' && live.accounts.mastodon?.visibility;
    return t('critique.auto.main.as', { label: networkById[nw].label, x: live.accounts[nw]?.handle ?? doc().channels[nw]?.handle, x2: vis && vis !== 'public' ? ` (${VIS_LABEL[vis]})` : '' });
  });
  return uiConfirm(t('critique.main.thisPostsForRealTo', { value: post.title || 'this post', list: where.join(', ') }), { title: t('critique.main.postForRealNow'), ok: t('critique.main.postNow') });
}
const VIS_LABEL = { public: 'public', unlisted: t('critique.auto.main.unlistedPublicKeptOffTimelines'), private: t('critique.auto.main.followersOnly') };

/** Send a post to its networks: for real where the network is live, as practice elsewhere. */
async function push(post, { quiet = false, ask = !quiet } = {}) {
  if (ask && !await confirmLive(post)) return false;
  const at = new Date().toISOString();
  const results = { ...(post.results ?? {}) };
  const failed = [];
  const sentLive = [];
  let image;
  for (const nw of post.networks) {
    const ch = doc().channels[nw];
    if (results[nw]?.permalink && results[nw].live) continue; // already out (the scheduler, say)
    if (!ch?.connected) { failed.push(networkById[nw]?.label); continue; }
    if (problemsFor(post, nw, doc().settings).length || liveProblems(post, nw).length) { failed.push(networkById[nw]?.label); continue; }
    if (isLive(nw)) {
      try {
        image ??= post.media ? { dataUrl: await rasterise(post.media), alt: post.media.alt ?? '' } : null;
        const r = await api('POST', '/api/social/push', { network: nw, postId: post.id, title: post.title, text: textFor(post, nw, doc().settings), image: image?.dataUrl ? image : null, video: videoOf(post) });
        results[nw] = { permalink: r.permalink, at: r.at ?? at, live: true };
        sentLive.push(networkById[nw].label);
      } catch (e) { failed.push(`${networkById[nw]?.label} (${e.message})`); }
    } else results[nw] = mockPush(post, nw, ch, at);
  }
  const ok = Object.values(results).some((r) => r.permalink || r.mock);
  const cur = doc().posts[post.id];
  if (cur) store.apply(col.update('posts', post.id, { results, status: failed.length && !ok ? 'failed' : 'posted', postedAt: at, failed }));
  const practice = Object.keys(results).filter((k) => results[k].mock && !post.results?.[k]).map((k) => networkById[k].label);
  if (quiet) return ok;
  toast(ok
    ? [sentLive.length && t('critique.main.postedTo', { list: sentLive.join(', ') }), practice.length && t('critique.auto.main.practicePushToNothingLeft', { join: practice.join(', ') }), failed.length && t('critique.auto.main.notSentTo', { join: failed.join(', ') })].filter(Boolean).join('; ').replace(/^./, (c) => c.toUpperCase())
    : t('critique.main.notSent', { list: failed.join(', ') }), ok && !failed.length ? 'ok' : 'error');
  return ok;
}

/* ----------------------------------------------------------- video from a slideshow episode */
/*
 * A slideshow podcast becomes a video here, in the browser (podcasts/show/video.js),
 * for TikTok, YouTube, Reels and the rest. It is made and watched first; it
 * goes up to the organisation's media once, when the post is saved, scheduled or pushed.
 */
const madeVideos = new Map();   // post id → { blob, url, ext } until it is uploaded
const videoOf = (post) => (post.media?.kind === 'video' && post.media.mediaId ? { mediaId: post.media.mediaId, width: post.media.width, height: post.media.height, duration: post.media.duration } : null);
const showOfPost = (post) => (post.kind === 'episode' && post.source?.id && src.podcasts ? showFor(src.podcasts, { type: 'episode', id: post.source.id }, { mediaUrl: /** @type {any} */ (mediaUrl) }) : null);
/** A live network that takes video only needs the real video, not the drawn card. */
const liveProblems = (post, nw) => (isLive(nw) && networkById[nw]?.media === 'video' && post.media?.kind !== 'video' ? [t('critique.video.needsVideo', { label: networkById[nw].label })] : []);
const clockOf = (sec) => { sec = Math.max(0, Math.round(sec || 0)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
const mb = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
/** A small still of the video, kept with the post (the full one is too big to save with it). */
async function smallPoster(dataUrl) {
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const w = Math.min(540, img.naturalWidth);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: Math.round(w * (img.naturalHeight / img.naturalWidth)) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } catch { return dataUrl; }
}
/** Send the post's video to the organisation's media, once. Returns false if it didn't go. */
async function uploadVideo(post, onProgress = () => {}) {
  if (post.media?.kind !== 'video' || post.media.mediaId) return true;
  const made = madeVideos.get(post.id);
  if (!made) { post.media = null; return true; }
  if (made.blob.size > maxUploadMb() * 1048576) { toast(t('critique.video.tooBig', { size: mb(made.blob.size), max: maxUploadMb() }), 'error'); return false; }
  try {
    const name = `${(post.title || 'video').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'video'}.${made.ext}`;
    const id = await putMedia(new File([made.blob], name, { type: made.blob.type }), { kind: 'video', onProgress });
    post.media = { ...post.media, mediaId: id };
    delete post.media.pending;
    URL.revokeObjectURL(made.url);
    madeVideos.delete(post.id);
    return true;
  } catch (e) { toast(t('critique.video.didntUpload', { why: e.message }), 'error'); return false; }
}

const VIDEO_SHAPES = [['upright', '9:16'], ['landscape', '16:9'], ['square', '1:1']];
const VIDEO_LENGTHS = [30, 60, 90, 180, 600];
/** The video panel of an episode post: choose the shape and the stretch, make it, watch it. */
function VideoPanel(post, redraw) {
  const show = showOfPost(post);
  if (!show?.slides?.length) return null;
  const v = post.media?.kind === 'video' ? post.media : null;
  const opts = post.videoOpts ??= { shape: v?.shape ?? 'upright', from: 0, length: 0 };
  const box = h('section', { class: 'so-video-panel' });
  let stop = null;
  const total = show.duration || (show.slides.at(-1).at + 5);
  const stretch = () => { const from = Math.min(opts.from, Math.max(0, total - 1)); return { from, to: opts.length ? Math.min(total, from + opts.length) : total }; };
  const player = h('div', { class: 'so-video-player' });
  if (v) {
    const el = h('video', { controls: true, playsinline: true, preload: 'metadata', poster: v.src, 'aria-label': v.alt ?? post.title });
    const made = madeVideos.get(post.id);
    if (made) el.src = made.url; else if (v.mediaId) Promise.resolve(mediaUrl(v.mediaId)).then((u) => { if (u) el.src = u; });
    player.append(el);
  }
  const make = async (how = 'auto') => {
    const ctl = new AbortController();
    stop = () => ctl.abort();
    const bar = h('progress', { max: 1, value: 0, class: 'progress progress-primary so-video-bar' });
    const said = h('span', { class: 'small' }, t('critique.video.step.slides'));
    box.replaceChildren(h('h3', {}, icon('play', 15), t('critique.video.title')),
      h('div', { class: 'so-video-making', role: 'status' }, said, bar, h('button', { type: 'button', class: 'btn btn-xs', onclick: () => stop?.() }, t('critique.video.stop'))),
      h('p', { class: 'muted small' }, how === 'realtime' ? t('critique.video.keepOpenRealtime', { time: clockOf(stretch().to - stretch().from) }) : t('critique.video.keepOpen')));
    try {
      const { from, to } = stretch();
      const out = await makeVideo(show, { shape: opts.shape, from, to, how, signal: ctl.signal, onProgress: ({ step, done }) => { said.textContent = t(`critique.video.step.${step}`); bar.value = step === 'slides' ? done * 0.1 : step === 'sound' ? 0.1 + done * 0.1 : step === 'video' ? 0.2 + done * 0.8 : done; } });
      const old = madeVideos.get(post.id);
      if (old) URL.revokeObjectURL(old.url);
      madeVideos.set(post.id, { blob: out.blob, url: URL.createObjectURL(out.blob), ext: out.ext });
      const ep = episodes.find((e) => e.id === post.source.id);
      post.media = { kind: 'video', src: out.poster ? await smallPoster(out.poster) : audiogram(ep), alt: t('critique.video.alt', { title: show.title }), pending: true,
        shape: out.shape, width: out.width, height: out.height, duration: Math.round(out.duration), size: out.blob.size, type: out.type, how: out.how,
        // What every network takes: MP4 with H.264 pictures and AAC sound.
        standard: out.type === 'video/mp4' && (out.audio === 'aac' || out.audio == null) && out.how === 'fast' };
    } catch (e) {
      if (e.name !== 'AbortError') toast(t('critique.video.didntMake', { why: e.message }), 'error');
    }
    stop = null;
    redraw();
  };
  const fromPick = h('select', { class: 'select select-sm', 'aria-label': t('critique.video.startsAt'), onchange: (e) => { opts.from = Number(e.target.value); } },
    show.slides.map((sl, i) => h('option', { value: sl.at, selected: opts.from === sl.at }, `${clockOf(sl.at)} · ${i + 1}. ${sl.title || t('critique.video.slide')}`)));
  const lengthPick = h('select', { class: 'select select-sm', 'aria-label': t('critique.video.length'), onchange: (e) => { opts.length = Number(e.target.value); } },
    h('option', { value: 0, selected: !opts.length }, t('critique.video.toTheEnd', { time: clockOf(total) })),
    VIDEO_LENGTHS.filter((n) => n < total).map((n) => h('option', { value: n, selected: opts.length === n }, n < 60 ? t('critique.video.seconds', { n }) : t('critique.video.minutes', { n: n / 60 }))));
  const support = h('p', { class: 'muted small' });
  videoSupport().then((sup) => {
    support.textContent = sup.fast ? (sup.aac ? t('critique.video.fastHere') : t('critique.video.fastNoAac')) : sup.realtime ? t('critique.video.realtimeHere') : t('critique.video.noneHere');
    if (!sup.fast && !sup.realtime) for (const b of box.querySelectorAll('.so-video-make')) b.disabled = true;
  });
  const made = madeVideos.get(post.id);
  box.replaceChildren(
    h('h3', {}, icon('play', 15), t('critique.video.title')),
    h('p', { class: 'muted small' }, t('critique.video.lead')),
    v && h('div', { class: `so-video-made shape-${v.shape ?? 'upright'}` }, player,
      h('div', { class: 'so-video-meta' },
        h('strong', {}, `${v.type === 'video/webm' ? 'WebM' : 'MP4'} · ${v.width}×${v.height} · ${clockOf(v.duration)} · ${mb(v.size)}`),
        h('span', { class: 'muted small' }, v.mediaId ? t('critique.video.inMedia') : t('critique.video.uploadsOnce')),
        !v.standard && h('p', { class: 'so-note' }, icon('alert', 16), h('span', {}, v.type === 'video/webm' ? t('critique.video.webmNote') : t('critique.video.soundNote'))),
        h('div', { class: 'so-video-acts' },
          made && h('a', { class: 'btn btn-xs', href: made.url, download: `${post.title || 'video'}.${made.ext}` }, icon('download', 13), t('critique.video.download')),
          !made && v.mediaId && h('a', { class: 'btn btn-xs', href: `/media/${encodeURIComponent(v.mediaId)}?download`, download: '' }, icon('download', 13), t('critique.video.download')),
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', disabled: !canEdit, onclick: () => { const ep = episodes.find((e) => e.id === post.source.id); const o = madeVideos.get(post.id); if (o) { URL.revokeObjectURL(o.url); madeVideos.delete(post.id); } post.media = ep ? { kind: 'audiogram', src: audiogram(ep), alt: ep.title } : null; redraw(); } }, t('critique.video.remove'))))),
    h('div', { class: 'so-video-opts' },
      h('div', { class: 'so-field' }, h('span', {}, t('critique.video.shape')),
        h('div', { class: 'so-video-shapes', role: 'radiogroup', 'aria-label': t('critique.video.shape') }, VIDEO_SHAPES.map(([id, ratio]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(opts.shape === id), class: `so-video-shape${opts.shape === id ? ' on' : ''}`, onclick: () => { opts.shape = id; redraw(); } },
          h('i', { class: `so-shape-ico s-${id}`, 'aria-hidden': 'true' }), h('strong', {}, t(`critique.video.shape.${id}`)), h('small', {}, `${ratio} · ${t(`critique.video.shapeFor.${id}`)}`))))),
      h('label', { class: 'so-field' }, h('span', {}, t('critique.video.startsAt')), fromPick),
      h('label', { class: 'so-field' }, h('span', {}, t('critique.video.length')), lengthPick)),
    h('div', { class: 'so-video-go' },
      h('button', { type: 'button', class: `btn btn-sm so-video-make ${v ? '' : 'btn-primary'}`, disabled: !canEdit, onclick: () => make('auto') }, icon('play', 14), v ? t('critique.video.makeAgain') : t('critique.video.make')),
      support));
  return box;
}

/* ----------------------------------------------------------- create */
function Compose(r) {
  setCrumbs(r.a && r.a !== 'new' ? [{ label: doc().posts[r.a]?.title || t('critique.main.aPost') }] : []);
  let post;
  if (r.a === 'new') post = draftFrom(r.b || 'note', r.c);
  else if (r.a && doc().posts[r.a]) post = structuredClone(doc().posts[r.a]);
  else return Start();
  editing = post;
  let tab = 'all';
  const wrap = h('div', { class: 'so-compose' });
  const kitText = post.kit ? post.text : null;
  const save = (status, patch = {}) => {
    Object.assign(post, patch, { status });
    // A kit post the branch has reworded is its own now: a newer kit won't overwrite it.
    if (post.kit && post.text !== kitText) post.kit = { ...post.kit, edited: true };
    editing = null;
    if (doc().posts[post.id]) store.apply(col.update('posts', post.id, post));
    else store.apply(col.add('posts', post));
    return post;
  };
  const draw = () => {
    const settings = doc().settings;
    const sourceList = post.kind === 'episode' ? episodes.map((e) => [e.id, `${src.podcasts.podcasts[e.podcastId]?.title} · ${e.title}`])
      : post.kind === 'article' ? articles.map((p) => [p.id, `${p.kind === 'article' ? t('critique.main.blog') : t('critique.main.page')} · ${p.title}`])
      : post.kind === 'datacard' ? measures.map((m) => [m.id, `${m.name} (${m.nodeTitle})`])
      : post.kind === 'dashboard' ? dashboards.map((d) => [d.id, d.title]) : [];
    const pick = sourceList.length ? h('select', { class: 'select select-sm w-full', 'aria-label': t('critique.main.madeFrom'), onchange: (e) => { const fresh = draftFrom(post.kind, e.target.value); Object.assign(post, { title: fresh.title, text: fresh.text, source: fresh.source, media: fresh.media }); draw(); } },
      sourceList.map(([id, label]) => h('option', { value: id, selected: post.source?.id === id }, label))) : null;
    const text = tab === 'all' ? post.text : (post.perNetwork[tab]?.text ?? textFor(post, tab, settings));
    const limit = tab === 'all' ? Math.min(...post.networks.map((n) => networkById[n]?.limit ?? 5000), 5000) : networkById[tab].limit;
    const counter = h('span', { class: `so-count${text.length > limit ? ' over' : ''}` }, `${text.length} / ${limit}`);
    const box = h('textarea', { class: 'textarea w-full so-text', rows: 7, 'aria-label': tab === 'all' ? t('critique.main.postText') : t('critique.main.textFor', { label: networkById[tab].label }), value: text,
      oninput: (e) => { if (tab === 'all') post.text = e.target.value; else post.perNetwork[tab] = { text: e.target.value }; counter.textContent = `${e.target.value.length} / ${limit}`; counter.classList.toggle('over', e.target.value.length > limit); drawPreviews(); } });
    const channels = doc().channels;
    const previews = h('div', { class: 'so-previews' });
    // One network's tab shows just its preview; Every network shows them all.
    const drawPreviews = () => previews.replaceChildren(...(tab !== 'all' ? [tab] : post.networks.length ? post.networks : ['instagram']).map((nw) => Preview(post, nw, settings)));
    drawPreviews();
    const at = h('input', { type: 'datetime-local', class: 'input input-sm', 'aria-label': t('critique.main.whenItGoesOut'), value: (post.scheduledAt ?? new Date(Date.now() + 864e5).toISOString()).slice(0, 16) });
    const problems = post.networks.flatMap((nw) => [...problemsFor(post, nw, settings), ...liveProblems(post, nw)].map((x) => [nw, x]));
    // The video goes up once, as the post is saved, scheduled or pushed.
    const withVideo = (fn) => async (e) => {
      const btn = e.currentTarget;
      if (post.media?.kind === 'video' && !post.media.mediaId) {
        const label = btn.textContent;
        btn.disabled = true;
        const ok = await uploadVideo(post, (f) => { btn.textContent = t('critique.video.uploading', { pct: Math.round(f * 100) }); });
        btn.disabled = false;
        btn.textContent = label;
        if (!ok) { draw(); return; }
      }
      fn();
    };
    wrap.replaceChildren(
      h('div', { class: 'so-editor' },
        h('div', { class: 'so-kinds', role: 'radiogroup', 'aria-label': t('critique.main.whatItIs') }, POST_KINDS.map((k) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(post.kind === k.id), class: `so-kind${post.kind === k.id ? ' on' : ''}`, onclick: () => { const fresh = draftFrom(k.id); Object.assign(post, { kind: k.id, title: fresh.title, text: fresh.text, source: fresh.source, media: fresh.media }); draw(); } }, icon(k.icon, 18), h('strong', {}, k.label), h('small', {}, k.sub)))),
        pick && h('label', { class: 'so-field' }, h('span', {}, t('critique.main.madeFrom')), pick),
        VideoPanel(post, draw),
        h('label', { class: 'so-field' }, h('span', {}, t('critique.main.nameForYourQueue')), h('input', { class: 'input input-sm w-full', value: post.title, oninput: (e) => { post.title = e.target.value; } })),
        h('div', { class: 'so-field' }, h('span', {}, t('critique.main.whereItGoes')),
          h('div', { class: 'so-nets' }, NETWORKS.map((n) => {
            const connected = channels[n.id]?.connected;
            const on = post.networks.includes(n.id);
            return h('button', { type: 'button', class: `so-net-toggle${on ? ' on' : ''}`, 'aria-pressed': String(on), disabled: !connected, title: connected ? `${n.label}: ${n.shape}` : t('critique.auto.main.isntConnectedSeeChannels', { label: n.label }),
              onclick: () => { post.networks = on ? post.networks.filter((x) => x !== n.id) : [...post.networks, n.id]; if (!post.networks.includes(tab)) tab = 'all'; draw(); } }, chip(n.id, { on: connected }), n.label);
          }))),
        h('div', { class: 'so-tabs', role: 'tablist' },
          h('button', { role: 'tab', class: tab === 'all' ? 'on' : '', onclick: () => { tab = 'all'; draw(); } }, t('critique.main.everyNetwork')),
          post.networks.map((nw) => h('button', { role: 'tab', class: `${tab === nw ? 'on' : ''}${post.perNetwork[nw] ? ' own' : ''}`, title: post.perNetwork[nw] ? t('critique.main.hasItsOwnWords') : t('critique.main.usesTheMainWords'), onclick: () => { tab = nw; draw(); } }, chip(nw, { small: true }), networkById[nw].label))),
        h('div', { class: 'so-field' }, box, h('div', { class: 'so-text-foot' }, counter,
          tab !== 'all' && post.perNetwork[tab] && h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { delete post.perNetwork[tab]; draw(); } }, t('critique.main.useTheMainWordsAgain')),
          tab === 'all' && settings.hashtags.length > 0 && h('small', { class: 'muted' }, t(settings.signoff ? 'critique.tpl.addsTagsSignoff' : 'critique.tpl.addsTags', { tags: settings.hashtags.map((tt) => `#${tt}`).join(' ') })))),
        problems.length > 0 && h('ul', { class: 'so-problems' }, problems.map(([nw, x]) => h('li', {}, chip(nw, { small: true }), x))),
        h('div', { class: 'so-actions' },
          h('button', { class: 'btn btn-sm', disabled: !canEdit, onclick: withVideo(() => { save('draft'); toast(t('critique.main.savedAsADraft')); location.hash = '#queue'; }) }, t('critique.main.saveDraft')),
          h('span', { class: 'so-sched' }, at, h('button', { class: 'btn btn-sm btn-secondary', disabled: !canEdit || !post.networks.length, onclick: withVideo(() => { save('scheduled', { scheduledAt: new Date(at.value).toISOString() }); toast(t('critique.main.scheduledFor', { date: when(new Date(at.value).toISOString()) })); location.hash = '#calendar'; }) }, icon('clock', 14), t('critique.main.schedule'))),
          h('button', { class: 'btn btn-sm btn-primary', disabled: !canEdit || !post.networks.length, onclick: withVideo(async () => { if (!await confirmLive(post)) return; const p = save('draft'); location.hash = '#posted'; push(doc().posts[p.id], { ask: false }); }) }, icon('share', 14), t('critique.main.pushNow'))),
        liveNote(post)),
      h('div', { class: 'so-side' }, h('h3', {}, t('critique.main.howItLooks')), previews));
  };
  draw();
  return wrap;
}

/** Under the buttons: which networks post for real, and what a scheduled live post leaves out. */
function liveNote(post) {
  const real = post.networks.filter(isLive);
  const practice = post.networks.filter((nw) => !isLive(nw));
  if (!post.networks.length) return null;
  return h('p', { class: 'so-live-note muted small' },
    real.length ? [h('span', { class: 'so-live-tag' }, t('critique.main.live')), ` ${t('critique.main.postForReal2', { list: real.map((nw) => networkById[nw].label).join(', ') })}`] : null,
    practice.length ? ` ${t('critique.auto.main.practiceNothingLeavesDashi', { join: practice.map((nw) => networkById[nw].label).join(', '), x: practice.length === 1 ? 'is' : 'are' })}` : null,
    real.length && post.media ? t('critique.main.scheduledPostsGoToLive') : null);
}

function Start() {
  const tile = (k, href, extra) => h('a', { class: 'so-start', href }, h('span', { class: 'so-start-ico' }, icon(k.icon, 22)), h('strong', {}, k.label), h('small', {}, extra ?? k.sub));
  const recent = (list, kind, label) => list.length > 0 && h('section', { class: 'so-recent' }, h('h3', {}, label),
    h('div', { class: 'so-recent-list' }, list.slice(0, 4).map(([id, title, sub]) => h('a', { href: `#compose/new/${kind}/${id}` }, h('strong', {}, title), h('small', { class: 'muted' }, sub)))));
  return h('div', { class: 'so-startpage' },
    h('div', { class: 'so-starts' }, POST_KINDS.map((k) => tile(k, `#compose/new/${k.id}`))),
    !Object.values(doc().channels).some((c) => c.connected) && h('p', { class: 'so-note' }, icon('plug', 16), t('critique.main.noNetworksAreConnectedYet'), h('a', { href: '#channels' }, t('critique.main.connectOne')), t('critique.main.toPushPostsBlueskyMastodon')),
    recent(episodes.map((e) => [e.id, e.title, src.podcasts.podcasts[e.podcastId]?.title]), 'episode', t('critique.main.newEpisodesToShare')),
    recent(articles.filter((p) => p.kind === 'article').map((p) => [p.id, p.title, p.publishedAt]), 'article', t('critique.main.latestBlogPosts')),
    recent(measures.map((m) => [m.id, m.name, m.nodeTitle]), 'datacard', t('critique.main.numbersWorthACard')));
}

/** A network's preview: handle, text as that network gets it, the picture, and the counts it would show. */
function Preview(post, nw, settings) {
  const n = networkById[nw];
  const ch = doc().channels[nw];
  const text = textFor(post, nw, settings);
  const shown = text.length > 280 && nw !== 'linkedin' ? t('critique.auto.main.more', { slice: text.slice(0, 260) }) : text;
  const tall = n.media === 'video';
  const res = post.results?.[nw];
  return h('article', { class: `so-preview net-${nw}${tall ? ' tall' : ''}`, style: `--net:${n.colour}` },
    h('header', {}, chip(nw, { small: true }), h('span', {}, h('strong', {}, org.name), h('small', {}, ch?.handle ?? `@${n.id}`))),
    post.media && (post.media.kind === 'video'
      ? h('span', { class: `so-preview-video shape-${post.media.shape ?? 'upright'}` }, h('img', { src: post.media.src, alt: post.media.alt ?? '' }), h('span', { class: 'so-play', 'aria-hidden': 'true' }, icon('play', 20)), h('small', {}, clockOf(post.media.duration)))
      : h('img', { src: post.media.src, alt: post.media.alt ?? '' })),
    h('p', {}, shown),
    res && h('footer', {}, res.stats ? [h('span', {}, icon('eye', 13), num(res.stats.views)), h('span', {}, icon('heart', 13), num(res.stats.likes)), h('span', {}, icon('share', 13), num(res.stats.shares))] : h('span', { class: 'so-live-tag' }, res.error ? t('critique.main.didntGo') : t('critique.main.live')),
      res.permalink && h('a', { href: res.permalink, target: '_blank', rel: 'noopener', title: res.live ? t('critique.main.openThePost') : t('critique.main.pretendLink') }, t('critique.main.view'))));
}

/* ----------------------------------------------------------- queue, calendar, posted */
/** A posted post's numbers; live posts have none yet (the networks' own counts come later), so they link to the post. */
function RowStats(p, tt) {
  const res = Object.values(p.results ?? {});
  const liveOne = res.find((r) => r.live && r.permalink);
  if (res.length && res.every((r) => r.live)) return h('span', { class: 'so-row-stats' }, h('span', { class: 'so-live-tag' }, t('critique.main.live')), liveOne && h('a', { href: liveOne.permalink, target: '_blank', rel: 'noopener' }, t('critique.main.view')));
  return h('span', { class: 'so-row-stats' }, h('span', {}, icon('eye', 13), num(tt.views)), h('span', {}, icon('heart', 13), num(tt.likes)), liveOne && h('span', { class: 'so-live-tag', title: t('critique.main.someOfItWentOut') }, t('critique.main.live')));
}
function Row(p) {
  const k = kindById[p.kind] ?? kindById.note;
  const tt = totalStats(p);
  return h('li', { class: `so-row st-${p.status}` },
    p.media ? h('img', { class: 'so-thumb', src: p.media.src, alt: '' }) : h('span', { class: 'so-thumb so-thumb-ico' }, icon(k.icon, 18)),
    h('div', { class: 'so-row-text' },
      h('a', { href: `#compose/${p.id}` }, h('strong', {}, p.title || k.label)),
      h('small', { class: 'muted' }, [k.label, p.status === 'scheduled' ? t('critique.auto.main.goesOut', { when: when(p.scheduledAt) }) : p.status === 'posted' ? t('critique.auto.main.posted', { when: when(p.postedAt) }) : p.status === 'failed' ? t('critique.auto.main.needsALook') : p.kit && p.scheduledAt ? t('critique.auto.main.draftPlannedFor', { when: when(p.scheduledAt) }) : 'draft', p.campaign, p.kit && (p.kit.edited ? t('critique.auto.main.fromAKitReworded') : t('critique.auto.main.fromACampaignKit'))].filter(Boolean).join(' · '))),
    h('span', { class: 'so-row-nets' }, p.networks.map((nw) => chip(nw, { small: true, on: !!p.results?.[nw] || p.status !== 'posted' }))),
    p.status === 'posted' ? RowStats(p, tt) : h('span'),
    h('span', { class: 'so-row-tools' },
      p.status !== 'posted' && canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => push(p) }, t('critique.main.pushNow')),
      p.status === 'posted' && p.failed?.length > 0 && canEdit && h('button', { class: 'btn btn-xs', title: t('critique.main.didntGoTo', { list: p.failed.join(', ') }), onclick: () => push(p) }, t('critique.main.tryAgain')),
      canEdit && h('button', { class: 'btn btn-xs btn-ghost', title: t('critique.main.makeACopy'), onclick: () => { const id = uid('post'); store.apply(col.add('posts', { ...structuredClone(p), id, status: 'draft', results: {}, postedAt: null, scheduledAt: null, title: `${p.title} (copy)`, createdAt: new Date().toISOString() })); location.hash = `#compose/${id}`; } }, t('critique.main.copy')),
      canEdit && h('button', { class: 'btn btn-xs btn-ghost btn-square', 'aria-label': t('critique.main.delete', { title: p.title }), onclick: async () => { if (await uiConfirm(`${t('critique.tpl.deleteQ', { title: p.title })}${p.status === 'posted' ? ` ${t('critique.main.dashiForgetsItButAnything')}` : ''}`)) store.apply(col.remove('posts', p.id)); } }, icon('trash', 13))));
}

function Queue() {
  setCrumbs([]);
  const list = Object.values(doc().posts).filter((p) => p.status !== 'posted');
  const group = (status) => list.filter((p) => p.status === status).sort((a, b) => (a.scheduledAt ?? a.createdAt ?? '').localeCompare(b.scheduledAt ?? b.createdAt ?? ''));
  return h('div', {},
    ['failed', 'scheduled', 'draft'].map((st) => group(st).length > 0 && h('section', { class: 'so-group' }, h('h3', {}, STATUSES.find((s) => s.id === st).label, h('small', { class: 'muted' }, ` ${group(st).length}`)), h('ul', { class: 'so-list' }, group(st).map(Row)))),
    !list.length && h('p', { class: 'empty' }, t('critique.main.nothingWaiting'), h('a', { href: '#compose' }, t('critique.main.createAPost')), '.'));
}

function Posted() {
  setCrumbs([]);
  const list = Object.values(doc().posts).filter((p) => p.status === 'posted').sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));
  return list.length ? h('ul', { class: 'so-list' }, list.map(Row)) : h('p', { class: 'empty' }, t('critique.main.nothingPostedYet'));
}

let month = new Date(); month.setDate(1);
function Calendar() {
  setCrumbs([]);
  const y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const byDay = {};
  for (const p of Object.values(doc().posts)) { const iso = p.status === 'posted' ? p.postedAt : p.scheduledAt; if (!iso) continue; const d = new Date(iso); (byDay[key(d)] ??= []).push(p); }
  const todayKey = key(new Date());
  return h('div', { class: 'so-cal-wrap' },
    h('div', { class: 'so-cal-head' },
      h('button', { class: 'btn btn-sm btn-ghost btn-square', 'aria-label': t('critique.main.previousMonth'), onclick: () => { month = new Date(y, m - 1, 1); render(); } }, '‹'),
      h('h3', {}, first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })),
      h('button', { class: 'btn btn-sm btn-ghost btn-square', 'aria-label': t('critique.main.nextMonth'), onclick: () => { month = new Date(y, m + 1, 1); render(); } }, '›')),
    h('div', { class: 'so-cal' },
      [t('critique.main.mon'), t('critique.main.tue'), t('critique.main.wed'), t('critique.main.thu'), t('critique.main.fri'), t('critique.main.sat'), t('critique.main.sun')].map((d) => h('b', {}, d)),
      days.map((d) => h('div', { class: `so-day${d.getMonth() !== m ? ' other' : ''}${key(d) === todayKey ? ' today' : ''}` },
        h('span', { class: 'so-day-n' }, d.getDate()),
        (byDay[key(d)] ?? []).slice(0, 3).map((p) => h('a', { class: `so-cal-post st-${p.status}`, href: `#compose/${p.id}`, title: `${p.title} · ${STATUSES.find((s) => s.id === p.status)?.label}` }, p.networks.slice(0, 3).map((nw) => chip(nw, { small: true })), h('span', {}, p.title))),
        (byDay[key(d)] ?? []).length > 3 && h('small', { class: 'muted' }, t('critique.main.more', { num: String(byDay[key(d)].length - 3) }))))));
}

/* ----------------------------------------------------------- channels and insights */
/** How to connect each live network: what to ask for, and where to find it. */
const LIVE_FORMS = {
  bluesky: { title: t('critique.main.connectBluesky'), message: t('critique.main.useAnAppPasswordNever'),
    fields: [{ name: 'identifier', label: t('critique.main.handle'), placeholder: t('critique.main.yourorgBskySocial'), required: true }, { name: 'password', label: t('critique.main.appPassword'), type: 'password', placeholder: 'xxxx-xxxx-xxxx-xxxx', required: true, autocomplete: 'off' }] },
  mastodon: { title: t('critique.main.connectMastodon'), message: t('critique.main.onYourMastodonServerGo'),
    fields: [{ name: 'instance', label: t('critique.main.yourServer'), placeholder: t('critique.main.mastodonSocial'), required: true }, { name: 'token', label: t('critique.main.accessToken'), type: 'password', required: true, autocomplete: 'off' },
      { name: 'visibility', label: t('critique.main.whoSeesPosts'), type: 'select', value: 'unlisted', options: [{ id: 'unlisted', label: t('critique.main.unlistedPublicKeptOffTimelines') }, { id: 'public', label: t('critique.main.public') }, { id: 'private', label: t('critique.main.followersOnly') }] }] },
  webhook: { title: t('critique.main.connectAWebhook'), message: t('critique.main.eachPostIsSentTo'),
    fields: [{ name: 'url', label: t('critique.main.webhookAddress'), type: 'url', placeholder: 'https://hooks.zapier.com/hooks/catch/…', required: true }, { name: 'signingSecret', label: t('critique.main.signingSecretOptional'), type: 'password', autocomplete: 'off' }] },
};
const setChannel = (nw, patch) => store.apply(col.set('channels', { ...doc().channels, [nw]: patch && { ...(doc().channels[nw] ?? {}), ...patch } }));

/** Networks that connect on their own sign-in page: Dashi sends the person there and they come back connected. */
const usesButton = (id) => id in live.oauth;
async function connectLive(n) {
  if (usesButton(n.id)) {
    try { const r = await api('POST', `/api/social/oauth/${n.id}/start`); location.assign(r.url); } catch (e) { uiAlert(e.message, { title: t('critique.oauth.didntConnect', { label: n.label }) }); }
    return;
  }
  const form = LIVE_FORMS[n.id];
  let made = null;
  const v = await uiForm({ title: form.title, message: form.message, fields: form.fields, ok: t('critique.main.connect'), validate: async (values) => { made = await api('POST', `/api/social/accounts/${n.id}`, values); } });
  if (!v || !made) return;
  live.accounts[n.id] = { network: n.id, handle: made.handle, connectedAt: made.connectedAt };
  setChannel(n.id, { network: n.id, handle: made.handle, connected: true, live: true, connectedAt: made.connectedAt, auto: doc().channels[n.id]?.auto ?? false });
  toast(t('critique.auto.main.connectedAs', { label: n.label, handle: made.handle }));
}
async function checkLive(n, btn) {
  btn.disabled = true;
  btn.textContent = t('critique.main.checking');
  try {
    const r = await api('POST', `/api/social/accounts/${n.id}/check`);
    live.accounts[n.id] = { ...live.accounts[n.id], handle: r.handle, lastError: null };
    toast(t('critique.auto.main.worksSignedInAs', { label: n.label, handle: r.handle }), 'ok');
  } catch (e) {
    live.accounts[n.id] = { ...live.accounts[n.id], lastError: e.message };
    toast(e.message, 'error');
  }
  render();
}
async function setVisibility(v) {
  try {
    const r = await api('POST', '/api/social/accounts/mastodon/options', { visibility: v });
    live.accounts.mastodon = { ...live.accounts.mastodon, visibility: r.visibility };
    toast(t('critique.main.mastodonPostsWillBe', { value: VIS_LABEL[r.visibility] }));
  } catch (e) { toast(e.message, 'error'); }
}
async function setPrivacy(privacy) {
  try {
    const r = await api('POST', '/api/social/accounts/youtube/options', { privacy });
    live.accounts.youtube = { ...live.accounts.youtube, privacy: r.privacy };
    toast(t('critique.video.privacySet', { value: t(`critique.video.privacy.${r.privacy}`) }));
  } catch (e) { toast(e.message, 'error'); }
}
async function setPage(pageId) {
  try {
    const r = await api('POST', '/api/social/accounts/facebook/options', { pageId });
    live.accounts.facebook = { ...live.accounts.facebook, ...r };
    setChannel('facebook', { handle: r.handle });
    toast(t('critique.oauth.postsGoTo', { page: r.handle }));
  } catch (e) { toast(e.message, 'error'); }
}

/**
 * Starting from nothing: how to make the organisation's account on a
 * network and connect it, in a drawer beside the Channels list.
 */
const GUIDE_STEPS = { bluesky: 5, mastodon: 5, facebook: 5, instagram: 5, threads: 4, linkedin: 5, youtube: 5, tiktok: 5, webhook: 3 };
const GUIDE_LINKS = {
  bluesky: 'https://bsky.app', mastodon: 'https://joinmastodon.org/servers', facebook: 'https://www.facebook.com/pages/create',
  instagram: 'https://www.instagram.com/accounts/emailsignup/', threads: 'https://www.threads.com', linkedin: 'https://www.linkedin.com/signup',
  youtube: 'https://www.youtube.com', tiktok: 'https://www.tiktok.com/signup',
};
function openGuide(n) {
  const ready = live.networks.includes(n.id);
  const on = !!doc().channels[n.id]?.connected && isLive(n.id);
  let d = null;
  const body = h('div', { class: 'so-guide' },
    h('p', { class: 'so-guide-lead' }, t(`critique.guide.${n.id}.lead`)),
    h('ol', { class: 'so-guide-steps' }, Array.from({ length: GUIDE_STEPS[n.id] }, (_, i) => h('li', {}, h('strong', {}, t(`critique.guide.${n.id}.${i + 1}.title`)), h('span', {}, t(`critique.guide.${n.id}.${i + 1}.text`))))),
    usesButton(n.id) && ['facebook', 'instagram', 'threads'].includes(n.id) && h('p', { class: 'so-note' }, icon('alert', 16), h('span', {}, t('critique.guide.testerNote', { label: n.label }))),
    usesButton(n.id) && !ready && h('p', { class: 'so-note' }, icon('plug', 16), h('span', {}, t('critique.oauth.notSetUp', { label: n.label }))),
    GUIDE_LINKS[n.id] && h('p', {}, h('a', { class: 'btn btn-sm', href: GUIDE_LINKS[n.id], target: '_blank', rel: 'noopener noreferrer' }, icon('globe', 14), t('critique.guide.open', { label: n.label }))));
  d = Drawer({ title: t('critique.guide.title', { label: n.label }), sub: n.shape, lead: chip(n.id), body,
    actions: [canEdit && ready && !on && h('button', { class: 'btn btn-sm btn-primary', onclick: () => { d.close(); connectLive(n); } }, icon('plug', 14), t('critique.main.connect'))].filter(Boolean) });
}

async function disconnect(n, ch) {
  if (!await uiConfirm(`${t('critique.tpl.disconnectQ', { label: n.label })}${ch.live ? ` ${t('critique.main.dashiForgetsTheCredentials')}` : ''}`, { ok: t('critique.main.disconnect') })) return;
  if (ch.live && live.accounts[n.id]) {
    try { await api('DELETE', `/api/social/accounts/${n.id}`); } catch (e) { await uiAlert(e.message, { title: t('critique.main.couldntDisconnect') }); return; }
    delete live.accounts[n.id];
  }
  setChannel(n.id, { connected: false, live: false });
}

/** A short first-try checklist, until something has gone out for real. */
function TryLive() {
  if (Object.values(live.accounts).some((x) => x.lastUsedAt)) return null;
  return h('details', { class: 'so-try', open: true },
    h('summary', {}, icon('spark', 15), t('critique.main.tryingItLiveForThe')),
    h('ol', {},
      h('li', {}, h('strong', {}, t('critique.main.startSafe')), t('critique.main.connectAWebhookIntoYour')),
      h('li', {}, h('strong', {}, t('critique.main.checkTheConnection')), t('critique.main.itSignsInWithoutPosting')),
      h('li', {}, h('strong', {}, t('critique.main.pushOneShortPost')), t('critique.main.dashiAsksFirstAndNames')),
      h('li', {}, h('strong', {}, t('critique.main.thenScheduleOne')), t('critique.main.aFewMinutesAheadAnd'))),
    h('p', { class: 'muted small' }, t('critique.main.eachPostGoesToEach'), h('a', { href: 'help.html#new-in-0-4/social-posting' }, t('critique.main.postToSocialMediaFor')), '.'));
}

function Channels() {
  setCrumbs([]);
  const settings = doc().settings;
  const canLive = (id) => live.networks.includes(id);
  const card = (n) => {
    const ch = doc().channels[n.id];
    const on = !!ch?.connected;
    const real = on && isLive(n.id);
    const acc = live.accounts[n.id];
    return h('article', { class: `so-channel${on ? ' on' : ''}${real ? ' live' : ''}`, style: `--net:${n.colour}` },
      h('header', {}, chip(n.id, { on }), h('div', {}, h('strong', {}, n.label, real ? h('span', { class: 'so-live-badge' }, t('critique.main.live')) : on && h('span', { class: 'so-practice-badge' }, t('critique.main.practice'))),
        h('small', { class: 'muted' }, on ? t('critique.auto.main.since', { handle: ch.handle, toLocaleDateString: new Date(ch.connectedAt).toLocaleDateString(locale(), { month: 'short', year: 'numeric' }) }) : n.shape))),
      h('p', { class: 'muted small' }, `${t('critique.tpl.characters', { n: n.limit })} · ${n.media === 'required' ? t('critique.tpl.mediaRequired') : n.media === 'video' ? t('critique.tpl.videoOnly') : t('critique.tpl.picturesOptional')}`),
      real && acc?.lastError && h('p', { class: 'so-error small' }, icon('alert', 13), ` ${t('critique.main.lastTry', { lastError: acc.lastError })}`),
      real && acc?.lastUsedAt && h('p', { class: 'muted small' }, t('critique.main.lastPosted', { date: when(acc.lastUsedAt) })),
      real && acc?.expiresAt && !['instagram', 'threads'].includes(n.id) && h('p', { class: 'muted small' }, t('critique.oauth.signInAgainBy', { date: new Date(acc.expiresAt).toLocaleDateString(locale(), { month: 'long', day: 'numeric' }) })),
      real && n.id === 'facebook' && (acc?.pages?.length ?? 0) > 1 && h('label', { class: 'so-field so-vis' }, h('span', {}, t('critique.oauth.whichPage')),
        h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => setPage(e.target.value) }, acc.pages.map((pg) => h('option', { value: pg.id, selected: acc.pageId === pg.id }, pg.name)))),
      real && n.id === 'youtube' && h('label', { class: 'so-field so-vis' }, h('span', {}, t('critique.main.whoSeesPosts')),
        h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => setPrivacy(e.target.value) }, (acc?.privacies ?? ['private', 'unlisted', 'public']).map((pv) => h('option', { value: pv, selected: (acc?.privacy ?? 'private') === pv }, t(`critique.video.privacy.${pv}`))))),
      !canLive(n.id) && usesButton(n.id) && h('p', { class: 'muted small' }, t('critique.oauth.waitingForApp')),
      real && n.id === 'mastodon' && h('label', { class: 'so-field so-vis' }, h('span', {}, t('critique.main.whoSeesPosts')),
        h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => setVisibility(e.target.value) },
          Object.entries(VIS_LABEL).map(([v, label]) => h('option', { value: v, selected: (acc?.visibility ?? 'public') === v }, label.replace(/^./, (c) => c.toUpperCase()))))),
      on && h('label', { class: 'so-auto' }, h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: !!ch.auto, disabled: !canEdit, onchange: (e) => setChannel(n.id, { auto: e.target.checked }) }), t('critique.main.draftAPostForEach')),
      h('footer', {}, on
        ? [GUIDE_STEPS[n.id] && !real && guideBtn(n), h('button', { class: 'btn btn-xs btn-ghost', disabled: !canEdit, onclick: () => disconnect(n, ch) }, t('critique.main.disconnect')),
          real && h('button', { class: 'btn btn-xs', disabled: !canEdit, title: n.id === 'webhook' ? t('critique.main.sendsAPingEventDashi') : t('critique.main.signsInToCheckPosts'), onclick: (e) => checkLive(n, e.currentTarget) }, t('critique.main.checkConnection')),
          !real && canLive(n.id) && h('button', { class: 'btn btn-xs btn-primary', disabled: !canEdit, onclick: () => connectLive(n) }, t('critique.main.connectForReal'))]
        : canLive(n.id)
          ? [GUIDE_STEPS[n.id] && guideBtn(n), h('button', { class: 'btn btn-xs btn-primary', disabled: !canEdit, onclick: () => connectLive(n) }, t('critique.main.connect'))]
          : [GUIDE_STEPS[n.id] && guideBtn(n), h('button', { class: 'btn btn-xs', disabled: !canEdit, title: t('critique.main.aPracticeConnectionPostsGet'), onclick: async () => { const handle = await uiPrompt(t('critique.main.yourHandle', { label: n.label }), `@${org.name.toLowerCase().replace(/[^a-z]+/g, '')}`, { title: t('critique.main.practiseWith', { label: n.label }), ok: t('critique.main.connectForPractice'), help: t('critique.main.needsAnApprovedAppBefore', { label: n.label }) }); if (handle?.trim()) setChannel(n.id, { network: n.id, handle: handle.trim(), connected: true, live: false, connectedAt: new Date().toISOString(), auto: false }); } }, t('critique.main.practise'))]));
  };
  const guideBtn = (n) => h('button', { class: 'btn btn-xs btn-ghost so-guide-btn', onclick: () => openGuide(n) }, icon('help', 13), t('critique.guide.button'));
  const liveNets = NETWORKS.filter((n) => canLive(n.id));
  const practiceNets = NETWORKS.filter((n) => !canLive(n.id));
  return h('div', {},
    liveNets.length
      ? [h('div', { class: 'so-section-head' }, h('h3', {}, t('critique.main.postForReal')), h('span', { class: 'muted small' }, t('critique.main.dashiPostsWithYourOwn'))), TryLive(), h('div', { class: 'so-channels' }, liveNets.map(card))]
      : h('p', { class: 'so-note' }, icon('alert', 16), t('critique.main.postingForRealNeedsDashis')),
    h('div', { class: 'so-section-head' }, h('h3', {}, liveNets.length ? t('critique.main.practiceForNow') : t('critique.main.networks')), h('span', { class: 'muted small' }, t('critique.main.theseNeedAnApprovedApp'))),
    h('div', { class: 'so-channels' }, practiceNets.map(card)),
    h('section', { class: 'so-settings' }, h('h3', {}, t('critique.main.onEveryPost')),
      h('label', { class: 'so-field' }, h('span', {}, t('critique.main.hashtagsSeparatedByCommas')), h('input', { class: 'input input-sm w-full', value: settings.hashtags.join(', '), disabled: !canEdit, onchange: (e) => store.apply(col.set('settings', { ...settings, hashtags: e.target.value.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean) })) })),
      h('label', { class: 'so-field' }, h('span', {}, t('critique.main.signOff')), h('input', { class: 'input input-sm w-full', value: settings.signoff, placeholder: t('critique.main.eGGiveLocalKestrelbay'), disabled: !canEdit, onchange: (e) => store.apply(col.set('settings', { ...settings, signoff: e.target.value })) }))));
}

function Kits() {
  setCrumbs([]);
  const local = kitLocal();
  const settings = doc().settings;
  const STATE = { new: [t('critique.main.new'), 'so-kit-new'], behind: [t('critique.main.newerVersion'), 'so-kit-behind'], current: [t('critique.main.inYourQueue'), 'so-kit-current'] };
  const field = (f) => h('label', { class: 'so-field' }, h('span', {}, f.label),
    h('input', { class: 'input input-sm w-full', value: local[f.id] ?? '', placeholder: f.example, disabled: !canEdit,
      onchange: (e) => store.apply(col.set('settings', { ...settings, kitLocal: { ...(settings.kitLocal ?? {}), [f.id]: e.target.value.trim() } })) }));
  const take = (item) => {
    const connected = Object.values(doc().channels).filter((c) => c.connected).map((c) => c.network);
    const out = addKit(doc(), item, kitLocal(), { networks: connected, by: me?.id ?? null, uid });
    for (const p of Object.values(out.posts)) store.apply(doc().posts[p.id] ? col.update('posts', p.id, p) : col.add('posts', p));
    fed.waiting = fed.kits.filter((k) => kitState(doc(), k) !== 'current').length;
    toast([out.added && t('critique.auto.main.added', { added: out.added }), out.updated && t('critique.auto.main.broughtUpToVersion', { updated: out.updated, version: item.version }), out.kept && t('critique.auto.main.youChangedKeptAsThey', { kept: out.kept })].filter(Boolean).join(' · ') || t('critique.main.nothingToAdd'));
    location.hash = '#queue';
  };
  return h('div', { class: 'so-kits' },
    h('p', { class: 'so-note' }, icon('flag', 16), t('critique.tpl.hubCampaigns', { hub: fed.hub?.name ?? t('critique.tpl.yourHub') })),
    h('section', { class: 'so-panel' }, h('h3', {}, t('critique.main.yourDetails')), h('div', { class: 'so-kit-fields' }, KIT_FIELDS.map(field))),
    fed.kits.map((item) => {
      const state = kitState(doc(), item);
      const posts = kitPostsOf(item.payload);
      const w = item.payload?.window;
      return h('section', { class: `so-panel so-kit so-kit-${state}` },
        h('header', { class: 'so-kit-head' },
          h('div', {}, h('h3', {}, item.title), h('small', { class: 'muted' }, [w?.[0] && t('critique.auto.main.to', { x: w[0], x2: w[1] }), t('critique.auto.main.posts', { length: posts.length }), t('critique.auto.main.version', { version: item.version })].filter(Boolean).join(' · '))),
          h('span', { class: `so-kit-state ${STATE[state][1]}` }, STATE[state][0]),
          canEdit && state !== 'current' && h('button', { class: 'btn btn-sm btn-primary', onclick: () => take(item) }, icon('plus', 14), state === 'new' ? t('critique.main.addToMyQueue') : t('critique.main.bringUpToVersion', { version: item.version })),
          state === 'current' && h('a', { class: 'btn btn-sm btn-ghost', href: '#queue' }, t('critique.main.openTheQueue'))),
        h('ol', { class: 'so-kit-posts' }, posts.map((kp) => {
          const text = fillLocal(kp.text, local);
          const gaps = missingLocal(text);
          return h('li', {}, h('small', { class: 'muted' }, when(kitWhen(item.payload, kp))), h('p', {}, text), gaps.length > 0 && h('small', { class: 'so-kit-gap' }, icon('warn', 12), t('critique.main.fillInYourAbove', { list: fmt.list(gaps) })));
        })));
    }));
}

function Insights() {
  setCrumbs([]);
  const posted = Object.values(doc().posts).filter((p) => p.status === 'posted');
  // Refresh the pretend numbers as time passes.
  for (const p of posted) for (const [nw, res] of Object.entries(p.results ?? {})) if (!res.live) res.stats = statsFor(p, nw, res.at);
  const byNet = Object.fromEntries(NETWORKS.map((n) => [n.id, { views: 0, likes: 0, shares: 0, posts: 0 }]));
  for (const p of posted) for (const [nw, res] of Object.entries(p.results ?? {})) { const b = byNet[nw]; if (!b) continue; b.views += res.stats?.views ?? 0; b.likes += res.stats?.likes ?? 0; b.shares += res.stats?.shares ?? 0; b.posts++; }
  const all = posted.reduce((tt, p) => { const s = totalStats(p); tt.views += s.views; tt.likes += s.likes; tt.shares += s.shares; tt.comments += s.comments; return tt; }, { views: 0, likes: 0, shares: 0, comments: 0 });
  const max = Math.max(1, ...Object.values(byNet).map((b) => b.views));
  const byKind = POST_KINDS.map((k) => { const ps = posted.filter((p) => p.kind === k.id); const v = ps.reduce((tt, p) => tt + totalStats(p).views, 0); return [k, ps.length, ps.length ? Math.round(v / ps.length) : 0]; });
  const top = [...posted].sort((a, b) => totalStats(b).views - totalStats(a).views).slice(0, 5);
  return h('div', { class: 'so-insights' },
    h('p', { class: 'so-note' }, icon('alert', 16), t('critique.main.pretendNumbersMadeUpFrom')),
    h('div', { class: 'so-kpis' }, [[t('critique.main.views'), all.views], [t('critique.main.likes'), all.likes], [t('critique.main.shares'), all.shares], [t('critique.main.comments'), all.comments], [t('critique.main.posts'), posted.length]].map(([l, v]) => h('div', { class: 'so-kpi' }, h('strong', {}, num(v)), h('small', {}, l)))),
    h('section', {}, h('h3', {}, t('critique.main.viewsByNetwork')),
      h('div', { class: 'so-bars' }, NETWORKS.filter((n) => byNet[n.id].posts).map((n) => h('div', { class: 'so-bar' }, chip(n.id, { small: true }), h('span', { class: 'so-bar-name' }, n.label), h('span', { class: 'so-bar-track' }, h('i', { style: `width:${(byNet[n.id].views / max) * 100}%;background:${n.colour}` })), h('strong', {}, num(byNet[n.id].views)))))),
    h('section', {}, h('h3', {}, t('critique.main.whatWorksAverageViewsBy')),
      h('div', { class: 'so-bykind' }, byKind.filter(([, c]) => c).map(([k, c, avg]) => h('div', {}, icon(k.icon, 18), h('strong', {}, num(avg)), h('small', {}, t('critique.tpl.kindPosts', { label: k.label, n: c })))))),
    h('section', {}, h('h3', {}, t('critique.main.topPosts')), h('ul', { class: 'so-list' }, top.map(Row))));
}

render();
