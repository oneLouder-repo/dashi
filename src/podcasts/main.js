import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { TagSuggest } from '../ui/TagSuggest.js';
import { tagVocab } from '../platform/tagSuggest.js';
import { PhotoRow } from '../ui/PhotoRow.js';
import { photoMasthead } from '../platform/photos.js';
import { Shell, Avatar } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { autosaveDoc } from '../platform/storage.js';
import { loadOrg, loadPodcasts, loadLibrary, loadMaps } from '../platform/docs.js';
import { staffList } from '../platform/org.js';
import {
  CATEGORIES, EPISODE_TYPES, LOOKS, isAudioFile, slugify, published, episodesOf, seasonsOf, showsInOrder, nextNumber, podcastRss,
  toClock, fromClock, episodeCode, DEFAULT_LOOK, DEFAULT_MASTHEAD, podcastRoute, stationTheme, followStationColours,
} from '../platform/podcasts.js';
import { MASTHEADS, MASTHEAD_HEIGHTS, siteDesign, TEMPLATES, templateById } from '../platform/siteDesign.js';
import { mastheadSvg } from '../site/mastheads.js';
import { applyTheme, themeLabel, themeColours, TONE_ROLES } from '../platform/themes.js';
import { PaletteBuilder } from '../ui/PaletteBuilder.js';
import { DevicePreview, DeviceToggle, deviceMode } from '../ui/DevicePreview.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Drawer } from '../ui/drawer.js';
import { putMedia, deleteMedia, audioDuration, maxUploadMb, audioSrc } from '../platform/media.js';
import { mountShow } from './show/player.js';
import { showFor } from './show/resolve.js';
import { readImage } from '../ui/images.js';
import { Cover, EpisodeArt, Player, fmtDuration } from '../site/station.js';
import { COVER_TONES, THEME_TONE, setCoverTones } from '../ui/standIn.js';
import { Markdown } from '../ui/markdown.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { today, short } from '../strategy/dates.js';
import { uiAlert, uiConfirm, uiPrompt } from '../ui/dialog.js';
import { PeoplePicker } from './people.js';
import { linkTo } from '../plugins.js';
import { StudioHome, StudioEditor } from './studio/Studio.js';
import { FeaturedEpisodesBox, featureToggle } from './featured.js';
import { StudioFiles } from './studio/Files.js';
import { currentUser } from '../platform/session.js';
import { projectLength, clock, newProject, addClip } from './studio/project.js';
import { AddToToolbox } from '../ui/addToToolbox.js';
import { locale, t } from '../i18n/index.js';

/**
 * Podcasts: the studio for an org's own podcast station.
 *
 * The episode is what people make, so it leads: every page has a way to add
 * one, and an episode opens in a tray over the page you are on, never by
 * sending you somewhere else. Series (the collections an episode belongs
 * to) and the station (the whole thing, as listeners meet it) sit beside it.
 *
 *   #episodes                 every episode: what's coming, what's out, with the station alongside
 *   #series/<id>              one series: its episodes by season
 *   #station                  the station's name, art and line-up of series
 *   #design                   the public station: where it lives and how it looks, with a live preview
 *
 * Any of those can carry a tray, which opens over it and closes back to it:
 *
 *   …/<episode>               an episode: listen, read, publish
 *   …/<episode>/edit          editing it
 *   …/new                     adding an episode (on a series page, to that series)
 *   series/<id>/settings      the series: art, about, hosts, seasons, listen links
 *
 * Older links (#<series>/<episode>) still land in the right place.
 *
 * Every series and episode has cover art: uploaded, or generated in the
 * series' colour (ui/standIn.js). Episodes are uploaded .mp3 or .wav files
 * (platform/media.js). The public station is on the org's site
 * (site.html?site=<id>&view=station), skinned by the org theme and the
 * station's look.
 */
const org = loadOrg();
const store = new Store(loadPodcasts(), applyCollectionOp);
autosaveDoc('podcasts', store, 150);
Shell(document.querySelector('#shell'), { current: 'podcasts', org });

const app = document.querySelector('#app');
app.classList.add('podcasts-app', 'frame');
let side = h('nav');
const panel = h('section', { class: 'pc-panel' });
const player = Player(() => store.doc);
player.setLink(({ episode }) => (store.doc.episodes[episode] ? `#episodes/${episode}` : '#episodes'));
player.setLook({ player: 'card' });
player.el.classList.add('admin-player');
app.replaceChildren(side, panel);
document.body.append(player.el);

const doc = () => store.doc;
const now = today();

/*
 * Generated covers follow the station's colours (d, 2026-11-28): a series
 * whose colour matched the station's now takes it from the station theme, so
 * a colour change in Public station carries through to every generated cover
 * and card. Uploaded art never changes.
 */
const stationColours = (station = doc().station) => themeColours(stationTheme(station, org.theme ?? {}));
/** Series matched to these colours follow them from now on; returns the ops that say so. */
const followOps = (colours) => {
  const copy = structuredClone(doc());
  return followStationColours(copy, colours).map((id) => col.update('podcasts', id, { accent: copy.podcasts[id].accent }));
};
{
  const ops = followOps(stationColours());
  if (ops.length) store.apply(col.batch(ops));
}
const n = (count, word) => t(`listen.count.${word}s`, { n: count });
const safe = (fn) => { try { return fn(); } catch { return null; } };

/* ------------------------------------------------------------------ where we are */
const route = () => podcastRoute(location.hash, doc());
const go = (hash) => { if (location.hash.slice(1) !== hash) location.hash = hash; else render(); };
const here = () => route().base;

/** What the episode lists show: a series, a season, a state, and words to look for. */
const filter = { season: 'all', state: 'all', q: '', show: 'all' };
/** A file dropped on the page, waiting for the new-episode tray to pick it up. */
let pendingFile = null;

const stationSite = () => org.sites[doc().station.siteId];
const stationUrl = (extra = {}) => `site.html?${new URLSearchParams({ site: doc().station.siteId ?? '', view: 'station', ...extra })}`;
const stateOf = (e) => (published(e, now) ? 'live' : e.status === 'draft' ? 'draft' : 'coming');
const STATES = { live: { label: t('listen.main.published'), cls: 'live' }, coming: { label: t('listen.main.scheduled'), cls: 'coming' }, draft: { label: t('listen.main.draft'), cls: 'draft' } };
const StatusPill = (e) => { const s = STATES[stateOf(e)]; return h('span', { class: `pc-pill ${s.cls}` }, stateOf(e) === 'coming' ? t('listen.main.scheduled2', { date: short(e.publishedAt) }) : s.label); };
function countsOf(showId) {
  const eps = episodesOf(doc(), showId);
  const live = eps.filter((e) => stateOf(e) === 'live').length;
  const drafts = eps.filter((e) => stateOf(e) === 'draft').length;
  const coming = eps.length - live - drafts;
  return { all: eps.length, live, coming, drafts, line: [n(live, 'episode'), coming && t('listen.main.nComing', { n: coming }), drafts && n(drafts, 'draft')].filter(Boolean).join(' · ') };
}
const people = (ids, size = 22) => (ids?.length ? h('span', { class: 'avatar-row' }, ids.map((id) => org.staff[id] && h('span', { title: org.staff[id].name }, Avatar(org.staff[id], size)))) : null);
const allEpisodes = () => Object.values(doc().episodes).filter((e) => doc().podcasts[e.podcastId]);

/** Things in Dashi an episode can point at: library items and maps. */
let relatedCache = null;
function relatedChoices() {
  if (relatedCache) return relatedCache;
  const lib = safe(loadLibrary);
  const maps = safe(loadMaps);
  relatedCache = [
    ...Object.values(maps?.maps ?? {}).map((m) => ({ key: `map:${m.id}`, label: m.name || t('listen.main.untitledMap'), group: t('listen.main.ecosystemMaps'), href: linkTo('mapper', `#${m.id}`), icon: 'mapper' })),
    ...Object.values(lib?.items ?? {}).map((it) => ({ key: `library:${it.id}`, label: it.meta?.title || t('listen.movie.untitled'), group: t('listen.main.library'), href: linkTo('library', `#item/${it.id}`), icon: 'book' })),
  ];
  return relatedCache;
}
const relatedOf = (key) => relatedChoices().find((r) => r.key === key) ?? { key, label: key, href: null, icon: 'link' };

/* ------------------------------------------------------------------ frame */
// The Studio menu keeps the four sessions worked on last (d, 2026-11-27); the rest are on the Studio page.
const recentSessions = () => Object.values(doc().projects ?? {}).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 4);
function render() {
  setCoverTones(stationColours());
  const r = route();
  const all = allEpisodes();
  const notYet = all.filter((e) => stateOf(e) !== 'live').length;
  side = swapSide(side, SideNav({ label: t('listen.main.episodesSeriesAndStation'), sections: [
    { title: t('listen.main.listen'), items: [
      { label: t('listen.main.home'), sub: t('listen.main.latestFeaturedSeriesAndThe'), icon: 'home', href: '#home', on: r.scope === 'home' },
      { label: t('listen.main.episodes'), sub: [t('listen.main.nPublished', { n: all.length - notYet }), notYet && t('listen.main.nNotYet', { n: notYet })].filter(Boolean).join(' · '), icon: 'music', href: '#episodes', on: r.scope === 'episodes' },
      { label: t('listen.main.station'), sub: doc().station.name, icon: 'radio', href: '#station', on: r.scope === 'station' },
      { label: t('listen.main.publicStation'), sub: stationSite() ? t('listen.main.onSiteCap', { name: stationSite().name }) : t('listen.main.notOnASiteYet'), icon: 'globe', href: '#design', on: r.scope === 'design' },
    ] },
    { title: t('listen.main.studio'), action: { label: t('listen.main.newSession'), onclick: () => { location.hash = 'studio'; } }, items: [
      { label: t('listen.main.studio'), sub: t('listen.main.recordEditAndMixIn'), icon: 'mic', href: '#studio', on: r.scope === 'studio' && !r.projectId && !r.page },
      { label: t('listen.main.audioFiles'), sub: t('listen.main.nRecordings', { n: Object.keys(doc().files ?? {}).length }), icon: 'waveform', href: '#studio/files', on: r.page === 'files' },
      ...recentSessions().map((p) => ({ label: p.title, sub: projectLength(p) ? clock(projectLength(p), { tenths: false }) : t('listen.main.empty'), icon: 'waveform', href: `#studio/${p.id}`, on: r.projectId === p.id })),
    ] },
    { title: t('listen.main.series'), action: { label: t('listen.main.newSeries'), onclick: newSeries }, items: [
      ...showsInOrder(doc()).map((p) => ({ label: p.title, sub: [countsOf(p.id).line, p.featured && t('listen.main.featuredLower')].filter(Boolean).join(' · '), lead: Cover(p, 28, 'side-cover'), href: `#series/${p.id}`, on: r.seriesId === p.id })),
      { label: t('listen.main.newSeries'), sub: t('listen.main.aNameIsAllIt'), icon: 'plus', onclick: newSeries },
    ] },
  ] }));

  const scroll = panel.querySelector('.pc-main')?.scrollTop ?? 0;
  const samePage = panel.dataset.base === r.base;
  panel.dataset.base = r.base;
  // The designer keeps its live preview: a change redraws only its controls.
  const designer = panel.querySelector('.pc-design');
  if (r.scope === 'design' && samePage && designer?.refresh) designer.refresh();
  // The studio holds its own session while you work: a save doesn't redraw it.
  else if (r.scope === 'studio' && r.projectId && samePage && panel.querySelector('.st')) { /* keep it */ }
  else {
    panel.querySelector('.st')?.stop?.();
    setCrumbs([]);
    const show = doc().podcasts[r.seriesId];
    if (show) panel.replaceChildren(SeriesPage(show, r));
    else if (r.scope === 'station') panel.replaceChildren(Station());
    else if (r.scope === 'design') panel.replaceChildren(StationDesign());
    else if (r.scope === 'studio') {
      const studio = { store, col, doc, org, me: currentUser(org)?.id ?? null, go: (hash) => { location.hash = hash; } };
      panel.replaceChildren(r.page === 'files' ? StudioFiles(studio) : r.projectId ? StudioEditor(studio, r.projectId) : StudioHome(studio));
      // A session the side nav lists is named there already; one further down the list gets a crumb.
      if (r.projectId && !recentSessions().some((p) => p.id === r.projectId)) setCrumbs([{ label: doc().projects[r.projectId].title }]);
    }
    else if (r.scope === 'home') panel.replaceChildren(PodcastsHome(r));
    else panel.replaceChildren(EpisodesHome(r));
    if (samePage) { const m = panel.querySelector('.pc-main'); if (m) m.scrollTop = scroll; }
  }
  syncTray(r);
}

/* ------------------------------------------------------------------ trays */
/**
 * One tray at a time, named by the address. Moving to a new address swaps
 * it; closing it (×, Esc, the backdrop, Cancel) goes back to the page
 * behind. A change elsewhere redraws an episode or series tray in place,
 * keeping the field you were in; a form keeps what you typed.
 */
