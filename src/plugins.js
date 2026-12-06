/**
 * The plugins: the tools an org can switch on for its dashboard. A plugin
 * is a page (an .html file) plus its modules. To add one, make the page,
 * then add an entry here; it shows up on the dashboard, in the header and
 * in Organisation settings, where an org can switch it off.
 *
 * `short` is its label in the header, beside its icon.
 * `tone` is the plugin's own colour: its icon in the header, and the
 * buttons, links and highlights on its pages.
 * `core: true` plugins can't be switched off.
 * `stats(docs)` returns a short line for the dashboard card from the
 * loaded documents (see platform/docs.js loadAll).
 * `owns` are the documents only this plugin changes; `reads` the ones it
 * may read but never change. The server enforces both (platform/access.js):
 * someone who can't use a plugin never gets its documents beyond what the
 * public site shows. `parent` makes a sub-plugin: it lives inside its
 * parent and is only usable when the parent is. `superOnly` keeps a plugin
 * to the platform admin: a personal experiment nobody else sees or reads.
 */
import { chosenBy, orgHas, canUse, usable } from './platform/access.js';
import { t, currentLanguage } from './i18n/index.js';

const count = (o) => Object.keys(o ?? {}).length;
/**
 * A dashboard card's stats line from parts: ['maps', 3] counts with a plural,
 * 'notSetUp' is a plain phrase, X adds "experimental". Joined with " · ".
 */
const X = 'experimental';
const st = (...parts) => parts.map((p) => (Array.isArray(p) ? t(`plugins.stat.${p[0]}`, { n: p[1] }) : t(`plugins.stat.${p}`))).join(' · ');

/** The built-in plugins' tones before the alpha 0.3 colour wheel. */
const LEGACY_TONES = new Set(['#13897a', '#0f7f9c', '#3d63dd', '#7a4cc4', '#c25a14', '#c03a64', '#7a5a2f', '#2f6f8f', '#3a8a3f']);


/**
 * A plugin's name, short name or blurb in the page's language (alpha 0.9). English
 * keeps what the code or the platform's registry says; other languages use the
 * catalogue's `plugins.<kind>.<id>` where there is one.
 */
const translated = currentLanguage() !== 'en';
const local = (kind, id, fallback) => {
  if (!translated) return fallback;
  const key = `plugins.${kind}.${id}`;
  const text = t(key);
  return text === key ? fallback : text;
};

