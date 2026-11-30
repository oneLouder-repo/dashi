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
 * parent and is only usable when the parent is.
 */
import { chosenBy, orgHas, canUse, usable } from './platform/access.js';

const count = (o) => Object.keys(o ?? {}).length;

/** The built-in plugins' tones before the alpha 0.3 colour wheel. */
const LEGACY_TONES = new Set(['#13897a', '#0f7f9c', '#3d63dd', '#7a4cc4', '#c25a14', '#c03a64', '#7a5a2f', '#2f6f8f', '#3a8a3f']);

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
    blurb: 'Map the actors, agents, relationships and feedback loops in your change ecosystem, through five systems lenses.',
    stats: ({ maps, mapContents }) => {
      const actors = Object.values(mapContents ?? {}).reduce((n, m) => n + count(m.actors), 0);
      return `${count(maps?.maps)} maps · ${actors} actors`;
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
    blurb: 'Everything your organisation has to work with, in one place: files, maps, people, stories and places, filed in collections, tagged, and seen through an asset-based (ABCD) lens.',
    stats: ({ assets }) => {
      const items = Object.values(assets?.items ?? {});
      return `${items.filter((i) => i.kind !== 'ref').length} files, links and notes · ${Object.keys(assets?.collections ?? {}).length} collections`;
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
    blurb: 'From mission and vision to plans, objectives, goals, workplans and tasks, with Gantt charts and task timelines.',
    stats: ({ strategy }) => {
      const nodes = Object.values(strategy.nodes);
      const open = nodes.filter((n) => n.type === 'task' && n.status !== 'done').length;
      return `${nodes.filter((n) => n.type === 'plan').length} plans · ${nodes.filter((n) => n.type === 'workplan').length} workplans · ${open} open tasks`;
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
    blurb: 'Facilitate strategic planning online: a shared SOAR whiteboard, a canvas for wiring ideas into objectives and goals, a theory of change with its assumptions and evidence, and a results framework.',
    stats: ({ studio }) => `${Object.keys(studio?.plans ?? {}).length} plans in the studio · ${Object.keys(studio?.cards ?? {}).length} SOAR cards`,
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
    blurb: 'Mini-tools for bringing others into the data dialogue: design dashboards from your strategy, keep program data current, and publish to public sites.',
    stats: ({ dashboards }) => {
      const list = Object.values(dashboards?.dashboards ?? {});
      return `${list.length} dashboards · ${list.filter((d) => d.visibility === 'public' && d.siteId).length} published`;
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
    blurb: 'Your own podcast station: shows organised by season, uploaded .mp3 or .wav episodes, featured shows, RSS feeds, and a public station page skinned to your look.',
    stats: ({ podcasts }) => {
      const shows = Object.values(podcasts?.podcasts ?? {});
      return `${shows.length} shows · ${shows.filter((s) => s.featured).length} featured · ${Object.values(podcasts?.episodes ?? {}).filter((e) => e.status === 'published').length} episodes`;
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
    blurb: 'Your documents in one place: files with proper references, Dashi docs written and exported to Word or PDF, and annotated bibliographies with weekly briefs.',
    stats: ({ library }) => {
      const items = Object.values(library?.items ?? {});
      return `${items.length} documents · ${items.filter((d) => d.kind === 'doc').length} Dashi docs · ${Object.keys(library?.bibs ?? {}).length} bibliographies`;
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
    blurb: 'A tab of Rhizome: your assets, people, maps and strategy as one web of linked facts. Search it, find the feedback loops on your maps and who bridges groups, and export it as linked data.',
    stats: ({ assets }) => `${Object.keys(assets?.items ?? {}).length} assets linked in`,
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
    blurb: 'Experimental: a systems analysis toolbox. Reads your maps, strategy, studio and assets as one set of facts, measures the links between them, and (soon) offers tips you can build on, like a modular synth.',
    stats: ({ rhizome }) => (rhizome?.setup?.calibrate ? `Set up · baseline ${String(rhizome.baseline?.at ?? '').slice(0, 10)}` : 'Not set up yet · experimental'),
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
    blurb: 'Experimental: make courses, workshops and professional development as cartridges: tracks of lessons, shows, live sessions, quizzes and feedback on a timeline of course days, with accessibility and UDL checks built in.',
    stats: ({ teach }) => { const cs = Object.values(teach?.cartridges ?? {}); return cs.length ? `${cs.length} cartridges · ${cs.filter((c) => c.status === 'published').length} published · experimental` : 'No cartridges yet · experimental'; },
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
    blurb: 'Experimental: your own learning space. Take courses and workshops week by week, play slideshow podcasts, keep your reflections, and see your progress, with no leaderboards.',
    stats: ({ learn }) => { const n = Object.values(learn?.people ?? {}).reduce((k, p) => k + Object.keys(p.enrolments ?? {}).length, 0); return `${n} enrolments · experimental`; },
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
    blurb: 'Experimental: the open commons of learning across Dashi. Browse carts other organisations have shared under open licences, read each one as public courseware, follow the learning graph between them, and copy one into Teach to make it your own.',
    stats: () => 'Open carts from across Dashi · experimental',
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
    blurb: 'Experimental: your work on a real map, for place-based development. Name the places you work in, pin your actors, assets and stories to them, and see who is tied to where.',
    stats: ({ place }) => (place?.places ? `${count(place.places)} places · ${count(place.pins)} pins · experimental` : 'No places yet · experimental'),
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
    blurb: 'Experimental: the eco data lens. Bring in water, air and soil data from loggers, sondes, labs and open data, keep it with its units and flags, and find the right way to draw it.',
    stats: ({ eco }) => (eco?.sites ? `${count(eco.sites)} sites · ${count(eco.files)} files · experimental` : 'No data yet · experimental'),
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
    blurb: 'Experimental: federations. A national office and its regions and branches, each its own organisation: one brand with room for local touches, a shared plan framework, campaigns sent down, and who pays for what.',
    stats: ({ hub }) => (hub?.units && Object.keys(hub.units).length ? `${count(hub.units)} offices · ${count(hub.published)} sent down · experimental` : hub?.memberOf ? 'Part of a federation · experimental' : 'Not in a federation yet · experimental'),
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
    blurb: 'Experimental: gatherings for many organisations. Host an event, and people sign up from your org, from offices in your federation or network, or as guests with no account; each event has its own board. A seat is not a membership.',
    stats: ({ convene }) => (convene?.events && Object.keys(convene.events).length ? `${count(convene.events)} events hosted · experimental` : 'No events hosted yet · experimental'),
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
    blurb: 'Experimental: knowledge mobilization. Hold what your organization learns as knowledge objects, share them with the people who can use them, listen for what comes back, and feed it into the plan.',
    stats: ({ mobilize }) => (mobilize?.objects ? `${count(mobilize.objects)} knowledge objects · experimental` : 'No knowledge objects yet · experimental'),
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
    blurb: 'One way in to everything you show outside: public sites, dashboards, your plan, podcasts, pages and news, plus members-only portals for your board.',
    stats: ({ pages }) => {
      const list = Object.values(pages?.pages ?? {});
      return `${list.filter((p) => p.kind === 'page').length} pages · ${list.filter((p) => p.kind === 'article').length} articles · ${list.filter((p) => p.status === 'draft').length} drafts`;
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
    blurb: 'Experimental: make posts from your episodes, blog posts, data and dashboards, fit them to each network, schedule them and push them out: Bluesky, Mastodon and webhooks for real, Instagram, Facebook, TikTok, YouTube and LinkedIn as practice until their apps are approved.',
    stats: ({ social }) => { const ps = Object.values(social?.posts ?? {}); return `${ps.filter((p) => p.status === 'scheduled').length} scheduled · ${ps.filter((p) => p.status === 'posted').length} posted · experimental`; },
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
    blurb: 'Experimental: one home for AI at your organisation. Check prompts before they go anywhere, keep a log, keep people in the loop, and hold your AI policy, register, prompts and plain-language tools. A Claude connection comes later.',
    stats: ({ ai }) => `${Object.keys(ai?.log ?? {}).length} prompts logged · experimental`,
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
    blurb: 'Your profile, people and their roles, teams, plugins, plan and domain.',
    stats: ({ org }) => `${count(org.staff)} staff · ${count(org.teams)} teams · ${Object.values(org.sites).filter((s) => s.visibility === 'public').length} public sites`,
  },
  {
    id: 'help',
    tone: '#56657f',
    name: 'Help',
    href: 'help.html',
    icon: 'sec-help',
    core: true,
    nav: false,
    blurb: 'How the platform fits together, how the systems lenses line up, and the data model.',
    stats: () => 'Guides and diagrams',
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
export function applyRegistry(view) {
  if (!view || typeof view !== 'object') return;
  registry = view;
  for (const m of Object.values(view)) {
    let p = PLUGINS.find((x) => x.id === m.id);
    if (!p) {
      if (m.builtIn) continue;
      p = { id: m.id, href: `plugin.html?id=${encodeURIComponent(m.id)}`, installed: true, stats: () => m.version ? `Version ${m.version}` : '' };
      // Installed plugins go after the built-in ones, before Organisation and Help.
      const at = PLUGINS.findIndex((x) => x.core);
      PLUGINS.splice(at < 0 ? PLUGINS.length : at, 0, p);
    }
    Object.assign(p, {
      name: m.name ?? p.name, short: m.short ?? p.short, blurb: m.blurb ?? p.blurb,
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
