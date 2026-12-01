import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { loadD3 } from '../ui/Sunburst.js';
import { uiConfirm, uiPrompt } from '../ui/dialog.js';
import { saveDoc, session, canWriteDoc } from '../platform/storage.js';
import { loadOrg, loadAssets, loadMaps, loadLibrary, loadPodcasts, loadStrategy, loadGraphSettings } from '../platform/docs.js';
import { loadAllMaps } from '../platform/maps.js';
import { ABCD, abcdById } from '../platform/assetHub.js';
import { VOCABS, ABCD_CLASSES, CLASS_CHOICES, NODE_KINDS, defaultGraphSettings, buildGraph, EXPORTS, toTurtle } from '../platform/graph.js';
import { adjacency, pageRank, betweenness, communities, components, ask, around, findNodes, findLoops, ASK_CHIPS } from '../platform/graphAlgo.js';
import { rhizomeTabs } from '../rhizome/tabs.js';
import { enabledPlugins, linkTo } from '../plugins.js';
import { t, locale } from '../i18n/index.js';

/** How to call the export API: code, so it reads the same in every language. */
const apiSample = () => `GET ${location.origin}/api/graph/export?format=turtle\nAuthorization: Bearer dk_…\n\nformat = turtle | jsonld | ntriples`;

/**
 * The graph (alpha 0.2, PR 7, as the experimental asset graph under Assets).
 * Alpha 0.4: out of experimental, and a tab of Rhizome (its sub-plugin now),
 * with Rhizome's tabs and side nav. Everything the org knows, as one web of
 * linked facts.
 *
 *   #explore[/<question>]   graph search: a name unfolds its network ring by ring,
 *                           "A to B" finds the way between two things, chips ask the rest
 *   #explore/@<iri>         the network around one thing (a click on the graph)
 *   #loops                  the feedback loops drawn on the maps, and near misses (alpha 0.4)
 *   #insights               most connected, bridges, clusters, islands, ABCD balance
 *   #ontology               which vocabularies the graph speaks, and the class of each ABCD type
 *   #export                 Turtle, JSON-LD and N-Triples, and read-only API keys
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'graph', org });
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');
app.classList.add('frame', 'graph-app');
let side = h('nav');
const main = h('section', { class: 'palette-main graph-main' });
app.replaceChildren(side, main);

let settings = loadGraphSettings();
const canSet = canWriteDoc('graph');
function loadDocs() {
  const maps = plugins.has('mapper') ? loadMaps() : null;
  return {
    org, maps, mapContents: maps ? loadAllMaps(maps) : {},
    library: plugins.has('library') ? loadLibrary() : null,
    podcasts: plugins.has('podcasts') ? loadPodcasts() : null,
    strategy: plugins.has('strategy') ? loadStrategy() : null,
    assets: loadAssets(),
  };
}
const docs = loadDocs();
let g = null;
let adj = null;
let stats = null;
function rebuild() {
  g = buildGraph(docs, settings, { plugins });
  adj = adjacency(g);
  stats = null;
}
rebuild();
/** The insights, worked out once per graph. */
function insights() {
  if (stats) return stats;
  const pr = pageRank(g, { adj });
  const bc = betweenness(g, { adj });
  const cm = communities(g, { adj });
  stats = { pr, bc, cm, comps: components(g, { adj }) };
  return stats;
}

