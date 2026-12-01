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
import { t, locale } from '../i18n/index.js';

const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const plural = (n, one, _many = null) => t(`tools.count.${one.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n });
/** @type {Intl.DateTimeFormatOptions} */
const SHORT = { month: 'short', day: 'numeric' };
const short = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(locale(), SHORT) : '');
/** Words that carry no meaning for matching names: "the", "our", "a". */
const STOP = new Set(['the', 'a', 'an', 'our', 'my', 'we', 'us', 'on', 'of', 'for', 'to', 'in', 'is', 'are', 'with', 'about', 'do', 'does', 'it', 'and', 'what', 'how', 'who',
  // French (folded): the box understands questions in French too.
  'le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'de', "d'", 'notre', 'nos', 'mon', 'ma', 'mes', 'nous', 'sur', 'pour', 'au', 'aux', 'en', 'dans', 'est', 'sont', 'avec', 'et', 'quoi', 'comment', 'qui', 'que']);
export const keywords = (s) => fold(s).replace(/[^\p{L}\p{N}' -]/gu, ' ').split(' ').filter((w) => w && !STOP.has(w));

/* ------------------------------------------------------------- creating */

/** "new plan", "add an actor", "record an episode": what each word starts. */
export const CREATE = [
  { words: ['task', 'todo', 'to-do', 'tache'], plugin: 'strategy', label: t('tools.auto.intents.addATask'), sub: t('tools.auto.intents.inAWorkplan'), icon: 'checklist', href: () => linkTo('strategy', '#workplans') },
  { words: ['plan', 'objective', 'goal', 'workplan', 'objectif', 'but'], plugin: 'strategy', label: t('tools.auto.intents.addToThePlan'), sub: t('tools.auto.intents.anObjectiveGoalOrWorkplan'), icon: 'target', href: () => linkTo('strategy') },
  { words: ['map', 'actor', 'agent', 'link', 'ecosystem', 'carte', 'acteur', 'lien', 'ecosysteme'], plugin: 'mapper', label: t('tools.auto.intents.mapTheEcosystem'), sub: t('tools.auto.intents.addActorsAndLinks'), icon: 'sec-mapper', href: () => linkTo('mapper') },
  { words: ['episode', 'podcast', 'recording', 'show', 'balado', 'enregistrement', 'emission'], plugin: 'podcasts', label: t('tools.auto.intents.newEpisode'), sub: t('tools.auto.intents.recordUploadOrLink'), icon: 'mic', href: () => linkTo('podcasts') },
  { words: ['post', 'tweet', 'social', 'publication'], plugin: 'social', label: t('tools.auto.intents.createAPost'), sub: t('tools.auto.intents.forEveryNetworkAtOnce'), icon: 'share', href: () => linkTo('social', '#compose') },
  { words: ['reading', 'paper', 'reference', 'source', 'article', 'doc', 'lecture', 'document'], plugin: 'library', label: t('tools.auto.intents.addAReading'), sub: t('tools.auto.intents.aPaperReportOrLink'), icon: 'books', href: () => linkTo('library', '#files/all') },
  { words: ['asset', 'file', 'photo', 'image', 'upload', 'video', 'atout', 'fichier'], plugin: 'assets', label: t('tools.auto.intents.uploadAssets'), sub: t('tools.auto.intents.filesPhotosAudio'), icon: 'cloudUpload', href: () => linkTo('assets') },
  { words: ['page', 'site', 'news', 'nouvelle', 'nouvelles'], plugin: 'pages', label: t('tools.auto.intents.writeAPage'), sub: t('tools.auto.intents.forYourPublicSite'), icon: 'fileText', href: () => linkTo('pages') },
  { words: ['course', 'module', 'lesson', 'cartridge', 'cours', 'lecon', 'cartouche'], plugin: 'teach', label: t('tools.auto.intents.startACourse'), sub: t('tools.auto.intents.aNewCartridgeInTeach'), icon: 'sec-teach', href: () => linkTo('teach', '#new') },
  { words: ['place', 'pin', 'location', 'lieu', 'epingle'], plugin: 'place', label: t('tools.auto.intents.addAPlace'), sub: t('tools.auto.intents.onYourMapOfPlaces'), icon: 'pin', href: () => linkTo('place', '#map') },
  { words: ['output', 'knowledge', 'finding', 'brief', 'savoir', 'savoirs', 'constat', 'note'], plugin: 'mobilize', label: t('tools.auto.intents.shareWhatWeKnow'), sub: t('tools.auto.intents.aKnowledgeObjectAndIts'), icon: 'sec-mobilize', href: () => linkTo('mobilize') },
];

/* -------------------------------------------------------------- intents */

/**
 * Each intent: an id, a label for the answer's heading, the plugin it reads
 * (if any) and a test that returns its arguments, or null when it doesn't fit.
 * They are tried in order; the first that fits answers.
 */
export const INTENTS = [
  { id: 'due', label: t('tools.auto.intents.whatNeedsYou'), plugin: 'strategy', icon: 'checklist',
    test: (q) => (/\b(what'?s|what is|whats) (due|late|overdue|next)\b|\bwhat needs (me|you|us|doing)\b|\bmy (tasks|work|to-?dos?)\b|\boverdue\b|\bdue (today|soon|this|next)\b/.test(q) ? { late: /\b(late|overdue)\b/.test(q) } : null) },
  { id: 'help', label: t('tools.auto.intents.learnHow'), icon: 'help',
    test: (q) => { const m = q.match(/^(how (do|can|should|would) (i|we|you)|how to|where (can|do|should) (i|we) (learn|find out|read)( about)?|teach me( about)?|learn( about)?|help( me)?( with)?|what is|what are)\b\s*(.*)$/); return m ? { topic: m[m.length - 1] } : null; } },
  { id: 'funds', label: t('tools.auto.intents.whoFundsWhat'), plugin: 'mapper', icon: 'flow',
    test: (q) => { const m = q.match(/\bwho (funds|pays for|supports|backs|gives to)\s*(.*)$|\b(funders?|funding|money flows?)\b(?: (?:of|for|to))?\s*(.*)$/); return m ? { target: (m[2] ?? m[4] ?? '').replace(/\?$/, '') } : null; } },
  { id: 'ecosystem', label: t('tools.auto.intents.yourEcosystem'), plugin: 'mapper', icon: 'sec-mapper',
    test: (q) => (/\b(our|my|the) (ecosystem|network|map)s?\b|^ecosystem\b|\bwho'?s around\b|\bwho is around\b/.test(q) ? {} : null) },
  { id: 'create', label: t('tools.auto.intents.startSomething'), icon: 'plus',
    test: (q) => { const m = q.match(/^(new|add|create|start|record|upload|write|draft|make|post|log)\b\s*(?:a |an |the |some )?(.*)$/); return m ? { verb: m[1], what: m[2] } : null; } },
  { id: 'measure', label: t('tools.auto.intents.howWeAreDoing'), plugin: 'strategy', icon: 'target',
    test: (q) => { const m = q.match(/^how (?:are|is) (?:we|it|our|the|things)\b\s*(?:doing|going|tracking)?\s*(?:on|with)?\s*(.*)$|\bprogress (?:on|for|with)\s*(.*)$|^how'?s (?:our |the )?(.*?) (?:going|doing|tracking)$|^(?:measures|kpis?|results)\b\s*(?:for|on)?\s*(.*)$/); return m ? { topic: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').replace(/\?$/, '') } : null; } },
  { id: 'place', label: t('tools.auto.intents.places'), plugin: 'place', icon: 'pin',
    test: (q) => { const m = q.match(/^(?:near|around|places? (?:in|near|around)|where is|where's|map of|what'?s in|in)\s+(.+)$/); return m ? { where: m[1].replace(/\?$/, '') } : null; } },
  { id: 'person', label: t('tools.auto.intents.people'), icon: 'person',
    test: (q) => { const m = q.match(/^(?:who is|who's|find|contact)\s+(.+)$/); return m ? { name: m[1].replace(/\?$/, '') } : null; } },
];
/**
 * The same intents asked in French. Questions are folded first (lower case,
 * no accents), so these match "Qu’est-ce qui m’attend?" as well as "qu'est-ce qui m'attend".
 */
const FR_TESTS = {
  due: (q) => (/\bqu'est-ce qui (m'|nous |t'|vous )?attend\b|\bce qui (m'|nous )attend\b|\b(mes|nos) taches\b|\bmon travail\b|\ben retard\b|\ba faire\b|\b(echeances?|echu)\b/.test(q) ? { late: /\bretard\b/.test(q) } : null),
  help: (q) => { const m = q.match(/^(comment(?! (?:allons|va |vont|avance|avancent|se porte))|ou (?:puis-je|peut-on) (?:apprendre|trouver|lire)|apprends?-moi|aide(?:-moi)?(?: avec| sur| pour)?|apprendre(?: sur| a)?|qu'est-ce que|qu'est-ce qu'|c'est quoi)\s*(.*)$/); return m ? { topic: m[2] } : null; },
  funds: (q) => { const m = q.match(/\bqui (?:nous |me )?(?:finance|paie|soutient|appuie|donne a)\s*(.*)$/) ?? q.match(/\b(?:bailleurs? de fonds|financements?|financeurs?|flux d'argent)\b(?: (?:de|du|des|pour|a))?\s*(.*)$/); return m ? { target: m[1].replace(/\?$/, '') } : null; },
  ecosystem: (q) => (/\b(notre|mon|l'|le|la) ?(ecosysteme|reseau|carte)s?\b|^ecosysteme\b|\bqui est autour\b/.test(q) ? {} : null),
  create: (q) => { const m = q.match(/^(nouveau|nouvel|nouvelle|ajouter|ajoute|creer|cree|commencer|demarrer|enregistrer|televerser|ecrire|rediger|publier|consigner)\b\s*(?:un |une |le |la |l'|des |du )?(.*)$/); return m ? { verb: m[1], what: m[2] } : null; },
  measure: (q) => { const m = q.match(/^(?:comment (?:allons-nous|va|vont|avance|avancent|se porte)|ou en (?:sommes-nous|est|sont))\b\s*(?:(?:avec|sur|pour|des|du|de|les|la|le|l'|notre|nos)\b\s*)*(.*)$|\bprogres (?:sur|pour|de|du|avec)\s*(.*)$|^(?:mesures|indicateurs|resultats)\b\s*(?:pour|sur|de)?\s*(.*)$/); return m ? { topic: (m[1] ?? m[2] ?? m[3] ?? '').replace(/\?$/, '') } : null; },
  place: (q) => { const m = q.match(/^(?:pres de|autour de|lieux? (?:a|en|pres de|autour de)|ou est|ou se trouve|carte de|qu'y a-t-il a)\s+(.+)$/); return m ? { where: m[1].replace(/\?$/, '') } : null; },
  person: (q) => { const m = q.match(/^(?:qui est|trouver|joindre|contacter)\s+(.+)$/); return m ? { name: m[1].replace(/\?$/, '') } : null; },
};
export const intentById = Object.fromEntries(INTENTS.map((i) => [i.id, i]));

/** The intent a question fits, with its arguments: { intent, args } or null for a plain search. */
export function readIntent(q, { extra = [] } = {}) {
  const f = fold(q).replace(/[?!.]+$/, '').trim();
  if (!f) return null;
  for (const intent of [...extra, ...INTENTS]) {
    const args = intent.test(f, q) ?? FR_TESTS[intent.id]?.(f, q) ?? null;
    if (args) return { intent, args };
  }
  return null;
}

/** Examples to show under an empty box, only for plugins the person has. */
export const EXAMPLES = [
  { q: t('tools.auto.intents.whatNeedsMe'), plugin: 'strategy' },
  { q: t('tools.auto.intents.howAreWeDoingOn'), plugin: 'strategy' },
  { q: t('tools.auto.intents.whoFundsUs'), plugin: 'mapper' },
  { q: t('tools.auto.intents.ourEcosystem'), plugin: 'mapper' },
  { q: t('tools.auto.intents.howDoIShareA') },
  { q: t('tools.auto.intents.newEpisode'), plugin: 'podcasts' },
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
  const row = (tx) => ({ label: tx.title, sub: tx.end ? (tx.end < now ? t('tools.auto.intents.overdue', { short: short(tx.end) }) : t('tools.auto.intents.due', { short: short(tx.end) })) : t('tools.auto.intents.noDate'), href: linkTo('strategy', `#${tx.id}`), icon: 'checklist', late: !!(tx.end && tx.end < now) });
  const byDate = (a, b) => (a.end ?? '9').localeCompare(b.end ?? '9');
  const mine = open.filter((n) => (n.assigneeIds ?? []).includes(ctx.me?.id) && (!late || (n.end && n.end < now))).sort(byDate);
  const team = open.filter((n) => !mine.includes(n) && n.end && (late ? n.end < now : n.end <= soon)).sort(byDate);
  const cards = [];
  cards.push(mine.length ? { type: 'list', title: late ? t('tools.auto.intents.yoursOverdue') : t('tools.auto.intents.yours'), items: mine.slice(0, 8).map(row), more: { href: 'me.html', label: t('tools.auto.intents.myWork') } }
    : { type: 'text', title: t('tools.auto.intents.yours'), text: late ? t('tools.auto.intents.nothingOfYoursIsOverdue') : t('tools.auto.intents.noOpenTasksAreAssigned') });
  if (team.length) cards.push({ type: 'list', title: late ? t('tools.auto.intents.overdueAcrossTheTeam') : t('tools.auto.intents.dueInTheNextTwo'), items: team.slice(0, 8).map(row) });
  return cards;
}