export const PLUGINS = [
  {
    id: 'mapper',
    owns: ['maps', 'map/*', 'mapsnaps/*'],
    reads: ['library'],
    short: 'Ecosystem',
    tone: '#3e8fa6',
    name: 'Ecosystem',
    href: 'mapper.html',
    icon: 'sec-mapper',
    blurb: t('plugins.plugins.mapTheActorsAgentsRelationships'),
    stats: ({ maps, mapContents }) => {
      const actors = Object.values(mapContents ?? {}).reduce((n, m) => n + count(m.actors), 0);
      return st(['maps', count(maps?.maps)], ['actors', actors]);
    },
  },
  {
    id: 'assets',
    owns: ['assets'],
    reads: ['maps', 'map/*', 'library', 'strategy', 'dashboards', 'mobilize'],
    short: 'Assets',
    tone: '#2c4fa3',
    name: 'Assets',
    href: 'assets.html',
    icon: 'sec-assets',
    blurb: t('plugins.plugins.everythingYourOrganisationHasTo'),
    stats: ({ assets }) => {
      const items = Object.values(assets?.items ?? {});
      return st(['files', items.filter((i) => i.kind !== 'ref').length], ['collections', Object.keys(assets?.collections ?? {}).length]);
    },
  },
  {
    id: 'strategy',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: ['plan-framework'], up: ['measures'] },
    owns: ['strategy', 'plandocs'],
    reads: ['maps', 'map/*', 'data', 'dashboards', 'library', 'assets', 'mobilize'],
    short: 'Plan',
    tone: '#7b2fe8',
    name: 'Plan',
    href: 'strategy.html',
    icon: 'sec-strategy',
    blurb: t('plugins.plugins.fromMissionAndVisionTo'),
    stats: ({ strategy }) => {
      const nodes = Object.values(strategy.nodes);
      const open = nodes.filter((n) => n.type === 'task' && n.status !== 'done').length;
      return st(['plans', nodes.filter((n) => n.type === 'plan').length], ['workplans', nodes.filter((n) => n.type === 'workplan').length], ['openTasks', open]);
    },
  },
  {
    id: 'studio',
    parent: 'strategy',
    owns: ['studio'],
    reads: ['strategy', 'plandocs', 'maps', 'map/*', 'library'],
    short: 'Studio',
    tone: '#b05bd8',
    name: 'Planning Studio',
    href: 'studio.html',
    icon: 'sec-studio',
    blurb: t('plugins.plugins.facilitateStrategicPlanningOnlineA'),
    stats: ({ studio }) => st(['studioPlans', Object.keys(studio?.plans ?? {}).length], ['soarCards', Object.keys(studio?.cards ?? {}).length]),
  },
  {
    id: 'palette',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: [], up: [] },
    parent: 'pages',
    owns: ['dashboards', 'data', 'feedback'],
    reads: ['strategy', 'plandocs', 'library'],
    short: 'Data',
    tone: '#ef7f2d',
    name: 'Data Workbench',
    href: 'palette.html',
    icon: 'sec-data',
    blurb: t('plugins.plugins.miniToolsForBringingOthers'),
    stats: ({ dashboards }) => {
      const list = Object.values(dashboards?.dashboards ?? {});
      return st(['dashboards', list.length], ['published', list.filter((d) => d.visibility === 'public' && d.siteId).length]);
    },
  },
  {
    id: 'podcasts',
    owns: ['podcasts'],
    reads: [],
    short: 'Listen',
    tone: '#c8432f',
    name: 'Listen',
    href: 'podcasts.html',
    icon: 'sec-podcasts',
    blurb: t('plugins.plugins.yourOwnPodcastStationShows'),
    stats: ({ podcasts }) => {
      const shows = Object.values(podcasts?.podcasts ?? {});
      return st(['shows', shows.length], ['featured', shows.filter((s) => s.featured).length], ['episodes', Object.values(podcasts?.episodes ?? {}).filter((e) => e.status === 'published').length]);
    },
  },
  {
    id: 'library',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: ['folders'], up: ['folders'] },
    parent: 'assets',
    owns: ['library'],
    reads: ['maps', 'map/*', 'strategy', 'plandocs', 'data'],
    short: 'Library',
    tone: '#e35a2c',
    name: 'Library',
    href: 'library.html',
    icon: 'sec-library',
    blurb: t('plugins.plugins.yourDocumentsInOnePlace'),
    stats: ({ library }) => {
      const items = Object.values(library?.items ?? {});
      return st(['documents', items.length], ['dashiDocs', items.filter((d) => d.kind === 'doc').length], ['bibliographies', Object.keys(library?.bibs ?? {}).length]);
    },
  },
  {
    id: 'graph',
    // Alpha 0.4: out of experimental and out of Assets; a tab of Rhizome.
    parent: 'rhizome',
    owns: ['graph'],
    // The same as Assets reads, so the graph never opens a door Assets keeps shut.
    reads: ['assets', 'maps', 'map/*', 'library', 'strategy', 'dashboards', 'mobilize'],
    short: 'Graph',
    tone: '#e0705f',
    name: 'Graph',
    href: 'graph.html',
    icon: 'sec-graph',
    blurb: t('plugins.plugins.aTabOfRhizomeYour'),
    stats: ({ assets }) => st(['assetsLinked', Object.keys(assets?.items ?? {}).length]),
  },
  {
    id: 'rhizome',
    owns: ['rhizome'],
    // It reads across the org to find links between things; it never changes another plugin's documents.
    reads: ['maps', 'map/*', 'assets', 'library', 'strategy', 'studio', 'podcasts', 'graph', 'place'],
    short: 'Rhizome',
    tone: '#5f8f3e',
    name: 'Rhizome',
    href: 'rhizome.html',
    icon: 'sec-rhizome',
    experimental: true,
    // Off until an org switches it on, which starts its set-up run.
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalASystemsAnalysisToolbox'),
    stats: ({ rhizome }) => (rhizome?.setup?.calibrate ? t('plugins.stat.baseline', { date: String(rhizome.baseline?.at ?? '').slice(0, 10) }) : st('notSetUp', X)),
  },
  {
    id: 'teach',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: ['course'], up: ['course-results'] },
    owns: ['teach'],
    // Slideshow podcasts, assets and documents go into cartridges by reference; Teach never changes them.
    reads: ['podcasts', 'assets', 'library', 'strategy'],
    short: 'Teach',
    tone: '#c98a12',
    name: 'Teach',
    href: 'teach.html',
    icon: 'sec-teach',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalMakeCoursesWorkshopsAnd'),
    stats: ({ teach }) => { const cs = Object.values(teach?.cartridges ?? {}); return cs.length ? st(['cartridges', cs.length], ['published', cs.filter((c) => c.status === 'published').length], X) : st('noCartridges', X); },
  },
  {
    id: 'learn',
    owns: ['learn'],
    // It plays published cartridges and the shows inside them; it never changes Teach's or the station's documents.
    reads: ['teach', 'podcasts', 'library', 'assets'],
    short: 'Learn',
    tone: '#2a8c82',
    name: 'Learn',
    href: 'learn.html',
    icon: 'sec-learn',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalYourOwnLearningSpace'),
    stats: ({ learn }) => { const n = Object.values(learn?.people ?? {}).reduce((k, p) => k + Object.keys(p.enrolments ?? {}).length, 0); return st(['enrolments', n], X); },
  },
  {
    id: 'lyceum',
    // The platform's open commons of carts (server/lyceum.js): it owns no org document. Sharing goes through Teach;
    // copying hands the cart to Teach, which makes the draft.
    owns: [],
    reads: ['teach'],
    short: 'Lyceum',
    tone: '#3d6b8f',
    name: 'Lyceum',
    href: 'lyceum.html',
    icon: 'sec-lyceum',
    experimental: true,
    blurb: t('plugins.plugins.experimentalTheOpenCommonsOf'),
    stats: () => st('openCarts', X),
  },
  {
    id: 'place',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: [], up: ['places'] },
    owns: ['place'],
    // Pins point at other plugins' things by id; it reads them to name and place them, and never changes them.
    reads: ['maps', 'map/*', 'assets', 'library', 'strategy', 'studio', 'podcasts', 'rhizome'],
    short: 'Place',
    tone: '#f4a93b',
    name: 'Place',
    href: 'place.html',
    icon: 'sec-place',
    experimental: true,
    // Off until an org switches it on, like Rhizome.
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalYourWorkOnA'),
    stats: ({ place }) => (place?.places ? st(['places', count(place.places)], ['pins', count(place.pins)], X) : st('noPlaces', X)),
  },
  {
    id: 'eoviz',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: [], up: ['eco'] },
    owns: ['eco'],
    // Reads nothing of anyone else's: its sites, readings and files are its own.
    reads: [],
    short: 'EoViz',
    tone: '#2f8f5b',
    name: 'EoViz',
    href: 'eoviz.html',
    icon: 'sec-eoviz',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalTheEcoDataLens'),
    stats: ({ eco }) => (eco?.sites ? st(['sites', count(eco.sites)], ['dataFiles', count(eco.files)], X) : st('noData', X)),
  },
  {
    id: 'hub',
    // The federation itself (alpha 0.6): it publishes what the other plugins declare in network.down, and gathers what they share up.
    network: { down: [], up: [] },
    owns: ['hub'],
    // Reads the plan to line a branch's objectives up with the national framework, and Social for campaign kits; never changes them.
    reads: ['strategy', 'social'],
    short: 'Hub',
    tone: '#3d5a80',
    name: 'Hub',
    href: 'hub.html',
    icon: 'sec-hub',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalFederationsANationalOffice'),
    stats: ({ hub }) => (hub?.units && Object.keys(hub.units).length ? st(['offices', count(hub.units)], ['sentDown', count(hub.published)], X) : hub?.memberOf ? st('inFederation', X) : st('notInFederation', X)),
  },
  {
    id: 'convene',
    // Gatherings (alpha 0.6): national events reach every office through the federation, not through network.down.
    network: { down: [], up: [] },
    owns: ['convene'],
    reads: ['hub'],
    short: 'Convene',
    tone: '#7a4e8c',
    name: 'Convene',
    href: 'convene.html',
    icon: 'sec-convene',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalGatheringsForManyOrganisations'),
    stats: ({ convene }) => (convene?.events && Object.keys(convene.events).length ? st(['eventsHosted', count(convene.events)], X) : st('noEvents', X)),
  },
  {
    id: 'mobilize',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: [], up: ['knowledge', 'stories'] },
    owns: ['mobilize'],
    // Links to plan items, library sources and map actors (reach) by id; reads them to name them, never changes them.
    reads: ['strategy', 'library', 'assets', 'maps', 'map/*'],
    short: 'Mobilize',
    tone: '#b5532a',
    name: 'Mobilize',
    href: 'mobilize.html',
    icon: 'sec-mobilize',
    experimental: true,
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalKnowledgeMobilizationHoldWhat'),
    stats: ({ mobilize }) => (mobilize?.objects ? st(['knowledgeObjects', count(mobilize.objects)], X) : st('noKnowledgeObjects', X)),
  },
  {
    id: 'pages',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: ['brand', 'site-template'], up: [] },
    owns: ['pages', 'resources'],
    reads: ['dashboards', 'data', 'plandocs', 'strategy', 'library'],
    short: 'Web',
    tone: '#4da65c',
    name: 'Web',
    href: 'pages.html',
    icon: 'sec-sites',
    blurb: t('plugins.plugins.oneWayInToEverything'),
    stats: ({ pages }) => {
      const list = Object.values(pages?.pages ?? {});
      return st(['pages', list.filter((p) => p.kind === 'page').length], ['articles', list.filter((p) => p.kind === 'article').length], ['drafts', list.filter((p) => p.status === 'draft').length]);
    },
  },
  {
    id: 'social',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: ['campaign'], up: ['campaign-status'] },
    parent: 'pages',
    owns: ['social'],
    reads: ['pages', 'data', 'strategy', 'dashboards'],
    short: 'Social',
    tone: '#c77deb',
    name: 'Social Media Integrator',
    href: 'social.html',
    icon: 'share',
    experimental: true,
    blurb: t('plugins.plugins.experimentalMakePostsFromYour'),
    stats: ({ social }) => { const ps = Object.values(social?.posts ?? {}); return st(['scheduled', ps.filter((p) => p.status === 'scheduled').length], ['posted', ps.filter((p) => p.status === 'posted').length], X); },
  },
  {
    id: 'ai',
    owns: ['ai'],
    // Its prompt log and review queue are its own; the AI tools inside it keep their own documents.
    reads: [],
    short: 'AI',
    tone: '#5a54c4',
    name: 'AI',
    href: 'ai.html',
    icon: 'sparkle',
    experimental: true,
    blurb: t('plugins.plugins.experimentalOneHomeForAi'),
    stats: ({ ai }) => st(['promptsLogged', Object.keys(ai?.log ?? {}).length], X),
  },
  {
    id: 'practice',
    // Collaborate, the communities of practice plugin (Tamarack stage 4): looser ties than a team. Its CoPs, members and kits are its own;
    // it reads Teach's cartridges to attach one to a kitchen-table kit, and never changes them.
    owns: ['practice'],
    reads: ['teach'],
    short: 'Collaborate',
    tone: '#2e9e8f',
    name: 'Collaborate',
    href: 'practice.html',
    icon: 'sec-practice',
    experimental: true,
    // Off until an org switches it on, like Place.
    defaultOff: true,
    blurb: t('plugins.plugins.experimentalCommunitiesOfPractice'),
    stats: ({ practice }) => (practice?.cops && Object.keys(practice.cops).length ? st(['cops', count(practice.cops)], ['memberOrgs', count(practice.members)], X) : st('noCops', X)),
  },
  {
    id: 'groove',
    // A personal experiment (2026-12): the platform admin only. Grooves are its own; it reads nothing.
    superOnly: true,
    owns: ['groove'],
    reads: [],
    short: 'Groove',
    tone: '#8a5fc2',
    name: 'Groove',
    href: 'groove.html',
    icon: 'sec-groove',
    experimental: true,
    blurb: t('plugins.plugins.experimentalAGrooveboxWithA'),
    stats: () => st(X),
  },
  {
    id: 'org',
    // In a federation (alpha 0.6): what this plugin can publish down from a hub and share up from a branch.
    network: { down: [], up: ['people'] },
    owns: ['org'],
    reads: [],
    tone: '#56657f',
    name: 'Organisation',
    href: 'org.html',
    icon: 'sec-org',
    core: true,
    nav: false,
    blurb: t('plugins.plugins.yourProfilePeopleAndTheir'),
    stats: ({ org }) => st(['staff', count(org.staff)], ['teams', count(org.teams)], ['publicSites', Object.values(org.sites).filter((s) => s.visibility === 'public').length]),
  },
  {
    id: 'help',
    tone: '#56657f',
    name: 'Help',
    href: 'help.html',
    icon: 'sec-help',
    core: true,
    nav: false,
    blurb: t('plugins.plugins.howThePlatformFitsTogether'),
    stats: () => st('guides'),
  },
];

