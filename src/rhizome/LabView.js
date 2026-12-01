/**
 * Rhizome Lab (alpha 0.4.x): a creative knowledge toolset around the fact
 * layer. It took the Rack's place on Rhizome's tabs; the Rack is one of its
 * experiments now. Each experiment is read-only: it measures and shows, and
 * never changes the facts. Saved console patches live in doc.labPatches.
 *
 *   #lab             the experiments
 *   #lab/console     the pipe console, saved patches and patch packs
 *   #lab/communities Leiden-style communities
 *   #lab/brokers     structural holes (Burt)
 *   #lab/ties        ties worth making (Adamic–Adar)
 *   #lab/shapes      shape checks (after SHACL)
 *   #lab/hive        a hive plot
 *   #lab/sound       Far Beyond the Graph, the sound experiment
 *   #rack            the Rack, unchanged, under the Lab tab
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { typeLabel } from './facts.js';
import { graphOf } from './rackGraph.js';
import { labMeasures, predictTies, checkShapes } from './labAlgo.js';
import { LAB_EXPERIMENTS } from './labList.js';
import { scoreOf } from './labSound.js';
import { createPlayer } from './labPlayer.js';
import { runCommand, sayOf, FIELDS, VERBS, SOURCES, PATCH_PACKS, installPack, exportPack, readPack } from './labConsole.js';
import { locale, t } from '../i18n/index.js';


const nameOf = (facts, id) => facts.entities[id]?.name ?? id;

function Chips(sub) {
  return h('nav', { class: 'rz-chips lab-chips', 'aria-label': t('rhizome.labView.labExperiments') },
    h('a', { class: `rz-chip${!sub ? ' on' : ''}`, href: '#lab', 'aria-current': !sub ? 'page' : null }, t('rhizome.labView.allExperiments')),
    LAB_EXPERIMENTS.map((x) => h('a', { class: `rz-chip${sub === x.id ? ' on' : ''}`, href: x.href ?? `#lab/${x.id}`, 'aria-current': sub === x.id ? 'page' : null }, x.name)));
}

/** The Lab page body (under Rhizome's tabs). */
export { LAB_EXPERIMENTS };

export function Lab(ctx, sub) {
  const g = graphOf(ctx.facts);
  // A plain switch, not a lookup by the route's word: a route like #lab/constructor reaches nothing.
  let body;
  switch (sub) {
    case 'console': body = () => ConsolePanel(ctx, g); break;
    case 'communities': body = () => Communities(ctx, g); break;
    case 'brokers': body = () => Brokers(ctx, g); break;
    case 'ties': body = () => Ties(ctx, g); break;
    case 'shapes': body = () => Shapes(ctx, g); break;
    case 'hive': body = () => Hive(ctx, g); break;
    case 'sound': body = () => Sound(ctx, g); break;
    default: body = null;
  }
  return h('div', { class: 'lab' }, Chips(body ? sub : null), body ? body() : Home(ctx, g));
}

function Home(ctx, g) {
  const lab = labMeasures(g);
  return h('div', { class: 'lab-home' },
    h('div', { class: 'rz-intro' },
      h('h2', {}, t('rhizome.labView.theLab')),
      h('p', {}, t('rhizome.labView.experimentsWithYourNetworkConnected', { toLocaleString: g.size.toLocaleString(locale()), n: lab.communities.filter((c) => c.ids.length > 1).length }))),
    h('div', { class: 'rz-grid' }, LAB_EXPERIMENTS.map((x) => h('a', { class: `rz-panel lab-card${x.soon ? ' soon' : ''}`, href: x.href ?? `#lab/${x.id}` },
      h('h3', {}, icon(x.icon, 16), ' ', x.name, x.soon ? h('span', { class: 'lab-soon' }, t('rhizome.labView.coming')) : null),
      h('p', { class: 'rz-note' }, x.line)))));
}

/* ---------------------------------------------------------------- console */

const consoleState = { cmd: 'all | where ties >= 2 | weigh broker | top 8 | say', history: [] };

