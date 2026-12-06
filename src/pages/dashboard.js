import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, Avatar } from '../ui/Shell.js';
import { enabledPlugins, linkTo, reach } from '../plugins.js';
import { loadAll } from '../platform/docs.js';
import { currentUser } from '../platform/session.js';
import { statusById } from '../platform/strategy.js';
import { addDays, short, today } from '../strategy/dates.js';
import { libraryTags } from '../platform/library.js';
import { MiniMap } from '../ui/MiniMap.js';
import { SideNav } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { CommandBox } from '../ui/CommandBox.js';
import { orgIndex, helpIndex } from '../ui/SearchBox.js';
import { aiOn } from '../ai/askUi.js';
import { loadDoc } from '../platform/storage.js';
import { locale, t } from '../i18n/index.js';
import { toast } from '../ui/toast.js';

/**
 * The organisation's home: what needs you, what's moving, where the
 * strategy stands, the ecosystem at a glance, the team and what you're
 * reading, then the plugins. Alpha 0.3 PR 9: laid out like a plugin, with
 * a left side nav of the things people reach for most (quick actions, your
 * tasks, recent assets, plugins and tags) and the plugin header and ribbon.
 */
const docs = loadAll();
const { org, strategy, dashboards } = docs;
Shell(document.querySelector('#shell'), { current: 'home', org });
const me = currentUser(org);
const plugins = enabledPlugins(org);
const has = (id) => plugins.some((p) => p.id === id);
const now = today();
const nodes = Object.values(strategy.nodes);
const tone = (id) => plugins.find((p) => p.id === id)?.tone ?? 'var(--accent)';

const ago = (iso) => {
  if (!iso) return '';
  const tt = typeof iso === 'number' ? iso : new Date(iso).getTime();
  const s = (Date.now() - tt) / 1000;
  if (s < 3600) return t('home.ago.min', { n: Math.max(1, Math.round(s / 60)) });
  if (s < 86400) return t('home.ago.h', { n: Math.round(s / 3600) });
  if (s < 86400 * 14) return t('home.ago.d', { n: Math.round(s / 86400) });
  return new Date(tt).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
};
const hour = new Date().getHours();
const peopleTeams = (people, teams) => [t('home.count.people', { n: people }), t('home.count.teams', { n: teams })].join(' · ');
const hello = hour < 12 ? t('home.hello.morning') : hour < 18 ? t('home.hello.afternoon') : t('home.hello.evening');

/** @param {string} title @param {string} glyph @param {{ more?: { href: string, label: string }, cls?: string, toneId?: string }} [opts] @param {...any} body */
function Card(title, glyph, { more, cls = '', toneId } = {}, ...body) {
  return h('section', { class: `card home-card ${cls}`, style: toneId ? `--tone:${tone(toneId)}` : '' },
    h('div', { class: 'home-card-head' }, h('h2', {}, icon(glyph, 18), title), more && h('a', { href: more.href }, more.label)),
    ...body);
}

/* What needs you: your open tasks, soonest first, then the team's overdue ones. */
function MyWork() {
  if (!has('strategy')) return null;
  const mine = nodes.filter((n) => n.type === 'task' && n.status !== 'done' && (n.assigneeIds ?? []).includes(me?.id)).sort((a, b) => (a.end ?? '9').localeCompare(b.end ?? '9'));
  const soon = addDays(now, 30);
  const team = nodes.filter((n) => n.type === 'task' && n.status !== 'done' && n.end && n.end <= soon && !mine.includes(n)).sort((a, b) => a.end.localeCompare(b.end)).slice(0, 5);
  const row = (tt) => h('li', {},
    h('span', { class: 'dot', style: `background:${statusById[tt.status]?.color ?? '#999'}`, title: statusById[tt.status]?.label }),
    h('a', { href: linkTo('strategy', `#${tt.id}`) }, tt.title),
    h('span', { class: `when${tt.end && tt.end < now ? ' late' : ''}` }, tt.end ? (tt.end < now ? t('home.overdueOn', { date: short(tt.end) }) : short(tt.end)) : t('home.dashboard.noDate')));
  return Card(t('home.card.needsYou'), 'checklist', { more: { href: 'me.html', label: t('home.dashboard.myWork') }, toneId: 'strategy' },
    mine.length ? h('ul', { class: 'home-tasks' }, mine.slice(0, 6).map(row)) : h('p', { class: 'muted' }, t('home.dashboard.noOpenTasksAssignedTo')),
    team.length ? [h('h3', { class: 'home-sub' }, t('home.dashboard.dueSoonAcrossTheTeam')), h('ul', { class: 'home-tasks' }, team.map(row))] : null);
}