/** The built-in plugins as they ship, before the platform admin's changes (Platform admin → Plugins). */
export const BUILT_IN_PLUGINS = PLUGINS.map((p) => ({ ...p }));

/**
 * Apply the platform's plugin registry (src/platform/pluginRegistry.js,
 * sent with the session): each plugin's name, look and status as the
 * platform admin set them, plus plugins installed from a package. Changes
 * PLUGINS in place, so every page that reads it follows.
 */
let registry = {};
for (const p of PLUGINS) Object.assign(p, { name: local('name', p.id, p.name), short: local('short', p.id, p.short) });

export function applyRegistry(view) {
  if (!view || typeof view !== 'object') return;
  registry = view;
  for (const m of Object.values(view)) {
    let p = PLUGINS.find((x) => x.id === m.id);
    if (!p) {
      if (m.builtIn) continue;
      p = { id: m.id, href: `plugin.html?id=${encodeURIComponent(m.id)}`, installed: true, stats: () => m.version ? t('plugins.stat.version', { version: m.version }) : '' };
      // Installed plugins go after the built-in ones, before Organisation and Help.
      const at = PLUGINS.findIndex((x) => x.core);
      PLUGINS.splice(at < 0 ? PLUGINS.length : at, 0, p);
    }
    Object.assign(p, {
      name: local('name', m.id, m.name ?? p.name), short: local('short', m.id, m.short ?? p.short),
      // Built-in blurbs are already in the page's language; the registry's are English.
      blurb: translated && !p.installed && p.blurb ? p.blurb : local('blurb', m.id, m.blurb ?? p.blurb),
      // Tones saved before the alpha 0.3 colour wheel give way to the built-in plugin's new one.
      tone: (m.builtIn || !p.installed) && LEGACY_TONES.has(String(m.tone).toLowerCase()) ? p.tone : m.tone ?? p.tone, icon: m.icon ?? p.icon, version: m.version, category: m.category,
      platformOff: !p.core && m.status !== 'installed',
      // A built-in plugin that ships switched off (Rhizome) stays that way whatever the registry says.
      defaultOff: !!m.defaultOff || !!BUILT_IN_PLUGINS.find((b) => b.id === p.id && !p.installed)?.defaultOff,
      features: m.featureList ?? [],
      ...(p.installed ? { owns: (m.dataModel?.docs ?? []).map((d) => d.name).filter(Boolean), parent: m.parent ?? null } : {}),
    });
  }
}
/** Is a plugin's feature switched on (by the platform admin, for this org's plan)? Unknown features are on. */
export function featureOn(pluginId, featureId, tier = null) {
  const m = registry[pluginId];
  if (!m || m.features?.[featureId] == null) return true;
  if (!m.features[featureId]) return false;
  return !tier || m.featurePlans?.[featureId]?.[tier] !== false;
}

