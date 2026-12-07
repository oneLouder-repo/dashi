import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { svg } from '../core/svg.js';
import { col } from '../core/collections.js';
import { kindById } from '../platform/assets.js';
import { strategyOps, taskSummary } from '../platform/strategy.js';
import { planSlots, cardSlot, frameworkOf, ofPlan, blockLabel, canWire, sendToPlan, bringInPlan, CONTEXT_KINDS, studioOps } from '../platform/studio.js';
import { Viewport } from './Viewport.js';
import { uiAlert, uiConfirm } from '../ui/dialog.js';
import { t } from '../i18n/index.js';

/**
 * Assemble: a patching canvas, after Max/MSP and Scratch. Drag SOAR cards,
 * context factors, results and assets in from the bins; add goal and
 * objective blocks; then patch outlets (right) into inlets (left): ideas
 * and workplans into goals, goals into objectives, objectives into the
 * plan. "Send to plan" makes the objectives, goals and workplans in
 * Plan, and sending again updates them. "Bring in the plan" lays
 * the plan as it stands in Plan out on the canvas.
 *
 * Blocks linked to Plan show the title from there, and renaming
 * one renames it there straight away.
 */
const W = 2400;
const H = 1400;
const KIND = {
  card: { label: t('plan.assemble.soarCard') },
  context: { label: t('plan.assemble.context'), color: '#f4a93b' },
  asset: { label: t('plan.assemble.asset'), color: '#59607a' },
  result: { label: t('plan.assemble.result'), color: '#c4622d' },
  workplan: { label: t('plan.assemble.workplan'), color: '#2a9d8f', editable: true },
  goal: { label: t('plan.assemble.goal'), color: '#7b2fe8', inlet: true, editable: true },
  objective: { label: t('plan.road.objective'), color: '#1d2230', inlet: true, editable: true },
  plan: { label: t('plan.road.plan'), color: '#7b4fc9', inlet: true, noOutlet: true, editable: true },
  // A comment, as in Max: words on the canvas, no wires.
  note: { label: t('plan.timeline.note'), color: '#a08a00', noOutlet: true, editable: true },
};
const IDEAS = new Set(['card', 'context', 'asset', 'result']);
const COLUMN = { idea: -320, workplan: 40, goal: 400, objective: 760, plan: 1120 };
/** The lanes the patch flows through, left to right, like Scratch's colour-coded categories. */
const LANES = [
  { id: 'idea', label: t('plan.assemble.ideas'), sub: t('plan.assemble.soarContextResultsAssets'), x: -340, w: 300, color: '#2a7d5f' },
  { id: 'workplan', label: t('plan.reports.workplans'), sub: t('plan.assemble.whatWeDo'), x: 20, w: 330, color: KIND.workplan.color },
  { id: 'goal', label: t('plan.assemble.goals'), sub: t('plan.assemble.whatChangesFirst'), x: 380, w: 330, color: KIND.goal.color },
  { id: 'objective', label: t('plan.assemble.objectives'), sub: t('plan.assemble.whatLasts'), x: 740, w: 330, color: KIND.objective.color },
  { id: 'plan', label: t('plan.road.plan'), sub: t('plan.assemble.whereItAllGoes'), x: 1100, w: 300, color: KIND.plan.color },
];
const laneOf = (b) => (IDEAS.has(b.kind) ? 'idea' : b.kind);

/**
 * Layers on the canvas, like the mapper's: the ideas, the plan as accepted,
 * each theory-of-change layer whose drafts are on it, and notes. Hidden
 * per browser; the left panel shows them (assembleLayers).
 */