/* What's moving: recent changes anywhere in Dashi. */
function Moving() {
  const items = [];
  for (const [id, m] of Object.entries(docs.maps?.maps ?? {})) if (has('mapper') && m.updatedAt) items.push({ at: m.updatedAt, glyph: 'sec-mapper', toneId: 'mapper', text: h('span', {}, t('home.dashboard.map'), h('a', { href: linkTo('mapper', `#${id}`) }, m.title), t('home.dashboard.wasUpdated')) });
  for (const it of Object.values(docs.library?.items ?? {})) if (has('library') && it.updatedAt) items.push({ at: it.updatedAt, glyph: 'sec-library', toneId: 'library', text: h('span', {}, it.kind === 'doc' ? t('home.dashboard.doc') : t('home.dashboard.reading'), h('a', { href: linkTo('library', `#item/${it.id}`) }, it.meta?.title || t('home.dashboard.untitled')), it.kind === 'doc' ? t('home.dashboard.wasEdited') : t('home.dashboard.wasAddedOrChanged')) });
  for (const a of (docs.assets?.activity ?? []).slice(0, 3)) if (has('assets')) items.push({ at: a.at, glyph: 'sec-assets', toneId: 'assets', text: h('span', {}, h('b', {}, org.staff[a.by]?.name?.split(' ')[0] ?? t('home.dashboard.someone')), ` ${a.what}`), href: a.key ? linkTo('assets', `#key=${encodeURIComponent(a.key)}`) : linkTo('assets') });
  for (const e of Object.values(docs.podcasts?.episodes ?? {})) if (has('podcasts') && e.publishedAt) items.push({ at: e.publishedAt, glyph: 'sec-podcasts', toneId: 'podcasts', text: h('span', {}, t('home.dashboard.episode'), h('a', { href: linkTo('podcasts', `#episodes/${e.id}`) }, e.title), t('home.dashboard.wentOut')) });
  const tt = (x) => (typeof x.at === 'number' ? x.at : new Date(x.at).getTime()) || 0;
  const recent = items.sort((a, b) => tt(b) - tt(a)).slice(0, 8);
  return Card(t('home.card.moving'), 'flow', {},
    recent.length ? h('ul', { class: 'home-feed' }, recent.map((x) => h('li', { style: `--tone:${tone(x.toneId)}` }, h('span', { class: 'home-feed-ico' }, icon(x.glyph, 14)), x.text, h('small', {}, ago(x.at)))))
      : h('p', { class: 'muted' }, t('home.dashboard.changesToMapsReadingsAssets')));
}