/** Paused by the platform admin (hosted only): the org can't switch it on itself. */
export const pausedForOrg = (org, id) => !!org.platform?.paused?.[id];
/**
 * Has the org chosen this plugin? Most plugins are on until switched off;
 * a `defaultOff` plugin (the newer, optional ones) is off until switched on.
 */
export const chosenByOrg = chosenBy;
/** The plugins this org has switched on for everyone (and the platform hasn't paused), parents included. */
export const orgPlugins = (org) => PLUGINS.filter((p) => orgHas(PLUGINS, org, p.id));

/**
 * Plugins by role and by person: each role's palette of tools, plus
 * per-person exceptions. `org.pluginRoles` = { [pluginId]: { [roleId]: false } };
 * `org.pluginPeople` = { [pluginId]: { [staffId]: true | false } }, which
 * wins over the role. The same rules run on the server (platform/access.js),
 * which enforces them on every document; here they decide what is shown.
 */
export const roleHas = (org, pluginId, roleId) => {
  const p = PLUGINS.find((x) => x.id === pluginId);
  if (!roleId || p?.core) return true;
  return org.pluginRoles?.[pluginId]?.[roleId] !== false;
};
/** Who the page is for: set once by the session (platform/session.js), so this file needs no import of it. */
let whoOf = () => ({ role: null, staffId: null });
export const setWhoResolver = (fn) => { whoOf = fn; };
/** Take the platform admin's personal experiments out of every list for anyone else (platform/session.js calls it once). */
export const hideSuperOnly = (isSuper) => {
  if (isSuper) return;
  for (let i = PLUGINS.length - 1; i >= 0; i--) if (PLUGINS[i].superOnly) PLUGINS.splice(i, 1);
};
/** Older callers give only a role. */
export const setRoleResolver = (fn) => { whoOf = (org) => ({ role: fn(org), staffId: null }); };
export const currentWho = (org) => whoOf(org) ?? {};
export const currentRole = (org) => currentWho(org).role ?? null;
/** The plugins the signed-in person sees: the org's, less any switched off for their role or for them. */
export const enabledPlugins = (org, roleId) => usable(PLUGINS, org, roleId === undefined ? currentWho(org) : { role: roleId, staffId: null });
/**
 * The plugin bar's order: the org admin's (org.pluginOrder, a list of plugin ids, set under
 * Organisation → Plugins), then any plugin not in that list in its usual place.
 */
