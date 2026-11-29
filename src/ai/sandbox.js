import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { AskClaude } from './askUi.js';
import { blankPatch, addModule, connect, runPatch, claudePrompt, CLAUDE_QUESTION } from '../rhizome/rack.js';
import { measureFacts } from '../rhizome/measures.js';
import { verify, SEATS } from '../rhizome/neuro.js';

/**
 * The NS AI tool sandbox (testing and dev, after alpha 0.7): a draggable
 * window on Home where a question runs through the rack's neuro-symbolic
 * tools, on the facts this person can see, and then through Claude by way of
 * Dashi's proxy. Each tool can be switched on and off and tuned, so we can
 * try them, compare, and work out where they belong before they move into
 * the plugins. Claude's answer comes back through the Verifier, so a name
 * that isn't in the facts is flagged.
 *
 *   Sandbox({ ctx: () => Promise<ctx>, profile?: 'law' | 'health' })  →  { open(question?), close(), el }
 *
 * Two tabs: the NS AI tools (the rack's chain), and the ontology bench
 * (src/ai/bench.js), where ontologies plug in and a sector profile guards
 * the prompt and checks the answer.
 *
 * Its place, size and settings are remembered in this browser only.
 */

const STORE = 'dashi.ns-sandbox.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}; } catch { return {}; } };
const keep = (s) => { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private window */ } };

/** The tools, in the order a question flows through them. `chain` tools pass findings on; the others read beside the chain. */
export const SANDBOX_TOOLS = [
  { id: 'translator', label: 'Translator', chain: true, always: true, blurb: 'Your question in plain words becomes a small rack patch, run on your facts.' },
  { id: 'concept', label: 'Concept lens', chain: true, blurb: 'Keeps what sits close to a concept by meaning, not by ties.', params: { seed: 'food security', cut: 0.3 } },
  { id: 'narrator', label: 'Narrator', chain: true, blurb: 'Turns findings into a short summary; every sentence cites what it rests on.', params: { audience: 'board', imagination: 0.2 } },
  { id: 'verifier', label: 'Verifier', chain: true, blurb: 'Checks names and ties against your facts; only what checks out goes on.' },
  { id: 'guardrail', label: 'Guardrail', chain: true, blurb: 'Holds back what isn’t right for the audience.', params: { audience: 'team' } },
  { id: 'roundtable', label: 'Round table', blurb: 'The same findings through several people’s eyes.', params: { seats: Object.keys(SEATS) } },
  { id: 'critic', label: 'Critic', blurb: 'Reads the whole chain like a reviewer: what’s missing or too strict.' },
  { id: 'tutor', label: 'Tutor', blurb: 'Asks instead of answers: predict, notice, why, what if.' },
  { id: 'muse', label: 'Muse', blurb: 'Plays what-if with the chain and runs each variation.' },
];
const DEFAULT_ON = { translator: true, narrator: true, verifier: true };