const HIDE_KEY = 'dashi.assemble.hidden';
const hiddenSet = (ctx) => (ctx.assembleHidden ??= new Set((() => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) ?? '[]'); } catch { return []; } })()));
function groupOf(ctx, b) {
  if (IDEAS.has(b.kind)) return 'ideas';
  if (b.kind === 'note') return 'notes';
  const n = b.strategyId && ctx.strategy.doc.nodes[b.strategyId];
  return n?.draft ? `toc:${n.tocLayer ?? 'toc'}` : 'plan';
}
export function assembleLayers(ctx, planId) {
  const blocks = ofPlan(ctx.doc, 'blocks', planId);
  const counts = {};
  for (const b of blocks) { const gr = groupOf(ctx, b); counts[gr] = (counts[gr] ?? 0) + 1; }
  const tocNames = Object.fromEntries((ctx.doc.plans?.[planId]?.tocLayers ?? []).map((l) => [l.id, l]));
  const meta = (gr) => (gr === 'ideas' ? { name: t('plan.assemble.ideas'), hue: 155 } : gr === 'plan' ? { name: t('plan.planHome.thePlan'), hue: 222 } : gr === 'notes' ? { name: t('plan.detail.notes'), hue: 52 }
    : { name: `${tocNames[gr.slice(4)]?.name ?? (gr === 'toc:new' ? t('plan.main.newThinking') : t('plan.swNav.theoryOfChange'))} (draft)`, hue: tocNames[gr.slice(4)]?.hue ?? 32 });
  const hidden = hiddenSet(ctx);
  const order = ['ideas', 'plan', ...Object.keys(counts).filter((k) => k.startsWith('toc:')), 'notes'].filter((k) => counts[k]);
  return { title: t('plan.main.layers'), fold: 'sw-assemble-layers', className: 'sw-section', body: h('ul', { class: 'sw-layers' }, order.map((gr) => {
    const off = hidden.has(gr);
    const m = meta(gr);
    return h('li', { class: `sw-layer${off ? ' off' : ''}` },
      h('span', { class: 'sw-layer-swatch', style: `--h:${m.hue}` }),
      h('span', { class: 'sw-layer-name' }, m.name, h('small', {}, t('plan.assemble.onTheCanvas', { groups: counts[gr] }))),
      h('button', { class: 'btn btn-ghost btn-xs btn-square', title: off ? t('plan.main.showThisLayer') : t('plan.main.hideThisLayer'), 'aria-label': off ? t('plan.main.show', { name: m.name }) : t('plan.main.hide', { name: m.name }), 'aria-pressed': String(!off),
        onclick: () => { off ? hidden.delete(gr) : hidden.add(gr); try { localStorage.setItem(HIDE_KEY, JSON.stringify([...hidden])); } catch { /* fine */ } ctx.render(); } }, icon(off ? 'eyeOff' : 'eye', 14)));
  })) };
}

