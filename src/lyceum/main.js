import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { EmptyState } from '../ui/EmptyState.js';
import { setCrumbs } from '../ui/crumbs.js';
import { uiConfirm } from '../ui/dialog.js';
import { isHosted, canWriteDoc } from '../platform/storage.js';
import { loadOrg } from '../platform/docs.js';
import { linkTo } from '../plugins.js';
import { wheel, tint, inkOn } from '../ui/wheel.js';
import { blockType, isAiBlock, aiBlocksOf } from '../learning/cartridge.js';
import { AiMark } from '../learning/aiMark.js';
import { SUBJECTS, subjectById, LEVELS, levelLabel, licenceById, search, learningGraph, familyOf, outline, factsOf, attribution } from '../learning/lyceum.js';
import { AddToToolbox } from '../ui/addToToolbox.js';
import { toolboxesWithCart } from '../platform/commons.js';
import { locale } from '../i18n/index.js';

/**
 * The Lyceum (alpha 0.5, experimental): the open commons of learning across Dashi.
 *
 *   #shelf              every open cart, to search by words, subject and level
 *   #cart/<id>          one cart: what's in it, its licence, its family in the graph, copy into Teach
 *   #graph              the learning graph: adapted from, follows on, shares competencies
 *   #ours               what our organisation has shared (share and update from Teach)
 *   #about              how the Lyceum works
 *
 * Carts live on the server (server/lyceum.js), not in any org's documents.
 * Copying hands the cart to Teach (teach.html#lyceum/<id>), which makes the draft.
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'lyceum', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'ly-app');
let side = h('nav');
const main = h('section', { class: 'palette-main ly-main' });
app.replaceChildren(side, main);

const teachHref = (route) => linkTo('teach', route);
const mayCopy = () => !!teachHref('') && canWriteDoc('teach');
/** { carts } or null before it comes */
let shelf = null;
let mine = null;
const detail = new Map();
let filters = { q: '', subject: '', level: '' };

const api = async (method, url, body) => {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? `The server said ${res.status}`);
  return out;
};
let asked = false;
function load(force = false) {
  if (!isHosted() || (asked && !force)) return;
  asked = true;
  api('GET', '/api/lyceum/carts').then((out) => { shelf = out; render(); }).catch((err) => { shelf = { carts: [], error: err.message }; render(); });
  api('GET', '/api/lyceum/mine').then((out) => { mine = out; render(); }).catch(() => { mine = { carts: [] }; render(); });
}
function loadCart(id) {
  api('GET', `/api/lyceum/carts/${encodeURIComponent(id)}`).then((out) => { detail.set(id, out); render(); }).catch((err) => { detail.set(id, { error: err.message }); render(); });
}

/** Subjects take wheel colours in list order, so a subject looks the same everywhere. */
const subjectTone = (id) => wheel(Math.max(0, SUBJECTS.findIndex((s) => s.id === id)) * 5);
const chip = (text, tone = '#8a8f98', cls = '') => h('span', { class: `ly-chip ${cls}`, style: `--bar:${tone}` }, text);
const n = (count, word, plural = `${word}s`) => `${Number(count).toLocaleString(locale())} ${count === 1 ? word : plural}`;
const coursewareUrl = (id) => `${location.origin}/courseware.html?id=${encodeURIComponent(id)}`;
const route = () => location.hash.slice(1).split('/');

function render() {
  load();
  const [view = 'shelf', a] = route();
  drawSide(view);
  setCrumbs([]);
  let body;
  if (view === 'about') body = About();
  else if (!isHosted()) body = page('shelf', EmptyState({ icon: 'sec-lyceum', title: 'The Lyceum works on the hosted platform', text: 'Shared carts belong to everyone on Dashi, so they live on the server. Open Dashi at your organisation’s address to browse them.' }));
  else if (view === 'cart' && a) body = CartPage(a);
  else if (view === 'graph') body = GraphPage();
  else if (view === 'ours') body = Ours();
  else body = Shelf();
  main.replaceChildren(body);
}
addEventListener('hashchange', () => { main.scrollTop = 0; render(); });