const n = (count, word, _plural = null) => t(`graph.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const route = () => {
  const raw = location.hash.slice(1) || 'explore';
  const i = raw.indexOf('/');
  return i < 0 ? [raw, ''] : [raw.slice(0, i), decodeURIComponent(raw.slice(i + 1))];
};
const exploreHref = (q) => `#explore/${encodeURIComponent(q)}`;
const kindOf = (node) => NODE_KINDS[node?.kind] ?? NODE_KINDS.asset;
/** The word for a kind of node, in the reader's language. */
const kindWord = (k) => (NODE_KINDS[k] ? t(`graph.kind.${k}`) : k);
const kindOfWord = (node) => kindWord(NODE_KINDS[node?.kind] ? node.kind : 'asset');
const colourOf = (node) => (node?.abcd && abcdById[node.abcd]?.color) || kindOf(node).color;


function render() {
  const [view, arg] = route();
  drawSide(view);
  const scroll = main.scrollTop;
  let page;
  if (view === 'insights') page = Insights();
  else if (view === 'loops') page = Loops();
  else if (view === 'ontology') page = Ontology();
  else if (view === 'export') page = Export();
  else page = Explore(arg);
  main.replaceChildren(page);
  if (view !== 'explore') main.scrollTop = scroll;
}

const GRAPH_VIEWS = [
  { id: 'explore', label: t('graph.auto.main.graphSearch'), icon: 'search' },
  { id: 'loops', label: t('graph.auto.main.loops'), icon: 'refresh' },
  { id: 'insights', label: t('graph.auto.main.insights'), icon: 'lightbulb' },
  { id: 'ontology', label: t('graph.auto.main.ontology'), icon: 'tree' },
  { id: 'export', label: t('graph.auto.main.exportAndApi'), icon: 'export' },
];
let loopsOf = null;
const loops = () => (loopsOf ??= findLoops(g));

function drawSide(view) {
  const nodes = Object.values(g.nodes);
  const sub = { explore: `${n(nodes.length, 'thing')} · ${n(g.edges.length, 'link')}`, loops: t('graph.auto.main.onYourMaps', { x: n(loops().loops.length, 'feedback loop') }), insights: t('graph.auto.main.hubsBridgesClustersIslands'),
    ontology: t('graph.auto.main.vocabulariesInUse', { length: VOCABS.filter((v) => v.core || settings.vocabs[v.prefix] !== false).length }), export: t('graph.auto.main.asLinkedData', { x: n(g.triples.length, 'fact') }) };
  side = swapSide(side, SideNav({ label: 'Rhizome', sections: [
    { title: t('graph.auto.main.graph'), items: GRAPH_VIEWS.map((v) => ({ label: v.label, sub: sub[v.id], icon: v.icon, href: `#${v.id}`, on: view === v.id })) },
    { title: 'Rhizome', items: rhizomeTabs('graph').filter((tx) => tx.id !== 'graph').map((tx) => ({ label: tx.label, icon: tx.icon, href: tx.href })) },
    linkTo('assets') && { title: t('graph.auto.main.elsewhereInDashi'), items: [
      { label: t('graph.auto.main.assets'), sub: t('graph.auto.main.filesMapsPeopleStoriesAnd'), icon: 'sec-assets', href: linkTo('assets') },
    ] },
  ].filter(Boolean) }));
}

/** Rhizome's header with the Graph tab on, then the graph's own views. */
const tabs = (current) => h('div', { class: 'gx-head' },
  PluginHeader('rhizome', { tabs: rhizomeTabs('graph'), current: 'graph' }),
  h('nav', { class: 'gx-views', 'aria-label': t('graph.auto.main.graphViews') }, GRAPH_VIEWS.map((v) =>
    h('a', { href: `#${v.id}`, class: v.id === current ? 'on' : '', 'aria-current': v.id === current ? 'page' : null }, icon(v.icon, 14), v.label))));

/* --------------------------------------------------------------- explore */

/** Positions survive between questions, so the graph moves, not jumps. */
const pos = new Map();
let zoomT = null;

function resultFor(arg) {
  if (!arg) return null;
  if (arg.startsWith('@')) return around(g, arg.slice(1), { adj });
  return ask(g, arg, { adj });
}

function Explore(arg) {
  setCrumbs(arg ? [{ label: arg.startsWith('@') ? (g.nodes[arg.slice(1)]?.label ?? t('graph.auto.main.aroundOneThing')) : arg }] : []);
  const result = resultFor(arg);
  const input = h('input', { class: 'input gx-input', type: 'search', placeholder: t('graph.auto.main.typeANameOrCifar'), value: arg.startsWith('@') ? (g.nodes[arg.slice(1)]?.label ?? '') : arg, 'aria-label': t('graph.auto.main.searchTheGraph'), autocomplete: 'off' });
  const suggest = h('ul', { class: 'gx-suggest', role: 'listbox', hidden: true });
  const go = (q) => { suggest.hidden = true; location.hash = q ? exploreHref(q) : '#explore'; };
  input.addEventListener('input', () => {
    const q = input.value.trim();
    const hits = q.length > 1 && !/ to /i.test(q) ? findNodes(g, q, { limit: 6 }) : [];
    suggest.replaceChildren(...hits.map((iri) => h('li', {},
      h('button', { type: 'button', onclick: () => go(`@${iri}`) },
        h('span', { class: 'gx-dot', style: `--c:${colourOf(g.nodes[iri])}` }),
        h('span', {}, g.nodes[iri].label),
        h('small', {}, kindOfWord(g.nodes[iri]))))));
    suggest.hidden = !hits.length;
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(input.value.trim()); if (e.key === 'Escape') suggest.hidden = true; });
  input.addEventListener('blur', () => setTimeout(() => { suggest.hidden = true; }, 150));

  const chips = h('div', { class: 'gx-chips' },
    ASK_CHIPS.map((c) => h('a', { class: `gx-chip${arg === c.q ? ' on' : ''}`, href: exploreHref(c.q) }, icon(c.icon, 14), c.label)),
    arg && h('a', { class: 'gx-chip ghost', href: '#explore' }, icon('close', 13), t('graph.auto.main.clear')));

  const stage = h('div', { class: 'gx-stage' });
  const panel = h('aside', { class: 'gx-panel' }, Panel(result));
  const wrap = h('div', { class: 'graph-explore' },
    tabs('explore'),
    h('div', { class: 'gx-search' }, h('div', { class: 'gx-field' }, icon('search', 16), input, suggest), chips),
    h('div', { class: 'gx-body' }, stage, panel));
  requestAnimationFrame(() => drawGraph(stage, result));
  return wrap;
}

/** What the question found, and the chosen thing's facts. */
function Panel(result) {
  if (!result) {
    const kinds = {};
    for (const nd of Object.values(g.nodes)) kinds[nd.kind] = (kinds[nd.kind] ?? 0) + 1;
    return [
      h('h2', {}, t('graph.auto.main.askTheGraph')),
      h('p', { class: 'gx-note' }, t('graph.auto.main.typeTheNameOfA')),
      h('ul', { class: 'gx-tries' },
        [['most connected', t('graph.auto.main.mostConnected')], ['bridges', t('graph.ask.bridgesWord')], ['islands', t('graph.ask.islandsWord')]].map(([q, said]) => h('li', {}, h('a', { href: exploreHref(q) }, `“${said}”`))),
        pathExample() && h('li', {}, h('a', { href: exploreHref(pathExample()) }, `“${pathExample()}”`))),
      h('h3', {}, t('graph.auto.main.inTheGraph')),
      h('ul', { class: 'gx-kinds' }, Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, c]) => h('li', {},
        h('span', { class: 'gx-dot', style: `--c:${NODE_KINDS[k]?.color ?? '#888'}` }), kindWord(k), h('b', {}, c)))),
      h('p', { class: 'gx-foot' }, t('graph.auto.main.inAll', { x: n(g.triples.length, 'fact') })),
    ];
  }
  const focus = result.focus ? g.nodes[result.focus] : null;
  const list = result.kind === 'groups' && result.groups
    ? result.groups.slice(0, 8).map((grp, i) => h('div', { class: 'gx-group' },
      h('div', { class: 'gx-group-head' }, h('span', { class: 'gx-dot', style: `--c:${GROUP_COLOURS[i % GROUP_COLOURS.length]}` }), n(grp.length, 'thing')),
      h('ul', { class: 'gx-list' }, grp.slice(0, 6).map((iri) => Row(iri)))))
    : h('ul', { class: 'gx-list' }, (result.kind === 'ego' ? result.rings.slice(1).flat() : result.nodes).slice(0, 14).map((iri, i) => Row(iri, result.kind === 'path' ? i + 1 : result.kind === 'rank' ? i + 1 : null)));
  return [
    h('h2', {}, result.title),
    result.note && h('p', { class: 'gx-note' }, result.note),
    focus && Facts(focus),
    result.kind !== 'none' && h('h3', {}, result.kind === 'ego' ? t('graph.auto.main.linkedToIt') : result.kind === 'path' ? t('graph.auto.main.theWay') : t('graph.auto.main.found')),
    result.kind !== 'none' && list,
  ];
}
function pathExample() {
  const pr = insights().pr;
  const top = Object.keys(pr).filter((k) => !['org', 'map', 'concept', 'team'].includes(g.nodes[k].kind)).sort((a, b) => pr[b] - pr[a]);
  if (top.length < 6) return null;
  return t('graph.auto.main.to', { short: short(g.nodes[top[0]].label), short2: short(g.nodes[top[5]].label) });
}
const short = (s) => String(s).split(/[,(:–-]/)[0].trim().split(/\s+/).slice(0, 3).join(' ');

function Row(iri, num = null) {
  const nd = g.nodes[iri];
  if (!nd) return null;
  return h('li', {}, h('a', { href: exploreHref(`@${iri}`) },
    num != null ? h('span', { class: 'gx-num' }, num) : h('span', { class: 'gx-dot', style: `--c:${colourOf(nd)}` }),
    h('span', { class: 'gx-row-text' }, h('span', {}, nd.label), h('small', {}, [kindOfWord(nd), nd.abcd && abcdById[nd.abcd]?.label].filter(Boolean).join(' · ')))));
}

/** One thing as the graph knows it: what it is, its facts, and a way to open it. */
function Facts(nd) {
  const own = g.triples.filter(([s]) => s === nd.iri);
  const types = own.filter(([, p]) => p === 'rdf:type').map(([, , o]) => o);
  const lits = own.filter(([, , o]) => typeof o === 'object').slice(0, 6);
  return h('div', { class: 'gx-facts' },
    h('div', { class: 'gx-types' }, types.map((tx) => h('code', {}, tx))),
    lits.length > 0 && h('dl', {}, lits.flatMap(([, p, o]) => [h('dt', {}, p), h('dd', {}, String(o.v).slice(0, 140))])),
    h('div', { class: 'gx-fact-actions' },
      nd.href && h('a', { class: 'btn btn-xs', href: nd.href }, icon('chevronRight', 13), t('graph.auto.main.open')),
      h('code', { class: 'gx-iri', title: t('graph.auto.main.thisThingsNameInThe') }, nd.iri)));
}

const GROUP_COLOURS = ['#e0705f', '#ef7f2d', '#4da65c', '#7b2fe8', '#2c4fa3', '#f4a93b', '#c8432f', '#3e8fa6', '#3e8fa6', '#6b55a8'];

async function drawGraph(stage, result) {
  const d3 = await loadD3();
  if (!stage.isConnected) return;
  const W = stage.clientWidth || 800;
  const H = stage.clientHeight || 560;
  // Around one thing, only its rings are drawn; otherwise the whole graph, with what was asked lit up.
  const pool = result?.kind === 'ego' ? result.nodes.map((k) => g.nodes[k]).filter(Boolean) : Object.values(g.nodes);
  const nodes = pool.map((nd) => ({ ...nd, ...(pos.get(nd.iri) ?? { x: W / 2 + (Math.random() - 0.5) * W * 0.6, y: H / 2 + (Math.random() - 0.5) * H * 0.6 }) }));
  const byId = new Map(nodes.map((nd) => [nd.iri, nd]));
  const links = g.edges.filter((e) => byId.has(e.s) && byId.has(e.o)).map((e) => ({ ...e, source: e.s, target: e.o }));
  // Each ring's place on its circle: the first ring evenly round, the second beside the thing in the first it hangs off.
  const angle = new Map();
  if (result?.kind === 'ego') {
    const r1 = result.rings[1] ?? [];
    r1.forEach((k, i) => angle.set(k, (2 * Math.PI * i) / Math.max(1, r1.length) - Math.PI / 2));
    const weakAdj = adjacency(g, { weak: true });
    const turn = (a) => (a + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    const parentAngle = (k) => { for (const p of weakAdj.get(k) ?? []) if (r1.includes(p)) return turn(angle.get(p)); return 0; };
    const r2 = [...(result.rings[2] ?? [])].sort((a, b) => parentAngle(a) - parentAngle(b));
    r2.forEach((k, i) => angle.set(k, (2 * Math.PI * i) / Math.max(1, r2.length) - Math.PI / 2));
  }

  // What the question lights up.
  const lit = new Set(result?.nodes ?? []);
  const ring = new Map();
  (result?.rings ?? []).forEach((r, i) => r.forEach((k) => ring.set(k, i)));
  const pathSet = new Set(result?.path ?? []);
  const pathEdge = (l) => {
    const p = result?.path;
    if (!p) return false;
    const a = p.indexOf(l.s);
    const b = p.indexOf(l.o);
    return a >= 0 && b >= 0 && Math.abs(a - b) === 1;
  };
  const groupOf = new Map();
  (result?.groups ?? []).forEach((grp, i) => grp.forEach((k) => groupOf.set(k, i)));
  const score = result?.scores ?? null;
  const maxScore = score ? Math.max(...(result.nodes ?? []).map((k) => score[k] ?? 0), 1e-9) : 1;
  const focusing = !!result && result.kind !== 'none';
  const radius = (nd) => {
    if (score && lit.has(nd.iri)) return 6 + 12 * Math.sqrt((score[nd.iri] ?? 0) / maxScore);
    if (nd.iri === result?.focus) return 13;
    if (nd.kind === 'org') return 10;
    return 4 + Math.min(6, Math.sqrt(nd.degree ?? 0) * 1.4);
  };
  const shown = (nd) => !focusing || lit.has(nd.iri);
  const fill = (nd) => (groupOf.has(nd.iri) ? GROUP_COLOURS[groupOf.get(nd.iri) % GROUP_COLOURS.length] : colourOf(nd));

  const svg = d3.create('svg').attr('class', 'gx-svg').attr('viewBox', [0, 0, W, H]).attr('role', 'img').attr('aria-label', result ? t('graph.auto.main.graph2', { title: result.title }) : t('graph.auto.main.theAssetGraph'));
  const root = svg.append('g');
  const zoom = d3.zoom().scaleExtent([0.3, 4]).on('zoom', (e) => { root.attr('transform', e.transform); zoomT = e.transform; });
  svg.call(zoom).on('dblclick.zoom', null);
  if (zoomT && !(result?.kind === 'ego' || result?.kind === 'path')) svg.call(zoom.transform, zoomT);
  else { zoomT = null; }

  const link = root.append('g').attr('class', 'gx-links').selectAll('line').data(links).join('line')
    .attr('class', (l) => [l.weak ? 'weak' : '', pathEdge(l) ? 'path' : '', focusing && !(lit.has(l.s) && lit.has(l.o)) ? 'dim' : ''].join(' '));
  const linkLabel = root.append('g').attr('class', 'gx-link-labels').selectAll('text').data(links.filter(pathEdge)).join('text').text((l) => l.label);
  const node = root.append('g').attr('class', 'gx-nodes').selectAll('g').data(nodes, (d) => d.iri).join('g')
    .attr('class', (d) => ['gx-node', shown(d) ? '' : 'dim', d.iri === result?.focus ? 'focus' : '', pathSet.has(d.iri) ? 'on-path' : ''].join(' '))
    .style('--ring', (d) => ring.get(d.iri) ?? 0)
    .on('click', (e, d) => { location.hash = exploreHref(`@${d.iri}`); });
  node.append('circle').attr('r', radius).attr('fill', fill);
  node.append('title').text((d) => `${d.label} (${kindOfWord(d)})`);
  // Names only where they help: the lit things, or the best linked when nothing is asked.
  const labelled = (d) => (focusing ? lit.has(d.iri) && (result.kind !== 'groups' || (d.degree ?? 0) > 2 || lit.size < 30) : (d.degree ?? 0) >= 6 || d.kind === 'org');
  const lab = node.filter(labelled).append('text').attr('class', 'gx-label');
  lab.each(function label(d) {
    const tx = d3.select(this);
    // The outer ring's names point outwards, like spokes, so they don't overlap.
    if (result?.kind === 'ego' && ring.get(d.iri) === 2) {
      const a = angle.get(d.iri);
      const left = Math.cos(a) < 0;
      const deg = (a * 180) / Math.PI + (left ? 180 : 0);
      tx.attr('class', 'gx-label radial').style('text-anchor', left ? 'end' : 'start').attr('dy', '0.32em')
        .attr('transform', `rotate(${deg}) translate(${(left ? -1 : 1) * (radius(d) + 5)},0)`).text(cut(d.label, 20));
    } else tx.attr('dy', radius(d) + 11).text(cut(d.label, d.iri === result?.focus ? 34 : 22));
  });

  // The forces: an ego result unfolds in rings around the thing; a path lies in a line.
  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.iri).distance((l) => (l.weak ? 90 : 46)).strength((l) => (l.weak ? 0.02 : focusing && !(lit.has(l.s) && lit.has(l.o)) ? 0.05 : 0.5)))
    .force('charge', d3.forceManyBody().strength((d) => (shown(d) ? -120 : -18)))
    .force('collide', d3.forceCollide().radius((d) => radius(d) + (shown(d) ? 6 : 1)));
  if (result?.kind === 'ego') {
    const f = byId.get(result.focus);
    // Everything starts where the thing is, then spreads out ring by ring to its place.
    for (const nd of nodes) { nd.x = W / 2 + (Math.random() - 0.5) * 6; nd.y = H / 2 + (Math.random() - 0.5) * 6; }
    f.fx = W / 2; f.fy = H / 2;
    const outer = Math.max(90, Math.min(W, H) / 2 - 115);
    const rOf = (d) => (ring.get(d.iri) === 1 ? (result.rings.length > 2 ? outer * 0.5 : outer) : ring.get(d.iri) === 2 ? outer : 0);
    sim.force('link').strength(0.03);
    sim.force('charge').strength(-30);
    sim.force('x', d3.forceX((d) => W / 2 + rOf(d) * Math.cos(angle.get(d.iri) ?? 0)).strength(0.35))
      .force('y', d3.forceY((d) => H / 2 + rOf(d) * Math.sin(angle.get(d.iri) ?? 0)).strength(0.35));
  } else if (result?.kind === 'path' && result.path) {
    const step = (W - 160) / Math.max(1, result.path.length - 1);
    result.path.forEach((k, i) => { const nd = byId.get(k); nd.fx = 80 + i * step; nd.fy = H / 2 + (i % 2 ? -36 : 36); });
    sim.force('x', d3.forceX(W / 2).strength(0.03)).force('y', d3.forceY(H / 2).strength(0.06));
  } else {
    sim.force('x', d3.forceX(W / 2).strength((d) => (shown(d) ? 0.06 : 0.02))).force('y', d3.forceY(H / 2).strength((d) => (shown(d) ? 0.08 : 0.02)));
  }
  sim.alpha(result?.kind === 'ego' ? 1 : 0.7).alphaDecay(0.035);
  sim.on('tick', () => {
    link.attr('x1', (l) => l.source.x).attr('y1', (l) => l.source.y).attr('x2', (l) => l.target.x).attr('y2', (l) => l.target.y);
    linkLabel.attr('x', (l) => (l.source.x + l.target.x) / 2).attr('y', (l) => (l.source.y + l.target.y) / 2 - 6);
    node.attr('transform', (d) => `translate(${d.x},${d.y})`);
  });
  sim.on('end', () => {
    if (result?.kind !== 'ego') for (const nd of nodes) pos.set(nd.iri, { x: nd.x, y: nd.y });
    // The first time, fit the whole graph (or what was asked) in view.
    if (!zoomT && result?.kind !== 'ego' && result?.kind !== 'path' && stage.isConnected) {
      const pts = nodes.filter(shown);
      if (!pts.length) return;
      const [x0, x1] = d3.extent(pts, (d) => d.x);
      const [y0, y1] = d3.extent(pts, (d) => d.y);
      const k = Math.min(1.6, 0.9 / Math.max((x1 - x0 + 60) / W, (y1 - y0 + 60) / H));
      svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
    }
  });
  // Dragging a thing pins it while held.
  node.call(d3.drag()
    .on('start', (e, d) => { if (!e.active) sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
    .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y; })
    .on('end', (e, d) => { if (!e.active) sim.alphaTarget(0); if (d.iri !== result?.focus && !pathSet.has(d.iri)) { d.fx = null; d.fy = null; } }));

  const legend = h('div', { class: 'gx-legend' },
    ['person', 'asset', 'actor', 'strategy', 'concept'].map((k) => h('span', {}, h('span', { class: 'gx-dot', style: `--c:${NODE_KINDS[k].color}` }), kindWord(k))),
    h('span', { class: 'gx-legend-note' }, t('graph.auto.main.assetsTakeTheirAbcdColour')));
  const controls = h('div', { class: 'gx-zoom' },
    h('button', { class: 'btn btn-xs btn-square', title: t('graph.auto.main.zoomIn'), 'aria-label': t('graph.auto.main.zoomIn'), onclick: () => svg.transition().call(zoom.scaleBy, 1.3) }, icon('zoomIn', 14)),
    h('button', { class: 'btn btn-xs btn-square', title: t('graph.auto.main.zoomOut'), 'aria-label': t('graph.auto.main.zoomOut'), onclick: () => svg.transition().call(zoom.scaleBy, 0.77) }, icon('zoomOut', 14)),
    h('button', { class: 'btn btn-xs btn-square', title: t('graph.auto.main.fit'), 'aria-label': t('graph.auto.main.fit'), onclick: () => svg.transition().call(zoom.transform, d3.zoomIdentity) }, icon('fit', 14)));
  stage.replaceChildren(svg.node(), legend, controls);
  stage.classList.toggle('unfolding', result?.kind === 'ego');
  stage._sim?.stop();
  stage._sim = sim;
}
const cut = (s, max) => (String(s).length > max ? `${String(s).slice(0, max - 1)}…` : String(s));

