import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { PhotoRow } from '../ui/PhotoRow.js';
import { photoMasthead } from '../platform/photos.js';
import { Shell } from '../ui/Shell.js';
import { SideNav, swapSide, reachable } from '../ui/SideNav.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { autosaveDoc, loadDoc, saveDoc } from '../platform/storage.js';
import { loadOrg, loadStrategy, loadData, loadDashboards, loadPodcasts, loadPages, loadPlanDocs, loadLibrary, loadSocial } from '../platform/docs.js';
import { svg } from '../core/svg.js';
import { criticalOn, onSiteFor, migrateCritical, DOC as CRITICAL_DOC } from '../platform/criticalMedia.js';
import { siteDesign, TEMPLATES, COLLECTIONS, templateById, templateLook, MASTHEADS, MASTHEAD_HEIGHTS, SITE_FONTS, HEADERS } from '../platform/siteDesign.js';
import { mastheadSvg } from '../site/mastheads.js';
import { DevicePreview, DeviceToggle, PhoneShell, deviceMode } from '../ui/DevicePreview.js';
import { setCrumbs } from '../ui/crumbs.js';
import { isLivePlan } from '../platform/plandocs.js';
import { applyTheme, shapeById, SHAPES, themeLabel } from '../platform/themes.js';
import { PaletteBuilder } from '../ui/PaletteBuilder.js';
import { brandPalette } from '../platform/palettes.js';

import { PAGE_KINDS, uniqueSlug, isLive, embedsIn, siteContent } from '../platform/pages.js';
import { published } from '../platform/podcasts.js';
import { pluginOn, staffList } from '../platform/org.js';
import { currentUser } from '../platform/session.js';
import { DashboardView } from '../charts/DashboardView.js';
import { CalculatorView } from '../charts/CalculatorView.js';
import { StoryView } from '../charts/StoryView.js';
import { Markdown } from '../ui/markdown.js';
import { publicPlace, layersFor, migratePlace } from '../place/model.js';
import { PublicMap } from '../site/publicMap.js';
import { FormView } from '../site/feedbackForm.js';
import { readImage } from '../ui/images.js';
import { EpisodeCard, ShowCard, Player } from '../site/station.js';
import { today, short } from '../strategy/dates.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { uiAlert, uiConfirm, uiPrompt, uiPanel } from '../ui/dialog.js';
import { linkTo } from '../plugins.js';
import { resourcesAdmin } from './resources.js';
import { MapAdmin, mapPages } from './mapAdmin.js';
import { t } from '../i18n/index.js';

/**
 * Web (formerly the Public Portal, Web views, and before that Sites & Pages): one
 * way in to everything the org shows outside, and to its members-only
 * portals (the board's). The overview opens on a map of the org's web
 * properties (each site, and what is live or still in design on it,
 * every piece a link to where it is made), walks through getting the
 * public side working, then shows each site as visitors meet it, with its
 * look. Pages and news articles are written here too.
 *
 *   #sites        the overview: the properties map, steps, then every site
 *   #look         the look of every public site: colour palette and shapes
 *   #site/<id>    one site: its preview, settings, hero and type
 *   #map          the public Place map: where it shows, a map page, the code for another site (HubSpot)
 *   #<page id>    edit a page or article, with a live preview
 *
 * Bodies are light markdown with shortcodes for live embeds
 * ([[dashboard:id]], [[episode:id]], [[show:id]]); see platform/pages.js.
 */
const org = loadOrg();
const store = new Store(loadPages(), applyCollectionOp);
autosaveDoc('pages', store, 250);
Shell(document.querySelector('#shell'), { current: 'pages', org });
// Other plugins' content, for embeds and the site overview.
const docs = { org, strategy: loadStrategy(), data: loadData(), dashboards: loadDashboards(), podcasts: loadPodcasts(), plandocs: loadPlanDocs(), library: loadLibrary(), critical: migrateCritical(loadDoc(CRITICAL_DOC)) };

// The shared Place map, for [[map:…]] embeds (read when a page needs it).
const placeDoc = () => migratePlace(loadDoc('place'));

const app = document.querySelector('#app');
app.classList.add('palette', 'sites-app', 'frame');
let side = h('nav');
const main = h('section', { class: 'palette-main' });
const player = Player(() => docs.podcasts);
player.el.classList.add('admin-player');
app.replaceChildren(side, main, player.el);