const TABS = () => [
  { id: 'shelf', label: 'Shelf', icon: 'books' },
  { id: 'graph', label: 'Learning graph', icon: 'connect' },
  { id: 'ours', label: 'Shared by us', icon: 'upload' },
  { id: 'about', label: 'About', icon: 'help', more: true },
];
const page = (current, ...children) => h('div', { class: 'ly-page' }, PluginHeader('lyceum', { tabs: TABS(), current }), ...children);

function drawSide(view) {
  const carts = shelf?.carts ?? [];
  const orgs = new Set(carts.map((c) => c.orgId)).size;
  side = swapSide(side, SideNav({ label: 'Lyceum', sections: [
    { title: 'Lyceum · experimental', items: [
      { label: 'Shelf', sub: shelf ? `${n(carts.length, 'open cart')} from ${n(orgs, 'organisation')}` : 'Open carts from across Dashi', icon: 'books', href: '#shelf', on: view === 'shelf' || view === 'cart' },
      { label: 'Learning graph', sub: 'Adapted from, follows on, shares', icon: 'connect', href: '#graph', on: view === 'graph' },
      { label: 'Shared by us', sub: mine ? (mine.carts.length ? n(mine.carts.filter((c) => c.status === 'open').length, 'cart') + ' on the shelf' : 'Nothing shared yet') : 'What we’ve shared', icon: 'upload', href: '#ours', on: view === 'ours' },
      { label: 'About', sub: 'Licences, credit and care', icon: 'help', href: '#about', on: view === 'about' },
    ] },
    { title: 'Subjects', items: SUBJECTS.filter((s) => carts.some((c) => c.subjects.includes(s.id))).map((s) => ({
      label: s.label, sub: n(carts.filter((c) => c.subjects.includes(s.id)).length, 'cart'), icon: 'tag', href: '#shelf', on: view === 'shelf' && filters.subject === s.id,
      onclick: () => { filters = { ...filters, subject: filters.subject === s.id ? '' : s.id }; render(); },
    })) },
  ] }));
  side.classList.add('ly-side');
}

/* ------------------------------------------------------------ the shelf */

function Card(c) {
  const lead = c.subjects[0];
  const tone = subjectTone(lead);
  return h('a', { class: 'ly-card', href: `#cart/${c.id}` },
    h('span', { class: 'ly-cover', style: `--tone:${tone};--tint:${tint(tone, 0.82)};color:${inkOn(tone)}`, 'aria-hidden': 'true' },
      icon('sec-lyceum', 22), h('small', {}, subjectById[lead]?.label ?? '')),
    h('span', { class: 'ly-card-text' },
      h('strong', {}, c.title, aiBlocksOf(c.snapshot?.blocks).length ? [' ', AiMark({ size: 13, count: aiBlocksOf(c.snapshot?.blocks).length })] : null),
      h('small', { class: 'ly-by' }, c.org?.name ?? ''),
      h('span', { class: 'ly-sum' }, c.summary),
      h('span', { class: 'ly-tags' },
        chip(levelLabel(c.level), '#16181d'),
        chip(licenceById[c.licence]?.label ?? c.licence, '#3d6b8f'),
        c.badge ? chip('Badge', '#7a4fb0') : null,
        c.adaptedFrom ? chip('Adapted', '#c98a12') : null,
        c.copies ? chip(`${n(c.copies, 'copy', 'copies')}`, '#2a8c82') : null),
      h('small', { class: 'ly-facts' }, factsOf(c))));
}