function Result(res, facts) {
  if (res.error) return h('p', { class: 'lab-error', role: 'alert' }, res.error);
  const said = res.said ? h('p', { class: 'lab-said' }, res.said) : null;
  if (res.kind === 'text') return h('p', { class: 'lab-said' }, res.text);
  if (res.kind === 'rows') {
    if (!res.rows.length) return h('div', {}, said, h('p', { class: 'rz-note' }, t('rhizome.labView.nothingMatches')));
    const cell = (r, c) => (c === 'type' ? typeLabel(r.type) : c === 'broker' ? r.broker.toFixed(2) : String(r[c] ?? ''));
    return h('div', {}, said,
      h('div', { class: 'lab-table-wrap' }, h('table', { class: 'lab-table' },
        h('thead', {}, h('tr', {}, res.cols.map((c) => h('th', { scope: 'col', title: FIELDS[c] }, c)))),
        h('tbody', {}, res.rows.slice(0, 200).map((r) => h('tr', {}, res.cols.map((c) => h('td', {}, cell(r, c)))))))),
      res.rows.length > 200 ? h('p', { class: 'rz-note' }, t('rhizome.labView.showing200OfAddTop', { n: res.rows.length })) : null);
  }
  if (res.kind === 'pairs') return h('div', {}, said, PairList(res.pairs, facts));
  if (res.kind === 'groups') return h('div', {}, said, GroupList(res.groups, facts));
  if (res.kind === 'shapes') return h('div', {}, said, ShapeList(res.results, facts));
  return said;
}