let tray = null;
function syncTray(r) {
  const tt = r.tray;
  const key = tt ? `${r.base}|${tt.kind}|${tt.id ?? ''}` : null;
  if (tray && tray.key !== key) { const old = tray; tray = null; old.quiet = true; old.drawer.close(); }
  if (!tt) return;
  if (tray) { tray.refresh?.(); return; }
  const entry = { key, quiet: false };
  const onClose = () => { if (tray === entry) tray = null; if (!entry.quiet && route().base === r.base && route().tray) location.hash = r.base; };
  if (tt.kind === 'episode') Object.assign(entry, EpisodeTray(tt.id, r.base, onClose));
  else if (tt.kind === 'settings') Object.assign(entry, SettingsTray(tt.id, onClose));
  else Object.assign(entry, FormTray(tt.kind === 'edit' ? doc().episodes[tt.id] : null, r, onClose));
  tray = entry;
}

/** Redraw part of a tray, putting the cursor back in the field it was in. */
function keepFocus(box, draw) {
  const a = document.activeElement;
  const name = box.contains(a) ? a.getAttribute('name') : null;
  draw();
  if (name) box.querySelector(`[name="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
}
const later = (fn) => { let tt = null; return () => { clearTimeout(tt); tt = setTimeout(fn, 0); }; };

function EpisodeTray(id, base, onClose) {
  const e = () => doc().episodes[id];
  const show = () => doc().podcasts[e()?.podcastId];
  const sub = () => [show()?.title, episodeCode(e())].filter(Boolean).join(' · ');
  const drawer = Drawer({ title: e().title, sub: sub(), body: EpisodeDetail(e()), actions: episodeActions(e(), base), wide: true, onClose });
  drawer.el.classList.add('pc-tray');
  return {
    drawer,
    refresh: later(() => {
      if (!e()) return;
      drawer.setTitle(e().title, sub());
      keepFocus(drawer.el, () => { drawer.setBody(EpisodeDetail(e())); drawer.setActions(episodeActions(e(), base)); });
    }),
  };
}

function SettingsTray(id, onClose) {
  const p = () => doc().podcasts[id];
  const drawer = Drawer({ title: t('listen.main.seriesSettings'), sub: p().title, lead: Cover(p(), 40), body: SeriesSettings(p()), wide: true, onClose });
  drawer.el.classList.add('pc-tray');
  return {
    drawer,
    refresh: later(() => {
      if (!p()) return;
      drawer.setTitle(t('listen.main.seriesSettings'), p().title);
      drawer.el.querySelector('.drawer-lead')?.replaceChildren(Cover(p(), 40));
      keepFocus(drawer.el, () => drawer.setBody(SeriesSettings(p())));
    }),
  };
}

function FormTray(e, r, onClose) {
  const file = pendingFile;
  pendingFile = null;
  const form = EpisodeForm(e, { seriesId: e?.podcastId ?? r.seriesId ?? (filter.show !== 'all' ? filter.show : null), base: r.base, file });
  const drawer = Drawer({
    title: e ? t('listen.main.editEpisode') : t('listen.main.addAnEpisode'),
    sub: e ? `${e.title} · ${episodeCode(e)}` : t('listen.main.uploadTheAudioSayWhat'),
    body: form.el, actions: form.actions, wide: true, onClose,
  });
  drawer.el.classList.add('pc-tray', 'pc-form-tray');
  form.cancel = drawer.close;
  return { drawer, refresh: null };
}

async function newSeries() {
  const title = await uiPrompt(t('listen.main.nameOfTheNewSeries'));
  if (!title?.trim()) return;
  const id = addSeries(title);
  location.hash = `series/${id}/settings`;
}
/** A new series with sensible defaults, as a store op. */
function seriesOp(title) {
  return col.add('podcasts', {
    handle: slugify(title).replace(/-/g, ''), title: title.trim(), description: '', category: 'Education', language: 'en', type: 'episodic', explicit: false,
    owner: { name: org.name, email: org.contact.email }, cover: null, accent: COVER_TONES[showsInOrder(doc()).length % COVER_TONES.length], hostIds: [], featured: false,
    order: showsInOrder(doc()).length, seasons: { 1: { number: 1, title: t('listen.main.season1'), description: '' } }, links: { website: '', apple: '', spotify: '', youtube: '' },
  });
}
function addSeries(title) { const op = seriesOp(title); store.apply(op); return op.id; }

/** Click-to-upload art (square images work best in podcast apps). */
function CoverUpload(current, size, onPick, label) {
  const input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': label, onchange: async (e) => {
    try { onPick(await readImage(e.target.files[0], 800)); } catch (err) { uiAlert(err.message); }
  } });
  return h('label', { class: 'cover-upload', title: label }, Cover(current, size), h('span', { class: 'cover-edit' }, current?.cover ? t('listen.main.changeArt') : t('listen.main.uploadArt')), input);
}


/* ------------------------------------------------------------------ station */
/** The station as a whole: its name and art, and the line-up of series listeners meet first. */
function Station() {
  const st = doc().station;
  const update = (patch) => store.apply(col.set('station', { ...st, ...patch }));
  const shows = showsInOrder(doc());
  const eps = allEpisodes();
  const live = eps.filter((e) => stateOf(e) === 'live');
  const move = (show, dir) => {
    const i = shows.indexOf(show);
    const other = shows[i + dir];
    if (!other) return;
    store.apply(col.batch(shows.map((s, k) => col.update('podcasts', s.id, { order: s === show ? i + dir : s === other ? i : k }))));
  };
  const hostIds = new Set(shows.flatMap((s) => s.hostIds));

  return h('div', { class: 'pc-main pc-station' },
    PluginHeader('podcasts', { title: t('listen.main.station'), blurb: t('listen.main.theNameArtAndLine'), actions: [
      h('button', { class: 'btn btn-sm', onclick: newSeries }, icon('plus', 14), t('listen.main.newSeries')),
      h('a', { class: 'btn btn-sm btn-primary', href: '#station/new' }, icon('upload', 14), t('listen.main.addEpisode')),
    ] }),
    h('div', { class: 'pc-body' },
      h('section', { class: 'pc-station-hero' },
        CoverUpload({ id: 'station', title: st.name, cover: st.cover, accent: `${THEME_TONE}primary` }, 132, (cover) => update({ cover }), t('listen.main.stationArt')),
        h('div', { class: 'pc-hero-text' },
          h('input', { class: 'pc-inline pc-inline-title', name: 'station-name', value: st.name, 'aria-label': t('listen.main.stationName'), onchange: (e) => update({ name: e.target.value }) }),
          h('input', { class: 'pc-inline pc-inline-lede', name: 'station-tagline', value: st.tagline, placeholder: t('listen.main.aTaglineForYourStation'), 'aria-label': t('listen.main.tagline'), onchange: (e) => update({ tagline: e.target.value }) }),
          h('textarea', { class: 'pc-inline pc-inline-desc', name: 'station-description', rows: 2, placeholder: t('listen.main.whatListenersWillFindHere'), 'aria-label': t('listen.main.description'), onchange: (e) => update({ description: e.target.value }) }, st.description),
          h('ul', { class: 'pc-stats', 'aria-label': t('listen.main.theStationAtAGlance') },
            [[shows.length, 'series', 'series'], [live.length, 'episode out', 'episodes out'], [eps.length - live.length, 'on the way', 'on the way'], [hostIds.size, 'host', 'hosts']]
              .map(([k, one, many]) => h('li', {}, h('strong', {}, String(k)), h('span', {}, k === 1 ? one : many))))),
        PublicCard()),

      h('div', { class: 'pc-section-head' }, h('h2', {}, t('listen.main.seriesOnTheStation')), h('span', { class: 'muted small' }, t('listen.main.starASeriesToFeature'))),
      h('div', { class: 'pc-show-grid' },
        shows.map((s, i) => {
          const c = countsOf(s.id);
          return h('article', { class: `pc-show-card${s.featured ? ' featured' : ''}` },
            h('a', { class: 'pc-show-art', href: `#series/${s.id}`, 'aria-label': s.title }, Cover(s, 400, 'pc-cover-fill')),
            h('div', { class: 'pc-show-body' },
              h('a', { class: 'pc-show-title', href: `#series/${s.id}` }, s.title),
              h('span', { class: 'muted small' }, c.line || t('listen.main.noEpisodesYet')),
              h('div', { class: 'pc-show-foot' },
                people(s.hostIds, 20),
                h('span', { class: 'spacer' }),
                h('button', { class: `pc-star${s.featured ? ' on' : ''}`, title: s.featured ? t('listen.main.featuredOnTheStationClick') : t('listen.main.featureItOnTheStation'), 'aria-pressed': String(s.featured), onclick: () => store.apply(col.update('podcasts', s.id, { featured: !s.featured })) }, icon('star', 15)),
                h('div', { class: 'pc-order' },
                  h('button', { disabled: i === 0, 'aria-label': t('listen.main.moveEarlier', { title: s.title }), title: t('listen.main.earlier'), onclick: () => move(s, -1) }, icon('chevronLeft', 14)),
                  h('button', { disabled: i === shows.length - 1, 'aria-label': t('listen.main.moveLater', { title: s.title }), title: t('listen.main.later'), onclick: () => move(s, 1) }, icon('chevronRight', 14))))));
        }),
        h('button', { class: 'pc-show-card pc-show-new', onclick: newSeries }, icon('plus', 28), h('strong', {}, t('listen.main.newSeries')), h('span', { class: 'muted small' }, t('listen.main.aNameIsAllIt2'))))));
}

/** On the overview: the public station, small, and the way into its designer. */
function PublicCard() {
  const site = stationSite();
  return h('div', { class: 'pc-public' },
    h('a', { class: 'pc-public-shot', href: '#design', title: t('listen.main.designThePublicStation') },
      site ? DevicePreview({ src: stationUrl({ frame: '1' }), title: t('listen.main.thePublicStation'), mode: 'desktop', width: 300, aspect: 0.62, url: site.name })
        : h('span', { class: 'pc-public-none' }, icon('globe', 22), t('listen.main.notOnASiteYet'))),
    h('div', { class: 'pc-public-body' },
      h('strong', {}, t('listen.main.yourPublicStation')),
      h('span', { class: 'muted small' }, !site ? t('listen.main.putItOnOneOf')
        : site.visibility === 'private' ? t('listen.main.onWhichIsMembersOnly', { name: site.name }) : t('listen.main.liveOn', { name: site.name })),
      h('div', { class: 'pc-public-links' },
        h('a', { class: 'btn btn-xs btn-primary', href: '#design' }, icon('palette', 13), t('listen.main.designTheStation')),
        site && h('a', { class: 'btn btn-xs btn-ghost', href: stationUrl(), target: '_blank', rel: 'noopener' }, t('listen.main.open')))));
}

/* ------------------------------------------------------------------ public station designer */
/**
 * Where the public station lives and how it looks: the masthead banner,
 * the top of the page, the archive layout, the player and art, and which
 * series lead. The preview on the right is the real station page, told
 * about each change so it follows without reloading.
 */