/* -------------------------------------------------------------- insights */

function Insights() {
  setCrumbs([]);
  const { pr, bc, cm, comps } = insights();
  const notFrame = (k) => !['org', 'map', 'team'].includes(g.nodes[k].kind);
  const topBy = (sc, filter, count = 8) => Object.keys(sc).filter(filter).sort((a, b) => sc[b] - sc[a]).slice(0, count).filter((k) => sc[k] > 0);
  const central = topBy(pr, (k) => g.nodes[k].kind !== 'org');
  const bridges = topBy(bc, (k) => notFrame(k) && g.nodes[k].kind !== 'concept');
  const groups = [];
  for (const [k, c] of Object.entries(cm)) (groups[c] ??= []).push(k);
  const clusters = groups.filter((x) => x && x.length > 2).map((x) => x.sort((a, b) => pr[b] - pr[a])).sort((a, b) => b.length - a.length);
  const lone = comps.map((c) => c.filter(notFrame)).filter((c) => c.length === 1).flat();
  const apart = comps.slice(1).map((c) => c.filter(notFrame)).filter((c) => c.length > 1);
  const abcdCount = Object.fromEntries(ABCD.map((a) => [a.id, 0]));
  for (const nd of Object.values(g.nodes)) if (nd.abcd) abcdCount[nd.abcd] += 1;
  const maxA = Math.max(1, ...Object.values(abcdCount));
  const thin = ABCD.filter((a) => abcdCount[a.id] === Math.min(...Object.values(abcdCount)));
  const bars = (list, sc) => h('ol', { class: 'gi-bars' }, list.map((k) => h('li', {},
    h('a', { href: exploreHref(`@${k}`) }, h('span', { class: 'gx-dot', style: `--c:${colourOf(g.nodes[k])}` }), h('span', { class: 'gi-name' }, g.nodes[k].label)),
    h('span', { class: 'gi-bar' }, h('span', { style: `width:${Math.round((100 * sc[k]) / sc[list[0]])}%` })))));
  return h('div', { class: 'graph-insights' },
    tabs('insights'),
    h('div', { class: 'gi-stats' },
      Stat(g.triples.length, t('graph.main.facts', { n: g.triples.length })), Stat(Object.keys(g.nodes).length, t('graph.main.things', { n: Object.keys(g.nodes).length })), Stat(g.edges.filter((e) => !e.weak).length, t('graph.auto.main.linksThatSaySomething')), Stat(clusters.length, t('graph.main.clustersStat', { n: clusters.length }))),
    h('div', { class: 'gi-grid' },
      Card(t('graph.auto.main.mostConnected2'), t('graph.auto.main.linkedToManyThingsOr'), bars(central, pr), exploreHref('most connected')),
      Card(t('graph.auto.main.whoBridgesGroups'), t('graph.semi.theySitOnThe'), bars(bridges, bc), exploreHref('bridges')),
      Card(t('graph.auto.main.clusters'), t('graph.auto.main.ofThingsMoreLinkedTo', { x: n(clusters.length, 'group') }), h('ul', { class: 'gi-clusters' }, clusters.slice(0, 7).map((c, i) => h('li', {},
        h('span', { class: 'gx-dot', style: `--c:${GROUP_COLOURS[i % GROUP_COLOURS.length]}` }),
        h('span', {}, c.slice(0, 3).map((k) => g.nodes[k].label).join(', '), c.length > 3 && h('small', {}, ` ${t('graph.auto.main.andMore', { x: c.length - 3 })}`))))), exploreHref('clusters')),
      Card(t('graph.auto.main.onTheirOwn'), lone.length || apart.length ? t('graph.auto.main.withNoLinksAndNot', { x: n(lone.length, 'thing'), x2: n(apart.length, 'group') }) : t('graph.auto.main.everythingIsLinkedToEverything'),
        h('ul', { class: 'gx-list' }, [...lone, ...apart.flat()].slice(0, 8).map((k) => Row(k))), exploreHref('islands')),
      Card(t('graph.auto.main.abcdBalance'), thin.length < ABCD.length ? t('graph.auto.main.fewestWorthALookFor', { join: thin.map((a) => a.label.toLowerCase()).join(' and ') }) : t('graph.auto.main.evenAcrossTheSixTypes'),
        h('ul', { class: 'gi-abcd' }, ABCD.map((a) => h('li', {},
          h('a', { href: exploreHref(a.label.toLowerCase()) }, a.label),
          h('span', { class: 'gi-bar', style: `--c:${a.color}` }, h('span', { style: `width:${Math.round((100 * abcdCount[a.id]) / maxA)}%` })),
          h('b', {}, abcdCount[a.id]))))),
    ));
}
const Stat = (v, label) => h('div', { class: 'gi-stat' }, h('b', {}, v.toLocaleString(locale())), h('span', {}, label));
const Card = (title, note, body, more = null) => h('section', { class: 'gi-card' },
  h('header', {}, h('h3', {}, title), more && h('a', { class: 'gi-more', href: more }, t('graph.auto.main.seeOnTheGraph'), icon('chevronRight', 13))),
  h('p', {}, note), body);

