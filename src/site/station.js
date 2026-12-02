import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Avatar } from '../ui/Shell.js';
import { Markdown } from '../ui/markdown.js';
import { audioSrc } from '../platform/media.js';
import { isHosted } from '../platform/storage.js';
import { showArchive, archiveBytes } from '../platform/showArchive.js';
import { zipStream } from '../core/zip.js';
import { stationView, seasonsOf, published, podcastRss, DEFAULT_LOOK, DEFAULT_MASTHEAD } from '../platform/podcasts.js';
import { siteDesign } from '../platform/siteDesign.js';
import { Masthead } from './mastheads.js';
import { short } from '../strategy/dates.js';
import { coverArt } from '../ui/standIn.js';
import { toClock } from '../platform/podcasts.js';
import { uiAlert } from '../ui/dialog.js';
import { locale } from '../i18n/index.js';
import { t } from '../i18n/index.js';

/**
 * The public podcast station: its pages (station home, a show, an
 * episode), the cards other pages embed, and the player. Used by the
 * public site (pages/site.js) and, for previews, by the Listen plugin.
 *
 * Everything is skinned twice: by the org's theme (palette and shape,
 * platform/themes.js) and by the station's look (player style, cover art
 * shape, hero layout; platform/podcasts.js LOOKS), set as classes on the
 * station's root element.
 *
 * ctx = { doc (podcasts), org, site (the site it is on), today, player, link(params) → href }
 */

