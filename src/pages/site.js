import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { onDocChange, session, isHosted, canWriteDoc } from '../platform/storage.js';
import { BlockEditor } from '../designer/BlockEditor.js';
import { loadOrg, loadStrategy, loadData, loadDashboards, loadPodcasts, loadPages, loadPlanDocs, loadLibrary } from '../platform/docs.js';
import { loadDoc } from '../platform/storage.js';
import { migratePlanDocs, isLivePlan, publishedDoc } from '../platform/plandocs.js';
import { PlanDocument } from '../plandoc/render.js';
import { printPlan } from '../plandoc/print.js';
import { migrateStrategy } from '../platform/strategy.js';
import { migratePodcasts, published, stationTheme } from '../platform/podcasts.js';
import { migratePages, siteContent } from '../platform/pages.js';
import { pluginOn } from '../platform/org.js';
import { siteDesign, templateById, stationTemplate, templateLook } from '../platform/siteDesign.js';
import { Masthead } from '../site/mastheads.js';
import { fitNav } from '../site/fitNav.js';
import { measureIndex } from '../platform/strategy.js';
import { measureFacts, seriesOf } from '../platform/data.js';
import { migrateLibrary, yearOf, formatLabel } from '../platform/library.js';
import { formsAt, migrateFeedback, cleanResponse } from '../platform/feedback.js';
import { saveDoc } from '../platform/storage.js';
import { dashboardMonths } from '../platform/dashboards.js';
import { DashboardView } from '../charts/DashboardView.js';
import { CalculatorView } from '../charts/CalculatorView.js';
import { StoryView } from '../charts/StoryView.js';
import { migrateDashboards } from '../platform/dashboards.js';
import { applyTheme, themeColours } from '../platform/themes.js';
import { setCoverTones } from '../ui/standIn.js';
import { Logo, Avatar } from '../ui/Shell.js';
import { Markdown } from '../ui/markdown.js';
import { FormView } from '../site/feedbackForm.js';
import { StationHome, ShowPage, EpisodePage, EpisodeCard, ShowCard, Player, lookClasses } from '../site/station.js';
import { today, short } from '../strategy/dates.js';
import { criticalOn, migrateCritical, onSiteFor, lessonsOf, suggestFor, STOP_THINK_CHECK, SIX_QUESTIONS, TRACE, CREDIT, DOC as CRITICAL_DOC } from '../platform/criticalMedia.js';
import { linkTo } from '../plugins.js';
import { publicPlace, placeMemberships, kmBetween, kindLabel } from '../place/model.js';
import { PublicMap } from '../site/publicMap.js';
import { WHEEL } from '../ui/wheel.js';
import { migrateResources } from '../platform/resources.js';
import { ResourcesPage, ResourcesEmbed, resourcesOn, RESOURCES_VIEW } from '../site/resources.js';
import { locale, t, fmt } from '../i18n/index.js';

/**
 * A sample public site: site.html?site=<id>, with its own pages:
 *
 *   ?site=x                   home: the site's public dashboards, calculators and stories, latest news, latest episode
 *   ?site=x&story=<id>        a data story (Workbench)
 *   ?site=x&page=<slug>       an information page or article (Web plugin)
 *   ?site=x&view=news         every article, newest first
 *   ?site=x&view=station      the podcast station, if this site hosts it (Listen plugin)
 *   ?site=x&show=<id>         a show, by season
 *   ?site=x&episode=<id>      an episode
 *   ?site=x&plan=<id>         a published strategic plan document (Plan designer), printable as PDF
 *   ?site=x&place=<id>        a community page, made from the shared Place map (e.g. a coalition's members site)
 *   ?site=x&view=resources    the site's Resources: its toolboxes, their cards, search and filters (src/site/resources.js)
 *
 * A private site is a members-only portal, e.g. the board's: signed-in
 * staff and viewers see it, everyone else gets a sign-in panel. A board
 * portal reads the Library's documents tagged `board` (and `governance`,
 * `minutes` or `finance`) and the dashboards on that site:
 *
 *   ?site=b                   the portal's home: welcome, scorecard, latest papers
 *   ?site=b&view=governance   governance guides and policies
 *   ?site=b&view=minutes      the minutes archive, by year, searchable
 *   ?site=b&view=finance      finance summaries
 *   ?site=b&doc=<id>          one document
 *
 * Feedback forms (Data Workbench) show where their `place` says.
 *
 * Links inside the site change the page without reloading, so the
 * podcast player keeps playing. It reads live data: when staff change
 * anything in another tab, the page redraws.
 *
 * In production this is served by the Node app (or a HubSpot module) from
 * a published snapshot holding only public content.
 */
const docs = {
  org: loadOrg(), strategy: loadStrategy(), data: loadData(), dashboards: loadDashboards(),
  podcasts: loadPodcasts(), pages: loadPages(),
  critical: migrateCritical(loadDoc(CRITICAL_DOC)),
  // Members read the library for a board portal; visitors never get it.
  library: staffMember() ? loadLibrary() : migrateLibrary({}),
};
// Visitors get only published plan documents from the server; staff previews read their own.
// The shared map: only what visitors may see, for staff too, so a preview shows the public map.
docs.place = publicPlace(loadDoc('place'));
// Resources (Web): visitors get only the public part from the server; members read the whole document.
docs.resources = migrateResources(loadDoc('resources'));
docs.plandocs = migratePlanDocs((!isHosted() || session()?.member ? loadPlanDocs() : loadDoc('plandocs')) ?? { docs: {} }, docs.strategy);
function staffMember() { return !isHosted() || !!session()?.member; }
/** Critique prompts on this site, if the org has the plugin on: its settings, else null. */
const media = (siteId) => (criticalOn(docs.org) && onSiteFor(docs.critical.settings, siteId) ? docs.critical.settings : null);
const root = document.querySelector('#site');
const now = today();
const player = Player(() => docs.podcasts);
// Outside the redrawn part of the page, so redraws never interrupt it.
document.body.append(player.el);
// Where each dashboard's player is, so a live update doesn't rewind it.
const asOf = {};

