import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { ask } from './ask.js';
import { SECTOR_PROFILES } from './ontology.js';
import { BLOCKS, GROUPS, PIPE_PACKS, SCENARIOS, X0, CELL_X, reach, flowOrder, addBlock, removeBlock, pipe, unpipe, cantPipe, runPipes, loadScenario, tidy, blankPipes } from './pipes.js';

/**
 * The Pipes editor (NS AI Lab), laid out like the Ecosystem mapper: the
 * canvas fills the page, a floating tray holds the blocks (drag one onto the
 * canvas, or click it), and the Home side nav becomes the editor's panel with
 * Tools, Scenarios and the Inspector for whatever is picked.
 *
 * Pipes are drawn from a block's outlet (right dot) to another block. Every
 * block runs as you change it except Claude, which waits for Ask, so nothing
 * is sent by accident. The patch is kept in this browser only.
 *
 *   PipesCanvas({ orgId, env: { packOf, facts, verify, profile }, question })
 *     → { el, sections() }   sections() are the side nav's sections while Pipes is open
 *
 * Keyboard: Tab to a block, arrow keys move it, Delete removes it; the
 * Inspector's "Sends to" list joins blocks without a mouse.
 */

const W = 204;
const PORT_Y = 17;
const STORE = (orgId) => `dashi.ns-pipes.v2.${orgId}`;
const TRAY = 'dashi.ns-pipes.tray.v1';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: this visit only */ } };
const SVGNS = 'http://www.w3.org/2000/svg';
const LEVEL_WORD = { ok: 'ok', note: 'note', mask: 'masked', stop: 'stopped' };
const firstScenario = (profile) => ({ law: 'law-newsletter', health: 'health-brief', education: 'education-rubric' }[profile] ?? 'facts-loop');