function Shelf() {
  if (!shelf) return page('shelf', h('p', { class: 'muted ly-wait' }, 'Opening the shelf…'));
  if (shelf.error) return page('shelf', EmptyState({ icon: 'sec-lyceum', title: 'The shelf didn’t open', text: shelf.error }));
  const box = h('input', { class: 'input input-sm ly-search', type: 'search', placeholder: 'Search titles, summaries, organisations, competencies', value: filters.q, 'aria-label': 'Search the shelf',
    oninput: (e) => { filters = { ...filters, q: e.target.value }; drawList(); } });
  const list = h('div', { class: 'ly-grid' });
  const count = h('p', { class: 'muted small ly-count', 'aria-live': 'polite' });
  function drawList() {
    const rows = search(shelf.carts, filters).filter((c) => !filters.level || c.level === filters.level);
    count.textContent = `${n(rows.length, 'cart')}${filters.subject ? ` in ${subjectById[filters.subject].label}` : ''}`;
    list.replaceChildren(...(rows.length ? rows.map(Card) : [EmptyState({ compact: true, icon: 'books', title: 'Nothing on the shelf matches', text: 'Try fewer words, or another subject.' })]));
  }
  const pick = (key, value) => { filters = { ...filters, [key]: filters[key] === value ? '' : value }; render(); };
  const subjects = SUBJECTS.filter((s) => shelf.carts.some((c) => c.subjects.includes(s.id)));
  const out = page('shelf',
    h('p', { class: 'ly-intro' }, 'Courses, workshops and kits that organisations across Dashi have shared under open licences. Read any of them as open courseware, follow where they came from and where they lead, and copy one into Teach to make it your own.'),
    h('div', { class: 'ly-tools' }, box,
      h('div', { class: 'ly-filter', role: 'group', 'aria-label': 'Level' }, LEVELS.map((l) => h('button', { type: 'button', class: `ly-filter-btn${filters.level === l.id ? ' on' : ''}`, 'aria-pressed': String(filters.level === l.id), onclick: () => pick('level', l.id) }, l.label)))),
    h('div', { class: 'ly-filter ly-subjects', role: 'group', 'aria-label': 'Subject' }, subjects.map((s) =>
      h('button', { type: 'button', class: `ly-filter-btn${filters.subject === s.id ? ' on' : ''}`, style: `--bar:${subjectTone(s.id)}`, 'aria-pressed': String(filters.subject === s.id), onclick: () => pick('subject', s.id) }, s.label))),
    count, list);
  drawList();
  return out;
}

/* ------------------------------------------------------------ one cart */