function ConsolePanel(ctx, g) {
  const { doc, facts, save, canSet, toast } = ctx;
  if (ctx.run) consoleState.cmd = ctx.run;
  const out = h('div', { class: 'lab-out', 'aria-live': 'polite' });
  const input = h('input', { class: 'input lab-input', value: consoleState.cmd, 'aria-label': t('rhizome.labView.command'), spellcheck: 'false', autocomplete: 'off',
    onkeydown: (e) => {
      if (e.key === 'Enter') run();
      if (e.key === 'ArrowUp' && consoleState.history.length) { e.preventDefault(); input.value = consoleState.history.at(-1); }
    } });
  const run = (cmd = input.value) => {
    input.value = cmd;
    consoleState.cmd = cmd;
    if (cmd.trim() && consoleState.history.at(-1) !== cmd) consoleState.history.push(cmd);
    out.replaceChildren(Result(runCommand(cmd, { facts, g }), facts));
  };
  const patches = h('div', { class: 'lab-patches' });
  const drawPatches = () => {
    const list = Object.values(doc.labPatches ?? {});
    patches.replaceChildren(
      list.length ? h('ul', { class: 'lab-patch-list' }, list.map((p) => h('li', {},
        h('button', { type: 'button', class: 'lab-patch', onclick: () => run(p.cmd), title: p.note || p.cmd }, h('strong', {}, p.name), h('code', {}, p.cmd)),
        canSet ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', 'aria-label': t('rhizome.labView.removeThePatch', { name: p.name }), onclick: () => { delete doc.labPatches[p.id]; save(); drawPatches(); } }, icon('close', 12)) : null)))
        : h('p', { class: 'rz-note' }, t('rhizome.labView.noSavedPatchesYetInstall')));
  };
  const saveCmd = () => {
    const cmd = input.value.trim();
    if (!cmd) return;
    const added = installPack(doc, { id: null, patches: [{ name: cmd.length > 40 ? `${cmd.slice(0, 38)}…` : cmd, cmd }] });
    if (added) { save(); toast(t('rhizome.labView.savedAsAPatch')); } else toast(t('rhizome.labView.thatPatchIsSavedAlready'));
    drawPatches();
  };
  const share = h('textarea', { class: 'textarea lab-share', rows: 4, 'aria-label': t('rhizome.labView.patchPackJson'), placeholder: t('rhizome.labView.pasteAPatchPackHere') });
  drawPatches();
  run();
  return h('div', { class: 'lab-console' },
    h('section', { class: 'rz-panel' },
      h('div', { class: 'lab-prompt' }, h('span', { class: 'lab-caret', 'aria-hidden': 'true' }, '›'), input,
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => run() }, t('rhizome.labView.run')),
        canSet ? h('button', { type: 'button', class: 'btn btn-sm', onclick: saveCmd }, icon('plus', 13), t('rhizome.labView.saveAsPatch')) : null),
      out),
    h('div', { class: 'lab-console-side' },
      h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.labView.yourPatches')), patches),
      canSet ? h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.labView.patchPacks')),
        h('ul', { class: 'lab-pack-list' }, PATCH_PACKS.map((pack) => h('li', {},
          h('div', {}, h('strong', {}, pack.name), h('span', { class: 'rz-note' }, ` ${t('rhizome.labView.patches', { n: pack.patches.length, note: pack.note })}`)),
          h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { const n = installPack(doc, pack); save(); drawPatches(); toast(n ? t('rhizome.auto.labView.installed', { x: n, x2: n === 1 ? 'patch' : 'patches' }) : t('rhizome.labView.alreadyInstalled')); } }, t('rhizome.labView.install'))))),
        share,
        h('div', { class: 'rz-actions' },
          h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { share.value = JSON.stringify(exportPack(doc), null, 2); share.select(); } }, t('rhizome.labView.exportMine')),
          h('button', { type: 'button', class: 'btn btn-xs', onclick: () => {
            try { const n = installPack(doc, readPack(share.value)); save(); drawPatches(); toast(n ? t('rhizome.auto.labView.installed', { x: n, x2: n === 1 ? 'patch' : 'patches' }) : t('rhizome.labView.nothingNewInThatPack')); } catch (err) { toast(err.message); }
          } }, t('rhizome.labView.installPasted')))) : null,
      h('section', { class: 'rz-panel lab-ref' }, h('h3', {}, t('rhizome.labView.theLanguage')),
        h('p', { class: 'rz-note' }, t('rhizome.labView.startFromSomethingThenReshape')),
        h('h4', {}, t('rhizome.labView.startFrom')), h('dl', {}, SOURCES.flatMap(([k, v]) => [h('dt', {}, h('code', {}, k)), h('dd', {}, v)])),
        h('h4', {}, t('rhizome.labView.then')), h('dl', {}, VERBS.flatMap(([k, v]) => [h('dt', {}, h('code', {}, k)), h('dd', {}, v)])),
        h('h4', {}, t('rhizome.labView.fields')), h('dl', {}, Object.entries(FIELDS).flatMap(([k, v]) => [h('dt', {}, h('code', {}, k)), h('dd', {}, v)])))));
}

/* ------------------------------------------------------------ experiments */

function GroupList(groups, facts) {
  return h('ol', { class: 'lab-groups' }, groups.map((c) => h('li', {},
    h('strong', {}, t('rhizome.labView.members', { n: c.ids.length })),
    h('span', {}, c.ids.slice(0, 12).map((id) => nameOf(facts, id)).join(', '), c.ids.length > 12 ? t('rhizome.auto.labView.andMore', { x: c.ids.length - 12 }) : ''))));
}

function Communities({ facts }, g) {
  const lab = labMeasures(g);
  const groups = lab.communities.filter((c) => c.ids.length > 1);
  const alone = lab.communities.length - groups.length;
  return h('section', { class: 'rz-panel' },
    h('h3', {}, t('rhizome.labView.communities')),
    h('p', { class: 'lab-said' }, sayOf({ kind: 'groups', groups, q: lab.q }, facts)),
    h('p', { class: 'rz-note' }, t('rhizome.labView.leidenStyleGroupsGrowWhere'),
      alone ? t('rhizome.auto.labView.aloneWithNoTies', { alone, x: alone === 1 ? t('rhizome.auto.labView.thingStands') : t('rhizome.auto.labView.thingsStand') }) : ''),
    GroupList(groups, facts));
}