/** @param {{ orgId: string, env?: { packOf?: Function, facts?: Function, verify?: Function, profile?: string }, question?: () => string }} p */
export function PipesCanvas({ orgId, env = {}, question = () => '' }) {
  const saved = read(STORE(orgId));
  const st = {
    patch: saved?.patch ?? loadScenario(firstScenario(env.profile)),
    answers: saved?.answers ?? {},
    sel: null, // { block: id } or { pipe: [from, to] }
    asking: new Set(),
    undo: null,
  };
  let result = { out: {}, summary: {} };
  const save = () => write(STORE(orgId), { patch: st.patch, answers: st.answers });

  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'np-wires');
  svg.setAttribute('aria-hidden', 'true');
  const field = h('div', { class: 'np-field' }, svg);
  const canvas = h('div', { class: 'np-canvas', tabindex: '-1' }, field);
  const inspector = h('div', { class: 'np-inspector', 'aria-live': 'polite' });
  const status = h('p', { class: 'np-status', role: 'status' });
  const banner = h('div', { class: 'np-banner' });
  const els = new Map();
  const flash = (msg, action = null) => { status.replaceChildren(msg, action ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: action.do }, action.label) : ''); };

  /* ---------------------------------------------------------- the tray */
  const trayPos = read(TRAY) ?? { x: 10, y: 10, open: true };
  const trayBody = h('div', { class: 'np-tray-body', hidden: !trayPos.open },
    GROUPS.map((g) => h('div', { class: 'np-group' },
      h('h4', {}, g),
      h('div', { class: 'np-chips' }, Object.entries(BLOCKS).filter(([, d]) => d.group === g).map(([type, d]) => {
        const chip = h('button', { type: 'button', class: `np-chip t-${type}`, title: `${d.blurb}\n\nDrag onto the canvas, or click to add.` }, d.label);
        chip.addEventListener('pointerdown', (e) => dragNew(e, type, chip));
        chip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); add(type); } });
        return chip;
      })))));
  const trayFold = h('button', { type: 'button', class: 'np-x', 'aria-expanded': String(trayPos.open), 'aria-label': 'Fold the block tray', onclick: () => {
    trayPos.open = trayBody.hidden; trayBody.hidden = !trayPos.open; trayFold.setAttribute('aria-expanded', String(trayPos.open)); write(TRAY, trayPos);
  } }, h('span', { 'aria-hidden': 'true' }, '▾'));
  const trayHead = h('header', { class: 'np-tray-head', title: 'Drag blocks onto the canvas. Drag here to move the tray.' }, icon('dragHandle', 12), h('strong', {}, 'Blocks'), trayFold);
  const tray = h('div', { class: 'np-tray', role: 'toolbar', 'aria-label': 'Blocks', style: `left:${trayPos.x}px;top:${trayPos.y}px` }, trayHead, trayBody);
  trayHead.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const sx = e.clientX - trayPos.x, sy = e.clientY - trayPos.y;
    trayHead.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = stage.getBoundingClientRect();
      trayPos.x = Math.max(0, Math.min(r.width - 120, ev.clientX - sx));
      trayPos.y = Math.max(0, Math.min(r.height - 40, ev.clientY - sy));
      tray.style.left = `${trayPos.x}px`; tray.style.top = `${trayPos.y}px`;
    };
    const up = () => { trayHead.removeEventListener('pointermove', move); trayHead.removeEventListener('pointerup', up); write(TRAY, trayPos); };
    trayHead.addEventListener('pointermove', move);
    trayHead.addEventListener('pointerup', up);
  });

  /** Drag a new block out of the tray; a click without moving adds it at the next free spot. */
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
      const fr = field.getBoundingClientRect();
      add(type, Math.max(0, Math.round(ev.clientX - fr.left - 20)), Math.max(0, Math.round(ev.clientY - fr.top - 14)));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
  const overCanvas = (ev) => {
    const r = canvas.getBoundingClientRect();
    const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    return inside && !tray.contains(document.elementFromPoint(ev.clientX, ev.clientY));
  };

  function add(type, x = null, y = null) {
    if (x == null) {
      const n = st.patch.blocks.length;
      x = canvas.scrollLeft + X0 + CELL_X + (n % 3) * CELL_X;
      y = canvas.scrollTop + 30 + (Math.floor(n / 3) % 3) * 220;
    }
    const b = addBlock(st.patch, type, x, y);
    save(); drawAll(); select({ block: b.id });
    els.get(b.id)?.focus({ preventScroll: true });
    flash(`Added ${BLOCKS[type].label}. Drag from its right-hand dot to pipe it on.`);
  }

  /* ---------------------------------------------------------- blocks */
  function Block(b) {
    const d = BLOCKS[b.type];
    const set = (patch) => { Object.assign(b.params, patch); save(); refresh(); };
    const head = h('header', { class: 'np-head' },
      h('strong', {}, d.label),
      h('button', { type: 'button', class: 'np-x', 'aria-label': `Remove ${d.label}`, title: 'Remove', onclick: (e) => { e.stopPropagation(); drop(b.id); } }, icon('close', 11)));
    const sum = h('p', { class: 'np-sum' });
    const el = h('div', { class: `np-block t-${b.type}`, tabindex: '0', role: 'group', 'aria-label': `${d.label} block`, 'data-id': b.id, style: `left:${b.x}px;top:${b.y}px;width:${W}px` },
      d.ins !== 0 && h('span', { class: 'np-in', 'data-id': b.id, title: 'Inlet: drop a pipe here' }),
      head, h('div', { class: 'np-body' }, Controls(b, set)), sum,
      d.outs !== 0 && h('span', { class: 'np-out', 'data-id': b.id, title: 'Outlet: drag from here to another block' }));
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.np-out,.np-x') && st.sel?.block !== b.id) select({ block: b.id }); });
    el.addEventListener('focusin', () => { if (st.sel?.block !== b.id) select({ block: b.id }); });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const step = e.shiftKey ? 40 : 10;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv) { e.preventDefault(); b.x = Math.max(0, b.x + mv[0]); b.y = Math.max(0, b.y + mv[1]); place(b); save(); }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(b.id); }
    });
    // Drag by the header. Nothing else redraws while it moves.
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX - b.x, sy = e.clientY - b.y;
      head.setPointerCapture(e.pointerId);
      el.classList.add('moving');
      const move = (ev) => { b.x = Math.max(0, Math.round(ev.clientX - sx)); b.y = Math.max(0, Math.round(ev.clientY - sy)); place(b); };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); el.classList.remove('moving'); save(); };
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
      case 'prompt': return h('div', { class: 'np-col' }, area('Prompt', 4, { placeholder: 'Ask in your own words…' }),
        h('button', { type: 'button', class: 'btn btn-xs np-play', title: 'Send this prompt down its pipes again: every Claude it reaches asks afresh', onclick: () => play(b.id) }, icon('play', 11), 'Play'));
      case 'monitor': return h('div', { class: 'np-col' },
        h('select', { class: 'select select-xs', 'aria-label': 'What the scope shows', onchange: (e) => set({ show: e.target.value }) },
          [['auto', 'Auto: answer, else text'], ['text', 'The text'], ['prompt', 'The prompt so far'], ['answer', 'The answer']].map(([v, l]) => h('option', { value: v, selected: (p.show ?? 'auto') === v }, l))),
        h('pre', { class: 'np-scope', 'aria-live': 'polite' }));
      case 'note': return area('Note', 8, { class: 'textarea textarea-xs np-text np-note-text', placeholder: 'A note for whoever opens this…' });
      case 'frame': return area('Instruction for Claude', 3);
      case 'ontology': return h('div', { class: 'np-checks' }, PIPE_PACKS.map((k) => h('label', {},
        h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: p.packs.includes(k.id), onchange: (e) => set({ packs: e.target.checked ? [...p.packs, k.id] : p.packs.filter((x) => x !== k.id) }) }), k.label)));
      case 'guard': case 'scope': return h('select', { class: 'select select-xs', 'aria-label': 'Sector profile', onchange: (e) => set({ profile: e.target.value }) },
        Object.values(SECTOR_PROFILES).map((s) => h('option', { value: s.id, selected: p.profile === s.id }, `${s.label} (Example)`)));
      case 'words': return h('div', { class: 'np-col' },
        h('input', { class: 'input input-xs', value: p.words, placeholder: 'Names or words, comma between', 'aria-label': 'Words to filter', oninput: (e) => set({ words: e.target.value }) }),
        h('select', { class: 'select select-xs', 'aria-label': 'What to do', onchange: (e) => set({ mode: e.target.value }) },
          h('option', { value: 'mask', selected: p.mode !== 'stop' }, 'Mask each one'), h('option', { value: 'stop', selected: p.mode === 'stop' }, 'Stop the pipe')));
      case 'ground': return Num('Up to', 'max', 1, 40, 'per ontology');
      case 'expand': return h('div', { class: 'np-col' }, Num('Up', 'up', 1, 5, 'broader steps'),
        h('label', { class: 'np-inline' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p.alt, onchange: (e) => set({ alt: e.target.checked }) }), 'Other names too'));
      case 'triples': return Num('Up to', 'max', 4, 60, 'triples');
      case 'cover': return h('div', { class: 'np-col' },
        h('input', { class: 'input input-xs', value: p.terms, placeholder: 'Terms it must use, comma between', 'aria-label': 'Terms the answer must use', oninput: (e) => set({ terms: e.target.value }) }),
        h('label', { class: 'np-inline' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p.fromConcepts, onchange: (e) => set({ fromConcepts: e.target.checked }) }), 'And the prompt’s concepts'));
      case 'cove': return Num('Up to', 'max', 1, 12, 'claims');
      case 'plain': return Num('Aim for grade', 'grade', 3, 16, '');
      case 'facts': return h('div', { class: 'np-checks' },
        [['narrator', 'Narrator: findings as cited sentences'], ['verifier', 'Verifier: keep what checks out']].map(([k, label]) => h('label', {},
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!p[k], onchange: (e) => set({ [k]: e.target.checked }) }), label)));
      case 'claude': return h('div', { class: 'np-col' },
        h('button', { type: 'button', class: 'btn btn-xs btn-primary np-ask', onclick: () => askClaude(b.id) }, icon('sparkle', 12), 'Ask Claude'),
        h('small', { class: 'np-hint' }, 'Through Dashi’s proxy: checked and recorded.'));
      case 'answer': return h('div', { class: 'np-col' },
        h('div', { class: 'np-answer' }),
        h('button', { type: 'button', class: 'btn btn-xs btn-ghost np-clear', title: 'Clear this screen: forget the answers of the Claude blocks feeding it', onclick: () => clearScreen(b.id) }, icon('eraser', 11), 'Clear'));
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
    ghostWire = document.createElementNS(SVGNS, 'path');
    ghostWire.setAttribute('class', 'np-wire ghost');
    svg.append(ghostWire);
    const move = (ev) => { const fr = field.getBoundingClientRect(); ghostWire.setAttribute('d', curve(from, { x: ev.clientX - fr.left, y: ev.clientY - fr.top })); };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      ghostWire?.remove(); ghostWire = null;
      const target = /** @type {HTMLElement | null} */ (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.np-block'));
      const to = target?.dataset.id;
      if (!to || to === b.id) return;
      const res = pipe(st.patch, b.id, to);
      if (res === true) { save(); refresh(); flash(`Piped ${BLOCKS[b.type].label} into ${BLOCKS[st.patch.blocks.find((x) => x.id === to).type].label}.`); } else flash(res);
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
      const on = st.sel?.pipe && st.sel.pipe[0] === p.from && st.sel.pipe[1] === p.to;
      const line = document.createElementNS(SVGNS, 'path');
      line.setAttribute('d', d);
      line.setAttribute('class', `np-wire${pk?.stopped ? ' stopped' : pk?.answer != null ? ' answer' : ''}${on ? ' on' : ''}`);
      const hit = document.createElementNS(SVGNS, 'path');
      hit.setAttribute('d', d); hit.setAttribute('class', 'np-wire-hit');
      hit.addEventListener('pointerdown', (e) => { e.stopPropagation(); select({ pipe: [p.from, p.to] }); });
      hit.addEventListener('dblclick', () => { unpipe(st.patch, p.from, p.to); st.sel = null; save(); refresh(); });
      svg.append(line, hit);
    }
    if (keep) svg.append(keep);
    const wMax = Math.max(canvas.clientWidth - 2, ...st.patch.blocks.map((b) => b.x + W + 80));
    const hMax = Math.max(canvas.clientHeight - 2, ...st.patch.blocks.map((b) => b.y + (els.get(b.id)?.offsetHeight ?? 160) + 60));
    field.style.width = `${wMax}px`; field.style.height = `${hMax}px`;
    svg.setAttribute('width', String(wMax)); svg.setAttribute('height', String(hMax));
  }

  function place(b) {
    const el = els.get(b.id);
    if (el) { el.style.left = `${b.x}px`; el.style.top = `${b.y}px`; }
    drawWires();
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
    const before = structuredClone(st.patch);
    removeBlock(st.patch, id);
    delete st.answers[id];
    if (st.sel?.block === id) st.sel = null;
    save(); drawAll();
    flash(`Removed ${BLOCKS[b?.type]?.label ?? 'the block'}.`, { label: 'Undo', do: () => { st.patch = before; save(); drawAll(); flash('Put back.'); } });
  }

  function drawInspector() {
    const sel = st.sel;
    if (sel?.pipe) {
      const [f, t] = sel.pipe;
      const A = st.patch.blocks.find((b) => b.id === f), Z = st.patch.blocks.find((b) => b.id === t);
      inspector.replaceChildren(h('h3', {}, 'Pipe'), h('p', { class: 'np-lede' }, `${BLOCKS[A.type].label} → ${BLOCKS[Z.type].label}`),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { unpipe(st.patch, f, t); st.sel = null; save(); refresh(); } }, icon('close', 11), 'Remove this pipe'),
        h('h4', { class: 'np-flows' }, 'What flows along it'), Packet(result.out[f]));
      return;
    }
    const b = st.patch.blocks.find((x) => x.id === sel?.block);
    if (!b) {
      inspector.replaceChildren(h('p', { class: 'np-lede' }, 'Pick a block or a pipe to see what flows there.'),
        h('ol', { class: 'np-how' },
          h('li', {}, 'Drag blocks out of the tray onto the canvas. Move one by its title.'),
          h('li', {}, 'Drag from a block’s right-hand dot to another block to lay a pipe. Double-click a pipe to remove it.'),
          h('li', {}, 'The prompt flows along the pipes. Everything runs as you change it, except Claude: press Ask.'),
          h('li', {}, 'Load a scenario to learn from: each one has notes on the canvas.')),
        h('p', { class: 'nsx-note' }, 'Testing and dev. Kept in this browser only. Sector profiles are examples, not legal or medical advice.'));
      return;
    }
    const d = BLOCKS[b.type];
    const others = st.patch.blocks.filter((x) => x.id !== b.id && BLOCKS[x.type].ins !== 0);
    const sends = d.outs !== 0 && others.length > 0 && h('details', { class: 'np-sends' }, h('summary', {}, `Sends to (${st.patch.pipes.filter((p) => p.from === b.id).length})`),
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
      b.type !== 'note' && h('h4', { class: 'np-flows' }, 'What it sends on'), b.type !== 'note' && Packet(result.out[b.id], b));
  }
  const hint = (x) => (x.params?.text ? ` · ${String(x.params.text).slice(0, 22)}…` : x.params?.profile ? ` · ${x.params.profile}` : '');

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
        cs.slice(0, 18).map((c) => h('span', { class: 'nsx-tag prompt', title: [c.path?.join(' › '), c.def].filter(Boolean).join('\n') }, c.label, c.via ? ` (via ${c.via})` : ''))))) : null),
      sec('From your facts', p.context.length ? h('ol', {}, p.context.slice(0, 12).map((l) => h('li', {}, l))) : null),
      sec('Instructions for Claude', p.frames.length ? h('div', { class: 'np-col' }, p.frames.map((l) => h('pre', { class: 'np-pre' }, l))) : null),
      sec('Notes', p.notes.length ? h('ul', { class: 'np-notes' }, p.notes.map((n) => h('li', { class: n.level }, h('b', {}, `${n.block} · ${LEVEL_WORD[n.level] ?? n.level}`), ' ', n.msg))) : null),
      b?.type === 'claude' && sec('The prompt Claude gets', h('pre', { class: 'np-pre' }, p.prompt || '(empty)')),
      sec('Answer', p.answer != null ? AnswerText(p) : null),
      p.grade != null && sec('Reading grade', h('p', {}, String(p.grade))));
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

  /* ---------------------------------------------------------- Claude */
  async function askClaude(id) {
    if (st.asking.has(id)) return;
    const p = result.out[id];
    if (!p || p.stopped) { flash('A block stopped this pipe, so nothing is sent.'); return; }
    if (!p.prompt.trim()) { flash('Nothing reaches Claude yet: pipe a Prompt into it.'); return; }
    st.asking.add(id); paint();
    flash('Asking Claude through Dashi’s server…');
    try {
      const { request: r } = await ask({ prompt: p.prompt, purpose: `NS AI Lab pipes: ${p.text.slice(0, 80)}`, plugin: 'sandbox', task: 'sandbox' });
      const note = r.status === 'held' ? 'Waiting for review in AI › Review: nothing sent yet.' : r.status === 'blocked' ? (r.findings?.find((f) => f.level === 'block')?.note ?? 'The proxy’s checks stopped this.') : r.status === 'failed' ? (r.note ?? 'Claude couldn’t answer. Try again in a minute.') : '';
      st.answers[id] = { prompt: p.prompt, text: r.reply ?? '', status: r.status, note, mocked: String(r.engine ?? '').includes('mocked'), at: new Date().toISOString() };
      flash(r.status === 'answered' ? `Claude answered${st.answers[id].mocked ? ' (mocked: no key here)' : ''}.` : note);
    } catch (e) {
      st.answers[id] = { prompt: p.prompt, text: '', status: 'failed', note: e.message };
      flash(e.message);
    }
    st.asking.delete(id);
    save(); await refresh();
  }
  /** Ask Claude blocks in flow order, each after the one before has answered, so a second Claude sees the first's answer. */
  async function askAll(only = null) {
    const order = flowOrder(st.patch).map((id) => st.patch.blocks.find((b) => b.id === id)).filter((b) => b?.type === 'claude' && (!only || only.has(b.id)));
    if (!order.length) { flash(only ? 'This prompt doesn’t reach a Claude block yet.' : 'There’s no Claude block on the canvas.'); return; }
    for (const b of order) { await refresh(); if (!result.out[b.id]?.stopped && result.out[b.id]?.prompt.trim()) await askClaude(b.id); }
  }
  /** Play: forget the answers downstream of a prompt (or of every prompt), then ask again from the top. */
  async function play(promptId = null) {
    const below = promptId ? reach(st.patch, promptId) : new Set(st.patch.blocks.map((b) => b.id));
    for (const id of below) delete st.answers[id];
    save();
    flash('Playing: sending the prompt down its pipes again…');
    await askAll(below);
  }
  /** Reset: forget every answer; the symbolic blocks run again at once. */
  function reset() { st.answers = {}; save(); refresh(); flash('Reset: answers cleared, ready to play.'); }
  /** Clear one Answer block's screen: forget the answers of the Claude blocks that feed it. */
  function clearScreen(id) {
    const above = [...reach(st.patch, id, { up: true })].filter((x) => st.patch.blocks.find((b) => b.id === x)?.type === 'claude');
    if (!above.some((x) => st.answers[x])) { flash('Nothing to clear here.'); return; }
    for (const x of above) delete st.answers[x];
    save(); refresh(); flash('Screen cleared.');
  }

  /* ---------------------------------------------------------- drawing */
  let pending = 0;
  async function refresh() {
    const n = ++pending;
    const r = await runPipes(st.patch, { ...env, answers: st.answers });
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
      sum.textContent = asking ? 'Asking…' : s?.text ?? '';
      sum.className = `np-sum ${asking ? 'note' : s?.level ?? ''}`;
      el.classList.toggle('stopped', s?.level === 'stop');
      if (b.type === 'answer') {
        const p = result.out[b.id];
        el.querySelector('.np-answer')?.replaceChildren(p?.answer != null ? AnswerText(p) : h('p', { class: 'nsx-note' }, p?.stopped ? 'Stopped before Claude.' : 'The answer shows here once Claude has answered.'));
      }
      if (b.type === 'monitor') {
        const scope = el.querySelector('.np-scope');
        if (scope) scope.textContent = result.out[b.id]?.scoped || '…';
      }
      if (b.type === 'answer') {
        const btn = el.querySelector('.np-clear');
        if (btn) btn.disabled = result.out[b.id]?.answer == null;
      }
      if (b.type === 'claude') {
        const btn = el.querySelector('.np-ask');
        if (btn) btn.disabled = asking || !!result.out[b.id]?.stopped;
        const hintEl = el.querySelector('.np-hint');
        if (hintEl) hintEl.textContent = st.answers[b.id]?.mocked ? 'Answered by the mock: no key here.' : 'Through Dashi’s proxy: checked and recorded.';
      }
    }
  }
  function drawBanner() {
    const sc = SCENARIOS.find((x) => x.id === st.patch.scenario);
    banner.hidden = !sc;
    if (sc) banner.replaceChildren(h('b', {}, sc.title), h('span', {}, sc.learn), h('button', { type: 'button', class: 'np-x', 'aria-label': 'Hide the scenario note', onclick: () => { delete st.patch.scenario; save(); drawBanner(); } }, icon('close', 11)));
  }
  function drawAll() {
    for (const el of els.values()) el.remove();
    els.clear();
    for (const b of st.patch.blocks) { const el = Block(b); els.set(b.id, el); field.append(el); }
    drawBanner();
    select(st.sel && (st.sel.pipe || st.patch.blocks.some((b) => b.id === st.sel.block)) ? st.sel : null);
    refresh();
  }

  function replace(next, msg) {
    const before = { patch: structuredClone(st.patch), answers: { ...st.answers } };
    st.patch = next; st.answers = {}; st.sel = null;
    save(); drawAll(); canvas.scrollTo({ left: 0, top: 0 });
    flash(msg, { label: 'Undo', do: () => { st.patch = before.patch; st.answers = before.answers; save(); drawAll(); flash('Put back.'); } });
  }

  canvas.addEventListener('pointerdown', (e) => { if (e.target === canvas || e.target === field || e.target === svg) select(null); });
  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel?.pipe && !e.target.closest('input,textarea,select')) { unpipe(st.patch, ...st.sel.pipe); st.sel = null; save(); refresh(); }
  });

  const transport = h('div', { class: 'np-transport', role: 'group', 'aria-label': 'Play and reset' },
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', title: 'Play: send every prompt down its pipes again, and ask each Claude afresh', onclick: () => play() }, icon('play', 13), 'Play'),
    h('button', { type: 'button', class: 'btn btn-sm', title: 'Reset: clear every answer', onclick: () => reset() }, icon('eraser', 13), 'Reset'));
  const stage = h('div', { class: 'np-stage' }, canvas, tray);
  const el = h('div', { class: 'np' }, h('div', { class: 'np-bar' }, transport, banner, status), stage);
  queueMicrotask(drawAll);
  addEventListener('resize', () => drawWires());

  /** The side nav's sections while Pipes is open: tools, scenarios and the Inspector. */
  function sections() {
    return [
      { title: 'Tools', items: [
        { label: 'Play', sub: 'Send the prompts again, ask each Claude afresh', icon: 'play', onclick: () => play() },
        { label: 'Reset', sub: 'Clear every answer', icon: 'eraser', onclick: () => reset() },
        { label: 'Tidy the canvas', sub: 'Line blocks up by how they flow', icon: 'listBullets', onclick: () => { tidy(st.patch); save(); drawAll(); flash('Tidied.'); } },
        { label: 'Empty canvas', sub: 'Start from nothing', icon: 'plus', onclick: () => replace(blankPipes(), 'Empty canvas.') },
      ] },
      { title: 'Inspector', body: inspector },
      { title: 'Scenarios', items: SCENARIOS.map((sc) => ({ label: sc.title, sub: sc.who, icon: { law: 'book', health: 'check', education: 'sec-learn' }[sc.sector] ?? 'spark', onclick: () => replace(loadScenario(sc.id), `Loaded “${sc.title}”. Read the notes on the left of the canvas.`) })) },
    ];
  }

  return { el, sections };
}