function StationDesign() {
  const st = () => doc().station;
  const look = () => ({ ...DEFAULT_LOOK, ...st().look, masthead: { ...DEFAULT_MASTHEAD, ...(st().look?.masthead ?? {}) } });
  const update = (patch) => store.apply(col.set('station', { ...st(), ...patch }));
  const setLook = (patch) => update({ look: { ...look(), ...patch } });
  const setMast = (patch) => setLook({ masthead: { ...look().masthead, ...patch } });
  const tell = () => {
    const f = stage.querySelector('iframe');
    try { f?.contentWindow?.postMessage({ type: 'dashi:podcasts', doc: structuredClone(doc()) }, location.origin); } catch { /* not loaded yet: it reads the saved station */ }
  };
  const themed = (el) => { applyTheme(el, stationTheme(st(), org.theme ?? {})); return el; };
  // A new colour scheme: series matched to the old colours come along, in the same save.
  const saveLook = (next) => store.apply(col.batch([...followOps(stationColours()), col.set('station', { ...st(), look: next })]));
  // The station's own colours. A draft (a slider moving) only tells the preview; a settled change saves.
  const tellTheme = (theme) => {
    const d = structuredClone(doc());
    d.station.look = { ...look(), theme };
    try { stage.querySelector('iframe')?.contentWindow?.postMessage({ type: 'dashi:podcasts', doc: d }, location.origin); } catch { /* not loaded yet */ }
  };
  const colours = PaletteBuilder({
    theme: st().look?.theme ?? org.theme ?? {},
    inherit: { label: t('listen.main.sameAsTheSite'), on: () => !st().look?.theme, onPick: () => { const { theme, ...rest } = look(); saveLook(rest); colours.update(org.theme ?? {}); } },
    brands: () => org.palettes ?? [],
    onDraft: tellTheme,
    onChange: (theme) => { const { shape, ...own } = theme; saveLook({ ...look(), theme: own }); },
  });
  const choice = (on, attrs, ...kids) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), ...attrs, class: `${attrs.class ?? ''}${on ? ' on' : ''}` }, ...kids);
  const room = () => Math.max(380, Math.min(820, (panel.clientWidth || 1100) - 470));

  const stage = h('div', { class: 'lk-stage' });
  const drawStage = () => {
    const site = stationSite();
    stage.className = `lk-stage ${deviceMode()}`;
    stage.replaceChildren(site
      ? DevicePreview({ src: stationUrl({ frame: '1' }), title: t('listen.main.thePublicStationAsListeners'), width: room(), aspect: 0.7, url: `${org.name} · ${site.name}`, phoneHeight: 760 })
      : h('div', { class: 'pc-design-empty' }, icon('globe', 26), h('strong', {}, t('listen.main.theStationIsntOnA')), h('span', { class: 'muted small' }, t('listen.main.pickASiteOnThe'))));
  };
  const openLink = h('a', { class: 'btn btn-sm btn-ghost', target: '_blank', rel: 'noopener' }, icon('share', 13), t('listen.main.open'));
  const controls = h('div', { class: 'lk-controls' });

  function drawControls() {
    const L = look();
    const site = stationSite();
    const siteMast = site ? siteDesign(site).masthead : null;
    openLink.href = stationUrl();
    openLink.hidden = !site;
    const upload = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': t('listen.main.uploadABannerPicture'), onchange: async (e) => {
      try { setMast({ preset: 'upload', image: await readImage(e.target.files[0], 2000), photoId: null, credit: null }); } catch (err) { uiAlert(err.message); }
    } });
    const mastArt = (preset) => { const art = themed(h('span', { class: 'lk-mast-art mh' })); art.innerHTML = mastheadSvg(preset); return art; };
    const siteArt = () => (siteMast?.preset === 'upload' && siteMast.image ? h('span', { class: 'lk-mast-art' }, h('img', { src: siteMast.image, alt: '' }))
      : mastArt(siteMast && siteMast.preset !== 'none' ? siteMast.preset : 'ripples'));
    const shows = showsInOrder(doc());
    const move = (show, dir) => {
      const i = shows.indexOf(show);
      const other = shows[i + dir];
      if (other) store.apply(col.batch(shows.map((x, k) => col.update('podcasts', x.id, { order: x === show ? i + dir : x === other ? i : k }))));
    };
    const cards = (name, list, value, onPick, art) => h('div', { class: 'pd-cards', role: 'radiogroup', 'aria-label': name }, list.map((c) =>
      choice(c.id === value, { class: 'lk-choice pd-card', onclick: () => onPick(c.id) }, art?.(c.id), h('strong', {}, c.label), c.blurb && h('small', {}, c.blurb))));

    controls.replaceChildren(
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.whereItLives')), h('span', { class: 'muted small' }, t('listen.main.aPageForTheStation'))),
        h('div', { class: 'lk-row' },
          h('label', { class: 'lk-label', for: 'pd-site' }, t('listen.main.site')),
          h('select', { id: 'pd-site', class: 'select select-sm', onchange: (e) => update({ siteId: e.target.value || null }) },
            h('option', { value: '' }, t('listen.main.notOnASite')), options(Object.values(org.sites).map((x) => ({ id: x.id, label: `${x.name}${x.visibility === 'private' ? ` ${t('listen.main.membersOnly')}` : ''}` })), st().siteId))),
        site?.visibility === 'private' && h('p', { class: 'pd-note' }, icon('lock', 13), t('listen.main.isMembersOnlySoListeners', { name: site.name }))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.template')), h('span', { class: 'muted small' }, t('listen.main.theNordicTemplatesModernMinimal'))),
        cards(t('listen.main.template'), [
          { id: 'site', label: t('listen.main.sameAsTheSite'), blurb: site ? t('listen.main.fromWebLook', { template: templateById[siteDesign(site).template].label }) : t('listen.main.whateverTheSiteWears') },
          ...TEMPLATES.filter((tt) => tt.collection === 'nordic').map((tt) => ({ id: tt.id, label: `${tt.label} · ${tt.kind}`, blurb: tt.blurb })),
        ], L.template ?? 'site', (template) => setLook({ template }),
        (id) => h('span', { class: `pd-sketch nd-sk nd-sk-${id}`, 'aria-hidden': 'true' }, h('i'), h('b'), h('u'), h('s')))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.colours')), h('span', { class: 'muted small' }, st().look?.theme ? t('listen.main.theStationsOwn', { themeLabel: themeLabel(st().look.theme) }) : t('listen.main.theSites', { themeLabel: themeLabel(org.theme) }))),
        colours),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.mastheadBanner')), h('span', { class: 'muted small' }, t('listen.main.acrossTheTopOfThe'))),
        h('div', { class: 'lk-masts', role: 'radiogroup', 'aria-label': t('listen.main.mastheadBanner') },
          choice(L.masthead.preset === 'site', { class: 'lk-mast', title: t('listen.main.wearsTheBannerOfThe'), onclick: () => setMast({ preset: 'site' }) }, siteArt(), h('small', {}, t('listen.main.sameAsTheSite'))),
          MASTHEADS.map((m) => choice(L.masthead.preset === m.id, { class: 'lk-mast', title: m.blurb, onclick: () => setMast({ preset: m.id }) }, mastArt(m.id), h('small', {}, m.label))),
          h('label', { class: `lk-mast lk-mast-upload${L.masthead.preset === 'upload' ? ' on' : ''}`, title: t('listen.main.aWidePicture2000Pixels') },
            L.masthead.image ? h('span', { class: 'lk-mast-art' }, h('img', { src: L.masthead.image, alt: '' })) : h('span', { class: 'lk-mast-art lk-mast-add' }, icon('upload', 18)),
            h('small', {}, L.masthead.photoId ? t('listen.main.libraryPhoto') : L.masthead.image ? t('listen.main.yourPicture') : t('listen.main.uploadYourOwn')), upload),
          choice(L.masthead.preset === 'none', { class: 'lk-mast', onclick: () => setMast({ preset: 'none' }) }, h('span', { class: 'lk-mast-art lk-mast-none' }, t('listen.main.none')), h('small', {}, t('listen.main.noBanner')))),
        PhotoRow({ current: L.masthead.preset === 'upload' ? L.masthead.photoId : null, label: t('listen.main.orAPhotoFromThe'), pick: (ph) => setMast(photoMasthead(ph)) }),
        L.masthead.preset !== 'none' && h('div', { class: 'lk-row' },
          h('span', { class: 'lk-label' }, t('listen.main.height')),
          h('div', { class: 'device-toggle xs', role: 'radiogroup', 'aria-label': t('listen.main.bannerHeight') }, MASTHEAD_HEIGHTS.map((x) =>
            h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.masthead.height === x.id), class: L.masthead.height === x.id ? 'on' : '', onclick: () => setMast({ height: x.id }) }, x.label)))),
        L.masthead.preset === 'upload' && h('div', { class: 'lk-row' },
          h('label', { class: 'lk-label', for: 'pd-focus' }, t('listen.main.showMoreOfThe')),
          h('input', { id: 'pd-focus', type: 'range', class: 'range range-xs', min: 0, max: 100, step: 5, value: L.masthead.focus ?? 50, onchange: (e) => setMast({ focus: +e.target.value }) }),
          h('span', { class: 'muted small' }, t('listen.main.topBottom')),
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => setMast({ preset: 'site', image: null }) }, t('listen.main.remove')))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.topOfThePage'))),
        cards(t('listen.main.topOfThePage'), LOOKS.hero, L.hero, (hero) => setLook({ hero }), (id) => h('span', { class: `pd-sketch pd-hero-${id}`, 'aria-hidden': 'true' }, h('i'), h('b'), h('u')))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.theArchive')), h('span', { class: 'muted small' }, t('listen.main.howListenersFindPastEpisodes'))),
        cards(t('listen.main.archive'), LOOKS.archive, L.archive, (archive) => setLook({ archive }), (id) => h('span', { class: `pd-sketch pd-arc-${id}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.player')), h('span', { class: 'muted small' }, t('listen.main.whereListeningHappensAsPeople'))),
        cards(t('listen.main.player'), LOOKS.player, L.player, (player) => setLook({ player }), (id) => h('span', { class: `pd-sketch pd-player pd-player-${id}`, 'aria-hidden': 'true' },
          h('em', {}), h('em', {}), h('span', { class: 'pd-pl' }, h('b'), h('i'), h('u'))))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.coverArt'))),
        cards(t('listen.main.coverArt'), LOOKS.art, L.art, (art) => setLook({ art }), (id) => h('span', { class: `pd-sketch pd-art pd-art-${id}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i')))),
      FeaturedEpisodesBox({ doc, store, col, update: (list) => update({ featuredEpisodes: list }), after: tell }),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.main.featuredSeries')), h('span', { class: 'muted small' }, t('listen.main.starredSeriesLeadThePage'))),
        h('ol', { class: 'pd-shows' }, shows.map((x, i) => h('li', { class: x.featured ? 'on' : '' },
          Cover(x, 32),
          h('span', { class: 'pd-show-name' }, x.title),
          h('button', { class: `pc-star${x.featured ? ' on' : ''}`, title: x.featured ? t('listen.main.featuredClickToStopFeaturing') : t('listen.main.featureIt'), 'aria-pressed': String(x.featured), onclick: () => store.apply(col.update('podcasts', x.id, { featured: !x.featured })) }, icon('star', 15)),
          h('div', { class: 'pc-order' },
            h('button', { disabled: i === 0, 'aria-label': t('listen.featured.moveUp', { title: x.title }), onclick: () => move(x, -1) }, icon('chevronUp', 14)),
            h('button', { disabled: i === shows.length - 1, 'aria-label': t('listen.featured.moveDown', { title: x.title }), onclick: () => move(x, 1) }, icon('chevronDown', 14))))))));
  }

  let siteShown = st().siteId;
  const view = h('div', { class: 'pc-main pc-design' },
    h('header', { class: 'lk-head' },
      h('div', {},
        h('h1', {}, t('listen.main.publicStation')),
        h('p', { class: 'muted' }, t('listen.main.whereListenersFindEverySeries')))),
    h('div', { class: 'lk-grid' },
      controls,
      h('aside', { class: 'lk-preview', 'aria-label': t('listen.main.preview') },
        h('div', { class: 'lk-preview-bar' }, DeviceToggle(() => { drawStage(); view.refresh(); }), h('span', { class: 'muted small' }, doc().station.name), h('span', { class: 'spacer' }), openLink),
        stage)));
  view.refresh = () => {
    if (st().siteId !== siteShown) { siteShown = st().siteId; drawStage(); } else tell();
    drawControls();
    const bar = view.querySelector('.lk-preview-bar');
    bar.replaceChild(DeviceToggle(() => { drawStage(); view.refresh(); }), bar.firstChild);
  };
  drawControls();
  drawStage();
  return view;
}

/* ------------------------------------------------------------------ rows */
function EpisodeRow(e, { showShow = false, base = here(), on = false } = {}) {
  const show = doc().podcasts[e.podcastId];
  return h('div', { class: `pc-row${on ? ' on' : ''}` },
    h('div', { class: 'pc-row-art' }, EpisodeArt(e, show, 48),
      h('button', { class: 'pc-row-play', 'aria-label': t('listen.main.play', { title: e.title }), title: t('listen.player.play'), onclick: () => player.play([e]) }, icon('play', 16))),
    h('a', { class: 'pc-row-text', href: `#${base}/${e.id}` },
      h('strong', {}, e.title),
      h('small', {}, [showShow && show?.title, episodeCode(e), fmtDuration(e.audio?.duration)].filter(Boolean).join(' · ')),
      e.description && h('span', { class: 'pc-row-desc' }, e.description)),
    h('span', { class: 'pc-row-date muted small' }, short(e.publishedAt)),
    StatusPill(e));
}

function Filters(eps, { seasons = null } = {}) {
  const count = (s) => eps.filter((e) => stateOf(e) === s).length;
  return h('div', { class: 'pc-filters' },
    seasons && seasons.length > 1 && h('div', { class: 'pc-chips', role: 'group', 'aria-label': t('listen.main.season') },
      h('button', { class: `pc-chip${filter.season === 'all' ? ' on' : ''}`, onclick: () => { filter.season = 'all'; render(); } }, t('listen.main.allSeasons')),
      seasons.map((s) => h('button', { class: `pc-chip${filter.season === s.number ? ' on' : ''}`, title: s.title, onclick: () => { filter.season = s.number; render(); } }, `S${s.number}`))),
    h('div', { class: 'pc-chips', role: 'group', 'aria-label': t('listen.main.state') },
      [['all', t('listen.main.all', { n: eps.length })], ['live', t('listen.main.published2', { count: count('live') })], ['coming', t('listen.main.scheduled3', { count: count('coming') })], ['draft', t('listen.main.drafts', { count: count('draft') })]]
        .map(([id, label]) => h('button', { class: `pc-chip${filter.state === id ? ' on' : ''}`, onclick: () => { filter.state = id; render(); } }, label))),
    h('span', { class: 'spacer' }),
    h('input', { class: 'input input-sm pc-search', type: 'search', name: 'pc-search', placeholder: t('listen.main.findAnEpisode'), value: filter.q, 'aria-label': t('listen.main.findAnEpisode'),
      oninput: (ev) => { filter.q = ev.target.value; const at = ev.target.selectionStart; render(); const box = panel.querySelector('input[name="pc-search"]'); box?.focus(); box?.setSelectionRange(at, at); } }));
}
const matches = (e) => (filter.state === 'all' || stateOf(e) === filter.state)
  && (!filter.q.trim() || `${e.title} ${e.description} ${e.notes} ${(e.tags ?? []).join(' ')} ${(e.guests ?? []).join(' ')}`.toLowerCase().includes(filter.q.trim().toLowerCase()));