const params = () => Object.fromEntries(new URLSearchParams(location.search));
// Without ?site=, the org's first public site.
const firstSite = () => Object.values(docs.org.sites).find((s) => s.visibility === 'public')?.id ?? Object.keys(docs.org.sites)[0];
const siteId = () => params().site || firstSite();
const staffView = !isHosted() || !!session()?.member;
const link = (p) => `?${new URLSearchParams({ site: siteId(), ...p })}`;
/** A public map's address on this site, and the address another site frames (see the map embed below). */
const mapShare = (ref) => {
  const here = new URL(location.href);
  here.search = new URLSearchParams({ site: siteId(), map: ref, embed: '1' }).toString();
  return { url: location.href, embed: here.href };
};
// Live edit: signed-in staff who can write pages edit a page where it stands (the Portal page editor has the rest).
const canLiveEdit = () => staffView && params().frame !== '1' && canWriteDoc('pages') && pluginOn(docs.org, 'pages');
let liveEdit = params().edit === '1' || (() => { try { return sessionStorage.getItem('dashi.liveEdit') === '1'; } catch { return false; } })();
const setLiveEdit = (on) => { liveEdit = on; try { sessionStorage.setItem('dashi.liveEdit', on ? '1' : ''); } catch { /* private window */ } render(); };
player.setLink(link);

/**
 * The site's design; a staff preview of another template passes ?tpl= (Look and feel thumbnails).
 * Station pages wear the station's own template when Listen → Public station picks one.
 */
function designOf(site, { station = null } = {}) {
  const p = params();
  if (staffView && p.frame === '1' && templateById[p.tpl]) return siteDesign({ ...site, look: templateLook(site?.look, p.tpl) });
  const own = station ? stationTemplate(station, site) : null;
  if (own && own !== siteDesign(site).template) return siteDesign({ ...site, look: templateLook(site?.look, own) });
  return siteDesign(site);
}

function dashboard(d) {
  const months = dashboardMonths(d, docs.data);
  // Follow new data when the reader is on the latest month.
  const at = asOf[d.id] && asOf[d.id] !== asOf[`${d.id}:last`] ? asOf[d.id] : months.at(-1);
  const view = DashboardView(d, docs, { asOf: at });
  view.id = d.id;
  asOf[`${d.id}:last`] = months.at(-1);
  new MutationObserver(() => { asOf[d.id] = view.dataset.asOf; }).observe(view, { attributes: true, attributeFilter: ['data-as-of'] });
  return view;
}