function Brokers({ facts }, g) {
  const lab = labMeasures(g);
  const rows = [...lab.brokers].filter(([, b]) => b.ties >= 2).sort((a, b) => b[1].broker - a[1].broker || (a[0] < b[0] ? -1 : 1)).slice(0, 20);
  return h('section', { class: 'rz-panel' },
    h('h3', {}, t('rhizome.labView.brokers')),
    h('p', { class: 'rz-note' }, t('rhizome.labView.burtsStructuralHolesABrokers')),
    rows.length ? h('div', { class: 'lab-table-wrap' }, h('table', { class: 'lab-table' },
      h('thead', {}, h('tr', {}, [t('rhizome.auto.labView.name'), t('rhizome.auto.labView.kind'), t('rhizome.ask.ties'), t('rhizome.auto.labView.broker'), t('rhizome.auto.labView.constraint'), t('rhizome.auto.labView.effectiveSize')].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map(([id, b]) => h('tr', {},
        h('td', {}, nameOf(facts, id)), h('td', {}, typeLabel(facts.entities[id]?.type)), h('td', {}, String(b.ties)),
        h('td', {}, h('span', { class: 'lab-bar', style: `--v:${b.broker}` }), b.broker.toFixed(2)), h('td', {}, b.constraint.toFixed(2)), h('td', {}, b.effective.toFixed(1)))))))
      : h('p', { class: 'rz-note' }, t('rhizome.labView.noOneHasTwoOr')));
}

function PairList(pairs, facts) {
  if (!pairs.length) return h('p', { class: 'rz-note' }, t('rhizome.labView.noLikelyMissingTies'));
  return h('ol', { class: 'lab-pairs' }, pairs.map((p) => h('li', {},
    h('strong', {}, nameOf(facts, p.a)), t('rhizome.labView.and'), h('strong', {}, nameOf(facts, p.b)),
    h('span', { class: 'rz-note' }, ` ${t('rhizome.auto.labView.shareScore', { join: p.via.slice(0, 4).map((id) => nameOf(facts, id)).join(', '), x: p.via.length > 4 ? ` ${t('rhizome.auto.labView.andMore2', { x: p.via.length - 4 })}` : '', toFixed: p.score.toFixed(2) })}`))));
}

function Ties({ facts }, g) {
  const pairs = predictTies(g, { limit: 15 });
  return h('section', { class: 'rz-panel' },
    h('h3', {}, t('rhizome.labView.tiesWorthMaking')),
    h('p', { class: 'rz-note' }, t('rhizome.labView.adamicAdarLinkPredictionTwo')),
    h('p', { class: 'lab-said' }, sayOf({ kind: 'pairs', pairs }, facts)),
    PairList(pairs, facts));
}

function ShapeList(results, facts) {
  return h('ul', { class: 'lab-shapes' }, results.map((r) => h('li', { class: r.failing.length ? 'gap' : 'ok' },
    h('span', { class: 'lab-shape-mark', 'aria-hidden': 'true' }, r.failing.length ? '!' : '✓'),
    h('div', {}, h('strong', {}, r.shape.label), h('span', { class: 'rz-note' }, ` ${t('rhizome.labView.ofHold', { num: String(r.checked - r.failing.length), checked: r.checked })}`),
      r.failing.length ? h('p', { class: 'rz-note' }, t('rhizome.labView.missing'), r.failing.slice(0, 8).map((id) => nameOf(facts, id)).join(', '), r.failing.length > 8 ? t('rhizome.auto.labView.andMore', { x: r.failing.length - 8 }) : '') : null))));
}

function Shapes({ facts }, g) {
  const results = checkShapes(facts, g);
  return h('section', { class: 'rz-panel' },
    h('h3', {}, t('rhizome.labView.shapeChecks')),
    h('p', { class: 'rz-note' }, t('rhizome.labView.afterW3cShaclTheStandard')),
    h('p', { class: 'lab-said' }, sayOf({ kind: 'shapes', results }, facts)),
    ShapeList(results, facts));
}

/* ------------------------------------------------------------------- hive */

export const HIVE_AXES = [
  { id: 'people', label: t('rhizome.labView.people'), types: ['person'] },
  { id: 'eco', label: t('rhizome.labView.ecosystem'), types: ['actor', 'group', 'map', 'place'] },
  { id: 'work', label: t('rhizome.labView.plansWorkAndAssets'), types: null },
];
/** Where the hive's centre sits, as a share of the box: low enough that the top axis and its label fit. */
const HIVE_CY = 0.58;
const axisOf = (type) => HIVE_AXES.find((a) => a.types?.includes(type))?.id ?? 'work';

/**
 * A hive plot (Krzywinski et al. 2012): three axes from the centre, a node's
 * place on its axis set by its core number, then its ties. Unlike a force
 * layout, the same network always draws the same, so two dates compare.
 * Returns { nodes: [{ id, axis, x, y }], edges: [{ a, b, axis }] } in a 0..1 box.
 */
export function hiveLayout(facts, g, { size = 1 } = {}) {
  const { core } = labMeasures(g);
  const byAxis = Object.fromEntries(HIVE_AXES.map((a) => [a.id, []]));
  for (const id of [...g.keys()].sort()) if ((g.get(id)?.size ?? 0) > 0) byAxis[axisOf(facts.entities[id]?.type)].push(id);
  const pos = new Map();
  const nodes = [];
  HIVE_AXES.forEach((a, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / HIVE_AXES.length;
    const ids = byAxis[a.id].sort((x, y) => (core.get(x) ?? 0) - (core.get(y) ?? 0) || g.get(x).size - g.get(y).size || (x < y ? -1 : 1));
    ids.forEach((id, k) => {
      const r = 0.12 + 0.36 * ((k + 1) / (ids.length + 1));
      const p = { id, axis: a.id, x: size * (0.5 + r * Math.cos(angle)), y: size * (HIVE_CY + r * Math.sin(angle)) };
      pos.set(id, p); nodes.push(p);
    });
  });
  const edges = [];
  for (const [a, nb] of g) for (const b of nb) if (a < b && pos.has(a) && pos.has(b) && pos.get(a).axis !== pos.get(b).axis) edges.push({ a, b, axis: HIVE_AXES.find((x) => x.id === pos.get(a).axis || x.id === pos.get(b).axis).id });
  return { nodes, edges, pos };
}

function Hive({ facts }, g) {
  const S = 560;
  const { nodes, edges, pos } = hiveLayout(facts, g, { size: S });
  const colour = { people: 'var(--hive-1)', eco: 'var(--hive-2)', work: 'var(--hive-3)' };
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v); n.append(...kids); return n; };
  const c = { x: S / 2, y: S * HIVE_CY };
  const svg = el('svg', { viewBox: `0 0 ${S} ${Math.round(S * 0.92)}`, class: 'lab-hive', role: 'img', 'aria-label': `Hive plot: ${nodes.length} things on three axes, ${edges.length} ties between axes` });
  HIVE_AXES.forEach((a, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / HIVE_AXES.length;
    const x2 = c.x + 0.5 * S * Math.cos(angle), y2 = c.y + 0.5 * S * Math.sin(angle);
    svg.append(el('line', { x1: c.x + 0.1 * S * Math.cos(angle), y1: c.y + 0.1 * S * Math.sin(angle), x2, y2, class: 'lab-hive-axis' }),
      el('text', { x: c.x + 0.52 * S * Math.cos(angle), y: c.y + 0.5 * S * Math.sin(angle) + (i === 0 ? -10 : 22), 'text-anchor': i === 0 ? 'middle' : i === 1 ? 'end' : 'start', class: 'lab-hive-label' }, a.label));
  });
  const ties = el('g', { class: 'lab-hive-ties' });
  for (const e of edges) {
    const p = pos.get(e.a), q = pos.get(e.b);
    // The bend sits halfway between the ties' midpoint and the centre, so curves fan out instead of meeting in one knot.
    const mx = ((p.x + q.x) / 2 + c.x) / 2, my = ((p.y + q.y) / 2 + c.y) / 2;
    ties.append(el('path', { d: `M${p.x} ${p.y}Q${mx} ${my} ${q.x} ${q.y}`, stroke: colour[e.axis] }));
  }
  svg.append(ties);
  for (const n of nodes) svg.append(el('circle', { cx: n.x, cy: n.y, r: 2.6, fill: colour[n.axis] }, el('title', {}, nameOf(facts, n.id))));
  const counts = Object.fromEntries(HIVE_AXES.map((a) => [a.id, nodes.filter((n) => n.axis === a.id).length]));
  return h('section', { class: 'rz-panel lab-hive-panel' },
    h('h3', {}, t('rhizome.labView.hivePlot')),
    h('p', { class: 'rz-note' }, t('rhizome.labView.threeAxesFromTheCentre')),
    h('div', { class: 'lab-hive-wrap' }, svg,
      h('ul', { class: 'lab-hive-key' }, HIVE_AXES.map((a) => h('li', {}, h('span', { class: 'lab-hive-dot', style: `background:${colour[a.id]}` }), `${a.label}: ${counts[a.id]}`)),
        h('li', {}, t('rhizome.labView.tiesBetweenAxes', { n: edges.length })))));
}