/** Drop an .mp3 anywhere on this to start a new episode with it. */
function takesDrops(el, base) {
  el.addEventListener('dragover', (ev) => { if ([...(ev.dataTransfer?.types ?? [])].includes('Files')) { ev.preventDefault(); el.classList.add('over'); } });
  el.addEventListener('dragleave', (ev) => { if (!el.contains(ev.relatedTarget)) el.classList.remove('over'); });
  el.addEventListener('drop', (ev) => {
    ev.preventDefault();
    el.classList.remove('over');
    const file = ev.dataTransfer.files[0];
    if (!file) return;
    if (!isAudioFile(file)) { uiAlert(t('listen.main.chooseAnMp3OrWav')); return; }
    pendingFile = file;
    go(`${base}/new`);
  });
  return el;
}

/* ------------------------------------------------------------------ episodes (home) */
/**
 * Every episode, with the station alongside: what's coming up and what's
 * out, narrowed by series, state or a word. Adding an episode starts here
 * (the button, or drop an .mp3 on the card).
 */
function EpisodesHome(r) {
  const shows = showsInOrder(doc());
  if (filter.show !== 'all' && !doc().podcasts[filter.show]) filter.show = 'all';
  const eps = allEpisodes();
  const inSeries = filter.show === 'all' ? eps : eps.filter((e) => e.podcastId === filter.show);
  // One series picked: its seasons can narrow the list too.
  const seasons = filter.show !== 'all' ? seasonsOf(doc(), filter.show) : null;
  if (!seasons || (filter.season !== 'all' && !seasons.some((x) => x.number === filter.season))) filter.season = 'all';
  const shown = inSeries.filter(matches).filter((e) => filter.season === 'all' || e.season === filter.season);
  const upcoming = shown.filter((e) => stateOf(e) !== 'live').sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const live = shown.filter((e) => stateOf(e) === 'live').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const picked = r.tray?.id;
  const rows = (list) => h('div', { class: 'pc-rows' }, list.map((e) => EpisodeRow(e, { showShow: true, on: e.id === picked })));
  const group = (title, list, empty, { bySeason = false } = {}) => h('section', { class: 'pc-group' },
    h('div', { class: 'pc-section-head' }, h('h2', {}, title), h('span', { class: 'muted small' }, String(list.length))),
    !list.length ? h('p', { class: 'pc-empty' }, empty) : bySeason && list.length > 12 ? SeasonFolds(list, { picked, allSeries: filter.show === 'all' }) : rows(list));
  const picked1 = filter.show !== 'all' ? doc().podcasts[filter.show] : null;

  return h('div', { class: 'pc-main pc-home' },
    PluginHeader('podcasts', { title: t('listen.main.episodes'), blurb: t('listen.main.everythingYourStationPutsOut'), actions: [
      h('button', { type: 'button', class: 'btn btn-sm', onclick: newSeries }, icon('plus', 14), t('listen.main.newSeries')),
      h('a', { class: 'btn btn-sm btn-primary', href: `#${r.base}/new` }, icon('upload', 14), t('listen.main.addEpisode')),
    ] }),
    h('div', { class: 'pc-body' },
      h('div', { class: 'pc-home-top' }, StationStrip(), AddCard(r.base)),
      h('div', { class: 'pc-series-chips', role: 'group', 'aria-label': t('listen.main.series') },
        h('button', { class: `pc-schip${filter.show === 'all' ? ' on' : ''}`, onclick: () => { filter.show = 'all'; render(); } }, h('span', { class: 'pc-schip-all' }, icon('music', 14)), t('listen.main.allSeries'), h('small', {}, String(eps.length))),
        shows.map((s) => h('button', { class: `pc-schip${filter.show === s.id ? ' on' : ''}`, onclick: () => { filter.show = filter.show === s.id ? 'all' : s.id; render(); } }, Cover(s, 22), s.title, h('small', {}, String(countsOf(s.id).all)))),
        picked1 && h('a', { class: 'pc-schip-open', href: `#series/${picked1.id}` }, t('listen.main.open2', { title: picked1.title }), icon('chevronRight', 13))),
      Filters(inSeries, { seasons }),
      eps.length === 0
        ? h('div', { class: 'pc-empty big' }, icon('mic', 30), h('strong', {}, t('listen.main.noEpisodesYet')), h('span', {}, t('listen.main.uploadAnMp3OrWav')), h('a', { class: 'btn btn-sm btn-primary', href: `#${r.base}/new` }, t('listen.main.addTheFirstEpisode')))
        : filter.state === 'all'
          ? h('div', { class: 'pc-groups' },
            group(t('listen.main.comingUpAndDrafts'), upcoming, filter.q ? t('listen.main.nothingComingUpMatches') : t('listen.main.nothingScheduledDraftsAndFuture')),
            group(t('listen.main.published'), live, filter.q ? t('listen.main.nothingPublishedMatches') : t('listen.main.nothingPublishedYet'), { bySeason: true }))
          : shown.length ? (filter.state === 'live' && live.length > 12 ? SeasonFolds(live, { picked, allSeries: filter.show === 'all' }) : rows(filter.state === 'live' ? live : upcoming)) : h('p', { class: 'pc-empty' }, t('listen.main.noEpisodesMatch'))));
}

/**
 * A long run of published episodes, folded by season (d, 2026-11-28: SJR has
 * 180 episodes over 13 seasons). Newest season first and open; earlier ones
 * fold under it, and open again when a search or filter is narrowing things.
 */
function SeasonFolds(list, { picked = null, allSeries = true } = {}) {
  const groups = new Map();
  for (const e of list) {
    const key = `${e.podcastId}:${e.season ?? 1}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const month = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { month: 'short', year: 'numeric' }) : '');
  const sections = [...groups.values()].map((eps) => {
    const sorted = [...eps].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    return { eps: sorted, show: doc().podcasts[sorted[0].podcastId], season: sorted[0].season ?? 1, newest: sorted[0].publishedAt, oldest: sorted.at(-1).publishedAt };
  }).sort((a, b) => b.newest.localeCompare(a.newest));
  const narrowed = !!filter.q.trim() || filter.season !== 'all';
  return h('div', { class: 'pc-folds' }, sections.flatMap((x, k) => {
    const info = x.show?.seasons?.[x.season];
    const range = month(x.oldest) === month(x.newest) ? month(x.newest) : `${month(x.oldest)} – ${month(x.newest)}`;
    const playable = [...x.eps].sort((a, b) => a.number - b.number);
    const sec = h('details', { class: 'pc-season', open: k === 0 || narrowed || x.eps.some((e) => e.id === picked) || null },
      h('summary', {}, h('header', {},
        h('span', { class: 'pc-season-no' }, `S${x.season}`),
        h('div', {}, h('strong', {}, [allSeries && x.show?.title, info?.title || t('listen.main.season3', { season: x.season })].filter(Boolean).join(' · ')), h('small', { class: 'muted' }, range)),
        h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, n(x.eps.length, 'episode')),
        h('button', { class: 'btn btn-xs btn-ghost', onclick: (ev) => { ev.preventDefault(); player.play(playable); } }, icon('play', 12), t('listen.main.playSeason')),
        h('span', { class: 'pc-fold' }, icon('chevronDown', 14)))),
      h('div', { class: 'pc-rows' }, x.eps.map((e) => EpisodeRow(e, { showShow: allSeries, on: e.id === picked }))));
    return k === 1 && !narrowed ? [h('p', { class: 'pc-archive-label' }, t('listen.main.earlierSeasons', { num: String(sections.length - 1) })), sec] : [sec];
  }));
}

/* ------------------------------------------------------------------ the plugin's home */
/**
 * Alpha 0.3 PR 17: the Listen home dashboard. A hero for the newest
 * episode, the station's numbers, what's featured, every series as a card,
 * what's coming up, and the studio's latest sessions. Panels are white with
 * a soft grey outline and the plugin's colour as a bar on the left.
 */
function PodcastsHome(r) {
  const eps = allEpisodes();
  const live = eps.filter((e) => stateOf(e) === 'live').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const coming = eps.filter((e) => stateOf(e) !== 'live').sort((a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? ''));
  const shows = showsInOrder(doc());
  const sessions = Object.values(doc().projects ?? {}).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const files = Object.values(doc().files ?? {});
  const decks = [...files.filter((f) => f.slides?.length), ...sessions.filter((p) => p.slides?.length)].length;
  const latest = live[0];
  const featured = (doc().station.featuredEpisodes ?? []).map((f) => ({ ...f, e: doc().episodes[f.episodeId] })).filter((f) => f.e && doc().podcasts[f.e.podcastId]);
  const panelHead = (title, link) => h('div', { class: 'ph-head' }, h('h2', {}, title), link && h('a', { class: 'ph-more', href: link.href }, link.label, icon('chevronRight', 12)));
  const stat = (num, label, href) => h('a', { class: 'ph-stat', href }, h('strong', {}, String(num)), h('span', {}, label));

  const hero = latest ? (() => {
    const show = doc().podcasts[latest.podcastId];
    return h('section', { class: 'ph-panel ph-hero' },
      h('div', { class: 'ph-hero-art' }, EpisodeArt(latest, show, 168)),
      h('div', { class: 'ph-hero-text' },
        h('small', { class: 'ph-kicker' }, t('listen.main.latestEpisode')),
        h('h2', {}, latest.title),
        h('p', { class: 'ph-hero-meta' }, [show?.title, episodeCode(latest), short(latest.publishedAt), fmtDuration(latest.audio?.duration)].filter(Boolean).join(' · ')),
        latest.description && h('p', { class: 'ph-hero-desc' }, latest.description.length > 220 ? `${latest.description.slice(0, 219)}…` : latest.description),
        h('div', { class: 'ph-hero-actions' },
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => player.play([latest, ...live.slice(1, 8)]) }, icon('play', 14), t('listen.player.play')),
          h('a', { class: 'btn btn-sm', href: `#home/${latest.id}` }, t('listen.main.openTheEpisode')),
          show && h('a', { class: 'btn btn-sm btn-ghost', href: `#series/${show.id}` }, t('listen.main.allOf', { title: show.title })))));
  })() : h('section', { class: 'ph-panel ph-hero empty' }, icon('mic', 28), h('div', {}, h('h2', {}, t('listen.main.noEpisodesOutYet')), h('p', { class: 'muted' }, t('listen.main.addOneFromAnMp3'))), h('a', { class: 'btn btn-sm btn-primary', href: '#episodes/new' }, t('listen.main.addAnEpisode')));

  return h('div', { class: 'pc-main ph' },
    PluginHeader('podcasts', { title: t('listen.main.listen'), actions: [
      h('a', { class: 'btn btn-sm', href: '#studio' }, icon('mic', 14), t('listen.main.openTheStudio')),
      h('a', { class: 'btn btn-sm btn-primary', href: '#episodes/new' }, icon('upload', 14), t('listen.main.addEpisode')),
    ] }),
    h('div', { class: 'pc-body' }, h('div', { class: 'ph-grid' },
      h('div', { class: 'ph-col' },
        hero,
        h('div', { class: 'ph-stats' },
          stat(live.length, t('listen.stat.published', { n: live.length }), '#episodes'),
          stat(coming.filter((e) => stateOf(e) === 'coming').length, t('listen.stat.scheduled', { n: coming.filter((e) => stateOf(e) === 'coming').length }), '#episodes'),
          stat(coming.filter((e) => stateOf(e) === 'draft').length, t('listen.stat.drafts', { n: coming.filter((e) => stateOf(e) === 'draft').length }), '#episodes'),
          stat(shows.length, t('listen.stat.series'), '#station'),
          stat(sessions.length, sessions.length === 1 ? t('listen.main.studioSession') : t('listen.main.studioSessions'), '#studio')),
        h('section', { class: 'ph-panel' },
          panelHead(t('listen.main.yourSeries'), { label: t('listen.main.stationLineUp'), href: '#station' }),
          h('div', { class: 'ph-series' }, shows.map((s) => {
            const c = countsOf(s.id);
            return h('a', { class: 'ph-show', href: `#series/${s.id}` }, Cover(s, 72),
              h('span', {}, h('strong', {}, s.title), h('small', {}, c.line || t('listen.main.noEpisodesYet')), s.featured && h('em', {}, icon('star', 11), t('listen.featured.featured'))));
          }), h('button', { type: 'button', class: 'ph-show ph-show-new', onclick: newSeries }, h('span', { class: 'ph-new-tile' }, icon('plus', 22)), h('span', {}, h('strong', {}, t('listen.main.newSeries')), h('small', {}, t('listen.main.aNameIsAllIt')))))),
        h('section', { class: 'ph-panel' },
          panelHead(t('listen.main.featuredOnTheStation'), { label: t('listen.main.chooseWhatsFeatured'), href: '#design' }),
          featured.length
            ? h('div', { class: 'ph-featured' }, featured.map(({ e, blurb }) => {
              const show = doc().podcasts[e.podcastId];
              return h('a', { class: 'ph-feat', href: `#home/${e.id}` }, EpisodeArt(e, show, 120),
                h('strong', {}, e.title), h('small', {}, blurb || show?.title || ''));
            }))
            : h('p', { class: 'muted small' }, t('listen.main.nothingFeaturedYetStarAn')))),
      h('div', { class: 'ph-col ph-side' },
        h('section', { class: 'ph-panel' },
          panelHead(t('listen.main.justOut'), { label: t('listen.main.allEpisodes'), href: '#episodes' }),
          h('div', { class: 'pc-rows ph-rows' }, live.slice(1, 6).map((e) => EpisodeRow(e, { showShow: true, base: 'home' })))),
        h('section', { class: 'ph-panel' },
          panelHead(t('listen.main.comingUpAndDrafts'), { label: t('listen.main.planEpisodes'), href: '#episodes' }),
          coming.length ? h('div', { class: 'pc-rows ph-rows' }, coming.slice(0, 4).map((e) => EpisodeRow(e, { showShow: true, base: 'home' }))) : h('p', { class: 'muted small' }, t('listen.main.nothingScheduledDraftsAndFuture'))),
        h('section', { class: 'ph-panel ph-studio' },
          panelHead(t('listen.main.studio'), { label: t('listen.main.allSessions'), href: '#studio' }),
          h('p', { class: 'muted small' }, t('listen.main.audioFilesWithASlide', { n: files.length, decks })),
          h('ul', { class: 'ph-sessions' }, sessions.slice(0, 4).map((p) => h('li', {}, h('a', { href: `#studio/${p.id}` }, icon('waveform', 14), h('span', {}, p.title), h('small', {}, [projectLength(p) ? clock(projectLength(p), { tenths: false }) : t('listen.main.empty'), p.slides?.length ? t('listen.count.slides', { n: p.slides.length }) : null].filter(Boolean).join(' · ')))))),
          h('div', { class: 'ph-hero-actions' },
            h('a', { class: 'btn btn-sm', href: '#studio' }, icon('mic', 14), t('listen.main.newSession')),
            h('a', { class: 'btn btn-sm btn-ghost', href: '#studio/files' }, icon('waveform', 14), t('listen.main.audioFiles'))))))));
}