function render() {
  const { org } = docs;
  const id = siteId();
  const site = org.sites[id];
  const p = params();
  const pod = docs.podcasts;
  const hasStation = pluginOn(org, 'podcasts') && pod.station.siteId === id;
  const content = pluginOn(org, 'pages') ? siteContent(docs.pages, id, now) : { nav: [], articles: [], bySlug: () => null };
  const publicSites = Object.values(org.sites).filter((s) => s.visibility === 'public');
  const plansHere = Object.values(docs.plandocs.docs).filter((d) => d.siteId === id && isLivePlan(d));
  const ctx = { doc: pod, org, site, today: now, player, link };
  player.setLook(pod.station.look);
  // In a staff preview of the station, show the player (not playing) so its style can be seen.
  if (hasStation && staffView && params().frame === '1' && (p.view === 'station' || p.show || p.episode)) player.show(Object.values(pod.episodes).filter((e) => published(e, now)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0]);

  // The org's palette and look and feel (Web → Look and feel), then the station's look.
  // Station pages can wear their own colours (Listen → Public station).
  // A site's own homepage (alpha 0.3, Web → Sites → Homepage): the default, the podcast station, or one of its pages.
  const bare = !p.view && !p.page && !p.story && !p.plan && !p.show && !p.episode && !p.doc;
  const homeKind = site?.home?.kind ?? 'default';
  const stationHome = bare && homeKind === 'station' && hasStation && site?.visibility !== 'private';
  const onStation = hasStation && (p.view === 'station' || p.show || p.episode || stationHome);
  applyTheme(document.documentElement, onStation ? stationTheme(pod.station, org.theme) : org.theme);
  // Generated covers that follow the station take its colours, here and in a staff preview.
  setCoverTones(themeColours(stationTheme(pod.station, org.theme)));
  // Atelier (a portfolio) shows every post as a picture: posts without one get a banner drawing.
  artTiles = !!site && designOf(site, { station: onStation ? pod.station : null }).template === 'atelier';
  document.body.className = `site-page ${lookClasses(pod.station.look)}`;

  // Embeds in pages: only public content of this org.
  const embed = ({ kind, id: ref }) => {
    if (kind === 'dashboard') { const d = docs.dashboards.dashboards[ref]; return d?.visibility === 'public' ? dashboard(d) : null; }
    if (kind === 'episode') { const e = pod.episodes[ref]; return e && published(e, now) && pluginOn(org, 'podcasts') ? EpisodeCard(ctx, e, { embed: true }) : null; }
    if (kind === 'show') { const s = pod.podcasts[ref]; return s && pluginOn(org, 'podcasts') ? ShowCard(ctx, s) : null; }
    if (kind === 'calculator') { const c = docs.dashboards.calculators[ref]; return c?.visibility === 'public' ? CalculatorView(c, docs) : null; }
    if (kind === 'story') { const s = docs.dashboards.stories[ref]; return s?.visibility === 'public' ? StoryView(s, docs) : null; }
    if (kind === 'map') return pluginOn(org, 'place') ? PublicMap(docs.place, ref, { link, share: mapShare(ref) }) : null;
    if (kind === 'form') { const f = docs.dashboards.forms?.[ref]; return f?.visibility === 'public' && f.siteId === id ? FeedbackCard(f) : null; }
    return null;
  };

  let current = 'home';
  let title = site?.name;
  let body;
  let editable = null;
  const portal = site?.visibility === 'private';
  // An embed (&embed=1, Web Resources): the card or toolbox alone, for another site's frame. Its links open here, in a new tab.
  if (p.embed === '1' && p.view === RESOURCES_VIEW && site && !portal) {
    document.title = `${org.name} · ${t('site.resourcesTitle')}`;
    document.body.classList.add('site-embed');
    root.replaceChildren(h('main', { class: 'site-embed-main' }, ResourcesEmbed({ doc: docs.resources, docs, site, link, params: p, preview: false })));
    for (const a of /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('a[href]'))) if (!a.target) { a.target = '_blank'; a.rel = 'noopener'; }
    return;
  }
  // A map embed (&embed=1&map=…): the public map alone, for another site's frame (a HubSpot page, a partner's site).
  if (p.embed === '1' && p.map && site && !portal) {
    document.title = `${org.name} · ${t('site.publicMap.mapTitle')}`;
    document.body.classList.add('site-embed');
    const m = pluginOn(org, 'place') ? PublicMap(docs.place, p.map, { link }) : null;
    root.replaceChildren(h('main', { class: 'site-embed-main' }, m ?? h('p', { class: 'empty' }, t('site.publicMap.noMapHere'))));
    // Its links open on the org's own site, in a new tab.
    root.addEventListener('click', (e) => { const a = /** @type {HTMLElement} */ (e.target).closest?.('a[href]'); if (a && !a.getAttribute('target')) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); } }, true);
    return;
  }
  if (!site) body = h('p', { class: 'empty' }, t('site.site.thereIsNoSiteHere'));
  else if (portal && !staffView) { title = site.name; body = SignIn(site); }
  else if (p.view === RESOURCES_VIEW) { current = 'resources'; ({ title, body } = ResourcesPage({ doc: docs.resources, docs, site, link, params: p, preview: p.frame === '1' })); }
  else if (portal && (p.view || p.doc)) ({ current, title, body } = BoardPage(site, p, current, title));
  else if (portal) body = BoardHome(site);
  else if (p.page) {
    const pg = content.bySlug(p.page);
    current = pg?.kind === 'article' ? 'news' : `page:${p.page}`;
    title = pg?.title ?? t('site.site.notFound');
    body = pg ? Article(pg, embed) : h('p', { class: 'empty' }, t('site.site.thatPageIsNotHere'));
    editable = pg && canLiveEdit() ? pg : null;
  } else if (p.place) {
    const pl = pluginOn(org, 'place') ? docs.place?.places[p.place] : null;
    title = pl?.name ?? t('site.site.notFound');
    body = pl ? CommunityPage(site, pl) : h('p', { class: 'empty' }, t('site.site.thatCommunityIsNotHere'));
  } else if (p.story) {
    const s = docs.dashboards.stories[p.story];
    const ok = s?.visibility === 'public' && s.siteId === id;
    title = ok ? s.title : t('site.site.notFound');
    body = ok ? h('div', { class: 'story-page' }, StoryView(s, docs)) : h('p', { class: 'empty' }, t('site.site.thatStoryIsNotHere'));
  } else if (p.plan) {
    const pd = docs.plandocs.docs[p.plan];
    const ok = pd && pd.siteId === id && isLivePlan(pd);
    current = 'plan';
    title = ok ? publishedDoc(pd).snapshot.plan.title : t('site.site.notFound');
    body = ok ? PlanView(publishedDoc(pd)) : h('p', { class: 'empty' }, t('site.site.thatPlanIsNotHere'));
  } else if (p.episode && hasStation) {
    const e = pod.episodes[p.episode];
    current = 'station';
    title = e?.title;
    body = e && published(e, now) ? EpisodePage(ctx, e) : h('p', { class: 'empty' }, t('site.site.thatEpisodeIsNotHere'));
  } else if (p.show && hasStation) {
    const s = pod.podcasts[p.show];
    current = 'station';
    title = s?.title;
    body = s ? ShowPage(ctx, s) : h('p', { class: 'empty' }, t('site.site.thatShowIsNotHere'));
  } else if (p.view === 'station' && hasStation) {
    current = homeKind === 'station' ? 'home' : 'station';
    title = pod.station.name;
    body = StationHome(ctx);
  } else if (p.view === 'media' && media(id)?.corner) {
    current = 'media';
    title = t('site.site.mediaSmart');
    body = MediaCorner(p.lesson);
  } else if (p.view === 'news') {
    current = 'news';
    title = t('site.site.news');
    body = h('div', {}, h('section', { class: 'site-hero' }, h('h1', {}, t('site.site.news'))), NewsList(content.articles));
  } else if (stationHome) {
    // The station is this site's front page: a client that is just a podcast station.
    title = pod.station.name;
    body = StationHome(ctx);
  } else if (homeKind === 'page' && site.home.slug && content.bySlug(site.home.slug)) {
    const pg = content.bySlug(site.home.slug);
    title = pg.title;
    body = Article(pg, embed);
    editable = canLiveEdit() ? pg : null;
  } else body = Home(site, content, hasStation, ctx);

  document.title = title ? `${title} · ${org.name}` : org.name;
  const navLink = (key, href, label) => h('a', { href, 'aria-current': current === key ? 'page' : null }, label);
  const look = designOf(site, { station: onStation ? pod.station : null });
  const isHome = body?.classList?.contains('site-home') || body?.classList?.contains('portal-home');
  // The Nordic hero enters once per page load; later redraws (live data, a designer's change) stay still.
  if (!entered) { entered = true; document.body.classList.add('nd-enter'); setTimeout(() => document.body.classList.remove('nd-enter'), 1200); }
  document.body.classList.add(`tpl-${look.template}`, `col-${look.collection}`, `look-hero-${look.hero}`, `look-type-${look.type}`, `head-${look.header}`, ...(isHome ? ['is-home'] : []), ...(portal ? ['site-portal'] : []), ...(params().frame === '1' ? ['site-framed'] : []));
  // Inner pages wear a slim strip of the banner under the header.
  const strip = !isHome && !body?.classList?.contains('station-home') && site && !(portal && !staffView) ? Masthead({ ...look.masthead, height: 's' }, { cls: 'site-strip' }) : null;
  const board = portal && staffView ? boardDocs() : null;

  root.replaceChildren(
    // replaceChildren would print a bare false, so an empty string when there's no banner.
    !staffView || params().frame === '1' ? '' : h('div', { class: 'preview-banner' }, portal ? t('site.banner.portal', { site: site.name }) : isHosted() ? t('site.banner.signedIn') : t('site.banner.sample'), ' ', h('a', { href: linkTo('pages') }, t('site.site.backToDashi')),
      editable && h('span', { class: 'live-edit' },
        h('button', { type: 'button', class: `live-edit-toggle${liveEdit ? ' on' : ''}`, role: 'switch', 'aria-checked': String(liveEdit), onclick: () => setLiveEdit(!liveEdit) }, h('span', { class: 'live-edit-knob' }), liveEdit ? t('site.site.editingThisPage') : t('site.site.editThisPage')),
        liveEdit && h('a', { href: linkTo('pages', `#${editable.id}`) }, t('site.site.moreInThePageEditor')))),
    h('header', { class: 'site-head' },
      h('div', { class: 'inner' },
        h('a', { class: 'site-brand', href: link({}) }, Logo(org, 36), h('span', {}, h('strong', {}, org.name), portal && h('small', {}, icon('lock', 11), site.name))),
        board && h('nav', { class: 'site-nav', 'aria-label': site.name },
          navLink('home', link({}), t('site.site.home')),
          board.governance.length > 0 && navLink('governance', link({ view: 'governance' }), t('site.site.governance')),
          board.minutes.length > 0 && navLink('minutes', link({ view: 'minutes' }), t('site.site.minutes')),
          board.finance.length > 0 && navLink('finance', link({ view: 'finance' }), t('site.site.finance')),
          resourcesOn(docs.resources, id).length > 0 && navLink('resources', link({ view: RESOURCES_VIEW }), t('site.nav.resources'))),
        site?.visibility === 'public' && h('nav', { class: 'site-nav', 'aria-label': site.name },
          navLink('home', link({}), t('site.site.home')),
          content.nav.map((pg) => navLink(`page:${pg.slug}`, link({ page: pg.slug }), pg.title)),
          content.articles.length > 0 && navLink('news', link({ view: 'news' }), t('site.site.news')),
          resourcesOn(docs.resources, id).length > 0 && navLink('resources', link({ view: RESOURCES_VIEW }), t('site.nav.resources')),
          plansHere.length > 0 && navLink('plan', link({ plan: plansHere[0].id }), t('site.nav.ourPlan')),
          // When the station is the homepage, Home is the station: no second link to it.
          hasStation && homeKind !== 'station' && navLink('station', link({ view: 'station' }), pod.station.name),
          media(id)?.corner && navLink('media', link({ view: 'media' }), t('site.site.mediaSmart'))),
        publicSites.length > 1 && h('details', { class: 'site-switch' },
          h('summary', { 'aria-label': t('site.site.ourOtherSites'), title: t('site.site.ourSites') }, icon('globe', 17), h('span', { class: 'site-switch-label' }, t('site.site.ourSites')), icon('chevronDown', 12)),
          h('div', { class: 'site-switch-menu', role: 'menu' },
            h('p', {}, t('site.site.ourSites')),
            publicSites.map((s) => h('a', { role: 'menuitem', href: `?site=${s.id}`, 'aria-current': s.id === id ? 'page' : null },
              h('strong', {}, s.name), s.shows && h('small', {}, s.shows))))))),
    strip ?? '',
    h('main', { class: 'site-main' }, body),
    h('footer', { class: 'site-foot' },
      h('div', {}, h('a', { class: 'site-brand foot', href: link({}) }, Logo(org, 30), h('strong', {}, org.name)), org.description && h('p', {}, org.description),
        publicSites.length > 1 && h('p', { class: 'foot-sites' }, publicSites.map((s2) => h('a', { href: `?site=${s2.id}` }, s2.name)))),
      h('address', {},
        org.contact.address && h('div', {}, org.contact.address),
        org.contact.email && h('div', {}, h('a', { href: `mailto:${org.contact.email}` }, org.contact.email)),
        org.contact.phone && h('div', {}, org.contact.phone)),
      h('p', { class: 'site-small' }, t('site.site.everyChartHasATable'),
        isHosted() && !staffView && [' · ', h('a', { href: '/login.html?next=/index.html' }, t('site.site.staffSignIn'))])),
  );
  // One line of links that never runs off the edge: what doesn't fit goes under More (alpha 0.4).
  fitNav(root.querySelector('.site-head .site-nav'));
}

