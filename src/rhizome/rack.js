/**
 * The rack (Rhizome stage 3): build analyses by cabling modules together,
 * like a modular synth. A patch is data, just like a rule:
 *
 *   patch { id, name, visibility: 'public' | 'private', modules: [Module], cables: [Cable], at }
 *   Module { id, type, rack: 'a' | 'b', params }  in rack order: they flow into rows, left to right
 *
 * Twin racks: rack A holds the controls (sources, shapers, logic, voice),
 * rack B the screens and the engines, so you can turn a knob on the left
 * and watch the right. Cables run across both.
 *   Cable  { id, from: { m, port }, to: { m, port }, color }
 *
 * Signals on the cables are streams of rows (the same rows a rule looks at),
 * or, after a Say module, findings. runPatch works them out in cable order,
 * so every screen and meter in the rack shows what's flowing through it.
 *
 * A straight chain (source → filters → weigh → say) is a rule, and a rule is
 * a straight chain: ruleToPatch opens any rule in the rack, and patchToRule
 * turns a patch back into a rule you can add to your analyses.
 */
import { rowsFor, check, weigh, OPS, ruleById } from './rules.js';
import { tipById, fillTip, SOURCES } from './tips.js';
import { ENTITY_TYPES } from './facts.js';
import { graphOf, neighbourhood, triadsOf, communities, entityRows } from './rackGraph.js';
import { visualise, DEFAULT_QUESTION, DEFAULT_WEIGHTS } from './visualiser.js';
import { translate, narrate, verify, critique, conceptLens, tutor, roundtable, guard, SEATS } from './neuro.js';
import { t } from '../i18n/index.js';

export const HP = 42; // a rack row is 42 HP wide (each of the twin racks is half an 84 HP case)

/** Which plugin each measure list comes from (for the plugin gate on a compiled rule). */
export const LIST_SOURCE = {
  isolates: 'mapper', fewLinks: 'mapper', hubs: 'mapper', bridges: 'mapper', oneWay: 'mapper', zoneGaps: 'mapper',
  hollowObjectives: 'strategy', hollowGoals: 'strategy', unstaffed: 'strategy', blockedWork: 'strategy', overdue: 'strategy',
  unusedAssets: 'assets', abcdThin: 'assets', looseIdeas: 'studio', untestedLinks: 'studio', unsupportedOutcomes: 'studio', unplaced: 'place',
};
export const TYPE_SOURCE = { map: 'mapper', actor: 'mapper', group: 'mapper', person: 'org', asset: 'assets', collection: 'assets', framework: 'strategy', plan: 'strategy', objective: 'strategy', goal: 'strategy', workplan: 'strategy', task: 'strategy', soar: 'studio', risk: 'studio', context: 'studio', result: 'studio', block: 'studio', outcome: 'studio', place: 'place' };

/** Fields a filter or weigh knob can look at. */
export const FIELDS = {
  degree: 'links', betweenness: 'betweenness', inDeg: t('rhizome.auto.rack.linksIn'), outDeg: t('rhizome.auto.rack.linksOut'), value: 'value', votes: 'votes', measures: 'measures', staff: t('rhizome.auto.rack.peopleOnIt'),
  category: 'category', abcd: t('rhizome.auto.rack.abcdType'), lane: 'lane', confidence: 'confidence', basis: 'basis', used: t('rhizome.auto.rack.usedByAPlan'), wired: t('rhizome.auto.rack.wiredIn'), cut: t('rhizome.outputView.singlePointOfFailure'), draft: 'draft',
};
const NUMERIC = new Set(['degree', 'betweenness', 'inDeg', 'outDeg', 'value', 'votes', 'measures', 'staff']);
export const isNumeric = (field) => NUMERIC.has(field);

/**
 * The module catalogue. `look` is analog (the 50s rack: wood, CRT, knobs) or
 * digital (the engines: modern glass). `hp` is the panel width.
 */