/** On the episode list: the station, small, with the ways to its details and its public page. */
function StationStrip() {
  const st = doc().station;
  const site = stationSite();
  const shows = showsInOrder(doc());
  const eps = allEpisodes();
  const live = eps.filter((e) => stateOf(e) === 'live').length;
  return h('section', { class: 'pc-strip', 'aria-label': t('listen.main.yourStation') },
    h('a', { href: '#station', class: 'pc-strip-art', title: t('listen.main.stationDetails') }, Cover({ id: 'station', title: st.name, cover: st.cover, accent: `${THEME_TONE}primary` }, 64)),
    h('div', { class: 'pc-strip-text' },
      h('small', { class: 'pc-strip-kicker' }, t('listen.main.yourStation')),
      h('a', { href: '#station', class: 'pc-strip-name' }, st.name),
      h('span', { class: 'muted small' }, [t('listen.main.nSeries', { n: shows.length }), t('listen.main.nOut', { n: live }), eps.length - live && t('listen.main.nOnTheWay', { n: eps.length - live }), site ? t('listen.main.onSite', { name: site.name }) : t('listen.main.notOnASiteYetLower')].filter(Boolean).join(' · ')),
      h('div', { class: 'pc-strip-links' },
        h('a', { class: 'btn btn-xs btn-ghost', href: '#station' }, icon('radio', 13), t('listen.main.stationDetails')),
        h('a', { class: 'btn btn-xs btn-ghost', href: '#design' }, icon('palette', 13), t('listen.main.designThePublicPage')),
        site && h('a', { class: 'btn btn-xs btn-ghost', href: stationUrl(), target: '_blank', rel: 'noopener' }, icon('globe', 13), t('listen.main.open')))));
}

/** The way in to a new episode: click to choose a file, or drop one on it. */
function AddCard(base) {
  const input = h('input', { type: 'file', class: 'sr-only', accept: '.mp3,.wav,audio/mpeg,audio/wav', 'aria-label': t('listen.main.chooseAnMp3OrWav2'), onchange: () => {
    const file = input.files[0];
    if (!file) return;
    if (!isAudioFile(file)) { uiAlert(t('listen.main.chooseAnMp3OrWav')); return; }
    pendingFile = file;
    go(`${base}/new`);
  } });
  return takesDrops(h('label', { class: 'pc-addcard' },
    h('span', { class: 'pc-addcard-icon' }, icon('upload', 20)),
    h('span', { class: 'pc-addcard-text' }, h('strong', {}, t('listen.main.addAnEpisode')), h('small', {}, t('listen.main.dropAnMp3OrWav2', { maxUploadMb: maxUploadMb() }))),
    input), base);
}

/* ------------------------------------------------------------------ a series */
function SeriesPage(p, r) {
  const c = countsOf(p.id);
  const hosts = p.hostIds.map((id) => org.staff[id]).filter(Boolean);
  const head = h('header', { class: 'pc-show-head' },
    h('a', { class: 'pc-show-head-art', href: `#series/${p.id}/settings`, title: t('listen.main.seriesSettings') }, Cover(p, 116)),
    h('div', { class: 'pc-show-head-text' },
      h('p', { class: 'pc-eyebrow' }, t('listen.main.series'), h('span', { 'aria-hidden': 'true' }, '·'), `@${p.handle} · ${p.category} · ${p.type === 'serial' ? t('listen.main.serial') : t('listen.main.episodic')}`, p.featured && h('span', { class: 'pc-feat' }, icon('star', 12), t('listen.featured.featured'))),
      h('h1', {}, p.title),
      p.description ? h('p', { class: 'pc-show-desc' }, p.description) : h('p', { class: 'pc-show-desc muted' }, t('listen.main.noDescriptionYetAddOne')),
      h('div', { class: 'pc-show-meta' },
        hosts.length > 0 && h('span', { class: 'pc-hosts' }, people(p.hostIds, 22), h('span', {}, hosts.map((x) => x.name).join(', '))),
        h('span', { class: 'muted small' }, `${c.line || t('listen.main.noEpisodesYet')} · ${n(seasonsOf(doc(), p.id).length, 'season')}`))),
    h('div', { class: 'pc-show-head-actions' },
      h('a', { class: 'btn btn-sm btn-primary', href: `#series/${p.id}/new` }, icon('upload', 14), t('listen.main.addEpisode')),
      h('div', { class: 'pc-head-row' },
        h('a', { class: 'btn btn-sm btn-ghost', href: `#series/${p.id}/settings` }, icon('settings', 14), t('listen.main.seriesSettings')),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => showRss(p), title: t('listen.main.theFeedPodcastAppsSubscribe') }, icon('rss', 14), t('listen.main.rss')),
        stationSite() && h('a', { class: 'btn btn-sm btn-ghost', href: stationUrl({ view: '', show: p.id }), target: '_blank', rel: 'noopener', title: t('listen.main.itsPageOnThePublic') }, icon('globe', 14), t('listen.main.publicPage')))));

  const eps = episodesOf(doc(), p.id);
  const seasons = seasonsOf(doc(), p.id);
  if (filter.season !== 'all' && !seasons.some((s) => s.number === filter.season)) filter.season = 'all';
  const shown = eps.filter(matches).filter((e) => filter.season === 'all' || e.season === filter.season);
  const picked = r.tray?.id && doc().episodes[r.tray.id]?.podcastId === p.id ? doc().episodes[r.tray.id] : null;
  const bySeason = [...seasons].reverse().map((s) => ({ s, list: shown.filter((e) => e.season === s.number) })).filter((x) => x.list.length);

  const list = h('div', { class: 'pc-list' },
    Filters(eps, { seasons }),
    eps.length === 0
      ? takesDrops(h('div', { class: 'pc-empty big' }, icon('mic', 30), h('strong', {}, t('listen.main.noEpisodesInThisSeries')), h('span', {}, t('listen.main.dropAnMp3OrWav')), h('a', { class: 'btn btn-sm btn-primary', href: `#series/${p.id}/new` }, t('listen.main.addTheFirstEpisode'))), `series/${p.id}`)
      : bySeason.length === 0 ? h('p', { class: 'pc-empty' }, t('listen.main.noEpisodesMatch'))
        : bySeason.flatMap(({ s, list: inSeason }, k) => {
          // The newest season stays open; past seasons fold into the archive below it, unless a filter is narrowing things down.
          const current = k === 0;
          const narrowed = filter.season !== 'all' || filter.q.trim() || filter.state !== 'all' || inSeason.includes(picked);
          const playable = inSeason.filter((e) => stateOf(e) === 'live').sort((a, b) => a.number - b.number);
          const sec = h('details', { class: 'pc-season', open: current || !!narrowed },
            h('summary', {},
              h('header', {},
                h('span', { class: 'pc-season-no' }, `S${s.number}`),
                h('div', {}, h('strong', {}, s.title || t('listen.main.season2', { number: s.number })), s.description && h('small', { class: 'muted' }, s.description)),
                current && seasons.length > 1 && h('span', { class: 'pc-season-now' }, t('listen.main.current')),
                h('span', { class: 'spacer' }),
                h('span', { class: 'muted small' }, n(inSeason.length, 'episode')),
                playable.length > 0 && h('button', { class: 'btn btn-xs btn-ghost', onclick: (ev) => { ev.preventDefault(); player.play(playable); } }, icon('play', 12), t('listen.main.playSeason')),
                h('span', { class: 'pc-fold' }, icon('chevronDown', 14)))),
            h('div', { class: 'pc-rows' }, inSeason.map((e) => EpisodeRow(e, { on: e === picked }))));
          return k === 1 && filter.season === 'all' ? [h('p', { class: 'pc-archive-label' }, t('listen.main.pastSeasons')), sec] : [sec];
        }));

  return h('div', { class: 'pc-main pc-series' }, head, list);
}