function Home(site, content, hasStation, ctx) {
  const shown = Object.values(docs.dashboards.dashboards).filter((d) => d.siteId === site.id && d.visibility === 'public');
  const mine = (coll) => Object.values(docs.dashboards[coll] ?? {}).filter((x) => x.siteId === site.id && x.visibility === 'public');
  const calcs = mine('calculators');
  const stories = mine('stories');
  const latest = hasStation ? Object.values(ctx.doc.episodes).filter((e) => published(e, now)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0] : null;
  const plan = Object.values(docs.plandocs.docs).find((d) => d.siteId === site.id && isLivePlan(d));
  const firstPage = content.nav[0];
  const glance = AtAGlance(shown);
  const design = designOf(site);
  return h('div', { class: 'site-home' },
    h('section', { class: `site-hero home${design.masthead.preset === 'none' ? ' no-media' : ''}` },
      h('div', { class: 'site-hero-text' },
        // The org's mark as a profile picture: only the Nordic Stream template shows it.
        h('span', { class: 'site-hero-avatar', 'aria-hidden': 'true' }, Logo(docs.org, 96)),
        h('p', { class: 'site-eyebrow' }, site.id === firstSite() ? site.name : docs.org.name),
        h('h1', {}, site.id === firstSite() ? docs.org.mission || site.name : site.name),
        h('p', {}, site.id === firstSite() ? docs.org.description || '' : docs.org.mission || '', site.shows ? ` ${t('site.shares', { what: `${site.shows.charAt(0).toLowerCase()}${site.shows.slice(1)}` })}` : ''),
        h('div', { class: 'site-hero-actions' },
          firstPage && h('a', { class: 'btn btn-primary', href: link({ page: firstPage.slug }) }, firstPage.title),
          plan && h('a', { class: 'btn btn-ghost', href: link({ plan: plan.id }) }, t('site.site.readOurPlan')),
          hasStation && h('a', { class: 'btn btn-ghost', href: link({ view: 'station' }) }, icon('mic', 15), ctx.doc.station.name)),
        shown.length > 0 && h('p', { class: 'live-dot' }, t('site.site.liveProgramDataUpdatedAs'))),
      Masthead(design.masthead, { cls: 'site-hero-media' })),
    glance,
    (content.articles.length > 0 || latest) && h('section', { class: 'site-band home-teasers' },
      content.articles.length > 0 && h('div', {},
        h('div', { class: 'section-head' }, h('h2', {}, t('site.site.latestNews')), h('a', { href: link({ view: 'news' }) }, t('site.site.allNews'))),
        NewsList(content.articles.slice(0, 3))),
      latest && h('div', {},
        h('div', { class: 'section-head' }, h('h2', {}, t('site.site.newOnTheStation')), h('a', { href: link({ view: 'station' }) }, t('site.site.allShows'))),
        EpisodeCard(ctx, latest, { embed: true }))),
    stories.length > 0 && h('section', { class: 'story-teasers' },
      h('div', { class: 'section-head' }, h('h2', {}, t('site.site.storiesFromTheData'))),
      h('div', { class: 'news-list' }, stories.map((s) => h('a', { class: 'news-card story-card', href: link({ story: s.id }) },
        h('small', { class: 'muted' }, t(s.steps.some((st) => st.audio) ? 'site.stepsAudio' : 'site.steps', { n: s.steps.length })),
        h('strong', {}, s.title), s.summary && h('span', {}, s.summary))))),
    shown.map((d) => h('div', { class: 'site-dash' }, dashboard(d), Forms(site.id, 'dashboards'))),
    shown.length > 0 && media(site.id)?.onDashboards && ChartTip(),
    calcs.map((c) => { const v = CalculatorView(c, docs); v.id = c.id; return h('div', { class: 'site-band soft' }, v); }),
    Forms(site.id, 'home'),
    !shown.length && !calcs.length && !stories.length && !content.articles.length && !latest && h('p', { class: 'empty' }, t('site.site.nothingIsPublishedHereYet')));
}

