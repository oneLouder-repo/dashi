/**
 * The Home command box: plain words in, an answer out. No AI and no server:
 * a short list of intents, each a pattern and a handler over the documents
 * the person can already see. Anything that matches no intent is a search.
 *
 *   const a = answer('what needs me', ctx)
 *   a = { intent: { id, label }, q, cards: [Card], empty? }
 *
 * ctx = { docs, plugins: [plugin], me, today, index, help }
 *   docs     what loadAll() gives, plus teach, place and mobilize when on
 *   plugins  the plugins this person can open (enabledPlugins(org))
 *   index    buildIndex(docs), help = buildHelpIndex(help)
 *
 * A Card is plain data, drawn by src/ui/CommandBox.js:
 *   { type: 'list', title, items: [{ label, sub, href, icon, late, tone }], more }
 *   { type: 'stats', title, stats: [{ n, label }], href }
 *   { type: 'measures', title, items: [{ label, sub, value, unit, ofTarget, change, href }] }
 *   { type: 'text', title, text, href? }
 *
 * Permissions: an intent that reads a plugin's documents runs only when the
 * person can open that plugin; otherwise it says so and stops.
 */
import { search } from './search.js';
import { linkTo, PLUGINS } from '../plugins.js';
import { measureIndex } from './strategy.js';
import { measureFacts, seriesOf } from './data.js';
import { locale } from '../i18n/index.js';