const now = today();
const route = () => decodeURIComponent(location.hash.slice(1)) || 'sites';
const doc = () => store.doc;
const siteUrl = (siteId, extra = {}) => `site.html?${new URLSearchParams({ site: siteId, ...extra })}`;
const ctx = { doc: docs.podcasts, org, today: now, player, link: () => '#' };
// Resources (Web): themed toolboxes of cards, for the public site and the board portal (src/sites/resources.js).
const res = resourcesAdmin({ org, docs, pagesDoc: () => store.doc, placeDoc, today: now, siteUrl, rerender: () => render() });
const liveEpisodes = () => Object.values(docs.podcasts.episodes).filter((e) => published(e, now)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

/** The Data Workbench's tools, as the Portal's side list shows them (src/palette/main.js has the tools themselves). */
const DATA_TOOLS = [
  { id: 'dashboards', name: t('web.main.dashboards'), sub: t('web.main.privateAndPublic'), icon: 'chart' },
  { id: 'data', name: t('web.main.programData'), sub: t('web.main.theNumbersBehindThem'), icon: 'timeline' },
  { id: 'stories', name: t('web.main.dataStories'), sub: t('web.main.wordsChartsAndVoices'), icon: 'story' },
  { id: 'impact', name: t('web.main.impactCalculator'), sub: t('web.main.whatAGiftMakesPossible'), icon: 'gift' },
  { id: 'postcards', name: t('web.main.dataPostcards'), sub: t('web.main.oneNumberBeautifully'), icon: 'media' },
  { id: 'feedback', name: t('web.main.feedbackForms'), sub: t('web.main.askWhatReadersThink'), icon: 'chats' },
  { id: 'reports', name: t('web.main.funderReports'), sub: t('web.main.aFirstDraftFromYour'), icon: 'handshake' },
];

const socialHref = (route) => linkTo('social', route);
// Read only for people who may open the integrator.
const socialDoc = socialHref('') ? loadSocial() : null;
const socialCount = (status) => Object.values(socialDoc?.posts ?? {}).filter((p) => p.status === status).length;
const socialChannels = () => Object.values(socialDoc?.channels ?? {}).filter((c) => c.connected).length;

function renderSide() {
  const r = route();
  const list = (kind) => Object.values(doc().pages).filter((p) => p.kind === kind)
    .sort((a, b) => (kind === 'article' ? b.publishedAt.localeCompare(a.publishedAt) : (a.siteId ?? '').localeCompare(b.siteId ?? '') || a.order - b.order));
  const byVis = (v) => Object.values(org.sites).filter((x) => (v === 'private' ? x.visibility === 'private' : x.visibility !== 'private'));
  side = swapSide(side, SideNav({ label: t('web.main.web'), sections: [
    { title: t('web.main.web'), items: [
      { label: t('web.main.overview'), sub: t('web.main.everySiteAndWhatIs'), icon: 'home', href: '#sites', on: r === 'sites' },
      { label: t('web.main.lookAndFeel'), sub: org.theme?.palette ? t('web.main.coloursShape', { colours: themeLabel(org.theme), shape: shapeById[org.theme.shape]?.label?.toLowerCase() ?? t('web.main.rounded') }) : t('web.main.coloursAndShapes'), icon: 'palette', href: '#look', on: r === 'look' || r.startsWith('look/') },
      pluginOn(org, 'place') && { label: t('web.map.title'), sub: placeDoc().publicMap ? t('web.map.navOn', { n: mapPages(doc().pages).length }) : t('web.map.isOff'), icon: 'mapTrifold', href: '#map', on: r === 'map' },
    ].filter(Boolean) },
    // The Social Media Integrator (a sub-plugin of Web) gets its own place here, for the people who may open it.
    socialHref('') && { title: t('web.main.socialMedia'), items: [
      { label: t('web.social.create'), sub: t('web.social.createSub'), icon: 'plus', href: socialHref('#compose') },
      { label: t('web.social.queue'), sub: t('web.social.queueSub', { drafts: socialCount('draft'), scheduled: socialCount('scheduled') }), icon: 'calendar', href: socialHref('#queue') },
      { label: t('web.social.posted'), sub: t('web.social.postedSub', { n: socialCount('posted') }), icon: 'share', href: socialHref('#posted') },
      { label: t('web.social.channels'), sub: socialChannels() ? t('web.social.channelsSub', { n: socialChannels() }) : t('web.social.channelsNone'), icon: 'plug', href: socialHref('#channels') },
    ] },
    // The Data Workbench lives here now (a sub-plugin of the Portal): every data tool, one click away.
    { title: t('web.main.data'), items: DATA_TOOLS.map((tt) => ({ label: tt.name, sub: tt.sub, icon: tt.icon, href: linkTo('palette', `#${tt.id}`) })) },
    // Alpha 0.3: one CMS section for everything written and published here.
    // (The "From other plugins" links are gone: the plan and the station are made in their own plugins.)
    { title: t('web.main.cms'), items: [
      { label: t('web.main.pages'), sub: `${t('web.count.pages', { n: list('page').length })} · ${t('web.count.live', { n: list('page').filter((p) => isLive(p, now)).length })}`, icon: 'doc', href: '#cms/pages', on: r === 'cms/pages' || doc().pages[r]?.kind === 'page' },
      { label: t('web.main.newsArticles'), sub: `${t('web.count.articles', { n: list('article').length })} · ${t('web.count.live', { n: list('article').filter((p) => isLive(p, now)).length })}`, icon: 'news', href: '#cms/news', on: r === 'cms/news' || doc().pages[r]?.kind === 'article' },
      { label: t('web.main.newPage'), sub: t('web.main.inASitesMenu'), icon: 'plus', onclick: () => newPage('page') },
      { label: t('web.main.newArticle'), sub: t('web.main.datedNewsWithACover'), icon: 'plus', onclick: () => newPage('article') },
      { label: t('web.main.resources'), sub: `${t('web.count.toolboxes', { n: res.count() })} · ${t('web.count.live', { n: res.live() })}`, icon: 'package', href: '#res', on: r === 'res' || r.startsWith('res/') },
      { label: t('web.main.sites'), sub: `${t('web.count.public', { n: byVis('public').length })}${byVis('private').length ? ` · ${t('web.count.membersOnly', { n: byVis('private').length })}` : ''}`, icon: 'globe', href: '#cms/sites', on: r === 'cms/sites' || r.startsWith('site/') },
    ] },
  ].filter(Boolean) }));
}

/** What a site opens on (alpha 0.3): its default home, the podcast station, or one of its pages. */
function homeLabel(site) {
  const k = site.home?.kind ?? 'default';
  if (k === 'station') return t('web.main.thePodcastStation');
  if (k === 'page') return Object.values(doc().pages).find((p) => p.siteId === site.id && p.slug === site.home.slug)?.title ?? t('web.main.aPage');
  return t('web.main.dashiHome');
}
function HomeChooser(site, save) {
  const hasStation = pluginOn(org, 'podcasts') && docs.podcasts.station?.siteId === site.id;
  const pagesHere = Object.values(doc().pages).filter((p) => p.siteId === site.id && p.kind === 'page');
  const value = site.home?.kind === 'page' ? `page:${site.home.slug}` : site.home?.kind === 'station' && hasStation ? 'station' : 'default';
  const opts = [
    { id: 'default', label: t('web.main.dashiHomeDashboardsNewsEpisodes') },
    hasStation && { id: 'station', label: t('web.main.thePodcastStation2', { value: docs.podcasts.station.name || 'station' }) },
    ...pagesHere.map((p) => ({ id: `page:${p.slug}`, label: t('web.main.pageNamed', { title: p.title }) })),
  ].filter(Boolean);
  return h('label', { class: 'fieldset site-home-pick' }, h('span', { class: 'fieldset-legend' }, t('web.main.homepage')),
    h('select', { class: 'select select-sm w-full', name: 'site-home', onchange: (e) => {
      const v = e.target.value;
      save({ home: v === 'default' ? { kind: 'default' } : v === 'station' ? { kind: 'station' } : { kind: 'page', slug: v.slice(5) } });
    } }, options(opts, value)),
    h('span', { class: 'label muted small' }, hasStation ? t('web.main.aStationOnlyClientCan') : t('web.main.putThePodcastStationOn')));
}

/** The CMS lists (alpha 0.3): every page, or every news article, in one calm table. */
function CmsList(kind) {
  const article = kind === 'article';
  const rows = Object.values(doc().pages).filter((p) => p.kind === kind)
    .sort((a, b) => (article ? (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') : (a.siteId ?? '').localeCompare(b.siteId ?? '') || a.order - b.order));
  setCrumbs([]);
  const state = (p) => (isLive(p, now) ? ['live', t('web.main.published')] : p.status === 'draft' ? ['draft', t('web.main.draft')] : ['published', t('web.main.scheduled')]);
  return h('div', { class: 'cms' },
    h('header', { class: 'cms-head' },
      h('div', {}, h('h2', {}, article ? t('web.main.newsArticles') : t('web.main.pages')), h('p', { class: 'muted' }, article ? t('web.main.datedNewsForYourSites') : t('web.main.thePagesInYourSites'))),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => newPage(kind) }, icon('plus', 15), article ? t('web.main.newArticle') : t('web.main.newPage'))),
    rows.length ? h('table', { class: 'table cms-table' },
      h('thead', {}, h('tr', {}, h('th', {}, t('web.main.title')), h('th', {}, t('web.main.site')), h('th', {}, article ? t('web.main.date') : t('web.main.menu')), h('th', {}, t('web.main.status')), h('th', { class: 'cms-open-col' }, h('span', { class: 'sr-only' }, t('web.main.open'))))),
      h('tbody', {}, rows.map((p) => {
        const [cls, label] = state(p);
        return h('tr', { tabindex: 0, onclick: () => { location.hash = p.id; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = p.id; } },
          h('td', {}, h('a', { href: `#${p.id}`, class: 'cms-title' }, p.title || t('web.main.untitled')), p.summary && h('small', { class: 'muted cms-sum' }, p.summary)),
          h('td', {}, org.sites[p.siteId]?.name ?? t('web.main.noSite')),
          h('td', {}, article ? (p.publishedAt ? short(p.publishedAt) : '–') : p.inNav ? t('web.main.inTheMenu') : t('web.main.notInTheMenu')),
          h('td', {}, h('span', { class: 'cms-status' }, h('span', { class: `status-dot ${cls}` }), label)),
          // Open it to write, or see it on its site (a draft shows as a preview to people signed in).
          h('td', { class: 'cms-open' },
            h('a', { class: 'btn btn-xs', href: `#${p.id}`, onclick: (e) => e.stopPropagation() }, icon('pencil', 13), t('web.main.edit')),
            p.siteId && h('a', { class: 'btn btn-xs btn-ghost', href: siteUrl(p.siteId, { page: p.slug }), target: '_blank', rel: 'noopener', title: t('web.main.openItOnItsSite'), onclick: (e) => e.stopPropagation() }, icon('export', 13), t('web.main.view'))));
      })))
      : h('p', { class: 'empty' }, article ? t('web.main.noNewsArticlesYet') : t('web.main.noPagesYet')));
}

/** Every site, public and members only, with what is live on each. */
function CmsSites() {
  setCrumbs([]);
  const sites = Object.values(org.sites);
  const vis = (x) => (x.visibility === 'private' ? t('web.main.membersOnly') : x.visibility === 'unlisted' ? t('web.main.unlisted') : t('web.main.public'));
  return h('div', { class: 'cms' },
    h('header', { class: 'cms-head' },
      h('div', {}, h('h2', {}, t('web.main.sites')), h('p', { class: 'muted' }, t('web.main.yourPublicSitesAndMembers'))),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: newSite }, icon('plus', 15), t('web.main.newSite'))),
    h('table', { class: 'table cms-table' },
      h('thead', {}, h('tr', {}, h('th', {}, t('web.main.site')), h('th', {}, t('web.main.whoSeesIt')), h('th', {}, t('web.main.homepage')), h('th', {}, t('web.main.live')))),
      h('tbody', {}, sites.map((x) => h('tr', { tabindex: 0, onclick: () => { location.hash = `site/${x.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `site/${x.id}`; } },
        h('td', {}, h('a', { href: `#site/${x.id}`, class: 'cms-title' }, icon(x.visibility === 'private' ? 'lock' : 'globe', 15), x.name)),
        h('td', {}, vis(x)),
        h('td', {}, homeLabel(x)),
        h('td', {}, t('web.main.live2', { n: propertiesOf(x).filter((q) => q.live).length })))))));
}

async function newSite() {
  const name = await uiPrompt(t('web.main.nameTheNewSiteYou'), t('web.main.newSite'));
  if (!name?.trim()) return;
  const id = `site-${Math.random().toString(36).slice(2, 8)}`;
  org.sites[id] = { id, name: name.trim(), url: '', visibility: 'unlisted', shows: '', look: { template: 'harbour' } };
  saveDoc('org', org);
  location.hash = `site/${id}`;
}

function render() {
  renderSide();
  const r = route();
  const p = doc().pages[r];
  const site = r.startsWith('site/') && org.sites[r.slice(5)];
  const rp = res.page(r);
  if (r === 'map' && pluginOn(org, 'place')) { setCrumbs([]); main.replaceChildren(MapAdmin({ org, place: placeDoc(), pages: doc().pages, siteUrl, newMapPage })); return; }
  main.replaceChildren(rp ?? (p ? Editor(p) : site ? SitePage(site) : r === 'look' || r.startsWith('look/') ? Look(r.slice(5)) : r === 'cms/pages' ? CmsList('page') : r === 'cms/news' ? CmsList('article') : r === 'cms/sites' ? CmsSites() : Sites()));
}

/** A page on a site that shows the whole public map, in the site's menu (Web → Map). */
function newMapPage(siteId) {
  const title = t('web.map.pageTitle');
  const op = store.apply(col.add('pages', {
    kind: 'page', title, slug: uniqueSlug(doc(), title, siteId), summary: '', body: '[[map:place]]', cover: null, siteId,
    status: 'draft', publishedAt: now, authorId: currentUser(org)?.id ?? null, inNav: true,
    order: Object.values(doc().pages).filter((x) => x.kind === 'page' && x.siteId === siteId).length,
  }));
  location.hash = op.id;
}

function newPage(kind, forSite = null) {
  const siteId = forSite ?? Object.values(org.sites).find((s) => s.visibility === 'public')?.id ?? Object.keys(org.sites)[0] ?? null;
  const title = kind === 'article' ? t('web.main.untitledArticle') : t('web.main.untitledPage');
  const op = store.apply(col.add('pages', {
    kind, title, slug: uniqueSlug(doc(), title, siteId), summary: '', body: '', cover: null, siteId,
    status: 'draft', publishedAt: now, authorId: currentUser(org)?.id ?? null, inNav: kind === 'page',
    order: Object.values(doc().pages).filter((x) => x.kind === 'page' && x.siteId === siteId).length,
  }));
  location.hash = op.id;
}

function Sites() {
  const sites = Object.values(org.sites);
  const publicSites = sites.filter((s) => s.visibility === 'public');
  const pages = Object.values(doc().pages);
  const dashes = Object.values(docs.dashboards.dashboards);
  const plans = Object.values(docs.plandocs.docs);
  const hasPods = pluginOn(org, 'podcasts');
  const station = hasPods && org.sites[docs.podcasts.station.siteId];

  // Getting the public side working, step by step.
  const steps = [
    { done: publicSites.length > 0 && !!org.theme?.palette, title: t('web.main.yourLookAndYourSites'), text: org.theme?.palette ? t('web.main.lookSummary', { colours: themeLabel(org.theme), shape: shapeById[org.theme.shape]?.label?.toLowerCase() ?? t('web.main.rounded'), sites: t('web.count.publicSites', { n: publicSites.length }) }) : t('web.main.pickYourColoursAndShape'), href: '#look', action: t('web.main.lookAndFeel') },
    { done: dashes.some((d) => d.visibility === 'public' && d.siteId), title: t('web.main.liveDashboards'), text: t('web.main.ofDashboardsArePublicDesign', { n: dashes.filter((d) => d.visibility === 'public' && d.siteId).length, n2: dashes.length }), href: linkTo('palette', '#dashboards'), action: t('web.main.designDashboards') },
    { done: plans.some(isLivePlan), title: t('web.main.yourStrategicPlan'), text: plans.some(isLivePlan) ? t('web.main.yourPlanIsOnlineAnd') : t('web.main.turnYourStrategyIntoA'), href: linkTo('plandoc'), action: t('web.main.planDesigner') },
    hasPods && { done: !!station, title: t('web.main.yourPodcastStation'), text: station ? t('web.main.onWithEpisodesOut', { name: station.name, n: liveEpisodes().length }) : t('web.main.putTheStationOnA'), href: linkTo('podcasts', '#station'), action: t('web.main.station') },
    { done: pages.some((p) => p.kind === 'page' && isLive(p, now)), title: t('web.main.pagesAndNews'), text: t('web.main.pagesAndArticlesAreLive', { n: pages.filter((p) => p.kind === 'page' && isLive(p, now)).length, n2: pages.filter((p) => p.kind === 'article' && isLive(p, now)).length }), onclick: () => newPage('page'), action: t('web.main.newPage') },
  ].filter(reachable);
  const doneCount = steps.filter((x) => x.done).length;

  return h('div', { class: 'wv' },
    PluginHeader('pages', { blurb: t('web.main.oneWayInToEverything') }),
    PropertiesMap(),
    h('section', { class: 'wv-steps' },
      h('div', { class: 'wv-steps-head' },
        h('h2', {}, t('web.main.gettingYourPublicSideWorking')),
        h('span', { class: 'wv-progress' }, h('span', { style: `width:${(doneCount / steps.length) * 100}%` })),
        h('span', { class: 'muted small' }, t('web.main.ofDone', { doneCount, n: steps.length }))),
      h('ol', {}, steps.map((x, i) => h('li', { class: x.done ? 'done' : '' },
        h('span', { class: 'wv-step-num' }, x.done ? '✓' : String(i + 1)),
        h('div', {}, h('strong', {}, x.title), h('p', {}, x.text)),
        x.href ? h('a', { class: `btn btn-sm ${x.done ? 'btn-ghost' : 'btn-primary'}`, href: x.href }, x.action) : h('button', { class: `btn btn-sm ${x.done ? 'btn-ghost' : 'btn-primary'}`, onclick: x.onclick }, x.action))))),
    h('div', { class: 'wv-sites-head' },
      h('h2', { class: 'wv-h2' }, t('web.main.yourSitesAsVisitorsSee')),
      h('span', { class: 'spacer' }),
      DeviceToggle(() => render()),
      h('button', { class: 'btn btn-sm', onclick: newSite }, icon('plus', 14), t('web.main.newSite'))),
    h('div', { class: 'wv-site-grid' }, sites.map((s) => SiteCard(s))));
}

/**
 * Every property on a site: what it is, whether it is live or still in design,
 * and where it is made. A members-only site's pieces are live when members can see them.
 */
const KIND_KEYS = { Dashboard: 'dashboard', Plan: 'plan', Station: 'station', Story: 'story', Calculator: 'calculator', Page: 'page', News: 'news', Feedback: 'feedback', 'Media smart': 'mediaSmart', Papers: 'papers' };
/** The short word on a property pill, in the reader's language (the kind itself stays an English id). */
const kindName = (kind) => (KIND_KEYS[kind] ? t(`web.kind.${KIND_KEYS[kind]}`) : kind);

function propertiesOf(site) {
  const out = [];
  const isPublic = site.visibility !== 'private';
  const add = (kind, icon, title, live, href) => out.push({ kind, name: kindName(kind), icon, title, live, href });
  for (const d of Object.values(docs.dashboards.dashboards).filter((x) => x.siteId === site.id)) add('Dashboard', 'chart', d.title, !isPublic || (d.visibility === 'public' && site.visibility === 'public'), linkTo('palette', `#${d.id}`));
  for (const d of Object.values(docs.plandocs.docs).filter((x) => x.siteId === site.id)) add('Plan', 'strategy', docs.strategy.nodes[d.planId]?.title ?? d.snapshot?.plan?.title ?? t('web.kind.plan'), isLivePlan(d), linkTo('plandoc', `#${d.id}`));
  if (pluginOn(org, 'podcasts') && docs.podcasts.station.siteId === site.id) add('Station', 'mic', docs.podcasts.station.name, liveEpisodes().length > 0, linkTo('podcasts', '#station'));
  for (const x of Object.values(docs.dashboards.stories ?? {}).filter((y) => y.siteId === site.id)) add('Story', 'story', x.title, x.visibility === 'public', linkTo('palette', '#stories'));
  for (const x of Object.values(docs.dashboards.calculators ?? {}).filter((y) => y.siteId === site.id)) add('Calculator', 'gift', x.title, x.visibility === 'public', linkTo('palette', '#impact'));
  const pages = Object.values(doc().pages).filter((p) => p.siteId === site.id);
  for (const p of pages.filter((x) => x.kind === 'page')) add('Page', 'doc', p.title, isLive(p, now), `#${p.id}`);
  const articles = pages.filter((x) => x.kind === 'article');
  if (articles.length) add('News', 'news', t('web.count.articles', { n: articles.filter((a) => isLive(a, now)).length }), articles.some((a) => isLive(a, now)), `#${articles[0].id}`);
  for (const f of Object.values(docs.dashboards.forms ?? {}).filter((x) => x.siteId === site.id)) add('Feedback', 'chats', f.title, !isPublic || f.visibility === 'public', linkTo('palette', '#feedback'));
  if (site.visibility === 'public' && criticalOn(org) && docs.critical.settings?.corner !== false && onSiteFor(docs.critical.settings ?? {}, site.id)) add(t('web.main.mediaSmart'), 'news', t('web.main.lessonsAndTips'), true, 'plugin.html?id=critical-media');
  if (!isPublic) {
    const board = Object.values(docs.library.items ?? {}).filter((it) => (it.tags ?? []).includes('board'));
    for (const [tag, label, icon] of [['governance', t('web.main.governance'), 'scales'], ['minutes', t('web.main.minutes'), 'notePencil'], ['finance', t('web.main.finance'), 'chart']]) {
      const n = board.filter((it) => it.tags.includes(tag)).length;
      add('Papers', icon, `${label} : ${t('web.count.documents', { n })}`, n > 0, linkTo('library', `#tag/${tag}`));
    }
  }
  return out;
}

/**
 * The properties map: the portal in the middle of everything the org shows.
 * The portal on the left, each site in the middle, and its pieces to the
 * right as pills: solid when live, dashed while in design. Everything is a link.
 */
function PropertiesMap() {
  const sites = Object.values(org.sites).sort((a, b) => ({ public: 0, unlisted: 1, private: 2 })[a.visibility] - ({ public: 0, unlisted: 1, private: 2 })[b.visibility]);
  if (!sites.length) return null;
  const W = 1040, siteX = 250, siteW = 210, pillX = 520, pillMax = W - pillX - 10, rowH = 30;
  const textW = (tt) => tt.length * 6.3;
  const layout = sites.map((site) => {
    const props = propertiesOf(site);
    const rows = [[]];
    let x = 0;
    for (const p of props) {
      const label = `${p.title.length > 30 ? `${p.title.slice(0, 29)}…` : p.title}`;
      const w = Math.min(pillMax, 34 + textW(p.name) + textW(label) + 8);
      if (x + w > pillMax && rows.at(-1).length) { rows.push([]); x = 0; }
      rows.at(-1).push({ ...p, label, x, w });
      x += w + 8;
    }
    return { site, props, rows, h: Math.max(64, rows.length * rowH + 20) };
  });
  const gap = 22;
  const H = layout.reduce((tt, l) => tt + l.h, 0) + gap * (layout.length - 1) + 40;
  const el = svg('svg', { class: 'pm', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': t('web.main.yourPublicProperties') });
  const hubY = H / 2;
  // The hub
  const hub = svg('g', { class: 'pm-hub' }, el);
  svg('circle', { cx: 92, cy: hubY, r: 58, class: 'pm-hub-ring' }, hub);
  svg('circle', { cx: 92, cy: hubY, r: 46, class: 'pm-hub-core' }, hub);
  svg('text', { x: 92, y: hubY - 4, 'text-anchor': 'middle', class: 'pm-hub-title' }, hub).textContent = t('web.main.public');
  svg('text', { x: 92, y: hubY + 13, 'text-anchor': 'middle', class: 'pm-hub-title' }, hub).textContent = t('web.main.web');
  let y = 20;
  let live = 0, design = 0;
  for (const l of layout) {
    const cy = y + l.h / 2;
    const isPrivate = l.site.visibility === 'private';
    // Hub → site
    svg('path', { class: `pm-link${isPrivate ? ' private' : ''}`, d: `M150 ${hubY} C 200 ${hubY}, 200 ${cy}, ${siteX} ${cy}` }, el);
    // The site
    const a = svg('a', { href: `#site/${l.site.id}`, class: `pm-site ${l.site.visibility}` }, el);
    svg('title', {}, a).textContent = t('web.main.seeAndChangeWhatIs', { name: l.site.name, visibility: l.site.visibility });
    svg('rect', { x: siteX, y: cy - 28, width: siteW, height: 56, rx: 14, class: 'pm-site-box' }, a);
    const ic = h('span'); ic.append(icon(isPrivate ? 'lock' : l.site.visibility === 'unlisted' ? 'eyeOff' : 'globe', 18));
    const g = svg('g', { transform: `translate(${siteX + 14} ${cy - 9})`, class: 'pm-site-icon' }, a);
    g.innerHTML = ic.firstChild.innerHTML;
    g.setAttribute('transform', `translate(${siteX + 14} ${cy - 9}) scale(${18 / 256})`);
    svg('text', { x: siteX + 42, y: cy - 3, class: 'pm-site-name' }, a).textContent = l.site.name.length > 22 ? `${l.site.name.slice(0, 21)}…` : l.site.name;
    svg('text', { x: siteX + 42, y: cy + 14, class: 'pm-site-vis' }, a).textContent = isPrivate ? t('web.main.membersOnly') : `${l.site.visibility === 'unlisted' ? t('web.main.unlisted') : t('web.main.public')} · ${l.props.filter((p) => p.live).length ? t('web.count.live', { n: l.props.filter((p) => p.live).length }) : t('web.main.inDesign').toLowerCase()}`;
    // Site → its pills
    const top = cy - (l.rows.length * rowH) / 2;
    if (l.props.length) svg('path', { class: 'pm-link thin', d: `M${siteX + siteW} ${cy} H ${pillX - 24} M${pillX - 24} ${top + rowH / 2 - 2} V ${top + (l.rows.length - 0.5) * rowH + 2}` }, el);
    else svg('text', { x: pillX, y: cy + 4, class: 'pm-empty' }, el).textContent = t('web.main.nothingHereYet');
    l.rows.forEach((row, ri) => {
      const ry = top + ri * rowH + 3;
      svg('path', { class: 'pm-link thin', d: `M${pillX - 24} ${ry + 12} H ${pillX - 2}` }, el);
      for (const p of row) {
        p.live ? live++ : design++;
        const pa = svg('a', { href: p.href, class: `pm-pill ${p.live ? 'live' : 'design'}` }, el);
        svg('title', {}, pa).textContent = t('web.main.propTip', { kind: p.name, title: p.title, state: p.live ? t('web.main.live') : t('web.main.inDesign') });
        svg('rect', { x: pillX + p.x, y: ry, width: p.w, height: 24, rx: 12, class: 'pm-pill-box' }, pa);
        svg('circle', { cx: pillX + p.x + 13, cy: ry + 12, r: 4, class: 'pm-pill-dot' }, pa);
        const tt = svg('text', { x: pillX + p.x + 24, y: ry + 16, class: 'pm-pill-text' }, pa);
        svg('tspan', { class: 'pm-pill-kind' }, tt).textContent = `${p.name} `;
        svg('tspan', {}, tt).textContent = p.label;
      }
    });
    y += l.h + gap;
  }
  return h('section', { class: 'pm-panel' },
    h('div', { class: 'pm-head' },
      h('div', {}, h('h2', {}, t('web.main.yourWebProperties')), h('p', { class: 'muted small' }, t('web.main.everythingYouShowOutsideSite'))),
      h('div', { class: 'pm-legend' },
        h('span', {}, h('i', { class: 'pm-key live' }), t('web.main.live3', { live })),
        h('span', {}, h('i', { class: 'pm-key design' }), t('web.main.inDesign2', { design })),
        h('span', {}, icon('lock', 13), t('web.main.membersOnly')),
        h('button', { class: 'btn btn-sm btn-primary pm-add', onclick: addProperty }, icon('plus', 14), t('web.main.addProperty')))),
    h('div', { class: 'pm-scroll' }, el));
}

/**
 * The site itself, small: the real front page in a frame, scaled down, so the
 * preview is exactly what visitors get (in the site's look, with live data).
 */
function SitePreview(s, { width = 320, page = null, mode = deviceMode(), tpl = null, aspect = 0.62 } = {}) {
  const src = siteUrl(s.id, { frame: '1', ...(page ? { page } : {}), ...(tpl ? { tpl } : {}) });
  return DevicePreview({ src, title: t('web.asVisitorsSee', { name: s.name }), mode, width, aspect, url: s.url || `${org.name} · ${s.name}`, phoneHeight: 760 });
}
/** Tell open previews of the sites about a change, so they redraw without reloading. */
/** @type {ReturnType<typeof setTimeout> | undefined} */
let thumbsLater;
function tellPreviews() {
  const send = (f) => { try { f.contentWindow?.postMessage({ type: 'dashi:org', org: structuredClone(org) }, location.origin); } catch { /* not loaded yet: it reads the saved org */ } };
  const frames = [...document.querySelectorAll('iframe')].filter((f) => /site\.html/.test(f.getAttribute('src') ?? ''));
  // The big preview follows at once; the dozen template thumbnails catch up when the change settles,
  // so a slider drag redraws one site, not thirteen.
  frames.filter((f) => !f.closest('.lk-tpl')).forEach(send);
  clearTimeout(thumbsLater);
  thumbsLater = setTimeout(() => frames.filter((f) => f.closest('.lk-tpl') && f.isConnected).forEach(send), 450);
}

/**
 * Template thumbnails are real sites in frames. Loading a dozen at once is
 * heavy on a small server and a laptop alike, so they load one after another,
 * the chosen template first, each showing a soft placeholder until it's drawn.
 */
function loadInTurn(frames) {
  const queue = frames.map((f) => { const src = f.getAttribute('src'); f.removeAttribute('src'); return { f, src }; });
  const next = () => {
    const item = queue.shift();
    if (!item || !item.f.isConnected) { if (item) next(); return; }
    let done = false;
    const go = () => { if (done) return; done = true; item.f.closest('.lk-tpl-shot')?.classList.remove('waiting'); next(); };
    item.f.addEventListener('load', go, { once: true });
    setTimeout(go, 4000); // a slow one doesn't hold up the rest
    item.f.setAttribute('loading', 'eager');
    item.f.setAttribute('src', item.src);
  };
  // The page puts the thumbnails on screen right after this; start once they're there.
  setTimeout(() => { for (const { f } of queue) f.closest('.lk-tpl-shot')?.classList.add('waiting'); next(); }, 0);
}

const visLabel = (v) => ({ public: t('web.main.public'), unlisted: t('web.main.unlisted'), private: t('web.main.membersOnly') })[v] ?? v;
const visBlurb = (v) => ({ public: t('web.main.anyoneCanFindItAnd'), unlisted: t('web.main.anyoneWithTheLinkCan'), private: t('web.main.onlyPeopleSignedInTo') })[v];

/** A site on the overview: its front page, small, what is on it, and the way in. */
function SiteCard(s) {
  const props = propertiesOf(s);
  const live = props.filter((p) => p.live).length;
  return h('article', { class: `wv-card ${s.visibility}` },
    h('a', { class: `wv-card-shot ${deviceMode()}`, href: `#site/${s.id}`, title: t('web.main.manage2', { name: s.name }) }, SitePreview(s, { width: 300 })),
    h('div', { class: 'wv-card-body' },
      h('div', { class: 'wv-card-title' },
        h('a', { href: `#site/${s.id}` }, h('strong', {}, s.name)),
        h('span', { class: `wv-vis ${s.visibility}` }, icon(s.visibility === 'private' ? 'lock' : s.visibility === 'unlisted' ? 'eyeOff' : 'globe', 12), visLabel(s.visibility))),
      h('p', { class: 'muted small' }, s.shows || s.url || t('web.main.nothingDescribedYet')),
      h('div', { class: 'wv-card-kinds' }, [...new Set(props.map((p) => p.kind))].slice(0, 6).map((k) => {
        const of = props.filter((p) => p.kind === k);
        return h('span', { class: `wv-kind-pill ${of.some((p) => p.live) ? 'live' : 'design'}` }, `${kindName(k)}${of.length > 1 ? ` · ${of.length}` : ''}`);
      })),
      h('div', { class: 'wv-card-foot' },
        h('span', { class: 'muted small' }, props.length ? t('web.main.liveCommaDesign', { live, design: props.length - live }) : t('web.main.nothingOnItYet')),
        h('a', { class: 'btn btn-xs btn-ghost', href: siteUrl(s.id), target: '_blank', rel: 'noopener' }, icon('share', 12), t('web.main.open')),
        h('a', { class: 'btn btn-xs btn-primary', href: `#site/${s.id}` }, t('web.main.manage')))));
}

/** One site: the real thing on the left, everything on it (and its settings) on the right. */
function SitePage(s) {
  const c = siteContent(doc(), s.id, now);
  const isPublic = s.visibility !== 'private';
  const drafts = Object.values(doc().pages).filter((p) => p.siteId === s.id && !isLive(p, now));
  const props = propertiesOf(s);
  const look = siteDesign(s);
  const saveSite = (patch, redraw = true) => { Object.assign(org.sites[s.id], patch); saveDoc('org', org); if (redraw) render(); };
  const groups = {};
  for (const p of props) (groups[p.kind] ??= []).push(p);
  const kindLabel = { Dashboard: t('web.main.dashboards'), Plan: t('web.main.strategicPlan'), Station: t('web.main.podcastStation'), Story: t('web.main.dataStories'), Calculator: t('web.main.impactCalculators'), Page: t('web.main.pages'), News: t('web.main.news'), Feedback: t('web.main.feedbackForms'), 'Media smart': t('web.main.mediaSmart'), Papers: t('web.main.boardPapers') };
  const addLinks = [
    { label: t('web.main.page'), icon: 'doc', onclick: () => newPage('page', s.id) },
    { label: t('web.main.newsArticle'), icon: 'news', onclick: () => newPage('article', s.id) },
    { label: t('web.main.dashboard'), icon: 'chart', href: linkTo('palette', '#dashboards') },
    { label: t('web.main.feedbackForm'), icon: 'chats', href: linkTo('palette', '#feedback') },
    { label: t('web.main.dataStory'), icon: 'story', href: linkTo('palette', '#stories') },
    !isPublic && { label: t('web.main.boardPaper'), icon: 'books', href: linkTo('library', '#tag/board') },
  ].filter(reachable);

  return h('div', { class: 'wv-sitepage' },
    h('header', { class: 'wv-sitepage-head' },
      h('div', { class: 'wv-sitepage-title' },
        h('input', { class: 'title-input', name: 'site-name', value: s.name, 'aria-label': t('web.main.siteName'), onchange: (e) => saveSite({ name: e.target.value.trim() || s.name }) }),
        h('span', { class: 'muted small' }, visBlurb(s.visibility))),
      h('div', { class: 'wv-sitepage-actions' },
        h('a', { class: 'btn btn-sm btn-primary', href: siteUrl(s.id), target: '_blank', rel: 'noopener' }, icon(isPublic ? 'globe' : 'lock', 14), isPublic ? t('web.main.openTheSite') : t('web.main.openThePortal')))),
    h('div', { class: 'wv-sitepage-grid' },
      h('section', { class: 'wv-sitepage-preview' },
        h('div', { class: 'wv-preview-bar' },
          DeviceToggle(() => render()),
          h('span', { class: 'muted small' }, t('web.main.liveThisIsTheSite'))),
        h('div', { class: `wv-preview-stage ${deviceMode()}` }, SitePreview(s, { width: Math.max(420, Math.min(760, (main.clientWidth || 1100) - 460)) })),
        h('a', { class: 'wv-look-line', href: `#look/${s.id}` },
          h('span', { class: 'wv-look-text' }, h('strong', {}, t('web.main.template2', { label: templateById[look.template].label })), h('small', {}, [look.masthead.preset === 'none' ? t('web.main.noBanner') : look.masthead.preset === 'upload' ? t('web.main.yourOwnBanner') : t('web.main.banner', { name: MASTHEADS.find((m) => m.id === look.masthead.preset)?.label }), SITE_FONTS.find((f) => f.id === look.type)?.label, org.theme?.palette && t('web.main.colours', { colours: themeLabel(org.theme) })].filter(Boolean).join(' · '))),
          h('span', { class: 'btn btn-sm' }, icon('palette', 14), t('web.main.changeTheLook')))),
      h('aside', { class: 'wv-sitepage-side' },
        h('section', { class: 'wv-box' },
          h('h3', {}, t('web.main.settings')),
          h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.whoCanSeeIt')),
            h('select', { class: 'select select-sm w-full', name: 'site-vis', onchange: (e) => saveSite({ visibility: e.target.value }) },
              options([{ id: 'public', label: t('web.main.publicListedAndOpenTo') }, { id: 'unlisted', label: t('web.main.unlistedOpenToAnyoneWith') }, { id: 'private', label: t('web.main.membersOnlySignInTo') }], s.visibility))),
          s.visibility !== 'private' && HomeChooser(s, (patch) => saveSite(patch)),
          h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.address')),
            h('input', { class: 'input input-sm w-full', name: 'site-url', value: s.url ?? '', placeholder: 'https://…', onchange: (e) => saveSite({ url: e.target.value.trim() }) })),
          h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.whatItShowsOneLine')),
            h('input', { class: 'input input-sm w-full', name: 'site-shows', value: s.shows ?? '', onchange: (e) => saveSite({ shows: e.target.value }, false) })),
          h('button', { class: 'btn btn-xs btn-ghost btn-error wv-remove', onclick: async () => {
            if (!await uiConfirm(t('web.main.removeWhatWasOnIt', { name: s.name }))) return;
            delete org.sites[s.id];
            saveDoc('org', org);
            location.hash = 'sites';
          } }, icon('trash', 13), t('web.main.removeThisSite'))),
        h('section', { class: 'wv-box' },
          h('h3', {}, t('web.main.onThisSite'), h('small', { class: 'muted' }, ` ${t('web.main.liveInDesign', { n: props.filter((p) => p.live).length, n2: props.filter((p) => !p.live).length })}`)),
          props.length ? Object.entries(groups).map(([k, list]) => h('div', { class: 'wv-group' },
            h('h4', {}, kindLabel[k] ?? k),
            h('ul', {}, list.map((p) => h('li', {},
              icon(p.icon, 15),
              h('a', { class: 'wv-item', href: p.href }, p.title),
              h('span', { class: `wv-chip ${p.live ? 'on' : ''}` }, p.live ? t('web.main.live') : t('web.main.inDesign'))))))) : h('p', { class: 'muted small' }, t('web.main.nothingHereYetAddSomething')),
          drafts.length > 0 && h('p', { class: 'muted small' }, t('web.main.pagesNotOutYet', { n: drafts.length }), drafts.map((d, i) => [i ? ', ' : '', h('a', { href: `#${d.id}` }, d.title)])),
          c.nav.length > 0 && h('p', { class: 'muted small' }, t('web.main.menuHome'), c.nav.map((p) => p.title).join(', '), '.')),
        h('section', { class: 'wv-box' },
          h('h3', {}, t('web.main.addToThisSite')),
          h('div', { class: 'wv-add' }, addLinks.map((x) => x.href
            ? h('a', { class: 'btn btn-sm', href: x.href }, icon(x.icon, 14), x.label)
            : h('button', { class: 'btn btn-sm', onclick: x.onclick }, icon(x.icon, 14), x.label)))),
        !isPublic && h('p', { class: 'muted small wv-note' }, icon('info', 13), t('web.main.boardPapersAreLibraryDocuments')))));
}

/**
 * Look and feel: how each public site and portal is dressed. Pick a site,
 * then its template (shown as real renders of your own site in each one),
 * its masthead banner (drawn in your colours, or your own picture), type
 * and header. Colours and shapes are shared by every site. The big preview
 * on the right is the real site, as a laptop or a phone, and follows every
 * change without reloading. Staff pages keep Dashi's own look.
 *
 *   #look            the first site
 *   #look/<site id>  that site
 */
function Look(siteId) {
  const sites = Object.values(org.sites);
  const s = org.sites[siteId] ?? sites.find((x) => x.visibility === 'public') ?? sites[0];
  if (!s) return h('div', { class: 'wv look' }, h('h1', {}, t('web.main.lookAndFeel')), h('p', { class: 'muted' }, t('web.main.makeASiteFirstIts')), h('button', { class: 'btn btn-sm btn-primary', onclick: newSite }, t('web.main.newSite')));
  setCrumbs(sites.length > 1 ? [{ label: s.name }] : []);
  const theme = () => org.theme ?? {};
  const design = () => siteDesign(org.sites[s.id]);
  // A change saves, tells the previews, and redraws only the controls (so the previews never reload).
  const commit = () => { saveDoc('org', org); tellPreviews(); drawControls(); renderSide(); };
  const setLook = (patch) => { org.sites[s.id].look = { ...(org.sites[s.id].look ?? {}), ...design(), ...patch }; commit(); };
  const setMast = (patch) => setLook({ masthead: { ...design().masthead, ...patch } });
  // A new template brings its own header, type and banner (a picture of your own stays).
  const pickTemplate = (id) => { org.sites[s.id].look = templateLook(org.sites[s.id].look, id); commit(); };
  const setTheme = (patch) => { org.theme = { ...org.theme, ...patch }; commit(); };

  const choice = (on, attrs, ...kids) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: `lk-choice${on ? ' on' : ''}`, ...attrs }, ...kids);
  const themed = (el) => { applyTheme(el, theme()); return el; };

  const rest = h('div', { class: 'lk-rest' });
  const tplBox = h('section', { class: 'lk-box' });
  const controls = h('div', { class: 'lk-controls' }, tplBox, rest);
  // The template renders are real iframes: drawn once, so changing other things never reloads them.
  const tplShots = Object.fromEntries(TEMPLATES.map((tt) => [tt.id, SitePreview(s, { width: 176, mode: 'desktop', tpl: tt.id, aspect: 0.7 })]));
  const chosen = siteDesign(org.sites[s.id]).template;
  loadInTurn([chosen, ...TEMPLATES.map((tt) => tt.id).filter((id) => id !== chosen)].map((id) => tplShots[id]?.querySelector('iframe')).filter(Boolean));
  tplBox.append(
    h('div', { class: 'lk-box-head' }, h('h2', {}, t('web.main.template')), h('span', { class: 'muted small' }, t('web.main.howEveryPageIsLaid'))),
    h('div', { class: 'lk-tpls', role: 'radiogroup', 'aria-label': t('web.main.template') }, COLLECTIONS.map((c) => [
      h('p', { class: 'lk-tpl-group' }, h('strong', {}, c.label), h('small', {}, c.blurb)),
      TEMPLATES.filter((tt) => tt.collection === c.id).map((tt) =>
        h('button', { type: 'button', role: 'radio', class: 'lk-choice lk-tpl', 'data-tpl': tt.id, onclick: () => pickTemplate(tt.id) },
          h('span', { class: 'lk-tpl-shot' }, tplShots[tt.id]),
          h('span', { class: 'lk-tpl-text' }, h('strong', {}, tt.label, tt.kind && h('em', { class: 'lk-tpl-kind' }, tt.kind)), h('small', {}, tt.blurb))))])));
  // The palette builder lives across redraws, so a slider keeps the pointer while the preview follows it.
  const builder = PaletteBuilder({
    theme: theme(),
    onDraft: (tt) => { org.theme = tt; tellPreviews(); },
    onChange: (tt) => { org.theme = tt; commit(); },
    brands: () => org.palettes ?? [],
    onSaveBrand: async (tt) => {
      const name = await uiPrompt(t('web.main.nameThisPaletteSoYou'), t('web.main.ourColours'));
      if (!name?.trim()) return;
      org.palettes = [...(org.palettes ?? []), brandPalette(name.trim(), tt)];
      commit(); builder.update(theme());
    },
    onDeleteBrand: async (id) => {
      if (!(await uiConfirm(t('web.main.removeThisSavedPaletteSites')))) return;
      org.palettes = (org.palettes ?? []).filter((b) => b.id !== id);
      commit(); builder.update(theme());
    },
  });
  function drawControls() {
    const d = design();
    const th = theme();
    const upload = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': t('web.main.uploadABannerPicture'), onchange: async (e) => {
      try { setMast({ preset: 'upload', image: await readImage(e.target.files[0], 2000), photoId: null, credit: null }); } catch (err) { uiAlert(err.message); }
    } });
    for (const b of tplBox.querySelectorAll('.lk-tpl')) { const on = b.dataset.tpl === d.template; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    rest.replaceChildren(
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('web.main.mastheadBanner')), h('span', { class: 'muted small' }, t('web.main.acrossTheTopOfThe'))),
        h('div', { class: 'lk-masts', role: 'radiogroup', 'aria-label': t('web.main.mastheadBanner') },
          MASTHEADS.map((m) => {
            const art = themed(h('span', { class: 'lk-mast-art mh' }));
            art.innerHTML = mastheadSvg(m.id);
            return choice(d.masthead.preset === m.id, { class: `lk-mast${d.masthead.preset === m.id ? ' on' : ''}`, title: m.blurb, onclick: () => setMast({ preset: m.id }) }, art, h('small', {}, m.label));
          }),
          h('label', { class: `lk-mast lk-mast-upload${d.masthead.preset === 'upload' ? ' on' : ''}`, title: t('web.main.aWidePicture2000Pixels') },
            d.masthead.image ? h('span', { class: 'lk-mast-art' }, h('img', { src: d.masthead.image, alt: '' })) : h('span', { class: 'lk-mast-art lk-mast-add' }, icon('upload', 18)),
            h('small', {}, d.masthead.photoId ? t('web.main.libraryPhoto') : d.masthead.image ? t('web.main.yourPicture') : t('web.main.uploadYourOwn')), upload),
          choice(d.masthead.preset === 'none', { class: `lk-mast${d.masthead.preset === 'none' ? ' on' : ''}`, onclick: () => setMast({ preset: 'none' }) }, h('span', { class: 'lk-mast-art lk-mast-none' }, t('web.main.none')), h('small', {}, t('web.main.noBanner')))),
        PhotoRow({ current: d.masthead.preset === 'upload' ? d.masthead.photoId : null, label: t('web.main.orAPhotoFromThe'), pick: (ph) => setMast(photoMasthead(ph)) }),
        d.masthead.preset !== 'none' && h('div', { class: 'lk-row' },
          h('span', { class: 'lk-label' }, t('web.main.height')),
          h('div', { class: 'device-toggle xs', role: 'radiogroup', 'aria-label': t('web.main.bannerHeight') }, MASTHEAD_HEIGHTS.map((x) =>
            h('button', { type: 'button', role: 'radio', 'aria-checked': String(d.masthead.height === x.id), class: d.masthead.height === x.id ? 'on' : '', onclick: () => setMast({ height: x.id }) }, x.label)))),
        d.masthead.preset === 'upload' && h('div', { class: 'lk-row' },
          h('label', { class: 'lk-label', for: 'lk-focus' }, t('web.main.showMoreOfThe')),
          h('input', { id: 'lk-focus', type: 'range', class: 'range range-xs', min: 0, max: 100, step: 5, value: d.masthead.focus ?? 50, 'aria-label': t('web.main.bannerFocusTopToBottom'), onchange: (e) => setMast({ focus: +e.target.value }) }),
          h('span', { class: 'muted small' }, t('web.main.topBottom')),
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => setMast({ preset: 'ripples', image: null }) }, t('web.main.remove')))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('web.main.typeAndHeader'))),
        h('div', { class: 'lk-fonts', role: 'radiogroup', 'aria-label': t('web.main.type') }, SITE_FONTS.map((f) =>
          choice(d.type === f.id, { class: `lk-font f-${f.id}${d.type === f.id ? ' on' : ''}`, onclick: () => setLook({ type: f.id }) }, h('span', { class: 'lk-font-aa' }, t('web.main.aa')), h('strong', {}, f.label), h('small', {}, f.blurb)))),
        h('div', { class: 'lk-row' },
          h('span', { class: 'lk-label' }, t('web.main.header')),
          h('div', { class: 'device-toggle xs', role: 'radiogroup', 'aria-label': t('web.main.header') }, HEADERS.map((x) =>
            h('button', { type: 'button', role: 'radio', title: x.blurb, 'aria-checked': String(d.header === x.id), class: d.header === x.id ? 'on' : '', onclick: () => setLook({ header: x.id }) }, x.label))))),
      h('section', { class: 'lk-box' },
        h('div', { class: 'lk-box-head' }, h('h2', {}, t('web.main.coloursAndShape')), h('span', { class: 'lk-shared' }, icon('globe', 12), t('web.main.sharedByAllYourSites'))),
        builder,
        h('div', { class: 'shape-grid', role: 'radiogroup', 'aria-label': t('web.main.shape') }, SHAPES.map((x) =>
          h('button', { type: 'button', class: `shape-option${th.shape === x.id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(th.shape === x.id), onclick: () => setTheme({ shape: x.id }), style: `--r:${x.vars['--radius-box']}` },
            h('span', { class: 'shape-sample' }), h('strong', {}, x.label), h('small', {}, x.blurb))))));
  }
  drawControls();

  const room = Math.max(420, Math.min(900, (main.clientWidth || 1100) - 520));
  return h('div', { class: 'wv look lk' },
    h('header', { class: 'lk-head' },
      h('div', {},
        h('h1', {}, t('web.main.lookAndFeel')),
        h('p', { class: 'muted' }, t('web.main.dressEachPublicSiteAnd'))),
      sites.length > 1 && h('nav', { class: 'lk-sites', 'aria-label': t('web.main.whichSite') }, sites.map((x) =>
        h('a', { href: `#look/${x.id}`, class: x.id === s.id ? 'on' : '', 'aria-current': x.id === s.id ? 'page' : null }, icon(x.visibility === 'private' ? 'lock' : x.visibility === 'unlisted' ? 'eyeOff' : 'globe', 14), x.name)))),
    h('div', { class: 'lk-grid' },
      controls,
      h('aside', { class: 'lk-preview', 'aria-label': t('web.main.preview') },
        h('div', { class: 'lk-preview-bar' },
          DeviceToggle(() => render()),
          h('span', { class: 'muted small' }, s.name),
          h('span', { class: 'spacer' }),
          h('a', { class: 'btn btn-sm btn-ghost', href: siteUrl(s.id), target: '_blank', rel: 'noopener' }, icon('share', 13), t('web.main.open'))),
        h('div', { class: `lk-stage ${deviceMode()}` }, SitePreview(s, { width: room, aspect: 0.66 })))));
}

/**
 * Add something to the portal from the overview: pick what, and (for pages
 * and articles) which site. Dashboards, forms, stories and the rest are made
 * in their own tools, so those open there.
 */
async function addProperty() {
  const sites = Object.values(org.sites);
  const KINDS = [
    { id: 'site', label: t('web.main.siteOrPortal'), sub: t('web.main.aNewPublicSiteOr'), icon: 'globe' },
    { id: 'page', label: t('web.main.page'), sub: t('web.main.whoYouAreHowTo'), icon: 'doc', needsSite: true },
    { id: 'article', label: t('web.main.newsArticle'), sub: t('web.main.whatsNewWithADate'), icon: 'news', needsSite: true },
    { id: 'toolbox', label: t('web.main.resourcesToolbox'), sub: t('web.main.freeCoursesToolsAndArticles'), icon: 'package', needsSite: true },
    { id: 'dashboard', label: t('web.main.dashboard'), sub: t('web.main.inTheDataWorkbench'), icon: 'chart', href: linkTo('palette', '#dashboards') },
    { id: 'feedback', label: t('web.main.feedbackForm'), sub: t('web.main.inTheDataWorkbench'), icon: 'chats', href: linkTo('palette', '#feedback') },
    { id: 'story', label: t('web.main.dataStory'), sub: t('web.main.inTheDataWorkbench'), icon: 'story', href: linkTo('palette', '#stories') },
    { id: 'calculator', label: t('web.main.impactCalculator'), sub: t('web.main.inTheDataWorkbench'), icon: 'gift', href: linkTo('palette', '#impact') },
    { id: 'plan', label: t('web.main.strategicPlan'), sub: t('web.main.inThePlanDesigner'), icon: 'strategy', href: linkTo('plandoc') },
    pluginOn(org, 'podcasts') && { id: 'station', label: t('web.main.podcastStation'), sub: t('web.main.inListen'), icon: 'mic', href: linkTo('podcasts', '#station') },
  ].filter(reachable);
  let pick = KINDS[1];
  let siteId = sites.find((s) => s.visibility === 'public')?.id ?? sites[0]?.id ?? null;
  const choice = await uiPanel({
    title: t('web.main.addToYourPortal'), message: t('web.main.chooseWhatToAdd'), ok: t('web.main.add'), cancel: t('web.main.cancel'),
    build: (set) => {
      set({ kind: pick, siteId });
      const siteRow = h('label', { class: 'dui-field ap-site' }, h('span', { class: 'dui-label' }, t('web.main.onWhichSite')),
        h('select', { class: 'select w-full', onchange: (e) => { siteId = e.target.value; set({ kind: pick, siteId }); } },
          options(sites.map((s) => ({ id: s.id, label: `${s.name}${s.visibility === 'private' ? ` ${t('web.main.membersOnly2')}` : ''}` })), siteId)));
      const grid = h('div', { class: 'ap-grid', role: 'radiogroup', 'aria-label': t('web.main.whatToAdd') }, KINDS.map((k) =>
        h('button', { type: 'button', role: 'radio', class: `ap-kind${k === pick ? ' on' : ''}`, 'aria-checked': String(k === pick), onclick: (e) => {
          pick = k;
          grid.querySelectorAll('.ap-kind').forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); });
          siteRow.hidden = !k.needsSite || !sites.length;
          set({ kind: pick, siteId });
        } }, icon(k.icon, 18), h('span', {}, h('strong', {}, k.label), h('small', {}, k.sub)))));
      siteRow.hidden = !pick.needsSite || !sites.length;
      return h('div', { class: 'ap' }, grid, siteRow);
    },
  });
  if (!choice || choice === true) return;
  const { kind } = choice;
  if (kind.id === 'site') return newSite();
  if (kind.id === 'toolbox') return res.newToolbox(choice.siteId);
  if (kind.needsSite) return newPage(kind.id, choice.siteId);
  location.assign(kind.href);
}