/** Up to four headline numbers from the site's dashboards, as a strip under the hero. */
function AtAGlance(dashes) {
  const index = measureIndex(docs.strategy);
  const ids = [...new Set(dashes.flatMap((d) => d.widgets.filter((w) => w.type === 'kpi').map((w) => w.measureId)))].slice(0, 4);
  const facts = ids.map((id) => ({ m: index[id], f: index[id] && measureFacts(index[id], seriesOf(id, docs.data)) })).filter((x) => x.f);
  if (!facts.length) return null;
  const pct = (v) => fmt.number(v / 100, { style: 'percent', maximumFractionDigits: 1 });
  const show = (v, unit = '') => (unit.startsWith('%') ? pct(+v) : Math.abs(v) >= 10000 ? fmt.number(v, { notation: 'compact', maximumFractionDigits: v >= 100000 ? 0 : 1 }) : fmt.number(v));
  return h('section', { class: 'site-glance', 'aria-label': t('site.site.atAGlance') },
    facts.map(({ m, f }) => h('div', { class: 'glance' },
      h('strong', {}, show(f.value, m.unit), !m.unit.startsWith('%') && h('small', {}, m.unit.replace(/\s*\/\s*(yr|y)$/, ` ${t('site.perYear')}`).replace(/\s*\/\s*mo(nth)?$/, ` ${t('site.perMonth')}`))),
      h('span', {}, m.name),
      f.change != null && h('em', { class: f.change >= 0 ? 'up' : 'down' }, `${f.change >= 0 ? '▲' : '▼'} ${t('site.yearAgo', { percent: pct(Math.abs(f.change)) })}`))));
}

/** The latest published version of a plan doc (alpha 0.3: the release, never the designer's draft). */
function PlanView(pd) {
  const make = () => PlanDocument(pd, pd.snapshot, { palette: pd.palette || docs.org.theme?.palette });
  if (params().print === '1') setTimeout(() => printPlan(make(), pd.snapshot.plan.title), 600);
  return h('div', { class: 'site-plan' },
    h('div', { class: 'site-plan-bar' },
      h('span', { class: 'muted small' }, t(pd.release?.version > 1 ? 'site.publishedVersion' : 'site.published', { date: short(pd.publishedAt), version: pd.release?.version })),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => printPlan(make(), pd.snapshot.plan.title) }, icon('download', 15), t('site.site.downloadAsPdf'))),
    make());
}

let artTiles = false;
let entered = false;
const TILE_ART = ['contours', 'hills', 'tide', 'canopy', 'river', 'prairie'];
function NewsList(articles) {
  if (!articles.length) return h('p', { class: 'empty' }, t('site.site.noNewsYet'));
  return h('div', { class: 'news-list' }, articles.map((a, i) =>
    h('a', { class: 'news-card', href: link({ page: a.slug }) },
      a.cover ? h('img', { src: a.cover, alt: '' }) : artTiles && Masthead({ preset: TILE_ART[i % TILE_ART.length], height: 'm' }, { cls: 'news-card-art' }),
      h('small', { class: 'muted' }, short(a.publishedAt)),
      h('strong', {}, a.title),
      a.summary && h('span', {}, a.summary))));
}

function Article(pg, embed) {
  if (liveEdit && canLiveEdit() && docs.pages.pages[pg.id]) return LiveArticle(pg, embed);
  const author = docs.org.staff[pg.authorId];
  return h('article', { class: `site-article ${pg.kind}` },
    h('header', {},
      pg.kind === 'article' && h('p', { class: 'crumbs' }, h('a', { href: link({ view: 'news' }) }, t('site.site.news'))),
      h('h1', {}, pg.title),
      pg.kind === 'article' && h('p', { class: 'byline' }, author && Avatar(author, 24), author?.name, author && ' · ', short(pg.publishedAt)),
      pg.summary && pg.kind === 'article' && h('p', { class: 'lede' }, pg.summary)),
    pg.cover && h('img', { class: 'article-cover', src: pg.cover, alt: '' }),
    Markdown(pg.body, { embed }),
    pg.kind === 'article' && media(siteId())?.onArticles && FactCheckTip(`${pg.title} ${pg.summary ?? ''} ${pg.body ?? ''}`));
}

/** A page in live edit: the same page, its title and blocks editable in place. Saves as it goes. */
function LiveArticle(pg, embed) {
  const embeds = [
    ...Object.values(docs.dashboards.dashboards).filter((d) => d.visibility === 'public').map((d) => ({ code: `[[dashboard:${d.id}]]`, label: t('site.embed.dashboard', { title: d.title }) })),
    ...Object.values(docs.dashboards.stories ?? {}).filter((d) => d.visibility === 'public').map((d) => ({ code: `[[story:${d.id}]]`, label: t('site.embed.story', { title: d.title }) })),
    ...Object.values(docs.podcasts.podcasts ?? {}).map((d) => ({ code: `[[show:${d.id}]]`, label: t('site.embed.podcast', { title: d.title }) })),
    ...(pluginOn(docs.org, 'place') && docs.place ? [{ code: '[[map:place]]', label: t('site.embed.map', { title: t('site.publicMap.mapTitle') }) },
      ...Object.values(docs.place.data ?? {}).map((l) => ({ code: `[[map:${l.id}]]`, label: t('site.embed.map', { title: l.name }) }))] : []),
  ];
  return h('article', { class: `site-article ${pg.kind} live` },
    pg.cover && h('img', { class: 'article-cover', src: pg.cover, alt: '' }),
    BlockEditor({ title: pg.title, body: pg.body ?? '', embed, embeds, onChange: ({ title, body }) => {
      Object.assign(docs.pages.pages[pg.id], { title, body });
      saveDoc('pages', docs.pages);
    } }));
}