/* ------------------------------------------------------------------ an episode, in its tray */
function EpisodeDetail(e) {
  const show = doc().podcasts[e.podcastId];
  const chapters = [...(e.chapters ?? [])].sort((a, b) => a.at - b.at);
  const crew = [...e.personIds.filter((id) => org.staff[id]).map((id) => ({ p: org.staff[id], tag: show?.hostIds.includes(id) ? t('listen.people.host') : null })), ...(e.guests ?? []).map((g) => ({ p: { name: g }, tag: t('listen.people.guest') }))];
  return h('div', { class: 'pc-ep' },
    h('div', { class: 'pc-ep-top' },
      h('div', { class: 'pc-ep-art' }, EpisodeArt(e, show, 200, 'pc-cover-fill'),
        h('button', { class: 'pc-ep-play', 'aria-label': t('listen.main.play', { title: e.title }), onclick: () => player.play([e]) }, icon('play', 22))),
      h('div', { class: 'pc-ep-about' },
        h('div', { class: 'pc-ep-status' }, StatusPill(e), e.explicit && h('span', { class: 'pc-pill draft' }, t('listen.main.explicit'))),
        h('p', { class: 'pc-ep-meta' },
          show && h('a', { href: `#series/${show.id}`, title: t('listen.main.openTheSeries') }, show.title), show && ' · ',
          [episodeCode(e), short(e.publishedAt), fmtDuration(e.audio?.duration)].filter(Boolean).join(' · ')),
        h('p', { class: 'pc-ep-file muted small' }, icon('music', 13), e.audio?.name ?? (e.audio?.mediaId ? t('listen.main.uploadedAudio') : t('listen.main.sampleAudio'))),
        e.description ? h('p', { class: 'pc-ep-desc' }, e.description) : h('p', { class: 'pc-ep-desc muted' }, t('listen.main.noSummaryYet')))),
    AudioStep(e),
    e.slides?.length > 0 && SlideshowBlock(e),
    crew.length > 0 && h('section', { class: 'pc-block' }, h('h3', {}, t('listen.main.inThisEpisode')),
      h('div', { class: 'pc-people' }, crew.map(({ p, tag }) => h('span', { class: 'pc-person' }, Avatar(p, 22), p.name, tag && h('small', { class: 'pc-person-tag' }, tag))))),
    chapters.length > 0 && h('section', { class: 'pc-block' }, h('h3', {}, t('listen.main.chapters')),
      h('ol', { class: 'pc-chapters' }, chapters.map((c) => h('li', {}, h('button', { onclick: () => player.play([e], { at: c.at }), title: t('listen.main.playFrom', { toClock: toClock(c.at) }) }, h('span', { class: 'chapter-at' }, toClock(c.at)), h('span', {}, c.title)))))),
    e.tags?.length > 0 && h('section', { class: 'pc-block' }, h('h3', {}, t('listen.main.tags')), h('div', { class: 'pc-tags' }, e.tags.map((tt) => h('a', { class: 'pc-tag', href: `search.html?q=${encodeURIComponent(`#${tt}`)}` }, `#${tt}`)))),
    e.related?.length > 0 && h('section', { class: 'pc-block' }, h('h3', {}, t('listen.main.relatedInDashi')), h('p', { class: 'muted tiny' }, t('listen.main.forYourTeamOnlyNever')),
      h('div', { class: 'pc-related' }, e.related.map((k) => { const x = relatedOf(k); return h(x.href ? 'a' : 'span', { class: 'pc-rel', href: x.href }, icon(x.icon, 14), x.label); }))),
    e.notes && h('section', { class: 'pc-block' }, h('h3', {}, t('listen.main.episodeNotes')), h('div', { class: 'pc-notes' }, Markdown(e.notes))),
    e.transcript && h('details', { class: 'pc-block pc-transcript' }, h('summary', {}, h('h3', {}, t('listen.main.transcript')), h('span', { class: 'muted small' }, t('listen.main.words', { n: e.transcript.split(/\s+/).filter(Boolean).length }))),
      h('div', {}, e.transcript.split(/\n{2,}/).map((x) => h('p', {}, x)))));
}

/**
 * The episode's audio, step 1 (d, 2026-11-27): the tray stays the place to see and edit an episode, and
 * the Studio is a step you choose from here: carry on with its session, start a fresh one from its
 * audio, upload a new file, or link to audio kept elsewhere.
 */
function AudioStep(e) {
  const session = Object.values(doc().projects ?? {}).filter((p) => p.episodeId === e.id).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
  const fromAudio = () => {
    const p = newProject({ title: e.title, template: 'solo', podcastId: e.podcastId ?? null });
    p.episodeId = e.id;
    const len = e.audio?.duration ?? 0;
    const withClip = len && p.tracks[0] ? addClip(p, { trackId: p.tracks[0].id, source: { episodeId: e.id }, name: e.audio?.name ?? e.title, start: 0, length: len, sourceLength: len }) : p;
    store.apply(col.add('projects', { ...withClip, episodeId: e.id }));
    location.hash = `studio/${p.id}`;
  };
  const link = async () => {
    const url = await uiPrompt(t('listen.main.theWebAddressOfThe'), e.audio?.url ?? 'https://', { title: t('listen.main.linkToAnAudioFile'), ok: t('listen.main.linkIt') });
    if (!url?.trim() || !/^https?:\/\/\S+$/i.test(url.trim())) return;
    const name = decodeURIComponent(url.trim().split('/').pop() || t('listen.main.linkedAudio'));
    store.apply(col.update('episodes', e.id, { audio: { url: url.trim(), name, duration: e.audio?.duration ?? null } }));
  };
  const opt = (ic, label, sub, props) => h(props.href ? 'a' : 'button', { class: 'pc-audio-opt', type: props.href ? null : 'button', ...props }, icon(ic, 18), h('span', {}, h('b', {}, label), h('small', {}, sub)));
  return h('section', { class: 'pc-block pc-audio-step' },
    h('h3', {}, t('listen.main.theAudio')),
    h('p', { class: 'muted small' }, icon('music', 13), ' ', e.audio?.name ?? (e.audio?.mediaId ? t('listen.main.uploadedAudio') : e.audio?.url ? t('listen.main.linkedAudio') : t('listen.main.noAudioYet')), e.audio?.duration ? ` · ${fmtDuration(e.audio.duration)}` : ''),
    h('div', { class: 'pc-audio-opts' },
      session
        ? opt('waveform', t('listen.main.editInTheStudio'), t('listen.main.carryOnWith', { title: session.title }), { href: `#studio/${session.id}` })
        : opt('waveform', t('listen.main.editInTheStudio'), t('listen.main.opensItsAudioOnA'), { onclick: fromAudio }),
      opt('plus', t('listen.main.newSession'), t('listen.main.recordOrBuildItAgain'), { onclick: () => { const p = { ...newProject({ title: t('listen.main.newTake', { title: e.title }), template: 'interview', podcastId: e.podcastId ?? null }), episodeId: e.id }; store.apply(col.add('projects', p)); location.hash = `studio/${p.id}`; } }),
      opt('upload', t('listen.main.uploadANewFile'), t('listen.main.replaceTheAudioWithAn'), { href: `#${here()}/${e.id}/edit` }),
      opt('link', t('listen.main.linkToAnAudioFile'), t('listen.main.audioKeptOnAnotherSite'), { onclick: link })));
}

/**
 * A slideshow episode plays as a phone card in its tray (slideshow podcasts),
 * with a link to its studio session for editing the slides.
 */
function SlideshowBlock(e) {
  const box = h('div', { class: 'pc-show' });
  const session = Object.values(doc().projects ?? {}).find((p) => p.episodeId === e.id);
  const show = showFor(doc(), { type: 'episode', id: e.id });
  queueMicrotask(() => mountShow(box, show, { audioUrl: e.audio ? audioSrc(e.audio) : null }));
  return h('section', { class: 'pc-block pc-show-block' },
    h('h3', {}, t('listen.main.slideshow')),
    h('div', { class: 'pc-show-row' }, box,
      h('div', { class: 'pc-show-about' },
        h('p', { class: 'muted small' }, t('listen.main.slidesTimedToTheAudio', { n: e.slides.length })),
        session && h('a', { class: 'btn btn-sm', href: `#studio/${session.id}` }, icon('image', 14), t('listen.main.editTheSlidesInThe')))));
}

/** The episode tray's footer: edit, publish or pull back, its public page, delete. */
function episodeActions(e, base) {
  const state = stateOf(e);
  const setStatus = (status, publishedAt = e.publishedAt) => store.apply(col.update('episodes', e.id, { status, publishedAt }));
  const publicHref = stationSite() && state === 'live' ? stationUrl({ view: '', episode: e.id }) : null;
  return [
    h('a', { class: 'btn btn-sm btn-primary', href: `#${base}/${e.id}/edit` }, icon('pencil', 14), t('listen.main.edit')),
    state !== 'live' && h('button', { class: 'btn btn-sm', onclick: () => setStatus('published', e.publishedAt > now ? now : e.publishedAt) }, t('listen.main.publishNow')),
    state === 'live' && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => setStatus('draft') }, t('listen.main.moveToDrafts')),
    state === 'live' && featureToggle({ doc, store, col }, e),
    h('span', { class: 'spacer' }),
    publicHref && h('a', { class: 'btn btn-sm btn-ghost', href: publicHref, target: '_blank', rel: 'noopener', title: t('listen.main.itsPageOnThePublic') }, icon('globe', 14), t('listen.main.publicPage')),
    AddToToolbox({ kind: 'episode', id: e.id, title: e.title, summary: e.description ?? '', public: !!publicHref }),
    h('button', { class: 'btn btn-sm btn-ghost text-error', title: t('listen.main.delete'), 'aria-label': t('listen.main.delete2', { title: e.title }), onclick: () => removeEpisode(e, base) }, icon('trash', 14)),
  ].filter(Boolean);
}

async function removeEpisode(e, base) {
  if (!await uiConfirm(t('listen.main.deleteItsAudioGoesToo', { title: e.title }), { danger: true, ok: t('listen.main.delete') })) return;
  go(base);
  store.apply(col.remove('episodes', e.id));
  if (e.audio?.mediaId) deleteMedia(e.audio.mediaId);
}

/* ------------------------------------------------------------------ the episode form, in its tray */
/**
 * Adding or editing an episode, in four steps down the tray: the audio;
 * what it is (series, season, title, summary, art, tags); who is in it; and
 * when it goes out. Notes, chapters, the transcript and links into Dashi
 * wait under "More details". Audio is required for a new episode.
 * Returns { el, actions } for the tray.
 */
function EpisodeForm(e, { seriesId, base, file: dropped = null }) {
  const shows = showsInOrder(doc());
  const NEW = '__new';
  const state = {
    file: null, cover: e?.cover ?? null,
    chapters: (e?.chapters ?? []).map((c) => ({ ...c })), related: [...(e?.related ?? [])],
    peopleTouched: !!e,
    when: !e ? 'now' : e.status === 'draft' ? 'draft' : stateOf(e) === 'coming' ? 'schedule' : 'now',
  };
  const series = () => doc().podcasts[seriesSel.value] ?? null;
  const often = (sid) => {
    const counts = {};
    for (const x of episodesOf(doc(), sid)) for (const id of x.personIds) counts[id] = (counts[id] ?? 0) + 1;
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  };
  const field = (label, control, hint = null, extra = '') => h('label', { class: `pc-field ${extra}` }, h('span', {}, label), control, hint && h('small', { class: 'muted' }, hint));
  const step = (no, title, ...kids) => h('section', { class: 'pc-step' }, h('h3', { class: 'pc-step-head' }, h('span', { class: 'pc-step-no' }, String(no)), title), ...kids);

  /* 1 · the audio */
  const fileInput = h('input', { type: 'file', class: 'sr-only', accept: '.mp3,.wav,audio/mpeg,audio/wav', 'aria-label': t('listen.main.audioFileMp3OrWav') });
  const fileNote = h('span', {}, e ? (e.audio?.name ?? (e.audio?.mediaId ? t('listen.main.uploadedAudio') : t('listen.main.sampleAudio'))) : t('listen.main.dropTheMp3OrWav'));
  const fileSub = h('small', { class: 'muted' }, e ? `${e.audio?.url && !e.audio?.mediaId ? t('listen.main.linkedTo', { name: e.audio.name ?? t('listen.main.audioElsewhere') }) : fmtDuration(e.audio?.duration)} · ${t('listen.main.dropToReplace')}` : t('listen.main.orClickUpTo', { max: maxUploadMb() }));
  const drop = h('label', { class: `pc-drop big${e ? ' has' : ''}` }, h('span', { class: 'pc-drop-icon' }, icon('music', 22)), h('span', { class: 'pc-drop-text' }, fileNote, fileSub), fileInput);
  const title = h('input', { class: 'input input-sm', name: 'ep-title', placeholder: t('listen.main.whatIsThisEpisodeCalled'), required: true, value: e?.title ?? '' });
  const take = (file) => {
    if (!file) return;
    if (!isAudioFile(file)) { uiAlert(t('listen.main.chooseAnMp3OrWav')); return; }
    state.file = file;
    drop.classList.add('has');
    fileNote.textContent = file.name;
    fileSub.textContent = t('listen.main.mbUploadsWhenYouSave', { toFixed: (file.size / 1048576).toFixed(1) });
    if (!title.value) title.value = file.name.replace(/\.(mp3|wav)$/i, '').replace(/[-_]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase());
    audioDuration(file).then((d) => { if (state.file === file && d) fileSub.textContent = `${fmtDuration(d)} · ${t('listen.main.mbUploadsOnSave', { mb: (file.size / 1048576).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}`; }).catch(() => {});
  };
  fileInput.addEventListener('change', () => take(fileInput.files[0]));
  drop.addEventListener('dragover', (ev) => { ev.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (ev) => { ev.preventDefault(); drop.classList.remove('over'); take(ev.dataTransfer.files[0]); });

  /* 2 · what it is */
  const startSeries = seriesId && doc().podcasts[seriesId] ? seriesId : shows[0]?.id ?? NEW;
  const seriesSel = h('select', { class: 'select select-sm', name: 'ep-series', 'aria-label': t('listen.main.series') },
    options([...shows.map((s) => ({ id: s.id, label: s.title })), { id: NEW, label: shows.length ? t('listen.main.aNewSeries') : t('listen.main.aNewSeries2') }], startSeries));
  const newSeriesName = h('input', { class: 'input input-sm', name: 'ep-new-series', placeholder: t('listen.main.nameOfTheNewSeries') });
  const newSeriesField = field(t('listen.main.newSeriesName'), newSeriesName, t('listen.main.itStartsWithSeason1'));
  const seasonSel = h('select', { class: 'select select-sm', name: 'ep-season', 'aria-label': t('listen.main.season') });
  const seriesArt = h('span', { class: 'pc-series-pick-art' });
  const drawSeasons = () => {
    const p = series();
    const seasons = p ? seasonsOf(doc(), p.id) : [];
    const last = seasons.at(-1)?.number ?? 1;
    const keep = e && p?.id === e.podcastId ? String(e.season) : String(last);
    seasonSel.replaceChildren(...options([...(p ? seasons.map((s) => ({ id: String(s.number), label: s.title || t('listen.main.season2', { number: s.number }) })) : [{ id: '1', label: t('listen.main.season1') }]), ...(p ? [{ id: 'new', label: t('listen.main.newSeason', { num: String(last + 1) }) }] : [])], keep));
    newSeriesField.hidden = !!p;
    seriesArt.replaceChildren(p ? Cover(p, 34) : h('span', { class: 'pc-series-pick-new' }, icon('plus', 16)));
  };
  const description = h('textarea', { class: 'textarea textarea-sm', name: 'ep-description', rows: 2, placeholder: t('listen.main.oneOrTwoLinesOn') }, e?.description ?? '');
  const tags = h('input', { class: 'input input-sm', name: 'ep-tags', placeholder: t('listen.main.northYouthVoiceRobotics'), value: (e?.tags ?? []).join(', ') });
  // Suggested tags from the title and summary, and the tags on other episodes (ui/TagSuggest.js).
  const tagIdeas = h('div');
  const tagList = () => tags.value.split(',').map((tt) => tt.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
  const drawTagIdeas = () => tagIdeas.replaceChildren(TagSuggest({ text: `${title.value}. ${description.value}`, have: tagList(), limit: 5,
    vocab: tagVocab(Object.values(doc().episodes ?? {}).filter((x) => x.id !== e?.id).map((x) => ({ text: `${x.title}. ${x.description ?? ''}`, tags: x.tags ?? [] }))),
    onAdd: (tt) => { tags.value = [...tagList(), tt].join(', '); drawTagIdeas(); } }) ?? '');
  for (const el of [title, description, tags]) el.addEventListener('change', drawTagIdeas);
  drawTagIdeas();

  const artBox = h('div', { class: 'pc-art-pick' });
  const drawArt = () => {
    const p = series() ?? { id: 'new', title: newSeriesName.value || t('listen.main.newSeries'), accent: COVER_TONES[shows.length % COVER_TONES.length] };
    artBox.replaceChildren(
      EpisodeArt({ ...(e ?? { id: 'new', title: title.value || t('listen.main.newEpisode') }), cover: state.cover }, p, 64),
      h('div', {},
        h('small', { class: 'muted' }, state.cover ? t('listen.main.itsOwnArt') : p.cover ? t('listen.main.usesTheSeriesArt') : t('listen.main.madeFromTheSeriesColour')),
        h('div', { class: 'pc-art-btns' },
          h('label', { class: 'btn btn-xs' }, state.cover ? t('listen.main.change') : t('listen.main.uploadItsOwn'), h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (ev) => { try { state.cover = await readImage(ev.target.files[0], 800); drawArt(); } catch (err) { uiAlert(err.message); } } })),
          state.cover && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => { state.cover = null; drawArt(); } }, t('listen.main.useTheSeriesArt')))));
  };

  /* 3 · who is in it */
  const picker = PeoplePicker({
    staff: staffList(org), ids: e?.personIds ?? series()?.hostIds ?? doc().podcasts[startSeries]?.hostIds ?? [], guests: e?.guests ?? [],
    hostIds: doc().podcasts[startSeries]?.hostIds ?? [], often: often(startSeries),
    onChange: () => { state.peopleTouched = true; },
  });

  seriesSel.addEventListener('change', () => {
    drawSeasons();
    drawArt();
    const p = series();
    picker.setHosts(p?.hostIds ?? [], p ? often(p.id) : [], { replace: !state.peopleTouched });
    if (!p) newSeriesName.focus();
  });
  newSeriesName.addEventListener('input', () => drawArt());

  /* 4 · when it goes out */
  const date = h('input', { class: 'input input-sm', type: 'date', name: 'ep-date', value: e?.publishedAt && e.publishedAt > now ? e.publishedAt : e?.publishedAt ?? now });
  const whenNote = h('small', { class: 'muted pc-when' });
  const whenBox = h('div', { class: 'pc-when-pick', role: 'radiogroup', 'aria-label': t('listen.main.whenItGoesOut') });
  const live = e && stateOf(e) === 'live';
  const drawWhen = () => {
    const choices = [
      { id: 'now', label: live ? t('listen.main.published') : t('listen.main.publishNow'), blurb: live ? t('listen.main.outAlready') : t('listen.main.asSoonAsYouSave'), icon: 'globe' },
      { id: 'schedule', label: t('listen.main.schedule'), blurb: t('listen.main.onADayYouPick'), icon: 'calendar' },
      { id: 'draft', label: t('listen.main.saveAsDraft'), blurb: t('listen.main.onlyYourTeamSeesIt'), icon: 'pencil' },
    ];
    whenBox.replaceChildren(...choices.map((c) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(state.when === c.id), class: `pc-when-opt${state.when === c.id ? ' on' : ''}`, onclick: () => { state.when = c.id; if (c.id === 'schedule' && date.value <= now) date.value = ''; drawWhen(); if (c.id === 'schedule') date.focus(); } },
      icon(c.icon, 16), h('strong', {}, c.label), h('small', {}, c.blurb))));
    date.min = state.when === 'schedule' ? now : '';
    dateField.hidden = !(state.when === 'schedule' || (state.when === 'now' && live));
    dateLabel.textContent = state.when === 'schedule' ? t('listen.main.goesOutOn') : t('listen.main.publishedOn');
    whenNote.textContent = state.when === 'draft' ? t('listen.main.notOnTheStationOr')
      : state.when === 'schedule' ? (date.value > now ? t('listen.main.goesOutOnByItself', { date: short(date.value) }) : t('listen.main.pickADayAfterToday2'))
        : live ? t('listen.main.itStaysOutChangeThe') : t('listen.main.goesOutOnTheStation');
  };
  const dateLabel = h('span', {}, t('listen.main.goesOutOn'));
  const dateField = h('label', { class: 'pc-field pc-date-field' }, dateLabel, date);
  date.addEventListener('change', drawWhen);

  /* more details */
  const type = h('select', { class: 'select select-sm', name: 'ep-type' }, options(EPISODE_TYPES.map((tt) => ({ id: tt, label: tt === 'full' ? t('listen.main.fullEpisode') : tt[0].toUpperCase() + tt.slice(1) })), e?.type ?? 'full'));
  const explicit = h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', name: 'ep-explicit', checked: !!e?.explicit });
  const chapterList = h('div', { class: 'pc-chapter-edit' });
  const drawChapters = () => chapterList.replaceChildren(
    ...state.chapters.map((c, i) => h('div', { class: 'pc-chapter-row' },
      h('input', { class: 'input input-xs pc-at', value: toClock(c.at), 'aria-label': t('listen.main.startsAtMSs'), onchange: (ev) => { const tt = fromClock(ev.target.value); if (tt == null) { ev.target.value = toClock(c.at); return; } c.at = tt; } }),
      h('input', { class: 'input input-xs', value: c.title, placeholder: t('listen.main.chapterTitle'), 'aria-label': t('listen.main.chapterTitle'), oninput: (ev) => { c.title = ev.target.value; } }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('listen.main.removeChapter'), onclick: () => { state.chapters.splice(i, 1); drawChapters(); } }, icon('close', 13)))),
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => {
      const last = state.chapters.at(-1)?.at ?? -60;
      const playing = player.current === e?.id ? Math.floor(player.audio.currentTime) : null;
      state.chapters.push({ at: playing ?? last + 60, title: '' }); drawChapters(); chapterList.querySelector('.pc-chapter-row:last-of-type input:nth-child(2)')?.focus();
    } }, icon('plus', 13), player.current === e?.id ? t('listen.main.addAChapterHere') : t('listen.main.addAChapter')));
  drawChapters();
  const relatedBox = h('div', { class: 'pc-related' });
  const drawRelated = () => {
    const choices = relatedChoices().filter((x) => !state.related.includes(x.key));
    const groups = [...new Set(choices.map((x) => x.group))];
    relatedBox.replaceChildren(
      ...state.related.map((k) => { const x = relatedOf(k); return h('span', { class: 'pc-rel' }, icon(x.icon, 13), x.label, h('button', { type: 'button', 'aria-label': t('listen.main.remove2', { label: x.label }), onclick: () => { state.related = state.related.filter((y) => y !== k); drawRelated(); } }, '×')); }),
      choices.length > 0 && h('select', { class: 'select select-xs pc-rel-add', 'aria-label': t('listen.main.linkToSomethingInDashi'), onchange: (ev) => { if (ev.target.value) { state.related.push(ev.target.value); drawRelated(); } } },
        h('option', { value: '' }, t('listen.main.linkAMapOrReading')),
        groups.map((g) => h('optgroup', { label: g }, choices.filter((x) => x.group === g).map((x) => h('option', { value: x.key }, x.label))))));
  };
  drawRelated();
  const notes = h('textarea', { class: 'textarea textarea-sm', name: 'ep-notes', rows: 5, placeholder: t('listen.main.linksCreditsThanksBoldItalic') }, e?.notes ?? '');
  const transcript = h('textarea', { class: 'textarea textarea-sm', name: 'ep-transcript', rows: 4, placeholder: t('listen.main.pasteATranscriptBlankLines') }, e?.transcript ?? '');
  const extras = [e?.notes && 'notes', e?.chapters?.length && n(e.chapters.length, 'chapter'), e?.transcript && 'transcript', e?.related?.length && n(e.related.length, 'link')].filter(Boolean);

  const submit = h('button', { class: 'btn btn-sm btn-primary', type: 'button' }, e ? t('listen.main.saveChanges') : t('listen.main.addEpisode'));
  const label = () => (state.when === 'draft' ? (e ? t('listen.main.saveChanges') : t('listen.main.saveDraft')) : state.when === 'schedule' ? (e ? t('listen.main.saveChanges') : t('listen.main.scheduleIt')) : e ? t('listen.main.saveChanges') : t('listen.main.publishEpisode'));
  const syncSubmit = () => { submit.textContent = label(); };
  whenBox.addEventListener('click', syncSubmit);

  const save = async (ev) => {
    ev?.preventDefault();
    const file = state.file;
    if (!e && !file) { uiAlert(t('listen.main.chooseAnMp3OrWav3')); return; }
    if (file && file.size > maxUploadMb() * 1048576) { uiAlert(t('listen.main.audioFilesCanBeUp', { maxUploadMb: maxUploadMb() })); return; }
    if (!title.value.trim()) { title.focus(); title.reportValidity?.(); return; }
    if (!series() && !newSeriesName.value.trim()) { uiAlert(t('listen.main.nameTheNewSeriesOr')); newSeriesName.focus(); return; }
    if (state.when === 'schedule' && !(date.value > now)) { uiAlert(t('listen.main.pickADayAfterToday')); date.focus(); return; }
    submit.disabled = true;
    submit.textContent = file ? t('listen.main.uploading') : t('listen.main.saving');
    const ops = [];
    let p = series();
    if (!p) { const op = seriesOp(newSeriesName.value); ops.push(op); p = { id: op.id, seasons: op.data.seasons }; }
    const seasons = Object.values(p.seasons ?? {}).map((s) => s.number).sort((a, b) => a - b);
    const lastSeason = seasons.at(-1) ?? 1;
    const seasonNo = seasonSel.value === 'new' ? lastSeason + 1 : +seasonSel.value || 1;
    if (seasonSel.value === 'new') ops.push(col.update('podcasts', p.id, { seasons: { ...p.seasons, [seasonNo]: { number: seasonNo, title: t('listen.main.season4', { seasonNo }), description: '' } } }));
    let audio = e?.audio;
    if (file) {
      try {
        audio = { mediaId: await putMedia(file, { onProgress: (f) => { submit.textContent = t('listen.main.uploading2', { floor: Math.floor(f * 100) }); } }), duration: await audioDuration(file), mimetype: file.type || (/\.wav$/i.test(file.name) ? 'audio/wav' : 'audio/mpeg'), size: file.size, name: file.name };
      } catch (err) {
        uiAlert(err.message);
        submit.disabled = false;
        syncSubmit();
        return;
      }
      if (e?.audio?.mediaId) deleteMedia(e.audio.mediaId);
    }
    const day = state.when === 'schedule' || (state.when === 'now' && live) ? date.value || now : state.when === 'draft' ? (e?.publishedAt ?? now) : now;
    const status = state.when === 'draft' ? 'draft' : day > now ? 'scheduled' : 'published';
    const kind = type.value;
    const number = e && e.podcastId === p.id && e.season === seasonNo && e.type === kind ? e.number : kind === 'full' ? nextNumber(doc(), p.id, seasonNo) : 0;
    const who = picker.value();
    const fields = {
      podcastId: p.id, season: seasonNo, number, type: kind, title: title.value.trim(), slug: slugify(title.value), description: description.value.trim(),
      notes: notes.value, transcript: transcript.value.trim(), status, publishedAt: day, audio, personIds: who.ids, guests: who.guests,
      cover: state.cover, explicit: explicit.checked,
      chapters: state.chapters.filter((c) => c.title.trim()).map((c) => ({ at: c.at, title: c.title.trim() })).sort((a, b) => a.at - b.at),
      tags: [...new Set(tags.value.split(',').map((tt) => tt.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))],
      related: state.related,
    };
    let id = e?.id;
    if (e) ops.push(col.update('episodes', e.id, fields));
    else { const add = col.add('episodes', fields); id = add.id; ops.push(add); }
    store.apply(ops.length > 1 ? col.batch(ops) : ops[0]);
    go(`${base}/${id}`);
  };
  submit.addEventListener('click', save);

  drawSeasons();
  drawArt();
  if (dropped) take(dropped);

  const form = h('form', { class: 'pc-form', onsubmit: save },
    step(1, t('listen.main.theAudio'), drop),
    step(2, t('listen.main.whatItIs'),
      h('div', { class: 'pc-pair pc-series-pick' }, h('div', { class: 'pc-field' }, h('span', {}, t('listen.main.series')), h('div', { class: 'pc-series-row' }, seriesArt, seriesSel)), field(t('listen.main.season'), seasonSel)),
      newSeriesField,
      field(t('listen.format.title'), title),
      field(t('listen.main.summary'), description),
      h('div', { class: 'pc-pair' }, h('div', { class: 'pc-field' }, h('span', {}, t('listen.main.art')), artBox), field(t('listen.main.tags'), h('div', {}, tags, tagIdeas), t('listen.main.separateThemWithCommas')))),
    step(3, t('listen.main.whoIsInIt'), picker.el, h('small', { class: 'muted' }, t('listen.main.staffAndGuestsAreNamed'))),
    step(4, t('listen.main.whenItGoesOut'), whenBox, dateField, whenNote),
    h('details', { class: 'pc-more', open: false },
      h('summary', {}, h('span', {}, t('listen.main.moreDetails')), h('small', { class: 'muted' }, extras.length ? extras.join(', ') : t('listen.main.episodeNotesChaptersTranscriptType')), icon('chevronDown', 14)),
      h('div', { class: 'pc-more-body' },
        field(t('listen.main.episodeNotes'), notes, t('listen.main.shownUnderTheEpisodeOn')),
        h('div', { class: 'pc-field' }, h('span', {}, t('listen.main.chapters')), chapterList),
        field(t('listen.main.transcript'), transcript),
        h('div', { class: 'pc-pair' }, field(t('listen.main.type'), type), h('div', { class: 'pc-field' }, h('span', {}, t('listen.main.content')), h('label', { class: 'pc-check' }, explicit, t('listen.main.explicit')))),
        h('div', { class: 'pc-field' }, h('span', {}, t('listen.main.relatedInDashiTeamOnly')), relatedBox))));
  drawWhen();
  syncSubmit();

  const out = { el: form, actions: null, cancel: null };
  out.actions = [submit, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => out.cancel?.() }, t('listen.main.cancel'))];
  return out;
}