/* ------------------------------------------------------------------ sound */

let player = null;
// Leaving the sound page (or Rhizome) stops the music.
const stopPlayer = () => { player?.close(); player = null; };
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#lab/sound')) stopPlayer(); });

function Sound({ facts, doc }, g) {
  const score = scoreOf(facts, g, { snapshots: doc.snapshots ?? [] });
  const S = 440, C = S / 2;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v); n.append(...kids); return n; };
  const at = (step, r) => { const a = -Math.PI / 2 + (step / score.steps) * 2 * Math.PI; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
  const ring = (i) => 70 + i * 22;
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'lab-sound-disc', role: 'img', 'aria-label': `The score as a disc: ${score.present.length} loops, ${score.bass.length} bass notes, ${score.projected.length} ghost notes` });
  svg.append(el('circle', { cx: C, cy: C, r: C - 6, class: 'lab-disc-vinyl' }));
  for (let r = 40; r < C - 8; r += 6) svg.append(el('circle', { cx: C, cy: C, r, class: 'lab-disc-groove' }));
  const dots = new Map(); // step → dots lit on that step
  const mark = (step, node) => { if (!dots.has(step)) dots.set(step, []); dots.get(step).push(node); svg.append(node); };
  score.bass.forEach((n) => { const [x, y] = at(n.step, 46); mark(n.step, el('circle', { cx: x, cy: y, r: 5, class: 'lab-dot bass' }, el('title', {}, `Bass: ${n.name}`))); });
  score.present.forEach((l, i) => {
    svg.append(el('circle', { cx: C, cy: C, r: ring(i), class: 'lab-disc-ring' }));
    for (const n of l.notes) { const [x, y] = at(n.step, ring(i)); mark(n.step, el('circle', { cx: x, cy: y, r: n.edge ? 4.5 : 3, class: `lab-dot loop-${i % 6}${n.edge ? ' edge' : ''}` }, el('title', {}, n.edge ? `${n.name}, on the edge: a bell` : n.name))); }
  });
  const outer = ring(score.present.length) + 4;
  score.projected.forEach((n) => { const [x, y] = at(n.step, outer); mark(n.step, el('circle', { cx: x, cy: y, r: 3.5, class: 'lab-dot ghost' }, el('title', {}, `A guess: ${n.names.join(' and ')}`))); });
  svg.append(el('circle', { cx: C, cy: C, r: 30, class: 'lab-disc-label' }), el('text', { x: C, y: C - 2, 'text-anchor': 'middle', class: 'lab-disc-title' }, 'RHIZOME'), el('text', { x: C, y: C + 11, 'text-anchor': 'middle', class: 'lab-disc-sub' }, `${score.bpm} bpm`));
  const hand = el('line', { x1: C, y1: C, x2: C, y2: 12, class: 'lab-disc-hand', visibility: 'hidden' });
  svg.append(hand);
  let lit = [];
  const onStep = (s) => {
    for (const d of lit) d.classList.remove('on');
    if (s < 0) { hand.setAttribute('visibility', 'hidden'); return; }
    hand.setAttribute('visibility', 'visible');
    const [x, y] = at(s, C - 10);
    hand.setAttribute('x2', x); hand.setAttribute('y2', y);
    lit = dots.get(s) ?? [];
    for (const d of lit) d.classList.add('on');
  };

  const layers = { present: true, drums: true, projected: true, past: true };
  const layerBtn = (id, label, line) => h('button', { type: 'button', class: 'lab-layer', 'aria-pressed': 'true', title: line,
    onclick: (e) => { layers[id] = !layers[id]; e.currentTarget.setAttribute('aria-pressed', String(layers[id])); player?.setLayer(id, layers[id]); } }, h('span', { class: `lab-layer-dot ${id}`, 'aria-hidden': 'true' }), label);
  const status = h('p', { class: 'rz-note', 'aria-live': 'polite' });
  const take = h('div', { class: 'lab-take' });
  const playBtn = h('button', { type: 'button', class: 'btn btn-primary' }, t('rhizome.labView.play'));
  const recBtn = h('button', { type: 'button', class: 'btn', disabled: true }, t('rhizome.labView.recordATake'));
  playBtn.onclick = async () => {
    if (player?.playing) { stopPlayer(); playBtn.textContent = t('rhizome.labView.play'); recBtn.disabled = true; recBtn.textContent = t('rhizome.labView.recordATake'); status.textContent = ''; return; }
    try {
      stopPlayer();
      player = createPlayer(score, { onStep });
      for (const [id, on] of Object.entries(layers)) player.setLayer(id, on);
      await player.start();
      playBtn.textContent = t('rhizome.auto.labView.stop');
      recBtn.disabled = !player.canRecord;
      status.textContent = t('rhizome.auto.labView.playingItLoopsUntilYou');
    } catch {
      status.textContent = t('rhizome.auto.labView.thisBrowserCantPlayIt');
    }
  };
  let recording = false;
  recBtn.onclick = async () => {
    if (!player) return;
    if (!recording) { player.startRecording(); recording = true; recBtn.textContent = t('rhizome.auto.labView.stopAndKeepTheTake'); status.textContent = t('rhizome.auto.labView.recording'); return; }
    recording = false; recBtn.textContent = t('rhizome.labView.recordATake');
    const blob = await player.stopRecording();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    take.replaceChildren(h('audio', { controls: true, src: url }), h('a', { class: 'btn btn-sm', href: url, download: `far-beyond-the-graph-${new Date().toISOString().slice(0, 10)}.webm` }, t('rhizome.labView.saveTheTake')));
    status.textContent = t('rhizome.auto.labView.yourTakeIsBelowSaving');
  };

  return h('div', { class: 'lab-sound' },
    h('section', { class: 'rz-panel lab-sound-panel' },
      h('h3', {}, t('rhizome.labView.farBeyondTheGraph')),
      h('div', { class: 'lab-sound-wrap' }, svg,
        h('div', { class: 'lab-sound-side' },
          h('div', { class: 'rz-actions' }, playBtn, recBtn),
          status,
          h('div', { class: 'lab-layers', role: 'group', 'aria-label': t('rhizome.labView.layers') },
            layerBtn('past', t('rhizome.auto.labView.past'), t('rhizome.auto.labView.savedSnapshotsAsAWorn')),
            layerBtn('present', t('rhizome.auto.labView.present'), t('rhizome.auto.labView.eachCommunityALoopBrokers')),
            layerBtn('drums', t('rhizome.auto.labView.pulse'), 'A slow boom-bap; busier when the network is tight'),
            layerBtn('projected', t('rhizome.auto.labView.projected'), t('rhizome.auto.labView.likelyTiesNotYetMade'))),
          take)),
      h('p', { class: 'lab-made-of' }, score.madeOf)));
}