/* -------------------------------------------------------------- ontology */

function saveSettings(next) {
  settings = next;
  saveDoc('graph', settings);
  rebuild();
  render();
}
function Ontology() {
  setCrumbs([]);
  const vocabOn = (v) => v.core || settings.vocabs[v.prefix] !== false;
  const sample = Object.values(g.nodes).filter((nd) => nd.kind === 'asset' && nd.abcd).sort((a, b) => (b.degree ?? 0) - (a.degree ?? 0))[0];
  const sampleTtl = sample ? toTurtle({ ...g, triples: g.triples.filter(([s]) => s === sample.iri) }).split('\n').filter((l) => !l.startsWith('@prefix')).join('\n').trim() : '';
  const lock = !canSet;
  return h('div', { class: 'graph-ontology' },
    tabs('ontology'),
    h('section', { class: 'go-block' },
      h('h2', {}, t('graph.auto.main.vocabularies')),
      h('p', { class: 'go-note' }, t('graph.auto.main.theSharedWordsTheGraph')),
      h('ul', { class: 'go-vocabs' }, VOCABS.map((v) => h('li', { class: vocabOn(v) ? '' : 'off' },
        h('label', { class: 'go-switch' },
          h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: vocabOn(v), disabled: v.core || lock, onchange: (e) => saveSettings({ ...settings, vocabs: { ...settings.vocabs, [v.prefix]: e.target.checked } }) })),
        h('div', {},
          h('div', { class: 'go-vocab-head' }, h('b', {}, v.name), h('code', {}, `${v.prefix}:`), v.core && h('span', { class: 'go-core' }, t('graph.auto.main.alwaysOn'))),
          h('p', {}, v.about),
          h('code', { class: 'go-iri' }, v.iri)))))),
    h('section', { class: 'go-block' },
      h('h2', {}, t('graph.auto.main.abcdTypesAsClasses')),
      h('p', { class: 'go-note' }, t('graph.auto.main.eachAssetKeepsItsAbcd')),
      h('div', { class: 'go-classes' }, ABCD.map((a) => {
        const current = settings.abcdClasses?.[a.id] ?? ABCD_CLASSES[a.id];
        return h('label', { class: 'go-class' },
          h('span', { class: 'go-class-name' }, h('span', { class: 'gx-dot', style: `--c:${a.color}` }), a.label),
          h('select', { class: 'select select-sm', disabled: lock, onchange: (e) => saveSettings({ ...settings, abcdClasses: { ...settings.abcdClasses, [a.id]: e.target.value } }) },
            CLASS_CHOICES.map((c) => h('option', { value: c, selected: c === current }, vocabOn({ prefix: c.split(':')[0] }) ? c : t('graph.auto.main.vocabularyOff', { c })))));
      }))),
    h('section', { class: 'go-block' },
      h('h2', {}, t('graph.auto.main.whatGoesIn')),
      h('div', { class: 'go-includes' }, [
        ['people', t('graph.auto.main.peopleAndTeams'), t('graph.auto.main.staffAsFoafPersonAnd')],
        ['tags', t('graph.auto.main.tagsAsConcepts'), t('graph.auto.main.eachTagBecomesASkos')],
        ['collections', t('graph.auto.main.collections'), t('graph.auto.main.eachCollectionAsAGroup')],
        ['strategy', t('graph.auto.main.strategy'), t('graph.auto.main.theFrameworkPlansObjectivesGoals')],
      ].map(([k, label, about]) => h('label', { class: 'go-include' },
        h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: settings.include?.[k] !== false, disabled: lock, onchange: (e) => saveSettings({ ...settings, include: { ...settings.include, [k]: e.target.checked } }) }),
        h('span', {}, h('b', {}, label), h('small', {}, about)))))),
    sample && h('section', { class: 'go-block' },
      h('h2', {}, t('graph.auto.main.howOneAssetReadsNow')),
      h('p', { class: 'go-note' }, t('graph.auto.main.inTurtleWithTheChoices', { label: sample.label })),
      h('pre', { class: 'gx-code' }, sampleTtl)),
    h('div', { class: 'go-foot' },
      lock ? h('p', { class: 'go-note' }, t('graph.auto.main.onlySomeoneWhoCanChange'))
        : h('button', { class: 'btn btn-sm btn-ghost', onclick: async () => { if (await uiConfirm(t('graph.auto.main.putTheVocabulariesClassesAnd'), { ok: t('graph.auto.main.reset') })) saveSettings(defaultGraphSettings()); } }, icon('undo', 14), t('graph.auto.main.resetToTheDefaults'))));
}

