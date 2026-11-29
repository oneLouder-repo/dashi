import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { ask } from './ask.js';
import { SECTOR_PROFILES } from './ontology.js';
import { BLOCKS, GROUPS, PIPE_PACKS, addBlock, removeBlock, pipe, unpipe, cantPipe, runPipes, starter, blankPipes } from './pipes.js';

/**
 * The Pipes canvas (NS AI Lab): blocks you drag about, pipes you draw from a
 * block's outlet (right) to another's inlet (left), and a side panel that
 * shows what flows through the block you pick. Everything but the Claude
 * block runs as you change it; Claude runs when you press Ask, so nothing is
 * sent by accident. The patch is kept in this browser only.
 *
 *   PipesCanvas({ orgId, env: { packOf, facts, verify }, question: () => string })  →  element
 *
 * Keyboard: Tab to a block, arrow keys move it, Delete removes it; the side
 * panel's "Sends to" list joins blocks without a mouse.
 */

const W = 216;
const PORT_Y = 17;
const STORE = (orgId) => `dashi.ns-pipes.v1.${orgId}`;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: this visit only */ } };
const SVGNS = 'http://www.w3.org/2000/svg';
const LEVEL_WORD = { ok: 'ok', note: 'note', mask: 'masked', stop: 'stopped' };