/* ---------------------------------------------------------------- Members-only portals (the board) */
const BOARD_KINDS = [
  { id: 'governance', label: t('site.site.governance'), blurb: t('site.site.byLawsTheBoardHandbook'), icon: 'scales' },
  { id: 'minutes', label: t('site.site.minutes'), blurb: t('site.site.everyBoardMeetingNewestFirst'), icon: 'notePencil' },
  { id: 'finance', label: t('site.site.finance'), blurb: t('site.site.quarterlyFinanceSummariesAndThe'), icon: 'chart' },
];
/** The library's board documents, by kind, newest first. */
function boardDocs() {
  const items = Object.values(docs.library.items ?? {}).filter((it) => (it.tags ?? []).includes('board'))
    .sort((a, b) => String(b.meta.issued ?? '').localeCompare(String(a.meta.issued ?? '')) || a.meta.title.localeCompare(b.meta.title));
  const of = (tag) => items.filter((it) => it.tags.includes(tag));
  return { all: items, governance: of('governance'), minutes: of('minutes'), finance: of('finance') };
}
const dateWords = (issued) => (/^\d{4}-\d\d-\d\d$/.test(issued ?? '') ? new Date(`${issued}T12:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : issued || '');
const docHref = (it) => (it.kind === 'link' || it.kind === 'gdoc' ? it.url : it.file?.url ?? it.url ?? null);

function DocRow(it) {
  const external = it.kind !== 'doc' && docHref(it);
  return h('a', { class: 'portal-doc', href: external || link({ doc: it.id }), target: external ? '_blank' : null, rel: external ? 'noopener' : null },
    h('span', { class: 'portal-doc-icon' }, icon(it.tags.includes('minutes') ? 'notePencil' : it.tags.includes('finance') ? 'chart' : it.kind === 'doc' ? 'fileText' : 'file', 18)),
    h('span', { class: 'portal-doc-text' }, h('strong', {}, it.meta.title || t('site.site.untitled')), h('small', {}, [dateWords(it.meta.issued), formatLabel(it)].filter(Boolean).join(' · ')),
      it.meta.abstract && h('span', {}, it.meta.abstract)),
    h('span', { class: 'portal-doc-go' }, icon('chevronRight', 16)));
}

function SignIn(site) {
  return h('section', { class: 'portal-signin' },
    h('span', { class: 'portal-lock' }, icon('lock', 28)),
    h('h1', {}, site.name),
    h('p', {}, t('site.portal.for', { site: site.name, org: docs.org.name })),
    isHosted() && h('a', { class: 'btn btn-primary', href: `/login.html?next=${encodeURIComponent(location.pathname + location.search)}` }, t('site.site.signIn')),
    h('p', { class: 'site-small' }, t('site.site.lookingForOurPublicReporting'), h('a', { href: `?site=${firstSite()}` }, t('site.site.visitOurPublicSite')), '.'));
}

function BoardHome(site) {
  const b = boardDocs();
  const dashes = Object.values(docs.dashboards.dashboards).filter((d) => d.siteId === site.id);
  const me = docs.org.staff[session()?.staffId] ?? null;
  const latestMinutes = b.minutes[0];
  const handbook = b.governance.find((it) => /handbook/i.test(it.meta.title)) ?? b.governance[0];
  const finance = b.finance.find((it) => /summary/i.test(it.meta.title)) ?? b.finance[0];
  return h('div', { class: 'portal-home' },
    h('section', { class: 'site-hero home portal' },
      h('div', { class: 'site-hero-text' },
      h('p', { class: 'site-eyebrow' }, icon('lock', 13), t('site.site.membersOnly')),
      h('h1', {}, me ? `Welcome, ${me.name.split(' ')[0]}` : `${site.name}`),
      h('p', {}, t('site.portal.everything'))),
      Masthead(designOf(site).masthead, { cls: 'site-hero-media' }),
      h('div', { class: 'portal-quick' },
        latestMinutes && h('a', { href: link({ doc: latestMinutes.id }) }, h('small', {}, t('site.site.latestMinutes')), h('strong', {}, dateWords(latestMinutes.meta.issued))),
        finance && h('a', { href: link({ doc: finance.id }) }, h('small', {}, t('site.site.latestFinanceSummary')), h('strong', {}, finance.meta.title.replace(/^Finance summary,\s*/, ''))),
        handbook && h('a', { href: link({ doc: handbook.id }) }, h('small', {}, t('site.site.newToTheBoard')), h('strong', {}, handbook.meta.title)))),
    dashes.map((d) => h('div', { class: 'site-dash' }, dashboard(d))),
    h('section', { class: 'portal-kinds' }, BOARD_KINDS.map((k) => {
      const list = b[k.id];
      return h('a', { class: 'portal-kind', href: link({ view: k.id }) },
        h('span', { class: 'portal-kind-icon' }, icon(k.icon, 22)),
        h('strong', {}, k.label), h('span', {}, k.blurb),
        h('small', {}, list.length ? t('site.portal.docs', { n: list.length, date: dateWords(list[0].meta.issued) }) : t('site.site.nothingYet')));
    })),
    Forms(site.id, 'home', { members: true }),
    !isHosted() || session()?.canEdit ? h('p', { class: 'site-small portal-staff' }, t('site.site.staffBoardDocumentsAreLibrary'), h('a', { href: linkTo('library', '#tag/board') }, t('site.site.manageThemInTheLibrary')), '.') : '');
}

function BoardPage(site, p, current, title) {
  const b = boardDocs();
  if (p.doc) {
    const it = docs.library.items?.[p.doc];
    if (!it || !(it.tags ?? []).includes('board')) return { current, title: t('site.site.notFound'), body: h('p', { class: 'empty' }, t('site.site.thatDocumentIsNotHere')) };
    const kind = BOARD_KINDS.find((k) => it.tags.includes(k.id)) ?? BOARD_KINDS[0];
    const list = b[kind.id];
    const i = list.indexOf(it);
    const href = docHref(it);
    return { current: kind.id, title: it.meta.title, body: h('article', { class: 'site-article portal-article' },
      h('header', {},
        h('p', { class: 'crumbs' }, h('a', { href: link({}) }, t('site.site.home')), ' / ', h('a', { href: link({ view: kind.id }) }, kind.label)),
        h('h1', {}, it.meta.title),
        h('p', { class: 'byline' }, [dateWords(it.meta.issued), (it.meta.creators ?? []).map((c) => c.literal ?? [c.given, c.family].filter(Boolean).join(' ')).join(', ')].filter(Boolean).join(' · '))),
      it.kind === 'doc' ? Markdown(it.body ?? '') : h('p', {}, it.meta.abstract ?? '', href && [' ', h('a', { class: 'btn btn-sm btn-primary', href, target: '_blank', rel: 'noopener' }, icon('download', 14), t('site.site.openTheDocument'))]),
      h('nav', { class: 'portal-pager' },
        i > 0 ? h('a', { href: link({ doc: list[i - 1].id }) }, h('small', {}, t('site.site.newer')), list[i - 1].meta.title) : h('span'),
        i < list.length - 1 ? h('a', { class: 'next', href: link({ doc: list[i + 1].id }) }, h('small', {}, t('site.site.older')), list[i + 1].meta.title) : h('span')),
      h('div', { class: 'portal-doc-tools' },
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => print() }, icon('download', 14), t('site.site.printOrSaveAsPdf')),
        (!isHosted() || session()?.canEdit) && h('a', { class: 'btn btn-sm btn-ghost', href: linkTo('library', `#item/${it.id}`) }, icon('pencil', 14), t('site.site.editInTheLibrary')))) };
  }
  const kind = BOARD_KINDS.find((k) => k.id === p.view);
  if (!kind) return { current, title, body: BoardHome(site) };
  const list = b[kind.id];
  const results = h('div', { class: 'portal-list' });
  const draw = (q = '') => {
    const term = q.trim().toLowerCase();
    const shown = list.filter((it) => !term || `${it.meta.title} ${it.meta.abstract ?? ''} ${it.body ?? ''}`.toLowerCase().includes(term));
    if (kind.id === 'minutes') {
      const years = [...new Set(shown.map((it) => yearOf(it.meta.issued)))];
      results.replaceChildren(...years.map((y) => h('section', { class: 'portal-year' }, h('h2', {}, y), h('div', { class: 'portal-docs' }, shown.filter((it) => yearOf(it.meta.issued) === y).map(DocRow)))));
    } else results.replaceChildren(h('div', { class: 'portal-docs' }, shown.map(DocRow)));
    if (!shown.length) results.replaceChildren(h('p', { class: 'empty' }, term ? t('site.site.nothingMatches') : t('site.site.nothingHereYet')));
  };
  draw();
  return { current: kind.id, title: kind.label, body: h('div', {},
    h('section', { class: 'site-hero portal slim' }, h('p', { class: 'crumbs' }, h('a', { href: link({}) }, t('site.site.home'))), h('h1', {}, kind.label), h('p', {}, kind.blurb)),
    list.length > 4 && h('label', { class: 'portal-search' }, icon('search', 16), h('input', { type: 'search', placeholder: kind.id === 'minutes' ? t('site.site.searchTheMinutesADecision') : t('site.portal.search', { what: kind.label.toLowerCase() }), oninput: (e) => draw(e.target.value) })),
    results) };
}

