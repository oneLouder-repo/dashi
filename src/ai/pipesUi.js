import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { DockPanels } from '../ui/DockPanels.js';
import { ask, lanes as fetchLanes } from './ask.js';
import { SECTOR_PROFILES } from './ontology.js';
import { CARDS, THEMES, ROLES, LADDER, parseDims, coverage, nextCell } from './muse.js';
import { ASKS, ENGINE_OF, BLOCKS, GROUPS, PIPE_PACKS, SCENARIOS, X0, CELL_X, reach, flowOrder, addBlock, removeBlock, pipe, unpipe, cantPipe, runPipes, markExplored, loadScenario, tidy, blankPipes, readsOf, carries, wireInfo, insertBetween, boundsOf } from './pipes.js';
import { PROVIDERS } from './providers.js';
import { t } from '../i18n/index.js';

/**
 * The Pipes editor (weaveAI, in the AI plugin), v3 (d, 2026-11-30): built to
 * the Ecosystem mapper's standard. The canvas fills the page and zooms and
 * pans; tool panels (Blocks, Connection, Overview) float over it and dock at
 * either edge, like the mapper's; the side nav carries Tools, the Inspector
 * and Scenarios while Pipes is open.
 *
 * Two kinds of thing flow along a pipe: the prompt, on its way to Claude
 * (green), and Claude's answer, on its way to a person (violet). Inlets show
 * what a block reads. A pipe whose far end can't use what it carries yet is
 * drawn amber, and the Connection panel says why, so people can build in any
 * order. Every block runs as you change it except Claude, which waits for
 * Ask, so nothing is sent by accident. The patch is kept in this browser only.
 *
 *   PipesCanvas({ orgId, env: { packOf, facts, verify, profile }, question })
 *     → { el, sections() }   sections() are the side nav's sections while Pipes is open
 *
 * Mouse: drag a block by its title; drag from its right-hand dot to pipe it;
 * drag the empty canvas to pan; Ctrl or ⌘ + wheel to zoom.
 * Keys (when you're not typing): ⌘/Ctrl+Z undo, Shift+⌘/Ctrl+Z redo, + and −
 * zoom, 0 back to 100%, F fits every block. Tab to a block, arrow keys move
 * it, Delete removes it; the Inspector's "Sends to" list joins blocks without
 * a mouse.
 */