export const orderPlugins = (org, list) => {
  const order = org?.pluginOrder ?? [];
  const at = (p) => { const i = order.indexOf(p.id); return i < 0 ? order.length + list.indexOf(p) : i; };
  return [...list].sort((a, b) => at(a) - at(b));
};
/** Can the signed-in person use this plugin (and its parent)? */
export const canOpen = (org, id) => canUse(PLUGINS, org, id, currentWho(org));
/** Is this plugin on for the org, whoever is looking (a public site, an admin screen)? */
export const orgUses = (org, id) => orgHas(PLUGINS, org, id);

/**
 * A link into a plugin, or null when the signed-in person can't use it, so
 * a menu item or link to it is simply not drawn (an <a> with no href is
 * plain text). Every cross-plugin link goes through here; test/links.test.js
 * fails on any page that hard-codes another plugin's address. `route` is the
 * part after the page: '#look', '?id=x' or ''. The org is the open one
 * (platform/docs.js sets it as it loads); with none yet, the link is given.
 */
let linkOrg = null;
export const setLinkOrg = (org) => { linkOrg = org; };
/** Pages of a plugin beyond its main one: linkTo('plandoc') opens the Plan designer, gated on Plan. */
export const PAGES = { plandoc: { plugin: 'strategy', href: 'plandoc.html' } };
export function linkTo(id, route = '', org = linkOrg) {
  const page = PAGES[id];
  const p = PLUGINS.find((x) => x.id === (page?.plugin ?? id));
  if (!p) return null;
  if (org && !canOpen(org, p.id)) return null;
  return `${page?.href ?? p.href}${route}`;
}
/** Can the signed-in person open this plugin (the open org)? For deciding whether to show a whole menu item or card. */
export const reach = (id, org = linkOrg) => (org ? canOpen(org, id) : true);

/** Each page's colour: a plugin's tone, or Dashi's own for the dashboard and the rest. */
export const DASHI_TONE = '#d0621b';
export const toneFor = (id) => PLUGINS.find((p) => p.id === id)?.tone ?? DASHI_TONE;
/** The top-level plugin a page belongs to: a sub-plugin's parent (Data Workbench → Web), else itself. */
export const topOf = (id) => { let p = PLUGINS.find((x) => x.id === id); while (p?.parent) p = PLUGINS.find((x) => x.id === p.parent) ?? null; return p?.id ?? id; };