/* ---------------------------------------------------------------- export */

let previewFormat = 'turtle';
function exportGraph() { return buildGraph(docs, settings, { plugins, restricted: false }); }
function Export() {
  setCrumbs([]);
  const eg = exportGraph();
  const left = g.triples.length - eg.triples.length;
  const base = `${location.origin}/id/`;
  const text = (id) => EXPORTS[id].make(eg, { base });
  const pre = h('pre', { class: 'gx-code gx-preview' }, text(previewFormat).split('\n').slice(0, 40).join('\n'));
  const download = (id) => {
    const f = EXPORTS[id];
    const blob = new Blob([text(id)], { type: f.type });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${(org.name || 'dashi').toLowerCase().replace(/[^\w]+/g, '-')}-asset-graph.${f.ext}` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  const about = { turtle: t('graph.auto.main.readableByPeopleAndBy'), jsonld: t('graph.auto.main.jsonThatsAlsoLinkedData'), ntriples: t('graph.auto.main.oneFactPerLineEasy') };
  return h('div', { class: 'graph-export' },
    tabs('export'),
    h('p', { class: 'go-note' }, t('graph.auto.main.readyForAnyLinkedData', { x: n(eg.triples.length, 'fact'), x2: left > 0 ? `${t('graph.auto.main.restrictedAssetsStayOutLeft', { x: n(left, 'fact') })} ` : `${t('graph.auto.main.restrictedAssetsAlwaysStayOut')} `, base })),
    h('div', { class: 'ge-formats' }, Object.entries(EXPORTS).map(([id, f]) => h('section', { class: `ge-format${previewFormat === id ? ' on' : ''}` },
      h('header', {}, h('b', {}, f.label), h('code', {}, `.${f.ext}`)),
      h('p', {}, about[id]),
      h('div', { class: 'ge-actions' },
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => download(id) }, icon('download', 14), t('graph.auto.main.download')),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { previewFormat = id; render(); } }, icon('eye', 14), t('graph.auto.main.preview')))))),
    h('h2', { class: 'ge-h' }, t('graph.auto.main.preview2', { label: EXPORTS[previewFormat].label }), h('small', {}, ` ${t('graph.auto.main.first40Lines')}`)),
    pre,
    ApiKeys());
}

function ApiKeys() {
  const s = session();
  const box = h('section', { class: 'ge-api' },
    h('h2', {}, t('graph.auto.main.readOnlyApi')),
    h('p', { class: 'go-note' }, t('graph.main.letAnotherTool')));
  if (!s) { box.append(h('p', { class: 'ge-empty' }, t('graph.auto.main.apiKeysWorkOnThe'))); return box; }
  if (!s.canAdmin) { box.append(h('p', { class: 'ge-empty' }, t('graph.auto.main.onlyAnAdminMakesApi'))); return box; }
  const list = h('div', { class: 'ge-keys' }, h('p', { class: 'ge-empty' }, t('graph.auto.main.loadingKeys')));
  const fresh = h('div', { class: 'ge-fresh', hidden: true });
  const call = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? t('graph.auto.main.http', { status: res.status }));
    return res.json();
  };
  const load = async () => {
    try {
      const keys = await call('GET', '/api/graph/keys');
      list.replaceChildren(keys.length ? h('table', { class: 'ge-table' },
        h('thead', {}, h('tr', {}, h('th', {}, t('graph.auto.main.name')), h('th', {}, t('graph.auto.main.key')), h('th', {}, t('graph.auto.main.made')), h('th', {}, t('graph.auto.main.lastUsed')), h('th', {}))),
        h('tbody', {}, keys.map((k) => h('tr', { class: k.revokedAt ? 'revoked' : '' },
          h('td', {}, k.name), h('td', {}, h('code', {}, `${k.prefix}…`)), h('td', {}, day(k.createdAt)), h('td', {}, k.revokedAt ? t('graph.auto.main.revoked', { day: day(k.revokedAt) }) : k.lastUsedAt ? day(k.lastUsedAt) : t('graph.auto.main.notYet')),
          h('td', {}, !k.revokedAt && h('button', { class: 'btn btn-xs btn-ghost', onclick: async () => {
            if (!(await uiConfirm(t('graph.auto.main.revokeAnythingUsingItStops', { name: k.name }), { ok: t('graph.auto.main.revoke'), danger: true }))) return;
            await call('DELETE', `/api/graph/keys/${k.id}`).catch((e) => toast(e.message));
            load();
          } }, t('graph.auto.main.revoke')))))))
        : h('p', { class: 'ge-empty' }, t('graph.auto.main.noKeysYet')));
    } catch (e) { list.replaceChildren(h('p', { class: 'ge-empty' }, t('graph.auto.main.couldntLoadTheKeys', { message: e.message }))); }
  };
  const make = async () => {
    const name = await uiPrompt(t('graph.auto.main.whatWillUseThisKey'), '', { title: t('graph.auto.main.newApiKey'), placeholder: t('graph.auto.main.eGPartnerDashboard'), ok: t('graph.auto.main.makeTheKey') });
    if (!name) return;
    try {
      const k = await call('POST', '/api/graph/keys', { name });
      const example = `curl -H "Authorization: Bearer ${k.key}" "${location.origin}/api/graph/export?format=turtle"`;
      fresh.hidden = false;
      fresh.replaceChildren(
        h('b', {}, t('graph.auto.main.copyThisKeyNowIt')),
        h('div', { class: 'ge-secret' }, h('code', {}, k.key), h('button', { class: 'btn btn-xs', onclick: () => navigator.clipboard?.writeText(k.key).then(() => toast(t('graph.auto.main.keyCopied'))) }, icon('copy', 13), t('graph.auto.main.copy'))),
        h('pre', { class: 'gx-code' }, example));
      load();
    } catch (e) { toast(e.message); }
  };
  box.append(
    h('div', { class: 'ge-api-bar' }, h('button', { class: 'btn btn-sm', onclick: make }, icon('key', 14), t('graph.auto.main.newApiKey'))),
    fresh, list,
    h('details', { class: 'ge-howto' }, h('summary', {}, t('graph.auto.main.howAnotherToolReadsIt')),
      h('pre', { class: 'gx-code' }, apiSample())));
  load();
  return box;
}
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');


/* ----------------------------------------------------------------- loops */

/**
 * Alpha 0.4: the feedback loops already drawn into the ecosystem, and the
 * near misses one link short of a loop. Change work runs on loops: who
 * hears back from whom, and where learning comes round again.
 */
const LOOP_KINDS = {
  feedback: { label: t('graph.auto.main.feedbackLoop'), note: t('graph.auto.main.hasAFeedbackLinkIn') },
  learning: { label: t('graph.auto.main.learningLoop'), note: t('graph.auto.main.hasALearningLinkIn') },
  mixed: { label: t('graph.auto.main.feedbackAndLearning'), note: t('graph.auto.main.hasBothFeedbackAndLearning') },
  plain: { label: t('graph.auto.main.loop'), note: t('graph.auto.main.comesBackRoundThroughOther') },
};
function Loops() {
  setCrumbs([]);
  const { loops: list, almost } = loops();
  const label = (iri) => g.nodes[iri]?.label ?? iri;
  const mapOf = (iri) => { const m = iri.match(/^dashi:actor\/([^/]+)\//); return m ? g.nodes[`dashi:map/${m[1]}`]?.label ?? '' : ''; };
  const by = { feedback: 0, learning: 0, mixed: 0, plain: 0 };
  for (const l of list) by[l.kind] += 1;
  return h('div', { class: 'graph-loops' },
    tabs('loops'),
    h('div', { class: 'gi-stats' },
      Stat(list.length, t('graph.main.loopsOnMaps', { n: list.length })), Stat(by.feedback + by.learning + by.mixed, t('graph.auto.main.withFeedbackOrLearning')),
      Stat(new Set(list.flatMap((l) => l.iris)).size, t('graph.auto.main.actorsInALoop')), Stat(almost.length, t('graph.auto.main.oneLinkShort'))),
    h('p', { class: 'gx-note gl-intro' }, t('graph.auto.main.aLoopIsAWay')),
    list.length ? h('div', { class: 'gl-grid' }, list.map((l) => LoopCard(l, label, mapOf)))
      : h('div', { class: 'card empty-card' }, h('p', {}, t('graph.auto.main.noLoopsYetDrawLinks'))),
    almost.length > 0 && h('section', { class: 'gl-almost' },
      h('h2', {}, t('graph.auto.main.oneLinkShortOfA')),
      h('p', { class: 'gx-note' }, t('graph.auto.main.eachOfTheseRunsTwo')),
      h('ul', { class: 'gl-almost-list' }, almost.map((x) => h('li', {},
        x.iris.map((iri, i) => [i > 0 && h('span', { class: 'gl-arrow', 'aria-hidden': 'true' }, '→'), h('a', { href: exploreHref(`@${iri}`) }, label(iri))]),
        h('span', { class: 'gl-missing' }, icon('question', 13), ` ${t('graph.auto.main.backTo', { label: label(x.missing.s), label2: label(x.missing.o) })}`),
        h('small', {}, mapOf(x.iris[0])))))));
}
/** One loop as a ring: its actors round a circle, the links as arrows. */
function LoopCard(l, label, mapOf) {
  const k = l.iris.length;
  const R = 54, C = 70;
  const at = (i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / k; return [C + R * Math.cos(a), C + R * Math.sin(a)]; };
  const ring = svgEl('svg', { viewBox: '0 0 140 140', width: 140, height: 140, class: 'gl-ring', role: 'img', 'aria-label': `${l.iris.map(label).join(' to ')}, then back` });
  ring.innerHTML = `<defs><marker id="gl-ah-${l.iris[0].replace(/[^a-z0-9]/gi, '')}${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="currentColor"/></marker></defs>`;
  const mk = `url(#gl-ah-${l.iris[0].replace(/[^a-z0-9]/gi, '')}${k})`;
  l.iris.forEach((iri, i) => {
    const [x1, y1] = at(i), [x2, y2] = at((i + 1) % k);
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, pad = 11;
    const kind = /learn/i.test(`${l.edges[i]?.p} ${l.edges[i]?.label}`) ? 'learning' : /feedback/i.test(`${l.edges[i]?.p} ${l.edges[i]?.label}`) ? 'feedback' : 'plain';
    // Two-actor loops bow apart so both arrows show.
    const bow = k === 2 ? 18 : 6;
    const mx = (x1 + x2) / 2 - (dy / d) * bow, my = (y1 + y2) / 2 + (dx / d) * bow;
    ring.insertAdjacentHTML('beforeend', `<path class="gl-edge gl-${kind}" d="M${x1 + (dx / d) * pad} ${y1 + (dy / d) * pad} Q${mx} ${my} ${x2 - (dx / d) * pad} ${y2 - (dy / d) * pad}" marker-end="${mk}"/>`);
  });
  l.iris.forEach((iri, i) => { const [x, y] = at(i); ring.insertAdjacentHTML('beforeend', `<circle cx="${x}" cy="${y}" r="7" class="gl-node" style="--c:${colourOf(g.nodes[iri])}"/>`); });
  const kind = LOOP_KINDS[l.kind];
  return h('article', { class: `gl-card gl-k-${l.kind}` },
    ring,
    h('div', { class: 'gl-text' },
      h('span', { class: 'gl-kind', title: kind.note }, kind.label, ` ${t('graph.auto.main.actors', { k })}`),
      h('ol', { class: 'gl-steps' }, l.iris.map((iri, i) => h('li', {},
        h('a', { href: exploreHref(`@${iri}`) }, label(iri)),
        h('small', {}, l.edges[i]?.label ?? 'connected', ' → ', label(l.iris[(i + 1) % k]))))),
      h('small', { class: 'gl-map' }, icon('sec-mapper', 12), ' ', mapOf(l.iris[0]))));
}
const svgEl = (tag, attrs) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k2, v] of Object.entries(attrs)) el.setAttribute(k2, v); return el; };

// Everything above is defined: draw the page.
window.addEventListener('hashchange', render);
render();