/** "12:05" or "1:02:03"; nothing for an episode whose length isn't known yet (linked audio). */
export const fmtDuration = (s) => (s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.round(s) % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
export const lookClasses = (look) => `look-player-${look.player} look-art-${look.art}`;

/** A show's cover art, or generated art with its title (ui/standIn.js). */
export function Cover(show, size = 96, extra = '') {
  const style = `width:${size}px;height:${size}px`;
  return h('img', { class: `cover ${extra}`, src: show?.cover || coverArt(show ?? { title: '?' }), alt: '', style, loading: 'lazy', draggable: 'false' });
}
/** An episode's own art, else its show's. */
export function EpisodeArt(e, show, size = 56, extra = '') {
  if (!e?.cover && show?.cover) return Cover(show, size, extra);
  if (!e?.cover) return h('img', { class: `cover ${extra}`, src: coverArt({ ...show, title: e?.title || show?.title }, { label: show?.title ?? '', seed: e?.id ? `${show?.id}/${e.id}` : show?.id }), alt: '', style: `width:${size}px;height:${size}px`, loading: 'lazy', draggable: 'false' });
  return h('img', { class: `cover ${extra}`, src: e.cover, alt: '', style: `width:${size}px;height:${size}px`, loading: 'lazy', draggable: 'false' });
}

const episodeLabel = (e) => (e.type === 'full' ? `S${e.season} · E${e.number}` : `S${e.season} · ${e.type}`);
const meta = (e, show) => [show?.title, episodeLabel(e), short(e.publishedAt), fmtDuration(e.audio?.duration)].filter(Boolean).join(' · ');

function PlayButton(ctx, episodes, label, size = 'md') {
  return h('button', { class: `btn btn-primary btn-circle btn-${size} play-btn`, 'aria-label': t('site.auto.station.play', { label }), onclick: () => ctx.player.play(episodes) }, icon('play', size === 'lg' ? 22 : 16));
}

/** One episode, as a row in a list or an embed in an article. */
export function EpisodeCard(ctx, e, { showShow = true, embed = false } = {}) {
  const show = ctx.doc.podcasts[e.podcastId];
  return h('article', { class: `episode-card${embed ? ' embed' : ''}` },
    h('a', { class: 'episode-card-art', href: ctx.link({ episode: e.id }), 'aria-label': e.title, tabindex: -1 }, EpisodeArt(e, show, embed ? 72 : 56)),
    PlayButton(ctx, [e], e.title),
    h('div', { class: 'episode-card-text' },
      h('a', { class: 'episode-title', href: ctx.link({ episode: e.id }) }, e.title),
      h('span', { class: 'muted' }, meta(e, showShow ? show : null)),
      e.description && h('p', {}, e.description)));
}

/** A featured episode on the station's home: its art, title, show and the blurb the station wrote for it. */
export function FeaturedEpisodeCard(ctx, e, blurb = '') {
  const show = ctx.doc.podcasts[e.podcastId];
  return h('article', { class: 'feat-ep' },
    h('a', { class: 'feat-ep-art', href: ctx.link({ episode: e.id }), 'aria-label': e.title, tabindex: -1 }, EpisodeArt(e, show, 132)),
    h('div', { class: 'feat-ep-body' },
      h('span', { class: 'feat-ep-show' }, show?.title ?? ''),
      h('a', { class: 'feat-ep-title', href: ctx.link({ episode: e.id }) }, e.title),
      h('p', {}, blurb || e.description || ''),
      h('div', { class: 'feat-ep-foot' }, PlayButton(ctx, [e], e.title, 'sm'), h('span', { class: 'muted' }, meta(e, null)))));
}

/** A show, as a card: on the station page, or embedded in an article. */
export function ShowCard(ctx, show, { latest, count } = {}) {
  const live = Object.values(ctx.doc.episodes).filter((e) => e.podcastId === show.id && published(e, ctx.today))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  latest ??= live[0];
  count ??= live.length;
  return h('article', { class: 'show-card' },
    h('a', { href: ctx.link({ show: show.id }), class: 'show-card-art', 'aria-label': show.title }, Cover(show, 112)),
    h('div', { class: 'show-card-body' },
      h('a', { class: 'show-card-title', href: ctx.link({ show: show.id }) }, show.title),
      h('span', { class: 'muted' }, t('site.auto.station.episode', { n: count, category: show.category })),
      h('p', {}, show.description),
      latest && h('div', { class: 'show-card-latest' },
        PlayButton(ctx, [latest], latest.title, 'sm'),
        h('span', {}, h('small', { class: 'muted' }, t('site.auto.station.latest')), h('a', { href: ctx.link({ episode: latest.id }) }, latest.title))),
      show.featured && count > 0 && DownloadShow(ctx, show, 'btn-xs btn-ghost')));
}

const mb = (n) => (n >= 1073741824 ? t('site.auto.station.gb', { toFixed: (n / 1073741824).toFixed(1) }) : t('site.auto.station.mb', { max: Math.max(1, Math.round(n / 1048576)) }));

/**
 * Download a featured show as a .zip to listen to offline: the episodes,
 * a page with every detail, and a small player. On a server it streams
 * from /podcasts/<id>.zip; in the local preview the browser builds it.
 */
export function DownloadShow(ctx, show, cls = 'btn-sm') {
  const bytes = archiveBytes(ctx.doc, show.id, ctx.today);
  const label = [t('site.auto.station.downloadForOffline'), bytes ? t('site.auto.station.zip', { mb: mb(bytes) }) : '(.zip)'].join(' ');
  const title = t('site.station.offlineTitle');
  if (isHosted()) return h('a', { class: `btn ${cls}`, href: `/podcasts/${encodeURIComponent(show.id)}.zip`, download: '', title }, icon('download', 14), label);
  const btn = h('button', { class: `btn ${cls}`, title, onclick: async () => {
    btn.disabled = true;
    try {
      await buildInBrowser(ctx, show, (t) => { btn.lastChild.textContent = t; });
    } catch (err) {
      uiAlert(t('site.auto.station.theDownloadDidntWork', { message: err.message }));
    }
    btn.lastChild.textContent = label;
    btn.disabled = false;
  } }, icon('download', 14), h('span', {}, label));
  return btn;
}

async function buildInBrowser(ctx, show, say) {
  say(t('site.auto.station.gatheringEpisodes'));
  const blobs = new Map();
  for (const e of Object.values(ctx.doc.episodes).filter((x) => x.podcastId === show.id && published(x, ctx.today))) {
    const url = await audioSrc(e.audio);
    if (url) blobs.set(e.id, await (await fetch(url)).blob());
  }
  const plan = showArchive({ doc: ctx.doc, org: ctx.org, showId: show.id, today: ctx.today, audioSize: (e) => blobs.get(e.id)?.size ?? -1, sourceUrl: location.href });
  const enc = new TextEncoder();
  const entries = [
    ...plan.texts.map((t) => { const data = enc.encode(t.text); return { name: t.name, size: data.length, data }; }),
    ...plan.binaries.map((b) => ({ name: b.name, size: b.bytes.length, data: b.bytes })),
  ];
  for (const x of plan.audio.filter((y) => y.size >= 0)) entries.push({ name: x.name, size: x.size, data: new Uint8Array(await blobs.get(x.episode.id).arrayBuffer()) });
  say(t('site.auto.station.makingTheZip'));
  const parts = [];
  for await (const p of zipStream(entries)) parts.push(p);
  const a = h('a', { href: URL.createObjectURL(new Blob(parts, { type: 'application/zip' })), download: plan.filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

/**
 * The station's masthead. 'site' wears the banner of the site the station
 * lives on (or, if that site has none, the ripples), at the station's height.
 */
export function stationMasthead(st, site) {
  const m = { ...DEFAULT_MASTHEAD, ...(st.look?.masthead ?? {}) };
  if (m.preset !== 'site') return m;
  const sm = site ? siteDesign(site).masthead : null;
  return sm && sm.preset !== 'none' ? { ...sm, height: m.height } : { ...m, preset: 'ripples', image: null };
}

const plural = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
const monthName = (iso) => new Date(`${iso.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * The archive, in one of three layouts (station look `archive`):
 *   seasons   show tabs, then season chips, then the episodes: the clearest way into a long archive
 *   timeline  every episode, newest first, under its month
 *   grid      episode art in a grid
 * A search box looks across every show and season at once.
 */
function Archive(ctx, v, layout) {
  const pick = { show: v.archive[0]?.show.id ?? null };
  const search = h('input', { class: 'input input-sm archive-search', type: 'search', placeholder: t('site.auto.station.searchEveryEpisode'), 'aria-label': t('site.auto.station.searchEveryEpisode') });
  const body = h('div', { class: `archive archive-${layout}` });
  const hit = (q) => (e) => !q || `${e.title} ${e.description} ${(e.tags ?? []).join(' ')}`.toLowerCase().includes(q);
  const showOf = (e) => ctx.doc.podcasts[e.podcastId];
  const empty = (text) => h('p', { class: 'empty' }, text);

  const bySeasons = () => {
    const entry = v.archive.find((a) => a.show.id === pick.show) ?? v.archive[0];
    if (!entry) return [empty(t('site.auto.station.noEpisodesYet'))];
    return [
      v.archive.length > 1 && h('div', { class: 'arc-shows', role: 'tablist', 'aria-label': t('site.auto.station.show') }, v.archive.map(({ show, seasons: ss }) =>
        h('button', { class: `arc-show${show.id === entry.show.id ? ' on' : ''}`, role: 'tab', 'aria-selected': String(show.id === entry.show.id), onclick: () => { pick.show = show.id; setParam('season', null); draw(); } },
          Cover(show, 40), h('span', {}, h('strong', {}, show.title), h('small', {}, `${plural(ss.reduce((k, s) => k + s.episodes.length, 0), 'episode')} · ${plural(ss.length, 'season')}`))))),
      h('div', { class: 'arc-panel sx-arc-panel' },
        h('div', { class: 'arc-panel-head' }, h('div', {}, h('a', { class: 'arc-panel-title', href: ctx.link({ show: entry.show.id }) }, entry.show.title), h('span', { class: 'muted' }, entry.show.category))),
        SeasonArchive(ctx, entry.show)),
    ];
  };
  const byMonth = (eps) => {
    const months = new Map();
    for (const e of eps) { const k = e.publishedAt.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(e); }
    return [...months].map(([k, list]) => h('section', { class: 'arc-month' },
      h('h3', {}, h('span', {}, monthName(k)), h('small', { class: 'muted' }, t('site.auto.station.episode2', { n: list.length }))),
      h('div', { class: 'episode-list' }, list.map((e) => EpisodeCard(ctx, e)))));
  };
  const asGrid = (eps) => [h('div', { class: 'arc-grid' }, eps.map((e) => {
    const show = showOf(e);
    return h('article', { class: 'arc-tile' },
      h('div', { class: 'arc-tile-media' },
        h('a', { class: 'arc-tile-art', href: ctx.link({ episode: e.id }), 'aria-label': e.title }, EpisodeArt(e, show, 360, 'arc-art')),
        h('button', { class: 'btn btn-primary btn-circle btn-sm arc-tile-play', 'aria-label': t('site.auto.station.play2', { title: e.title }), onclick: () => ctx.player.play([e]) }, icon('play', 14))),
      h('a', { class: 'arc-tile-title', href: ctx.link({ episode: e.id }) }, e.title),
      h('small', { class: 'muted' }, [show?.title, episodeLabel(e), fmtDuration(e.audio?.duration)].filter(Boolean).join(' · ')));
  }))];

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const found = v.episodes.filter(hit(q));
    let kids;
    if (q) kids = found.length ? [h('p', { class: 'arc-found muted' }, t('site.auto.station.episodeMatch', { n: found.length, trim: search.value.trim() })), ...(layout === 'grid' ? asGrid(found) : [h('div', { class: 'episode-list arc-results' }, found.map((e) => EpisodeCard(ctx, e)))])] : [empty(t('site.auto.station.noEpisodesMatch'))];
    else if (!v.episodes.length) kids = [empty(t('site.auto.station.noEpisodesYet'))];
    else if (layout === 'timeline') kids = byMonth(v.episodes);
    else if (layout === 'grid') kids = asGrid(v.episodes);
    else kids = bySeasons();
    body.replaceChildren(...kids.filter(Boolean));
  };
  search.addEventListener('input', draw);
  draw();
  return h('section', { class: 'arc' },
    h('div', { class: 'section-head' }, h('h2', {}, t('site.auto.station.everyShowAndPastEpisode')), search),
    body);
}

/** The station's home: a masthead, the latest episode, featured shows, then the archive. */
export function StationHome(ctx) {
  const st = ctx.doc.station;
  const look = { ...DEFAULT_LOOK, ...st.look };
  const v = stationView(ctx.doc, ctx.today);
  const current = v.current;
  const currentShow = current && ctx.doc.podcasts[current.podcastId];
  const banner = look.hero === 'banner' ? null : Masthead(stationMasthead(st, ctx.site), { cls: 'station-mh' });
  const words = h('div', { class: 'station-hero-text' },
    h('p', { class: 'eyebrow' }, t('site.auto.station.podcastStation')),
    h('h1', {}, st.name),
    st.tagline && h('p', { class: 'station-tagline' }, st.tagline),
    st.description && h('p', { class: 'station-desc' }, st.description));
  const now = current
    ? h('div', { class: 'now-card' },
        h('a', { href: ctx.link({ episode: current.id }), tabindex: -1, 'aria-hidden': 'true' }, EpisodeArt(current, currentShow, 112)),
        h('div', { class: 'now-card-text' },
          h('span', { class: 'now-kicker' }, h('i', { class: 'now-dot', 'aria-hidden': 'true' }), t('site.auto.station.latestEpisode')),
          h('a', { class: 'now-title', href: ctx.link({ episode: current.id }) }, current.title),
          h('span', { class: 'muted' }, meta(current, currentShow)),
          h('button', { class: 'btn btn-primary btn-sm', onclick: () => ctx.player.play([current]) }, icon('play', 14), t('site.auto.station.play3'))))
    : h('p', { class: 'empty' }, t('site.auto.station.noEpisodesYet'));

  let hero;
  if (look.hero === 'masthead') {
    hero = h('section', { class: `station-hero st-masthead${banner ? '' : ' no-media'}` },
      h('div', { class: 'st-masthead-media' }, banner, h('div', { class: 'st-masthead-words' }, words)),
      now);
  } else {
    hero = h('div', { class: 'st-hero-wrap' },
      banner && h('div', { class: 'st-slim' }, Masthead({ ...stationMasthead(st, ctx.site), height: 's' }, { cls: 'station-mh' })),
      h('section', { class: 'station-hero' }, words, now));
  }

  return h('div', { class: `station station-home st-hero-${look.hero} st-archive-${look.archive}` },
    hero,
    v.featuredEpisodes.length > 0 && h('section', { class: 'featured-episodes' },
      h('div', { class: 'section-head' }, h('h2', {}, t('site.auto.station.featuredEpisodes'))),
      h('div', { class: 'feat-ep-grid' }, v.featuredEpisodes.map((f) => FeaturedEpisodeCard(ctx, f.episode, f.blurb)))),
    v.featured.length > 0 && h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, t('site.auto.station.featuredShows'))),
      h('div', { class: 'show-grid' }, v.featured.map((f) => ShowCard(ctx, f.show, f)))),
    Archive(ctx, v, look.archive));
}

/* ── Show and episode pages (refreshed 2026-11-29) ──────────────────────
   A show's page is a hero (cover, words, two actions and a quiet row of
   links), a strip of facts between hairlines, then the archive: a season
   index down the side (a strip that scrolls sideways on a phone) beside
   the chosen season's episodes. The season sits in the address
   (&season=14), so a link or the back button lands on the same season.
   An episode's page is a hero, its notes beside who is in it, the
   episodes either side, then more from its season. */

const MONTHS_LONG = [t('site.auto.station.january'), t('site.auto.station.february'), t('site.auto.station.march'), t('site.auto.station.april'), t('site.auto.station.may'), t('site.auto.station.june'), t('site.auto.station.july'), t('site.auto.station.august'), t('site.auto.station.september'), t('site.auto.station.october'), t('site.auto.station.november'), t('site.auto.station.december')];
/** "7 November 2026". */
export const longDate = (iso) => (iso ? `${+iso.slice(8, 10)} ${MONTHS_LONG[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
/** "42 min" or "1 hr 5 min": how long, in words, for a page (the player keeps the clock). */
const minutes = (s) => (s == null ? '' : s >= 3600 ? t('site.auto.station.hrMin', { floor: Math.floor(s / 3600), round: Math.round((s % 3600) / 60) }) : t('site.auto.station.min', { max: Math.max(1, Math.round(s / 60)) }));
/** A description worth showing: not one that only says the show, the season and the title again. */
const says = (e) => {
  const d = (e.description ?? '').trim();
  if (!d) return '';
  const bare = d.replace(/[.!\s]+$/, '').toLowerCase();
  const title = (e.title ?? '').trim().toLowerCase();
  return title && bare.endsWith(title) && bare.length < title.length + 70 && /season\s*\d+/i.test(bare) ? '' : d;
};
/** "Season 14", and what it is called beyond that: its own title, else the years it ran. */
function seasonWords(s, eps) {
  const own = (s.title ?? '').replace(new RegExp(`^\\s*season\\s*${s.number}\\s*[:·–-]?\\s*`, 'i'), '').replace(/^\((.*)\)$/, '$1').trim();
  const years = eps.length ? [...new Set([eps.at(0).publishedAt.slice(0, 4), eps.at(-1).publishedAt.slice(0, 4)])].sort() : [];
  const span = years.length === 2 ? `${years[0]}–${years[1].slice(2)}` : years[0] ?? '';
  return { name: `Season ${s.number}`, sub: own || span };
}
const live = (ctx, showId) => Object.values(ctx.doc.episodes).filter((e) => e.podcastId === showId && published(e, ctx.today));
/** In listening order: season by season, numbered episodes in order, trailers first and bonuses last. */
const inOrder = (a, b) => (a.season - b.season) || ((a.type === 'trailer' ? -1 : a.type === 'bonus' ? 1e6 : a.number) - (b.type === 'trailer' ? -1 : b.type === 'bonus' ? 1e6 : b.number)) || a.publishedAt.localeCompare(b.publishedAt);
/** The address bar, changed in place: the season (or sort) a listener picked survives a reload or a shared link. */
function setParam(key, value) {
  try {
    const u = new URL(location.href);
    if (value == null || value === '') u.searchParams.delete(key); else u.searchParams.set(key, value);
    history.replaceState(history.state, '', u);
  } catch { /* a sandboxed preview */ }
}
const param = (key) => { try { return new URL(location.href).searchParams.get(key); } catch { return null; } };

/** A topic, as a Dashi chip: a small rounded rectangle with its colour bar on the right. */
const Chip = (text) => h('span', { class: 'sx-chip' }, text);

/** One episode as a row in a season: its number, title, what it is about, date and length, and play. */
export function EpisodeRow(ctx, e, { withSeason = false } = {}) {
  const href = ctx.link({ episode: e.id });
  const no = e.type === 'full' ? String(e.number).padStart(2, '0') : e.type === 'trailer' ? t('site.auto.station.trailer') : t('site.auto.station.bonus');
  const about = says(e);
  return h('article', { class: 'sx-row' },
    h('span', { class: `sx-no${e.type === 'full' ? '' : ' word'}`, 'aria-hidden': 'true' }, no),
    h('div', { class: 'sx-row-text' },
      h('h3', {}, h('a', { href }, e.title)),
      h('p', { class: 'sx-row-meta' }, [withSeason && episodeLabel(e), longDate(e.publishedAt), minutes(e.audio?.duration)].filter(Boolean).join(' · ')),
      about && h('p', { class: 'sx-row-about' }, about),
      e.tags?.length > 0 && h('div', { class: 'sx-chips' }, e.tags.slice(0, 3).map(Chip))),
    h('button', { class: 'sx-play', 'aria-label': t('site.auto.station.play2', { title: e.title }), onclick: () => ctx.player.play([e]) }, icon('play', 16)));
}

/**
 * A show's seasons as an index: newest at the top, each with its years (or
 * own title) and how many episodes it holds. The one showing wears the
 * colour bar on its right edge. → { el, set(number) }
 */
function SeasonIndex(entries, pick, onPick) {
  const el = h('nav', { class: 'sx-seasons', 'aria-label': t('site.auto.station.seasons') });
  const draw = (current) => el.replaceChildren(h('ol', {}, [...entries].reverse().map(({ season, episodes }) => {
    const w = seasonWords(season, episodes);
    const on = season.number === current;
    return h('li', {}, h('button', { class: `sx-season${on ? ' on' : ''}`, 'aria-current': on ? 'true' : null, onclick: () => onPick(season.number) },
      h('strong', {}, w.name),
      h('small', {}, [w.sub, plural(episodes.length, 'episode')].filter(Boolean).join(' · '))));
  })));
  draw(pick);
  return { el, set: draw };
}

/**
 * A show's archive: the season index beside one season's episodes, with
 * play-the-season and a newest/oldest sort; a search looks across every
 * season at once. Shared by the show page and the station's archive.
 */
function SeasonArchive(ctx, show, { search = null, linkTitle = false } = {}) {
  const eps = live(ctx, show.id);
  const entries = seasonsOf(ctx.doc, show.id).map((season) => ({ season, episodes: eps.filter((e) => e.season === season.number).sort(inOrder) })).filter((x) => x.episodes.length);
  // Episodes filed under a season the show no longer lists still belong somewhere.
  for (const n of new Set(eps.map((e) => e.season))) if (!entries.some((x) => x.season.number === n)) entries.push({ season: { number: n, title: '' }, episodes: eps.filter((e) => e.season === n).sort(inOrder) });
  entries.sort((a, b) => a.season.number - b.season.number);
  const root = h('div', { class: `sx-archive${entries.length > 1 ? '' : ' one'}` });
  if (!entries.length) { root.append(h('p', { class: 'empty' }, t('site.auto.station.noEpisodesYet'))); return root; }

  const asked = +param('season');
  let current = entries.some((x) => x.season.number === asked) ? asked : entries.at(-1).season.number;
  let newest = (param('order') ?? (show.type === 'serial' ? 'oldest' : 'newest')) === 'newest';
  const main = h('div', { class: 'sx-season-main' });
  const index = SeasonIndex(entries, current, (n) => { current = n; setParam('season', n); index.set(n); draw(); main.scrollIntoView?.({ block: 'nearest' }); });

  const sortBtn = (label, isNewest) => h('button', { class: `sx-sort-btn${newest === isNewest ? ' on' : ''}`, 'aria-pressed': String(newest === isNewest), onclick: () => { newest = isNewest; setParam('order', isNewest ? 'newest' : 'oldest'); draw(); } }, label);
  function draw() {
    const q = search?.value.trim().toLowerCase() ?? '';
    root.classList.toggle('searching', !!q);
    if (q) {
      const found = eps.filter((e) => `${e.title} ${e.description} ${(e.tags ?? []).join(' ')}`.toLowerCase().includes(q)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      main.replaceChildren(
        h('header', { class: 'sx-season-head' }, h('div', {}, h('h2', {}, found.length ? plural(found.length, 'episode') : t('site.auto.station.nothingFound')), h('p', { class: 'sx-season-sub' }, t('site.auto.station.everySeasonFor', { trim: search.value.trim() })))),
        found.length ? h('div', { class: 'sx-rows' }, found.map((e) => EpisodeRow(ctx, e, { withSeason: true }))) : h('p', { class: 'empty' }, t('site.auto.station.tryAnotherWordOrClear')));
      return;
    }
    const entry = entries.find((x) => x.season.number === current);
    const w = seasonWords(entry.season, entry.episodes);
    const list = newest ? [...entry.episodes].reverse() : entry.episodes;
    const isNow = entry === entries.at(-1) && entries.length > 1;
    main.replaceChildren(
      h('header', { class: 'sx-season-head' },
        h('div', {},
          h('h2', {}, linkTitle ? h('a', { href: ctx.link({ show: show.id, season: entry.season.number }) }, `${show.title}: ${w.name}`) : w.name, isNow && h('span', { class: 'sx-now' }, t('site.auto.station.current'))),
          h('p', { class: 'sx-season-sub' }, [w.sub, plural(entry.episodes.length, 'episode')].filter(Boolean).join(' · ')),
          entry.season.description && h('p', { class: 'sx-season-note' }, entry.season.description)),
        h('div', { class: 'sx-season-tools' },
          h('button', { class: 'btn btn-sm btn-ghost', onclick: () => ctx.player.play(entry.episodes) }, icon('play', 14), t('site.auto.station.play4', { toLowerCase: w.name.toLowerCase() })),
          entry.episodes.length > 1 && h('div', { class: 'sx-sort', role: 'group', 'aria-label': t('site.auto.station.order') }, sortBtn(t('site.auto.resources.newest'), true), sortBtn(t('site.auto.station.oldest'), false)))),
      h('div', { class: 'sx-rows' }, list.map((e) => EpisodeRow(ctx, e))));
  }
  search?.addEventListener('input', draw);
  draw();
  root.append(...(entries.length > 1 ? [index.el] : []), main);
  return root;
}

function ShareButton(label = t('site.auto.share.share')) {
  const b = h('button', { class: 'sx-link', onclick: async () => {
    try { await navigator.clipboard.writeText(location.href); b.lastChild.textContent = t('site.auto.share.linkCopied'); setTimeout(() => { b.lastChild.textContent = label; }, 1600); } catch { /* no clipboard */ }
  } }, icon('link', 15), h('span', {}, label));
  return b;
}
const LISTEN = [['apple', t('site.auto.station.applePodcasts')], ['spotify', t('site.auto.station.spotify')], ['youtube', 'YouTube'], ['website', t('site.station.website')]];
const listenOn = (show) => LISTEN.filter(([k]) => /^https?:\/\//.test(show.links?.[k] ?? ''));
function Hosts(ctx, ids, guests = [], label = t('site.auto.station.hostedBy')) {
  const people = [...ids.map((id) => ctx.org.staff[id]).filter(Boolean).map((p) => ({ p, guest: false })), ...guests.map((g) => ({ p: { name: g }, guest: true }))];
  return people.length ? h('div', { class: 'sx-people' }, h('h2', { class: 'sx-label' }, label),
    h('ul', {}, people.map(({ p, guest }) => h('li', {}, Avatar(p, 30), h('span', {}, p.name, guest && h('small', {}, t('site.auto.station.guest'))))))) : null;
}

/** A show's page: cover and words, two actions, the facts between rules, then its seasons. */
export function ShowPage(ctx, show) {
  const all = live(ctx, show.id).sort(inOrder);
  const latest = [...all].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0];
  const seasonCount = new Set(all.map((e) => e.season)).size;
  const rss = () => URL.createObjectURL(new Blob([podcastRss(ctx.doc, show.id, { baseUrl: ctx.org.contact.website || location.origin, today: ctx.today })], { type: 'application/rss+xml' }));
  const search = all.length > 8 ? h('input', { class: 'input sx-search', type: 'search', placeholder: t('site.auto.station.searchThisShow'), 'aria-label': t('site.auto.resources.search', { title: show.title }) }) : null;
  const serial = show.type === 'serial';
  const first = all[0];
  const facts = [
    [String(all.length), all.length === 1 ? 'episode' : 'episodes'],
    seasonCount > 1 && [String(seasonCount), 'seasons'],
    first && [first.publishedAt.slice(0, 4), t('site.auto.station.firstEpisode')],
    latest && [`${MONTHS_LONG[+latest.publishedAt.slice(5, 7) - 1].slice(0, 3)} ${latest.publishedAt.slice(0, 4)}`, t('site.auto.station.latestEpisode2')],
  ].filter(Boolean);
  const links = listenOn(show);
  return h('div', { class: 'station sx-page sx-show' },
    h('nav', { class: 'crumbs sx-crumbs', 'aria-label': t('site.auto.station.breadcrumb') }, h('a', { href: ctx.link({ view: 'station' }) }, ctx.doc.station.name), h('span', { 'aria-hidden': 'true' }, '/'), h('span', { 'aria-current': 'page' }, show.title)),
    h('section', { class: 'sx-hero' },
      h('div', { class: 'sx-hero-art' }, Cover(show, 280)),
      h('div', { class: 'sx-hero-words' },
        h('p', { class: 'sx-eyebrow' }, [show.category, serial ? t('site.auto.station.listenInOrder') : null].filter(Boolean).join(' · ')),
        h('h1', {}, show.title),
        show.description && h('p', { class: 'sx-lede' }, show.description),
        h('div', { class: 'sx-actions' },
          latest && !serial && h('button', { class: 'btn btn-primary', onclick: () => ctx.player.play([latest]) }, icon('play', 16), t('site.auto.station.playTheLatest')),
          first && h('button', { class: `btn ${serial ? 'btn-primary' : 'btn-ghost'}`, onclick: () => ctx.player.play(all) }, icon(serial ? 'play' : 'chevronRight', 16), t('site.auto.station.playFromTheStart'))),
        h('div', { class: 'sx-links' },
          h('a', { class: 'sx-link', href: '#', onclick: (e) => { e.currentTarget.href = rss(); }, download: `${show.handle}.xml` }, icon('rss', 15), h('span', {}, t('site.auto.station.rssFeed'))),
          show.featured && all.length > 0 && DownloadShow(ctx, show, 'sx-link-btn'),
          ShareButton(),
          links.map(([k, label]) => h('a', { class: 'sx-link', href: show.links[k], target: '_blank', rel: 'noopener' }, icon('globe', 15), h('span', {}, label)))),
        Hosts(ctx, show.hostIds ?? []))),
    facts.length > 1 && h('dl', { class: 'sx-facts' }, facts.map(([n, label]) => h('div', {}, h('dt', {}, label), h('dd', {}, n)))),
    h('section', { class: 'sx-archive-wrap', 'aria-label': t('site.auto.station.episodes') },
      h('div', { class: 'sx-archive-head' }, h('h2', { class: 'sx-label' }, t('site.auto.station.episodes')), search),
      SeasonArchive(ctx, show, { search })));
}

/** An episode's page: art and title, play, its notes beside who is in it, then its neighbours and more from its season. */
export function EpisodePage(ctx, e) {
  const show = ctx.doc.podcasts[e.podcastId];
  const order = live(ctx, show.id).sort(inOrder);
  const at = order.findIndex((x) => x.id === e.id);
  const earlier = at > 0 ? order[at - 1] : null;
  const later = at >= 0 && at < order.length - 1 ? order[at + 1] : null;
  const sameSeason = order.filter((x) => x.season === e.season && x.id !== e.id);
  // The nearest episodes in its season, newest first.
  const more = sameSeason.sort((a, b) => Math.abs(a.number - e.number) - Math.abs(b.number - e.number)).slice(0, 4).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const about = says(e);
  const label = e.type === 'full' ? t('site.auto.station.seasonEpisode', { season: e.season, number: e.number }) : t('site.auto.station.season', { season: e.season, x: e.type === 'trailer' ? t('site.auto.station.trailer') : t('site.auto.station.bonus') });
  const links = listenOn(show);
  const seasonLink = ctx.link({ show: show.id, season: e.season });
  const Neighbour = (x, dir) => x && h('a', { class: `sx-pager-${dir}`, href: ctx.link({ episode: x.id }) },
    h('small', {}, dir === 'prev' ? t('site.auto.station.earlier') : t('site.auto.feedbackForm.next')), h('strong', {}, x.title), h('span', {}, episodeLabel(x)));
  return h('div', { class: 'station sx-page sx-episode episode-page' },
    h('nav', { class: 'crumbs sx-crumbs', 'aria-label': t('site.auto.station.breadcrumb') },
      h('a', { href: ctx.link({ view: 'station' }) }, ctx.doc.station.name), h('span', { 'aria-hidden': 'true' }, '/'),
      h('a', { href: ctx.link({ show: show.id }) }, show.title), h('span', { 'aria-hidden': 'true' }, '/'),
      h('a', { href: seasonLink }, t('site.auto.station.season2', { season: e.season }))),
    h('section', { class: 'sx-hero' },
      h('div', { class: 'sx-hero-art' }, EpisodeArt(e, show, 280)),
      h('div', { class: 'sx-hero-words' },
        h('p', { class: 'sx-eyebrow' }, label),
        h('h1', {}, e.title),
        h('p', { class: 'sx-meta' }, h('a', { href: ctx.link({ show: show.id }) }, show.title), [longDate(e.publishedAt), minutes(e.audio?.duration)].filter(Boolean).map((t) => h('span', {}, t))),
        about && h('p', { class: 'sx-lede' }, about),
        h('div', { class: 'sx-actions' },
          h('button', { class: 'btn btn-primary', onclick: () => ctx.player.play([e]) }, icon('play', 16), t('site.auto.station.playEpisode')),
          later && h('button', { class: 'btn btn-ghost', onclick: () => ctx.player.play(order.slice(at)) }, icon('chevronRight', 16), t('site.auto.station.playOnFromHere'))),
        h('div', { class: 'sx-links' }, ShareButton(t('site.auto.station.shareThisEpisode')),
          links.map(([k, l]) => h('a', { class: 'sx-link', href: show.links[k], target: '_blank', rel: 'noopener' }, icon('globe', 15), h('span', {}, l)))))),
    h('div', { class: 'sx-body' },
      h('div', { class: 'sx-notes' },
        e.chapters?.length > 0 && h('section', { class: 'sx-chapters' }, h('h2', { class: 'sx-label' }, t('site.auto.station.chapters')),
          h('ol', {}, [...e.chapters].sort((a, b) => a.at - b.at).map((c) => h('li', {},
            h('button', { class: 'chapter', onclick: () => ctx.player.play([e], { at: c.at }) }, h('span', { class: 'chapter-at' }, toClock(c.at)), h('span', {}, c.title)))))),
        e.notes && h('section', { class: 'sx-shownotes' }, h('h2', { class: 'sx-label' }, t('site.auto.station.showNotes')), Markdown(e.notes)),
        e.transcript && h('details', { class: 'sx-transcript' }, h('summary', {}, t('site.auto.station.readTheTranscript')), h('div', { class: 'transcript-body' }, e.transcript.split(/\n{2,}/).map((p) => h('p', {}, p)))),
        !e.notes && !e.chapters?.length && !e.transcript && h('p', { class: 'sx-quiet' }, t('site.auto.station.noShowNotesForThis'))),
      h('aside', { class: 'sx-aside' },
        Hosts(ctx, e.personIds ?? [], e.guests ?? [], t('site.auto.station.inThisEpisode')),
        e.tags?.length > 0 && h('div', { class: 'sx-topics' }, h('h2', { class: 'sx-label' }, t('site.auto.resources.topics')), h('div', { class: 'sx-chips' }, e.tags.map(Chip))),
        h('a', { class: 'sx-series', href: ctx.link({ show: show.id }) },
          Cover(show, 64),
          h('span', {}, h('small', {}, t('site.auto.station.fromTheSeries')), h('strong', {}, show.title), h('span', {}, plural(order.length, 'episode')))))),
    (earlier || later) && h('nav', { class: 'sx-pager', 'aria-label': t('site.auto.station.moreEpisodes') }, Neighbour(earlier, 'prev') || h('span'), Neighbour(later, 'next') || h('span')),
    more.length > 0 && h('section', { class: 'sx-more' },
      h('div', { class: 'sx-archive-head' }, h('h2', { class: 'sx-label' }, t('site.auto.station.moreFromSeason', { season: e.season })), h('a', { class: 'sx-all', href: seasonLink }, t('site.auto.station.all', { plural: plural(sameSeason.length + 1, 'episode') }))),
      h('div', { class: 'sx-rows' }, more.map((x) => EpisodeRow(ctx, x)))));
}

/**
 * The station player: one audio element with a queue, so it keeps playing
 * while the listener moves around the site. Its look follows the station
 * (`bar` along the bottom, `card` with the cover art, or `minimal`).
 */
export function Player(getDoc) {
  const audio = h('audio', { preload: 'none' });
  const art = h('div', { class: 'player-art' });
  const title = h('a', { class: 'player-title' }, '');
  const sub = h('span', { class: 'player-sub' }, '');
  const btn = h('button', { class: 'btn btn-primary btn-circle btn-sm', 'aria-label': t('site.auto.station.play3') }, icon('play', 16));
  const seek = h('input', { type: 'range', class: 'range range-xs range-primary player-seek', min: 0, max: 100, value: 0, step: 0.1, 'aria-label': t('site.auto.station.position') });
  const time = h('span', { class: 'player-time' }, '0:00');
  const close = h('button', { class: 'icon-button player-close', 'aria-label': t('site.auto.station.closePlayer') }, '×');
  const el = h('div', { class: 'station-player', hidden: true, role: 'region', 'aria-label': t('site.auto.station.podcastPlayer') },
    art, h('div', { class: 'player-text' }, title, sub), btn, h('div', { class: 'player-progress' }, seek, time), close, audio);
  let queue = [];
  let link = () => '#';

  const setIcon = () => { btn.replaceChildren(icon(audio.paused ? 'play' : 'pause', 16)); btn.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause'); };
  btn.addEventListener('click', () => (audio.paused ? audio.play() : audio.pause()));
  close.addEventListener('click', () => { audio.pause(); el.hidden = true; });
  audio.addEventListener('play', setIcon);
  audio.addEventListener('pause', setIcon);
  audio.addEventListener('timeupdate', () => {
    if (audio.duration) seek.value = (audio.currentTime / audio.duration) * 100;
    time.textContent = `${fmtDuration(Math.floor(audio.currentTime))} / ${fmtDuration(Math.floor(audio.duration || 0))}`;
  });
  seek.addEventListener('input', () => { if (audio.duration) audio.currentTime = (seek.value / 100) * audio.duration; });
  audio.addEventListener('ended', () => next());

  let startAt = 0;
  async function next() {
    const e = queue.shift();
    if (!e) return;
    const show = getDoc().podcasts[e.podcastId];
    art.replaceChildren(EpisodeArt(e, show, 52));
    title.textContent = e.title;
    title.href = link({ episode: e.id });
    sub.textContent = show?.title ?? '';
    el.hidden = false;
    const src = await audioSrc(e.audio);
    if (!src) { sub.textContent = t('site.auto.station.thisAudioFileIsMissing'); return; }
    if (audio.dataset.ep === e.id && startAt) { audio.currentTime = startAt; startAt = 0; audio.play().catch(() => setIcon()); return; }
    audio.dataset.ep = e.id;
    audio.src = src;
    if (startAt) { const at = startAt; startAt = 0; audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true }); }
    audio.play().catch(() => setIcon());
  }

  return {
    el,
    audio,
    /** Play these episodes in order, the first from `at` seconds in. */
    play(episodes, { at = 0 } = {}) { queue = [...episodes]; startAt = at; next(); },
    /** The episode playing now, if any. */
    get current() { return audio.dataset.ep ?? null; },
    setLink(fn) { link = fn; },
    /** Show the player with an episode ready but not playing: how a preview shows the station's player style. */
    show(e) {
      if (!e || !el.hidden || audio.dataset.ep) return;
      const show = getDoc().podcasts[e.podcastId];
      art.replaceChildren(EpisodeArt(e, show, 52));
      title.textContent = e.title;
      title.href = link({ episode: e.id });
      sub.textContent = show?.title ?? '';
      time.textContent = `0:00 / ${fmtDuration(e.audio?.duration ?? 0)}`;
      el.hidden = false;
    },
    setLook(look) { el.className = `station-player player-${look.player}`; },
  };
}
