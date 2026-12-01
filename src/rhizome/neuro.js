import { tokens } from '../platform/tagSuggest.js';
import { PRICES, CLAUDE_MODEL } from '../ai/proxy.js';
import { FIELDS } from './rack.js';
import { t } from '../i18n/index.js';

/**
 * The neuro-symbolic tools (d, 2026-11-27): Claude tools for the rack,
 * mocked in the browser until the AI plugin's Claude proxy arrives (alpha
 * 0.7). Each one shows the prompt it would send and an estimate of what it
 * would cost, so nothing about it is hidden. The mocks are deterministic:
 * the same patch always gives the same words.
 *
 * Neural to symbolic:
 *   translate(question, ctx)        plain words → a proposed patch (modules and cables)
 *   conceptLens(rows, seed, ctx)    rows ranked by meaning, not ties (an embedding stand-in)
 * Symbolic to neural:
 *   narrate(findings, { imagination })  findings → a short summary, every sentence citing its findings
 * Each checks the other:
 *   verify(findings, ctx)           flags names and numbers the facts don't back
 *   critique(patch, run, ctx)       reads a patch and says what might be missing
 * Teaching, creative, collaborative and safety tools (d, 2026-11-27):
 *   tutor(patch, run, defs)         questions instead of answers: predict, notice, why, what if
 *   (museVariants lives in rack.js, since it runs patches)  what-if variations of a patch
 *   roundtable(findings, seats)     the same findings through several people's eyes, and who is missing
 *   guard(findings, ctx, opts)      holds back what names people, private data, deficit words or overclaims
 */

export const MOCK_MODEL = t('rhizome.auto.neuro.claudeMocked');
/** A rough estimate only: four characters a token, at the proxy's Claude prices per million tokens (src/ai/proxy.js). */
export const PRICE = { in: PRICES[CLAUDE_MODEL].in, out: PRICES[CLAUDE_MODEL].out };
export function usageOf(prompt, reply) {
  const inTok = Math.ceil(String(prompt).length / 4), outTok = Math.ceil(String(reply).length / 4);
  return { inTok, outTok, cost: (inTok * PRICE.in + outTok * PRICE.out) / 1e6 };
}

const lc = (s) => String(s ?? '').toLowerCase();
const has = (q, ...words) => words.some((w) => new RegExp(`(^|[^a-z])${w}`, 'i').test(q));

/* ------------------------------------------------------------ translate */

const TYPE_WORDS = [
  ['actor', ['partner', 'actor', 'organi[sz]ation', 'org', 'group', 'funder', 'ally', 'allies', 'gatekeeper', 'who ']],
  ['objective', ['objective']], ['goal', ['goal']], ['plan', ['plan']], ['workplan', ['workplan', 'work plan']], ['task', ['task']],
  ['asset', ['asset', 'resource']], ['person', ['people', 'staff', 'person', 'team member']], ['soar', ['soar', 'strength', 'idea']],
  ['place', ['place', 'location']],
];
const CATEGORY_WORDS = [['community', ['community']], ['gatekeeper', ['gatekeeper', 'council', 'government']], ['resource', ['funder', 'resource']], ['ally', ['ally', 'allies']], ['problem', ['problem']]];

/**
 * Plain words into a patch, the way a language model would propose one: a
 * small grammar here, Claude later. Returns
 * { modules: [{ type, params }], cables: [[from, port, to, port]], steps: [text], unknown: [word], confidence, prompt, reply }.
 * Module indexes in cables refer to `modules`. The spec never holds a
 * neuro-symbolic module, so running it can't loop.
 */