function CartPage(id) {
  const c = detail.get(id);
  if (!c) { loadCart(id); return page('shelf', h('p', { class: 'muted ly-wait' }, 'Opening the cart…')); }
  if (c.error) return page('shelf', EmptyState({ icon: 'sec-lyceum', title: 'That cart isn’t on the shelf', text: c.error, actions: [h('a', { class: 'btn btn-sm', href: '#shelf' }, 'Back to the shelf')] }));
  setCrumbs([{ label: c.title }]);
  const fam = familyOf(c, shelf?.carts ?? []);
  const lic = licenceById[c.licence];
  const tone = subjectTone(c.subjects[0]);
  const copyHref = teachHref(`#lyceum/${c.id}`);
  const weeks = outline(c.snapshot);
  const link = (x) => h('a', { class: 'ly-mini', href: `#cart/${x.id}` }, h('strong', {}, x.title), h('small', {}, x.org?.name ?? ''));
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(coursewareUrl(c.id)); toast('Courseware link copied'); } catch { toast(coursewareUrl(c.id)); }
  };
  return page('shelf',
    h('article', { class: 'ly-cart' },
      h('header', { class: 'ly-cart-head', style: `--tone:${tone};--tint:${tint(tone, 0.86)}` },
        h('p', { class: 'ly-kicker' }, c.subjects.map((s) => subjectById[s]?.label).filter(Boolean).join(' · ')),
        h('h2', {}, c.title),
        c.subtitle && h('p', { class: 'ly-sub' }, c.subtitle),
        aiBlocksOf(c.snapshot?.blocks).length ? h('p', { class: 'ly-ai' }, AiMark({ size: 14 }), ` Has AI in it: ${aiBlocksOf(c.snapshot.blocks).length === 1 ? 'one block sends' : `${aiBlocksOf(c.snapshot.blocks).length} blocks send`} learners’ words to Claude. A copy stays off until your own AI lead signs it off.`) : null,
        h('p', { class: 'ly-by' }, `Shared by ${c.org?.name ?? 'a Dashi organisation'} · version ${c.version} · ${factsOf(c)} · ${levelLabel(c.level)}`),
        h('div', { class: 'ly-actions' },
          copyHref && mayCopy() ? h('a', { class: 'btn btn-sm btn-primary', href: copyHref }, icon('copy', 14), 'Copy into Teach') : h('span', { class: 'muted small' }, 'Copying needs Teach, with permission to change it.'),
          h('a', { class: 'btn btn-sm', href: coursewareUrl(c.id), target: '_blank', rel: 'noopener' }, icon('globe', 14), 'Open courseware'),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: copyLink }, icon('link', 14), 'Copy public link'),
          AddToToolbox({ kind: 'lyceum', id: c.id, title: c.title, summary: c.summary ?? '', public: c.status === 'open' })),
        InCommons(c.id)),
      h('div', { class: 'ly-cart-body' },
        h('section', { class: 'ly-cart-main' },
          h('p', { class: 'ly-summary' }, c.summary),
          c.competencies?.length ? h('p', { class: 'ly-comp' }, h('strong', {}, 'Competencies: '), c.competencies.join(', ')) : null,
          c.badge ? h('p', { class: 'ly-comp' }, icon('star', 13), h('strong', {}, ' Open badge: '), `anyone signed in to Dashi can earn “${c.badge.name}” by finishing its ${c.badge.parts} parts on the courseware page.`) : null,
          h('h3', {}, 'What’s in it'),
          weeks.map((w) => h('section', { class: 'ly-week' },
            h('h4', {}, w.label),
            h('ul', {}, w.blocks.map((b) => h('li', {}, h('span', { class: 'ly-btype', 'aria-hidden': 'true' }, icon(blockType(b.type).icon, 14)), h('span', {}, h('strong', {}, b.title, isAiBlock(b) ? [' ', AiMark({ size: 11 })] : null), h('small', {}, `${blockType(b.type).label}${b.minutes ? ` · ${b.minutes} min` : ''}${b.needs ? ' · bring your own media' : ''}`))))))),
          c.snapshot.needs?.length ? h('aside', { class: 'ly-needs' }, h('strong', {}, 'Bring your own'), h('p', { class: 'small' }, 'These linked things from the original organisation’s Dashi stay behind. The copy says where to link your own.'), h('ul', {}, c.snapshot.needs.map((x) => h('li', { class: 'small' }, x.label)))) : null),
        h('aside', { class: 'ly-cart-side' },
          h('section', { class: 'ly-box' }, h('h3', {}, 'Licence'),
            h('p', {}, lic ? h('a', { href: lic.url, target: '_blank', rel: 'noopener license' }, lic.label) : c.licence),
            h('p', { class: 'small muted' }, lic?.blurb ?? ''),
            h('p', { class: 'small ly-credit' }, attribution(c))),
          h('section', { class: 'ly-box' }, h('h3', {}, 'In the learning graph'),
            fam.from ? [h('p', { class: 'small muted' }, 'Adapted from'), link(fam.from)] : null,
            fam.before.length ? [h('p', { class: 'small muted' }, 'Comes after'), fam.before.map(link)] : null,
            fam.next.length ? [h('p', { class: 'small muted' }, 'Follows on to'), fam.next.map(link)] : null,
            fam.children.length ? [h('p', { class: 'small muted' }, `Adapted by ${n(fam.children.length, 'organisation')}`), fam.children.map(link)] : null,
            !fam.from && !fam.before.length && !fam.next.length && !fam.children.length ? h('p', { class: 'small muted' }, 'No links yet. Copy it, adapt it, and share yours: it joins the graph.') : null,
            h('a', { class: 'small', href: '#graph' }, 'See the whole graph'))))));
}

/* ------------------------------------------------------------ the graph */

const EDGE = { adapted: { label: 'Adapted from', dash: '', width: 2.2, colour: '#16181d' }, next: { label: 'Follows on to', dash: '6 4', width: 1.8, colour: '#3d6b8f' }, shares: { label: 'Shares competencies or subjects', dash: '', width: 1, colour: '#b9bcc4' } };

