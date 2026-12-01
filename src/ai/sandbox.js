import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { AskClaude } from './askUi.js';
import { blankPatch, addModule, connect, runPatch, claudePrompt, CLAUDE_QUESTION } from '../rhizome/rack.js';
import { measureFacts } from '../rhizome/measures.js';
import { verify, SEATS } from '../rhizome/neuro.js';
import { loadDoc } from '../platform/storage.js';
import { compileRules } from './rulecheck.js';
import { heldOf } from './proxy.js';
import { t } from '../i18n/index.js';

/**
 * The NS AI Lab (testing and dev, after alpha 0.7): weaveAI in the AI plugin (a Home tab until 2026-11-30), where a question runs through the rack's neuro-symbolic
 * tools, on the facts this person can see, and then through Claude by way of
 * Dashi's proxy. Each tool can be switched on and off and tuned, so we can
 * try them, compare, and work out where they belong before they move into
 * the plugins. Claude's answer comes back through the Verifier, so a name
 * that isn't in the facts is flagged.
 *
 *   NsLab({ ctx: () => Promise<ctx>, profile?: 'law' | 'health' | 'education' | 'small-business' | 'nonprofit' | 'municipal', orgId, tab?, bare? })  →  { el, setQuestion(text), show(), setTab(id) }
 *
 * Three sub-tabs: the NS AI tools (the rack's chain), the ontology bench
 * (src/ai/bench.js), where ontologies plug in and a sector profile guards
 * the prompt and checks the answer, and Pipes (src/ai/pipesUi.js), a free
 * canvas of blocks and pipes that carry a prompt through to Claude. While
 * Pipes is open, `onSide` hands the page its tools, scenarios and Inspector
 * for the side nav (like the Ecosystem mapper's panel).
 * (Until 2026-11-29 this was a draggable window; d asked for a stable tab.)
 *
 * Its settings are remembered in this browser only.
 */

const STORE = 'dashi.ns-sandbox.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}; } catch { return {}; } };
const keep = (s) => { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private window */ } };

/** The tools, in the order a question flows through them. `chain` tools pass findings on; the others read beside the chain. */
export const SANDBOX_TOOLS = [
  { id: 'translator', label: t('ai.sandbox.translator'), chain: true, always: true, blurb: t('ai.sandbox.yourQuestionInPlainWords') },
  { id: 'concept', label: t('ai.sandbox.conceptLens'), chain: true, blurb: t('ai.sandbox.keepsWhatSitsCloseTo'), params: { seed: 'food security', cut: 0.3 } },
  { id: 'narrator', label: t('ai.sandbox.narrator'), chain: true, blurb: t('ai.sandbox.turnsFindingsIntoAShort'), params: { audience: 'board', imagination: 0.2 } },
  { id: 'verifier', label: t('ai.pipes.verifier'), chain: true, blurb: t('ai.sandbox.checksNamesAndTiesAgainst') },
  { id: 'guardrail', label: t('ai.sandbox.guardrail'), chain: true, blurb: t('ai.sandbox.holdsBackWhatIsntRight'), params: { audience: 'team' } },
  { id: 'roundtable', label: t('ai.sandbox.roundTable'), blurb: t('ai.sandbox.theSameFindingsThroughSeveral'), params: { seats: Object.keys(SEATS) } },
  { id: 'critic', label: t('ai.muse.critic'), blurb: t('ai.sandbox.readsTheWholeChainLike') },
  { id: 'tutor', label: t('ai.sandbox.tutor'), blurb: t('ai.sandbox.asksInsteadOfAnswersPredict') },
  { id: 'muse', label: t('ai.main.muse'), blurb: t('ai.sandbox.playsWhatIfWithThe') },
];
const DEFAULT_ON = { translator: true, narrator: true, verifier: true };