/** Build the patch the sandbox runs: the chain in order, Claude at the end, the side tools beside it. Pure, so it can be tested. */
export function sandboxPatch(question, tools) {
  const p = blankPatch('NS AI sandbox');
  const on = (id) => id === 'translator' || !!tools[id]?.on;
  const params = (id) => ({ ...(SANDBOX_TOOLS.find((t) => t.id === id)?.params ?? {}), ...(tools[id]?.params ?? {}) });
  const ids = {};
  const t = addModule(p, 'translator', { q: question });
  ids.translator = t.id;
  let tail = { m: t.id, port: 'out' };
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

export function Sandbox({ ctx, profile = '' }) {
  const saved = load();
  const st = {
    x: saved.x ?? Math.max(16, window.innerWidth - 520), y: saved.y ?? 96, w: saved.w ?? 480,
    question: saved.question ?? '', tab: saved.tab ?? (profile ? 'bench' : 'tools'),
    tools: Object.fromEntries(SANDBOX_TOOLS.map((t) => [t.id, { on: saved.tools?.[t.id]?.on ?? !!DEFAULT_ON[t.id], params: { ...(t.params ?? {}), ...(saved.tools?.[t.id]?.params ?? {}) } }])),
  };
  const save = () => keep({ x: st.x, y: st.y, w: st.w, question: st.question, tools: st.tools, tab: st.tab });
  let rctx = null, run = null, built = null;

  const qBox = h('textarea', { class: 'textarea textarea-sm nsx-q', rows: 2, placeholder: CLAUDE_QUESTION, 'aria-label': 'Your question', oninput: (e) => { st.question = e.target.value; save(); } }, st.question);
  const results = h('div', { class: 'nsx-results', 'aria-live': 'polite' });
  const claudeBox = h('div', { class: 'nsx-claude' });
  const toolsBox = h('div', { class: 'nsx-tools' });

  async function context() {
    if (rctx) return rctx;
    const c = await ctx();
    if (!c.facts) return null;
    c.measures ??= measureFacts(c.facts, { today: c.today });
    rctx = { facts: c.facts, measures: c.measures, calibration: c.rhizome?.calibration ?? c.measures.calibration, profile: c.rhizome?.profile, plugins: new Set((c.plugins ?? []).map((p) => p.id ?? p)), customRules: c.rhizome?.ownRules ?? {}, custom: {} };
    return rctx;
  }

  async function runTools() {
    const question = st.question.trim() || CLAUDE_QUESTION;
    const c = await context();
    built = sandboxPatch(question, st.tools);
    run = c ? runPatch(built.patch, c) : null;
    drawResults(question, !!c);
    drawClaude(question);
  }

  function drawResults(question, hasFacts) {
    if (!hasFacts) { results.replaceChildren(h('p', { class: 'nsx-note' }, 'Switch on Rhizome for this organisation to give the tools your facts. Claude still works with the question alone.')); return; }
    const tr = run.traces, sig = run.signals, id = built.ids;
    const block = (tid, title, body) => (id[tid] ? h('section', { class: 'nsx-out' }, h('h4', {}, title), body) : null);
    const list = (xs, empty = 'Nothing comes out here.') => (xs.length ? h('ol', {}, xs.slice(0, 8).map((x) => h('li', {}, x))) : h('p', { class: 'nsx-note' }, empty));
    const tt = tr[id.translator] ?? {};
    results.replaceChildren(
      block('translator', `Translator · ${Math.round((tt.confidence ?? 0) * 100)}% sure`, h('div', {},
        list(tt.steps ?? [], 'No steps.'),
        tt.unknown?.length ? h('p', { class: 'nsx-note' }, `No word for: ${tt.unknown.join(', ')}`) : null,
        tt.clarify ? h('p', { class: 'nsx-note' }, `? ${tt.clarify}`) : null,
        h('p', { class: 'nsx-note' }, `${linesOf(sig[id.translator]?.out).length} things came out.`))),
      block('concept', 'Concept lens', list((tr[id.concept]?.ranked ?? []).map((x) => `${x.name} · ${x.sim.toFixed(2)}`))),
      block('narrator', 'Narrator', list(linesOf(sig[id.narrator]?.out))),
      block('verifier', 'Verifier', h('div', {}, h('p', { class: 'nsx-note' }, `${linesOf(sig[id.verifier]?.ok).length} checked out · ${linesOf(sig[id.verifier]?.flag).length} flagged`), list(linesOf(sig[id.verifier]?.flag), 'Nothing flagged.'))),
      block('guardrail', 'Guardrail', h('div', {}, h('p', { class: 'nsx-note' }, `${linesOf(sig[id.guardrail]?.pass).length} pass · ${linesOf(sig[id.guardrail]?.hold).length} held`), list((sig[id.guardrail]?.hold?.findings ?? []).map((f) => `${f.text} (${(f.held ?? [])[0] ?? 'held'})`), 'Nothing held.'))),
      block('roundtable', 'Round table', list(linesOf(sig[id.roundtable]?.out))),
      block('critic', 'Critic', list(linesOf(sig[id.critic]?.out), 'Nothing to add.')),
      block('tutor', 'Tutor', list(linesOf(sig[id.tutor]?.out))),
      block('muse', 'Muse', list(linesOf(sig[id.muse]?.out))));
  }

  function drawClaude(question) {
    const into = run ? run.signals[built.tail.m]?.[built.tail.port] : null;
    const prompt = claudePrompt(question, into);
    const checked = h('div', { class: 'nsx-checked' });
    claudeBox.replaceChildren(
      h('h4', {}, 'Claude, through Dashi’s proxy'),
      h('details', {}, h('summary', {}, `The prompt (${linesOf(into).length} items from the chain)`), h('pre', { class: 'nsx-prompt' }, prompt)),
      AskClaude({ prompt, purpose: `NS AI sandbox: ${question.slice(0, 80)}`, plugin: 'sandbox', task: 'sandbox', label: 'Ask Claude',
        onAnswer: (text) => {
          // Neural back to symbolic: Claude's answer goes through the Verifier against your facts.
          if (!rctx) { checked.replaceChildren(h('p', { class: 'nsx-note' }, 'No facts to check the answer against.')); return; }
          const lines = String(text).split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 20);
          const res = verify(lines.map((t) => ({ text: t, rows: [] })), rctx);
          checked.replaceChildren(h('h4', {}, 'Claude’s answer, checked against your facts'),
            h('ol', {}, lines.map((t, i) => h('li', { class: res[i].ok ? 'ok' : 'flag' }, t, res[i].problems.length ? h('small', {}, ` · ${res[i].problems.join('; ')}`) : null))));
        } }),
      checked);
  }

  function drawTools() {
    toolsBox.replaceChildren(...SANDBOX_TOOLS.map((t) => {
      const s = st.tools[t.id];
      const set = (patch) => { Object.assign(s.params, patch); save(); };
      const controls = !s.on && !t.always ? null
        : t.id === 'concept' ? h('div', { class: 'nsx-ctl' },
          h('input', { class: 'input input-xs', value: s.params.seed, 'aria-label': 'Concept', onchange: (e) => set({ seed: e.target.value.trim() }) }),
          Range('cut', s.params.cut, (v) => set({ cut: v })))
          : t.id === 'narrator' ? h('div', { class: 'nsx-ctl' }, Pick(['team', 'board', 'public'], s.params.audience, (v) => set({ audience: v }), 'Audience'), Range('imagination', s.params.imagination, (v) => set({ imagination: v })))
            : t.id === 'guardrail' ? h('div', { class: 'nsx-ctl' }, Pick(['team', 'board', 'public'], s.params.audience, (v) => set({ audience: v }), 'Audience'))
              : t.id === 'roundtable' ? h('div', { class: 'nsx-ctl nsx-seats' }, Object.entries(SEATS).map(([k, seat]) => h('label', {},
                h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: s.params.seats.includes(k), onchange: (e) => set({ seats: e.target.checked ? [...s.params.seats, k] : s.params.seats.filter((x) => x !== k) }) }), seat.label)))
                : null;
      return h('div', { class: `nsx-tool${s.on || t.always ? ' on' : ''}${t.chain ? ' chain' : ''}` },
        h('label', { class: 'nsx-tool-head', title: t.blurb },
          h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: s.on || !!t.always, disabled: !!t.always, onchange: (e) => { s.on = e.target.checked; save(); drawTools(); } }),
          h('strong', {}, t.label), h('small', {}, t.chain ? 'chain' : 'beside')),
        h('p', { class: 'nsx-note' }, t.blurb),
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

  const toolsPane = h('div', { class: 'nsx-pane' },
    h('div', { class: 'nsx-actions' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => runTools() }, icon('play', 13), 'Run the tools')),
    h('details', { class: 'nsx-tools-wrap', open: true }, h('summary', {}, 'Tools'), toolsBox),
    results,
    claudeBox);
  const benchPane = h('div', { class: 'nsx-pane' });
  let bench = null;
  async function showBench() {
    if (bench) return;
    const { OntologyBench } = await import('./bench.js');
    bench = OntologyBench({ question: () => st.question, setQuestion: (q) => { st.question = q; qBox.value = q; save(); }, profile });
    benchPane.append(bench);
  }
  const tabs = [['tools', 'NS AI tools'], ['bench', 'Ontology bench']];
  const tabBar = h('div', { class: 'nsx-tabs', role: 'tablist' }, tabs.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => setTab(id) }, label)));
  function setTab(id) {
    st.tab = id; save();
    for (const b of tabBar.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
    toolsPane.hidden = id !== 'tools';
    benchPane.hidden = id !== 'bench';
    if (id === 'bench') showBench();
  }

  const head = h('header', { class: 'nsx-head' },
    icon('sparkle', 14), h('strong', {}, 'NS AI sandbox'), h('small', {}, 'testing and dev'),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', 'aria-label': 'Close the sandbox', onclick: () => close() }, icon('close', 13)));
  const el = h('div', { class: 'nsx', role: 'dialog', 'aria-label': 'NS AI sandbox', hidden: true, style: `left:${st.x}px;top:${st.y}px;width:${st.w}px` },
    head,
    h('div', { class: 'nsx-body' },
      qBox,
      tabBar,
      toolsPane,
      benchPane));

  // Drag by the header, kept on screen; the place is remembered.
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const sx = e.clientX - st.x, sy = e.clientY - st.y;
    head.setPointerCapture(e.pointerId);
    const move = (ev) => {
      st.x = Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - sx));
      st.y = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - sy));
      el.style.left = `${st.x}px`; el.style.top = `${st.y}px`;
    };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); save(); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  drawTools();
  setTab(st.tab);
  document.body.append(el);

  function open(question = '') {
    if (question) { st.question = question; qBox.value = question; save(); }
    el.hidden = false;
    if (st.tab === 'tools') runTools();
    qBox.focus();
  }
  function close() { el.hidden = true; }
  return { open, close, el };
}