/** @param {{ orgId: string, env?: { packOf?: Function, facts?: Function, verify?: Function, profile?: string }, question?: () => string }} p */
export function PipesCanvas({ orgId, env = {}, question = () => '' }) {
  const saved = read(STORE(orgId));
  const st = {
    patch: saved?.patch ?? starter(Object.keys(SECTOR_PROFILES).find((k) => k === env.profile) ?? 'plain', question()),
    answers: saved?.answers ?? {},
    sel: null, // { block: id } or { pipe: [from, to] }
    asking: new Set(),
  };
  let result = { out: {}, summary: {} };
  const save = () => write(STORE(orgId), { patch: st.patch, answers: st.answers });

  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'np-wires');
  svg.setAttribute('aria-hidden', 'true');
  const field = h('div', { class: 'np-field' }, svg);
  const canvas = h('div', { class: 'np-canvas', tabindex: '-1' }, field);
  const sideBody = h('div', { class: 'np-side-body', 'aria-live': 'polite' });
  const side = h('aside', { class: 'np-side', 'aria-label': 'What flows here', hidden: true },
    h('button', { type: 'button', class: 'np-x np-side-x', 'aria-label': 'Hide this panel', title: 'Hide', onclick: () => showSide(false) }, icon('close', 11)),
    sideBody);
  const sideBtn = h('button', { type: 'button', class: 'btn btn-xs', 'aria-pressed': 'false', onclick: () => showSide(side.hidden) }, 'Details');
  function showSide(on) { side.hidden = !on; sideBtn.setAttribute('aria-pressed', String(on)); }
  const status = h('p', { class: 'np-status', role: 'status' });
  const els = new Map();

  /* ---------------------------------------------------------- the palette */
  const palette = h('nav', { class: 'np-palette', 'aria-label': 'Blocks to add' },
    GROUPS.map((g) => h('div', { class: 'np-group' },
      h('h4', {}, g),
      Object.entries(BLOCKS).filter(([, d]) => d.group === g).map(([type, d]) => h('button', { type: 'button', class: `np-add t-${type}`, title: d.blurb, onclick: () => add(type) }, icon('plus', 11), d.label)))),
    h('div', { class: 'np-group' },
      h('h4', {}, 'Start from'),
      [['plain', 'Plain, with your facts'], ['law', 'Law office (Example)'], ['health', 'Health clinic (Example)'], ['empty', 'An empty canvas']].map(([k, label]) => h('button', { type: 'button', class: 'np-add', onclick: () => {
        st.patch = k === 'empty' ? blankPipes() : starter(k, k === 'plain' ? question() : '');
        st.answers = {}; st.sel = null; save(); drawAll(); flash(`Started from ${label.toLowerCase()}.`);
      } }, label))));

  function add(type) {
    // Next free spot: right of the rightmost block, wrapping to a new row.
    const r = canvas.getBoundingClientRect();
    const n = st.patch.blocks.length;
    const x = Math.round(canvas.scrollLeft + Math.min(r.width - W - 20, 30 + (n % 3) * 260));
    const y = Math.round(canvas.scrollTop + 30 + (Math.floor(n / 3) % 3) * 230);
    const b = addBlock(st.patch, type, Math.max(10, x), Math.max(10, y));
    st.sel = { block: b.id };
    save(); drawAll();
    els.get(b.id)?.focus({ preventScroll: false });
  }
  const flash = (msg) => { status.textContent = msg; };

  /* ---------------------------------------------------------- blocks */
  function Block(b) {
    const d = BLOCKS[b.type];
    const set = (patch) => { Object.assign(b.params, patch); save(); refresh(); };
    const head = h('header', { class: 'np-head' },
      h('strong', {}, d.label),
      h('button', { type: 'button', class: 'np-x', 'aria-label': `Remove ${d.label}`, title: 'Remove', onclick: (e) => { e.stopPropagation(); drop(b.id); } }, icon('close', 11)));
    const body = h('div', { class: 'np-body' }, Controls(b, set));
    const sum = h('p', { class: 'np-sum' });
    const el = h('div', { class: `np-block t-${b.type}`, tabindex: '0', role: 'group', 'aria-label': `${d.label} block`, 'data-id': b.id, style: `left:${b.x}px;top:${b.y}px;width:${W}px` },
      d.ins !== 0 && h('span', { class: 'np-in', 'data-id': b.id, title: 'Inlet: drop a pipe here' }),
      head, body, sum,
      d.outs !== 0 && h('span', { class: 'np-out', 'data-id': b.id, title: 'Outlet: drag from here to another block' }));
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('input,textarea,select,button,.np-out')) select({ block: b.id }); });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const step = e.shiftKey ? 40 : 10;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv) { e.preventDefault(); b.x = Math.max(0, b.x + mv[0]); b.y = Math.max(0, b.y + mv[1]); place(b); save(); }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(b.id); }
    });
    el.addEventListener('focus', () => select({ block: b.id }));
    // Drag by the header.
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      const sx = e.clientX - b.x, sy = e.clientY - b.y;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => { b.x = Math.max(0, Math.round(ev.clientX - sx)); b.y = Math.max(0, Math.round(ev.clientY - sy)); place(b); };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); save(); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    // Draw a pipe from the outlet.
    el.querySelector('.np-out')?.addEventListener('pointerdown', (e) => startPipe(e, b));
    return el;
  }

  function Controls(b, set) {
    const p = b.params;
    switch (b.type) {
      case 'prompt': return h('textarea', { class: 'textarea textarea-xs np-text', rows: 4, 'aria-label': 'Prompt', placeholder: 'Ask in your own words…', oninput: (e) => set({ text: e.target.value }) }, p.text);
      case 'note': return h('textarea', { class: 'textarea textarea-xs np-text np-note-text', rows: 3, 'aria-label': 'Note', placeholder: 'A note for whoever opens this…', oninput: (e) => set({ text: e.target.value }) }, p.text);
      case 'frame': return h('textarea', { class: 'textarea textarea-xs np-text', rows: 3, 'aria-label': 'Instruction for Claude', oninput: (e) => set({ text: e.target.value }) }, p.text);
      case 'ontology': return h('div', { class: 'np-checks' }, PIPE_PACKS.map((k) => h('label', {},
        h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: p.packs.includes(k.id), onchange: (e) => set({ packs: e.target.checked ? [...p.packs, k.id] : p.packs.filter((x) => x !== k.id) }) }), k.label)));
      case 'guard': case 'scope': return h('select', { class: 'select select-xs', 'aria-label': 'Sector profile', onchange: (e) => set({ profile: e.target.value }) },
        Object.values(SECTOR_PROFILES).map((s) => h('option', { value: s.id, selected: p.profile === s.id }, `${s.label} (Example)`)));
      case 'words': return h('div', { class: 'np-col' },
        h('input', { class: 'input input-xs', value: p.words, placeholder: 'Names or words, comma between', 'aria-label': 'Words to filter', oninput: (e) => set({ words: e.target.value }) }),
        h('select', { class: 'select select-xs', 'aria-label': 'What to do', onchange: (e) => set({ mode: e.target.value }) },
          h('option', { value: 'mask', selected: p.mode !== 'stop' }, 'Mask each one'), h('option', { value: 'stop', selected: p.mode === 'stop' }, 'Stop the pipe')));
      case 'ground': return h('label', { class: 'np-inline' }, 'Up to', h('input', { type: 'number', class: 'input input-xs', min: 1, max: 40, value: p.max, 'aria-label': 'Concepts per ontology', onchange: (e) => set({ max: Math.max(1, Math.min(40, Number(e.target.value) || 12)) }) }), 'per ontology');
      case 'facts': return h('div', { class: 'np-checks' },
        [['narrator', 'Narrator: findings as cited sentences'], ['verifier', 'Verifier: keep what checks out']].map(([k, label]) => h('label', {},
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p[k], onchange: (e) => set({ [k]: e.target.checked }) }), label)));
      case 'claude': return h('div', { class: 'np-col' },
        h('button', { type: 'button', class: 'btn btn-xs btn-primary np-ask', onclick: () => askClaude(b.id) }, icon('sparkle', 12), 'Ask Claude'),
        h('small', { class: 'np-hint' }, 'Through Dashi’s proxy: checked and recorded.'));
      case 'answer': return h('div', { class: 'np-answer' });
      default: return null;
    }
  }

  /* ---------------------------------------------------------- pipes */
  const portAt = (b, side) => ({ x: b.x + (side === 'out' ? W : 0), y: b.y + PORT_Y });
  const curve = (a, z) => {
    const dx = Math.max(40, Math.abs(z.x - a.x) / 2);
    return `M${a.x},${a.y} C${a.x + dx},${a.y} ${z.x - dx},${z.y} ${z.x},${z.y}`;
  };
  let ghost = null;
  function startPipe(e, b) {
    e.preventDefault(); e.stopPropagation();
    const from = portAt(b, 'out');
    ghost = document.createElementNS(SVGNS, 'path');
    ghost.setAttribute('class', 'np-wire ghost');
    svg.append(ghost);
    const fr = field.getBoundingClientRect();
    const move = (ev) => ghost.setAttribute('d', curve(from, { x: ev.clientX - fr.left, y: ev.clientY - fr.top }));
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      ghost?.remove(); ghost = null;
      const target = /** @type {HTMLElement | null} */ (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.np-block'));
      const to = target?.dataset.id;
      if (!to || to === b.id) return;
      const res = pipe(st.patch, b.id, to);
      if (res === true) { save(); refresh(); flash(`Joined ${BLOCKS[b.type].label} to ${BLOCKS[st.patch.blocks.find((x) => x.id === to).type].label}.`); } else flash(res);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  function drawWires() {
    const byId = new Map(st.patch.blocks.map((b) => [b.id, b]));
    const keepGhost = ghost;
    svg.replaceChildren();
    for (const p of st.patch.pipes) {
      const a = byId.get(p.from), z = byId.get(p.to);
      if (!a || !z) continue;
      const d = curve(portAt(a, 'out'), portAt(z, 'in'));
      const pk = result.out[p.from];
      const on = st.sel?.pipe && st.sel.pipe[0] === p.from && st.sel.pipe[1] === p.to;
      const cls = `np-wire${pk?.stopped ? ' stopped' : pk?.answer != null ? ' answer' : ''}${on ? ' on' : ''}`;
      const hit = document.createElementNS(SVGNS, 'path');
      hit.setAttribute('d', d); hit.setAttribute('class', 'np-wire-hit');
      hit.addEventListener('pointerdown', (e) => { e.stopPropagation(); select({ pipe: [p.from, p.to] }); });
      hit.addEventListener('dblclick', () => { unpipe(st.patch, p.from, p.to); st.sel = null; save(); refresh(); });
      const line = document.createElementNS(SVGNS, 'path');
      line.setAttribute('d', d); line.setAttribute('class', cls);
      svg.append(line, hit);
    }
    if (keepGhost) svg.append(keepGhost);
    // The field grows with the blocks, so the canvas scrolls to reach them.
    const wMax = Math.max(900, ...st.patch.blocks.map((b) => b.x + W + 80));
    const hMax = Math.max(520, ...st.patch.blocks.map((b) => b.y + (els.get(b.id)?.offsetHeight ?? 160) + 60));
    field.style.width = `${wMax}px`; field.style.height = `${hMax}px`;
    svg.setAttribute('width', String(wMax)); svg.setAttribute('height', String(hMax));
  }

  function place(b) {
    const el = els.get(b.id);
    if (el) { el.style.left = `${b.x}px`; el.style.top = `${b.y}px`; }
    drawWires();
  }

  /* ---------------------------------------------------------- selection and the side panel */
  function select(sel) {
    st.sel = sel;
    if (sel) showSide(true);
    for (const [id, el] of els) el.classList.toggle('on', sel?.block === id);
    drawWires();
    drawSide();
  }

  function drop(id) {
    removeBlock(st.patch, id);
    delete st.answers[id];
    if (st.sel?.block === id) st.sel = null;
    save(); drawAll();
  }

  function drawSide() {
    const sel = st.sel;
    if (sel?.pipe) {
      const [f, t] = sel.pipe;
      const A = st.patch.blocks.find((b) => b.id === f), Z = st.patch.blocks.find((b) => b.id === t);
      sideBody.replaceChildren(h('h3', {}, 'Pipe'), h('p', {}, `${BLOCKS[A.type].label} → ${BLOCKS[Z.type].label}`),
        Packet(result.out[f]),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { unpipe(st.patch, f, t); st.sel = null; save(); refresh(); } }, icon('close', 11), 'Remove this pipe'));
      return;
    }
    const b = st.patch.blocks.find((x) => x.id === sel?.block);
    if (!b) {
      sideBody.replaceChildren(h('h3', {}, 'How it works'),
        h('ol', { class: 'np-how' },
          h('li', {}, 'Add blocks from the left. Drag a block by its title.'),
          h('li', {}, 'Drag from a block’s right-hand dot to another block to lay a pipe. Double-click a pipe to remove it.'),
          h('li', {}, 'The prompt flows left to right. Everything runs as you change it, except Claude: press Ask.'),
          h('li', {}, 'Pick any block to see what reaches it and what it sends on.')),
        h('p', { class: 'nsx-note' }, 'Testing and dev. Kept in this browser only. Sector profiles are examples, not legal or medical advice.'));
      return;
    }
    const d = BLOCKS[b.type];
    const others = st.patch.blocks.filter((x) => x.id !== b.id && BLOCKS[x.type].ins !== 0);
    const sends = d.outs !== 0 && others.length > 0 && h('fieldset', { class: 'np-sends' }, h('legend', {}, 'Sends to'),
      others.map((x) => {
        const joined = st.patch.pipes.some((p) => p.from === b.id && p.to === x.id);
        const why = joined ? '' : cantPipe(st.patch, b.id, x.id);
        return h('label', { title: why },
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: joined, disabled: !joined && !!why, onchange: (e) => {
            if (e.target.checked) { const r = pipe(st.patch, b.id, x.id); if (r !== true) flash(r); } else unpipe(st.patch, b.id, x.id);
            save(); refresh();
          } }), `${BLOCKS[x.type].label}${labelHint(x)}`);
      }));
    sideBody.replaceChildren(h('h3', {}, d.label), h('p', { class: 'nsx-note' }, d.blurb), sends || null, Packet(result.out[b.id], b));
  }
  const labelHint = (x) => {
    const t = x.params?.text ? ` · ${String(x.params.text).slice(0, 24)}` : x.params?.profile ? ` · ${x.params.profile}` : '';
    return t;
  };

  /** What flows out of a block, in plain sections. */
  function Packet(p, b) {
    if (!p) return h('p', { class: 'nsx-note' }, 'Nothing has reached here yet.');
    const sec = (title, body) => body && h('section', { class: 'np-sec' }, h('h4', {}, title), body);
    const byPack = new Map();
    for (const c of p.concepts) byPack.set(c.short, [...(byPack.get(c.short) ?? []), c]);
    return h('div', { class: 'np-packet' },
      p.stopped && h('p', { class: 'np-stopped' }, icon('lock', 12), 'Stopped: this won’t go to Claude until a person changes it.'),
      sec('Text', p.text ? h('pre', { class: 'np-pre' }, p.text) : null),
      sec('Concepts', byPack.size ? h('div', {}, [...byPack].map(([short, cs]) => h('div', { class: 'nsx-tagrow' }, h('span', { class: 'nsx-tagpack' }, short),
        cs.slice(0, 18).map((c) => h('span', { class: 'nsx-tag prompt', title: c.path?.join(' › ') }, c.label, c.via ? ` (via ${c.via})` : ''))))) : null),
      sec('From your facts', p.context.length ? h('ol', {}, p.context.slice(0, 12).map((l) => h('li', {}, l))) : null),
      sec('Instructions for Claude', p.frames.length ? h('ul', {}, p.frames.map((l) => h('li', {}, h('pre', { class: 'np-pre' }, l)))) : null),
      sec('Notes', p.notes.length ? h('ul', { class: 'np-notes' }, p.notes.map((n) => h('li', { class: n.level }, h('b', {}, `${n.block} · ${LEVEL_WORD[n.level] ?? n.level}`), ' ', n.msg))) : null),
      b?.type === 'claude' && sec('The prompt Claude gets', h('pre', { class: 'np-pre' }, p.prompt || '(empty)')),
      sec('Answer', p.answer != null ? AnswerText(p) : null));
  }

  function AnswerText(p) {
    const flagsBy = new Map();
    for (const f of p.flags) flagsBy.set(f.line, [...(flagsBy.get(f.line) ?? []), f]);
    return h('ol', { class: 'np-answer-lines' }, p.answer.split(/\n+/).filter((l) => l.trim()).map((line) => {
      const clean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
      const fs = flagsBy.get(clean) ?? flagsBy.get(line.trim()) ?? [];
      return h('li', { class: fs.length ? 'flag' : '' }, clean, fs.map((f) => h('small', {}, ` · ${f.by}: ${f.why}`)));
    }));
  }

  /* ---------------------------------------------------------- Claude */
  async function askClaude(id) {
    if (st.asking.has(id)) return;
    const p = result.out[id];
    if (!p || p.stopped) { flash('A block stopped this pipe, so nothing is sent.'); return; }
    if (!p.prompt.trim()) { flash('Nothing reaches Claude yet: pipe a Prompt into it.'); return; }
    st.asking.add(id); refreshSummaries();
    flash('Asking Claude through Dashi’s server…');
    try {
      const { request: r } = await ask({ prompt: p.prompt, purpose: `NS AI Lab pipes: ${p.text.slice(0, 80)}`, plugin: 'sandbox', task: 'sandbox' });
      const note = r.status === 'held' ? 'Waiting for review in AI › Review: nothing sent yet.' : r.status === 'blocked' ? (r.findings?.find((f) => f.level === 'block')?.note ?? 'The proxy’s checks stopped this.') : r.status === 'failed' ? (r.note ?? 'Claude couldn’t answer. Try again in a minute.') : '';
      st.answers[id] = { prompt: p.prompt, text: r.reply ?? '', status: r.status, note, mocked: String(r.engine ?? '').includes('mocked'), at: new Date().toISOString() };
      flash(r.status === 'answered' ? `Claude answered${st.answers[id].mocked ? ' (mocked)' : ''}.` : note);
    } catch (e) {
      st.answers[id] = { prompt: p.prompt, text: '', status: 'failed', note: e.message };
      flash(e.message);
    }
    st.asking.delete(id);
    save(); refresh();
  }

  /* ---------------------------------------------------------- drawing */
  let pending = 0;
  async function refresh() {
    const n = ++pending;
    const r = await runPipes(st.patch, { ...env, answers: st.answers });
    if (n !== pending) return; // a newer run started
    result = r;
    refreshSummaries();
    drawWires();
    drawSide();
  }
  function refreshSummaries() {
    for (const b of st.patch.blocks) {
      const el = els.get(b.id);
      if (!el) continue;
      const s = result.summary[b.id];
      const sum = el.querySelector('.np-sum');
      const asking = st.asking.has(b.id);
      sum.textContent = asking ? 'Asking…' : s?.text ?? '';
      sum.className = `np-sum ${asking ? 'note' : s?.level ?? ''}`;
      el.classList.toggle('stopped', s?.level === 'stop');
      if (b.type === 'answer') {
        const p = result.out[b.id];
        el.querySelector('.np-answer')?.replaceChildren(p?.answer != null ? AnswerText(p) : h('p', { class: 'nsx-note' }, p?.stopped ? 'Stopped before Claude.' : 'The answer shows here once Claude has answered.'));
      }
      if (b.type === 'claude') {
        const a = st.answers[b.id];
        const btn = el.querySelector('.np-ask');
        if (btn) btn.disabled = asking || !!result.out[b.id]?.stopped;
        const hint = el.querySelector('.np-hint');
        if (hint) hint.textContent = a?.mocked ? 'Answered by the mock: no key here.' : 'Through Dashi’s proxy: checked and recorded.';
      }
    }
  }
  function drawAll() {
    for (const el of els.values()) el.remove();
    els.clear();
    for (const b of st.patch.blocks) { const el = Block(b); els.set(b.id, el); field.append(el); }
    select(st.sel);
    refresh();
  }

  canvas.addEventListener('pointerdown', (e) => { if (e.target === canvas || e.target === field || e.target === svg) select(null); });
  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel?.pipe && !e.target.closest('input,textarea,select')) { unpipe(st.patch, ...st.sel.pipe); st.sel = null; save(); refresh(); }
  });

  const el = h('div', { class: 'np' },
    h('div', { class: 'np-bar' },
      h('p', { class: 'nsx-note' }, 'Blocks and pipes for words: the prompt flows through ontologies, filters and frames into Claude, and the answer flows on to be checked and read.'),
      status, sideBtn),
    h('div', { class: 'np-grid' }, palette, h('div', { class: 'np-stage' }, canvas, side)));
  queueMicrotask(drawAll);
  return el;
}