const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** @type {Intl.DateTimeFormatOptions} */
const SHORT = { month: 'short', day: 'numeric' };
const short = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(locale(), SHORT) : '');
/** Words that carry no meaning for matching names: "the", "our", "a". */
const STOP = new Set(['the', 'a', 'an', 'our', 'my', 'we', 'us', 'on', 'of', 'for', 'to', 'in', 'is', 'are', 'with', 'about', 'do', 'does', 'it', 'and', 'what', 'how', 'who']);
export const keywords = (s) => fold(s).replace(/[^\p{L}\p{N}' -]/gu, ' ').split(' ').filter((w) => w && !STOP.has(w));

/* ------------------------------------------------------------- creating */

/** "new plan", "add an actor", "record an episode": what each word starts. */
export const CREATE = [
  { words: ['task', 'todo', 'to-do'], plugin: 'strategy', label: 'Add a task', sub: 'In a workplan', icon: 'checklist', href: () => linkTo('strategy', '#workplans') },
  { words: ['plan', 'objective', 'goal', 'workplan'], plugin: 'strategy', label: 'Add to the plan', sub: 'An objective, goal or workplan', icon: 'target', href: () => linkTo('strategy') },
  { words: ['map', 'actor', 'agent', 'link', 'ecosystem'], plugin: 'mapper', label: 'Map the ecosystem', sub: 'Add actors and links', icon: 'sec-mapper', href: () => linkTo('mapper') },
  { words: ['episode', 'podcast', 'recording', 'show'], plugin: 'podcasts', label: 'New episode', sub: 'Record, upload or link', icon: 'mic', href: () => linkTo('podcasts') },
  { words: ['post', 'tweet', 'social'], plugin: 'social', label: 'Create a post', sub: 'For every network at once', icon: 'share', href: () => linkTo('social', '#compose') },
  { words: ['reading', 'paper', 'reference', 'source', 'article', 'doc'], plugin: 'library', label: 'Add a reading', sub: 'A paper, report or link', icon: 'books', href: () => linkTo('library', '#files/all') },
  { words: ['asset', 'file', 'photo', 'image', 'upload', 'video'], plugin: 'assets', label: 'Upload assets', sub: 'Files, photos, audio', icon: 'cloudUpload', href: () => linkTo('assets') },
  { words: ['page', 'site', 'news'], plugin: 'pages', label: 'Write a page', sub: 'For your public site', icon: 'fileText', href: () => linkTo('pages') },
  { words: ['course', 'module', 'lesson', 'cartridge'], plugin: 'teach', label: 'Start a course', sub: 'A new cartridge in Teach', icon: 'sec-teach', href: () => linkTo('teach', '#new') },
  { words: ['place', 'pin', 'location'], plugin: 'place', label: 'Add a place', sub: 'On your map of places', icon: 'pin', href: () => linkTo('place', '#map') },
  { words: ['output', 'knowledge', 'finding', 'brief'], plugin: 'mobilize', label: 'Share what we know', sub: 'A knowledge object and its outputs', icon: 'sec-mobilize', href: () => linkTo('mobilize') },
];

/* -------------------------------------------------------------- intents */

/**
 * Each intent: an id, a label for the answer's heading, the plugin it reads
 * (if any) and a test that returns its arguments, or null when it doesn't fit.
 * They are tried in order; the first that fits answers.
 */
export const INTENTS = [
  { id: 'due', label: 'What needs you', plugin: 'strategy', icon: 'checklist',
    test: (q) => (/\b(what'?s|what is|whats) (due|late|overdue|next)\b|\bwhat needs (me|you|us|doing)\b|\bmy (tasks|work|to-?dos?)\b|\boverdue\b|\bdue (today|soon|this|next)\b/.test(q) ? { late: /\b(late|overdue)\b/.test(q) } : null) },
  { id: 'help', label: 'Learn how', icon: 'help',
    test: (q) => { const m = q.match(/^(how (do|can|should|would) (i|we|you)|how to|where (can|do|should) (i|we) (learn|find out|read)( about)?|teach me( about)?|learn( about)?|help( me)?( with)?|what is|what are)\b\s*(.*)$/); return m ? { topic: m[m.length - 1] } : null; } },
  { id: 'funds', label: 'Who funds what', plugin: 'mapper', icon: 'flow',
    test: (q) => { const m = q.match(/\bwho (funds|pays for|supports|backs|gives to)\s*(.*)$|\b(funders?|funding|money flows?)\b(?: (?:of|for|to))?\s*(.*)$/); return m ? { target: (m[2] ?? m[4] ?? '').replace(/\?$/, '') } : null; } },
  { id: 'ecosystem', label: 'Your ecosystem', plugin: 'mapper', icon: 'sec-mapper',
    test: (q) => (/\b(our|my|the) (ecosystem|network|map)s?\b|^ecosystem\b|\bwho'?s around\b|\bwho is around\b/.test(q) ? {} : null) },
  { id: 'create', label: 'Start something', icon: 'plus',
    test: (q) => { const m = q.match(/^(new|add|create|start|record|upload|write|draft|make|post|log)\b\s*(?:a |an |the |some )?(.*)$/); return m ? { verb: m[1], what: m[2] } : null; } },
  { id: 'measure', label: 'How we are doing', plugin: 'strategy', icon: 'target',
    test: (q) => { const m = q.match(/^how (?:are|is) (?:we|it|our|the|things)\b\s*(?:doing|going|tracking)?\s*(?:on|with)?\s*(.*)$|\bprogress (?:on|for|with)\s*(.*)$|^how'?s (?:our |the )?(.*?) (?:going|doing|tracking)$|^(?:measures|kpis?|results)\b\s*(?:for|on)?\s*(.*)$/); return m ? { topic: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').replace(/\?$/, '') } : null; } },
  { id: 'place', label: 'Places', plugin: 'place', icon: 'pin',
    test: (q) => { const m = q.match(/^(?:near|around|places? (?:in|near|around)|where is|where's|map of|what'?s in|in)\s+(.+)$/); return m ? { where: m[1].replace(/\?$/, '') } : null; } },
  { id: 'person', label: 'People', icon: 'person',
    test: (q) => { const m = q.match(/^(?:who is|who's|find|contact)\s+(.+)$/); return m ? { name: m[1].replace(/\?$/, '') } : null; } },
];
export const intentById = Object.fromEntries(INTENTS.map((i) => [i.id, i]));

/** The intent a question fits, with its arguments: { intent, args } or null for a plain search. */
export function readIntent(q, { extra = [] } = {}) {
  const f = fold(q).replace(/[?!.]+$/, '').trim();
  if (!f) return null;
  for (const intent of [...extra, ...INTENTS]) {
    const args = intent.test(f, q);
    if (args) return { intent, args };
  }
  return null;
}

/** Examples to show under an empty box, only for plugins the person has. */
export const EXAMPLES = [
  { q: 'What needs me?', plugin: 'strategy' },
  { q: 'How are we doing on reach?', plugin: 'strategy' },
  { q: 'Who funds us?', plugin: 'mapper' },
  { q: 'Our ecosystem', plugin: 'mapper' },
  { q: 'How do I share a dashboard?' },
  { q: 'New episode', plugin: 'podcasts' },
];
export const examplesFor = (has, extra = []) => [...extra, ...EXAMPLES].filter((e) => !e.plugin || has(e.plugin));

/* ------------------------------------------------------------- handlers */

const hitsOf = (results, n = 8) => results.slice(0, n).map((r) => ({ label: r.entry.title, sub: [r.entry.kind, r.entry.sub].filter(Boolean).join(' · '), href: r.entry.href, icon: r.entry.icon }));

/** What needs you: your open tasks, then the team's that are late or due within 14 days. */
function due(ctx, { late }) {
  const nodes = Object.values(ctx.docs.strategy?.nodes ?? {});
  const open = nodes.filter((n) => n.type === 'task' && n.status !== 'done');
  const now = ctx.today;
  const soon = new Date(Date.parse(`${now}T12:00:00Z`) + 14 * 864e5).toISOString().slice(0, 10);
  const row = (t) => ({ label: t.title, sub: t.end ? (t.end < now ? `Overdue · ${short(t.end)}` : `Due ${short(t.end)}`) : 'No date', href: linkTo('strategy', `#${t.id}`), icon: 'checklist', late: !!(t.end && t.end < now) });
  const byDate = (a, b) => (a.end ?? '9').localeCompare(b.end ?? '9');
  const mine = open.filter((n) => (n.assigneeIds ?? []).includes(ctx.me?.id) && (!late || (n.end && n.end < now))).sort(byDate);
  const team = open.filter((n) => !mine.includes(n) && n.end && (late ? n.end < now : n.end <= soon)).sort(byDate);
  const cards = [];
  cards.push(mine.length ? { type: 'list', title: late ? 'Yours, overdue' : 'Yours', items: mine.slice(0, 8).map(row), more: { href: 'me.html', label: 'My work →' } }
    : { type: 'text', title: 'Yours', text: late ? 'Nothing of yours is overdue.' : 'No open tasks are assigned to you.' });
  if (team.length) cards.push({ type: 'list', title: late ? 'Overdue across the team' : 'Due in the next two weeks, across the team', items: team.slice(0, 8).map(row) });
  return cards;
}

/** Learn how: help pages first, then courses in Teach, then the Library. */
function help(ctx, { topic }) {
  const q = topic.trim() || '';
  const terms = keywords(q).join(' ');
  if (!terms) return [{ type: 'text', title: 'Help', text: 'Ask about something, like “how do I share a dashboard?”', href: 'help.html' }];
  const cards = [];
  // Every word first; failing that, the entries that hold the most of the words.
  const loose = (idx) => {
    const all = search(idx, terms);
    const words = terms.split(' ');
    if (all.length || words.length < 2) return all;
    const by = new Map();
    for (const w of words) for (const r of search(idx, w)) { const x = by.get(r.entry.id) ?? { ...r, n: 0, score: 0 }; x.n++; x.score += r.score; by.set(r.entry.id, x); }
    const best = Math.max(0, ...[...by.values()].map((x) => x.n));
    return [...by.values()].filter((x) => x.n === best && best >= Math.ceil(words.length / 2)).sort((a, b) => b.score - a.score);
  };
  const helpHits = loose(ctx.help ?? []);
  cards.push(helpHits.length ? { type: 'list', title: 'Help guides', items: hitsOf(helpHits, 6), more: { href: `help.html`, label: 'All help →' } }
    : { type: 'text', title: 'Help guides', text: `No guide mentions “${q}” yet.`, href: 'help.html' });
  if (ctx.has('teach') || ctx.has('learn')) {
    const want = keywords(q);
    const courses = Object.values(ctx.docs.teach?.cartridges ?? {}).filter((c) => { const hay = fold([c.title, c.summary, c.description, ...(c.tags ?? [])].join(' ')); return want.some((w) => hay.includes(w)); });
    if (courses.length) cards.push({ type: 'list', title: 'Courses', items: courses.slice(0, 4).map((c) => ({ label: c.title || 'Untitled course', sub: c.summary ?? 'Course', href: ctx.has('teach') ? linkTo('teach', `#${c.id}`) : linkTo('learn'), icon: 'sec-teach' })) });
  }
  if (ctx.has('library')) {
    const lib = search((ctx.index ?? []).filter((e) => e.group === 'library'), terms);
    if (lib.length) cards.push({ type: 'list', title: 'In your Library', items: hitsOf(lib, 4) });
  }
  return cards;
}

/** Every actor on every map the person can see: [{ mapId, map, content, actor }] */
const actorsOf = (docs) => Object.entries(docs.maps?.maps ?? {}).flatMap(([mapId, map]) => Object.values(docs.mapContents?.[mapId]?.actors ?? {}).map((actor) => ({ mapId, map, content: docs.mapContents[mapId], actor })));
const end = (x) => (typeof x === 'object' && x ? x.actorId : x);

/** Who funds what: resource-flow links on the org's own maps, funder first. */
function funds(ctx, { target }) {
  const want = keywords(target).filter((w) => !['us', 'we'].includes(w));
  const flows = [];
  for (const [mapId, map] of Object.entries(ctx.docs.maps?.maps ?? {})) {
    const m = ctx.docs.mapContents?.[mapId] ?? {};
    for (const c of Object.values(m.connectors ?? {})) {
      if (c.type !== 'resource-flow') continue;
      const from = m.actors?.[end(c.from ?? c.source)], to = m.actors?.[end(c.to ?? c.target)];
      if (!from || !to) continue;
      flows.push({ mapId, map, c, from, to });
    }
  }
  if (!flows.length) return [{ type: 'text', title: 'No funding links yet', text: 'Draw a resource-flow link on an ecosystem map, from the funder to who it funds, and it shows up here.', href: linkTo('mapper') }];
  const hit = (a) => { const hay = fold(a.label); return want.every((w) => hay.includes(w)); };
  const shown = want.length ? flows.filter((f) => hit(f.to) || hit(f.from)) : flows;
  if (!shown.length) return [{ type: 'text', title: 'No match', text: `No resource-flow link touches “${target}”. There are ${plural(flows.length, 'funding link')} on your maps.` }];
  const byFunder = new Map();
  for (const f of shown) byFunder.set(f.from.label, [...(byFunder.get(f.from.label) ?? []), f]);
  const items = [...byFunder.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([name, fs]) => ({
    label: name, sub: fs.map((f) => `→ ${f.to.label}${f.c.label ? ` (${f.c.label})` : ''}`).join(' · '), href: linkTo('mapper', `#${fs[0].mapId}/${fs[0].from.id}`), icon: 'flow',
  }));
  const maps = new Set(shown.map((f) => f.map.title));
  return [{ type: 'list', title: `${plural(byFunder.size, 'funder')}, ${plural(shown.length, 'flow')}`, items: items.slice(0, 10), more: items.length > 10 ? { href: linkTo('mapper'), label: `${items.length - 10} more on the maps →` } : null, note: `From resource-flow links on ${[...maps].join(', ')}.` }];
}

/** Your ecosystem: the maps, how big they are, and the most connected actors. */
function ecosystem(ctx) {
  const entries = Object.entries(ctx.docs.maps?.maps ?? {});
  if (!entries.length) return [{ type: 'text', title: 'No maps yet', text: 'Start a map of the people and organisations around your work.', href: linkTo('mapper') }];
  const all = actorsOf(ctx.docs);
  const ties = new Map();
  let links = 0;
  for (const [mapId] of entries) for (const c of Object.values(ctx.docs.mapContents?.[mapId]?.connectors ?? {})) {
    links++;
    for (const id of [end(c.from ?? c.source), end(c.to ?? c.target)]) ties.set(`${mapId}/${id}`, (ties.get(`${mapId}/${id}`) ?? 0) + 1);
  }
  const top = all.filter((x) => x.actor.kind !== 'agent').map((x) => ({ ...x, n: ties.get(`${x.mapId}/${x.actor.id}`) ?? 0 })).sort((a, b) => b.n - a.n || String(a.actor.label).localeCompare(String(b.actor.label))).slice(0, 6);
  return [
    { type: 'stats', title: 'At a glance', stats: [{ n: entries.length, label: entries.length === 1 ? 'map' : 'maps' }, { n: all.filter((x) => x.actor.kind !== 'agent').length, label: 'actors' }, { n: links, label: 'links' }], href: linkTo('mapper') },
    { type: 'list', title: 'Maps', items: entries.slice(0, 5).map(([id, m]) => ({ label: m.title || 'Untitled map', sub: `${plural(Object.keys(ctx.docs.mapContents?.[id]?.actors ?? {}).length, 'actor')} · ${plural(Object.keys(ctx.docs.mapContents?.[id]?.connectors ?? {}).length, 'link')}`, href: linkTo('mapper', `#${id}`), icon: 'sec-mapper' })) },
    top.length && top[0].n > 0 ? { type: 'list', title: 'Most connected', items: top.map((x) => ({ label: x.actor.label, sub: `${plural(x.n, 'link')} · ${x.map.title}`, href: linkTo('mapper', `#${x.mapId}/${x.actor.id}`), icon: 'actor' })) } : null,
  ].filter(Boolean);
}

/** Start something: the matching quick start, or all of them. */
function create(ctx, { what }) {
  const w = keywords(what);
  const on = CREATE.filter((c) => ctx.has(c.plugin));
  const fit = on.filter((c) => c.words.some((x) => w.some((y) => y === x || y === `${x}s` || (x.length > 4 && y.startsWith(x)))));
  const pick = (fit.length ? fit : on).map((c) => ({ label: c.label, sub: c.sub, href: c.href(), icon: c.icon }));
  return [{ type: 'list', title: fit.length ? 'Start here' : `Nothing called “${what}” to start. These you can:`, items: pick, action: true }];
}

/** How we are doing: measures that match, with their latest value against target. */
function measure(ctx, { topic }) {
  const all = Object.values(measureIndex(ctx.docs.strategy ?? { nodes: {} }));
  if (!all.length) return [{ type: 'text', title: 'No measures yet', text: 'Add measures to an objective or goal in the plan, and they show up here.', href: linkTo('strategy') }];
  const want = keywords(topic);
  const match = (m) => { const hay = fold([m.name, m.nodeTitle, m.unit].join(' ')); return want.every((w) => hay.includes(w.replace(/s$/, ''))); };
  const shown = want.length ? all.filter(match) : all;
  if (!shown.length) return [{ type: 'text', title: 'No match', text: `No measure mentions “${topic}”. Try one of: ${all.slice(0, 4).map((m) => m.name).join(', ')}.` }];
  const items = shown.slice(0, 8).map((m) => {
    const f = ctx.docs.data ? measureFacts(m, seriesOf(m.id, ctx.docs.data)) : null;
    return { label: m.name, sub: m.nodeTitle, value: f?.value ?? null, unit: m.unit ?? '', ofTarget: f?.ofTarget ?? null, change: f?.change ?? null, date: f?.date ?? null, href: linkTo('strategy', `#${m.nodeId}`) };
  });
  return [{ type: 'measures', title: want.length ? `Measures on “${topic}”` : 'Every measure', items }];
}

/** Places: named places that match, and how much is pinned there. */
function place(ctx, { where }) {
  const doc = ctx.docs.place;
  const places = Object.values(doc?.places ?? {});
  if (!places.length) return [{ type: 'text', title: 'No places yet', text: 'Add the places you work in, then ask about them here.', href: linkTo('place', '#map') }];
  const want = keywords(where);
  const shown = places.filter((p) => { const hay = fold([p.name, p.description, ...(p.tags ?? [])].join(' ')); return want.every((w) => hay.includes(w)); });
  if (!shown.length) return [{ type: 'text', title: 'No match', text: `No place called “${where}”.`, href: linkTo('place', '#places') }];
  const pinned = (id) => Object.values(doc.pins ?? {}).filter((p) => p.placeId === id).length;
  const inside = (id) => places.filter((p) => p.within === id).length;
  return [{ type: 'list', title: plural(shown.length, 'place'), items: shown.slice(0, 8).map((p) => ({ label: p.name, sub: [p.kind && p.kind[0].toUpperCase() + p.kind.slice(1), pinned(p.id) ? plural(pinned(p.id), 'thing') + ' here' : '', inside(p.id) ? plural(inside(p.id), 'place') + ' inside' : ''].filter(Boolean).join(' · '), href: linkTo('place', `#map/${p.id}`), icon: 'pin' })) }];
}

function person(ctx, { name }) {
  const hits = search((ctx.index ?? []).filter((e) => e.group === 'people' || e.kind === 'Actor'), keywords(name).join(' '));
  return hits.length ? [{ type: 'list', title: 'People and actors', items: hitsOf(hits, 8) }] : [{ type: 'text', title: 'Nobody by that name', text: `No one on the team or your maps is called “${name}”.` }];
}

/** No intent: search everything, help last. */
function find(ctx, q) {
  const res = search(ctx.index ?? [], q, { limit: 12 });
  const hres = search(ctx.help ?? [], q, { limit: 3 });
  if (!res.length && !hres.length) return [{ type: 'text', title: 'Nothing found', text: `Nothing matches “${q}”. Try fewer words, or ask a question like “what needs me?”` }];
  return [res.length ? { type: 'list', title: 'Found', items: hitsOf(res, 10), more: { href: `search.html?q=${encodeURIComponent(q)}`, label: 'See all results →' } } : null,
    hres.length ? { type: 'list', title: 'Help', items: hitsOf(hres, 3) } : null].filter(Boolean);
}

const HANDLERS = { due, help, funds, ecosystem, create, measure, place, person };

/**
 * The answer to a question. `extra` intents (with their own `run`) are tried
 * first, so other modules can add to the box without changing this list.
 */
export function answer(q, ctx, { extra = [] } = {}) {
  const ids = new Set((ctx.plugins ?? []).map((p) => (typeof p === 'string' ? p : p.id)));
  const c = { ...ctx, has: (id) => ids.has(id) };
  const text = String(q ?? '').trim();
  if (!text) return { q: text, intent: null, cards: [], empty: true };
  const hit = readIntent(text, { extra });
  if (!hit) return { q: text, intent: { id: 'find', label: 'Search' }, cards: find(c, text) };
  const { intent, args } = hit;
  if (intent.plugin && !c.has(intent.plugin)) {
    const name = PLUGINS.find((p) => p.id === intent.plugin)?.name ?? 'The plugin this needs';
    return { q: text, intent, cards: [{ type: 'text', title: 'Not on for you', text: `${name} isn’t on for you, so this can’t be answered here. Here is what a search finds instead.` }, ...find(c, text)] };
  }
  const run = intent.run ?? HANDLERS[intent.id];
  return { q: text, intent, cards: run(c, args, text) };
}