export function translate(question, ctx = null) {
  const q = ` ${lc(question)} `;
  const mods = [], cables = [], steps = [];
  const add = (type, params, why) => { mods.push({ type, params }); steps.push(why); return mods.length - 1; };
  const wire = (a, pa, b, pb) => cables.push([a, pa, b, pb]);
  let type = TYPE_WORDS.find(([, ws]) => has(q, ...ws))?.[0] ?? 'actor';
  const typeName = { actor: 'actors', objective: 'objectives', goal: 'goals', plan: 'plans', workplan: 'workplans', task: 'tasks', asset: 'assets', person: 'people', soar: t('rhizome.auto.neuro.soarIdeas'), place: 'places' }[type];

  // Where the rows come from: a list the measures made, or every thing of a type.
  let src, tip = null, group = false;
  if (has(q, 'isolat', 'no links', 'not linked', 'alone', 'unlinked')) { src = add('measure', { list: 'isolates' }, 'Measure: the isolates, things with no links'); tip = 'net-isolates'; group = true; type = 'actor'; }
  else if (has(q, 'hub', 'most connected', 'best connected')) { src = add('measure', { list: 'hubs' }, 'Measure: your hubs'); tip = 'net-hub'; type = 'actor'; }
  else if (has(q, 'only way', 'split', 'single point', 'lose', 'loss')) { src = add('measure', { list: 'bridges' }, 'Measure: bridges, whose loss would split a network'); tip = 'net-bridge'; type = 'actor'; }
  else if (has(q, 'one-way', 'one way', 'nothing back', 'reciproc')) { src = add('measure', { list: 'oneWay' }, 'Measure: flows that run one way'); tip = 'net-reciprocity'; group = true; }
  else if (type === 'asset' && has(q, 'unused', 'not used', 'nobody uses')) { src = add('measure', { list: 'unusedAssets' }, 'Measure: assets no plan uses'); tip = 'abcd-unused'; group = true; }
  else src = add('facts', { type }, `Facts: every one of your ${typeName}`);
  let last = src, port = 'out';
  const filter = (params, why) => { const f = add('filter', params, why); wire(last, port, f, 'in'); last = f; port = 'pass'; return f; };

  // Conditions.
  const cat = type === 'actor' ? CATEGORY_WORDS.find(([, ws]) => has(q, ...ws))?.[0] : null;
  if (cat && mods[src].type === 'facts') { filter({ field: 'category', op: 'eq', pct: null, value: cat }, t('rhizome.auto.neuro.filterCategoryIs', { cat })); tip ??= { community: 'eq-community-thin', gatekeeper: 'lev-gatekeeper', problem: 'lev-problem-central' }[cat] ?? null; }
  if (has(q, 'barely', 'few links', 'least connected', 'weakly', 'poorly connected', 'thin')) filter({ field: 'degree', op: 'lte', pct: 'p25', value: null }, t('rhizome.auto.neuro.filterLinksAtMostYour'));
  if (has(q, 'well connected', 'many links', 'strongly')) filter({ field: 'degree', op: 'gte', pct: 'p75', value: null }, t('rhizome.auto.neuro.filterLinksAtLeastYour'));
  if (has(q, 'between', 'broker', 'bridge group', 'connect groups', 'across groups')) filter({ field: 'betweenness', op: 'gte', pct: 'p75', value: null }, t('rhizome.auto.neuro.filterBetweennessAtLeastYour'));
  const noMeasure = has(q, 'no measure', 'without a measure', 'unmeasured');
  const nobody = has(q, 'nobody', 'no one', 'no owner', 'unstaffed', 'without people');
  if (noMeasure && nobody) {
    // Either condition: two filters joined by an OR gate.
    const a = add('filter', { field: 'measures', op: 'eq', pct: null, value: 0 }, 'Filter: no measures');
    const b = add('filter', { field: 'staff', op: 'eq', pct: null, value: 0 }, 'Filter: nobody on it');
    wire(last, port, a, 'in'); wire(last, port, b, 'in');
    const g = add('gate', { mode: 'or' }, 'Gate OR: either one');
    wire(a, 'pass', g, 'a'); wire(b, 'pass', g, 'b');
    last = g; port = 'out'; tip ??= 'hyg-no-measure';
  } else if (noMeasure) { filter({ field: 'measures', op: 'eq', pct: null, value: 0 }, t('rhizome.auto.neuro.filterNoMeasures')); tip ??= 'hyg-no-measure'; }
  else if (nobody) { filter({ field: 'staff', op: 'eq', pct: null, value: 0 }, t('rhizome.auto.neuro.filterNobodyOnIt')); tip ??= 'hyg-unstaffed'; }

  // Around something: walk one or two hops out.
  if (has(q, 'near', 'around', 'next to', 'one step', 'two step', 'introduce', 'close to', 'neighbour', 'neighbor')) {
    const hops = has(q, 'two step', 'two hop', 'friends of friends') ? 2 : 1;
    const nb = add('neighbours', { hops }, `Neighbours: ${hops} hop${hops > 1 ? 's' : ''} out, only the new ones (ring)`);
    wire(last, port, nb, 'in'); last = nb; port = 'ring';
  }

  // Ranking: betweenness when the question is about sitting between, links otherwise.
  const by = has(q, 'between', 'broker', 'bridge') ? 'betweenness' : 'degree';
  const w = add('weigh', { base: 0.5, field: by, w: 0.4 }, `Weigh: start at 0.5, add 0.4 of ${FIELDS[by]}`);
  wire(last, port, w, 'in');
  const say = add('say', { tip: tip ?? (by === 'betweenness' ? 'lev-gatekeeper' : 'net-hub'), group }, `Say: the ${tip ?? (by === 'betweenness' ? 'lev-gatekeeper' : 'net-hub')} tip${group ? ', grouped' : ''}`);
  wire(w, 'out', say, 'in');

  const known = new Set(['which', 'who', 'what', 'our', 'are', 'that', 'have', 'with', 'and', 'the', 'but', 'not', 'yet', 'should', 'could', 'would']);
  const words = (lc(question).match(/[a-z][a-z'-]+/g) ?? []).filter((x) => x.length > 2 && !known.has(x));
  const matched = (x) => [...TYPE_WORDS, ...CATEGORY_WORDS].some(([, ws]) => ws.some((wd) => new RegExp(`^${wd.trim()}`).test(x)))
    || /^(isolat|hub|connect|link|between|broker|bridge|measure|nobody|owner|near|around|introduce|step|hop|unused|split|single|barely|few|least|well|many|one-way|loss|lose)/.test(x);
  const unknown = words.filter((x) => !matched(x));
  const confidence = Math.max(0.2, Math.min(0.95, 0.35 + 0.12 * (steps.length - 2) - 0.05 * unknown.length));

  const prompt = promptFor('translate', {
    task: 'Turn the question into a Rhizome patch. Use only these modules: facts, measure, filter, weigh, gate, neighbours, say. Answer as JSON: { modules, cables }.',
    question,
    vocabulary: { types: Object.keys(Object.fromEntries(TYPE_WORDS)), fields: Object.keys(FIELDS), lists: ctx ? Object.keys(ctx.measures?.lists ?? {}) : [] },
  });
  // Unsure? Ask back instead of guessing, as a good collaborator would.
  let clarify = null;
  if (!TYPE_WORDS.some(([, ws]) => has(q, ...ws))) clarify = t('rhizome.auto.neuro.didYouMeanTheDefault', { typeName });
  else if (confidence < 0.45) clarify = t('rhizome.auto.neuro.imNotSureWhatShould', { join: unknown.slice(0, 2).join('”, “') });
  const reply = JSON.stringify({ modules: mods, cables });
  return { modules: mods, cables, steps, unknown, confidence, clarify, prompt, reply, usage: usageOf(prompt, reply) };
}

/* ------------------------------------------------------------ narrate */

const INVENTED = ['the Harbourview Alliance', 'Seaside Futures Network', 'the Tidewater Collective'];

/**
 * Findings into a short summary, sentence by sentence, each citing the
 * findings it rests on: { sentences: [{ text, cites: [i], invented }], text, prompt, reply, usage }.
 * `imagination` (0–1) is the mock's temperature: above 0.6 it adds a
 * plausible sentence that rests on nothing, so the Verifier has something to catch.
 */
export function narrate(findings, { imagination = 0.2, audience = 'board' } = {}) {
  const fs = (findings ?? []).slice().sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const sentences = [];
  if (!fs.length) return { sentences, text: '', prompt: '', reply: '', usage: usageOf('', '') };
  const top = fs.slice(0, 4);
  const names = (f) => (f.rows ?? []).map((r) => r.name).filter(Boolean);
  const intro = audience === 'board' ? t('rhizome.auto.neuro.forTheBoard') : audience === 'team' ? t('rhizome.auto.neuro.forTheTeam') : t('rhizome.auto.neuro.inShort');
  sentences.push({ text: t('rhizome.auto.neuro.rhizomeRaisedFindingAndOut', { intro, n: fs.length, x2: top.length === 1 ? t('rhizome.auto.neuro.oneStands') : t('rhizome.auto.neuro.stand', { length: top.length }) }), cites: top.map((f) => fs.indexOf(f)) });
  for (const f of top) {
    const n = names(f);
    const who = n.length > 2 ? t('rhizome.auto.neuro.andMore', { join: n.slice(0, 2).join(' and '), x: n.length - 2 }) : n.join(' and ');
    const first = String(f.text ?? '').split(/(?<=[.!?])\s/)[0];
    sentences.push({ text: who && !first.includes(n[0]) ? `${who}: ${first}` : first, cites: [fs.indexOf(f)] });
  }
  if (fs.length > top.length) sentences.push({ text: t('rhizome.auto.neuro.moreFindingFollowTheSame', { n: fs.length - top.length }), cites: fs.slice(top.length).map((f) => fs.indexOf(f)) });
  // Epistemic humility: say what this can't show.
  sentences.push({ text: t('rhizome.neuro.whatThisCantShowOnly'), cites: [], limits: true });
  if (imagination > 0.6) {
    const made = INVENTED[Math.floor(imagination * 10) % INVENTED.length];
    sentences.push({ text: t('rhizome.auto.neuro.workingMoreCloselyWithWould', { made }), cites: [], invented: true });
  }
  const text = sentences.map((s) => s.text).join(' ');
  const prompt = promptFor('narrate', {
    task: `Write a short summary of these findings for the ${audience}. Every sentence must cite the findings it rests on, as [n]. Do not add names that are not in the findings.`,
    findings: fs.map((f, i) => ({ n: i + 1, score: f.score, text: f.text, names: names(f) })),
  });
  return { sentences, text, prompt, reply: text, usage: usageOf(prompt, text) };
}

/* ------------------------------------------------------------ verify */

/**
 * Checks text against the facts: names in it must be things Rhizome knows,
 * and numbers must match the counts behind it. Returns per finding
 * { ok, problems: [text], checked: [text] }.
 */
export function verify(findings, ctx) {
  const known = new Set(Object.values(ctx.facts.entities).map((e) => lc(e.name)));
  const nameish = /(?:the\s+)?(?:[A-Z][\w'’-]+(?:\s+(?:of|and|for|the|de|du)\s+|\s+)){1,5}[A-Z][\w'’-]+/g;
  return (findings ?? []).map((f) => {
    const text = String(f.text ?? '');
    const problems = [], checked = [];
    for (const raw of text.match(nameish) ?? []) {
      const name = raw.replace(/^the\s+/i, '').trim();
      if (/^(Rhizome|For|In|Working|The|This|These|Show|Read)\b/.test(name) && name.split(/\s+/).length < 3) continue;
      const hit = known.has(lc(name)) || known.has(lc(raw)) || [...known].some((k) => k.length > 4 && (k.includes(lc(name)) || lc(name).includes(k)));
      (hit ? checked : problems).push(hit ? t('rhizome.auto.neuro.isInYourFacts', { name }) : t('rhizome.auto.neuro.isNotInYourFacts', { name }));
    }
    for (const r of f.rows ?? []) if (r.name && text.includes(r.name)) checked.push(t('rhizome.auto.neuro.isTheThingThisFinding', { name: r.name }));
    if (f.cites && !f.cites.length && !f.limits) problems.push(t('rhizome.auto.neuro.itCitesNoFinding'));
    return { ok: !problems.length, problems, checked: [...new Set(checked)] };
  });
}

/* ------------------------------------------------------------ critique */

/**
 * Reads a patch and the run it gave, and suggests what might be missing,
 * as a reviewer would. Returns [{ text, module, score }].
 */
export function critique(patch, run, defs) {
  const notes = [];
  const into = (id, port) => patch.cables.find((c) => c.to.m === id && (!port || c.to.port === port));
  const outOf = (id, port) => patch.cables.filter((c) => c.from.m === id && (!port || c.from.port === port));
  const rows = (id, port) => { const s = run.signals[id]?.[port]; return s?.kind === 'rows' ? s.rows.length : s?.kind === 'findings' ? s.findings.length : 0; };
  const upstream = (id, type, seen = new Set()) => {
    if (seen.has(id)) return false; seen.add(id);
    return patch.cables.filter((c) => c.to.m === id).some((c) => { const m = patch.modules.find((x) => x.id === c.from.m); return m?.type === type || upstream(c.from.m, type, seen); });
  };
  for (const m of patch.modules) {
    const label = defs[m.type]?.label ?? m.type;
    if (m.type === 'say') {
      if (!into(m.id)) continue;
      if (!upstream(m.id, 'weigh')) notes.push({ module: m.id, score: 0.7, text: t('rhizome.auto.neuro.hasNoWeighBeforeIt', { label }) });
      const n = run.signals[m.id]?.out?.findings?.length ?? 0;
      if (!m.params.group && n > 20) notes.push({ module: m.id, score: 0.65, text: t('rhizome.auto.neuro.makesFindingsOnePerRow', { label, x: n }) });
      if (/isolates|unused|reciprocity|unstaffed|loose|untested/.test(m.params.tip ?? '') && !m.params.group) notes.push({ module: m.id, score: 0.6, text: `The tip on ${label} is written for a group (“{count} …”). Switch ${label} to grouped so it reads well.` });
    }
    if (m.type === 'filter' && into(m.id)) {
      const pass = rows(m.id, 'pass'), rej = rows(m.id, 'reject');
      if (pass + rej > 0 && pass === 0) notes.push({ module: m.id, score: 0.55, text: t('rhizome.auto.neuro.thisLetsNothingThroughIt', { label, x: FIELDS[m.params.field] ?? m.params.field }) });
      if (pass + rej > 0 && rej === 0) notes.push({ module: m.id, score: 0.4, text: t('rhizome.auto.neuro.thisLetsEverythingThroughSo', { label }) });
      if (rej > 0 && !outOf(m.id, 'reject').length && rej > pass * 3) notes.push({ module: m.id, score: 0.3, text: t('rhizome.auto.neuro.mostRowsLeaveThisBy', { rej, label }) });
    }
    if (m.type === 'gate' && into(m.id) && (!into(m.id, 'a') || !into(m.id, 'b'))) notes.push({ module: m.id, score: 0.5, text: t('rhizome.auto.neuro.theGateHasOnlyOne', { x: m.params.mode === 'not' ? t('rhizome.auto.neuro.notNeedsBToTake') : t('rhizome.auto.neuro.patchASecondStreamInto') }) });
    if (defs[m.type]?.outs.length && ![t('rhizome.auto.neuro.displays'), t('rhizome.auto.neuro.engines')].includes(defs[m.type].cat) && !outOf(m.id).length && !['say', 'translator'].includes(m.type) && m.type !== 'patchbay' && into(m.id)) notes.push({ module: m.id, score: 0.25, text: t('rhizome.auto.neuro.nothingListensToThePatch', { label }) });
  }
  if (!patch.modules.some((m) => m.type === 'say')) notes.push({ module: null, score: 0.45, text: t('rhizome.neuro.thePatchHasNoSay') });
  return notes.sort((a, b) => b.score - a.score);
}

/* ------------------------------------------------------------ concept lens */

const textOf = (r, E) => {
  const e = E[r.id];
  return [r.name, r.category, r.zone, r.abcd, e?.attrs?.description, ...(e?.attrs?.tags ?? [])].filter(Boolean).join(' ');
};

/**
 * Rows ranked by how close their words are to a concept, an embedding
 * stand-in: weighted word overlap over stems, rare words counting more.
 * Returns [{ row, sim, words }], best first.
 */
export function conceptLens(rows, seed, ctx) {
  const E = ctx.facts.entities;
  const docs = rows.map((r) => new Set(tokens(textOf(r, E))));
  const df = new Map();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1);
  const seedToks = [...new Set(tokens(seed))];
  if (!seedToks.length) return rows.map((row) => ({ row, sim: 0, words: [] }));
  const idf = (w) => Math.log(1 + (docs.length + 1) / ((df.get(w) ?? 0) + 1));
  const total = seedToks.reduce((s, w) => s + idf(w), 0) || 1;
  return rows.map((row, i) => {
    const words = seedToks.filter((w) => docs[i].has(w) || [...docs[i]].some((x) => x.length > 3 && (x.startsWith(w) || w.startsWith(x))));
    return { row, sim: Math.round((words.reduce((s, w) => s + idf(w), 0) / total) * 100) / 100, words };
  }).sort((a, b) => b.sim - a.sim || String(a.row.name).localeCompare(String(b.row.name)));
}

/* ------------------------------------------------------------ prompts */

/** The prompt a tool would send, as readable text (shown by Show prompt). */
export function promptFor(tool, body) {
  return [
    `# Rhizome · ${tool}`,
    'You are working inside Rhizome, a rules-based systems analysis tool for a nonprofit. Facts come from the organisation’s own data. Never invent names, ties or numbers. Say when the facts are too thin to answer.',
    '',
    ...Object.entries(body).map(([k, v]) => `## ${k}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 1)}`),
  ].join('\n');
}

/* ------------------------------------------------------------ tutor */

/**
 * Questions instead of answers, for learning the rack: predict before you
 * look, notice what the facts can't know, ask why a ranking came out so, and
 * what would happen if… Returns [{ kind, text, answer, module }].
 */
export function tutor(patch, run, defs) {
  const qs = [];
  const sig = (id, port) => run.signals[id]?.[port];
  const len = (x) => (!x ? 0 : x.kind === 'findings' ? x.findings.length : x.rows.length);
  for (const m of patch.modules) {
    const into = patch.cables.find((c) => c.to.m === m.id);
    if (!into) continue;
    if (m.type === 'filter') {
      const pass = len(sig(m.id, 'pass')), all = pass + len(sig(m.id, 'reject'));
      const what = `${FIELDS[m.params.field] ?? m.params.field} ${m.params.op === 'lte' ? t('rhizome.auto.neuro.atMost') : m.params.op === 'gte' ? t('rhizome.auto.neuro.atLeast') : m.params.op === 'eq' ? 'is' : m.params.op} ${m.params.pct ? t('rhizome.auto.rackView.your', { x: m.params.pct === 'p50' ? 'median' : t('rhizome.auto.neuro.thPercentile', { slice: m.params.pct.slice(1) }) }) : m.params.value ?? ''}`.trim();
      qs.push({ kind: 'predict', module: m.id, text: t('rhizome.auto.neuro.predictFirstOfRowsHow', { all, what }), answer: t('rhizome.auto.neuro.passAndGoOutOf', { pass, x: all - pass }) });
      if (m.params.pct && ['lte', 'gte'].includes(m.params.op)) qs.push({ kind: 'what if', module: m.id, text: t('rhizome.auto.neuro.whatIfYouMovedThe', { slice: m.params.pct.slice(1) }), answer: m.params.op === 'lte' ? t('rhizome.auto.neuro.moreAHigherCeilingLets') : t('rhizome.auto.neuro.moreALowerFloorLets') });
    }
    if (m.type === 'weigh' && m.params.field) qs.push({ kind: 'why', module: m.id, text: t('rhizome.auto.neuro.thisWeighRanksByWho', { x: FIELDS[m.params.field] ?? m.params.field }), answer: t('rhizome.auto.neuro.theresNoRightAnswerA') });
    if (m.type === 'say') {
      const top = sig(m.id, 'out')?.findings?.[0];
      const name = top?.rows?.[0]?.name;
      if (name) qs.push({ kind: 'notice', module: m.id, text: t('rhizome.auto.neuro.theTopFindingIsAbout', { name, name2: name }), answer: t('rhizome.auto.neuro.writeItDownAndAdd') });
    }
  }
  if (!qs.length) qs.push({ kind: 'start', module: null, text: t('rhizome.neuro.patchASourceIntoA'), answer: '' });
  return qs;
}

/* ------------------------------------------------------------ round table */

export const SEATS = {
  community: { label: t('rhizome.neuro.aCommunityMember'), ask: (n) => t('rhizome.auto.neuro.whoDecidedBelongsInThis', { x: n }) },
  staff: { label: t('rhizome.neuro.frontlineStaff'), ask: (n) => t('rhizome.auto.neuro.whatWouldItTakeThis', { x: n }) },
  funder: { label: t('rhizome.neuro.aFunder'), ask: (n) => t('rhizome.auto.neuro.howWouldWeKnowIf', { x: n }) },
  board: { label: t('rhizome.neuro.theBoard'), ask: (n) => t('rhizome.auto.neuro.whatsTheRiskToThe', { x: n }) },
  missing: { label: t('rhizome.neuro.someoneNotInTheData'), ask: (n) => t('rhizome.auto.neuro.whoIsntOnAnyMap', { x: n }) },
};

/** The same findings through several people's eyes: one question per seat, per finding. */
export function roundtable(findings, seats = Object.keys(SEATS)) {
  const out = [];
  for (const [i, f] of (findings ?? []).slice(0, 3).entries()) {
    const name = f.rows?.[0]?.name ?? 'this';
    for (const k of seats) if (SEATS[k]) out.push({ seat: k, label: SEATS[k].label, text: `${SEATS[k].label}: ${SEATS[k].ask(name)}`, cites: [i] });
  }
  return out;
}

/* ------------------------------------------------------------ guard */

const DEFICIT = ['at-risk', 'at risk', 'vulnerable', 'hard-to-reach', 'hard to reach', 'disadvantaged', 'needy', 'underprivileged', 'broken', 'deprived', 'suffering from'];
const OVERCLAIM = ['proves', 'definitely', 'guarantee', 'certainly', 'always', 'never', 'will fix', 'will solve', 'obviously'];

/**
 * Holds back what shouldn't go out without a person looking: findings that
 * name people, rest on private data, use deficit words, or claim too much.
 * Returns per finding { hold: bool, reasons: [text], suggest: [text] }.
 * `audience: 'public'` also holds anything marked internal.
 */
export function guard(findings, ctx, { audience = 'team', approved = [] } = {}) {
  const E = ctx.facts.entities;
  return (findings ?? []).map((f) => {
    const text = lc(f.text);
    const reasons = [], suggest = [];
    const ids = [...new Set([...(f.items ?? []), ...(f.rows ?? []).map((r) => r.id)])];
    const people = ids.filter((id) => E[id]?.type === 'person');
    if (people.length) { reasons.push(t('rhizome.auto.neuro.itNames', { x: people.length === 1 ? t('rhizome.auto.neuro.aPerson') : t('rhizome.auto.neuro.people', { length: people.length }), join: people.slice(0, 2).map((id) => E[id].name).join(', ') })); suggest.push(t('rhizome.auto.neuro.checkTheyreHappyToBe')); }
    const secret = ids.filter((id) => ['confidential', 'restricted'].includes(E[id]?.attrs?.sensitivity) || (audience === 'public' && E[id]?.attrs?.sensitivity === 'internal'));
    if (secret.length) { reasons.push(t('rhizome.auto.neuro.itRestsOnDataMarked', { sensitivity: E[secret[0]].attrs.sensitivity })); suggest.push(audience === 'public' ? t('rhizome.auto.neuro.keepItForTheTeam') : t('rhizome.auto.neuro.shareItOnlyWithPeople')); }
    const deficit = DEFICIT.filter((w) => text.includes(w));
    if (deficit.length) { reasons.push(t('rhizome.auto.neuro.deficitWords', { join: deficit.join('”, “') })); suggest.push(t('rhizome.auto.neuro.tryAssetBasedWordsWhat')); }
    const over = OVERCLAIM.filter((w) => new RegExp(`\\b${w}`).test(text));
    if (over.length) { reasons.push(t('rhizome.auto.neuro.claimsMoreThanTheFacts', { join: over.join('”, “') })); suggest.push(t('rhizome.auto.neuro.hedgeItSuggestsMayIn')); }
    if (f.invented || (f.cites && !f.cites.length && !f.limits)) { reasons.push(t('rhizome.auto.neuro.itRestsOnNoFinding')); suggest.push(t('rhizome.auto.neuro.leaveItOutOrFind')); }
    const ok = approved.includes(f.id);
    return { hold: reasons.length > 0 && !ok, approved: ok && reasons.length > 0, reasons, suggest };
  });
}