/* ---------------------------------------------------------------- Community pages (shared Place map) */
const wheelHex = (id) => WHEEL.find((w) => w.id === id)?.hex ?? '#56657f';
/**
 * One member community, made from the public map: the networks it's in (and
 * who, and where that comes from), its peers nearest first, a small map, and
 * any forms placed on community pages ("Is this right?").
 */
function CommunityPage(site, pl) {
  const pub = docs.place;
  const mine = placeMemberships(pub, pl.id);
  const layerIds = new Set(mine.map((x) => x.layer.id));
  const region = pub.places[pl.within];
  const peers = Object.values(pub.places)
    .filter((q) => q.id !== pl.id && placeMemberships(pub, q.id).some((x) => layerIds.has(x.layer.id)))
    .map((q) => ({ q, km: kmBetween(pl.geo, q.geo) })).sort((a, b) => a.km - b.km).slice(0, 6);
  const withMap = Object.values(docs.pages.pages).filter((pg) => pg.siteId === site.id && /\[\[map:place\]\]/.test(pg.body ?? '') && pg.status === 'published');
  // The map page, not the home page that also shows it.
  const home = withMap.find((pg) => pg.slug !== site.home?.slug) ?? null;
  return h('article', { class: 'site-article page community-page' },
    h('header', {},
      h('p', { class: 'crumbs' }, h('a', { href: link({}) }, t('site.site.home')), home && [' · ', h('a', { href: link({ page: home.slug }) }, home.title)]),
      h('p', { class: 'site-eyebrow' }, kindLabel(pl.kind), region ? ` · ${region.name}` : ''),
      h('h1', {}, pl.name)),
    h('section', { class: 'community-nets' },
      h('h2', {}, mine.length === 1 ? t('site.site.itsNetwork') : t('site.site.itsNetworks')),
      mine.length ? h('ul', {}, mine.map(({ layer, props }) => h('li', { style: `--c:${wheelHex(layer.colour)}` },
        h('strong', {}, layer.name),
        props.organisations && h('span', {}, props.organisations),
        h('small', { class: 'muted' }, props.basis ?? '', props.source && [' · ', h('a', { href: props.source, target: '_blank', rel: 'noopener' }, t('site.site.source'))])))) : h('p', { class: 'muted' }, t('site.site.notInANetworkOn'))),
    PublicMap({ ...pub, view: { ...(pub.view ?? {}), lat: pl.geo.lat, lng: pl.geo.lng, zoom: Math.max(pub.view?.regionZoom ?? 5, 5) } }, 'place', { link, focus: pl.id }),
    peers.length > 0 && h('section', { class: 'community-peers' },
      h('h2', {}, t('site.site.peersNearestBy')),
      h('p', { class: 'muted' }, t('site.site.communitiesInTheSameNetworks')),
      h('ul', {}, peers.map(({ q, km }) => h('li', {}, h('a', { href: link({ place: q.id }) }, q.name), h('small', { class: 'muted' }, ` ${km < 10 ? 'close by' : `${Math.round(km).toLocaleString(locale())} km`}`))))),
    Forms(site.id, 'community'));
}

/* ---------------------------------------------------------------- Feedback forms */
function Forms(siteId, place, { members = false } = {}) {
  const list = formsAt(docs.dashboards.forms, siteId, place, { members: members || (staffView && docs.org.sites[siteId]?.visibility === 'private') });
  return list.length ? list.map(FeedbackCard) : null;
}
function FeedbackCard(form) {
  // The same form the designer edits, ready to answer.
  return FormView(form, { onSubmit: async (answers) => {
    const r = cleanResponse(form, answers, { siteId: form.siteId });
    if (!r) throw new Error(t('site.site.answerAtLeastOneQuestion'));
    if (isHosted()) {
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify({ formId: form.id, answers }) });
      if (!res.ok) throw new Error((await res.json()).error ?? t('site.notSent'));
    } else {
      const fb = migrateFeedback(loadDoc('feedback'));
      fb.responses[r.id] = r;
      saveDoc('feedback', fb);
    }
  } });
}