function Editor(p) {
  const save = (patch) => store.apply(col.update('pages', p.id, patch));
  const cur = () => doc().pages[p.id];
  const preview = h('div', { class: 'page-preview site-page-preview' });
  const warnings = h('div', { class: 'embed-warnings' });

  const embed = ({ kind, id }) => {
    if (kind === 'dashboard') { const d = docs.dashboards.dashboards[id]; return d ? DashboardView(d, docs) : null; }
    if (kind === 'episode') { const e = docs.podcasts.episodes[id]; return e ? EpisodeCard(ctx, e, { embed: true }) : null; }
    if (kind === 'show') { const s = docs.podcasts.podcasts[id]; return s ? ShowCard(ctx, s) : null; }
    if (kind === 'calculator') { const c = docs.dashboards.calculators[id]; return c ? CalculatorView(c, docs) : null; }
    if (kind === 'story') { const s = docs.dashboards.stories[id]; return s ? StoryView(s, docs) : null; }
    if (kind === 'map') return PublicMap(publicPlace({ ...placeDoc(), publicMap: true }), id, { link: () => '#' });
    if (kind === 'form') { const f = docs.dashboards.forms?.[id]; return f ? FormView(f, { onSubmit: async () => {} }) : null; }
    return null;
  };
  const drawPreview = () => {
    const pg = cur();
    preview.replaceChildren(
      h('article', { class: `site-article ${pg.kind}` },
        h('header', {}, h('h1', {}, pg.title), pg.kind === 'article' && pg.summary && h('p', { class: 'lede' }, pg.summary)),
        pg.cover && h('img', { class: 'article-cover', src: pg.cover, alt: '' }),
        Markdown(pg.body, { embed })));
    // Embeds that won't show on the public site.
    const notes = embedsIn(pg.body).map(({ kind, id }) => {
      if (kind === 'dashboard') { const d = docs.dashboards.dashboards[id]; return !d ? t('web.main.noDashboard', { id }) : d.visibility !== 'public' ? t('web.main.isPrivateSoThePublic', { title: d.title }) : null; }
      if (kind === 'episode') { const e = docs.podcasts.episodes[id]; return !e ? t('web.main.noEpisode', { id }) : !published(e, now) ? t('web.main.isntPublishedYetSoThe', { title: e.title }) : null; }
      if (kind === 'show') return docs.podcasts.podcasts[id] ? null : t('web.main.noShow', { id });
      if (kind === 'calculator' || kind === 'story') {
        const x = docs.dashboards[kind === 'story' ? 'stories' : 'calculators'][id];
        return !x ? t('web.main.no', { kind, id }) : x.visibility !== 'public' ? t('web.main.isPrivateSoThePublic', { title: x.title }) : null;
      }
      if (kind === 'map') {
        const pd = placeDoc();
        if (!pluginOn(org, 'place')) return t('web.main.placeIsOffForThis');
        if (!pd.publicMap) return t('web.main.theMapIsntSharedYet');
        return layersFor(publicPlace(pd), id).length ? null : t('web.main.noPublicMapLayerIn', { id });
      }
      if (kind === 'form') { const f = docs.dashboards.forms?.[id]; return !f ? t('web.main.noForm', { id }) : f.visibility !== 'public' || f.siteId !== cur().siteId ? t('web.main.isntPublicOnThisSite', { title: f.title }) : null; }
      return null;
    }).filter(Boolean);
    warnings.replaceChildren(...notes.map((n) => h('div', { role: 'status', class: 'alert alert-warning alert-soft' }, n)));
  };

  let timer;
  const body = h('textarea', { class: 'textarea page-body', name: 'page-body', rows: 18, 'aria-label': t('web.main.body'), spellcheck: true,
    oninput: () => { clearTimeout(timer); timer = setTimeout(() => { save({ body: body.value }); drawPreview(); }, 250); } }, p.body);
  const insert = (text) => {
    const at = body.selectionStart ?? body.value.length;
    const before = body.value.slice(0, at).replace(/\n*$/, '');
    const after = body.value.slice(at).replace(/^\n*/, '');
    body.value = `${before}${before ? '\n\n' : ''}${text}\n\n${after}`;
    save({ body: body.value });
    drawPreview();
    body.focus();
  };
  const wrap = (mark, placeholder) => {
    const [a, b] = [body.selectionStart, body.selectionEnd];
    const sel = body.value.slice(a, b) || placeholder;
    body.setRangeText(`${mark}${sel}${mark}`, a, b, 'end');
    save({ body: body.value });
    drawPreview();
    body.focus();
  };
  const linkIt = async () => {
    const url = await uiPrompt(t('web.main.linkToHttpsMailtoOr'));
    if (!url) return;
    const [a, b] = [body.selectionStart, body.selectionEnd];
    body.setRangeText(`[${body.value.slice(a, b) || t('web.auto.main.linkText')}](${url.trim()})`, a, b, 'end');
    save({ body: body.value });
    drawPreview();
  };
  const embedMenu = h('select', { class: 'select select-sm', 'aria-label': t('web.main.insertLiveContent'), onchange: (e) => { if (e.target.value) insert(e.target.value); e.target.value = ''; } },
    h('option', { value: '' }, t('web.main.insert')),
    h('optgroup', { label: t('web.main.dashboards') }, Object.values(docs.dashboards.dashboards).map((d) => h('option', { value: `[[dashboard:${d.id}]]` }, `${d.title}${d.visibility === 'public' ? '' : ` ${t('web.auto.main.private')}`}`))),
    h('optgroup', { label: t('web.main.impactCalculators') }, Object.values(docs.dashboards.calculators).map((c) => h('option', { value: `[[calculator:${c.id}]]` }, `${c.title}${c.visibility === 'public' ? '' : ` ${t('web.auto.main.private')}`}`))),
    h('optgroup', { label: t('web.main.dataStories') }, Object.values(docs.dashboards.stories).map((s) => h('option', { value: `[[story:${s.id}]]` }, `${s.title}${s.visibility === 'public' ? '' : ` ${t('web.auto.main.private')}`}`))),
    pluginOn(org, 'podcasts') && h('optgroup', { label: t('web.main.podcastEpisodes') }, liveEpisodes().map((e) => h('option', { value: `[[episode:${e.id}]]` }, `${docs.podcasts.podcasts[e.podcastId]?.title}: ${e.title}`))),
    pluginOn(org, 'podcasts') && h('optgroup', { label: t('web.main.podcastShows') }, Object.values(docs.podcasts.podcasts).map((s) => h('option', { value: `[[show:${s.id}]]` }, s.title))),
    pluginOn(org, 'place') && h('optgroup', { label: t('web.main.mapPlace') }, h('option', { value: '[[map:place]]' }, t('web.main.theSharedMapEveryPublic')),
      Object.values(placeDoc().data ?? {}).filter((l) => l.public).map((l) => h('option', { value: `[[map:${l.id}]]` }, t('web.main.map', { name: l.name })))),
    Object.keys(docs.dashboards.forms ?? {}).length > 0 && h('optgroup', { label: t('web.main.forms') }, Object.values(docs.dashboards.forms).map((f) => h('option', { value: `[[form:${f.id}]]` }, `${f.title}${f.visibility === 'public' ? '' : ` ${t('web.auto.main.private')}`}`))));

  const statusSel = h('select', { class: 'select select-sm', name: 'page-status', 'aria-label': t('web.main.status'), onchange: (e) => { save({ status: e.target.value }); render(); } },
    options([{ id: 'draft', label: t('web.main.draft') }, { id: 'published', label: t('web.main.published') }], p.status));
  const live = isLive(p, now);
  const viewHref = siteUrl(p.siteId, { page: p.slug });

  const fields = h('div', { class: 'page-fields' },
    h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.kind')),
      h('select', { class: 'select select-sm', name: 'page-kind', onchange: (e) => { save({ kind: e.target.value, inNav: e.target.value === 'page' }); render(); } }, options(PAGE_KINDS, p.kind))),
    h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.site')),
      h('select', { class: 'select select-sm', name: 'page-site', onchange: (e) => { save({ siteId: e.target.value, slug: uniqueSlug(doc(), cur().title, e.target.value, p.id) }); render(); } },
        options(Object.values(org.sites).map((s) => ({ id: s.id, label: `${s.name}${s.visibility === 'private' ? ` ${t('web.auto.main.private')}` : ''}` })), p.siteId))),
    h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.status')), statusSel),
    h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, p.kind === 'article' ? t('web.main.date') : t('web.main.publishFrom')),
      h('input', { class: 'input input-sm', type: 'date', name: 'page-date', value: p.publishedAt, onchange: (e) => { save({ publishedAt: e.target.value || now }); render(); } })),
    h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('web.main.author')),
      h('select', { class: 'select select-sm', name: 'page-author', onchange: (e) => save({ authorId: e.target.value || null }) },
        h('option', { value: '' }, t('web.main.noByline')), options(staffList(org).map((s) => ({ id: s.id, label: s.name })), p.authorId))),
    p.kind === 'page' && h('label', { class: 'fieldset feature-toggle' },
      h('input', { type: 'checkbox', class: 'toggle toggle-sm toggle-primary', name: 'page-nav', checked: p.inNav, onchange: (e) => save({ inNav: e.target.checked }) }), t('web.main.inTheSiteMenu')),
    h('label', { class: 'fieldset span-all' }, h('span', { class: 'fieldset-legend' }, t('web.main.address')),
      h('div', { class: 'slug-row' }, h('span', { class: 'muted' }, `${org.sites[p.siteId]?.url || 'site'}/`),
        h('input', { class: 'input input-sm', name: 'page-slug', value: p.slug, onchange: (e) => { save({ slug: uniqueSlug(doc(), e.target.value, p.siteId, p.id) }); render(); } }))));

  drawPreview();
  return h('div', { class: 'page-editor' },
    h('div', { class: 'page-editor-head' },
      h('input', { class: 'title-input station-name', name: 'page-title', value: p.title, 'aria-label': t('web.main.title'), placeholder: t('web.main.writeATitle'), title: t('web.main.clickToEditTheTitle'), onchange: (e) => {
        const title = e.target.value.trim() || t('web.main.untitled');
        // Keep the address in step with the title until the page goes live.
        save({ title, ...(p.status === 'draft' ? { slug: uniqueSlug(doc(), title, p.siteId, p.id) } : {}) });
        render();
      } }),
      h('span', { class: `badge ${live ? 'badge-success' : p.status === 'draft' ? 'badge-ghost' : 'badge-warning'}` }, live ? t('web.main.published') : p.status === 'draft' ? t('web.main.draft') : t('web.main.goesLive', { date: short(p.publishedAt) })),
      live && org.sites[p.siteId]?.visibility === 'public' && h('a', { class: 'btn btn-sm', href: viewHref, target: '_blank', rel: 'noopener' }, icon('globe', 14), t('web.main.viewOnSite')),
      live && h('a', { class: 'btn btn-sm btn-ghost', href: siteUrl(p.siteId, { page: p.slug, edit: '1' }), target: '_blank', rel: 'noopener', title: t('web.main.openThePageAsVisitors') }, icon('pencil', 14), t('web.main.editOnThePage')),
      p.status === 'draft' && h('button', { class: 'btn btn-sm btn-primary', onclick: () => { save({ status: 'published' }); render(); } }, t('web.main.publish')),
      h('button', { class: 'btn btn-sm btn-ghost btn-error', onclick: async () => { if (await uiConfirm(t('web.main.delete2', { title: p.title }))) { store.apply(col.remove('pages', p.id)); location.hash = 'sites'; } } }, t('web.main.delete'))),
    fields,
    h('div', { class: 'page-columns' },
      h('div', { class: 'page-write' },
        h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, p.kind === 'article' ? t('web.main.summaryShownInTheNews') : t('web.main.summary')),
          h('input', { class: 'input input-sm', name: 'page-summary', value: p.summary, onchange: (e) => { save({ summary: e.target.value }); drawPreview(); } })),
        h('div', { class: 'cover-row' },
          h('label', { class: 'btn btn-sm' }, icon('media', 14), p.cover ? t('web.main.changeCoverImage') : t('web.main.addACoverImage'),
            h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => { try { save({ cover: await readImage(e.target.files[0], 1200) }); render(); } catch (err) { uiAlert(err.message); } } })),
          p.cover && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { save({ cover: null }); render(); } }, t('web.main.removeCover'))),
        h('div', { class: 'md-toolbar', role: 'toolbar', 'aria-label': t('web.main.formatting') },
          h('button', { class: 'btn btn-xs', title: t('web.main.bold'), onclick: () => wrap('**', t('web.auto.main.boldText')) }, h('strong', {}, 'B')),
          h('button', { class: 'btn btn-xs', title: t('web.main.italic'), onclick: () => wrap('_', t('web.auto.main.italicText')) }, h('em', {}, 'I')),
          h('button', { class: 'btn btn-xs', title: t('web.main.heading'), onclick: () => insert('## Heading') }, 'H'),
          h('button', { class: 'btn btn-xs', title: t('web.main.list2'), onclick: () => insert('- First\n- Second') }, t('web.main.list')),
          h('button', { class: 'btn btn-xs', title: t('web.main.quote2'), onclick: () => insert('> A quote') }, t('web.main.quote')),
          h('button', { class: 'btn btn-xs', title: t('web.main.link'), onclick: linkIt }, icon('link', 12), t('web.main.link')),
          embedMenu),
        body,
        h('p', { class: 'muted md-help' }, t('web.main.markdownHelp')),
        warnings),
      h('div', { class: `page-preview-wrap ${deviceMode()}` },
        h('div', { class: 'page-preview-bar' }, h('span', { class: 'fieldset-legend' }, t('web.main.preview')), DeviceToggle(() => render(), { size: 'xs' })),
        deviceMode() === 'phone' ? h('div', { class: 'page-preview-phone' }, PhoneShell(preview, { scale: 0.8, height: 760 })) : preview)));
}

store.addEventListener('change', renderSide);
res.store.addEventListener('change', renderSide);
window.addEventListener('hashchange', () => { main.scrollTop = 0; render(); });
render();
window.sites = { store, docs };