const W = 204;
const PORT_Y = 17;
const ZMIN = 0.3, ZMAX = 2;
const STORE = (orgId, set) => (set === 'muse' ? `dashi.ns-muse.v1.${orgId}` : `dashi.ns-pipes.v2.${orgId}`);
const PANELS = 'dashi.ns-pipes.panels.v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: this visit only */ } };
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
const LEVEL_WORD = { ok: 'ok', note: 'note', mask: 'masked', stop: 'stopped' };
const KIND_WORD = { prompt: t('ai.pipesUi.carriesThePromptOnIts'), answer: t('ai.pipesUi.carriesClaudesAnswerOnIts') };
const plural = (n, w) => t(`ai.count.${w.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n });
const firstScenario = (profile) => ({ law: 'law-newsletter', health: 'health-brief', education: 'education-rubric' }[profile] ?? 'facts-loop');

/** @param {{ orgId: string, set?: 'pipes' | 'muse', env?: { packOf?: Function, facts?: Function, verify?: Function, profile?: string, rules?: any[], graph?: Function, saveWeave?: Function, weaves?: Function }, question?: () => string }} p */
export function PipesCanvas({ orgId, set: canvasSet = 'pipes', env = {}, question = () => '' }) {
  const saved = read(STORE(orgId, canvasSet));
  const mine = SCENARIOS.filter((sc) => (sc.set ?? 'pipes') === canvasSet);
  const st = {
    patch: saved?.patch ?? loadScenario(canvasSet === 'muse' ? mine[0].id : firstScenario(env.profile)),
    answers: saved?.answers ?? {},
    zoom: Math.min(ZMAX, Math.max(ZMIN, Number(saved?.zoom) || 1)),
    sel: null, // { block: id } or { pipe: [from, to] }
    asking: new Set(),
  };
  let result = { out: {}, summary: {} };
  /** Which engines this org can ask (alpha 0.10): ChatGPT and Gemini blocks only answer with the org's own key. */
  let lanes = null;
  const save = () => write(STORE(orgId, canvasSet), { patch: st.patch, answers: st.answers, zoom: st.zoom });

  /* ---------------------------------------------------------- undo and redo */
  // Snapshots of the patch before each change people make; answers stay as they are.
  const past = [], future = [];
  let lastParam = { key: '', at: 0 };
  function commit() {
    past.push(structuredClone(st.patch));
    if (past.length > 60) past.shift();
    future.length = 0;
    drawHistory();
  }
  /** A typed change counts once per block per pause, so undo steps back a word-run, not a letter. */
  function commitParam(id, key) {
    const now = Date.now(), k = `${id}:${key}`;
    if (lastParam.key !== k || now - lastParam.at > 1500) commit();
    lastParam = { key: k, at: now };
  }
  function undo() {
    if (!past.length) { flash(t('ai.pipesUi.nothingToUndo')); return; }
    future.push(structuredClone(st.patch));
    st.patch = past.pop();
    lastParam = { key: '', at: 0 };
    save(); drawAll(); flash(t('ai.pipesUi.undone'));
  }
  function redo() {
    if (!future.length) { flash(t('ai.pipesUi.nothingToRedo')); return; }
    past.push(structuredClone(st.patch));
    st.patch = future.pop();
    save(); drawAll(); flash(t('ai.pipesUi.redone'));
  }

  const svg = svgEl('svg', { class: 'np-wires', 'aria-hidden': 'true' });
  const field = h('div', { class: 'np-field' }, svg);
  const sizer = h('div', { class: 'np-sizer' }, field);
  const canvas = h('div', { class: 'np-canvas', tabindex: '-1', 'aria-label': t('ai.pipesUi.pipesCanvas') }, sizer);
  const inspector = h('div', { class: 'np-inspector', 'aria-live': 'polite' });
  const connBox = h('div', { class: 'np-conn', 'aria-live': 'polite' });
  const overview = svgEl('svg', { class: 'np-overview', role: 'img', 'aria-label': t('ai.pipesUi.overviewOfTheCanvasClick') });
  const status = h('p', { class: 'np-status', role: 'status' });
  const banner = h('div', { class: 'np-banner' });
  const els = new Map();
  const flash = (msg, action = null) => { status.replaceChildren(msg, action ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: action.do }, action.label) : ''); };
  /** A pointer's place on the canvas, in canvas units (whatever the zoom). */
  const at = (ev) => { const fr = field.getBoundingClientRect(); return { x: (ev.clientX - fr.left) / st.zoom, y: (ev.clientY - fr.top) / st.zoom }; };

  /* ---------------------------------------------------------- the Blocks panel */
  const trayBody = h('div', { class: 'np-tray-body' },
    GROUPS.map((g) => h('div', { class: 'np-group' },
      h('h4', {}, g),
      h('div', { class: 'np-chips' }, Object.entries(BLOCKS).filter(([, d]) => d.group === g).map(([type, d]) => {
        const kind = readsOf(type);
        const chip = h('button', { type: 'button', class: `np-chip t-${type}`, 'data-type': type, title: `${d.blurb}${kind === 'answer' ? `\n\n${t('ai.pipesUi.readsClaudesAnswer')}` : ''}\n\n${t('ai.tpl.dragOrClick')}` }, d.label, kind === 'answer' && h('span', { class: 'np-chip-kind', 'aria-hidden': 'true' }, t('ai.tpl.answerTag')));
        chip.addEventListener('pointerdown', (e) => dragNew(e, type, chip));
        chip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); add(type); } });
        return chip;
      })))));

  // Grey out the engines this org has no key for, and let the run say so on their blocks.
  fetchLanes().then((plan) => {
    lanes = plan?.lanes ?? null;
    for (const chip of trayBody.querySelectorAll('.np-chip')) {
      const lane = lanes?.find((l) => l.provider === ENGINE_OF[chip.dataset.type]);
      if (lane && !lane.ready) { chip.classList.add('off'); chip.title = `${lane.why}\n\n${chip.title}`; }
    }
    refresh();
  }, () => { /* no plan: every block stays as it was */ });

  /** Drag a new block out of the panel; a click without moving adds it at the next free spot in view. */
  function dragNew(e, type, chip) {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let ghost = null;
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!ghost) { ghost = h('div', { class: `np-ghost t-${type}` }, BLOCKS[type].label); document.body.append(ghost); }
      ghost.style.left = `${ev.clientX - 20}px`; ghost.style.top = `${ev.clientY - 14}px`;
      canvas.classList.toggle('drop', overCanvas(ev));
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      canvas.classList.remove('drop');
      if (!ghost) { add(type); chip.focus(); return; }
      ghost.remove();
      if (!overCanvas(ev)) return;
      const q = at(ev);
      add(type, Math.max(0, Math.round(q.x - 20)), Math.max(0, Math.round(q.y - 14)));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
  const overCanvas = (ev) => {
    const r = canvas.getBoundingClientRect();
    const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    return inside && !document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.dock-panel');
  };

  function add(type, x = null, y = null) {
    if (x == null) {
      const n = st.patch.blocks.length;
      x = Math.round(canvas.scrollLeft / st.zoom) + X0 + (n % 3) * CELL_X;
      y = Math.round(canvas.scrollTop / st.zoom) + 30 + (Math.floor(n / 3) % 3) * 220;
    }
    commit();
    const b = addBlock(st.patch, type, x, y);
    save(); drawAll(); select({ block: b.id });
    els.get(b.id)?.focus({ preventScroll: true });
    flash(t('ai.pipesUi.addedDragFromItsRight', { label: BLOCKS[type].label }));
  }

  /* ---------------------------------------------------------- blocks */
  function Block(b) {
    const d = BLOCKS[b.type];
    const set = (patch) => { commitParam(b.id, Object.keys(patch).join()); Object.assign(b.params, patch); save(); refresh(); };
    const reads = readsOf(b.type);
    const head = h('header', { class: 'np-head' },
      h('strong', {}, d.label),
      h('button', { type: 'button', class: 'np-x', 'aria-label': t('ai.pipesUi.remove2', { label: d.label }), title: t('ai.pipesUi.remove'), onclick: (e) => { e.stopPropagation(); drop(b.id); } }, icon('close', 11)));
    const sum = h('p', { class: 'np-sum' });
    const el = h('div', { class: `np-block t-${b.type}`, tabindex: '0', role: 'group', 'aria-label': t('ai.pipesUi.block', { label: d.label }), 'data-id': b.id, style: `left:${b.x}px;top:${b.y}px;width:${W}px` },
      d.ins !== 0 && h('span', { class: `np-in r-${reads}`, 'data-id': b.id, title: reads === 'answer' ? t('ai.pipesUi.inletReadsClaudesAnswer') : reads === 'prompt' ? t('ai.pipesUi.inletWhateverArrivesBecomesThe') : t('ai.pipesUi.inletTakesThePromptOr') }),
      head, h('div', { class: 'np-body' }, Controls(b, set)), sum,
      d.outs !== 0 && h('span', { class: 'np-out', 'data-id': b.id, title: t('ai.pipesUi.outletDragFromHereTo') }));
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.np-out,.np-x') && st.sel?.block !== b.id) select({ block: b.id }); });
    el.addEventListener('focusin', () => { if (st.sel?.block !== b.id) select({ block: b.id }); });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const step = e.shiftKey ? 40 : 10;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv) { e.preventDefault(); commitParam(b.id, 'move'); b.x = Math.max(0, b.x + mv[0]); b.y = Math.max(0, b.y + mv[1]); place(b); save(); }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(b.id); }
    });
    // Drag by the header. Nothing else redraws while it moves.
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.button !== 0) return;
      e.preventDefault();
      const start = { x: e.clientX, y: e.clientY, bx: b.x, by: b.y };
      let moved = false;
      head.setPointerCapture(e.pointerId);
      el.classList.add('moving');
      const move = (ev) => {
        if (!moved) { moved = true; commit(); }
        b.x = Math.max(0, Math.round(start.bx + (ev.clientX - start.x) / st.zoom));
        b.y = Math.max(0, Math.round(start.by + (ev.clientY - start.y) / st.zoom));
        place(b);
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); el.classList.remove('moving'); if (moved) save(); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    el.querySelector('.np-out')?.addEventListener('pointerdown', (e) => startPipe(e, b));
    return el;
  }

  function Controls(b, set) {
    const p = b.params;
    const area = (label, rows, extra = {}) => h('textarea', { class: 'textarea textarea-xs np-text', rows, 'aria-label': label, oninput: (e) => set({ text: e.target.value }), ...extra }, p.text);
    switch (b.type) {
      case 'prompt': return h('div', { class: 'np-col' }, area(t('ai.pipes.prompt'), 4, { placeholder: t('ai.pipesUi.askInYourOwnWords') }),
        h('button', { type: 'button', class: 'btn btn-xs np-play', title: t('ai.pipesUi.sendThisPromptDownIts'), onclick: () => play(b.id) }, icon('play', 11), t('ai.pipesUi.play')));
      case 'monitor': return h('div', { class: 'np-col' },
        h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.whatTheScopeShows'), onchange: (e) => set({ show: e.target.value }) },
          [['auto', t('ai.pipesUi.autoAnswerElseText')], ['text', t('ai.pipesUi.theText')], ['prompt', t('ai.pipesUi.thePromptSoFar')], ['answer', t('ai.pipesUi.theAnswer')]].map(([v, l]) => h('option', { value: v, selected: (p.show ?? 'auto') === v }, l))),
        h('pre', { class: 'np-scope', 'aria-live': 'polite' }));
      case 'note': return area(t('ai.pipes.note'), 8, { class: 'textarea textarea-xs np-text np-note-text', placeholder: t('ai.pipesUi.aNoteForWhoeverOpens') });
      case 'frame': return area(t('ai.pipesUi.instructionForClaude'), 3);
      case 'ontology': return h('div', { class: 'np-checks' }, PIPE_PACKS.map((k) => h('label', {},
        h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: p.packs.includes(k.id), onchange: (e) => set({ packs: e.target.checked ? [...p.packs, k.id] : p.packs.filter((x) => x !== k.id) }) }), k.label)));
      case 'guard': case 'scope': return h('select', { class: 'select select-xs', 'aria-label': t('ai.bench.sectorProfile'), onchange: (e) => set({ profile: e.target.value }) },
        Object.values(SECTOR_PROFILES).map((s) => h('option', { value: s.id, selected: p.profile === s.id }, t('ai.pipesUi.example', { label: s.label }))));
      case 'words': return h('div', { class: 'np-col' },
        h('input', { class: 'input input-xs', value: p.words, placeholder: t('ai.pipesUi.namesOrWordsCommaBetween'), 'aria-label': t('ai.pipesUi.wordsToFilter'), oninput: (e) => set({ words: e.target.value }) }),
        h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.whatToDo'), onchange: (e) => set({ mode: e.target.value }) },
          h('option', { value: 'mask', selected: p.mode !== 'stop' }, t('ai.pipesUi.maskEachOne')), h('option', { value: 'stop', selected: p.mode === 'stop' }, t('ai.pipesUi.stopThePipe'))));
      case 'rules': {
        const rules = env.rules ?? [];
        const count = (lv) => rules.filter((r) => r.level === lv).length;
        return h('p', { class: 'np-hint' }, rules.length ? `${t('ai.pipesUi.yourAiPolicyRedAmber', { count: count('block'), count2: count('stop'), count3: count('go') })} ` : t('ai.pipesUi.yourAiPolicyHasNo'), h('a', { href: '#rules' }, t('ai.main.ruleCards')));
      }
      case 'ground': return Num(t('ai.pipesUi.upTo'), 'max', 1, 40, t('ai.auto.pipesUi.perOntology'));
      case 'slice': return Num(t('ai.pipesUi.upTo'), 'max', 5, 80, 'things');
      case 'expand': return h('div', { class: 'np-col' }, Num(t('ai.auto.pipesUi.up'), 'up', 1, 5, t('ai.auto.pipesUi.broaderSteps')),
        h('label', { class: 'np-inline' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p.alt, onchange: (e) => set({ alt: e.target.checked }) }), t('ai.pipesUi.otherNamesToo')));
      case 'triples': return Num(t('ai.pipesUi.upTo'), 'max', 4, 60, 'triples');
      case 'cover': return h('div', { class: 'np-col' },
        h('input', { class: 'input input-xs', value: p.terms, placeholder: t('ai.pipesUi.termsItMustUseComma'), 'aria-label': t('ai.pipesUi.termsTheAnswerMustUse'), oninput: (e) => set({ terms: e.target.value }) }),
        h('label', { class: 'np-inline' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p.fromConcepts, onchange: (e) => set({ fromConcepts: e.target.checked }) }), t('ai.pipesUi.andThePromptsConcepts')));
      case 'cove': return Num(t('ai.pipesUi.upTo'), 'max', 1, 12, 'claims');
      case 'plain': return Num(t('ai.pipesUi.aimForGrade'), 'grade', 3, 16, '');
      case 'facts': return h('div', { class: 'np-checks' },
        [['narrator', t('ai.pipesUi.narratorFindingsAsCitedSentences')], ['verifier', t('ai.pipesUi.verifierKeepWhatChecksOut')]].map(([k, label]) => h('label', {},
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p[k], onchange: (e) => set({ [k]: e.target.checked }) }), label)));
      case 'claude': return h('div', { class: 'np-col' },
        h('button', { type: 'button', class: 'btn btn-xs btn-primary np-ask', onclick: () => askClaude(b.id) }, icon('sparkle', 12), t('ai.bench.askClaude')),
        h('small', { class: 'np-hint' }, t('ai.pipesUi.throughDashisProxyCheckedAnd')));
      case 'chatgpt': case 'gemini': {
        const pr = PROVIDERS[ENGINE_OF[b.type]];
        return h('div', { class: 'np-col' },
          h('button', { type: 'button', class: 'btn btn-xs btn-primary np-ask', onclick: () => askClaude(b.id) }, icon('sparkle', 12), t('ai.pipesUi.askEngine', { name: pr.name })),
          h('label', { class: 'np-inline np-terms' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p.terms, onchange: (e) => set({ terms: e.target.checked }) }), t('ai.pipesUi.acceptsTerms', { company: pr.company })),
          h('small', { class: 'np-hint' }, t('ai.pipesUi.onYourOwnKey', { company: pr.company })));
      }
      case 'compare': return h('small', { class: 'np-hint' }, t('ai.pipesUi.compareHint'));
      case 'deck': {
        const wrap = h('div', { class: 'np-col' });
        const draw = () => {
          const on = (id) => p.cards.includes(id);
          const extra = { short: () => Num(t('ai.pipesUi.under'), 'words', 5, 400, 'words'), lines: () => Num(t('ai.pipesUi.exactly'), 'lines', 1, 20, 'lines'),
            metaphor: () => h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.whereTheMetaphorComesFrom'), onchange: (e) => set({ theme: e.target.value }) }, Object.keys(THEMES).map((tt) => h('option', { value: tt, selected: p.theme === tt }, t('ai.pipesUi.fromThe', { tt })))),
            mention: () => h('input', { class: 'input input-xs', value: p.mention, placeholder: t('ai.pipesUi.whoOrWhatToMention'), 'aria-label': t('ai.pipesUi.mustMention'), oninput: (e) => set({ mention: e.target.value }) }),
            lipogram: () => h('label', { class: 'np-inline' }, t('ai.pipesUi.without'), h('input', { class: 'input input-xs np-letter', maxlength: 1, value: p.letter, 'aria-label': t('ai.pipesUi.letterToLeaveOut'), oninput: (e) => { if (e.target.value) set({ letter: e.target.value.toLowerCase() }); } })) };
          wrap.replaceChildren(h('div', { class: 'np-checks' }, Object.entries(CARDS).map(([id, c]) => h('label', {},
            h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: on(id), onchange: (e) => { set({ cards: e.target.checked ? [...p.cards, id] : p.cards.filter((x) => x !== id) }); draw(); } }), c.label))),
          ...Object.keys(extra).filter(on).map((id) => extra[id]()));
        };
        draw();
        return wrap;
      }
      case 'box': {
        const wrap = h('div', { class: 'np-col' });
        const draw = () => {
          const dims = parseDims(p.dims);
          const cov = coverage(dims, p.explored ?? []);
          wrap.replaceChildren(
            h('textarea', { class: 'textarea textarea-xs np-text', rows: 3, 'aria-label': t('ai.pipesUi.dimensionsOnePerLineName'), placeholder: t('ai.pipesUi.audienceParentsTeensChannelPoster'), oninput: (e) => { commitParam(b.id, 'dims'); p.dims = e.target.value; save(); refresh(); }, onchange: () => draw() }, p.dims),
            ...dims.map((d, i) => h('label', { class: 'np-inline np-dim' }, h('span', {}, d.name),
              h('select', { class: 'select select-xs', 'aria-label': d.name, onchange: (e) => set({ pick: { ...p.pick, [d.name]: e.target.value } }) },
                h('option', { value: '' }, t('ai.pipesUi.pick')),
                d.options.map((o, j) => h('option', { value: o, selected: p.pick?.[d.name] === o }, cov.byDim[i].options[j].n ? `${o} (${cov.byDim[i].options[j].n})` : o))))),
            dims.length > 0 && h('div', { class: 'np-inline' },
              h('button', { type: 'button', class: 'btn btn-xs', title: t('ai.pipesUi.pickACellInA'), onclick: () => { const n = nextCell(dims, p.explored ?? []); if (!n) { flash(t('ai.pipesUi.everyCellHasBeenExplored')); return; } set({ pick: n }); draw(); } }, icon('spark', 11), t('ai.pipesUi.next')),
              h('small', { class: 'np-hint' }, t('ai.pipesUi.ofExplored', { explored: cov.explored, total: cov.total }))));
        };
        draw();
        return wrap;
      }
      case 'role': return h('div', { class: 'np-col' },
        h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.role'), onchange: (e) => set({ role: e.target.value }) }, Object.entries(ROLES).map(([id, r]) => h('option', { value: id, selected: p.role === id }, r.label))),
        h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.autonomyLevel'), onchange: (e) => set({ level: Number(e.target.value) }) }, LADDER.map((l) => h('option', { value: l.n, selected: Number(p.level) === l.n }, `${l.n} · ${l.label}`))),
        h('small', { class: 'np-hint' }, t('ai.pipesUi.evenLevel5DoesntAct')));
      case 'agree': return h('div', { class: 'np-col' },
        Num(t('ai.pipesUi.ask'), 'n', 2, 5, 'times'),
        h('button', { type: 'button', class: 'btn btn-xs btn-primary np-ask', onclick: () => askClaude(b.id) }, icon('sparkle', 12), t('ai.bench.askClaude')),
        h('small', { class: 'np-hint' }));
      case 'answer': return h('div', { class: 'np-col' },
        h('div', { class: 'np-answer' }),
        h('button', { type: 'button', class: 'btn btn-xs btn-ghost np-clear', title: t('ai.pipesUi.clearThisScreenForgetThe'), onclick: () => clearScreen(b.id) }, icon('eraser', 11), t('ai.pipesUi.clear')));
      default: return null;
    }
    function Num(before, key, min, max, after) {
      return h('label', { class: 'np-inline' }, before, h('input', { type: 'number', class: 'input input-xs', min, max, value: p[key], 'aria-label': `${before} ${after}`.trim(), onchange: (e) => set({ [key]: Math.max(min, Math.min(max, Number(e.target.value) || min)) }) }), after);
    }
  }

  /* ---------------------------------------------------------- pipes */
  const portAt = (b, side) => ({ x: b.x + (side === 'out' ? W : 0), y: b.y + PORT_Y });
  const curve = (a, z) => {
    const dx = Math.max(40, Math.abs(z.x - a.x) / 2);
    return `M${a.x},${a.y} C${a.x + dx},${a.y} ${z.x - dx},${z.y} ${z.x},${z.y}`;
  };
  let ghostWire = null;
  function startPipe(e, b) {
    e.preventDefault(); e.stopPropagation();
    const from = portAt(b, 'out');
    ghostWire = svgEl('path', { class: 'np-wire ghost' });
    svg.append(ghostWire);
    const move = (ev) => { ghostWire.setAttribute('d', curve(from, at(ev))); };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      ghostWire?.remove(); ghostWire = null;
      const target = /** @type {HTMLElement | null} */ (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.np-block'));
      const to = target?.dataset.id;
      if (!to || to === b.id) return;
      const why = cantPipe(st.patch, b.id, to);
      if (why) { flash(why); return; }
      commit();
      pipe(st.patch, b.id, to);
      save(); refresh(); select({ pipe: [b.id, to] });
      const info = wireInfo(st.patch, b.id, to);
      flash(info.warn || t('ai.pipesUi.pipedInto', { from: info.from, to: info.to }));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  function drawWires() {
    const byId = new Map(st.patch.blocks.map((b) => [b.id, b]));
    const keep = ghostWire;
    svg.replaceChildren();
    for (const p of st.patch.pipes) {
      const a = byId.get(p.from), z = byId.get(p.to);
      if (!a || !z) continue;
      const d = curve(portAt(a, 'out'), portAt(z, 'in'));
      const pk = result.out[p.from];
      const info = wireInfo(st.patch, p.from, p.to, pk);
      const on = st.sel?.pipe && st.sel.pipe[0] === p.from && st.sel.pipe[1] === p.to;
      const line = svgEl('path', { d, class: `np-wire k-${info.kind}${pk?.stopped ? ' stopped' : ''}${info.warn ? ' warn' : ''}${on ? ' on' : ''}` });
      const hit = svgEl('path', { d, class: 'np-wire-hit' });
      hit.addEventListener('pointerdown', (e) => { e.stopPropagation(); select({ pipe: [p.from, p.to] }); });
      hit.addEventListener('dblclick', () => { commit(); unpipe(st.patch, p.from, p.to); st.sel = null; save(); refresh(); });
      svg.append(line, hit);
      if (info.warn) {
        // A small mark halfway along, so a pipe that can't do anything yet is easy to spot.
        const mx = (portAt(a, 'out').x + portAt(z, 'in').x) / 2, my = (portAt(a, 'out').y + portAt(z, 'in').y) / 2;
        const mark = svgEl('g', { class: 'np-wire-mark', transform: `translate(${mx},${my})` });
        mark.append(svgEl('circle', { r: 8 }), Object.assign(svgEl('text', { 'text-anchor': 'middle', dy: '4' }), { textContent: '!' }));
        mark.addEventListener('pointerdown', (e) => { e.stopPropagation(); select({ pipe: [p.from, p.to] }); });
        svg.append(mark);
      }
    }
    if (keep) svg.append(keep);
    const z = st.zoom;
    const wMax = Math.max(canvas.clientWidth / z - 2, ...st.patch.blocks.map((b) => b.x + W + 120));
    const hMax = Math.max(canvas.clientHeight / z - 2, ...st.patch.blocks.map((b) => b.y + (els.get(b.id)?.offsetHeight ?? 160) + 120));
    field.style.width = `${wMax}px`; field.style.height = `${hMax}px`;
    field.style.transform = `scale(${z})`;
    sizer.style.width = `${Math.ceil(wMax * z)}px`; sizer.style.height = `${Math.ceil(hMax * z)}px`;
    svg.setAttribute('width', String(wMax)); svg.setAttribute('height', String(hMax));
    paintPorts();
    drawOverview();
    drawConn();
  }

  /** Outlets take the colour of what they carry: green for the prompt, violet once Claude has answered above them. */
  function paintPorts() {
    for (const b of st.patch.blocks) els.get(b.id)?.querySelector('.np-out')?.setAttribute('data-kind', carries(st.patch, b.id));
  }

  function place(b) {
    const el = els.get(b.id);
    if (el) { el.style.left = `${b.x}px`; el.style.top = `${b.y}px`; }
    drawWires();
  }

  /* ---------------------------------------------------------- zoom, pan, fit */
  const zoomWord = h('button', { type: 'button', class: 'btn btn-xs btn-ghost np-zoomword', title: t('ai.pipesUi.backTo1000'), onclick: () => zoomTo(1) }, '100%');
  /** Zoom to z, keeping the canvas point under (cx, cy) (or the middle) where it is. */
  function zoomTo(z, cx = null, cy = null) {
    const next = Math.min(ZMAX, Math.max(ZMIN, Math.round(z * 100) / 100));
    const r = canvas.getBoundingClientRect();
    const ox = (cx ?? r.left + r.width / 2) - r.left, oy = (cy ?? r.top + r.height / 2) - r.top;
    const px = (canvas.scrollLeft + ox) / st.zoom, py = (canvas.scrollTop + oy) / st.zoom;
    st.zoom = next;
    drawWires();
    canvas.scrollLeft = px * next - ox; canvas.scrollTop = py * next - oy;
    zoomWord.textContent = `${Math.round(next * 100)}%`;
    save();
  }
  /** Fit every block in view. */
  function fit() {
    const b = boundsOf(st.patch, W, (x) => els.get(x.id)?.offsetHeight ?? 160);
    if (!b.w) { zoomTo(1); canvas.scrollTo({ left: 0, top: 0 }); return; }
    // Leave room for the panels docked at either edge, so no block ends up under one.
    const col = (side) => { const c = stage.querySelector(`.dock-${side}`); return c && c.childElementCount ? c.getBoundingClientRect().width + 20 : 0; };
    const left = col('left'), right = col('right'), pad = 32;
    const z = Math.min(1, (canvas.clientWidth - left - right - pad * 2) / b.w, (canvas.clientHeight - pad * 2) / b.h);
    zoomTo(z);
    canvas.scrollLeft = b.x * st.zoom - pad - left; canvas.scrollTop = b.y * st.zoom - pad;
    // Near the top-left the canvas can't scroll further, so shift the blocks right instead.
    if (canvas.scrollLeft < 1 && b.x * st.zoom < left + pad) {
      const dx = Math.ceil((left + pad) / st.zoom - b.x);
      for (const x of st.patch.blocks) x.x += dx;
      save();
      for (const x of st.patch.blocks) { const e = els.get(x.id); if (e) e.style.left = `${x.x}px`; }
      drawWires();
    }
    drawOverview();
  }
  canvas.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomTo(st.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
  }, { passive: false });
  // Drag the empty canvas to pan; a click without moving clears the selection.
  canvas.addEventListener('pointerdown', (e) => {
    if (!(e.target === canvas || e.target === field || e.target === sizer || e.target === svg)) return;
    if (e.button !== 0 && e.button !== 1) return;
    const start = { x: e.clientX, y: e.clientY, l: canvas.scrollLeft, t: canvas.scrollTop };
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      if (!moved) { moved = true; canvas.classList.add('panning'); }
      canvas.scrollLeft = start.l - (ev.clientX - start.x); canvas.scrollTop = start.t - (ev.clientY - start.y);
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      canvas.classList.remove('panning');
      if (!moved) select(null);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  canvas.addEventListener('scroll', () => drawOverview(), { passive: true });

  /* ---------------------------------------------------------- the Overview panel */
  function drawOverview() {
    const fw = parseFloat(field.style.width) || 1, fh = parseFloat(field.style.height) || 1;
    overview.setAttribute('viewBox', `0 0 ${fw} ${fh}`);
    overview.replaceChildren();
    for (const b of st.patch.blocks) overview.append(svgEl('rect', { x: b.x, y: b.y, width: W, height: els.get(b.id)?.offsetHeight ?? 160, rx: 6, class: `np-ov-block t-${b.type}${st.sel?.block === b.id ? ' on' : ''}` }));
    const z = st.zoom;
    overview.append(svgEl('rect', { x: canvas.scrollLeft / z, y: canvas.scrollTop / z, width: canvas.clientWidth / z, height: canvas.clientHeight / z, class: 'np-ov-view' }));
  }
  overview.addEventListener('pointerdown', (e) => {
    const go = (ev) => {
      const r = overview.getBoundingClientRect();
      const fw = parseFloat(field.style.width) || 1, fh = parseFloat(field.style.height) || 1;
      const s = Math.min(r.width / fw, r.height / fh);
      const ox = (r.width - fw * s) / 2, oy = (r.height - fh * s) / 2;
      const x = (ev.clientX - r.left - ox) / s, y = (ev.clientY - r.top - oy) / s;
      canvas.scrollLeft = x * st.zoom - canvas.clientWidth / 2; canvas.scrollTop = y * st.zoom - canvas.clientHeight / 2;
    };
    go(e);
    const up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); };
    addEventListener('pointermove', go);
    addEventListener('pointerup', up);
  });

  /* ---------------------------------------------------------- the Connection panel */
  function drawConn() {
    const sel = st.sel?.pipe;
    if (!sel) {
      const all = st.patch.pipes.map((p) => ({ p, info: wireInfo(st.patch, p.from, p.to, result.out[p.from]) }));
      const warn = all.filter((x) => x.info.warn);
      connBox.replaceChildren(
        h('p', { class: 'np-lede' }, all.length ? `${plural(all.length, 'pipe')}${warn.length ? t('ai.auto.pipesUi.toLookAt', { length: warn.length }) : ''}. ${t('ai.pipesUi.pickOneToSeeWhatFlows')}` : t('ai.pipesUi.noPipesYetDragFrom')),
        h('ul', { class: 'np-conn-list' }, [...warn, ...all.filter((x) => !x.info.warn)].slice(0, 14).map(({ p, info }) => h('li', {},
          h('button', { type: 'button', class: `np-conn-row k-${info.kind}${info.warn ? ' warn' : ''}${info.stopped ? ' stopped' : ''}`, onclick: () => select({ pipe: [p.from, p.to] }) },
            h('i', { 'aria-hidden': 'true' }), `${info.from} → ${info.to}`, info.warn ? h('small', {}, t('ai.pipesUi.cantUseItYet')) : info.stopped ? h('small', {}, t('ai.tpl.stopped')) : null)))),
        h('div', { class: 'np-legend' },
          h('span', { class: 'k-prompt' }, h('i', { 'aria-hidden': 'true' }), t('ai.pipes.prompt')),
          h('span', { class: 'k-answer' }, h('i', { 'aria-hidden': 'true' }), t('ai.main.answer')),
          h('span', { class: 'warn' }, h('i', { 'aria-hidden': 'true' }), t('ai.pipesUi.cantUseItYet2')),
          h('span', { class: 'stopped' }, h('i', { 'aria-hidden': 'true' }), t('ai.pipesUi.stopped'))));
      return;
    }
    const [f, tt] = sel;
    const info = wireInfo(st.patch, f, tt, result.out[f]);
    const insertable = Object.entries(BLOCKS).filter(([, d]) => d.ins !== 0 && d.outs !== 0);
    const pick = h('select', { class: 'select select-xs', 'aria-label': t('ai.pipesUi.blockToPutInThe') },
      h('option', { value: '' }, t('ai.pipesUi.putABlockInThe')),
      GROUPS.map((g) => h('optgroup', { label: g }, insertable.filter(([, d]) => d.group === g).map(([type, d]) => h('option', { value: type }, d.label)))));
    pick.addEventListener('change', () => {
      const type = pick.value;
      if (!type) return;
      commit();
      const b = insertBetween(st.patch, f, tt, type);
      if (typeof b === 'string') { past.pop(); flash(b); return; }
      save(); drawAll(); select({ block: b.id });
      flash(`Put ${BLOCKS[type].label} in the middle of the pipe.`);
    });
    connBox.replaceChildren(
      h('h3', { class: 'np-conn-head' }, info.from, h('span', { 'aria-hidden': 'true' }, ' → '), info.to),
      h('p', { class: `np-conn-kind k-${info.kind}${info.stopped ? ' stopped' : ''}` }, h('i', { 'aria-hidden': 'true' }), info.stopped ? t('ai.pipesUi.stoppedNothingGoesOnUntil') : KIND_WORD[info.kind]),
      info.warn && h('p', { class: 'np-conn-warn' }, icon('alert', 13), info.warn),
      info.does && h('p', { class: 'np-conn-does' }, h('b', {}, t('ai.pipesUi.atTheFarEnd')), info.does),
      h('div', { class: 'np-conn-counts' }, info.counts.length ? info.counts.map(([n, w]) => h('span', {}, plural(n, w))) : h('span', { class: 'muted' }, t('ai.pipesUi.nothingHasFlowedYet'))),
      h('div', { class: 'np-conn-actions' },
        pick,
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { commit(); unpipe(st.patch, f, tt); st.sel = null; save(); refresh(); flash(t('ai.pipesUi.pipeRemoved'), { label: t('ai.pipesUi.undo'), do: undo }); } }, icon('close', 11), t('ai.pipesUi.removePipe')),
        h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => select(null) }, t('ai.pipesUi.allPipes'))));
  }

  /* ---------------------------------------------------------- selection and the Inspector */
  function select(sel) {
    st.sel = sel;
    for (const [id, el] of els) el.classList.toggle('on', sel?.block === id);
    drawWires();
    drawInspector();
  }

  function drop(id) {
    const b = st.patch.blocks.find((x) => x.id === id);
    commit();
    removeBlock(st.patch, id);
    delete st.answers[id];
    if (st.sel?.block === id) st.sel = null;
    save(); drawAll();
    flash(t('ai.tpl.removed', { what: BLOCKS[b?.type]?.label ?? t('ai.tpl.theBlock') }), { label: t('ai.pipesUi.undo'), do: undo });
  }

  function drawInspector() {
    const sel = st.sel;
    if (sel?.pipe) {
      const [f, tt] = sel.pipe;
      const A = st.patch.blocks.find((b) => b.id === f), Z = st.patch.blocks.find((b) => b.id === tt);
      inspector.replaceChildren(h('h3', {}, t('ai.pipesUi.pipe')), h('p', { class: 'np-lede' }, `${BLOCKS[A.type].label} → ${BLOCKS[Z.type].label}`),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { unpipe(st.patch, f, tt); st.sel = null; save(); refresh(); } }, icon('close', 11), t('ai.pipesUi.removeThisPipe')),
        h('h4', { class: 'np-flows' }, t('ai.pipesUi.whatFlowsAlongIt')), Packet(result.out[f]));
      return;
    }
    const b = st.patch.blocks.find((x) => x.id === sel?.block);
    if (!b) {
      inspector.replaceChildren(h('p', { class: 'np-lede' }, t('ai.pipesUi.pickABlockOrA')),
        h('ol', { class: 'np-how' },
          h('li', {}, t('ai.pipesUi.dragBlocksOutOfThe')),
          h('li', {}, t('ai.pipesUi.dragFromABlocksRight')),
          h('li', {}, t('ai.pipesUi.thePromptFlowsAlongThe')),
          h('li', {}, t('ai.pipesUi.loadAScenarioToLearn'))),
        h('p', { class: 'nsx-note' }, t('ai.pipesUi.testingAndDevKeptIn')));
      return;
    }
    const d = BLOCKS[b.type];
    const others = st.patch.blocks.filter((x) => x.id !== b.id && BLOCKS[x.type].ins !== 0);
    const sends = d.outs !== 0 && others.length > 0 && h('details', { class: 'np-sends' }, h('summary', {}, t('ai.pipesUi.sendsTo', { n: st.patch.pipes.filter((p) => p.from === b.id).length })),
      others.map((x) => {
        const joined = st.patch.pipes.some((p) => p.from === b.id && p.to === x.id);
        const why = joined ? '' : cantPipe(st.patch, b.id, x.id);
        return h('label', { title: why },
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: joined, disabled: !joined && !!why, onchange: (e) => {
            if (e.target.checked) { const r = pipe(st.patch, b.id, x.id); if (r !== true) flash(r); } else unpipe(st.patch, b.id, x.id);
            save(); refresh();
          } }), `${BLOCKS[x.type].label}${hint(x)}`);
      }));
    const sum = result.summary[b.id];
    inspector.replaceChildren(h('h3', { class: `np-ihead t-${b.type}` }, d.label),
      sum?.text ? h('p', { class: `np-sum ${sum.level}` }, sum.text) : null,
      h('p', { class: 'nsx-note' }, d.blurb), sends || null,
      b.type !== 'note' && h('h4', { class: 'np-flows' }, t('ai.pipesUi.whatItSendsOn')), b.type !== 'note' && Packet(result.out[b.id], b));
  }
  const hint = (x) => (x.params?.text ? ` · ${String(x.params.text).slice(0, 22)}…` : x.params?.profile ? ` · ${x.params.profile}` : '');

  /** What flows out of a block, in plain sections. */
  function Packet(p, b) {
    if (!p) return h('p', { class: 'nsx-note' }, t('ai.pipesUi.nothingHasReachedHereYet'));
    const sec = (title, body) => body && h('section', { class: 'np-sec' }, h('h4', {}, title), body);
    const byPack = new Map();
    for (const c of p.concepts) byPack.set(c.short, [...(byPack.get(c.short) ?? []), c]);
    return h('div', { class: 'np-packet' },
      p.stopped && h('p', { class: 'np-stopped' }, icon('lock', 12), t('ai.pipesUi.stoppedThisWontGoTo')),
      sec(t('ai.pipesUi.text'), p.text ? h('pre', { class: 'np-pre' }, p.text) : null),
      sec(t('ai.pipesUi.concepts'), byPack.size ? h('div', {}, [...byPack].map(([short, cs]) => h('div', { class: 'nsx-tagrow' }, h('span', { class: 'nsx-tagpack' }, short),
        cs.slice(0, 18).map((c) => h('span', { class: 'nsx-tag prompt', title: [c.path?.join(' › '), c.def].filter(Boolean).join('\n') }, c.label, c.via ? ` ${t('ai.pipesUi.via', { via: c.via })}` : ''))))) : null),
      sec(t('ai.pipesUi.fromYourFacts'), p.context.length ? h('ol', {}, p.context.slice(0, 12).map((l) => h('li', {}, l))) : null),
      sec(t('ai.pipesUi.instructionsForClaude'), p.frames.length ? h('div', { class: 'np-col' }, p.frames.map((l) => h('pre', { class: 'np-pre' }, l))) : null),
      sec(t('ai.pipesUi.notes'), p.notes.length ? h('ul', { class: 'np-notes' }, p.notes.map((n) => h('li', { class: n.level }, h('b', {}, `${n.block} · ${LEVEL_WORD[n.level] ?? n.level}`), ' ', n.msg))) : null),
      ASKS.has(b?.type) && sec(t('ai.bench.thePromptClaudeGets'), h('pre', { class: 'np-pre' }, p.prompt || t('ai.pipesUi.empty'))),
      sec(t('ai.main.answer'), p.answerSet?.length > 1 ? AnswerSet(p) : p.answer != null ? AnswerText(p) : null),
      p.grade != null && sec(t('ai.pipesUi.readingGrade'), h('p', {}, String(p.grade))));
  }

  function AnswerText(p) {
    const flagsBy = new Map();
    for (const f of p.flags) flagsBy.set(f.line, [...(flagsBy.get(f.line) ?? []), f]);
    const whole = flagsBy.get('') ?? [];
    return h('div', {},
      whole.length > 0 && h('ul', { class: 'np-whole' }, whole.map((f) => h('li', {}, h('b', {}, f.by), ' · ', f.why))),
      h('ol', { class: 'np-answer-lines' }, p.answer.split(/\n+/).filter((l) => l.trim()).map((line) => {
        const clean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
        const fs = [...(flagsBy.get(clean) ?? []), ...[...flagsBy].filter(([k]) => k && k !== clean && clean.includes(k)).flatMap(([, v]) => v)];
        return h('li', { class: fs.length ? 'flag' : '' }, clean, fs.map((f) => h('small', {}, ` · ${f.by}: ${f.why}`)));
      })));
  }

  /** A Compare block's set of answers (alpha 0.10): one column per engine, the agreement, and the lines only one engine said. */
  function AnswerSet(p) {
    const a = p.agreement;
    return h('div', { class: 'np-set' },
      a && h('p', { class: `np-set-agree ${a.low ? 'low' : ''}` }, h('b', {}, `${Math.round(a.score * 100)}%`), ' ', a.low ? t('ai.compare.agreeLow') : t('ai.compare.agreeOk')),
      p.answerSet.map((x) => h('section', { class: `np-set-one e-${x.provider}` },
        h('h5', {}, x.name),
        h('div', { class: 'np-set-text' }, x.text),
        x.only.length > 0 && h('div', { class: 'np-set-only' }, h('small', {}, t('ai.compare.onlyThisOne', { name: x.name })), h('ul', {}, x.only.slice(0, 4).map((l) => h('li', {}, l)))))));
  }

  /* ---------------------------------------------------------- Claude */
  async function askClaude(id) {
    if (st.asking.has(id)) return;
    const p = result.out[id];
    if (!p || p.stopped) { flash(t('ai.pipesUi.aBlockStoppedThisPipe')); return; }
    if (!p.prompt.trim()) { flash(t('ai.pipesUi.nothingReachesClaudeYetPipe')); return; }
    const blk = st.patch.blocks.find((x) => x.id === id);
    const provider = ENGINE_OF[blk?.type] ?? 'anthropic';
    const name = PROVIDERS[provider].name;
    const lane = lanes?.find((l) => l.provider === provider);
    if (lane && !lane.ready) { flash(lane.why); return; }
    if (provider !== 'anthropic' && !blk.params?.terms) { flash(t('ai.pipesUi.tickTermsFirst', { company: PROVIDERS[provider].company })); return; }
    st.asking.add(id); paint();
    if (blk?.type === 'agree') return askAgree(id, p, Math.min(5, Math.max(2, Number(blk.params?.n) || 3)));
    flash(provider === 'anthropic' ? t('ai.pipesUi.askingClaudeThroughDashisServer') : t('ai.pipesUi.askingEngine', { name }));
    try {
      const { request: r } = await ask({ prompt: p.prompt, purpose: t('ai.pipesUi.nsAiLabPipes', { slice: p.text.slice(0, 80) }), plugin: 'sandbox', task: 'sandbox', provider, acceptTerms: provider !== 'anthropic' && !!blk.params?.terms });
      const note = r.status === 'held' ? t('ai.pipesUi.waitingForReviewInAi') : r.status === 'blocked' ? (r.findings?.find((f) => f.level === 'block')?.note ?? t('ai.pipesUi.theProxysChecksStoppedThis')) : r.status === 'failed' ? (r.note ?? t('ai.pipesUi.claudeCouldntAnswerTryAgain')) : '';
      st.answers[id] = { prompt: p.prompt, text: r.reply ?? '', status: r.status, note, mocked: String(r.engine ?? '').includes('mocked'), at: new Date().toISOString() };
      if (r.status === 'answered') explored(id);
      flash(r.status === 'answered' ? `${provider === 'anthropic' ? t('ai.tpl.claudeAnswered') : t('ai.pipesUi.engineAnswered', { name })}${st.answers[id].mocked ? ` ${t('ai.pipesUi.mockedNoKeyHere')}` : ''}.` : note);
    } catch (e) {
      st.answers[id] = { prompt: p.prompt, text: '', status: 'failed', note: e.message };
      flash(e.message);
    }
    st.asking.delete(id);
    save(); await refresh();
  }
  /** A Possibility box above an answered Claude counts its cell as explored, and its block redraws to show it. */
  function explored(id) {
    for (const bid of markExplored(st.patch, id)) { const b = st.patch.blocks.find((x) => x.id === bid); const el = els.get(bid); if (b && el) el.querySelector('.np-body')?.replaceChildren(Controls(b, (patch) => { commitParam(b.id, Object.keys(patch).join()); Object.assign(b.params, patch); save(); refresh(); })); }
  }
  /** Agreement: ask the same prompt n times, one after another, and keep every answer. Stops at the first that isn't answered. */
  async function askAgree(id, p, n) {
    const texts = [];
    let last = null, mocked = false;
    try {
      for (let i = 0; i < n; i++) {
        flash(t('ai.pipesUi.askingClaudeOf', { num: String(i + 1), n }));
        const { request: r } = await ask({ prompt: p.prompt, purpose: t('ai.pipesUi.nsAiLabPipesAgreement', { num: String(i + 1), n, slice: p.text.slice(0, 70) }), plugin: 'sandbox', task: 'sandbox', provider: 'anthropic' });
        last = r;
        if (r.status !== 'answered') break;
        texts.push(r.reply ?? '');
        mocked ||= String(r.engine ?? '').includes('mocked');
      }
      const ok = texts.length === n;
      const note = ok ? '' : last?.status === 'held' ? t('ai.pipesUi.waitingForReviewInAi') : last?.status === 'blocked' ? (last.findings?.find((f) => f.level === 'block')?.note ?? t('ai.pipesUi.theProxysChecksStoppedThis')) : (last?.note ?? t('ai.pipesUi.claudeCouldntAnswerEveryTime'));
      st.answers[id] = { prompt: p.prompt, texts, text: texts[0] ?? '', status: ok ? 'answered' : last?.status ?? 'failed', note, mocked, at: new Date().toISOString() };
      if (ok) explored(id);
      flash(ok ? `${t('ai.tpl.claudeAnsweredN', { n })}${mocked ? ` ${t('ai.pipesUi.mockedNoKeyHereSo')}` : ''}.` : note);
    } catch (e) {
      st.answers[id] = { prompt: p.prompt, texts, text: '', status: 'failed', note: e.message };
      flash(e.message);
    }
    st.asking.delete(id);
    save(); await refresh();
  }
  /** Ask Claude blocks in flow order, each after the one before has answered, so a second Claude sees the first's answer. */
  async function askAll(only = null) {
    const order = flowOrder(st.patch).map((id) => st.patch.blocks.find((b) => b.id === id)).filter((b) => ASKS.has(b?.type) && (!only || only.has(b.id)));
    if (!order.length) { flash(only ? t('ai.pipesUi.thisPromptDoesntReachA') : t('ai.pipesUi.theresNoClaudeBlockOn')); return; }
    for (const b of order) { await refresh(); if (!result.out[b.id]?.stopped && result.out[b.id]?.prompt.trim()) await askClaude(b.id); }
  }
  /** Play: forget the answers downstream of a prompt (or of every prompt), then ask again from the top. */
  async function play(promptId = null) {
    const below = promptId ? reach(st.patch, promptId) : new Set(st.patch.blocks.map((b) => b.id));
    for (const id of below) delete st.answers[id];
    save();
    flash(t('ai.pipesUi.playingSendingThePromptDown'));
    await askAll(below);
  }
  /** Reset: forget every answer; the symbolic blocks run again at once. */
  function reset() { st.answers = {}; save(); refresh(); flash(t('ai.pipesUi.resetAnswersClearedReadyTo')); }
  /** Clear one Answer block's screen: forget the answers of the Claude blocks that feed it. */
  function clearScreen(id) {
    const above = [...reach(st.patch, id, { up: true })].filter((x) => ASKS.has(st.patch.blocks.find((b) => b.id === x)?.type));
    if (!above.some((x) => st.answers[x])) { flash(t('ai.pipesUi.nothingToClearHere')); return; }
    for (const x of above) delete st.answers[x];
    save(); refresh(); flash(t('ai.pipesUi.screenCleared'));
  }

  /* ---------------------------------------------------------- drawing */
  let pending = 0;
  async function refresh() {
    const n = ++pending;
    const r = await runPipes(st.patch, { ...env, answers: st.answers, lanes });
    if (n !== pending) return;
    result = r;
    paint();
    drawWires();
    drawInspector();
  }
  function paint() {
    for (const b of st.patch.blocks) {
      const el = els.get(b.id);
      if (!el) continue;
      const s = result.summary[b.id];
      const sum = el.querySelector('.np-sum');
      const asking = st.asking.has(b.id);
      sum.textContent = asking ? t('ai.pipesUi.asking') : s?.text ?? '';
      sum.className = `np-sum ${asking ? 'note' : s?.level ?? ''}`;
      el.classList.toggle('stopped', s?.level === 'stop');
      if (b.type === 'answer') {
        const p = result.out[b.id];
        el.querySelector('.np-answer')?.replaceChildren(p?.answerSet?.length > 1 ? AnswerSet(p) : p?.answer != null ? AnswerText(p) : h('p', { class: 'nsx-note' }, p?.stopped ? t('ai.pipesUi.stoppedBeforeClaude') : t('ai.pipesUi.theAnswerShowsHereOnce')));
      }
      if (b.type === 'monitor') {
        const scope = el.querySelector('.np-scope');
        if (scope) scope.textContent = result.out[b.id]?.scoped || '…';
      }
      if (b.type === 'answer') {
        const btn = el.querySelector('.np-clear');
        if (btn) btn.disabled = result.out[b.id]?.answer == null;
      }
      if (b.type === 'agree') {
        const btn = el.querySelector('.np-ask');
        if (btn) btn.disabled = asking || !!result.out[b.id]?.stopped;
        const n = b.params?.n ?? 3;
        const hintEl = el.querySelector('.np-hint');
        if (hintEl) hintEl.textContent = t('ai.pipesUi.asksTimesAboutTheTokens', { n, n2: n });
      }
      if (b.type === 'claude' || b.type === 'chatgpt' || b.type === 'gemini') {
        const lane = lanes?.find((l) => l.provider === ENGINE_OF[b.type]);
        el.classList.toggle('np-off', !!lane && !lane.ready);
        const btn = el.querySelector('.np-ask');
        if (btn) btn.disabled = asking || !!result.out[b.id]?.stopped;
        const hintEl = el.querySelector('.np-hint');
        if (hintEl) hintEl.textContent = lane && !lane.ready ? lane.why : st.answers[b.id]?.mocked ? t('ai.pipesUi.answeredByTheMockNo') : b.type === 'claude' ? t('ai.pipesUi.throughDashisProxyCheckedAnd') : t('ai.pipesUi.onYourOwnKey', { company: PROVIDERS[ENGINE_OF[b.type]].company });
      }
    }
  }
  function drawBanner() {
    const sc = SCENARIOS.find((x) => x.id === st.patch.scenario);
    banner.hidden = !sc;
    if (sc) banner.replaceChildren(h('b', {}, sc.title), h('span', {}, sc.learn), h('button', { type: 'button', class: 'np-x', 'aria-label': t('ai.pipesUi.hideTheScenarioNote'), onclick: () => { delete st.patch.scenario; save(); drawBanner(); } }, icon('close', 11)));
  }
  function drawAll() {
    for (const el of els.values()) el.remove();
    els.clear();
    for (const b of st.patch.blocks) { const el = Block(b); els.set(b.id, el); field.append(el); }
    drawBanner();
    select(st.sel && (st.sel.pipe ? st.patch.pipes.some((p) => p.from === st.sel.pipe[0] && p.to === st.sel.pipe[1]) : st.patch.blocks.some((b) => b.id === st.sel.block)) ? st.sel : null);
    drawHistory();
    refresh();
  }

  function replace(next, msg) {
    commit();
    st.patch = next; st.answers = {}; st.sel = null;
    save(); drawAll();
    requestAnimationFrame(() => fit());
    flash(msg, { label: t('ai.pipesUi.undo'), do: undo });
  }

  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel?.pipe && !e.target.closest('input,textarea,select')) { commit(); unpipe(st.patch, ...st.sel.pipe); st.sel = null; save(); refresh(); }
  });
  // Keys for the whole editor, while it's on screen and nobody is typing.
  addEventListener('keydown', (e) => {
    if (!el.isConnected || el.offsetParent === null) return;
    if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(st.zoom * 1.2); } else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(st.zoom / 1.2); } else if (e.key === '0') { e.preventDefault(); zoomTo(1); } else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); fit(); }
  });

  /* ---------------------------------------------------------- the bar */
  const undoBtn = h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('ai.pipesUi.undoCtrlZ'), 'aria-label': t('ai.pipesUi.undo'), onclick: () => undo() }, icon('undo', 14));
  const redoBtn = h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('ai.pipesUi.redoShiftCtrlZ'), 'aria-label': t('ai.pipesUi.redo'), onclick: () => redo() }, icon('redo', 14));
  function drawHistory() { undoBtn.disabled = !past.length; redoBtn.disabled = !future.length; }
  const transport = h('div', { class: 'np-transport', role: 'group', 'aria-label': t('ai.pipesUi.playAndReset') },
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', title: t('ai.pipesUi.playSendEveryPromptDown'), onclick: () => play() }, icon('play', 13), t('ai.pipesUi.play')),
    h('button', { type: 'button', class: 'btn btn-sm', title: t('ai.pipesUi.resetClearEveryAnswer'), onclick: () => reset() }, icon('eraser', 13), t('ai.pipesUi.reset')));
  const viewTools = h('div', { class: 'np-viewtools', role: 'group', 'aria-label': t('ai.pipesUi.historyAndZoom') },
    undoBtn, redoBtn, h('span', { class: 'np-sep', 'aria-hidden': 'true' }),
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('ai.pipesUi.zoomOut'), 'aria-label': t('ai.pipesUi.zoomOut2'), onclick: () => zoomTo(st.zoom / 1.2) }, icon('M5 12 H19', 14)),
    zoomWord,
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('ai.pipesUi.zoomIn'), 'aria-label': t('ai.pipesUi.zoomIn2'), onclick: () => zoomTo(st.zoom * 1.2) }, icon('plus', 14)),
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('ai.pipesUi.fitEveryBlockInView'), onclick: () => fit() }, icon('fit', 14), t('ai.pipesUi.fit')));

  const stage = h('div', { class: 'np-stage' }, canvas);
  const dock = DockPanels(stage, [
    { id: 'blocks', title: t('ai.pipesUi.blocks'), body: trayBody, dock: 'left', width: 158 },
    { id: 'conn', title: t('ai.pipesUi.connection'), body: connBox, dock: 'right', width: 264 },
    { id: 'overview', title: t('ai.pipesUi.overview'), body: overview, dock: 'right', width: 200 },
  ], { key: PANELS });
  const panelsMenu = h('details', { class: 'np-panels' },
    h('summary', { class: 'btn btn-xs btn-ghost' }, icon('sidebar', 14), t('ai.pipesUi.panels')),
    h('div', { class: 'np-panels-menu' },
      dock.panels.map((pn) => h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !dock.state[pn.id].hidden, onchange: (e) => dock.toggle(pn.id, e.target.checked) }), pn.title)),
      h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { for (const pn of dock.panels) dock.toggle(pn.id, true); dock.tidy(); panelsMenu.open = false; for (const c of panelsMenu.querySelectorAll('input')) c.checked = true; } }, t('ai.pipesUi.putThemAllBack'))));
  panelsMenu.addEventListener('toggle', () => { if (panelsMenu.open) panelsMenu.querySelectorAll('input').forEach((c, i) => { c.checked = !dock.state[dock.panels[i].id].hidden; }); });

  const el = h('div', { class: 'np' }, h('div', { class: 'np-bar' }, transport, viewTools, panelsMenu, banner, status), stage);
  queueMicrotask(() => { drawAll(); zoomWord.textContent = `${Math.round(st.zoom * 100)}%`; if (saved?.zoom == null) requestAnimationFrame(() => fit()); });
  addEventListener('resize', () => drawWires());

  /** The side nav's sections while Pipes is open: tools, the Inspector and scenarios. */
  function sections() {
    return [
      { title: t('ai.pipesUi.tools'), items: [
        { label: t('ai.pipesUi.play'), sub: t('ai.pipesUi.sendThePromptsAgainAsk'), icon: 'play', onclick: () => play() },
        { label: t('ai.pipesUi.reset'), sub: t('ai.pipesUi.clearEveryAnswer'), icon: 'eraser', onclick: () => reset() },
        { label: t('ai.pipesUi.fitToTheBlocks'), sub: t('ai.pipesUi.everyBlockInViewF'), icon: 'fit', onclick: () => fit() },
        { label: t('ai.pipesUi.tidyTheCanvas'), sub: t('ai.pipesUi.lineBlocksUpByHow'), icon: 'listBullets', onclick: () => { commit(); tidy(st.patch); save(); drawAll(); requestAnimationFrame(() => fit()); flash(t('ai.pipesUi.tidied'), { label: t('ai.pipesUi.undo'), do: undo }); } },
        { label: t('ai.pipesUi.emptyCanvas'), sub: t('ai.pipesUi.startFromNothing'), icon: 'plus', onclick: () => replace(blankPipes(), 'Empty canvas.') },
        ...(env.saveWeave ? [{ label: t('ai.main.saveAsAWeave'), sub: t('ai.pipesUi.keepThisPipeForAn'), icon: 'seal', onclick: () => env.saveWeave(st.patch) }] : []),
      ] },
      ...(env.weaves?.().length ? [{ title: t('ai.pipesUi.yourWeaves'), items: env.weaves().map((w) => ({ label: w.name, sub: w.signed ? t('ai.pipesUi.signedOff') : t('ai.pipesUi.waitingForSignOff'), icon: 'flow', onclick: () => replace(structuredClone(w.patch), `Opened the weave “${w.name}”. Changes here don’t touch it until you save it again.`) })) }] : []),
      { title: t('ai.pipesUi.inspector'), body: inspector },
      { title: canvasSet === 'muse' ? t('ai.pipesUi.creativeScenarios') : t('ai.pipesUi.scenarios'), items: mine.map((sc) => ({ label: sc.title, sub: sc.who, icon: { law: 'book', health: 'check', education: 'sec-learn' }[sc.sector] ?? 'spark', onclick: () => replace(loadScenario(sc.id), `Loaded “${sc.title}”. Read the notes on the left of the canvas.`) })) },
    ];
  }

  /** Open a patch on the canvas (a weave, or one with someone's words in it). */
  function load(patch, msg) { replace(structuredClone(patch), msg); }

  return { el, sections, load };
}