/* Critique on the public site: prompts that help visitors read what we publish. */
function FactCheckTip(text) {
  const lessons = lessonsOf(docs.critical);
  const l = suggestFor(text, lessons);
  return h('aside', { class: 'cm-site-tip' },
    h('strong', {}, icon('news', 16), t('site.site.readItLikeAFact')),
    h('ol', { class: 'cm-site-stc' }, STOP_THINK_CHECK.map((s) => h('li', {}, h('b', {}, s.label), ' ', s.text))),
    l && media(siteId())?.corner && h('p', { class: 'small' }, t('site.site.tryTheLesson'), h('a', { href: link({ view: 'media', lesson: l.id }) }, l.title), '.'));
}
function ChartTip() {
  const l = lessonsOf(docs.critical).find((x) => (x.tags ?? []).includes('charts'));
  return h('aside', { class: 'cm-site-tip' },
    h('strong', {}, icon('chart', 16), t('site.site.howToReadAChart')),
    h('p', {}, t('site.site.lookAtTheAxisDoes')),
    l && media(siteId())?.corner && h('p', { class: 'small' }, t('site.site.moreInTheLesson'), h('a', { href: link({ view: 'media', lesson: l.id }) }, l.title), '.'));
}
function MediaCorner(lessonId) {
  const lessons = lessonsOf(docs.critical);
  const l = lessons.find((x) => x.id === lessonId);
  if (l) {
    return h('article', { class: 'site-article cm-site-lesson' },
      h('header', {}, h('p', { class: 'crumbs' }, h('a', { href: link({ view: 'media' }) }, t('site.site.mediaSmart'))), h('h1', {}, l.title), h('p', { class: 'lede' }, l.takeAway)),
      h('h2', {}, t('site.site.whatItIsFor')), h('ul', {}, (l.aims ?? []).map((a) => h('li', {}, a))),
      h('h2', {}, t('site.site.startHere')), h('p', {}, l.warmUp),
      h('h2', {}, t('site.site.tryThis')), h('p', {}, l.activity),
      (l.talk ?? []).length > 0 && [h('h2', {}, t('site.site.talkAboutIt')), h('ul', {}, l.talk.map((q) => h('li', {}, q)))],
      l.stem && [h('h2', {}, t('site.site.forStemLearners')), h('p', {}, l.stem)],
      h('p', { class: 'site-small' }, t('site.site.after'), h('a', { href: CREDIT.url, target: '_blank', rel: 'noopener' }, t('site.site.nalasFactsMatter')), t('site.ownWords')));
  }
  return h('div', { class: 'cm-site-corner' },
    h('section', { class: 'site-hero' }, h('h1', {}, t('site.site.mediaSmart')), h('p', {}, t('site.site.waysToReadTheNews'))),
    h('section', { class: 'cm-site-stc-big' }, STOP_THINK_CHECK.map((s, i) => h('div', { class: `s${i}` }, h('strong', {}, s.label), h('p', {}, s.text)))),
    h('div', { class: 'section-head' }, h('h2', {}, t('site.site.lessons'))),
    h('div', { class: 'news-list' }, lessons.map((x) => h('a', { class: 'news-card', href: link({ view: 'media', lesson: x.id }) }, h('small', { class: 'muted' }, t('site.lesson', { num: String(x.n), minutes: x.minutes ?? 60 })), h('strong', {}, x.title), h('span', {}, x.takeAway)))),
    h('div', { class: 'section-head' }, h('h2', {}, t('site.site.sixQuestionsToAsk'))),
    h('div', { class: 'cm-site-six' }, SIX_QUESTIONS.map((q) => h('div', {}, h('b', {}, q.q), h('p', {}, q.text)))),
    h('div', { class: 'section-head' }, h('h2', {}, t('site.site.traceAClaim'))),
    h('ol', { class: 'cm-site-trace' }, TRACE.map((tt) => h('li', {}, h('b', {}, tt.label), ' ', tt.text))),
    h('p', { class: 'site-small' }, t('site.site.ourLessonsFollowTheShape'), h('a', { href: CREDIT.url, target: '_blank', rel: 'noopener' }, CREDIT.title), ' (', CREDIT.by, t('site.site.andUse'), h('a', { href: CREDIT.also.url, target: '_blank', rel: 'noopener' }, CREDIT.also.title), t('site.site.from'), CREDIT.also.by, '.'));
}

// Move between the site's pages without a reload, so the player keeps playing.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.download || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname || !url.search) return;
  e.preventDefault();
  history.pushState(null, '', url);
  render();
  scrollTo(0, 0);
});
window.addEventListener('popstate', render);
// A see-through header turns solid once the page scrolls under it.
addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 24), { passive: true });
// Look and feel previews send the org's design as it changes, so the preview follows without a reload.
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'dashi:org' || !e.data.org) return;
  docs.org = e.data.org;
  render();
});
// The toolbox designer (Web → Resources) sends the resources document the same way.
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'dashi:resources' || !e.data.doc) return;
  docs.resources = migrateResources(e.data.doc);
  render();
});
// The station designer (Listen → Public station) sends the station the same way.
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'dashi:podcasts' || !e.data.doc) return;
  docs.podcasts = migratePodcasts(e.data.doc);
  render();
});

onDocChange('dashboards', (doc) => { docs.dashboards = migrateDashboards(doc); render(); });
onDocChange('data', (doc) => { docs.data = doc; render(); });
onDocChange('strategy', (doc) => { docs.strategy = migrateStrategy(doc); render(); });
onDocChange('org', (doc) => { docs.org = doc; render(); });
onDocChange('podcasts', (doc) => { docs.podcasts = migratePodcasts(doc); render(); });
onDocChange('resources', (doc) => { docs.resources = migrateResources(doc); render(); });
// While a page is being edited live, the editor holds the words: someone else's save waits for Done.
onDocChange('pages', (doc) => { docs.pages = migratePages(doc); if (!(liveEdit && document.querySelector('.be'))) render(); });
onDocChange('library', (doc) => { if (staffMember()) { docs.library = migrateLibrary(doc); render(); } });
onDocChange(CRITICAL_DOC, (doc) => { docs.critical = migrateCritical(doc); render(); });
render();
// ?plan=…&pdf=1 opens a plan ready to save as PDF.
if (params().plan && params().pdf) setTimeout(() => document.querySelector('.site-plan-bar .btn')?.click(), 600);
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
window.site = { docs, player, render };