export function Assemble(ctx, plan) {
  const doc = ctx.doc;
  const hidden = hiddenSet(ctx);
  const allBlocks = ofPlan(doc, 'blocks', plan.id);
  const blocks = allBlocks.filter((b) => !hidden.has(groupOf(ctx, b)));
  const showing = new Set(blocks.map((b) => b.id));
  const wires = ofPlan(doc, 'wires', plan.id).filter((w) => showing.has(w.from) && showing.has(w.to));
  const byId = Object.fromEntries(blocks.map((b) => [b.id, b]));
  const placed = (kind, ref) => blocks.some((b) => b.kind === kind && (b.ref === ref || b.asset?.id === ref));
  ctx.views ??= {};
  // Centre fits every block in view (never larger than 100%).
  const home = (w, hgt) => {
    if (!blocks.length) return { x: 20, y: 20, z: 1 };
    const box = blocks.reduce((m, b) => ({ x0: Math.min(m.x0, b.x), y0: Math.min(m.y0, b.y), x1: Math.max(m.x1, b.x + 260), y1: Math.max(m.y1, b.y + 140) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const z = Math.max(0.25, Math.min(1, (w - 60) / (box.x1 - box.x0), (hgt - 80) / (box.y1 - box.y0)));
    return { x: 30 - box.x0 * z, y: 20 - box.y0 * z, z };
  };
  const vp = Viewport(ctx.views[`assemble:${plan.id}`] ??= {}, { home, min: 0.25, max: 2, buttons: [
    h('button', { class: 'btn btn-sm join-item', title: t('plan.assemble.lineEveryBlockUpIn'), onclick: () => tidy() }, icon('tidy', 15), t('plan.assemble.tidy')),
  ] });
  vp.el.classList.add('patch-vp');
  const patch = h('div', { class: 'patch', 'data-pan': '', style: `width:${W}px;height:${H}px` });
  const wireLayer = svg('svg', { class: 'patch-wires', width: W, height: H });
  vp.world.append(patch);
  // The lanes, behind everything.
  patch.append(...LANES.map((l) => h('div', { class: 'patch-lane', 'data-pan': '', style: `left:${l.x}px;width:${l.w}px;height:${H}px;--c:${l.color}` },
    h('div', { class: 'patch-lane-head' }, h('b', {}, l.label), h('small', {}, l.sub)))));
  patch.append(wireLayer);
  const z = () => vp.view.z;

  // Where to drop something added by clicking: the next free row in its column.
  const spot = (kind) => {
    const x = COLUMN[IDEAS.has(kind) ? 'idea' : kind] ?? 40;
    const ys = blocks.filter((b) => Math.abs(b.x - x) < 200).map((b) => b.y);
    let y = 30;
    while (ys.some((v) => Math.abs(v - y) < 90)) y += 100;
    return { x, y };
  };
  const addBlock = (data, at) => ctx.add('blocks', { planId: plan.id, title: null, strategyId: null, ref: null, ...data, ...(at ?? spot(data.kind)) });

  // The bins: everything that can be patched in.
  const cards = ofPlan(doc, 'cards', plan.id);
  const assets = cards.flatMap((c) => (c.assets ?? []).map((a) => ({ ...a, from: c })));
  const chip = (label, data, sub, color) => {
    const used = data.kind === 'asset' ? placed('asset', data.asset.id) : placed(data.kind, data.ref);
    return h('li', {}, h('button', {
      class: `bin-chip${used ? ' used' : ''}`, draggable: 'true', style: color ? `--c:${color}` : null,
      title: used ? t('plan.assemble.alreadyOnTheCanvasClick') : t('plan.assemble.dragOntoTheCanvasOr'),
      ondragstart: (e) => { e.dataTransfer.setData('application/x-studio-block', JSON.stringify(data)); e.dataTransfer.effectAllowed = 'copy'; },
      onclick: () => addBlock(data),
    }, h('span', { class: 'bin-chip-text' }, label || t('plan.assemble.blank'), sub && h('small', {}, sub))));
  };
  // Which bins are open is remembered through redraws, so clicking a chip leaves the list as it was.
  ctx.binOpen ??= {};
  const bin = (title, items, open = true) => {
    const el = h('details', { class: 'bin', open: ctx.binOpen[title] ?? open }, h('summary', {}, title, h('span', { class: 'badge badge-xs badge-ghost' }, items.length)), h('ul', {}, items));
    el.addEventListener('toggle', () => { ctx.binOpen[title] = el.open; });
    return el;
  };
  const planOnCanvas = blocks.some((b) => b.kind === 'plan');
  const bringIn = () => {
    const ops = bringInPlan(doc, ctx.strategy.doc, plan.id);
    if (!ops.length) { uiAlert(t('plan.assemble.everythingInThePlanIs')); return; }
    ctx.store.apply(col.batch(ops));
  };
  const bins = h('aside', { class: 'patch-bins', 'aria-label': t('plan.assemble.thingsToPatchIn') },
    h('div', { class: 'bin-add' },
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => addBlock({ kind: 'goal', title: t('plan.assemble.newGoal') }) }, icon('plus', 14), t('plan.assemble.goal')),
      h('button', { class: 'btn btn-sm btn-outline', onclick: () => addBlock({ kind: 'objective', title: t('plan.assemble.newObjective') }) }, icon('plus', 14), t('plan.road.objective')),
      h('button', { class: 'btn btn-sm btn-outline bin-add-wp', title: t('plan.assemble.aWorkplanWireItInto'), onclick: () => addBlock({ kind: 'workplan', title: t('plan.assemble.newWorkplan') }) }, icon('plus', 14), t('plan.assemble.workplan')),
      h('button', { class: 'btn btn-sm btn-ghost bin-add-note', title: t('plan.assemble.aNoteOnTheCanvas'), onclick: () => addBlock({ kind: 'note', title: t('plan.assemble.aNote') }, { x: 40, y: Math.max(30, ...blocks.map((b) => b.y + 140)) }) }, icon('note', 14), t('plan.timeline.note')),
      h('button', { class: 'btn btn-sm btn-soft bin-add-plan', title: planOnCanvas ? t('plan.assemble.addAnythingFromPlanThat') : t('plan.assemble.layOutThePlanIts'), onclick: bringIn }, icon('strategy', 14), planOnCanvas ? t('plan.assemble.bringInTheRestOf') : t('plan.assemble.bringInThePlan'))),
    planSlots(doc, plan.id).map((q) => bin(q.label, cards.filter((c) => c.quadrant === q.id).sort((a, b) => b.votes.length - a.votes.length)
      .map((c) => chip(c.text, { kind: 'card', ref: c.id }, c.votes.length ? `● ${c.votes.length}` : null, q.color)), q.id !== 'r' || !frameworkOf(doc, plan.id).results)),
    bin(t('plan.results.resultsFramework'), ofPlan(doc, 'results', plan.id).map((r) => chip(r.title, { kind: 'result', ref: r.id }, r.indicator, KIND.result.color))),
    bin(t('plan.assemble.context'), ofPlan(doc, 'context', plan.id).map((c) => chip(c.text, { kind: 'context', ref: c.id }, CONTEXT_KINDS.find((k) => k.id === c.kind)?.label, KIND.context.color))),
    bin(t('plan.assemble.assets'), assets.map((a) => chip(a.label, { kind: 'asset', asset: { id: a.id, kind: a.kind, ref: a.ref, mapId: a.mapId, label: a.label, url: a.url }, title: a.label }, kindById[a.kind]?.label, KIND.asset.color)), false));

  // Keep the bins where they were scrolled to through redraws.
  ctx.binScroll ??= {};
  bins.addEventListener('scroll', () => { ctx.binScroll[plan.id] = bins.scrollTop; }, { passive: true });
  queueMicrotask(() => { bins.scrollTop = ctx.binScroll[plan.id] ?? 0; });

  patch.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-studio-block')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  patch.addEventListener('drop', (e) => {
    const raw = e.dataTransfer.getData('application/x-studio-block');
    if (!raw) return;
    e.preventDefault();
    const r = patch.getBoundingClientRect();
    addBlock(JSON.parse(raw), { x: Math.round(Math.max(0, (e.clientX - r.left) / z() - 90)), y: Math.round(Math.max(0, (e.clientY - r.top) / z() - 20)) });
  });

  // A block picked (click its head): everything that feeds it and everything it feeds light up, and the wires flow.
  const focus = ctx.focusBlock && byId[ctx.focusBlock] ? ctx.focusBlock : null;
  const chain = new Set();
  const flowWires = new Set();
  if (focus) {
    const walk = (id, dir) => {
      for (const w of wires) {
        const [a, b] = dir === 'down' ? [w.from, w.to] : [w.to, w.from];
        if (a !== id || flowWires.has(w.id)) continue;
        flowWires.add(w.id);
        chain.add(b);
        walk(b, dir);
      }
    };
    chain.add(focus);
    walk(focus, 'down');
    walk(focus, 'up');
  }
  // Loose ends: a workplan, goal or objective that doesn't lead anywhere yet.
  const loose = blocks.filter((b) => ['workplan', 'goal', 'objective'].includes(b.kind) && !wires.some((w) => w.from === b.id));

  // Blocks.
  const els = {};
  for (const b of blocks) {
    const el = Block(ctx, b, doc, wires, z);
    if (focus) el.classList.add(chain.has(b.id) ? 'in-chain' : 'off-chain');
    if (b.id === focus) el.classList.add('focused');
    if (loose.includes(b)) el.classList.add('loose');
    els[b.id] = patch.appendChild(el);
  }
  patch.addEventListener('click', (e) => { if (ctx.focusBlock && (e.target === patch || e.target.closest('.patch-lane'))) { ctx.focusBlock = null; ctx.render(); } });

  // Wires, drawn once the blocks are laid out.
  const port = (id, side) => {
    const el = els[id];
    if (!el) return null;
    const p = el.querySelector(side === 'out' ? '.outlet' : '.inlet');
    if (!p) return null;
    return { x: el.offsetLeft + p.offsetLeft + p.offsetWidth / 2, y: el.offsetTop + p.offsetTop + p.offsetHeight / 2 };
  };
  const curve = (a, b) => { const dx = Math.max(40, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`; };
  const drawWires = () => {
    wireLayer.replaceChildren();
    for (const w of wires) {
      const a = port(w.from, 'out');
      const b = port(w.to, 'in');
      if (!a || !b) continue;
      const from = byId[w.from];
      const color = from.kind === 'card' ? cardSlot(doc, doc.cards[from.ref])?.color : KIND[from.kind]?.color;
      const g = svg('g', { class: `patch-wire${ctx.selWire === w.id ? ' on' : ''}${focus ? (flowWires.has(w.id) ? ' flow' : ' off-chain') : ''}` }, wireLayer);
      svg('path', { d: curve(a, b), class: 'wire-hit' }, g).addEventListener('click', () => { ctx.selWire = ctx.selWire === w.id ? null : w.id; ctx.render(); });
      svg('path', { d: curve(a, b), class: 'wire-line', stroke: color ?? '#59607a' }, g);
      if (ctx.selWire === w.id) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        patch.append(h('button', { class: 'btn btn-xs btn-error wire-remove', style: `left:${mid.x}px;top:${mid.y}px`, onclick: () => { ctx.selWire = null; ctx.remove('wires', w.id); } }, t('plan.assemble.removeWire')));
      }
    }
  };
  ctx.redrawWires = drawWires;
  requestAnimationFrame(drawWires);

  // Patching: drag from an outlet to an inlet.
  patch.addEventListener('pointerdown', (e) => {
    const out = e.target.closest('.outlet');
    if (!out || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const fromId = out.closest('.block').dataset.id;
    const a = port(fromId, 'out');
    const temp = svg('path', { class: 'wire-temp', d: '' }, wireLayer);
    ctx.dragging = true;
    patch.classList.add('patching');
    for (const el of patch.querySelectorAll('.block')) el.classList.toggle('can-take', canWire(byId[fromId], byId[el.dataset.id]));
    const at = (ev) => { const r = patch.getBoundingClientRect(); return { x: (ev.clientX - r.left) / z(), y: (ev.clientY - r.top) / z() }; };
    const move = (ev) => temp.setAttribute('d', curve(a, at(ev)));
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      temp.remove();
      patch.classList.remove('patching');
      ctx.endDrag();
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.block');
      const toId = target?.dataset.id;
      if (!toId || !canWire(byId[fromId], byId[toId])) { ctx.render(); return; }
      if (wires.some((w) => w.from === fromId && w.to === toId)) { ctx.render(); return; }
      ctx.add('wires', { planId: plan.id, from: fromId, to: toId });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  /* Tidy: each lane in a column, ordered by where what it feeds sits, so wires cross as little as they can. */
  const tidy = () => {
    const outs = (id) => wires.filter((w) => w.from === id).map((w) => byId[w.to]).filter(Boolean);
    const ins = (id) => wires.filter((w) => w.to === id).map((w) => byId[w.from]).filter(Boolean);
    const y = {};
    const stack = (list, gap, top = 30) => { let at = top; for (const b of list) { y[b.id] = at; at += gap; } };
    const mean = (xs, fallback) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback);
    const lane = (k) => blocks.filter((b) => laneOf(b) === k);
    stack(lane('plan').sort((a, b) => a.y - b.y), 140, 200);
    stack(lane('objective').sort((a, b) => mean(outs(a.id).map((tt) => y[tt.id] ?? tt.y), a.y) - mean(outs(b.id).map((tt) => y[tt.id] ?? tt.y), b.y) || a.y - b.y), 130);
    stack(lane('goal').sort((a, b) => mean(outs(a.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + a.y) - mean(outs(b.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + b.y)), 120);
    stack(lane('workplan').sort((a, b) => mean(outs(a.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + a.y) - mean(outs(b.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + b.y)), 135);
    stack(lane('idea').sort((a, b) => mean(outs(a.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + a.y) - mean(outs(b.id).map((tt) => y[tt.id] ?? tt.y), 1e6 + b.y)), 105);
    // The plan sits level with the middle of its objectives.
    for (const p of lane('plan')) { const ys = ins(p.id).map((o) => y[o.id]); if (ys.length) y[p.id] = Math.round(mean(ys, y[p.id])); }
    const notes = lane('note');
    const ops = blocks.filter((b) => b.kind !== 'note' && y[b.id] != null).map((b) => studioOps.update('blocks', b.id, { x: COLUMN[laneOf(b)], y: Math.round(y[b.id]) }))
      .filter((op, i) => { const b = blocks.filter((x) => x.kind !== 'note' && y[x.id] != null)[i]; return b.x !== op.patch.x || b.y !== op.patch.y; });
    if (!ops.length) return;
    ctx.store.apply(col.batch(ops));
    void notes;
  };
  /* The story of the picked block: where it comes from and where it leads, in words. */
  const story = () => {
    if (!focus) return null;
    const name = (b) => (b.kind === 'card' ? upFirst(cardSlot(doc, doc.cards[b.ref])?.one ?? '') : KIND[b.kind].label);
    const words = (b) => cutTo(b.strategyId && ctx.strategy.doc.nodes[b.strategyId]?.title || blockLabel(doc, b) || name(b), 38);
    const down = [];
    for (let b = byId[focus], seen = new Set(); b && !seen.has(b.id); ) { seen.add(b.id); down.push(b); b = wires.filter((w) => w.from === b.id).map((w) => byId[w.to])[0]; }
    const feeds = [...chain].filter((id) => id !== focus && !down.some((d) => d.id === id)).length;
    return h('div', { class: 'patch-story', role: 'status' },
      down.map((b, i) => [i > 0 && h('span', { class: 'patch-story-arrow' }, '→'), h('span', { class: 'patch-story-step', style: `--c:${b.kind === 'card' ? cardSlot(doc, doc.cards[b.ref])?.color : KIND[b.kind].color}` }, h('small', {}, name(b)), words(b))]),
      down.length === 1 && h('span', { class: 'muted' }, ['workplan', 'goal', 'objective'].includes(down[0].kind) ? t('plan.assemble.leadsNowhereYetPatchIts') : ''),
      feeds > 0 && h('span', { class: 'muted' }, ` · ${t('plan.assemble.feeds', { n: feeds })}`),
      h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { ctx.focusBlock = null; ctx.render(); } }, icon('close', 12), t('plan.assemble.clear')));
  };

  const send = async () => {
    const out = sendToPlan(doc, ctx.strategy.doc, plan.id);
    if (!out.made && !out.updated) { uiAlert(t('plan.assemble.addAnObjectiveBlockAnd')); return; }
    const msg = [t('plan.assemble.thisMakesNewAndUpdates', { made: out.made, updated: out.updated, title: plan.title }),
      out.loose && t('plan.assemble.looseGoals', { n: out.loose })].filter(Boolean).join('\n\n');
    if (!await uiConfirm(msg)) return;
    ctx.strategy.apply(col.batch(out.strategyOps));
    if (out.studioOps.length) ctx.store.apply(col.batch(out.studioOps));
    ctx.flash = { text: t('plan.assemble.sentToPlanMadeUpdated', { made: out.made, updated: out.updated }), until: Date.now() + 10000 };
    ctx.render();
  };
  // The note stays up a while, through redraws from other people's saves.
  const flash = ctx.flash?.until > Date.now() ? ctx.flash.text : null;

  return h('div', { class: 'assemble' },
    h('div', { class: 'assemble-bar' },
      story() ?? h('p', { class: 'muted' }, t('plan.assemble.dragIdeasInFromThe'), h('span', { class: 'port-demo out' }), t('plan.assemble.intoAnInlet'), h('span', { class: 'port-demo in' }), t('plan.assemble.clickABlock')),
      h('span', { class: 'spacer' }),
      loose.length > 0 && h('button', { class: 'btn btn-sm btn-ghost patch-loose-btn', title: t('plan.assemble.workplansGoalsAndObjectivesThat'),
        onclick: () => { const i = loose.findIndex((b) => b.id === focus); ctx.focusBlock = loose[(i + 1) % loose.length].id; ctx.render(); } }, h('span', { class: 'loose-dot' }), t('plan.assemble.looseEnds', { n: loose.length })),
      flash && h('span', { class: 'badge badge-success badge-soft', role: 'status' }, flash, ' ', h('a', { class: 'link', href: `strategy.html#${plan.id}` }, t('plan.assemble.open'))),
      h('button', { class: 'btn btn-sm btn-primary', onclick: send }, icon('upload', 14), t('plan.assemble.sendToPlan'))),
    h('div', { class: 'assemble-body' }, bins, vp.el));
}

const upFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cutTo = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

function Block(ctx, b, doc, wires, z) {
  const k = KIND[b.kind];
  const card = b.kind === 'card' ? doc.cards[b.ref] : null;
  const q = card && cardSlot(doc, card);
  const color = q?.color ?? k.color;
  const inPlan = b.strategyId && ctx.strategy.doc.nodes[b.strategyId];
  const feeds = wires.filter((w) => w.to === b.id).length;
  const editable = !!k.editable;
  const title = inPlan?.title ?? b.title;
  const rename = (e) => {
    const next = e.target.value.trim() || k.label;
    ctx.put('blocks', b.id, { title: next });
    if (inPlan && next !== inPlan.title) ctx.strategy.apply(strategyOps.update(inPlan.id, { title: next }));
  };
  const tasks = b.kind === 'workplan' && inPlan ? taskSummary(ctx.strategy.doc, inPlan.id).total : null;
  const el = h('div', { class: `block kind-${b.kind}${editable ? ' big' : ''}${inPlan?.draft ? ' is-draft' : ''}`, style: `left:${b.x}px;top:${b.y}px;--c:${color}`, 'data-id': b.id },
    k.inlet && h('span', { class: 'inlet', title: { goal: t('plan.assemble.inletWireIdeasAndWorkplans'), objective: t('plan.assemble.inletWireGoalsAndIdeas'), plan: t('plan.assemble.inletWireObjectivesIn') }[b.kind] }),
    h('div', { class: 'block-head', onpointerdown: (e) => dragBlock(ctx, el, b, e, z) },
      h('span', {}, q ? q.label.replace(/s$/, '').replace(/ie$/, 'y') : k.label),
      editable && feeds > 0 && h('small', {}, t('plan.assemble.in', { feeds })),
      h('span', { class: 'spacer' }),
      inPlan && h('a', { class: 'block-link', href: `strategy.html#${b.strategyId}`, title: inPlan.draft ? t('plan.assemble.aDraftInPlanOpen') : t('plan.assemble.inPlanOpenIt'), onpointerdown: (e) => e.stopPropagation() }, inPlan.draft ? t('plan.tree.draft') : t('plan.assemble.inPlan')),
      h('button', { class: 'block-x', title: t('plan.assemble.removeFromTheCanvas'), 'aria-label': t('plan.assemble.removeBlock'), onpointerdown: (e) => e.stopPropagation(),
        onclick: () => {
          ctx.remove('wires', wires.filter((w) => w.from === b.id || w.to === b.id).map((w) => w.id));
          ctx.remove('blocks', b.id);
        } }, '×')),
    editable
      ? h('textarea', { class: 'block-title', name: `bl-${b.id}`, rows: 2, 'aria-label': t('plan.assemble.title', { label: k.label }), onchange: rename }, title)
      : h('div', { class: 'block-text' }, b.kind === 'asset' ? [icon(kindById[b.asset?.kind]?.icon ?? 'doc', 14), ' '] : null, blockLabel(doc, b)),
    b.kind === 'workplan' && h('div', { class: 'block-foot' },
      inPlan
        ? [h('span', {}, t('plan.count.tasks', { n: tasks })), h('a', { class: 'link', href: `strategy.html#${inPlan.id}`, onpointerdown: (e) => e.stopPropagation() }, t('plan.assemble.datesPeopleTasks'))]
        : h('span', { class: 'muted' }, t('plan.assemble.wireIntoAGoalThen'))),
    !k.noOutlet && h('span', { class: 'outlet', title: { workplan: t('plan.assemble.outletDragToAGoal'), goal: t('plan.assemble.outletDragToAnObjective'), objective: t('plan.assemble.outletDragToThePlan') }[b.kind] ?? t('plan.assemble.outletDragToAGoal2') }));
  return el;
}

function dragBlock(ctx, el, b, e, z) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const start = { x: e.clientX, y: e.clientY };
  ctx.dragging = true;
  el.classList.add('dragging');
  let pos = { x: b.x, y: b.y };
  const move = (ev) => {
    pos = { x: Math.max(-340, Math.min(W - 180, b.x + (ev.clientX - start.x) / z())), y: Math.max(0, Math.min(H - 60, b.y + (ev.clientY - start.y) / z())) };
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
    ctx.redrawWires?.();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    el.classList.remove('dragging');
    ctx.endDrag();
    if (pos.x !== b.x || pos.y !== b.y) ctx.put('blocks', b.id, { x: Math.round(pos.x), y: Math.round(pos.y) });
    else { ctx.focusBlock = ctx.focusBlock === b.id ? null : b.id; ctx.render(); }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