/* ------------------------------------------------------------------ series settings, in its tray */
function SeriesSettings(p) {
  const update = (patch) => store.apply(col.update('podcasts', p.id, patch));
  const eps = episodesOf(doc(), p.id);
  const setSeason = (num, patch) => update({ seasons: { ...p.seasons, [num]: { ...p.seasons[num], ...patch } } });
  const addSeason = () => { const num = (seasonsOf(doc(), p.id).at(-1)?.number ?? 0) + 1; update({ seasons: { ...p.seasons, [num]: { number: num, title: t('listen.main.season5', { num }), description: '' } } }); };
  const removeSeason = (num) => { const { [num]: _, ...rest } = p.seasons; update({ seasons: rest }); };
  const hosts = p.hostIds.map((id) => org.staff[id]).filter(Boolean);
  const others = staffList(org).filter((x) => !p.hostIds.includes(x.id));
  const field = (label, control, hint) => h('label', { class: 'pc-field' }, h('span', {}, label), control, hint && h('small', { class: 'muted' }, hint));
  const text = (name, value, onchange, extra = {}) => h('input', { class: 'input input-sm', name, value: value ?? '', onchange: (ev) => onchange(ev.target.value), ...extra });

  return h('div', { class: 'pc-settings' },
    h('section', { class: 'pc-set' },
      h('h3', {}, t('listen.main.coverArt')),
      h('div', { class: 'pc-art-row' },
        CoverUpload(p, 132, (cover) => update({ cover }), t('listen.main.seriesCoverArt')),
        h('div', { class: 'pc-art-side' },
          h('p', { class: 'muted small' }, p.cover ? t('listen.main.yourUploadedArtSquareImages') : t('listen.main.generatedArtANatureScene')),
          p.cover && h('button', { class: 'btn btn-xs', onclick: () => update({ cover: null }) }, t('listen.main.useGeneratedArtInstead')),
          h('span', { class: 'pc-field-label' }, t('listen.main.seriesColour')),
          h('div', { class: 'pc-swatches', role: 'radiogroup', 'aria-label': t('listen.main.seriesColour') },
            Object.entries(stationColours()).filter(([k]) => TONE_ROLES.includes(k)).map(([k, c]) => {
              const v = `${THEME_TONE}${k}`;
              return h('button', { class: `pc-swatch pc-swatch-theme${p.accent === v ? ' on' : ''}`, style: `--c:${c}`, role: 'radio', 'aria-checked': String(p.accent === v), 'aria-label': t('listen.main.theStationsColourFollowsThe', { k }), title: t('listen.main.theStationsColourChangesWhen', { k }), onclick: () => update({ accent: v }) });
            }),
            h('span', { class: 'pc-swatch-gap', 'aria-hidden': 'true' }),
            COVER_TONES.map((c) => h('button', { class: `pc-swatch${(p.accent ?? '') === c ? ' on' : ''}`, style: `--c:${c}`, role: 'radio', 'aria-checked': String(p.accent === c), 'aria-label': c, onclick: () => update({ accent: c }) }))),
          h('p', { class: 'muted small' }, t('listen.main.theFirstColoursAreThe'))))),
    h('section', { class: 'pc-set' },
      h('h3', {}, t('listen.main.aboutTheSeries')),
      field(t('listen.format.name'), text('show-title', p.title, (v) => update({ title: v }))),
      field(t('listen.main.description'), h('textarea', { class: 'textarea textarea-sm', name: 'show-description', rows: 3, onchange: (ev) => update({ description: ev.target.value }) }, p.description)),
      h('div', { class: 'pc-pair' },
        field(t('listen.main.handle'), text('show-handle', p.handle, (v) => update({ handle: slugify(v).replace(/-/g, '') })), t('listen.main.itsAddressHandle')),
        field(t('listen.main.category'), h('select', { class: 'select select-sm', name: 'show-category', onchange: (ev) => update({ category: ev.target.value }) }, options(CATEGORIES.map((c) => ({ id: c, label: c })), p.category)))),
      h('div', { class: 'pc-pair' },
        field(t('listen.main.episodeOrder'), h('select', { class: 'select select-sm', name: 'show-type', onchange: (ev) => update({ type: ev.target.value }) }, options([{ id: 'episodic', label: t('listen.main.episodicNewestFirst') }, { id: 'serial', label: t('listen.main.serialInOrder') }], p.type))),
        field(t('listen.main.language'), text('show-language', p.language, (v) => update({ language: v.trim() || 'en' })))),
      h('div', { class: 'pc-checks' },
        h('label', { class: 'pc-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm toggle-primary', name: 'show-featured', checked: p.featured, onchange: (ev) => update({ featured: ev.target.checked }) }), t('listen.main.featuredOnTheStation')),
        h('label', { class: 'pc-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', name: 'show-explicit', checked: !!p.explicit, onchange: (ev) => update({ explicit: ev.target.checked }) }), t('listen.main.explicitContent')))),
    h('section', { class: 'pc-set' },
      h('h3', {}, t('listen.main.hosts')),
      h('div', { class: 'host-picker' },
        hosts.length ? hosts.map((s) => h('span', { class: 'host-chip' }, Avatar(s, 24), h('span', {}, s.name, s.title && h('small', {}, s.title)),
          h('button', { class: 'icon-button', 'aria-label': t('listen.main.removeAsHost', { name: s.name }), onclick: () => update({ hostIds: p.hostIds.filter((id) => id !== s.id) }) }, '×')))
          : h('span', { class: 'muted' }, t('listen.main.noHostsYet')),
        others.length > 0 && h('select', { class: 'select select-sm host-add', name: 'show-add-host', 'aria-label': t('listen.main.addAHost'), onchange: (ev) => { if (ev.target.value) update({ hostIds: [...p.hostIds, ev.target.value] }); } },
          h('option', { value: '' }, t('listen.main.addAHost2')), options(others.map((x) => ({ id: x.id, label: x.name }))))),
      h('p', { class: 'muted small' }, t('listen.main.hostsAreSuggestedForEach'))),
    SeasonsPanel(p, eps, { setSeason, addSeason, removeSeason }),
    h('section', { class: 'pc-set' },
      h('h3', {}, t('listen.main.wherePeopleCanListen')),
      h('p', { class: 'muted small' }, t('listen.main.pasteTheSeriesAddressOn')),
      ['apple', 'spotify', 'youtube', 'website'].map((k) => field({ apple: t('listen.main.applePodcasts'), spotify: t('listen.main.spotify'), youtube: 'YouTube', website: t('listen.main.website') }[k],
        text(`show-link-${k}`, p.links?.[k], (v) => update({ links: { ...p.links, [k]: v.trim() } }), { type: 'url', placeholder: 'https://…' }))),
      h('div', { class: 'pc-rss-row' }, h('button', { class: 'btn btn-sm', onclick: () => showRss(p) }, icon('rss', 14), t('listen.main.seeTheRssFeed')))),
    h('section', { class: 'pc-set pc-danger' },
      h('button', { class: 'btn btn-sm btn-ghost text-error', onclick: async () => {
        if (!await uiConfirm(t('listen.main.deleteTheSeriesAndIts', { title: p.title, n: n(eps.length, 'episode') }), { danger: true, ok: t('listen.main.deleteSeries') })) return;
        location.hash = 'episodes';
        store.apply(col.batch([...eps.map((e) => col.remove('episodes', e.id)), col.remove('podcasts', p.id)]));
        for (const e of eps) if (e.audio?.mediaId) deleteMedia(e.audio.mediaId);
      } }, icon('trash', 14), t('listen.main.deleteThisSeries'))));
}