export const CLAUDE_QUESTION = t('rhizome.auto.rack.whatStandsOutInThese');
export const MODULES = {
  patchbay: { label: t('rhizome.rack.patchbay'), cat: t('rhizome.auto.rack.routing'), look: 'analog', hp: 42, ins: ['1', '2', '3', '4'], outs: ['1', '2', '3', '4'], blurb: t('rhizome.rack.theRoutingStripAtThe') },
  facts: { label: t('rhizome.main.facts'), cat: t('rhizome.auto.rack.sources'), look: 'analog', hp: 8, brand: true, ins: [], outs: ['out'], params: { type: 'actor' }, blurb: t('rhizome.rack.everyThingOfOneType') },
  measure: { label: t('rhizome.rack.measure'), cat: t('rhizome.auto.rack.sources'), look: 'analog', hp: 6, brand: true, ins: [], outs: ['out'], params: { list: 'isolates' }, blurb: t('rhizome.rack.aListTheMeasuresWorked') },
  filter: { label: t('rhizome.rack.filter'), cat: t('rhizome.auto.rack.shapers'), look: 'analog', hp: 6, brand: true, ins: ['in'], outs: ['pass', 'reject'], params: { field: 'degree', op: 'lte', pct: 'p25', value: null }, blurb: t('rhizome.rack.letsThroughTheRowsThat') },
  weigh: { label: t('rhizome.main.weigh'), cat: t('rhizome.auto.rack.shapers'), look: 'analog', hp: 7, brand: true, ins: ['in'], outs: ['out'], params: { base: 0.5, field: 'betweenness', w: 0.3 }, blurb: t('rhizome.rack.givesEachRowAScore') },
  gate: { label: t('rhizome.rack.gate'), cat: t('rhizome.auto.rack.logic'), look: 'analog', hp: 5, ins: ['a', 'b'], outs: ['out'], params: { mode: 'and' }, blurb: t('rhizome.rack.andInBothOrIn') },
  complement: { label: t('rhizome.rack.complement'), short: t('rhizome.auto.rack.compl'), cat: t('rhizome.auto.rack.setsGraphs'), look: 'analog', hp: 5, ins: ['in'], outs: ['out'], params: {}, blurb: t('rhizome.rack.setTheorysEverythingElseEvery') },
  neighbours: { label: t('rhizome.rack.neighbours'), short: t('rhizome.auto.rack.neigh'), cat: t('rhizome.auto.rack.setsGraphs'), look: 'analog', hp: 6, ins: ['in'], outs: ['ring', 'ball'], params: { hops: 1 }, blurb: t('rhizome.rack.walksTheTiesOutFrom') },
  triads: { label: t('rhizome.rack.triads'), cat: t('rhizome.auto.rack.setsGraphs'), look: 'analog', hp: 6, ins: ['in'], outs: ['closed', 'open'], params: {}, blurb: t('rhizome.rack.looksAtEachThingsPairs') },
  prism: { label: t('rhizome.rack.prism'), cat: t('rhizome.auto.rack.setsGraphs'), look: 'analog', hp: 6, ins: ['in'], outs: ['1', '2', '3'], params: {}, blurb: t('rhizome.rack.splitsWhatComesInBy') },
  say: { label: t('rhizome.main.say'), cat: t('rhizome.auto.rack.voice'), look: 'analog', hp: 9, brand: true, ins: ['in'], outs: ['out'], params: { tip: 'net-isolates', group: false }, blurb: t('rhizome.rack.turnsRowsIntoFindingsIn') },
  scope: { label: t('rhizome.rack.scope'), cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 18, brand: true, ins: ['in'], outs: [], params: { phosphor: 'green' }, blurb: t('rhizome.rack.aCrtScreenShowsWhats') },
  printer: { label: t('rhizome.rack.teleprinter'), short: t('rhizome.auto.rack.print'), cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 18, brand: true, ins: ['in'], outs: [], params: {}, blurb: t('rhizome.rack.printsEveryAnswerInFull') },
  meter: { label: t('rhizome.rack.vuMeter'), short: 'VU', cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 6, ins: ['in'], outs: ['thru'], params: {}, blurb: t('rhizome.rack.aNeedleForHowMany') },
  plotter: { label: t('rhizome.rack.plotter'), cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 18, brand: true, ins: ['in'], outs: [], params: { ink: 'blue' }, blurb: t('rhizome.rack.aPenPlotterDrawsWhat') },
  spectrum: { label: t('rhizome.rack.spectrum'), short: t('rhizome.auto.rack.spect'), cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 12, ins: ['in'], outs: ['thru'], params: { field: 'degree' }, blurb: t('rhizome.rack.aBarSpectrumOfOne') },
  venn: { label: t('rhizome.rack.venn'), cat: t('rhizome.auto.neuro.displays'), look: 'analog', hp: 12, ins: ['a', 'b', 'c'], outs: ['all'], params: {}, blurb: t('rhizome.rack.threeCirclesAndTheCounts') },
  visualiser: { label: t('rhizome.rackView.aiVisualiser'), cat: t('rhizome.auto.neuro.engines'), look: 'digital', hp: 42, ins: ['in'], outs: ['out'], params: { q: DEFAULT_QUESTION, weights: { ...DEFAULT_WEIGHTS }, mode: 'ask', pick: 0 }, blurb: t('rhizome.rack.aTinySeeThroughInference') },
  weave: { label: t('rhizome.rack.weave'), cat: t('rhizome.auto.neuro.engines'), look: 'digital', hp: 12, ins: ['in'], outs: ['out'], params: { weave: null, answer: '', at: '', basis: '' }, blurb: t('rhizome.rack.aWeaveFromAiWeaves') },
  claude: { label: t('rhizome.main.claudeEngine'), cat: t('rhizome.auto.neuro.engines'), look: 'digital', hp: 12, ins: ['in'], outs: ['out'], params: { q: CLAUDE_QUESTION, answer: '', at: '', basis: '' }, blurb: t('rhizome.rack.findingsInAQuestionTo') },
  // Neuro-symbolic tools (d, 2026-11-27): Claude tools, mocked until the AI plugin's Claude proxy (alpha 0.7).
  translator: { label: t('rhizome.rack.translator'), short: t('rhizome.auto.rack.transl'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 14, neuro: true, ins: [], outs: ['out'], params: { q: t('rhizome.auto.rack.whichOfOurPartnersAre') }, blurb: t('rhizome.rack.plainWordsInAPatch') },
  concept: { label: t('rhizome.rack.conceptLens'), short: t('rhizome.auto.rack.concept'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 9, neuro: true, ins: ['in'], outs: ['near', 'far'], params: { seed: 'food security', cut: 0.3 }, blurb: t('rhizome.rack.ranksWhatComesInBy') },
  narrator: { label: t('rhizome.rackView.narrator'), short: t('rhizome.auto.rack.narr'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 12, neuro: true, ins: ['in'], outs: ['out'], params: { audience: 'board', imagination: 0.2 }, blurb: t('rhizome.rack.findingsInAShortSummary') },
  verifier: { label: t('rhizome.rack.verifier'), short: t('rhizome.auto.rack.verify'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 9, neuro: true, ins: ['in'], outs: ['ok', 'flag'], params: {}, blurb: t('rhizome.rack.checksWordsAgainstYourFacts') },
  critic: { label: t('rhizome.rack.critic'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 10, neuro: true, ins: [], outs: ['out'], params: {}, blurb: t('rhizome.rack.readsTheWholePatchLike') },
  tutor: { label: t('rhizome.rack.tutor'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 10, neuro: true, reads: true, ins: [], outs: ['out'], params: { at: 0 }, blurb: t('rhizome.rack.teachingAsksInsteadOfAnswers') },
  muse: { label: t('rhizome.rack.muse'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 10, neuro: true, reads: true, ins: [], outs: ['out'], params: {}, blurb: t('rhizome.rack.creativePlaysWhatIfWith') },
  roundtable: { label: t('rhizome.rack.roundTable'), short: t('rhizome.auto.rack.table'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 10, neuro: true, ins: ['in'], outs: ['out'], params: { seats: Object.keys(SEATS) }, blurb: t('rhizome.rack.collaborativeTheSameFindingsThrough') },
  guardrail: { label: t('rhizome.rack.guardrail'), short: t('rhizome.auto.rack.guard'), cat: t('rhizome.auto.rackView.neuroSymbolic'), look: 'digital', hp: 10, neuro: true, ins: ['in'], outs: ['pass', 'hold'], params: { audience: 'team', approved: [] }, blurb: t('rhizome.rack.safetyHoldsBackFindingsThat') },
  slot: { label: t('rhizome.rack.openEngineSlot'), cat: t('rhizome.auto.neuro.engines'), look: 'digital', hp: 7, ins: ['in'], outs: ['out'], stage: null, blurb: t('rhizome.rack.roomForAnotherEngineLater') },
};
export const CATEGORIES = [t('rhizome.auto.rack.routing'), t('rhizome.auto.rack.sources'), t('rhizome.auto.rack.shapers'), t('rhizome.auto.rack.logic'), t('rhizome.auto.rack.setsGraphs'), t('rhizome.auto.rack.voice'), t('rhizome.auto.neuro.displays'), t('rhizome.auto.neuro.engines'), t('rhizome.auto.rackView.neuroSymbolic')];
/** Cable colours, as patch cables come: red, yellow, blue, green, black, white, orange, violet. */
export const CABLE_COLORS = ['#d23c2c', '#f2c12e', '#2f6fd6', '#3f9a4c', '#22252b', '#f4f1e8', '#ee7d2b', '#8a4fd8'];

let seq = 0;
const nid = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const blankPatch = (name = t('rhizome.auto.rack.newPatch')) => ({ id: nid('patch-'), name, visibility: 'public', modules: [], cables: [], at: null });

export function addModule(patch, type, params = {}) {
  const def = MODULES[type];
  if (!def) return null;
  const m = { id: nid('m'), type, rack: defaultRack(type), params: { ...structuredClone(def.params ?? {}), ...params } };
  // The patchbay always sits at the top.
  if (type === 'patchbay') patch.modules.unshift(m); else patch.modules.push(m);
  return m;
}

/** Screens and engines go in the right-hand rack; everything else in the left. */
export const defaultRack = (type) => ([t('rhizome.auto.neuro.displays'), t('rhizome.auto.neuro.engines'), t('rhizome.auto.rackView.neuroSymbolic')].includes(MODULES[type]?.cat) ? 'b' : 'a');
export const inRack = (patch, rack) => patch.modules.filter((m) => (m.rack ?? defaultRack(m.type)) === rack);
/** Move a module to the other rack. */
export function swapRack(patch, id) {
  const m = patch.modules.find((x) => x.id === id);
  if (!m || m.type === 'patchbay') return false;
  m.rack = (m.rack ?? defaultRack(m.type)) === 'a' ? 'b' : 'a';
  return true;
}

export function removeModule(patch, id) {
  patch.modules = patch.modules.filter((m) => m.id !== id);
  patch.cables = patch.cables.filter((c) => c.from.m !== id && c.to.m !== id);
}

/** Move a module left (-1) or right (+1) within its rack. */
export function moveModule(patch, id, by) {
  const m = patch.modules.find((x) => x.id === id);
  if (!m || m.type === 'patchbay') return false;
  const same = inRack(patch, m.rack ?? defaultRack(m.type));
  const k = same.indexOf(m) + by;
  const other = same[k];
  if (!other || other.type === 'patchbay') return false;
  const i = patch.modules.indexOf(m), j = patch.modules.indexOf(other);
  [patch.modules[i], patch.modules[j]] = [patch.modules[j], patch.modules[i]];
  return true;
}

/**
 * Drag and drop: put a module in a rack, before (or after) another module,
 * or at the end of the rack when there is no reference. The patchbay stays put.
 */
export function placeModule(patch, id, rack, refId = null, after = false) {
  const m = patch.modules.find((x) => x.id === id);
  if (!m || m.type === 'patchbay' || !['a', 'b'].includes(rack)) return false;
  const ref = refId && refId !== id ? patch.modules.find((x) => x.id === refId) : null;
  patch.modules.splice(patch.modules.indexOf(m), 1);
  m.rack = rack;
  if (!ref) patch.modules.push(m);
  else patch.modules.splice(patch.modules.indexOf(ref) + (after || ref.type === 'patchbay' ? 1 : 0), 0, m);
  return true;
}

/** Rows of a rack: modules flowed left to right, a new row when one is full (42 HP). */
export function rowsOf(mods, max = HP) {
  const rows = [];
  let row = [], used = 0;
  for (const m of mods) {
    const hp = MODULES[m.type]?.hp ?? 10;
    if (used + hp > max && row.length) { rows.push(row); row = []; used = 0; }
    row.push(m); used += hp;
  }
  if (row.length) rows.push(row);
  return rows;
}

/** Would a cable from → to make a loop? */
function loops(patch, fromM, toM) {
  const next = (id) => patch.cables.filter((c) => c.from.m === id).map((c) => c.to.m);
  const seen = new Set();
  const stack = [toM];
  while (stack.length) {
    const x = stack.pop();
    if (x === fromM) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    stack.push(...next(x));
  }
  return false;
}

/** Patch an output into an input. An input takes one cable (a new one replaces it); an output can feed many. */
export function connect(patch, from, to, color) {
  const a = patch.modules.find((m) => m.id === from.m);
  const b = patch.modules.find((m) => m.id === to.m);
  if (!a || !b || a.id === b.id) return null;
  if (!MODULES[a.type].outs.includes(from.port) || !MODULES[b.type].ins.includes(to.port)) return null;
  if (loops(patch, a.id, b.id)) return null;
  patch.cables = patch.cables.filter((c) => !(c.to.m === to.m && c.to.port === to.port));
  const cable = { id: nid('c'), from: { m: from.m, port: from.port }, to: { m: to.m, port: to.port }, color: color || CABLE_COLORS[patch.cables.length % CABLE_COLORS.length] };
  patch.cables.push(cable);
  return cable;
}
export const disconnect = (patch, id) => { patch.cables = patch.cables.filter((c) => c.id !== id); };

/** Modules in cable order (sources first). */
export function order(patch) {
  const ids = patch.modules.map((m) => m.id);
  const indeg = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const c of patch.cables) if (indeg[c.to.m] != null) indeg[c.to.m]++;
  const out = [];
  const queue = ids.filter((id) => !indeg[id]);
  while (queue.length) {
    const id = queue.shift();
    out.push(id);
    for (const c of patch.cables.filter((x) => x.from.m === id)) if (--indeg[c.to.m] === 0) queue.push(c.to.m);
  }
  return out;
}

const empty = () => ({ kind: 'rows', rows: [] });

/**
 * Run a patch over the facts. Returns { signals: { moduleId: { port: Signal } },
 * inputs: { moduleId: { port: Signal } } }, so each module can show what it gets.
 * Signal = { kind: 'rows', rows } | { kind: 'findings', findings }.
 */
export function runPatch(patch, ctx) {
  const cal = ctx.calibration ?? ctx.measures.calibration;
  const byId = Object.fromEntries(patch.modules.map((m) => [m.id, m]));
  const signals = {};
  const inputs = {};
  const traces = {};
  // The Critic reads the rest of the patch as it runs, so run that first, without any Critic.
  const critics = new Set(patch.modules.filter((m) => m.type === 'critic' || MODULES[m.type]?.reads).map((m) => m.id));
  const pre = critics.size ? runPatch({ ...patch, modules: patch.modules.filter((m) => !critics.has(m.id)), cables: patch.cables.filter((c) => !critics.has(c.from.m) && !critics.has(c.to.m)) }, ctx) : null;
  for (const id of order(patch)) {
    const m = byId[id];
    const def = MODULES[m.type];
    const ins = {};
    for (const port of def.ins) {
      const c = patch.cables.find((x) => x.to.m === id && x.to.port === port);
      ins[port] = c ? signals[c.from.m]?.[c.from.port] ?? empty() : null;
    }
    inputs[id] = ins;
    const p = m.params ?? {};
    const rowsIn = (s) => (s?.kind === 'rows' ? s.rows : []);
    let out = {};
    if (m.type === 'facts') out.out = { kind: 'rows', rows: rowsFor({ from: { type: p.type } }, ctx).map((r) => ({ ...r, _checks: [] })) };
    else if (m.type === 'measure') out.out = { kind: 'rows', rows: rowsFor({ from: { list: p.list } }, ctx).map((r) => ({ ...r, _checks: [] })) };
    else if (m.type === 'filter') {
      const cond = filterCond(p);
      const pass = [], fail = [];
      for (const r of rowsIn(ins.in)) {
        const c = check(cond, r, cal);
        (c.ok ? pass : fail).push({ ...r, _checks: [...(r._checks ?? []), c] });
      }
      out = { pass: { kind: 'rows', rows: pass }, reject: { kind: 'rows', rows: fail } };
    } else if (m.type === 'weigh') {
      const rule = { theme: p.theme ?? null, weigh: weighOf(p) };
      out.out = { kind: 'rows', rows: rowsIn(ins.in).map((r) => ({ ...r, _w: weigh(rule, r, ctx) })).sort((a, b) => b._w.score - a._w.score) };
    } else if (m.type === 'gate') {
      const a = rowsIn(ins.a), b = rowsIn(ins.b);
      const bIds = new Set(b.map((r) => r.id));
      const aIds = new Set(a.map((r) => r.id));
      const rows = p.mode === 'or' ? [...a, ...b.filter((r) => !aIds.has(r.id))] : p.mode === 'not' ? a.filter((r) => !bIds.has(r.id)) : a.filter((r) => bIds.has(r.id));
      out.out = { kind: 'rows', rows };
    } else if (m.type === 'say') out.out = { kind: 'findings', findings: sayRows(rowsIn(ins.in), p, m.id) };
    else if (m.type === 'meter' || m.type === 'spectrum') out.thru = ins.in ?? empty();
    else if (m.type === 'complement') {
      const rows = rowsIn(ins.in);
      const type = rows.find((r) => r.type)?.type ?? null;
      const have = new Set(rows.map((r) => r.id));
      out.out = { kind: 'rows', rows: type ? entityRows(ctx).filter((r) => r.type === type && !have.has(r.id)).map((r) => ({ ...r, _checks: [] })) : [] };
    } else if (m.type === 'neighbours') {
      const rows = rowsIn(ins.in);
      const { ring } = neighbourhood(graphOf(ctx.facts), rows.map((r) => r.id), Math.min(3, Math.max(1, Number(p.hops) || 1)));
      const byIdRow = Object.fromEntries(entityRows(ctx).map((r) => [r.id, r]));
      const ringRows = ring.map((id) => byIdRow[id]).filter(Boolean).map((r) => ({ ...r, _checks: [] }));
      out = { ring: { kind: 'rows', rows: ringRows }, ball: { kind: 'rows', rows: [...rows, ...ringRows] } };
    } else if (m.type === 'triads') {
      const g = graphOf(ctx.facts);
      const closed = [], open = [];
      for (const r of rowsIn(ins.in)) {
        const tt = triadsOf(g, r.id);
        if (tt.pairs === 0) continue; // fewer than two neighbours: no triads to look at
        (tt.closed / tt.pairs >= 0.5 ? closed : open).push({ ...r, _tri: tt });
      }
      out = { closed: { kind: 'rows', rows: closed }, open: { kind: 'rows', rows: open } };
    } else if (m.type === 'prism') {
      const comm = communities(graphOf(ctx.facts));
      const groups = {};
      for (const r of rowsIn(ins.in)) (groups[comm.get(r.id) ?? `solo:${r.id}`] ??= []).push(r);
      const top = Object.values(groups).sort((a, b) => b.length - a.length);
      for (const [i, port] of ['1', '2', '3'].entries()) out[port] = { kind: 'rows', rows: top[i] ?? [] };
    } else if (m.type === 'venn') {
      const sets = ['a', 'b', 'c'].filter((k) => ins[k]).map((k) => rowsIn(ins[k]));
      if (!sets.length) out.all = empty();
      else {
        const rest = sets.slice(1).map((s) => new Set(s.map((r) => r.id)));
        out.all = { kind: 'rows', rows: sets[0].filter((r) => rest.every((s) => s.has(r.id))) };
      }
    }
    else if (m.type === 'patchbay') for (const port of def.outs) out[port] = ins[port] ?? empty();
    else if (m.type === 'visualiser') {
      const sig = ins.in;
      const rows = sig?.kind === 'rows' ? sig.rows : sig?.kind === 'findings' ? sig.findings.flatMap((f) => f.rows ?? []) : [];
      // Statements mode (d, 2026-11-27): walk one of the rack's own statements through the six steps.
      const said = sig?.kind === 'findings' ? sig.findings : [];
      const statement = p.mode === 'statements' && said.length ? said[Math.min(said.length - 1, Math.max(0, Number(p.pick) || 0))] : null;
      const trace = statement
        ? visualise({ question: statement.text, rows: statement.rows ?? [], facts: ctx.facts, measures: ctx.measures, weights: p.weights, statement })
        : visualise({ question: p.q || DEFAULT_QUESTION, rows, facts: ctx.facts, measures: ctx.measures, weights: p.weights });
      trace.statements = said.map((f) => f.text);
      traces[id] = trace;
      out.out = { kind: 'findings', findings: trace.findings };
    } else if (m.type === 'translator') {
      // Neural to symbolic: the proposal is a patch of its own, run on the same facts.
      const spec = translate(p.q, ctx);
      const sub = specToPatch(spec);
      const run = runPatch(sub, ctx);
      const last = sub.modules[sub.modules.length - 1];
      traces[id] = { tool: 'translator', ...spec };
      out.out = run.signals[last.id]?.out ?? empty();
    } else if (m.type === 'concept') {
      const ranked = conceptLens(rowsIn(ins.in), p.seed ?? '', ctx);
      const cut = Number(p.cut ?? 0.3);
      const tag = (x) => ({ ...x.row, _w: { score: x.sim }, _notes: [...(x.row._notes ?? []), { kind: 'meaning', ok: x.sim >= cut, text: t('rhizome.auto.rack.closeToByMeaning', { seed: p.seed, toFixed: x.sim.toFixed(2), x: x.words.length ? ` (${x.words.join(', ')})` : '' }) }] });
      out = { near: { kind: 'rows', rows: ranked.filter((x) => x.sim >= cut).map(tag) }, far: { kind: 'rows', rows: ranked.filter((x) => x.sim < cut).map(tag) } };
      traces[id] = { tool: 'concept', prompt: `# Rhizome · concept lens\nEmbed each thing’s words and the concept “${p.seed}”, and rank by closeness.`, ranked: ranked.slice(0, 12).map((x) => ({ name: x.row.name, sim: x.sim })) };
    } else if (m.type === 'narrator') {
      const fs = ins.in?.kind === 'findings' ? ins.in.findings : sayRows(rowsIn(ins.in), { tip: null, group: true }, id);
      const said = narrate(fs, { imagination: Number(p.imagination ?? 0.2), audience: p.audience ?? 'board' });
      const sorted = fs.slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      traces[id] = { tool: 'narrator', ...said };
      out.out = { kind: 'findings', findings: said.sentences.map((st, i) => {
        const cited = st.cites.map((k) => sorted[k]).filter(Boolean);
        return { id: `${id}:${i}`, score: cited.length ? Math.max(...cited.map((f) => f.score ?? 0)) : 0, text: st.text, cites: st.cites, invented: !!st.invented,
          limits: !!st.limits, items: [...new Set(cited.flatMap((f) => f.items ?? []))], rows: cited.flatMap((f) => f.rows ?? []).slice(0, 12),
          trail: cited.length ? cited.slice(0, 3).map((f) => ({ kind: 'cite', ok: true, text: t('rhizome.auto.rack.restsOn', { slice: String(f.text).slice(0, 90), x: String(f.text).length > 90 ? '…' : '' }) })) : st.limits ? [{ kind: 'cite', ok: true, text: t('rhizome.rack.aLimitOfTheData') }] : [{ kind: 'cite', ok: false, text: t('rhizome.rack.restsOnNoFinding') }] };
      }) };
    } else if (m.type === 'verifier') {
      const fs = ins.in?.kind === 'findings' ? ins.in.findings : [];
      const checks = verify(fs, ctx);
      const ok = [], flag = [];
      fs.forEach((f, i) => {
        const c = checks[i];
        const trail = [...(f.trail ?? []), ...c.checked.map((tt) => ({ kind: 'filter', ok: true, text: tt })), ...c.problems.map((tt) => ({ kind: 'filter', ok: false, text: tt }))];
        (c.ok ? ok : flag).push({ ...f, trail });
      });
      traces[id] = { tool: 'verifier', checked: fs.length, flagged: flag.length };
      out = { ok: { kind: 'findings', findings: ok }, flag: { kind: 'findings', findings: flag } };
    } else if (m.type === 'critic') {
      const notes = critique({ ...patch, modules: patch.modules.filter((x) => !critics.has(x.id)) }, pre, MODULES);
      traces[id] = { tool: 'critic', notes };
      out.out = { kind: 'findings', findings: notes.map((x, i) => ({ id: `${id}:${i}`, score: x.score, text: x.text, items: [], rows: [], trail: x.module ? [{ kind: 'cite', ok: true, text: t('rhizome.auto.rack.aboutThe', { x: MODULES[patch.modules.find((y) => y.id === x.module)?.type]?.label ?? 'module' }) }] : [] })) };
    } else if (m.type === 'tutor') {
      const base = { ...patch, modules: patch.modules.filter((x) => !critics.has(x.id)) };
      const qs = tutor(base, pre, MODULES);
      traces[id] = { tool: 'tutor', questions: qs, prompt: promptForTool('tutor', 'Ask the learner questions about this patch instead of giving answers: predict, notice, why, what if. Keep the answers for when they ask.', qs.map((x) => x.text)) };
      out.out = { kind: 'findings', findings: qs.map((x, i) => ({ id: `${id}:${i}`, score: 0.5, text: x.text, items: [], rows: [], trail: x.answer ? [{ kind: 'cite', ok: true, text: t('rhizome.auto.rack.answer', { answer: x.answer }) }] : [] })) };
    } else if (m.type === 'muse') {
      const vs = museVariants({ ...patch, modules: patch.modules.filter((x) => !critics.has(x.id)) }, ctx);
      traces[id] = { tool: 'muse', variants: vs.map(({ label, why, count, before }) => ({ label, why, count, before })), prompt: promptForTool('muse', 'Suggest a few what-if variations of this patch that might show something new. The rack will run each one.', vs.map((v) => v.label)) };
      out.out = { kind: 'findings', findings: vs.map((v, i) => ({ id: `${id}:${i}`, score: 0.5, text: t('rhizome.auto.rack.whatIfInsteadOf', { label: v.label, count: v.count, before: v.before }), items: [], rows: [], trail: [{ kind: 'cite', ok: true, text: v.why }] })) };
    } else if (m.type === 'roundtable') {
      const fs = ins.in?.kind === 'findings' ? ins.in.findings : [];
      const said = roundtable(fs, p.seats);
      traces[id] = { tool: 'roundtable', said, prompt: promptForTool('round table', 'For each finding, ask the question each of these people would ask. Include someone who is not in the data at all.', fs.slice(0, 3).map((f) => f.text)) };
      out.out = { kind: 'findings', findings: said.map((x, i) => ({ id: `${id}:${i}`, score: fs[x.cites[0]]?.score ?? 0.5, text: x.text, items: fs[x.cites[0]]?.items ?? [], rows: fs[x.cites[0]]?.rows ?? [], seat: x.seat, trail: [{ kind: 'cite', ok: true, text: t('rhizome.auto.rack.about', { slice: String(fs[x.cites[0]]?.text ?? '').slice(0, 80) }) }] })) };
    } else if (m.type === 'guardrail') {
      const fs = ins.in?.kind === 'findings' ? ins.in.findings : [];
      const res = guard(fs, ctx, { audience: p.audience ?? 'team', approved: p.approved ?? [] });
      const pass = [], hold = [];
      fs.forEach((f, i) => {
        const r = res[i];
        const trail = [...(f.trail ?? []), ...r.reasons.map((tt) => ({ kind: 'filter', ok: r.approved, text: r.approved ? t('rhizome.auto.rack.aPersonApprovedIt', { tt }) : tt })), ...(r.hold ? r.suggest.map((tt) => ({ kind: 'cite', ok: true, text: t('rhizome.auto.rack.try', { tt }) })) : [])];
        (r.hold ? hold : pass).push({ ...f, trail, held: r.hold ? r.reasons : null });
      });
      traces[id] = { tool: 'guardrail', held: hold.length, passed: pass.length };
      out = { pass: { kind: 'findings', findings: pass }, hold: { kind: 'findings', findings: hold } };
    } else if (m.type === 'claude') {
      // The Claude engine (alpha 0.7, stage 6): the rack builds the prompt; a person sends it through the proxy
      // from the module's face, and the saved answer flows on as findings. Nothing is sent from here.
      const prompt = claudePrompt(p.q, ins.in);
      const lines = String(p.answer ?? '').split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 12);
      const stale = !!p.answer && p.basis !== hashOf(prompt);
      traces[id] = { tool: 'claude', prompt, items: itemsOf(ins.in).length, answered: !!p.answer, stale, at: p.at ?? '' };
      out.out = { kind: 'findings', findings: lines.map((text, i) => ({ id: `${id}:${i}`, score: 0.5, text, items: [], rows: [], ai: true,
        trail: [{ kind: 'cite', ok: !stale, text: t('rhizome.auto.rack.madeWithAiThroughDashis', { x: p.at ? ` ${t('rhizome.auto.rack.on', { slice: String(p.at).slice(0, 10) })}` : '', x2: stale ? '; the input has changed since, so ask again' : '' }) }] })) };
    } else if (m.type === 'weave') {
      // A weave (final AI stage 7): the findings in are its words; a person runs it from the face, and the answer flows on.
      const words = itemsOf(ins.in).map((tt, i) => `${i + 1}. ${tt}`).join('\n');
      const basis = hashOf(`${p.weave?.hash ?? ''}|${words}`);
      const lines = String(p.answer ?? '').split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 12);
      const stale = !!p.answer && p.basis !== basis;
      traces[id] = { tool: 'weave', words, basis, name: p.weave?.name ?? '', items: itemsOf(ins.in).length, answered: !!p.answer, stale, at: p.at ?? '' };
      out.out = { kind: 'findings', findings: lines.map((text, i) => ({ id: `${id}:${i}`, score: 0.5, text, items: [], rows: [], ai: true,
        trail: [{ kind: 'cite', ok: !stale, text: t('rhizome.auto.rack.madeWithAiThroughThe', { x: p.weave?.name ?? '', x2: p.at ? ` ${t('rhizome.auto.rack.on', { slice: String(p.at).slice(0, 10) })}` : '', x3: stale ? '; the input has changed since, so run it again' : '' }) }] })) };
    } else if (m.type === 'slot') out.out = empty(); // room for another engine later
    signals[id] = out;
  }
  return { signals, inputs, traces };
}

export const filterCond = (p) => ({ field: p.field, op: p.op, ...(p.pct && isNumeric(p.field) && !['yes', 'no'].includes(p.op) ? { pct: p.pct } : { value: p.value }) });
export const weighOf = (p) => ({ base: Number(p.base ?? 0.5), plus: p.field && Number(p.w) ? [{ field: p.field, w: Number(p.w), ...(['degree', 'betweenness'].includes(p.field) ? { scale: p.field } : { cap: p.cap ?? 10 }) }] : [] });

/** How a row got through the rack, in words: each filter it passed, then its weighing. */
export function trailOf(r) {
  const steps = (r._checks ?? []).map((c) => ({ kind: 'filter', ok: c.ok, text: t('rhizome.auto.rack.itHas', { x: FIELDS[c.field] ?? c.field, x2: OPS[c.op]?.label ?? c.op, x3: ['yes', 'no'].includes(c.op) ? '' : ` ${c.pct ? `${c.pct === 'p50' ? t('rhizome.auto.rack.theMedian') : t('rhizome.auto.rack.theThPercentile', { slice: c.pct.slice(1) })} (${fmt(c.want)})` : fmt(c.want)}`, fmt: fmt(c.got) }) }));
  for (const x of r._notes ?? []) steps.push(x);
  if (r._w && r._w.terms) steps.push({ kind: 'weigh', ok: true, text: `score ${r._w.score.toFixed(2)} = base ${r._w.base}${r._w.terms.map((tt) => ` ${t('rhizome.auto.rack.for', { toFixed: tt.part.toFixed(2), x: FIELDS[tt.field] ?? tt.field, fmt: fmt(tt.value) })}`).join('')}${r._w.themed ? ` ${t('rhizome.auto.rack.n006ForAChosen')}` : ''}` });
  return steps;
}
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : Array.isArray(v) ? v.join(', ') : v == null ? 'nothing' : String(v));

/** What goes into an engine, as numbered lines of text: findings as said, rows by name. */
const itemsOf = (s) => (!s ? [] : s.kind === 'findings' ? s.findings.map((f) => String(f.text ?? '')) : (s.rows ?? []).map((r) => String(r.name ?? r.label ?? r.id ?? ''))).filter(Boolean).slice(0, 40);
/** The Claude engine's prompt: the question and what came in, nothing else. */
export const claudePrompt = (q, s) => promptForTool('Claude engine', `${String(q ?? '').trim() || CLAUDE_QUESTION}\nAnswer in short lines, one point per line, and name the numbered item each point rests on. Say so when the material can't answer the question.`, itemsOf(s));
/** A short fingerprint of a prompt, so the engine knows when its saved answer no longer fits. */
export const hashOf = (tt) => { let x = 5381; for (const c of String(tt)) x = ((x << 5) + x + c.charCodeAt(0)) | 0; return (x >>> 0).toString(36); };
const promptForTool = (tool, task, items) => `# Rhizome · ${tool}\nYou are working inside Rhizome, a rules-based systems analysis tool for a nonprofit. Never invent names, ties or numbers.\n\n## task\n${task}\n\n## material\n${items.map((x, i) => `${i + 1}. ${x}`).join('\n')}`;

/**
 * The Muse's what-ifs: a few variations of a patch, each run on the facts.
 * Returns [{ label, why, count, before, apply(patch) }], at most four.
 */
export function museVariants(patch, ctx) {
  const plain = { ...patch, modules: patch.modules.filter((m) => !MODULES[m.type]?.neuro), cables: patch.cables.filter((c) => [c.from.m, c.to.m].every((x) => patch.modules.some((m) => m.id === x && !MODULES[m.type]?.neuro))) };
  const finalCount = (p) => {
    const run = runPatch(p, ctx);
    const says = p.modules.filter((m) => m.type === 'say');
    if (says.length) return says.reduce((n, m) => n + (run.signals[m.id]?.out?.findings?.length ?? 0), 0);
    return Object.values(run.signals).reduce((n, s) => Math.max(n, ...Object.values(s).map((x) => (x?.kind === 'rows' ? x.rows.length : 0))), 0);
  };
  const before = finalCount(plain);
  const unit = plain.modules.some((m) => m.type === 'say') ? 'finding' : 'row';
  const say = (k) => `${k} ${unit}${k === 1 ? '' : 's'}`;
  const ideas = [];
  const filters = plain.modules.filter((m) => m.type === 'filter');
  const flip = { lte: 'gte', gte: 'lte', lt: 'gt', gt: 'lt', eq: 'ne', ne: 'eq', yes: 'no', no: 'yes' };
  if (filters[0]) ideas.push({ label: t('rhizome.rack.youLookedAtTheOther'), why: t('rhizome.auto.rack.flipTheFirstFilterTo', { x: FIELDS[filters[0].params.field] ?? filters[0].params.field }), change: (p) => { const f = p.modules.find((m) => m.id === filters[0].id); f.params.op = flip[f.params.op] ?? f.params.op; } });
  const pf = filters.find((m) => m.params.pct && m.params.pct !== 'p50');
  if (pf) ideas.push({ label: t('rhizome.rack.youLoosenedItToThe'), why: t('rhizome.auto.rack.aGentlerCutOffSee'), change: (p) => { p.modules.find((m) => m.id === pf.id).params.pct = 'p50'; } });
  const gate = plain.modules.find((m) => m.type === 'gate');
  if (gate) ideas.push({ label: t('rhizome.auto.rack.theGateSaid', { x: gate.params.mode === 'or' ? 'AND' : 'OR' }), why: t('rhizome.auto.rack.changeHowTheTwoStreams'), change: (p) => { const g = p.modules.find((m) => m.id === gate.id); g.params.mode = g.params.mode === 'or' ? 'and' : 'or'; } });
  const src = plain.modules.find((m) => m.type === 'facts' || m.type === 'measure');
  const firstCable = src && plain.cables.find((c) => c.from.m === src.id);
  if (firstCable) ideas.push({ label: t('rhizome.rack.youLookedOneStepOut'), why: t('rhizome.auto.rack.putNeighboursRingAfterThe'), change: (p) => {
    const c = p.cables.find((x) => x.id === firstCable.id);
    const nb = addModule(p, 'neighbours', { hops: 1 });
    const to = { ...c.to };
    p.cables = p.cables.filter((x) => x.id !== c.id);
    connect(p, { m: src.id, port: 'out' }, { m: nb.id, port: 'in' });
    connect(p, { m: nb.id, port: 'ring' }, to);
  } });
  const w = plain.modules.find((m) => m.type === 'weigh');
  if (w) ideas.push({ label: t('rhizome.auto.rack.youRankedBy', { x: w.params.field === 'betweenness' ? 'links' : 'betweenness' }), why: t('rhizome.auto.rack.aRankingIsAChoice'), change: (p) => { const x = p.modules.find((m) => m.id === w.id); x.params.field = x.params.field === 'betweenness' ? 'degree' : 'betweenness'; x.params.w = Number(x.params.w) || 0.4; } });
  return ideas.slice(0, 4).map((idea) => {
    const v = structuredClone(plain);
    idea.change(v);
    const count = finalCount(v);
    return { label: idea.label, why: idea.why, before: say(before), count: say(count),
      apply: (target) => { idea.change(target); return target; } };
  });
}

/** A Translator's proposal as a patch of its own (modules laid out in order, cables between them). */
export function specToPatch(spec, name = t('rhizome.auto.rack.translated')) {
  const sub = blankPatch(name);
  const made = spec.modules.map((x) => addModule(sub, x.type, x.params));
  for (const [a, pa, b, pb] of spec.cables) connect(sub, { m: made[a].id, port: pa }, { m: made[b].id, port: pb });
  return sub;
}

/** Unfold a Translator: its proposed modules go into the patch, cabled up, with a Scope on the end. */
export function unfoldTranslator(patch, id, ctx = null) {
  const tt = patch.modules.find((m) => m.id === id && m.type === 'translator');
  if (!tt) return null;
  const spec = translate(tt.params.q, ctx);
  const made = spec.modules.map((x) => addModule(patch, x.type, x.params));
  for (const [a, pa, b, pb] of spec.cables) connect(patch, { m: made[a].id, port: pa }, { m: made[b].id, port: pb });
  const scope = addModule(patch, 'scope');
  connect(patch, { m: made[made.length - 1].id, port: 'out' }, { m: scope.id, port: 'in' });
  return made;
}

function sayRows(rows, p, mid) {
  const tip = tipById[p.tip];
  if (!rows.length) return [];
  const scored = rows.map((r) => ({ r, score: r._w?.score ?? 0.5 }));
  if (p.group) {
    const names = rows.slice(0, 3).map((r) => r.name);
    const items = rows.length > 3 ? t('rhizome.auto.neuro.andMore', { join: names.join(', '), x: rows.length - 3 }) : names.join(', ');
    return [{ id: `${mid}:all`, score: Math.max(...scored.map((x) => x.score)), text: fillTip(tip?.text ?? t('rhizome.auto.rack.aFinding'), { count: rows.length, items, map: rows[0].map, name: rows[0].name }), items: [...new Set(rows.flatMap((r) => r.items ?? []))], rows: rows.map((r) => ({ id: r.id, name: r.name })), tip: p.tip, trail: trailOf(rows[0]) }];
  }
  return scored.map(({ r, score }) => ({ id: `${mid}:${r.id}`, score, text: fillTip(tip?.text ?? t('rhizome.auto.rack.aFinding'), { ...r, label: r.label ?? r.name, count: 1, items: r.name }), items: r.items ?? [], rows: [{ id: r.id, name: r.name }], tip: p.tip, trail: trailOf(r) }))
    .sort((a, b) => b.score - a.score);
}

/* ------------------------------------------------ rules and patches */

/** Open a rule in the rack: source → a filter per condition → weigh → say → scope. */
export function ruleToPatch(rule) {
  const patch = blankPatch(rule.name);
  patch.from = rule.id;
  const src = rule.from.list ? addModule(patch, 'measure', { list: rule.from.list }) : addModule(patch, 'facts', { type: rule.from.type });
  let last = { m: src.id, port: 'out' };
  for (const c of rule.when) {
    const f = addModule(patch, 'filter', { field: c.field, op: c.op, pct: c.pct ?? null, value: c.value ?? null });
    connect(patch, last, { m: f.id, port: 'in' });
    last = { m: f.id, port: 'pass' };
  }
  const tt = rule.weigh.plus?.[0];
  const w = addModule(patch, 'weigh', { base: rule.weigh.base, field: tt?.field ?? null, w: tt?.w ?? 0, cap: tt?.cap, theme: rule.theme });
  connect(patch, last, { m: w.id, port: 'in' });
  const meter = addModule(patch, 'meter');
  connect(patch, { m: w.id, port: 'out' }, { m: meter.id, port: 'in' });
  const say = addModule(patch, 'say', { tip: rule.say, group: !!rule.group });
  connect(patch, { m: meter.id, port: 'thru' }, { m: say.id, port: 'in' });
  const scope = addModule(patch, 'scope');
  connect(patch, { m: say.id, port: 'out' }, { m: scope.id, port: 'in' });
  return patch;
}

/**
 * Turn a patch into a rule, if it is a straight chain into a Say module:
 * { rule } or { problem } saying why not.
 */
export function patchToRule(patch, { id = null } = {}) {
  const say = patch.modules.find((m) => m.type === 'say');
  if (!say) return { problem: t('rhizome.auto.rack.addASayModuleA') };
  const byId = Object.fromEntries(patch.modules.map((m) => [m.id, m]));
  const feed = (mid, port) => patch.cables.find((c) => c.to.m === mid && c.to.port === port);
  const when = [];
  let weighP = null;
  let cur = feed(say.id, 'in');
  let source = null;
  for (let guard = 0; cur && guard < 50; guard++) {
    const m = byId[cur.from.m];
    if (m.type === 'facts' || m.type === 'measure') { source = m; break; }
    if (m.type === 'filter') { if (cur.from.port !== 'pass') return { problem: t('rhizome.auto.rack.aRuleOnlyFollowsA') }; when.unshift(filterCond(m.params)); cur = feed(m.id, 'in'); }
    else if (m.type === 'weigh') { weighP = m.params; cur = feed(m.id, 'in'); }
    else if (m.type === 'meter' || m.type === 'spectrum') cur = feed(m.id, 'in');
    else if (m.type === 'patchbay') cur = feed(m.id, cur.from.port);
    else return { problem: t('rhizome.auto.rack.aCantBePartOf', { label: MODULES[m.type].label }) };
  }
  if (!source) return { problem: t('rhizome.auto.rack.cableAFactsOrMeasure') };
  const tip = tipById[say.params.tip];
  const from = source.type === 'facts' ? { type: source.params.type } : { list: source.params.list };
  const rule = {
    id: id ?? `own-${patch.id.replace(/^patch-/, '')}`, name: patch.name || 'My rule', theme: weighP?.theme ?? tip?.theme ?? 'network',
    source: from.list ? LIST_SOURCE[from.list] ?? 'mapper' : TYPE_SOURCE[from.type] ?? 'mapper',
    from, when, weigh: weighOf(weighP ?? { base: 0.5 }), say: say.params.tip, show: 'list', own: true,
    ...(say.params.group ? { group: true } : {}),
  };
  return { rule };
}

/** A patch to start from: community voices on the edge, through a meter, into words, onto a screen, and on to the engines. */
export function starterPatch() {
  const p = ruleToPatch(ruleById['community-thin'] ?? Object.values(ruleById)[0]);
  p.name = t('rhizome.auto.rack.myFirstPatch');
  delete p.from;
  addModule(p, 'patchbay');
  // The engines, waiting in rack B: the visualiser watches the weighed rows, Claude hears the findings.
  const weighM = p.modules.find((m) => m.type === 'weigh');
  const sayM = p.modules.find((m) => m.type === 'say');
  // A pen plotter beside the scope, drawing everything the source finds and the ties between them.
  const src = p.modules.find((m) => m.type === 'facts' || m.type === 'measure');
  const plot = addModule(p, 'plotter');
  if (src) connect(p, { m: src.id, port: 'out' }, { m: plot.id, port: 'in' });
  const vis = addModule(p, 'visualiser');
  const cl = addModule(p, 'claude');
  if (weighM) connect(p, { m: weighM.id, port: 'out' }, { m: vis.id, port: 'in' });
  if (sayM) connect(p, { m: sayM.id, port: 'out' }, { m: cl.id, port: 'in' });
  return p;
}

/** What a module's params say, in words (the rack's paper label, and tests). */
export function describeModule(m) {
  const p = m.params ?? {};
  if (m.type === 'facts') return t('rhizome.auto.rack.every', { x: ENTITY_TYPES[p.type]?.label.toLowerCase() ?? p.type });
  if (m.type === 'measure') return p.list;
  if (m.type === 'filter') return `${FIELDS[p.field] ?? p.field} ${OPS[p.op]?.label ?? p.op}${['yes', 'no'].includes(p.op) ? '' : p.pct && isNumeric(p.field) ? ` ${t('rhizome.auto.main.your', { pct: p.pct })}` : ` ${p.value ?? ''}`}`.trim();
  if (m.type === 'weigh') return `${p.base} + ${p.w} × ${FIELDS[p.field] ?? p.field ?? 'nothing'}`;
  if (m.type === 'gate') return p.mode.toUpperCase();
  if (m.type === 'say') return `${p.tip}${p.group ? ', grouped' : ''}`;
  if (m.type === 'neighbours') return t('rhizome.auto.rack.out', { x: p.hops ?? 1, x2: Number(p.hops ?? 1) === 1 ? 'hop' : 'hops' });
  if (m.type === 'spectrum') return t('rhizome.auto.rack.spreadOf', { x: FIELDS[p.field] ?? p.field });
  if (m.type === 'visualiser') return `“${p.q || DEFAULT_QUESTION}”`;
  return MODULES[m.type]?.label ?? m.type;
}

export { SOURCES };