/** Learn how: help pages first, then courses in Teach, then the Library. */
function help(ctx, { topic }) {
  const q = topic.trim() || '';
  const terms = keywords(q).join(' ');
  if (!terms) return [{ type: 'text', title: t('tools.auto.intents.help'), text: t('tools.auto.intents.askAboutSomethingLikeHow'), href: 'help.html' }];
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
  cards.push(helpHits.length ? { type: 'list', title: t('tools.auto.intents.helpGuides'), items: hitsOf(helpHits, 6), more: { href: `help.html`, label: t('tools.auto.intents.allHelp') } }
    : { type: 'text', title: t('tools.auto.intents.helpGuides'), text: t('tools.auto.intents.noGuideMentionsYet', { q }), href: 'help.html' });
  if (ctx.has('teach') || ctx.has('learn')) {
    const want = keywords(q);
    const courses = Object.values(ctx.docs.teach?.cartridges ?? {}).filter((c) => { const hay = fold([c.title, c.summary, c.description, ...(c.tags ?? [])].join(' ')); return want.some((w) => hay.includes(w)); });
    if (courses.length) cards.push({ type: 'list', title: t('tools.auto.intents.courses'), items: courses.slice(0, 4).map((c) => ({ label: c.title || t('tools.auto.intents.untitledCourse'), sub: c.summary ?? t('tools.auto.intents.course'), href: ctx.has('teach') ? linkTo('teach', `#${c.id}`) : linkTo('learn'), icon: 'sec-teach' })) });
  }
  if (ctx.has('library')) {
    const lib = search((ctx.index ?? []).filter((e) => e.group === 'library'), terms);
    if (lib.length) cards.push({ type: 'list', title: t('tools.auto.intents.inYourLibrary'), items: hitsOf(lib, 4) });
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
  if (!flows.length) return [{ type: 'text', title: t('tools.auto.intents.noFundingLinksYet'), text: t('tools.auto.intents.drawAResourceFlowLink'), href: linkTo('mapper') }];
  const hit = (a) => { const hay = fold(a.label); return want.every((w) => hay.includes(w)); };
  const shown = want.length ? flows.filter((f) => hit(f.to) || hit(f.from)) : flows;
  if (!shown.length) return [{ type: 'text', title: t('tools.auto.intents.noMatch'), text: t('tools.auto.intents.noResourceFlowLinkTouches', { target, plural: plural(flows.length, 'funding link') }) }];
  const byFunder = new Map();
  for (const f of shown) byFunder.set(f.from.label, [...(byFunder.get(f.from.label) ?? []), f]);
  const items = [...byFunder.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([name, fs]) => ({
    label: name, sub: fs.map((f) => `→ ${f.to.label}${f.c.label ? ` (${f.c.label})` : ''}`).join(' · '), href: linkTo('mapper', `#${fs[0].mapId}/${fs[0].from.id}`), icon: 'flow',
  }));
  const maps = new Set(shown.map((f) => f.map.title));
  return [{ type: 'list', title: `${plural(byFunder.size, 'funder')}, ${plural(shown.length, 'flow')}`, items: items.slice(0, 10), more: items.length > 10 ? { href: linkTo('mapper'), label: t('tools.auto.intents.moreOnTheMaps', { x: items.length - 10 }) } : null, note: t('tools.auto.intents.fromResourceFlowLinksOn', { join: [...maps].join(', ') }) }];
}

/** Your ecosystem: the maps, how big they are, and the most connected actors. */
function ecosystem(ctx) {
  const entries = Object.entries(ctx.docs.maps?.maps ?? {});
  if (!entries.length) return [{ type: 'text', title: t('tools.auto.intents.noMapsYet'), text: t('tools.auto.intents.startAMapOfThe'), href: linkTo('mapper') }];
  const all = actorsOf(ctx.docs);
  const ties = new Map();
  let links = 0;
  for (const [mapId] of entries) for (const c of Object.values(ctx.docs.mapContents?.[mapId]?.connectors ?? {})) {
    links++;
    for (const id of [end(c.from ?? c.source), end(c.to ?? c.target)]) ties.set(`${mapId}/${id}`, (ties.get(`${mapId}/${id}`) ?? 0) + 1);
  }
  const top = all.filter((x) => x.actor.kind !== 'agent').map((x) => ({ ...x, n: ties.get(`${x.mapId}/${x.actor.id}`) ?? 0 })).sort((a, b) => b.n - a.n || String(a.actor.label).localeCompare(String(b.actor.label))).slice(0, 6);
  return [
    { type: 'stats', title: t('tools.auto.intents.atAGlance'), stats: [{ n: entries.length, label: t('tools.stat.map', { n: entries.length }) }, { n: all.filter((x) => x.actor.kind !== 'agent').length, label: t('tools.stat.actor', { n: all.filter((x) => x.actor.kind !== 'agent').length }) }, { n: links, label: t('tools.stat.link', { n: links }) }], href: linkTo('mapper') },
    { type: 'list', title: t('tools.auto.intents.maps'), items: entries.slice(0, 5).map(([id, m]) => ({ label: m.title || t('tools.auto.intents.untitledMap'), sub: `${plural(Object.keys(ctx.docs.mapContents?.[id]?.actors ?? {}).length, 'actor')} · ${plural(Object.keys(ctx.docs.mapContents?.[id]?.connectors ?? {}).length, 'link')}`, href: linkTo('mapper', `#${id}`), icon: 'sec-mapper' })) },
    top.length && top[0].n > 0 ? { type: 'list', title: t('tools.auto.intents.mostConnected'), items: top.map((x) => ({ label: x.actor.label, sub: `${plural(x.n, 'link')} · ${x.map.title}`, href: linkTo('mapper', `#${x.mapId}/${x.actor.id}`), icon: 'actor' })) } : null,
  ].filter(Boolean);
}

/** Start something: the matching quick start, or all of them. */
function create(ctx, { what }) {
  const w = keywords(what);
  const on = CREATE.filter((c) => ctx.has(c.plugin));
  const fit = on.filter((c) => c.words.some((x) => w.some((y) => y === x || y === `${x}s` || (x.length > 4 && y.startsWith(x)))));
  const pick = (fit.length ? fit : on).map((c) => ({ label: c.label, sub: c.sub, href: c.href(), icon: c.icon }));
  return [{ type: 'list', title: fit.length ? t('tools.auto.intents.startHere') : t('tools.auto.intents.nothingCalledToStartThese', { what }), items: pick, action: true }];
}

/** How we are doing: measures that match, with their latest value against target. */
function measure(ctx, { topic }) {
  const all = Object.values(measureIndex(ctx.docs.strategy ?? { nodes: {} }));
  if (!all.length) return [{ type: 'text', title: t('tools.auto.intents.noMeasuresYet'), text: t('tools.auto.intents.addMeasuresToAnObjective'), href: linkTo('strategy') }];
  const want = keywords(topic);
  const match = (m) => { const hay = fold([m.name, m.nodeTitle, m.unit].join(' ')); return want.every((w) => hay.includes(w.replace(/s$/, ''))); };
  const shown = want.length ? all.filter(match) : all;
  if (!shown.length) return [{ type: 'text', title: t('tools.auto.intents.noMatch'), text: t('tools.auto.intents.noMeasureMentionsTryOne', { topic, join: all.slice(0, 4).map((m) => m.name).join(', ') }) }];
  const items = shown.slice(0, 8).map((m) => {
    const f = ctx.docs.data ? measureFacts(m, seriesOf(m.id, ctx.docs.data)) : null;
    return { label: m.name, sub: m.nodeTitle, value: f?.value ?? null, unit: m.unit ?? '', ofTarget: f?.ofTarget ?? null, change: f?.change ?? null, date: f?.date ?? null, href: linkTo('strategy', `#${m.nodeId}`) };
  });
  return [{ type: 'measures', title: want.length ? t('tools.auto.intents.measuresOn', { topic }) : t('tools.auto.intents.everyMeasure'), items }];
}

/** Places: named places that match, and how much is pinned there. */
function place(ctx, { where }) {
  const doc = ctx.docs.place;
  const places = Object.values(doc?.places ?? {});
  if (!places.length) return [{ type: 'text', title: t('tools.auto.intents.noPlacesYet'), text: t('tools.auto.intents.addThePlacesYouWork'), href: linkTo('place', '#map') }];
  const want = keywords(where);
  const shown = places.filter((p) => { const hay = fold([p.name, p.description, ...(p.tags ?? [])].join(' ')); return want.every((w) => hay.includes(w)); });
  if (!shown.length) return [{ type: 'text', title: t('tools.auto.intents.noMatch'), text: t('tools.auto.intents.noPlaceCalled', { where }), href: linkTo('place', '#places') }];
  const pinned = (id) => Object.values(doc.pins ?? {}).filter((p) => p.placeId === id).length;
  const inside = (id) => places.filter((p) => p.within === id).length;
  return [{ type: 'list', title: plural(shown.length, 'place'), items: shown.slice(0, 8).map((p) => ({ label: p.name, sub: [p.kind && p.kind[0].toUpperCase() + p.kind.slice(1), pinned(p.id) ? plural(pinned(p.id), 'thing') + ` ${t('tools.auto.intents.here')}` : '', inside(p.id) ? plural(inside(p.id), 'place') + ` ${t('tools.auto.intents.inside')}` : ''].filter(Boolean).join(' · '), href: linkTo('place', `#map/${p.id}`), icon: 'pin' })) }];
}

function person(ctx, { name }) {
  const hits = search((ctx.index ?? []).filter((e) => e.group === 'people' || e.kind === 'Actor'), keywords(name).join(' '));
  return hits.length ? [{ type: 'list', title: t('tools.auto.intents.peopleAndActors'), items: hitsOf(hits, 8) }] : [{ type: 'text', title: t('tools.auto.intents.nobodyByThatName'), text: t('tools.auto.intents.noOneOnTheTeam', { name }) }];
}

/** No intent: search everything, help last. */
function find(ctx, q) {
  const res = search(ctx.index ?? [], q, { limit: 12 });
  const hres = search(ctx.help ?? [], q, { limit: 3 });
  if (!res.length && !hres.length) return [{ type: 'text', title: t('tools.auto.intents.nothingFound'), text: t('tools.auto.intents.nothingMatchesTryFewerWords', { q }) }];
  return [res.length ? { type: 'list', title: t('tools.auto.intents.found'), items: hitsOf(res, 10), more: { href: `search.html?q=${encodeURIComponent(q)}`, label: t('tools.auto.intents.seeAllResults') } } : null,
    hres.length ? { type: 'list', title: t('tools.auto.intents.help'), items: hitsOf(hres, 3) } : null].filter(Boolean);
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
  if (!hit) return { q: text, intent: { id: 'find', label: t('tools.auto.commandBox.search') }, cards: find(c, text) };
  const { intent, args } = hit;
  if (intent.plugin && !c.has(intent.plugin)) {
    const name = PLUGINS.find((p) => p.id === intent.plugin)?.name ?? t('tools.auto.intents.thePluginThisNeeds');
    return { q: text, intent, cards: [{ type: 'text', title: t('tools.auto.intents.notOnForYou'), text: t('tools.auto.intents.isntOnForYouSo', { name }) }, ...find(c, text)] };
  }
  const run = intent.run ?? HANDLERS[intent.id];
  return { q: text, intent, cards: run(c, args, text) };
}