/**
 * A series' seasons, side by side as cards, newest last like a shelf: each
 * with its number, name and blurb (typed in place), its episodes' art, how
 * many are out and when it ran, and a way to its episodes. The newest is
 * marked current; a season with no episodes can be removed; the dashed card
 * at the end starts the next one.
 */
function SeasonsPanel(p, eps, { setSeason, addSeason, removeSeason }) {
  const seasons = seasonsOf(doc(), p.id);
  const next = (seasons.at(-1)?.number ?? 0) + 1;
  const span = (list) => {
    const dates = list.map((e) => e.publishedAt).filter(Boolean).sort();
    if (!dates.length) return null;
    const a = monthYear(dates[0]), b = monthYear(dates.at(-1));
    return a === b ? a : `${a} to ${b}`;
  };
  return h('section', { class: 'pc-set card pc-seasons' },
    h('div', { class: 'pc-seasons-head' },
      h('div', {}, h('h3', {}, t('listen.main.seasons')), h('p', { class: 'muted small' }, t('listen.main.groupEpisodesIntoRunsListeners')))),
    h('ol', { class: 'pc-season-shelf' },
      seasons.map((x, k) => {
        const list = eps.filter((e) => e.season === x.number).sort((a, b) => a.number - b.number);
        const live = list.filter((e) => stateOf(e) === 'live').length;
        const current = k === seasons.length - 1;
        return h('li', { class: `pc-season-card${current ? ' current' : ''}` },
          h('div', { class: 'pc-season-card-top' },
            h('span', { class: 'pc-season-big', 'aria-hidden': 'true' }, String(x.number)),
            h('div', { class: 'pc-season-card-meta' },
              h('span', { class: 'pc-season-kicker' }, t('listen.main.season2', { number: x.number }), current && h('span', { class: 'pc-season-now' }, t('listen.main.current'))),
              h('small', { class: 'muted' }, [list.length ? `${n(list.length, 'episode')}${live < list.length ? `, ${t('listen.main.nOut', { n: live })}` : ''}` : t('listen.main.noEpisodesYet'), span(list)].filter(Boolean).join(' · '))),
            !list.length && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('listen.main.removeSeason', { number: x.number }), title: t('listen.main.removeThisSeasonItHas'), onclick: async () => { if (await uiConfirm(t('listen.main.removeSeason2', { number: x.number }))) removeSeason(x.number); } }, icon('trash', 13))),
          h('input', { class: 'pc-season-name', name: `season-${x.number}-title`, value: x.title, placeholder: t('listen.main.season2', { number: x.number }), 'aria-label': t('listen.main.seasonName', { number: x.number }), onchange: (ev) => setSeason(x.number, { title: ev.target.value.trim() || t('listen.main.season2', { number: x.number }) }) }),
          h('textarea', { class: 'pc-season-desc', name: `season-${x.number}-desc`, rows: 2, placeholder: t('listen.main.whatThisSeasonIsAbout'), 'aria-label': t('listen.main.seasonDescription', { number: x.number }), onchange: (ev) => setSeason(x.number, { description: ev.target.value }) }, x.description ?? ''),
          h('div', { class: 'pc-season-art' }, list.length
            ? [...list.slice(0, 5).map((e) => h('span', { title: e.title }, EpisodeArt(e, p, 34))), list.length > 5 && h('span', { class: 'pc-season-more' }, `+${list.length - 5}`)]
            : h('span', { class: 'muted small' }, t('listen.main.newEpisodesCanGoIn'))),
          list.length > 0 && h('a', { class: 'pc-season-link', href: `#series/${p.id}`, onclick: () => { filter.season = x.number; } }, t('listen.main.seeItsEpisodes'), icon('chevronRight', 13)));
      }),
      h('li', {}, h('button', { class: 'pc-season-card pc-season-add', onclick: addSeason }, icon('plus', 22), h('strong', {}, t('listen.main.startSeason', { next })), h('small', { class: 'muted' }, t('listen.main.forANewRunOf'))))));
}
const monthYear = (d) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(locale(), { month: 'short', year: 'numeric', timeZone: 'UTC' });

function showRss(p) {
  const xml = podcastRss(doc(), p.id, { baseUrl: org.contact.website || 'https://example.org', today: now });
  const dialog = h('dialog', { class: 'modal' },
    h('div', { class: 'modal-box rss-box' },
      h('h3', {}, t('listen.main.rssFeedFor', { title: p.title })),
      h('p', { class: 'muted' }, t('listen.main.podcastAppsSubscribeToThis')),
      h('pre', {}, xml),
      h('div', { class: 'modal-action' },
        h('button', { class: 'btn btn-sm', onclick: () => navigator.clipboard?.writeText(xml) }, t('listen.main.copy')),
        h('a', { class: 'btn btn-sm', href: URL.createObjectURL(new Blob([xml], { type: 'application/rss+xml' })), download: `${p.handle}.xml` }, t('listen.main.download')),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => dialog.close() }, t('listen.main.close')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('listen.main.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

store.addEventListener('change', render);
window.addEventListener('hashchange', () => { if (panel.dataset.base !== route().base) filter.season = 'all'; render(); });
render();
window.podcasts = { store, player };