/** Cut a label to n characters, with an ellipsis. */
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
/** Wrap a label at word breaks into at most `lines` lines of about `width` characters. */
function wrapLabel(text, width, lines) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= width) line += ' ' + word;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  if (out.length <= lines) return out.map((l) => clip(l, width + 2));
  const kept = out.slice(0, lines);
  kept[lines - 1] = clip(`${kept[lines - 1]} ${out.slice(lines).join(' ')}`, width);
  return kept;
}

function GraphPage() {
  if (!shelf) return page('graph', h('p', { class: 'muted ly-wait' }, 'Opening the shelf…'));
  const g = learningGraph(shelf.carts);
  if (!g.nodes.length) return page('graph', EmptyState({ icon: 'connect', title: 'Nothing on the shelf yet', text: 'When carts are shared, the graph draws itself.' }));
  // Nodes on a ring, grouped by their first subject, so neighbours tend to be related. Labels sit in a
  // column either side of the ring, wrapped to two lines and pushed apart so long titles never overlap;
  // a thin leader joins each label to its dot.
  const order = [...g.nodes].sort((a, b) => SUBJECTS.findIndex((s) => s.id === a.subjects[0]) - SUBJECTS.findIndex((s) => s.id === b.subjects[0]) || a.title.localeCompare(b.title));
  const labels = new Map(order.map((nd) => [nd.id, { title: wrapLabel(nd.title, 26, 2), org: clip(nd.org, 32) }]));
  const blockH = (id) => labels.get(id).title.length * 14 + 13;
  const GAP = 8, COL = 196;
  const perSide = Math.ceil(order.length / 2);
  const tallest = Math.max(...order.map((nd) => blockH(nd.id)));
  const R = Math.max(200, Math.min(300, perSide * 26));
  const H = Math.max(2 * R + 120, perSide * (tallest + GAP) + 60);
  const W = 2 * R + 2 * (COL + 40), cx = W / 2, cy = H / 2;
  const at = new Map(order.map((nd, i) => { const t = (i / order.length) * Math.PI * 2 - Math.PI / 2; return [nd.id, { x: cx + R * Math.cos(t), y: cy + R * Math.sin(t), t }]; }));
  // Each side's labels, top to bottom by their dot, then spread so no two blocks touch.
  const place = new Map();
  for (const right of [true, false]) {
    const side = order.filter((nd) => (Math.cos(at.get(nd.id).t) >= -1e-9) === right).sort((a, b) => at.get(a.id).y - at.get(b.id).y);
    const tops = side.map((nd) => at.get(nd.id).y - blockH(nd.id) / 2 + 5);
    for (let i = 1; i < side.length; i++) tops[i] = Math.max(tops[i], tops[i - 1] + blockH(side[i - 1].id) + GAP);
    const over = side.length ? tops[side.length - 1] + blockH(side[side.length - 1].id) - (H - 16) : 0;
    // Ran off the bottom: lift the whole column, then spread again from the top edge.
    if (over > 0) for (let i = 0; i < side.length; i++) tops[i] = Math.max(i ? tops[i - 1] + blockH(side[i - 1].id) + GAP : 16, tops[i] - over);
    side.forEach((nd, i) => place.set(nd.id, { right, top: tops[i] }));
  }
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v)); el.append(...kids); return el; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ly-graph', role: 'img', 'aria-label': `The learning graph: ${n(g.nodes.length, 'cart')} and ${n(g.edges.length, 'link')}` });
  svg.append(s('defs', {}, ...['adapted', 'next'].map((k) => s('marker', { id: `ly-arrow-${k}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, s('path', { d: 'M0 0 L10 5 L0 10 Z', fill: EDGE[k].colour })))));
  const edges = s('g', { class: 'ly-edges' });
  for (const e of [...g.edges].sort((a, b) => (a.kind === 'shares' ? -1 : 0) - (b.kind === 'shares' ? -1 : 0))) {
    const a = at.get(e.from), b = at.get(e.to);
    // Curve towards the centre; stop short of the node so the arrow shows.
    const mx = (a.x + b.x) / 2 * 0.6 + cx * 0.4, my = (a.y + b.y) / 2 * 0.6 + cy * 0.4;
    const dx = b.x - mx, dy = b.y - my, len = Math.hypot(dx, dy) || 1;
    const ex = b.x - (dx / len) * 13, ey = b.y - (dy / len) * 13;
    const st = EDGE[e.kind];
    edges.append(s('path', { d: `M${a.x} ${a.y} Q${mx} ${my} ${ex} ${ey}`, fill: 'none', stroke: st.colour, 'stroke-width': e.kind === 'shares' ? Math.min(3, st.width + e.weight * 0.6) : st.width, 'stroke-dasharray': st.dash || null, 'marker-end': e.kind === 'shares' ? null : `url(#ly-arrow-${e.kind})` }, s('title', {}, `${e.why}: ${g.nodes.find((x) => x.id === e.from)?.title} → ${g.nodes.find((x) => x.id === e.to)?.title}`)));
  }
  const leaders = s('g', { class: 'ly-leaders' });
  svg.append(leaders, edges);
  for (const nd of order) {
    const p = at.get(nd.id);
    const { right, top } = place.get(nd.id);
    const { title, org } = labels.get(nd.id);
    const tone = subjectTone(nd.subjects[0]);
    const lx = right ? cx + R + 40 : cx - R - 40;
    const anchor = right ? 'start' : 'end';
    // Leader: out from the dot along its spoke, then across to the label's first line.
    const ox = p.x + Math.cos(p.t) * 14, oy = p.y + Math.sin(p.t) * 14;
    const ly = top + 6;
    leaders.append(s('path', { d: `M${ox} ${oy} L${right ? Math.max(ox, lx - 22) : Math.min(ox, lx + 22)} ${ly} L${right ? lx - 6 : lx + 6} ${ly}`, fill: 'none', stroke: '#c9ccd3', 'stroke-width': 1 }));
    const tt = s('text', { x: lx, y: top + 10, 'text-anchor': anchor, class: 'ly-node-title' },
      ...title.map((line, i) => s('tspan', { x: lx, dy: i ? 14 : 0 }, line)));
    const a = s('a', { href: `#cart/${nd.id}`, class: 'ly-node' },
      s('title', {}, `${nd.title} (${nd.org})`),
      s('circle', { cx: p.x, cy: p.y, r: 10, fill: tone, stroke: '#16181d', 'stroke-width': 1.5 }),
      tt,
      s('text', { x: lx, y: top + 10 + title.length * 14, 'text-anchor': anchor, class: 'ly-node-org' }, org));
    svg.append(a);
  }
  const key = h('div', { class: 'ly-key' },
    Object.values(EDGE).map((st) => h('span', {}, h('i', { class: 'ly-key-line', 'aria-hidden': 'true', style: `border-top:${Math.max(1.5, st.width)}px ${st.dash ? 'dashed' : 'solid'} ${st.colour}` }), st.label)),
    h('span', { class: 'muted' }, 'Dots take their first subject’s colour.'));
  const counts = { adapted: 0, next: 0, shares: 0 };
  for (const e of g.edges) counts[e.kind]++;
  return page('graph',
    h('p', { class: 'ly-intro' }, `The carts on the shelf and how they connect: ${n(counts.adapted, 'adaptation')}, ${n(counts.next, 'pathway step')} and ${n(counts.shares, 'shared-competency link')}. Pick a cart to open it.`),
    h('div', { class: 'ly-graph-wrap' }, svg), key);
}

/* ------------------------------------------------------------ ours */

function Ours() {
  if (!mine) return page('ours', h('p', { class: 'muted ly-wait' }, 'Looking…'));
  const teach = teachHref('#home');
  const withdraw = async (c) => {
    if (!(await uiConfirm(`Take “${c.title}” off the shelf? Copies other organisations have made stay theirs.`))) return;
    try { await api('POST', `/api/lyceum/carts/${c.id}/withdraw`); toast('Taken off the shelf'); asked = false; detail.delete(c.id); load(true); } catch (err) { toast(err.message); }
  };
  if (!mine.carts.length) return page('ours', EmptyState({ icon: 'upload', title: 'Nothing shared yet', text: 'Share a cartridge from Teach: open it, then Settings → Share in the Lyceum. Pick an open licence and a subject or two.', actions: teach ? [h('a', { class: 'btn btn-sm btn-primary', href: teach }, 'Open Teach')] : [] }));
  return page('ours',
    h('p', { class: 'ly-intro' }, 'What your organisation has shared. Update a cart by sharing it again from Teach: people see the new version, and copies already made stay as they were.'),
    h('div', { class: 'ly-ours' }, mine.carts.map((c) => h('div', { class: `ly-row${c.status === 'open' ? '' : ' is-off'}` },
      h('span', {}, h('a', { href: `#cart/${c.id}` }, h('strong', {}, c.title)), h('small', {}, `Version ${c.version} · ${licenceById[c.licence]?.label ?? c.licence} · ${n(c.copies, 'copy', 'copies')}`)),
      chip(c.status === 'open' ? 'On the shelf' : 'Taken down', c.status === 'open' ? '#2a8c82' : '#8a8f98'),
      teach ? h('a', { class: 'btn btn-xs', href: teachHref(`#c/${c.cartridgeId}`) }, 'Open in Teach') : null,
      c.status === 'open' && canWriteDoc('teach') ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => withdraw(c) }, 'Take down') : null))));
}

/* ------------------------------------------------------------ about */

function About() {
  return page('about', h('div', { class: 'ly-about' },
    h('p', { class: 'ly-intro' }, 'The Lyceum is Dashi’s open commons of learning: a shelf of carts that organisations share so others can learn from them and adapt them. It takes its spirit from Ivan Illich’s learning webs: people finding the learning they need, and offering what they know, without a gatekeeper.'),
    h('h3', {}, 'How it works'),
    h('ul', {},
      h('li', {}, h('strong', {}, 'Share from Teach. '), 'Open a cartridge, pick an open licence and a subject or two, and share it. Share again to update it.'),
      h('li', {}, h('strong', {}, 'Anyone can read it. '), 'Each shared cart is open courseware: a public page with no sign-in.'),
      h('li', {}, h('strong', {}, 'Copy and adapt. '), 'Copy a cart into Teach and it becomes your draft, with the credit to the original kept. Share your version and it joins the graph as an adaptation.'),
      h('li', {}, h('strong', {}, 'Credit flows back. '), 'The learning graph shows where each cart came from, what follows on from it, and which carts teach the same things.')),
    h('h3', {}, 'What travels, and what stays home'),
    h('p', {}, 'A shared cart carries its words, its structure and its quizzes. It never carries run dates, meeting links, learners or their records, teacher-only notes, private media, or links to things in your other plugins. Those stay with you, and the copy says what to bring of your own.'),
    h('h3', {}, 'Care'),
    h('p', {}, 'Share only what your organisation has the right to share. Knowledge held by a community, including Indigenous knowledge, is shared only on its holders’ terms, with their consent and their credit. A Creative Commons licence doesn’t replace that agreement.')));
}

render();

/**
 * The Lyceum tie-in (Web Resources, stage 4): the toolboxes in the Dashi Commons that hold this cart,
 * so a course found here leads to the toolkits around it. Read once a visit.
 */
let commonsList = null;
function InCommons(cartId) {
  const el = h('p', { class: 'ly-commons', hidden: true });
  (commonsList ??= fetch('/api/commons').then((r) => (r.ok ? r.json() : { entries: [] })).then((d) => d.entries ?? []).catch(() => []))
    .then((entries) => {
      const boxes = toolboxesWithCart(entries, cartId);
      if (!boxes.length) return;
      el.replaceChildren(icon('package', 13), ' In the Dashi Commons: ', ...boxes.flatMap((b, i) => [i ? ', ' : '', h('a', { href: b.url, target: '_blank', rel: 'noopener' }, b.title), ` (${b.org})`]));
      el.hidden = false;
    });
  return el;
}