/** Build the patch the sandbox runs: the chain in order, Claude at the end, the side tools beside it. Pure, so it can be tested. */
export function sandboxPatch(question, tools) {
  const p = blankPatch(t('ai.sandbox.nsAiSandbox'));
  const on = (id) => id === 'translator' || !!tools[id]?.on;
  const params = (id) => ({ ...(SANDBOX_TOOLS.find((tt2) => tt2.id === id)?.params ?? {}), ...(tools[id]?.params ?? {}) });
  const ids = {};
  const tt2 = addModule(p, 'translator', { q: question });
  ids.translator = tt2.id;
  let tail = { m: tt2.id, port: 'out' };
  const step = (id, inPort, outPort) => {
    if (!on(id)) return;
    const m = addModule(p, id, params(id));
    ids[id] = m.id;
    connect(p, tail, { m: m.id, port: inPort });
    tail = { m: m.id, port: outPort };
  };
  step('concept', 'in', 'near');
  step('narrator', 'in', 'out');
  step('verifier', 'in', 'ok');
  step('guardrail', 'in', 'pass');
  if (on('roundtable')) { const m = addModule(p, 'roundtable', params('roundtable')); ids.roundtable = m.id; connect(p, tail, { m: m.id, port: 'in' }); }
  for (const id of ['critic', 'tutor', 'muse']) if (on(id)) ids[id] = addModule(p, id, params(id)).id;
  const cl = addModule(p, 'claude', { q: question });
  ids.claude = cl.id;
  connect(p, tail, { m: cl.id, port: 'in' });
  return { patch: p, ids, tail };
}

const linesOf = (sig) => (!sig ? [] : sig.kind === 'findings' ? sig.findings.map((f) => f.text) : (sig.rows ?? []).map((r) => r.name));

/**
 * What the Lab's tools borrow from Rhizome: the facts this person can see,
 * a way to ask them a question (the Translator's chain) and the Verifier.
 * Built once, on first use. → { context(), facts(text, params), verify(lines) }
 */
export function factsKit(ctx) {
  let rctx = null, tried = false;
  async function context() {
    if (tried) return rctx;
    tried = true;
    const c = await ctx();
    if (!c.facts) return null;
    c.measures ??= measureFacts(c.facts, { today: c.today });
    rctx = { facts: c.facts, measures: c.measures, calibration: c.rhizome?.calibration ?? c.measures.calibration, profile: c.rhizome?.profile, plugins: new Set((c.plugins ?? []).map((p) => p.id ?? p)), customRules: c.rhizome?.ownRules ?? {}, custom: {} };
    return rctx;
  }
  async function facts(text, params = {}) {
    const c = await context();
    if (!c) return null;
    const built = sandboxPatch(String(text ?? '').trim() || CLAUDE_QUESTION, { narrator: { on: !!params.narrator }, verifier: { on: !!params.verifier } });
    const run = runPatch(built.patch, c);
    return linesOf(run.signals[built.tail.m]?.[built.tail.port]).slice(0, 20);
  }
  const check = (lines) => (rctx ? verify(lines.map((tt2) => ({ text: tt2, rows: [] })), rctx) : null);
  return { context, facts, verify: check };
}

/**
 * `bare`: the page around it (the AI plugin's weaveAI) picks the sub-tab from its own nav, so the Lab's tab bar steps aside.
 * @param {{ ctx: () => Promise<any>, profile?: string, orgId?: string, onSide?: (sections: any[] | null) => void, tab?: string, bare?: boolean, weaves?: { save: Function, list: Function } }} p
 */
