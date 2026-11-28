/**
 * The command box, asked about the network: answers from Rhizome's fact
 * layer and the Lab's graph methods (src/rhizome/labAlgo.js). Every person,
 * actor, plan item, asset and place the person can see is one graph; these
 * intents walk it.
 *
 *   how is A connected to B     the shortest chain of ties between two things
 *   who knows A                 A's ties, by kind, drawn as a small ring
 *   who bridges groups          brokers (Burt's structural holes)
 *   how does our network split  communities (Leiden-style)
 *   who should A meet           likely missing ties (Adamic–Adar)
 *   what's missing              shape checks
 *
 * They are `extra` intents for answer() in src/platform/intents.js, each with
 * its own run(ctx, args); ctx.facts is the fact layer, built once.
 */
import { searchEntities, typeLabel } from './facts.js';
import { graphOf } from './rackGraph.js';
import { labMeasures, predictTies, checkShapes } from './labAlgo.js';
import { runCommand, PATCH_PACKS } from './labConsole.js';
import { runPatch, starterPatch } from './rack.js';
import { measureFacts } from './measures.js';
import { linkTo } from '../plugins.js';

const clean = (s) => String(s ?? '').replace(/[?!.]+$/, '').replace(/^(the|our|a|an)\s+/i, '').trim();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const factHref = (id) => linkTo('rhizome', `#facts/${encodeURIComponent(id)}`);
const ICON = { person: 'person', actor: 'actor', map: 'sec-mapper', asset: 'file', place: 'pin', task: 'checklist', objective: 'target', goal: 'target', plan: 'sec-strategy', workplan: 'sec-strategy' };
/** One row per name: the same actor drawn on two maps is one actor here. */
const byName = (facts, ids, not = []) => { const seen = new Set(not.map((x) => x.toLowerCase())); return ids.filter((id) => { const k = (facts.entities[id]?.name ?? id).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
const MEETS = new Set(['person', 'actor', 'group']);

/** A map ties every actor on it, so it is a hub of nothing: kept out of chains and rings. */
const hubOnly = (facts) => (id) => facts.entities[id]?.type === 'map';
const item = (facts, id, sub) => { const e = facts.entities[id]; return { label: e?.name ?? id, sub: sub ?? typeLabel(e?.type), href: factHref(id), icon: ICON[e?.type] ?? 'sec-rhizome' }; };

/** The thing a name means: people and actors first, then anything else by name. */
export function resolve(facts, text) {
  const q = clean(text);
  if (!q) return null;
  let hits = searchEntities(facts, q, { limit: 20 });
  if (!hits.length) {
    // Not the whole phrase: the things that hold the most of its words.
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !['and', 'the', 'our', 'for'].includes(w));
    const scored = Object.values(facts.entities).map((e) => [e, words.filter((w) => e.name.toLowerCase().includes(w.replace(/s$/, ''))).length]).filter(([, n]) => n > 0);
    const best = Math.max(0, ...scored.map(([, n]) => n));
    hits = best >= Math.ceil(words.length / 2) ? scored.filter(([, n]) => n === best).map(([e]) => e) : [];
  }
  const rank = (e) => (['person', 'actor', 'place'].includes(e.type) ? 0 : ['map', 'objective', 'goal', 'plan'].includes(e.type) ? 1 : 2);
  const g = graphOf(facts);
  return hits.sort((a, b) => {
    const exact = (e) => (e.name.toLowerCase() === q.toLowerCase() ? 0 : 1);
    return exact(a) - exact(b) || rank(a) - rank(b) || (g.get(b.id)?.size ?? 0) - (g.get(a.id)?.size ?? 0);
  })[0] ?? null;
}

/**
 * Shortest chain of ties from a to b (breadth first): [ids] or null. `skip(id)` keeps an id out of the middle of a chain.
 * @param {Map<string, Set<string>>} g
 * @param {string} a
 * @param {string} b
 * @param {{ max?: number, skip?: (id: string) => boolean }} [opts]
 */
export function pathBetween(g, a, b, { max = 8, skip = (_id) => false } = {}) {
  if (a === b) return [a];
  const prev = new Map([[a, null]]);
  let frontier = [a];
  for (let d = 0; d < max && frontier.length; d++) {
    const next = [];
    for (const x of frontier) for (const y of [...(g.get(x) ?? [])].sort()) {
      if (prev.has(y)) continue;
      prev.set(y, x);
      if (y === b) { const out = [b]; let p = x; while (p != null) { out.unshift(p); p = prev.get(p); } return out; }
      if (!skip(y)) next.push(y);
    }
    frontier = next;
  }
  return null;
}

/** The words on the tie between two things, if the facts have one. */
const relWord = (facts, a, b) => {
  const r = facts.relations.find((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
  return r ? String(r.label || r.rel || '').replace(/[-_]/g, ' ') : '';
};

const notFound = (text) => [{ type: 'text', title: 'Not in the network', text: `Nothing called “${clean(text)}” is in your network yet. Rhizome builds it from your maps, plan, people, assets and places.` }];

function connect(ctx, { a, b }) {
  const { facts } = ctx;
  const A = resolve(facts, a), B = resolve(facts, b);
  if (!A) return notFound(a);
  if (!B) return notFound(b);
  const path = pathBetween(graphOf(facts), A.id, B.id, { skip: hubOnly(facts) });
  if (!path) return [{ type: 'text', title: 'No chain of ties', text: `${A.name} and ${B.name} aren’t connected in your network, not even through others. That gap may be worth closing.` }];
  return [{ type: 'path', wide: true, title: path.length === 2 ? `${A.name} and ${B.name} are tied directly` : `${A.name} reaches ${B.name} in ${plural(path.length - 1, 'step')}`,
    steps: path.map((id, i) => ({ ...item(facts, id), rel: i ? relWord(facts, path[i - 1], id) : '' })),
    note: 'The shortest chain of ties, across every plugin Rhizome reads.' }];
}

function neighbours(ctx, { a }) {
  const { facts } = ctx;
  const A = resolve(facts, a);
  if (!A) return notFound(a);
  const g = graphOf(facts);
  const nb = byName(facts, [...(g.get(A.id) ?? [])].filter((id) => !hubOnly(facts)(id)).sort((x, y) => (g.get(y)?.size ?? 0) - (g.get(x)?.size ?? 0)), [A.name]);
  if (!nb.length) return [{ type: 'text', title: A.name, text: `${A.name} has no ties yet.`, href: factHref(A.id) }];
  const by = new Map();
  for (const id of nb) { const t = facts.entities[id]?.type ?? 'other'; by.set(t, [...(by.get(t) ?? []), id]); }
  const two = new Set();
  for (const id of nb) for (const x of g.get(id) ?? []) if (x !== A.id && !g.get(A.id).has(x) && !hubOnly(facts)(x)) two.add(x);
  return [
    { type: 'ego', title: `${A.name}: ${plural(nb.length, 'tie')}`, center: item(facts, A.id), ring: nb.sort((x, y) => (g.get(y)?.size ?? 0) - (g.get(x)?.size ?? 0)).slice(0, 18).map((id) => item(facts, id)), note: two.size ? `${plural(two.size, 'more thing')} two steps away.` : null, href: factHref(A.id) },
    { type: 'list', title: 'By kind', items: [...by.entries()].sort((x, y) => y[1].length - x[1].length).flatMap(([t, ids]) => ids.slice(0, 4).map((id) => item(facts, id, `${typeLabel(t)}${relWord(facts, A.id, id) ? ` · ${relWord(facts, A.id, id)}` : ''}`))).slice(0, 10) },
  ];
}

function bridges(ctx) {
  const { facts } = ctx;
  const g = graphOf(facts);
  const lab = labMeasures(g);
  const top = [...lab.brokers.entries()].filter(([id, b]) => b.ties >= 2 && facts.entities[id] && ['person', 'actor'].includes(facts.entities[id].type)).sort((x, y) => y[1].broker - x[1].broker || y[1].ties - x[1].ties).slice(0, 8);
  if (!top.length) return [{ type: 'text', title: 'No brokers yet', text: 'Brokers show once people and actors have a few ties each.' }];
  return [{ type: 'list', title: 'Who bridges groups', items: top.map(([id, b]) => item(facts, id, `${typeLabel(facts.entities[id].type)} · broker ${b.broker.toFixed(2)} · ${plural(Math.round(b.effective), 'contact')} who don’t know each other`)),
    more: { href: linkTo('rhizome', '#lab/brokers'), label: 'In the Lab →' }, note: 'Broker = 1 − Burt’s constraint. High means their contacts would not otherwise meet: valuable, and a risk if they leave.' }];
}

function split(ctx) {
  const { facts } = ctx;
  const g = graphOf(facts);
  const lab = labMeasures(g);
  const groups = lab.communities.filter((c) => c.ids.length > 1);
  if (!groups.length) return [{ type: 'text', title: 'No communities yet', text: 'Communities show once there are enough ties to split.' }];
  const lead = (c) => [...c.ids].sort((a, b) => (g.get(b)?.size ?? 0) - (g.get(a)?.size ?? 0))[0];
  return [{ type: 'list', title: `${plural(groups.length, 'community', 'communities')} · modularity ${lab.q.toFixed(2)}${lab.q >= 0.3 ? ', a clear split' : lab.q > 0.1 ? ', a loose split' : ', barely split'}`,
    items: groups.slice(0, 8).map((c) => ({ ...item(facts, lead(c)), sub: `${plural(c.ids.length, 'member')}: ${c.ids.filter((x) => x !== lead(c)).slice(0, 4).map((x) => facts.entities[x]?.name).join(', ')}${c.ids.length > 5 ? '…' : ''}` })),
    more: { href: linkTo('rhizome', '#lab/communities'), label: 'In the Lab →' }, note: 'Named after their most tied-in member. Leiden-style: every community holds together on its own ties.' }];
}

function meet(ctx, { a }) {
  const { facts } = ctx;
  const g = graphOf(facts);
  const A = a ? resolve(facts, a) : null;
  if (a && !A) return notFound(a);
  const hub = hubOnly(facts);
  // Sharing a map is not sharing a contact: count only real go-betweens.
  const pairs = predictTies(g, { limit: 200, among: A ? [A.id] : null })
    .filter((p) => MEETS.has(facts.entities[p.a]?.type) && MEETS.has(facts.entities[p.b]?.type) && facts.entities[p.a].name !== facts.entities[p.b].name)
    .map((p) => ({ ...p, via: byName(facts, p.via.filter((x) => !hub(x))) })).filter((p) => p.via.length)
    .sort((x, y) => y.via.length - x.via.length);
  const seen = new Set();
  const top = pairs.filter((p) => { const k = [facts.entities[p.a].name, facts.entities[p.b].name].sort().join('|'); if (seen.has(k) || (A && [facts.entities[p.a].name, facts.entities[p.b].name].filter((n) => n === A.name).length !== 1)) return false; seen.add(k); return true; }).slice(0, 8);
  if (!top.length) return [{ type: 'text', title: 'No introductions to suggest', text: A ? `Everyone two steps from ${A.name} is already tied to them.` : 'Everything two steps apart is already tied.' }];
  return [{ type: 'list', title: A ? `Who ${A.name} might meet` : 'Ties worth making',
    items: top.map((p) => { const mine = A && facts.entities[p.a].name === A.name; const other = A ? (mine ? p.b : p.a) : p.b; const first = A ? (mine ? p.a : p.b) : p.a; return { ...item(facts, other), label: A ? facts.entities[other].name : `${facts.entities[first].name} and ${facts.entities[other].name}`, sub: `Share ${plural(p.via.length, 'contact')}: ${p.via.slice(0, 3).map((x) => facts.entities[x]?.name).join(', ')}` }; }),
    more: { href: linkTo('rhizome', '#lab/ties'), label: 'In the Lab →' }, note: 'Adamic–Adar: pairs who share contacts, weighted toward contacts with few ties.' }];
}

function gaps(ctx) {
  const { facts } = ctx;
  const res = checkShapes(facts, graphOf(facts));
  return [{ type: 'list', title: 'What’s missing', items: res.map((r) => ({ label: r.shape.label, sub: r.failing.length ? `${r.failing.length} of ${r.checked} don’t: ${r.failing.slice(0, 3).map((x) => facts.entities[x]?.name).join(', ')}${r.failing.length > 3 ? '…' : ''}` : `All ${r.checked} do`, href: linkTo('rhizome', '#lab/shapes'), icon: r.failing.length ? 'alert' : 'check', late: r.failing.length > 0 })) }];
}

/** Intents for the command box. Their plugin is Rhizome: off for you, they don't run. */
export const GRAPH_INTENTS = [
  { id: 'connect', label: 'How they connect', plugin: 'rhizome', icon: 'connect', run: connect,
    test: (q) => { const m = q.match(/^how (?:is|are|do|does) (.+?) (?:connected|linked|tied|related|connect|link) (?:to|with) (.+)$/) ?? q.match(/^(?:path|route|chain|link|connection) (?:from|between) (.+?) (?:to|and) (.+)$/) ?? q.match(/^(?:who|what) connects (.+?) (?:and|to|with) (.+)$/); return m ? { a: m[1], b: m[2] } : null; } },
  { id: 'meet', label: 'Introductions', plugin: 'rhizome', icon: 'people', run: meet,
    test: (q) => { const m = q.match(/^who should (.+?) (?:meet|know|talk to|be introduced to)$/); if (m) return { a: /^(we|i|us)$/.test(m[1]) ? '' : m[1] }; return /\b(introductions?|ties worth making|missing ties|who should we introduce)\b/.test(q) ? { a: '' } : null; } },
  { id: 'neighbours', label: 'Ties', plugin: 'rhizome', icon: 'sec-rhizome', run: neighbours,
    test: (q) => { const m = q.match(/^(?:who (?:knows|works with|is tied to|is connected to|is linked to)|neighbou?rs of|ties of|connections of|who'?s near|around) (.+)$/); return m ? { a: m[1] } : null; } },
  { id: 'bridges', label: 'Brokers', plugin: 'rhizome', icon: 'flow', run: bridges,
    test: (q) => (/\b(brokers?|who bridges|bridgers?|structural holes?|gatekeepers?|holds? (?:it|us|things) together)\b/.test(q) ? {} : null) },
  { id: 'split', label: 'Communities', plugin: 'rhizome', icon: 'collection', run: split,
    test: (q) => (/\b(clusters?|cliques?|how (?:does|do) (?:it|we|our network|the network) split|communities in (?:our|the) network|network communities|groups in (?:our|the) network)\b|^communities$/.test(q) ? {} : null) },
  { id: 'gaps', label: 'Gaps', plugin: 'rhizome', icon: 'alert', run: gaps,
    test: (q) => (/^(gaps|what'?s missing|what is missing|shape checks?|shapes)$/.test(q) ? {} : null) },
];

export const GRAPH_EXAMPLES = [
  { q: '> people | weigh broker | top 5 | say', plugin: 'rhizome' },
  { q: 'Who bridges groups?', plugin: 'rhizome' },
  { q: 'How does our network split?', plugin: 'rhizome' },
];

/* ------------------------------------------------- the Lab, from the box */

/**
 * Lab commands from the command box. A question that starts with ">" is a
 * Lab console command (src/rhizome/labConsole.js), run read-only on the same
 * facts; ">" alone lists the org's saved patches and the rack's patches.
 * "run <name>" runs a saved Lab patch or a rack patch by name.
 */
export function labResultCards(res, facts, cmd) {
  const open = { href: linkTo('rhizome', `#lab/console?run=${encodeURIComponent(cmd)}`), label: 'Open in the Lab →' };
  if (res.error) return [{ type: 'text', title: 'The Lab didn’t understand', text: res.error, more: { href: linkTo('rhizome', '#lab/console'), label: 'Console help →' }, tone: 'error' }];
  const said = res.said ? [{ type: 'text', title: 'In a sentence', text: res.said }] : [];
  if (res.kind === 'rows') {
    const cols = res.cols ?? ['name', 'type', 'ties'];
    return [...said, { type: 'table', wide: true, title: `${plural(res.rows.length, 'row')}${res.sorted ? `, by ${res.sorted}` : ''}`, cols,
      rows: res.rows.slice(0, 15).map((r) => ({ href: factHref(r.id), cells: cols.map((c) => (c === 'type' ? typeLabel(r[c]) : r[c] ?? '')) })), more: open, note: res.rows.length > 15 ? `The first 15 of ${res.rows.length}.` : null }];
  }
  if (res.kind === 'pairs') return [...said, { type: 'list', title: plural(res.pairs.length, 'likely missing tie'), items: res.pairs.map((p) => ({ label: `${facts.entities[p.a]?.name} and ${facts.entities[p.b]?.name}`, sub: `Share ${plural(p.via.length, 'contact')}`, href: factHref(p.a), icon: 'connect' })), more: open }];
  if (res.kind === 'groups') return [...said, { type: 'list', title: plural(res.groups.length, 'community', 'communities'), items: res.groups.map((c) => ({ label: facts.entities[c.ids[0]]?.name ?? c.label, sub: `${plural(c.ids.length, 'member')}`, href: factHref(c.ids[0]), icon: 'collection' })), more: open }];
  if (res.kind === 'shapes') return [...said, { type: 'list', title: 'Shape checks', items: res.results.map((r) => ({ label: r.shape.label, sub: r.failing.length ? `${r.failing.length} of ${r.checked} don’t` : `All ${r.checked} do`, icon: r.failing.length ? 'alert' : 'check', late: r.failing.length > 0, href: linkTo('rhizome', '#lab/shapes') })), more: open }];
  return [{ type: 'text', title: 'Result', text: res.text ?? '', more: open }];
}

/** The org's patches, the starter packs it hasn't installed, and the rack's patches. */
export function patchList(doc) {
  const own = Object.values(doc?.labPatches ?? {});
  const have = new Set(own.map((p) => p.cmd));
  const packs = PATCH_PACKS.flatMap((pk) => pk.patches.filter((p) => !have.has(p.cmd)).map((p) => ({ ...p, pack: pk.name })));
  return {
    lab: [...own.map((p) => ({ ...p, pack: null })), ...packs],
    // No patches yet: the rack's own first patch, as the rack would open it.
    rack: (() => { const own = Object.values(doc?.patches ?? {}).filter((p) => p.modules?.some((m) => m.type === 'say')); return own.length ? own : [{ ...starterPatch(), builtIn: true }]; })(),
  };
}

const rackHref = (p) => linkTo('rhizome', p.builtIn ? '#rack' : `#rack/${p.id}`);
function rackFindings(ctx, patch) {
  ctx.measures ??= measureFacts(ctx.facts, { today: ctx.today });
  const rctx = { facts: ctx.facts, measures: ctx.measures, calibration: ctx.rhizome?.calibration ?? ctx.measures.calibration, profile: ctx.rhizome?.profile, plugins: new Set((ctx.plugins ?? []).map((p) => p.id ?? p)), customRules: ctx.rhizome?.ownRules ?? {}, custom: {} };
  const { signals } = runPatch(patch, rctx);
  const findings = patch.modules.filter((m) => m.type === 'say').flatMap((m) => Object.values(signals[m.id] ?? {}).flatMap((s) => (s?.kind === 'findings' ? s.findings : [])));
  return [{ type: 'list', title: `${patch.name}: ${plural(findings.length, 'finding')}`, items: findings.slice(0, 10).map((f) => ({ label: f.text, sub: (f.rows ?? []).slice(0, 3).map((r) => r.name).join(', '), href: f.rows?.[0] ? factHref(f.rows[0].id) : rackHref(patch), icon: 'connect' })),
    more: { href: rackHref(patch), label: 'Open in the rack →' }, note: findings.length ? 'Run live from the rack patch, on the facts you can see.' : 'This patch says nothing on today’s facts.' }];
}

function lab(ctx, { cmd, name }) {
  const { lab: labP, rack } = patchList(ctx.rhizome);
  const fold2 = (s) => String(s ?? '').toLowerCase().trim();
  if (name != null) {
    const want = fold2(name);
    const lp = labP.find((p) => fold2(p.name) === want) ?? labP.find((p) => fold2(p.name).includes(want));
    const rp = rack.find((p) => fold2(p.name) === want) ?? rack.find((p) => fold2(p.name).includes(want));
    if (rp && (!lp || fold2(rp.name) === want)) return rackFindings(ctx, rp);
    if (lp) return [{ type: 'text', title: lp.name, text: lp.note || lp.cmd, code: lp.cmd }, ...labResultCards(runCommand(lp.cmd, { facts: ctx.facts, g: graphOf(ctx.facts) }), ctx.facts, lp.cmd)];
    return [{ type: 'text', title: 'No patch by that name', text: `No Lab or rack patch is called “${name}”. Type > to see them.` }];
  }
  if (!cmd) {
    return [
      { type: 'list', title: 'Lab patches', items: labP.slice(0, 10).map((p) => ({ label: p.name, sub: p.cmd, icon: 'code', run: `> ${p.cmd}`, href: linkTo('rhizome', `#lab/console?run=${encodeURIComponent(p.cmd)}`) })), note: 'Pick one to run it here. Saved patches first, then the starter packs.' },
      rack.length ? { type: 'list', title: 'Rack patches', items: rack.slice(0, 8).map((p) => ({ label: p.name, sub: `${plural(p.modules.length, 'module')}${p.builtIn ? ' · the rack’s starter patch' : ''}`, icon: 'connect', run: `run ${p.name}`, href: rackHref(p) })) } : null,
      { type: 'text', title: 'Write your own', text: 'Start from all, people, actors or communities, then add stages with |: where ties < 2, weigh broker, top 5, predict 10, say.', more: { href: linkTo('rhizome', '#lab/console'), label: 'The console →' } },
    ].filter(Boolean);
  }
  return labResultCards(runCommand(cmd, { facts: ctx.facts, g: graphOf(ctx.facts) }), ctx.facts, cmd);
}

export const LAB_INTENTS = [
  { id: 'lab', label: 'Lab console', plugin: 'rhizome', icon: 'code', run: lab,
    test: (f, raw = f) => { const t = String(raw).trim(); if (t.startsWith('>')) return { cmd: t.slice(1).trim() }; const m = t.match(/^run\s+(?:patch\s+)?(.+)$/i); return m ? { name: m[1].replace(/^["“]|["”]$/g, '') } : null; } },
];