/* Strategy at a glance: each objective and how much of its work is done. */
function Strategy() {
  if (!has('strategy')) return null;
  const kids = new Map();
  for (const n of nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const tasksUnder = (id) => (kids.get(id) ?? []).flatMap((c) => (c.type === 'task' ? [c] : tasksUnder(c.id)));
  const objectives = nodes.filter((n) => n.type === 'objective').slice(0, 5);
  if (!objectives.length) return null;
  return Card(t('home.card.strategy'), 'target', { more: { href: linkTo('strategy'), label: t('home.dashboard.openThePlan') }, toneId: 'strategy' },
    h('ul', { class: 'home-objectives' }, objectives.map((o) => {
      const ts = tasksUnder(o.id);
      const done = ts.filter((x) => x.status === 'done').length;
      const pct = ts.length ? Math.round((done / ts.length) * 100) : 0;
      return h('li', {}, h('a', { href: linkTo('strategy', `#${o.id}`) }, o.title), h('div', { class: 'home-bar' }, h('span', { style: `width:${pct}%` })), h('small', {}, ts.length ? t('home.tasksDone', { done, n: ts.length }) : t('home.dashboard.noTasksYet')));
    })));
}

/* The ecosystem: the most recently changed map, drawn small. */
function Ecosystem() {
  if (!has('mapper')) return null;
  const entries = Object.entries(docs.maps?.maps ?? {}).sort((a, b) => String(b[1].updatedAt ?? '').localeCompare(String(a[1].updatedAt ?? '')));
  if (!entries.length) return Card(t('home.card.ecosystem'), 'sec-mapper', { toneId: 'mapper' }, h('p', { class: 'muted' }, h('a', { href: linkTo('mapper') }, t('home.dashboard.startAMap')), t('home.dashboard.ofThePeopleAndOrganisations')));
  const [id, entry] = entries[0];
  const content = docs.mapContents[id];
  const pic = h('a', { class: 'home-map', href: linkTo('mapper', `#${id}`), 'aria-label': t('home.open', { name: entry.title }) });
  MiniMap(content, { width: 300, height: 190, label: entry.title }).then((s) => pic.replaceChildren(s)).catch(() => {});
  const actors = Object.values(content?.actors ?? {});
  return Card(t('home.card.ecosystem'), 'sec-mapper', { more: { href: linkTo('mapper'), label: t('home.dashboard.allMaps') }, toneId: 'mapper' },
    pic,
    h('p', { class: 'home-map-cap' }, h('a', { href: linkTo('mapper', `#${id}`) }, entry.title), h('span', {}, [t('home.count.actors', { n: actors.filter((a) => a.kind !== 'agent').length }), t('home.count.agents', { n: actors.filter((a) => a.kind === 'agent').length }), t('home.count.links', { n: Object.keys(content?.connectors ?? {}).length })].join(' · '))),
    entries.length > 1 && h('p', { class: 'muted small' }, t('home.moreMaps', { n: entries.length - 1 })));
}

function Team() {
  const staff = Object.values(org.staff ?? {});
  return Card(t('home.card.team'), 'people', { more: { href: 'org.html#people', label: t('home.dashboard.people') }, toneId: 'org' },
    h('div', { class: 'home-team' }, staff.slice(0, 14).map((s) => h('span', { title: `${s.name}${s.title ? ` · ${s.title}` : ''}` }, Avatar(s, 34))), staff.length > 14 && h('span', { class: 'home-more' }, `+${staff.length - 14}`)),
    h('p', { class: 'muted small' }, peopleTeams(staff.length, Object.keys(org.teams ?? {}).length)));
}

function Reading() {
  if (!has('library')) return null;
  const tags = libraryTags(docs.library).slice(0, 18);
  if (!tags.length) return null;
  const top = tags[0].n;
  return Card(t('home.card.reading'), 'books', { more: { href: linkTo('library', '#tags'), label: t('home.dashboard.tags') }, toneId: 'library' },
    h('div', { class: 'tag-cloud compact' }, [...tags].sort((a, b) => a.tag.localeCompare(b.tag)).map((tt) => h('a', { class: 'cloud-tag', href: linkTo('library', `#tag/${encodeURIComponent(tt.tag)}`), style: `font-size:${(0.8 + (tt.n / top) * 0.55).toFixed(2)}rem; --w:${(0.35 + (tt.n / top) * 0.65).toFixed(2)}` }, tt.tag))));
}

function Sites() {
  const sites = Object.values(org.sites ?? {});
  if (!sites.length) return null;
  const pub = sites.filter((s) => s.visibility === 'public').length;
  const address = (u) => String(u ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  // One row per site: its name and address, what's live on it, and who can see it.
  return Card(t('home.card.sites'), 'globe', { more: { href: linkTo('pages'), label: t('home.dashboard.web') }, toneId: 'pages' },
    h('p', { class: 'home-sites-sum' }, [t('home.count.public', { n: pub }), t('home.count.private', { n: sites.length - pub })].join(' · ')),
    h('ul', { class: 'home-sites' }, sites.map((s) => {
      const live = Object.values(dashboards.dashboards ?? {}).filter((d) => d.siteId === s.id && d.visibility === 'public').length;
      const open = s.visibility === 'public';
      return h('li', {},
        h('a', { class: 'home-site', href: `site.html?site=${s.id}`, target: '_blank', rel: 'noopener', title: t('home.open', { name: s.name }) },
          h('span', { class: 'home-site-text' },
            h('strong', {}, s.name),
            h('small', {}, [address(s.url), live ? t('home.count.liveDashboards', { n: live }) : null].filter(Boolean).join(' · ') || t('home.dashboard.noAddressYet'))),
          h('span', { class: `home-site-chip ${open ? 'public' : 'private'}` }, icon(open ? 'globe' : 'lock', 11), open ? t('home.dashboard.public') : t('home.dashboard.private'))));
    })));
}

/* Quick starts for the things people come to do. */
const QUICK = [
  { plugin: 'mapper', label: t('home.dashboard.mapTheEcosystem'), sub: t('home.dashboard.addActorsAndLinks'), glyph: 'sec-mapper', href: linkTo('mapper') },
  { plugin: 'strategy', label: t('home.dashboard.addATask'), sub: t('home.dashboard.inAWorkplan'), glyph: 'checklist', href: linkTo('strategy', '#workplans') },
  { plugin: 'assets', label: t('home.dashboard.uploadAssets'), sub: t('home.dashboard.filesPhotosAudio'), glyph: 'cloudUpload', href: linkTo('assets') },
  { plugin: 'library', label: t('home.dashboard.addAReading'), sub: t('home.dashboard.aPaperReportOrLink'), glyph: 'books', href: linkTo('library', '#files/all') },
  { plugin: 'podcasts', label: t('home.dashboard.newEpisode'), sub: t('home.dashboard.recordUploadOrLink'), glyph: 'mic', href: linkTo('podcasts') },
  { plugin: 'social', label: t('home.dashboard.createAPost'), sub: t('home.dashboard.forEveryNetworkAtOnce'), glyph: 'share', href: linkTo('social', '#compose') },
];

/* The side nav: a few of the things people reach for most, kept short. */
function HomeNav() {
  const mine = has('strategy') ? nodes.filter((n) => n.type === 'task' && n.status !== 'done' && (n.assigneeIds ?? []).includes(me?.id)).sort((a, b) => (a.end ?? '9').localeCompare(b.end ?? '9')) : [];
  const recent = [];
  for (const [id, m] of Object.entries(docs.maps?.maps ?? {})) if (has('mapper')) recent.push({ at: m.updatedAt, label: m.title, sub: t('home.dashboard.ecosystemMap'), icon: 'sec-mapper', href: linkTo('mapper', `#${id}`) });
  for (const it of Object.values(docs.library?.items ?? {})) if (has('library')) recent.push({ at: it.updatedAt, label: it.meta?.title || t('home.dashboard.untitled'), sub: it.kind === 'doc' ? t('home.dashboard.dashiDoc') : t('home.dashboard.reading2'), icon: it.kind === 'doc' ? 'doc' : 'books', href: linkTo('library', `#item/${it.id}`) });
  for (const e of Object.values(docs.podcasts?.episodes ?? {})) if (has('podcasts') && e.publishedAt) recent.push({ at: e.publishedAt, label: e.title, sub: t('home.dashboard.episode2'), icon: 'mic', href: linkTo('podcasts', `#episodes/${e.id}`) });
  const tt = (x) => (typeof x.at === 'number' ? x.at : new Date(x.at ?? 0).getTime()) || 0;
  const tags = has('library') ? libraryTags(docs.library).slice(0, 5) : [];
  const top = plugins.filter((p) => !p.parent);
  return SideNav({ label: t('home.dashboard.home'), sections: [
    { title: t('home.dashboard.home'), items: [
      { label: t('home.dashboard.overview'), sub: me ? `${hello}, ${me.name.split(' ')[0]}` : t('home.dashboard.yourOrganisationToday'), icon: 'home', href: 'index.html', on: true },
      has('strategy') && { label: t('home.dashboard.myWork2'), sub: mine.length ? t('home.count.openTasks', { n: mine.length }) : t('home.dashboard.nothingAssignedToYou'), icon: 'checklist', href: 'me.html' },
      { label: t('home.dashboard.people2'), sub: peopleTeams(Object.keys(org.staff ?? {}).length, Object.keys(org.teams ?? {}).length), icon: 'people', href: 'org.html#people' },
    ] },
    { title: t('home.dashboard.quickActions'), items: QUICK.filter((q) => has(q.plugin)).slice(0, 5).map((q) => ({ label: q.label, sub: q.sub, icon: q.glyph, href: q.href })) },
    mine.length > 0 && { title: t('home.dashboard.yourTasks'), items: mine.slice(0, 3).map((n) => ({ label: n.title, sub: n.end ? (n.end < now ? t('home.overdueOn', { date: short(n.end) }) : t('home.dueOn', { date: short(n.end) })) : t('home.dashboard.noDate'), icon: 'check', href: linkTo('strategy', `#${n.id}`) })) },
    recent.length > 0 && { title: t('home.dashboard.recentlyChanged'), items: recent.sort((a, b) => tt(b) - tt(a)).slice(0, 4).map(({ at, ...x }) => ({ ...x, sub: `${x.sub} · ${ago(at)}` })) },
    { title: t('home.dashboard.plugins'), items: top.slice(0, 6).map((p) => ({ label: p.name, sub: p.stats(docs) || p.blurb || '', icon: p.icon, href: p.href })).concat(top.length > 6 ? [{ label: t('home.dashboard.allPlugins'), sub: t('home.count.onForYou', { n: top.length }), icon: 'sec-plugins', href: '#plugins' }] : []) },
    tags.length > 0 && { title: t('home.dashboard.tags2'), items: tags.map((x) => ({ label: x.tag, sub: t('home.count.readings', { n: x.n }), icon: 'tag', href: linkTo('library', `#tag/${encodeURIComponent(x.tag)}`) })) },
  ].filter(Boolean) });
}

/* The command box: ask in plain words. What needs you is its empty state. */
async function askContext() {
  const D = await import('../platform/docs.js');
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  const [index, help] = await Promise.all([orgIndex(org), helpIndex()]);
  const place = reach('place', org) ? safe(D.loadPlace) : null;
  const all = { ...docs, teach: has('teach') ? safe(D.loadTeach) : null, place, practice: reach('practice', org) ? safe(D.loadPractice) : null };
  // The network, for the graph answers: Rhizome's fact layer over what this person can see.
  let facts = null;
  if (graph) {
    await import('../rhizome/adapters.js');
    const { buildFacts } = await import('../rhizome/facts.js');
    facts = safe(() => buildFacts({ ...all, place }, { plugins: new Set(plugins.map((p) => p.id)) }));
  }
  return { docs: all, plugins, me, today: now, index, help, facts, rhizome: graph ? safe(D.loadRhizome) : null };
}
const graph = has('rhizome');
const { GRAPH_INTENTS, LAB_INTENTS, GRAPH_EXAMPLES } = graph ? await import('../rhizome/ask.js') : { GRAPH_INTENTS: [], LAB_INTENTS: [], GRAPH_EXAMPLES: [] };
// Helper packs: weaves an AI lead signed off and switched on for the command box ("Plain words: our report…").
const WEAVE_INTENTS = aiOn(org) ? (await import('../ai/weaveGate.js')).weaveIntents(() => loadDoc('ai')?.weaves ?? {}, (text, w) => {
  const u = new URL(linkTo('ai', '#pipes'), location.href);
  u.searchParams.set('weave', w.id); u.searchParams.set('q', text);
  return u.href;
}) : [];
// Lab commands (">") first, then helper packs, then the network questions, then the plain ones.
const ask = CommandBox({ ctx: askContext, empty: () => MyWork(), orgId: org.id, extra: [...LAB_INTENTS, ...WEAVE_INTENTS, ...GRAPH_INTENTS], examples: GRAPH_EXAMPLES });

/*
 * The NS AI Lab moved into the AI plugin as weaveAI (d, 2026-11-30): one AI
 * tool, with weaveAI for making and temperAI for looking after AI use. Old
 * links to Home's #lab land on Pipes; the card below carries what was typed.
 */
const labOn = aiOn(org);
if (labOn && location.hash.startsWith('#lab')) location.replace(linkTo('ai', '#pipes'));

/* A small card for weaveAI: what people can make with AI here, one click away. */
function Weave() {
  if (!labOn) return null;
  const go = (hash) => () => {
    const typed = /** @type {HTMLInputElement | null} */ (ask.querySelector('.cb-input'))?.value.trim();
    const url = new URL(linkTo('ai', hash), location.href);
    if (typed) url.searchParams.set('q', typed);
    location.href = url.href;
  };
  const row = (glyph, label, sub, hash) => h('li', {}, h('button', { type: 'button', class: 'home-weave-row', onclick: go(hash) }, icon(glyph, 14), h('span', {}, h('strong', {}, label), h('small', {}, sub))));
  return Card('weaveAI', 'flow', { more: { href: linkTo('ai', '#pipes'), label: t('home.dashboard.ai') }, toneId: 'ai' },
    h('ul', { class: 'home-weave' },
      row('flow', 'Pipes', t('home.weave.pipes'), '#pipes'),
      row('spark', 'Muse', t('home.weave.muse'), '#muse'),
      row('sparkle', t('home.weave.nsTools'), t('home.weave.ns'), '#ns'),
      row('books', t('home.weave.benchName'), t('home.weave.bench'), '#bench')));
}

const app = document.querySelector('#app');
app.classList.add('frame', 'home-app');
const side = HomeNav();
app.replaceChildren(
  side,
  h('section', { class: 'palette-main home-col' },
    PluginHeader('home', { title: org.name }),
    h('div', { class: 'page home' },
      ask,
      h('div', { class: 'home-grid' },
        h('div', { class: 'home-main' }, Moving(), Strategy()),
        h('div', { class: 'home-side' }, Ecosystem(), Weave(), Team(), Reading(), Sites())),
      h('h2', { class: 'home-plugins-title', id: 'plugins' }, t('home.dashboard.yourPlugins')),
      h('div', { class: 'home-plugins' },
        // Sub-plugins show inside their parent's tile (0.2: Data Workbench in the Portal, Library in Assets, Studio in Strategy).
        plugins.filter((p) => !p.parent).map((p) => {
          const kids = plugins.filter((k) => k.parent === p.id);
          return h('div', { class: 'plugin-tile', style: `--tone:${p.tone ?? 'var(--accent)'}` },
            h('a', { class: 'plugin-tile-main', href: p.href },
              h('span', { class: 'tone-tile', 'aria-hidden': 'true' }, icon(p.icon, 20)),
              h('span', { class: 'plugin-tile-text' }, h('strong', {}, p.name), h('small', {}, p.stats(docs)))),
            kids.length > 0 && h('span', { class: 'plugin-tile-kids' }, kids.map((k) => h('a', { href: k.href, title: k.stats(docs) }, icon(k.icon, 13), k.name))));
        })),
      h('p', { class: 'note' }, t('home.dashboard.dashiIsInAlphaSomething')))),
);

// Just activated from the email (server: /auth/verify): say so, once.
if (new URLSearchParams(location.search).has('welcome')) {
  toast(t('auth.welcome'));
  history.replaceState(null, '', location.pathname + location.hash);
}