export function NsLab({ ctx, profile = '', orgId = 'org', onSide = () => {}, tab = '', bare = false, weaves = null }) {
  const saved = load();
  const st = {
    question: saved.question ?? '', tab: tab || saved.tab || (profile ? 'bench' : 'tools'),
    tools: Object.fromEntries(SANDBOX_TOOLS.map((tt2) => [tt2.id, { on: saved.tools?.[tt2.id]?.on ?? !!DEFAULT_ON[tt2.id], params: { ...(tt2.params ?? {}), ...(saved.tools?.[tt2.id]?.params ?? {}) } }])),
  };
  const save = () => keep({ question: st.question, tools: st.tools, tab: st.tab });
  const kit = factsKit(ctx);
  let rctx = null, run = null, built = null;

  const qBox = h('textarea', { class: 'textarea textarea-sm nsx-q', rows: 2, placeholder: CLAUDE_QUESTION, 'aria-label': t('ai.sandbox.yourQuestion'), oninput: (e) => { st.question = e.target.value; save(); } }, st.question);
  const results = h('div', { class: 'nsx-results', 'aria-live': 'polite' });
  const claudeBox = h('div', { class: 'nsx-claude' });
  const toolsBox = h('div', { class: 'nsx-tools' });

  async function runTools() {
    const question = st.question.trim() || CLAUDE_QUESTION;
    rctx = await kit.context();
    built = sandboxPatch(question, st.tools);
    run = rctx ? runPatch(built.patch, rctx) : null;
    drawResults(!!rctx);
    drawClaude(question);
  }

  function drawResults(hasFacts) {
    if (!hasFacts) { results.replaceChildren(h('p', { class: 'nsx-note' }, t('ai.sandbox.switchOnRhizomeForThis'))); return; }
    const tr = run.traces, sig = run.signals, id = built.ids;
    const block = (tid, title, body) => (id[tid] ? h('section', { class: 'nsx-out' }, h('h4', {}, title), body) : null);
    const list = (xs, empty = t('ai.sandbox.nothingComesOutHere')) => (xs.length ? h('ol', {}, xs.slice(0, 8).map((x) => h('li', {}, x))) : h('p', { class: 'nsx-note' }, empty));
    const tt = tr[id.translator] ?? {};
    results.replaceChildren(
      block('translator', t('ai.tpl.translatorSure', { pct: Math.round((tt.confidence ?? 0) * 100) }), h('div', {},
        list(tt.steps ?? [], t('ai.sandbox.noSteps')),
        tt.unknown?.length ? h('p', { class: 'nsx-note' }, t('ai.sandbox.noWordFor', { list: tt.unknown.join(', ') })) : null,
        tt.clarify ? h('p', { class: 'nsx-note' }, `? ${tt.clarify}`) : null,
        h('p', { class: 'nsx-note' }, t('ai.tpl.thingsCameOut', { n: linesOf(sig[id.translator]?.out).length })))),
      block('concept', t('ai.sandbox.conceptLens'), list((tr[id.concept]?.ranked ?? []).map((x) => `${x.name} · ${x.sim.toFixed(2)}`))),
      block('narrator', t('ai.sandbox.narrator'), list(linesOf(sig[id.narrator]?.out))),
      block('verifier', t('ai.pipes.verifier'), h('div', {}, h('p', { class: 'nsx-note' }, t('ai.tpl.verifierCounts', { ok: linesOf(sig[id.verifier]?.ok).length, flag: linesOf(sig[id.verifier]?.flag).length })), list(linesOf(sig[id.verifier]?.flag), t('ai.sandbox.nothingFlagged')))),
      block('guardrail', t('ai.sandbox.guardrail'), h('div', {}, h('p', { class: 'nsx-note' }, t('ai.tpl.guardCounts', { pass: linesOf(sig[id.guardrail]?.pass).length, hold: linesOf(sig[id.guardrail]?.hold).length })), list((sig[id.guardrail]?.hold?.findings ?? []).map((f) => `${f.text} (${(f.held ?? [])[0] ?? t('ai.tpl.held')})`), t('ai.sandbox.nothingHeld')))),
      block('roundtable', t('ai.sandbox.roundTable'), list(linesOf(sig[id.roundtable]?.out))),
      block('critic', t('ai.muse.critic'), list(linesOf(sig[id.critic]?.out), t('ai.sandbox.nothingToAdd'))),
      block('tutor', t('ai.sandbox.tutor'), list(linesOf(sig[id.tutor]?.out))),
      block('muse', t('ai.main.muse'), list(linesOf(sig[id.muse]?.out))));
  }

  function drawClaude(question) {
    const into = run ? run.signals[built.tail.m]?.[built.tail.port] : null;
    const prompt = claudePrompt(question, into);
    const checked = h('div', { class: 'nsx-checked' });
    claudeBox.replaceChildren(
      h('h4', {}, t('ai.sandbox.claudeThroughDashisProxy')),
      h('details', {}, h('summary', {}, t('ai.sandbox.thePromptItemsFromThe', { n: linesOf(into).length })), h('pre', { class: 'nsx-prompt' }, prompt)),
      AskClaude({ prompt, purpose: t('ai.sandbox.nsAiLab2', { slice: question.slice(0, 80) }), plugin: 'sandbox', task: 'sandbox', label: t('ai.bench.askClaude'),
        onAnswer: (text) => {
          // Neural back to symbolic: Claude's answer goes through the Verifier against your facts.
          if (!rctx) { checked.replaceChildren(h('p', { class: 'nsx-note' }, t('ai.sandbox.noFactsToCheckThe'))); return; }
          const lines = String(text).split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 20);
          const res = verify(lines.map((tt2) => ({ text: tt2, rows: [] })), rctx);
          checked.replaceChildren(h('h4', {}, t('ai.sandbox.claudesAnswerCheckedAgainstYour')),
            h('ol', {}, lines.map((tt2, i) => h('li', { class: res[i].ok ? 'ok' : 'flag' }, tt2, res[i].problems.length ? h('small', {}, ` · ${res[i].problems.join('; ')}`) : null))));
        } }),
      checked);
  }

  function drawTools() {
    toolsBox.replaceChildren(...SANDBOX_TOOLS.map((tt2) => {
      const s = st.tools[tt2.id];
      const set = (patch) => { Object.assign(s.params, patch); save(); };
      const controls = !s.on && !tt2.always ? null
        : tt2.id === 'concept' ? h('div', { class: 'nsx-ctl' },
          h('input', { class: 'input input-xs', value: s.params.seed, 'aria-label': t('ai.sandbox.concept'), onchange: (e) => set({ seed: e.target.value.trim() }) }),
          Range('cut', s.params.cut, (v) => set({ cut: v })))
          : tt2.id === 'narrator' ? h('div', { class: 'nsx-ctl' }, Pick(['team', 'board', 'public'], s.params.audience, (v) => set({ audience: v }), t('ai.sandbox.audience')), Range('imagination', s.params.imagination, (v) => set({ imagination: v })))
            : tt2.id === 'guardrail' ? h('div', { class: 'nsx-ctl' }, Pick(['team', 'board', 'public'], s.params.audience, (v) => set({ audience: v }), t('ai.sandbox.audience')))
              : tt2.id === 'roundtable' ? h('div', { class: 'nsx-ctl nsx-seats' }, Object.entries(SEATS).map(([k, seat]) => h('label', {},
                h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: s.params.seats.includes(k), onchange: (e) => set({ seats: e.target.checked ? [...s.params.seats, k] : s.params.seats.filter((x) => x !== k) }) }), seat.label)))
                : null;
      return h('div', { class: `nsx-tool${s.on || tt2.always ? ' on' : ''}${tt2.chain ? ' chain' : ''}` },
        h('label', { class: 'nsx-tool-head', title: tt2.blurb },
          h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: s.on || !!tt2.always, disabled: !!tt2.always, onchange: (e) => { s.on = e.target.checked; save(); drawTools(); } }),
          h('strong', {}, tt2.label), h('small', {}, tt2.chain ? 'chain' : 'beside')),
        h('p', { class: 'nsx-note' }, tt2.blurb),
        controls);
    }));
  }
  function Range(label, value, on) {
    const out = h('span', {}, Number(value).toFixed(2));
    return h('label', { class: 'nsx-range' }, label, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value, oninput: (e) => { out.textContent = Number(e.target.value).toFixed(2); }, onchange: (e) => on(Number(e.target.value)) }), out);
  }
  function Pick(options, value, on, label) {
    return h('select', { class: 'select select-xs', 'aria-label': label, onchange: (e) => on(e.target.value) }, options.map((o) => h('option', { value: o, selected: o === value }, o)));
  }

  const toolsPane = h('div', { class: 'nsx-pane', role: 'tabpanel', 'aria-label': t('ai.sandbox.nsAiTools') },
    h('div', { class: 'nsx-actions' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => runTools() }, icon('play', 13), t('ai.sandbox.runTheTools'))),
    h('details', { class: 'nsx-tools-wrap', open: true }, h('summary', {}, t('ai.pipesUi.tools')), toolsBox),
    results,
    claudeBox);
  const benchPane = h('div', { class: 'nsx-pane', role: 'tabpanel', 'aria-label': t('ai.main.ontologyBench') });
  const pipesPane = h('div', { class: 'nsx-pane', role: 'tabpanel', 'aria-label': t('ai.main.pipes') });
  const musePane = h('div', { class: 'nsx-pane', role: 'tabpanel', 'aria-label': t('ai.main.muse') });
  let bench = null, pipes = null, muse = null, ranTools = false;
  async function showBench() {
    if (bench) return;
    const { OntologyBench } = await import('./bench.js');
    bench = OntologyBench({ question: () => st.question, setQuestion: (q) => { st.question = q; qBox.value = q; save(); }, profile });
    benchPane.append(bench);
  }
  /** Pipes and Muse are two canvases of the same kind, each with its own patch and scenarios. */
  /** @param {'pipes' | 'muse'} [set] */
  async function showPipes(set = 'pipes') {
    if (set === 'muse' ? muse : pipes) return;
    const [{ PipesCanvas }, { CATALOGUE, indexPack }] = await Promise.all([import('./pipesUi.js'), import('./ontology.js')]);
    const packs = new Map();
    const packOf = async (id) => {
      if (!packs.has(id)) { const e = CATALOGUE.find((c) => c.id === id); packs.set(id, e?.load ? indexPack(await e.load()) : null); }
      return packs.get(id);
    };
    const canvas = PipesCanvas({ orgId, set, env: { packOf, facts: kit.facts, verify: (lines) => kit.verify(lines), profile, rules: compileRules(loadDoc('plugin/ai-policy')), graph: async () => ({ facts: (await kit.context())?.facts ?? null, held: heldOf(loadDoc('mobilize')) }), saveWeave: weaves?.save, weaves: weaves?.list }, question: () => st.question });
    // The Verifier needs the facts loaded; start that now so it's ready when an answer comes.
    kit.context();
    if (set === 'muse') { muse = canvas; musePane.append(canvas.el); } else { pipes = canvas; pipesPane.append(canvas.el); }
  }
  const tabs = [['tools', t('ai.sandbox.nsAiTools')], ['bench', t('ai.main.ontologyBench')], ['pipes', t('ai.main.pipes')], ['muse', t('ai.main.muse')]];
  const tabBar = h('div', { class: 'nsx-tabs', role: 'tablist', 'aria-label': t('ai.sandbox.nsAiLab') }, tabs.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => setTab(id) }, label)));
  function setTab(id) {
    st.tab = id; save();
    for (const b of tabBar.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
    toolsPane.hidden = id !== 'tools';
    benchPane.hidden = id !== 'bench';
    pipesPane.hidden = id !== 'pipes';
    musePane.hidden = id !== 'muse';
    // Pipes and Muse have their own Prompt blocks, so the shared question box steps aside there.
    qBox.hidden = id === 'pipes' || id === 'muse';
    if (id === 'bench') showBench();
    if (id === 'pipes' || id === 'muse') showPipes(/** @type {'pipes' | 'muse'} */ (id)).then(() => { if (st.tab === id) onSide((id === 'muse' ? muse : pipes).sections()); });
    else onSide(null);
    if (id === 'tools' && !ranTools) { ranTools = true; runTools(); }
  }

  const el = h('div', { class: `nsx-lab${bare ? ' bare' : ''}` },
    !bare && h('div', { class: 'nsx-lab-head' }, tabBar, h('small', {}, t('ai.sandbox.testingAndDev'))),
    qBox,
    toolsPane,
    benchPane,
    pipesPane,
    musePane);

  drawTools();
  return {
    el,
    show() { setTab(st.tab); },
    /** Open a patch on the Pipes or Muse canvas. */
    async openPatch(set, patch, msg) { setTab(set); await showPipes(set); (set === 'muse' ? muse : pipes).load(patch, msg); },
    /** Open one sub-tab: 'tools' | 'bench' | 'pipes' | 'muse'. */
    setTab,
    /** The side nav sections for the open sub-tab, or null for the page's own nav. */
    side() { const c = st.tab === 'pipes' ? pipes : st.tab === 'muse' ? muse : null; return c ? c.sections() : null; },
    setQuestion(q) { if (q && q !== st.question) { st.question = q; qBox.value = q; save(); ranTools = false; if (st.tab === 'tools') { ranTools = true; runTools(); } } },
  };
}
