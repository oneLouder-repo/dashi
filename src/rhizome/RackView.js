/**
 * The rack (Rhizome stage 3): twin racks of modules, cabled together.
 * Rack A (left) holds the controls, rack B (right) the screens and engines,
 * so a knob turned on the left shows on a screen on the right.
 *
 * The look: a 1950s rack. Wood cheeks, brushed rails with screws, ivory
 * faceplates, bakelite knobs, CRT screens with scanlines, VU needles and
 * coloured patch cables. The engines (the AI visualiser, Claude, the open
 * slot) are modern glass, on purpose: the future, plugged into the past.
 *
 * Rack 2.0 (d, 2026-11-27) draws the same patch another way: one
 * full-width rack in rows, like Reason, in the late-90s sampler look (warm
 * white panels, big knurled dials, backlit dot-matrix screens, rubber pads),
 * with the modules, the neuro-symbolic tools and an inspector in draggable
 * tool panels. Classic / 2.0 on the strip switches, per person; the patch,
 * the engine and every module are the same in both.
 *
 * Rack(env) draws it; env = { doc, save, render, ctx, canSet, toast, linkFact }.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { MODULES, CATEGORIES, FIELDS, HP, LIST_SOURCE, TYPE_SOURCE, order, isNumeric, blankPatch, addModule, removeModule, moveModule, swapRack, placeModule, inRack, rowsOf, connect, disconnect, runPatch, ruleToPatch, patchToRule, starterPatch, describeModule, unfoldTranslator, museVariants, hashOf } from './rack.js';
import { MOCK_MODEL, usageOf } from './neuro.js';
import { RULES, ruleById, OPS } from './rules.js';
import { TIPS, tipById } from './tips.js';
import { ENTITY_TYPES, typeLabel } from './facts.js';
import { themeById } from './setup.js';
import { graphOf, plotLayout, spectrumOf, vennCounts } from './rackGraph.js';
import { VisualiserPanel } from './VisualiserView.js';
import { Readout, readoutLines } from './Readout.js';
import { RippleMark } from '../ui/Wordmark.js';
import { Drawer } from '../ui/drawer.js';
import { PLUGINS } from '../plugins.js';
import { AskClaude, aiOn } from '../ai/askUi.js';
import { loadOrg } from '../platform/docs.js';
import { loadDoc } from '../platform/storage.js';
import { usable, isSigned } from '../ai/weaveGate.js';
import { t } from '../i18n/index.js';

const svgNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, parent = null) => {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (parent) parent.append(el);
  return el;
};
const n = (count, word, _plural = null) => t(`rhizome.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const CAT_TONE = { Routing: '#56657f', Sources: '#3e8fa6', Shapers: '#ee7d2b', Logic: '#8a4fd8', 'Sets & graphs': '#2e9d8f', Voice: '#d23c2c', Displays: '#22252b', Engines: '#2f6fd6', 'Neuro-symbolic': '#6c4ee6' };
const PCTS = ['p25', 'p50', 'p75', 'p90'];
const PCT_LABEL = { p25: '25%', p50: 'median', p75: '75%', p90: '90%' };

let flipped = false; // looking at the back of the rack
const visState = {}; // where each visualiser is up to (lane, playing, speed), kept across re-renders
let selected = null; // the module the Rack 2.0 inspector shows
const tutorState = {}; // which question each Tutor is on, and whether its answer shows
let trayTab = 'modules'; // the Rack 2.0 tool tray's open tab
const TRAY_KEY = 'dashi.rhizome.rack2-tray';

/** Classic ('1') or Rack 2.0 ('2'), remembered per person in this browser. */
const VKEY = 'dashi.rhizome.rack-view';
export const rackVersion = () => { try { return localStorage.getItem(VKEY) === '2' ? '2' : '1'; } catch { return '1'; } };
const setRackVersion = (v) => { try { localStorage.setItem(VKEY, v); } catch { /* private window: just for now */ } };
/**
 * Rack 2.0 mixes makers, like a real studio rack (d, 2026-11-27): each kind
 * of module takes a family look, all wearing the Dashi badge. The looks are
 * inspired by late-90s gear, not copies of it, and name no maker.
 *   sampler  warm white, red labels, green-yellow LCD (the big samplers)
 *   module   slate blue, yellow labels, amber LCD (rack sound modules)
 *   groove   charcoal, orange labels, red LED readouts (grooveboxes)
 *   station  graphite, teal labels, blue-green LCD (workstations)
 *   pads     pale grey, blue LCD and rubber pads (the drum machines), for the neuro-symbolic tools
 */
const FAMILY = { Routing: 'groove', Sources: 'sampler', Shapers: 'module', Logic: 'module', 'Sets & graphs': 'station', Voice: 'sampler', Displays: 'groove', Engines: 'station', 'Neuro-symbolic': 'pads' };
const FAMILY_OF = { scope: 'module', printer: 'sampler', meter: 'sampler', venn: 'station', spectrum: 'groove', plotter: 'sampler' };
/** A Rack 2.0 row is the whole width, so it holds twice a classic row. */
const HP2 = HP * 2;

export function Rack(env, patchId) {
  const { doc, canSet } = env;
  doc.patches ??= {};
  let patch = doc.patches[patchId] ?? Object.values(doc.patches).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  if (!patch) {
    patch = starterPatch();
    if (canSet) { patch.at = new Date().toISOString(); doc.patches[patch.id] = patch; env.save(); }
  }
  const commit = (note) => {
    patch.at = new Date().toISOString();
    if (canSet) { doc.patches[patch.id] = patch; env.save(note); }
    env.render();
  };
  const v2 = rackVersion() === '2';
  const { signals, inputs, traces } = runPatch(patch, env.ctx());
  const facts = env.ctx().facts;
  const measures = env.ctx().measures;

  /* ------------------------------------------------------ the strip above */
  const compiled = patchToRule(patch);
  const own = doc.ownRules?.[compiled.rule?.id];
  const strip = h('div', { class: 'rk-strip' },
    h('select', { class: 'select select-bordered select-sm rk-pick', title: t('rhizome.labView.yourPatches'), onchange: (e) => { location.hash = `#rack/${e.target.value}`; } },
      Object.values(doc.patches).map((p) => h('option', { value: p.id, selected: p.id === patch.id }, p.name || t('rhizome.rackView.untitledPatch'))),
      doc.patches[patch.id] ? null : h('option', { value: patch.id, selected: true }, patch.name)),
    canSet ? h('input', { class: 'input input-bordered input-sm rk-name', value: patch.name, maxlength: 80, title: t('rhizome.rackView.thePatchsName'), onchange: (e) => { patch.name = e.target.value.trim() || t('rhizome.rackView.untitledPatch'); commit(t('rhizome.auto.rackView.renamed')); } }) : h('b', {}, patch.name),
    canSet && h('label', { class: 'rk-vis', title: t('rhizome.rackView.publicPatchesWillBeOffered') },
      h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: patch.visibility !== 'private', onchange: (e) => { patch.visibility = e.target.checked ? 'public' : 'private'; commit(e.target.checked ? t('rhizome.rackView.public') : t('rhizome.rackView.private')); } }),
      patch.visibility === 'private' ? t('rhizome.rackView.private') : t('rhizome.rackView.public')),
    h('span', { class: 'rk-grow' }),
    h('div', { class: 'rk-vtoggle', role: 'radiogroup', 'aria-label': t('rhizome.rackView.whichRack') },
      [['1', t('rhizome.auto.rackView.classic')], ['2', t('rhizome.auto.rackView.rack20')]].map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(rackVersion() === v), class: rackVersion() === v ? 'on' : '',
        title: v === '2' ? t('rhizome.rackView.oneWideRackToolPanels') : t('rhizome.rackView.theTwin1950sRacks'), onclick: () => { if (rackVersion() !== v) { setRackVersion(v); env.render(); } } }, label))),
    h('button', { class: `btn btn-sm ${flipped ? 'btn-primary' : 'btn-ghost'}`, 'aria-pressed': String(flipped), title: t('rhizome.rackView.turnTheRackRoundTo'), onclick: () => { flipped = !flipped; env.render(); } }, icon('swap', 14), flipped ? t('rhizome.rackView.front') : t('rhizome.rackView.flip')),
    canSet && h('select', { class: 'select select-bordered select-sm', title: t('rhizome.rackView.openOneOfTheBuilt'), onchange: (e) => {
      if (!e.target.value) return;
      const p = ruleToPatch(ruleById[e.target.value]);
      p.at = new Date().toISOString();
      doc.patches[p.id] = p; env.save(t('rhizome.auto.rackView.openedInTheRack', { name: p.name }));
      location.hash = `#rack/${p.id}`;
    } }, h('option', { value: '' }, t('rhizome.rackView.openARule')), RULES.map((r) => h('option', { value: r.id }, r.name))),
    canSet && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { const p = blankPatch(); p.at = new Date().toISOString(); doc.patches[p.id] = p; env.save(t('rhizome.auto.rackView.aNewEmptyRack')); location.hash = `#rack/${p.id}`; } }, icon('plus', 14), t('rhizome.rackView.new')),
    canSet && h('button', { class: `btn btn-sm ${own ? 'btn-outline' : 'btn-primary'}`, disabled: !compiled.rule, title: compiled.problem ?? t('rhizome.auto.rackView.keepThisPatchAsOne'), onclick: () => {
      const rule = { ...compiled.rule, visibility: patch.visibility ?? 'public', patchId: patch.id };
      (doc.ownRules ??= {})[rule.id] = rule;
      if (!(doc.analyses ?? []).includes('own')) doc.analyses = [...(doc.analyses ?? []), 'own'];
      commit(own ? t('rhizome.auto.rackView.yourRuleIsUpdated') : t('rhizome.auto.rackView.addedToAnalysesAsOne'));
    } }, icon('check', 14), own ? t('rhizome.rackView.updateMyRule') : t('rhizome.rackView.addToAnalyses')),
    canSet && Object.keys(doc.patches).length > 1 && h('button', { class: 'btn btn-sm btn-ghost', title: t('rhizome.rackView.deleteThisPatch'), onclick: async () => {
      if (!(await env.confirm(t('rhizome.auto.rackView.deleteThePatch', { name: patch.name })))) return;
      delete doc.patches[patch.id];
      env.save(t('rhizome.auto.rackView.patchDeleted'));
      location.hash = '#rack';
    } }, icon('trash', 14)));

  /* ------------------------------------------------------ the module drawer */
  const addButtons = (cats) => cats.map((cat) => h('div', { class: 'rk-cat' },
      h('small', { style: `--c:${CAT_TONE[cat]}` }, cat),
      Object.entries(MODULES).filter(([, d]) => d.cat === cat).map(([type, d]) => h('button', {
        class: `rk-add ${d.look}${d.neuro ? ' neuro' : ''}`, title: d.blurb, disabled: !canSet || (type === 'patchbay' && patch.modules.some((m) => m.type === 'patchbay')),
        onclick: () => { const made = addModule(patch, type); selected = made?.id ?? selected; commit(t('rhizome.auto.rackView.added', { label: d.label })); },
        draggable: v2 && canSet ? 'true' : null, ondragstart: v2 ? (e) => { e.dataTransfer.setData('text/x-rk-module', type); e.dataTransfer.effectAllowed = 'copy'; } : null,
      }, h('b', {}, d.label), h('span', {}, d.neuro ? 'mock' : d.stage ? t('rhizome.auto.rackView.stage', { stage: d.stage }) : d.stage === null ? t('rhizome.auto.rackView.open') : t('rhizome.auto.rackView.hp', { hp: d.hp }))))));
  const drawer = h('aside', { class: 'rk-drawer' },
    h('h4', {}, t('rhizome.rackView.modules')),
    CATEGORIES.map((cat) => h('div', { class: 'rk-cat' },
      h('small', { style: `--c:${CAT_TONE[cat]}` }, cat),
      Object.entries(MODULES).filter(([, d]) => d.cat === cat).map(([type, d]) => h('button', {
        class: `rk-add ${d.look}`, title: d.blurb, disabled: !canSet || (type === 'patchbay' && patch.modules.some((m) => m.type === 'patchbay')),
        onclick: () => { addModule(patch, type); commit(t('rhizome.auto.rackView.added', { label: d.label })); },
      }, h('b', {}, d.label), h('span', {}, d.stage ? t('rhizome.auto.rackView.stage', { stage: d.stage }) : d.stage === null ? t('rhizome.auto.rackView.open') : t('rhizome.auto.rackView.hp', { hp: d.hp })))))),
    h('p', { class: 'rk-hint' }, t('rhizome.rackView.dragFromAJackTo')));

  /* ------------------------------------------------------ the twin racks */
  const stage = h('div', { class: 'rk-stage' });
  const cables = svg('svg', { class: 'rk-cables', 'aria-hidden': 'true' });
  const racks = h('div', { class: `rk-twins${v2 ? ' rk-one' : ''}` },
    Case('a', v2 ? t('rhizome.auto.rackView.controls') : t('rhizome.auto.rackView.rackAControls')), Case('b', v2 ? t('rhizome.auto.rackView.screensEnginesNeuroSymbolic') : t('rhizome.auto.rackView.rackBScreensAndEngines')));
  stage.append(racks, cables);

  function Case(rack, title) {
    const mods = inRack(patch, rack);
    const width = v2 ? HP2 : HP;
    const rows = rowsOf(mods, width);
    return h('section', { class: `rk-case rk-${rack}` },
      h('div', { class: 'rk-cheek' }),
      h('div', { class: 'rk-body' },
        h('div', { class: 'rk-plate' }, h('span', {}, title), h('em', {}, v2 ? (rack === 'a' ? 'RHIZOME · RULES' : 'RHIZOME · NEURO') : rack === 'a' ? 'RHIZOME' : 'MODEL 3')),
        rows.length ? rows.map((row) => h('div', { class: 'rk-row' },
          h('div', { class: 'rk-rail' }),
          h('div', { class: 'rk-mods' }, row.map((m) => Module(m)), Blank(width - row.reduce((s, m) => s + (MODULES[m.type]?.hp ?? 10), 0))),
          h('div', { class: 'rk-rail' }))) : h('div', { class: 'rk-row' }, h('div', { class: 'rk-rail' }), h('div', { class: 'rk-mods' }, Blank(width, rack === 'a' ? (v2 ? t('rhizome.auto.rackView.addModulesFromTheModules') : t('rhizome.auto.rackView.addModulesFromTheLeft')) : (v2 ? t('rhizome.auto.rackView.screensEnginesAndNeuroSymbolic') : t('rhizome.auto.rackView.screensAndEnginesLandHere')))), h('div', { class: 'rk-rail' }))),
      h('div', { class: 'rk-cheek' }));
  }
  function Blank(hp, words = '') { return hp > 0 ? h('div', { class: 'rk-blank', style: `flex:${hp} 1 0` }, words && h('span', {}, words)) : null; }

  /* ------------------------------------------------------ one module */
  function Module(m) {
    const def = MODULES[m.type];
    const ins = inputs[m.id] ?? {};
    const outs = signals[m.id] ?? {};
    const p = m.params ?? {};
    const set = (patchParams, note = null) => { Object.assign(m.params, patchParams); commit(note); };
    const face = m.type === 'visualiser' ? VisFace(m, p, set) : m.type === 'claude' ? ClaudeFace(m, def, ins, outs, p, set) : m.type === 'weave' ? WeaveFace(m, ins, outs, p, set) : def.neuro ? NeuroFace(m, def, ins, outs, p, set) : def.look === 'digital' ? Digital(m, def, ins) : Face(m, def, ins, outs, p, set);
    const movable = canSet && m.type !== 'patchbay';
    return h('div', { class: `rk-mod ${def.look}${def.neuro ? ' neuro' : ''} t-${m.type}${v2 ? ` fam-${FAMILY_OF[m.type] ?? FAMILY[def.cat] ?? 'sampler'}` : ''}${v2 && selected === m.id ? ' sel' : ''}`, style: `flex:${def.hp} 1 0;--c:${CAT_TONE[def.cat]}`, 'data-mod': m.id },
      h('header', { onclick: v2 ? (e) => { if (e.target.closest('button')) return; selected = selected === m.id ? null : m.id; if (selected) trayTab = 'inspect'; env.render(); } : null, title: v2 ? t('rhizome.rackView.clickToInspect') : null },
        movable ? Grip(m, def) : h('i', { class: 'rk-screw' }),
        h('span', { class: 'rk-title', title: def.label }, h('span', { class: 'rk-title-long' }, def.label), def.short ? h('span', { class: 'rk-title-short' }, def.short) : null),
        movable ? h('button', { type: 'button', class: 'rk-x', title: t('rhizome.rackView.takeTheOutOfThe', { label: def.label }), 'aria-label': t('rhizome.rackView.takeTheOutOfThe', { label: def.label }), onclick: () => { removeModule(patch, m.id); commit(t('rhizome.auto.rackView.takenOut', { label: def.label })); } }, '×') : h('i', { class: 'rk-screw' })),
      m.type === 'visualiser' ? h('span', { class: 'rk-brand-future', 'aria-hidden': 'true' }, h('b', {}, t('rhizome.rackView.dashi')), h('i', {}), h('small', {}, t('rhizome.rackView.vis01'))) : null,
      face,
      def.brand || (v2 && m.type !== 'visualiser') ? h('span', { class: 'rk-logo', title: 'Dashi' }, RippleMark(15, 'rk-logo-mark')) : null,
      Jacks(m, def, ins, outs));
  }

  /* ------------------------------------------------------ grab a module by its handle */
  // Drag the handle to move a module anywhere in either rack; the arrow keys
  // move it too (left and right along the rack, up and down to the other rack).
  function Grip(m, def) {
    return h('button', {
      type: 'button', class: 'rk-grip', title: t('rhizome.rackView.dragToMoveTheArrow', { label: def.label }), 'aria-label': t('rhizome.rackView.moveThe', { label: def.label }),
      onkeydown: (e) => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (d) { e.preventDefault(); if (moveModule(patch, m.id, d)) { commit(); refocus(m.id); } }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); swapRack(patch, m.id); commit(); refocus(m.id); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeModule(patch, m.id); commit(t('rhizome.auto.rackView.takenOut', { label: def.label })); }
      },
      onpointerdown: (e) => startMove(e, m),
    }, h('i', {}), h('i', {}), h('i', {}));
  }
  const refocus = (id) => requestAnimationFrame(() => document.querySelector(`[data-mod="${id}"] .rk-grip`)?.focus());
  function startMove(e, m) {
    if (e.button > 0) return;
    e.preventDefault();
    const el = stage.querySelector(`[data-mod="${m.id}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('rk-ghost');
    Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    el.classList.add('rk-moving');
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    let drop = null;
    const clear = () => stage.querySelectorAll('.rk-drop-before, .rk-drop-after, .rk-drop-end').forEach((x) => x.classList.remove('rk-drop-before', 'rk-drop-after', 'rk-drop-end'));
    const move = (ev) => {
      ghost.style.left = `${ev.clientX - dx}px`;
      ghost.style.top = `${ev.clientY - dy}px`;
      ghost.hidden = true;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      ghost.hidden = false;
      clear();
      drop = null;
      const target = under?.closest('[data-mod]');
      const caseEl = under?.closest('.rk-case');
      if (target && target !== el && target.closest('.rk-twins') === racks) {
        const tm = patch.modules.find((x) => x.id === target.dataset.mod);
        if (!tm) return;
        const tr = target.getBoundingClientRect();
        const after = tm.type === 'patchbay' || ev.clientX > tr.left + tr.width / 2;
        target.classList.add(after ? 'rk-drop-after' : 'rk-drop-before');
        drop = { rack: tm.rack ?? (caseEl?.classList.contains('rk-b') ? 'b' : 'a'), ref: tm.id, after };
      } else if (caseEl && !target) {
        caseEl.classList.add('rk-drop-end');
        drop = { rack: caseEl.classList.contains('rk-b') ? 'b' : 'a', ref: null, after: false };
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ghost.remove();
      el.classList.remove('rk-moving');
      clear();
      if (drop && placeModule(patch, m.id, drop.rack, drop.ref, drop.after)) commit(t('rhizome.auto.rackView.moved'));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /** Everything on a cable, in full, in a tray. */
  function openReadout(signal, title) {
    const n = signal?.kind === 'findings' ? signal.findings.length : signal?.rows?.length ?? 0;
    Drawer({ title, sub: t('rhizome.auto.rackView.inFull', { x: n, x2: signal?.kind === 'findings' ? (n === 1 ? 'finding' : 'findings') : (n === 1 ? 'row' : 'rows') }), wide: true, body: Readout(signal, { typeLabel, toast: env.toast }) });
  }

  /* ------------------------------------------------------ the AI visualiser */
  function VisFace(m, p, set) {
    const trace = traces[m.id];
    const state = (visState[m.id] ??= { lane: 0, playing: false, speed: 'normal' });
    if (!trace) return h('div', { class: 'rk-face' });
    const panel = (big, st) => VisualiserPanel({
      trace, state: st, big, canSet, graph: graphOf(facts),
      onAsk: (q) => { set({ q, mode: 'ask' }, t('rhizome.auto.rackView.askedTheVisualiser')); },
      onWeights: (weights) => set({ weights }),
      mode: p.mode ?? 'ask', pick: Number(p.pick) || 0,
      onMode: (mode) => set({ mode, pick: 0 }, mode === 'statements' ? t('rhizome.auto.rackView.theVisualiserReadsTheRacks') : t('rhizome.auto.rackView.theVisualiserTakesQuestions')),
      onPick: (pick) => set({ pick }),
      onExpand: big ? null : () => openTray(),
    });
    const openTray = () => {
      const st = { ...state, playing: false };
      Drawer({ title: t('rhizome.rackView.aiVisualiser'), sub: t('rhizome.rackView.watchATinyEngineThink'), wide: true, body: panel(true, st), onClose: () => { Object.assign(state, st, { playing: false }); env.render(); } });
    };
    return h('div', { class: 'rk-face rk-vis-face' }, panel(false, state));
  }

  function Jacks(m, def, ins, outs) {
    if (m.type === 'patchbay') return null; // the patchbay's jacks are its face
    return h('footer', { class: 'rk-jacks' },
      h('div', {}, def.ins.map((port) => Jack(m, port, 'in', ins[port]))),
      h('div', {}, def.outs.map((port) => Jack(m, port, 'out', outs[port]))));
  }
  function Jack(m, port, dir, sig) {
    const count = sig ? (sig.kind === 'findings' ? sig.findings.length : sig.rows.length) : null;
    return h('span', { class: `rk-jack ${dir}${sig && count ? ' live' : ''}`, 'data-jack': `${m.id}|${port}|${dir}`, title: `${dir === 'in' ? t('rhizome.auto.rackView.in') : t('rhizome.auto.rackView.out')}: ${port}${count != null ? ` · ${count}` : ''}`, onpointerdown: (e) => startCable(e, m, port, dir) },
      h('i', {}), h('small', {}, port === 'in' || port === 'out' ? dir.toUpperCase() : port === 'reject' ? 'REJ' : port.toUpperCase()));
  }

  /* ------------------------------------------------------ analog faces */
  function Face(m, def, ins, outs, p, set) {
    const rows = (s) => (s?.kind === 'rows' ? s.rows : []);
    if (m.type === 'facts') {
      const types = Object.keys(ENTITY_TYPES).filter((tt) => Object.values(facts.entities).some((e) => e.type === tt));
      return h('div', { class: 'rk-face' },
        Nixie(rows(outs.out).length),
        Knob({ label: 'type', options: types, value: p.type, show: (tt) => typeLabel(tt, 2), onChange: (v) => set({ type: v }), big: true }));
    }
    if (m.type === 'measure') {
      const lists = Object.keys(measures.lists).filter((l) => l !== 'supported');
      return h('div', { class: 'rk-face' },
        Nixie(rows(outs.out).length),
        Knob({ label: 'measure', options: lists, value: p.list, show: (l) => l.replace(/([A-Z])/g, ' $1').toLowerCase(), onChange: (v) => set({ list: v }) }));
    }
    if (m.type === 'filter') {
      const numeric = isNumeric(p.field);
      const ops = numeric ? ['lte', 'lt', 'gte', 'gt', 'eq'] : ['eq', 'ne', 'yes', 'no'];
      return h('div', { class: 'rk-face' },
        h('div', { class: 'rk-knobs' },
          Knob({ label: 'field', options: Object.keys(FIELDS), value: p.field, show: (f) => FIELDS[f], onChange: (v) => set({ field: v, op: isNumeric(v) ? (isNumeric(p.field) ? p.op : 'lte') : 'eq', pct: isNumeric(v) ? p.pct ?? 'p25' : null }) }),
          Knob({ label: 'test', options: ops, value: ops.includes(p.op) ? p.op : ops[0], show: (o) => OPS[o]?.label ?? o, onChange: (v) => set({ op: v }) })),
        numeric
          ? Knob({ label: 'level', options: PCTS, value: p.pct ?? 'p25', show: (x) => t('rhizome.auto.rackView.your', { x: PCT_LABEL[x] }), onChange: (v) => set({ pct: v }), small: true })
          : ['yes', 'no'].includes(p.op) ? null : h('input', { class: 'rk-tape', value: p.value ?? '', placeholder: t('rhizome.rackView.value'), disabled: !canSet, onchange: (e) => set({ value: e.target.value.trim() }) }),
        h('div', { class: 'rk-leds' }, Led('pass', rows(outs.pass).length, 'green'), Led('reject', rows(outs.reject).length, 'red')));
    }
    if (m.type === 'weigh') {
      const top = rows(outs.out)[0]?._w?.score;
      return h('div', { class: 'rk-face' },
        h('div', { class: 'rk-knobs' },
          Knob({ label: 'base', min: 0, max: 1, step: 0.05, value: Number(p.base ?? 0.5), onChange: (v) => set({ base: v }) }),
          Knob({ label: 'weight', min: 0, max: 1, step: 0.05, value: Number(p.w ?? 0), onChange: (v) => set({ w: v }) })),
        Knob({ label: 'by', options: ['degree', 'betweenness', 'votes', 'value', 'measures', 'staff'], value: p.field ?? 'degree', show: (f) => FIELDS[f], onChange: (v) => set({ field: v }), small: true }),
        h('div', { class: 'rk-readout' }, top != null ? t('rhizome.auto.rackView.top', { toFixed: top.toFixed(2) }) : '—'));
    }
    if (m.type === 'gate') {
      return h('div', { class: 'rk-face' },
        Toggle(['and', 'or', 'not'], p.mode, (v) => set({ mode: v })),
        Led('out', rows(outs.out).length, 'amber'));
    }
    if (m.type === 'say') {
      const f = outs.out?.findings ?? [];
      return h('div', { class: 'rk-face' },
        h('select', { class: 'rk-dymo', disabled: !canSet, title: t('rhizome.rackView.theTipItSpeaksWith'), onchange: (e) => set({ tip: e.target.value }) },
          TIPS.map((tt) => h('option', { value: tt.id, selected: tt.id === p.tip }, `${themeById[tt.theme]?.label ?? tt.theme} · ${tt.id}`))),
        h('div', { class: 'rk-crt amber small' }, h('p', {}, f[0]?.text ?? (tipById[p.tip]?.text ?? '').replace(/\{(\w+)\}/g, '‹$1›'))),
        h('div', { class: 'rk-switchrow' }, Toggle(['each', 'grouped'], p.group ? 'grouped' : 'each', (v) => set({ group: v === 'grouped' })), Led('findings', f.length, 'amber')));
    }
    if (m.type === 'scope') {
      const s = ins.in;
      const lines = !s ? [] : s.kind === 'findings' ? s.findings.slice(0, 6).map((f) => [f.score?.toFixed(2), f.text]) : s.rows.slice(0, 8).map((r) => [r._w?.score?.toFixed(2) ?? '', r.name]);
      const total = !s ? 0 : s.kind === 'findings' ? s.findings.length : s.rows.length;
      return h('div', { class: 'rk-face' },
        h('div', { class: `rk-crt big ${p.phosphor === 'amber' ? 'amber' : 'green'}` },
          h('div', { class: 'rk-crt-head' }, h('span', {}, !s ? t('rhizome.rackView.noSignal') : s.kind === 'findings' ? 'FINDINGS' : 'ROWS'), h('span', {}, String(total).padStart(3, '0'))),
          !s ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchACableIntoIn')) : lines.length ? h('ol', {}, lines.map(([sc, tt]) => h('li', {}, sc ? h('b', {}, sc) : null, tt))) : h('p', { class: 'rk-nosig' }, t('rhizome.rackView.nothingFlowing')),
          total > lines.length ? h('small', {}, t('rhizome.rackView.more', { num: String(total - lines.length) })) : null),
        h('div', { class: 'rk-switchrow' },
          Toggle(['green', 'amber'], p.phosphor === 'amber' ? 'amber' : 'green', (v) => set({ phosphor: v })),
          h('button', { type: 'button', class: 'rk-read', disabled: !total, title: t('rhizome.rackView.readEveryLineInFull'), onclick: () => openReadout(s, t('rhizome.auto.rackView.scopeReadout')) }, t('rhizome.rackView.read'))));
    }
    if (m.type === 'printer') {
      const s = ins.in;
      const lines = readoutLines(s, { typeLabel });
      return h('div', { class: 'rk-face' },
        h('div', { class: 'rk-paper', tabindex: '0', 'aria-label': t('rhizome.rackView.thePaperRoll') },
          !s ? h('p', { class: 'rk-paper-idle' }, t('rhizome.rackView.patchACableIntoIn2')) : !lines.length ? h('p', { class: 'rk-paper-idle' }, t('rhizome.rackView.nothingToPrint'))
            : lines.slice(0, 40).map((l, i) => h('div', { class: 'rk-paper-line' },
              h('p', {}, h('b', {}, `${String(i + 1).padStart(2, '0')}${l.score != null ? ` · ${l.score.toFixed(2)}` : ''}`), ' ', l.text),
              l.trail.length > 0 && h('small', {}, l.trail.map((tt) => `${tt.kind === 'weigh' ? '⚖' : tt.kind === 'cite' ? (tt.ok ? '↳' : '?') : tt.kind === 'meaning' ? '≈' : tt.ok ? '✓' : '✗'} ${tt.text}`).join('  ')))),
          lines.length > 40 && h('p', { class: 'rk-paper-idle' }, t('rhizome.rackView.moreTearItOffTo', { num: String(lines.length - 40) }))),
        h('div', { class: 'rk-switchrow' },
          Led('lines', lines.length, 'amber'),
          h('button', { type: 'button', class: 'rk-read', disabled: !lines.length, title: t('rhizome.rackView.tearItOffReadIt'), onclick: () => openReadout(s, t('rhizome.rack.teleprinter')) }, t('rhizome.rackView.tearOff'))));
    }
    if (m.type === 'meter') {
      const s = ins.in;
      const count = !s ? 0 : s.kind === 'findings' ? s.findings.length : s.rows.length;
      const top = !s ? 0 : s.kind === 'findings' ? Math.max(0, ...s.findings.map((f) => f.score ?? 0)) : Math.max(0, ...s.rows.map((r) => r._w?.score ?? 0));
      return h('div', { class: 'rk-face' }, Vu(count, top));
    }
    if (m.type === 'complement') {
      const type = rows(ins.in).find((r) => r.type)?.type;
      return h('div', { class: 'rk-face' },
        h('div', { class: 'rk-glyph', title: t('rhizome.rackView.everythingElse') }, t('rhizome.rackView.aᶜ')),
        h('div', { class: 'rk-readout' }, type ? typeLabel(type, 2).toLowerCase() : '—'),
        Led('out', rows(outs.out).length, 'green'));
    }
    if (m.type === 'neighbours') {
      return h('div', { class: 'rk-face' },
        Knob({ label: 'hops', options: [1, 2, 3], value: Number(p.hops ?? 1), onChange: (v) => set({ hops: v }), small: true }),
        h('div', { class: 'rk-leds col' }, Led('ring', rows(outs.ring).length, 'amber'), Led('ball', rows(outs.ball).length, 'green')));
    }
    if (m.type === 'triads') {
      const c = rows(outs.closed).length, o = rows(outs.open).length;
      return h('div', { class: 'rk-face' },
        TriadGlyph(c, o),
        h('div', { class: 'rk-leds col' }, Led('closed', c, 'green'), Led('open', o, 'red')));
    }
    if (m.type === 'prism') {
      const counts = ['1', '2', '3'].map((k) => rows(outs[k]).length);
      return h('div', { class: 'rk-face' }, PrismGlyph(counts), h('div', { class: 'rk-leds col' }, counts.map((c, i) => Led(`#${i + 1}`, c, ['red', 'amber', 'green'][i]))));
    }
    if (m.type === 'venn') return h('div', { class: 'rk-face' }, VennFace(ins));
    if (m.type === 'spectrum') {
      const numeric = Object.keys(FIELDS).filter(isNumeric);
      return h('div', { class: 'rk-face' }, SpectrumFace(ins.in, p.field ?? 'degree'),
        Knob({ label: 'band', options: numeric, value: p.field ?? 'degree', show: (f) => FIELDS[f], onChange: (v) => set({ field: v }), small: true }));
    }
    if (m.type === 'plotter') {
      return h('div', { class: 'rk-face' }, PlotterFace(ins.in, p.ink ?? 'blue'),
        Toggle(['blue', 'red', 'black'], p.ink ?? 'blue', (v) => set({ ink: v })));
    }
    if (m.type === 'patchbay') return Patchbay(m, ins, outs);
    return h('div', { class: 'rk-face' });
  }

  function Patchbay(m, ins, outs) {
    const label = (port, dir) => {
      const c = patch.cables.find((x) => (dir === 'in' ? x.to.m === m.id && x.to.port === port : x.from.m === m.id && x.from.port === port));
      if (!c) return '—';
      const other = patch.modules.find((x) => x.id === (dir === 'in' ? c.from.m : c.to.m));
      return other ? MODULES[other.type].label : '—';
    };
    return h('div', { class: 'rk-face rk-bay' },
      MODULES.patchbay.ins.map((port) => h('div', { class: 'rk-bay-col' },
        h('small', {}, label(port, 'in')), Jack(m, port, 'in', ins[port]),
        h('span', { class: 'rk-normal', title: t('rhizome.rackView.normalledWhatGoesInComes') }, '↓'),
        Jack(m, port, 'out', outs[port]), h('small', {}, label(port, 'out')))));
  }


  /* ------------------------------------------------------ set and graph faces */
  function TriadGlyph(closed, open) {
    const box = svg('svg', { viewBox: '0 0 64 40', class: 'rk-glyph-svg' });
    const tri = (x, shut, lit) => {
      const pts = [[x, 6], [x - 11, 32], [x + 11, 32]];
      const g = svg('g', { class: `rk-tri${lit ? ' lit' : ''}` }, box);
      svg('line', { x1: pts[0][0], y1: pts[0][1], x2: pts[1][0], y2: pts[1][1] }, g);
      svg('line', { x1: pts[0][0], y1: pts[0][1], x2: pts[2][0], y2: pts[2][1] }, g);
      if (shut) svg('line', { x1: pts[1][0], y1: pts[1][1], x2: pts[2][0], y2: pts[2][1] }, g);
      else svg('line', { x1: pts[1][0], y1: pts[1][1], x2: pts[2][0], y2: pts[2][1], class: 'gap' }, g);
      for (const [cx, cy] of pts) svg('circle', { cx, cy, r: 3 }, g);
    };
    tri(17, true, closed > 0);
    tri(47, false, open > 0);
    return box;
  }
  function PrismGlyph(counts) {
    const box = svg('svg', { viewBox: '0 0 64 40', class: 'rk-glyph-svg' });
    const total = counts.reduce((a, b) => a + b, 0);
    svg('line', { x1: 2, y1: 20, x2: 24, y2: 20, class: `rk-beam${total ? ' lit' : ''}` }, box);
    svg('path', { d: 'M24,6 L38,34 L10,34 Z', class: 'rk-prism' }, box);
    ['#e5402a', '#f2a516', '#39d353'].forEach((c, i) => svg('line', { x1: 32, y1: 20, x2: 62, y2: 8 + i * 12, stroke: c, class: `rk-ray${counts[i] ? ' lit' : ''}` }, box));
    return box;
  }
  function VennFace(ins) {
    const sets = ['a', 'b', 'c'].map((k) => (ins[k]?.kind === 'rows' ? ins[k].rows : ins[k] ? [] : null));
    const v = vennCounts(sets);
    const box = svg('svg', { viewBox: '0 0 120 96', class: 'rk-venn' });
    svg('rect', { x: 1, y: 1, width: 118, height: 94, rx: 4, class: 'rk-paper' }, box);
    const C = { a: [46, 38], b: [74, 38], c: [60, 62] };
    for (const [k, [cx, cy]] of Object.entries(C)) {
      svg('circle', { cx, cy, r: 24, class: `rk-venn-c ${k}${sets['abc'.indexOf(k)] ? ' on' : ''}` }, box);
      const tt = svg('text', { x: cx + (k === 'a' ? -30 : k === 'b' ? 30 : 0), y: cy + (k === 'c' ? 34 : -22), class: 'rk-venn-k' }, box);
      tt.textContent = k.toUpperCase();
    }
    const at = { a: [38, 32], b: [82, 32], c: [60, 76], ab: [60, 28], ac: [47, 56], bc: [73, 56], abc: [60, 47] };
    for (const [k, [x, y]] of Object.entries(at)) {
      const tt = svg('text', { x, y, class: `rk-venn-n${v[k] ? '' : ' zero'}` }, box);
      tt.textContent = String(v[k]);
    }
    return box;
  }
  function SpectrumFace(sig, field) {
    const rowsIn = sig?.kind === 'rows' ? sig.rows : [];
    const sp = spectrumOf(rowsIn, field, 12);
    const box = svg('svg', { viewBox: '0 0 120 64', class: 'rk-spectrum' });
    svg('rect', { x: 0, y: 0, width: 120, height: 64, rx: 6, class: 'rk-spec-bg' }, box);
    for (let y = 12; y < 56; y += 11) svg('line', { x1: 6, y1: y, x2: 114, y2: y, class: 'rk-spec-grid' }, box);
    const w = sp.bins.length ? 108 / sp.bins.length : 0;
    sp.bins.forEach((b, i) => {
      const hgt = sp.max ? Math.max(b.n ? 2 : 0, (b.n / sp.max) * 46) : 0;
      // Segmented bars, like an old graphic equaliser.
      for (let y = 0; y < hgt; y += 4) svg('rect', { x: 6 + i * w + 1, y: 54 - y - 3, width: Math.max(1, w - 2), height: 3, class: `rk-spec-seg${y > 34 ? ' hot' : y > 22 ? ' warm' : ''}` }, box);
    });
    const label = svg('text', { x: 60, y: 62, class: 'rk-spec-text' }, box);
    label.textContent = sp.count ? `${sp.lo?.toFixed?.(sp.hi - sp.lo < 3 ? 2 : 0)} … ${sp.hi?.toFixed?.(sp.hi - sp.lo < 3 ? 2 : 0)}` : t('rhizome.rackView.noSignal');
    return h('div', { class: 'rk-spec-wrap', title: sp.count ? t('rhizome.auto.rackView.on', { x: n(sp.count, 'row'), x2: FIELDS[field] }) : t('rhizome.rackView.patchACableIntoIn') }, box);
  }
  function PlotterFace(sig, ink) {
    const rowsIn = sig?.kind === 'rows' ? sig.rows : sig?.kind === 'findings' ? sig.findings.flatMap((f) => f.rows ?? []) : [];
    const lay = plotLayout(graphOf(facts), rowsIn, { max: 40 });
    const W = 200, H = 130;
    const box = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: `rk-plot ink-${ink}` });
    svg('rect', { x: 0, y: 0, width: W, height: H, class: 'rk-plot-paper' }, box);
    for (let x = 10; x < W; x += 10) svg('line', { x1: x, y1: 0, x2: x, y2: H, class: 'rk-plot-grid' }, box);
    for (let y = 10; y < H; y += 10) svg('line', { x1: 0, y1: y, x2: W, y2: y, class: 'rk-plot-grid' }, box);
    if (!lay.nodes.length) {
      const tt = svg('text', { x: W / 2, y: H / 2, class: 'rk-plot-empty' }, box);
      tt.textContent = sig ? t('rhizome.auto.rackView.nothingToPlot') : t('rhizome.rackView.patchACableIntoIn');
      return h('div', { class: 'rk-plot-wrap' }, box);
    }
    const P = (nd) => [8 + nd.x * (W - 16), 6 + nd.y * (H - 16)];
    const pen = svg('g', { class: 'rk-pen' }, box);
    lay.edges.forEach(([i, j], k) => {
      const [x1, y1] = P(lay.nodes[i]), [x2, y2] = P(lay.nodes[j]);
      svg('line', { x1, y1, x2, y2, class: 'rk-plot-edge', style: `--d:${(k * 0.03).toFixed(2)}s` }, pen);
    });
    lay.nodes.forEach((nd, k) => {
      const [x, y] = P(nd);
      const r = 2 + Math.min(4, nd.deg * 0.7);
      const c = svg('circle', { cx: x, cy: y, r, class: 'rk-plot-node', style: `--d:${(0.4 + k * 0.02).toFixed(2)}s` }, pen);
      svg('title', {}, c).textContent = t('rhizome.auto.rackView.here', { name: nd.name, x: n(nd.deg, 'tie') });
    });
    // The busiest few get a handwritten label, like a plotter annotating its own drawing.
    [...lay.nodes].sort((a, b) => b.deg - a.deg).slice(0, 3).filter((nd) => nd.deg).forEach((nd) => {
      const [x, y] = P(nd);
      const tt = svg('text', { x: x + 6, y: y - 4, class: 'rk-plot-label' }, pen);
      tt.textContent = nd.name.length > 18 ? `${nd.name.slice(0, 17)}…` : nd.name;
    });
    return h('div', { class: 'rk-plot-wrap' }, box,
      h('small', {}, `${n(lay.nodes.length, 'point')} · ${n(lay.edges.length, 'tie')}${lay.more > 0 ? ` ${t('rhizome.auto.rackView.offThePaper', { more: lay.more })}` : ''}`));
  }

  /* ------------------------------------------------------ neuro-symbolic faces (mocked Claude tools) */
  function Usage(u) { return u ? h('small', { class: 'rk-usage', title: t('rhizome.rackView.anEstimateOnlyFourCharacters') }, t('rhizome.rackView.inOutMock', { inTok: u.inTok, outTok: u.outTok, toFixed: u.cost.toFixed(4) })) : null; }
  function openPrompt(m, def) {
    const tr = traces[m.id] ?? {};
    const u = tr.usage ?? (tr.prompt ? usageOf(tr.prompt, tr.reply ?? '') : null);
    Drawer({ title: t('rhizome.auto.rackView.thePrompt', { label: def.label }), sub: `What it would send to ${MOCK_MODEL.replace(' (mocked)', '')}. The module itself runs here; you can send the prompt through Dashi’s proxy below.`, wide: true,
      body: h('div', { class: 'rk-prompt' },
        h('h4', {}, t('rhizome.rackView.prompt')), h('pre', {}, tr.prompt ?? '—'),
        tr.reply ? [h('h4', {}, t('rhizome.rackView.replyMocked')), h('pre', {}, tr.reply)] : null,
        u ? h('p', { class: 'rz-note' }, t('rhizome.rackView.aboutTokensInAndOut', { inTok: u.inTok, outTok: u.outTok, toFixed: u.cost.toFixed(4) })) : null,
        tr.prompt && aiOn(loadOrg()) ? [h('h4', {}, t('rhizome.rackView.throughTheProxy')), AskClaude({ prompt: tr.prompt, purpose: `Rhizome ${def.label}`, plugin: 'rhizome', task: m.type, label: t('rhizome.rackView.sendThroughDashisProxy') })] : null) });
  }
  function NeuroFace(m, def, ins, outs, p, set) {
    const tr = traces[m.id] ?? {};
    const Pad = (label, onclick, opts = {}) => h('button', { type: 'button', class: `rk-pad${opts.alt ? ' alt' : ''}`, disabled: opts.disabled ?? false, title: opts.title ?? label, onclick }, label);
    const promptPad = () => Pad('PROMPT', () => openPrompt(m, def), { alt: true, title: t('rhizome.rackView.showThePromptItWould') });
    const count = (sig) => (!sig ? 0 : sig.kind === 'findings' ? sig.findings.length : sig.rows.length);
    if (m.type === 'translator') {
      return h('div', { class: 'rk-face rk-neuro' },
        h('textarea', { class: 'rk-lcd-in', rows: 2, disabled: !canSet, 'aria-label': t('rhizome.rackView.yourQuestion'), onchange: (e) => set({ q: e.target.value.trim() }, t('rhizome.auto.rackView.theTranslatorHasANew')) }, p.q ?? ''),
        h('div', { class: 'rk-lcd' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.patch')), h('span', {}, t('rhizome.auto.rackView.conf', { round: Math.round((tr.confidence ?? 0) * 100) }))),
          h('ol', {}, (tr.steps ?? []).map((st) => h('li', {}, st))),
          tr.unknown?.length ? h('small', {}, t('rhizome.rackView.noWordFor', { join: tr.unknown.slice(0, 4).join(', ') })) : null,
          tr.clarify ? h('small', { class: 'rk-ask-back' }, `? ${tr.clarify}`) : null),
        h('div', { class: 'rk-switchrow' },
          Pad('UNFOLD', () => { unfoldTranslator(patch, m.id, env.ctx()); commit(t('rhizome.auto.rackView.unfoldedIntoTheRackRead')); }, { disabled: !canSet, title: t('rhizome.rackView.putTheProposedModulesIn') }),
          promptPad(), Led('out', count(outs.out), 'green')),
        Usage(tr.usage));
    }
    if (m.type === 'concept') {
      return h('div', { class: 'rk-face rk-neuro' },
        h('input', { class: 'rk-lcd-in', value: p.seed ?? '', disabled: !canSet, 'aria-label': t('rhizome.rackView.theConcept'), placeholder: t('rhizome.rackView.aConcept'), onchange: (e) => set({ seed: e.target.value.trim() }) }),
        h('div', { class: 'rk-lcd' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.meaning')), h('span', {}, t('rhizome.auto.rackView.cut', { toFixed: Number(p.cut ?? 0.3).toFixed(2) }))),
          (tr.ranked ?? []).slice(0, 5).map((x) => h('div', { class: 'rk-lcd-bar' }, h('span', {}, x.name), h('i', { style: `width:${Math.round(x.sim * 100)}%` }))),
          !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchIn')) : null),
        h('div', { class: 'rk-switchrow' },
          Knob({ label: 'cut', min: 0, max: 1, step: 0.05, value: Number(p.cut ?? 0.3), onChange: (v) => set({ cut: v }), small: true }),
          h('div', { class: 'rk-leds col' }, Led('near', count(outs.near), 'green'), Led('far', count(outs.far), 'amber'))));
    }
    if (m.type === 'narrator') {
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.summary')), h('span', {}, String(p.audience ?? 'board').toUpperCase())),
          (tr.sentences ?? []).length ? h('p', {}, tr.sentences.map((st) => [st.text, ' ', h('sup', {}, st.cites.length ? `[${st.cites.slice(0, 3).map((c) => c + 1).join(',')}${st.cites.length > 3 ? '…' : ''}]` : '[?]'), ' '])) : h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchFindingsIn'))),
        h('div', { class: 'rk-switchrow' },
          Toggle(['board', 'team', 'public'], p.audience ?? 'board', (v) => set({ audience: v })),
          Knob({ label: 'imagination', min: 0, max: 1, step: 0.05, value: Number(p.imagination ?? 0.2), onChange: (v) => set({ imagination: v }), small: true }),
          promptPad()),
        Usage(tr.usage));
    }
    if (m.type === 'verifier') {
      const flagged = outs.flag?.findings ?? [];
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.grounding')), h('span', {}, t('rhizome.auto.rackView.chk', { x: tr.checked ?? 0 }))),
          !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchWordsIn')) : flagged.length
            ? h('ol', {}, flagged.slice(0, 3).map((f) => h('li', {}, (f.trail ?? []).filter((tt) => tt.ok === false).map((tt) => tt.text)[0] ?? t('rhizome.rackView.flagged'))))
            : h('p', {}, t('rhizome.rackView.allGrounded'))),
        h('div', { class: 'rk-leds' }, Led('ok', count(outs.ok), 'green'), Led('flag', count(outs.flag), 'red')));
    }
    if (m.type === 'critic') {
      const notes = tr.notes ?? [];
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.review')), h('span', {}, t('rhizome.auto.rackView.note', { n: notes.length }))),
          notes.length ? h('ol', {}, notes.slice(0, 4).map((x) => h('li', {}, x.text))) : h('p', {}, t('rhizome.rackView.nothingToAdd'))),
        h('div', { class: 'rk-switchrow' }, Pad('READ', () => openReadout(outs.out, t('rhizome.rack.critic')), { disabled: !notes.length }), Led('notes', notes.length, 'amber')));
    }
    if (m.type === 'tutor') {
      const qs = tr.questions ?? [];
      const st = (tutorState[m.id] ??= { at: 0, show: false });
      const q = qs[Math.min(st.at, Math.max(0, qs.length - 1))];
      const redraw = () => env.render();
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, q ? String(q.kind).toUpperCase() : t('rhizome.rackView.tutor')), h('span', {}, `${qs.length ? Math.min(st.at, qs.length - 1) + 1 : 0}/${qs.length}`)),
          q ? h('p', {}, q.text) : null,
          q && st.show && q.answer ? h('small', { class: 'rk-answer' }, `→ ${q.answer}`) : null),
        h('div', { class: 'rk-switchrow' },
          Pad(st.show ? 'HIDE' : 'REVEAL', () => { st.show = !st.show; redraw(); }, { disabled: !q?.answer }),
          Pad('NEXT', () => { st.at = (st.at + 1) % Math.max(1, qs.length); st.show = false; redraw(); }, { alt: true, disabled: qs.length < 2 })));
    }
    if (m.type === 'muse') {
      const vs = tr.variants ?? [];
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.whatIf')), h('span', {}, t('rhizome.rackView.ideas', { n: vs.length }))),
          vs.length ? h('ol', { class: 'rk-muse' }, vs.map((v, k) => h('li', {}, h('span', {}, `${v.label}: `, h('b', {}, v.count), ` ${t('rhizome.rackView.now', { before: v.before })}`),
            canSet ? h('button', { type: 'button', class: 'rk-mini', title: v.why, onclick: () => { const fresh = museVariants({ ...patch, modules: patch.modules.filter((x) => !MODULES[x.type]?.reads) }, env.ctx())[k]; if (fresh) { fresh.apply(patch); commit(t('rhizome.auto.rackView.muse', { label: v.label })); } } }, t('rhizome.rackView.try')) : null)))
            : h('p', {}, t('rhizome.rackView.patchAFewModulesAnd'))));
    }
    if (m.type === 'roundtable') {
      const said = tr.said ?? [];
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.roundTable')), h('span', {}, t('rhizome.auto.rackView.seats', { length: (p.seats ?? []).length }))),
          !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchFindingsIn')) : h('ol', {}, said.slice(0, 5).map((x) => h('li', {}, x.text)))),
        h('div', { class: 'rk-switchrow' }, Pad('READ', () => openReadout(outs.out, t('rhizome.rack.roundTable')), { disabled: !said.length }), promptPad()));
    }
    if (m.type === 'guardrail') {
      const held = outs.hold?.findings ?? [];
      return h('div', { class: 'rk-face rk-neuro' },
        h('div', { class: 'rk-lcd tall' },
          h('div', { class: 'rk-lcd-head' }, h('span', {}, t('rhizome.rackView.guardrail')), h('span', {}, String(p.audience ?? 'team').toUpperCase())),
          !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchWordsIn')) : held.length
            ? h('ol', {}, held.slice(0, 3).map((f) => h('li', {}, h('span', {}, (f.held ?? [])[0] ?? t('rhizome.rackView.held')),
              canSet ? h('button', { type: 'button', class: 'rk-mini', title: t('rhizome.rackView.iveLookedAtItLet'), onclick: () => set({ approved: [...(p.approved ?? []), f.id] }, t('rhizome.auto.rackView.approvedByAPerson')) }, t('rhizome.rackView.ok')) : null)))
            : h('p', {}, t('rhizome.rackView.nothingHeld'))),
        h('div', { class: 'rk-switchrow' },
          Toggle(['team', 'board', 'public'], p.audience ?? 'team', (v) => set({ audience: v })),
          h('div', { class: 'rk-leds col' }, Led('pass', count(outs.pass), 'green'), Led('hold', count(outs.hold), 'red'))),
        (p.approved ?? []).length ? h('small', { class: 'rk-usage' }, t('rhizome.rackView.approvedByAPerson', { n: p.approved.length })) : null);
    }
    return h('div', { class: 'rk-face rk-neuro' });
  }

  /* ------------------------------------------------------ the Claude engine (alpha 0.7, stage 6) */
  function ClaudeFace(m, def, ins, outs, p, set) {
    const tr = traces[m.id] ?? {};
    const on = aiOn(loadOrg());
    const said = outs.out?.findings ?? [];
    const Pad = (label, onclick, opts = {}) => h('button', { type: 'button', class: `rk-pad${opts.alt ? ' alt' : ''}`, disabled: opts.disabled ?? false, title: opts.title ?? label, onclick }, label);
    const ask = () => {
      const prompt = tr.prompt ?? '';
      Drawer({ title: t('rhizome.rackView.claudeEngineAsk'), sub: t('rhizome.rackView.theRackWroteThisPrompt'), wide: true,
        body: h('div', { class: 'rk-prompt' },
          h('h4', {}, t('rhizome.rackView.prompt')), h('pre', {}, prompt),
          AskClaude({ prompt, purpose: `Rhizome: ${p.q || 'Claude engine'}`, plugin: 'rhizome', task: 'claude', label: t('rhizome.rackView.sendThroughDashisProxy'),
            onAnswer: canSet ? (tt) => set({ answer: tt, at: new Date().toISOString(), basis: hashOf(prompt) }, t('rhizome.auto.rackView.claudesAnswerIsInThe')) : null }),
          h('p', { class: 'rz-note' }, canSet ? t('rhizome.rackView.pressUseThisToPut') : t('rhizome.rackView.youCanReadTheAnswer'))) });
    };
    return h('div', { class: 'rk-face rk-neuro' },
      h('textarea', { class: 'rk-lcd-in', rows: 2, disabled: !canSet, 'aria-label': t('rhizome.rackView.yourQuestionForClaude'), onchange: (e) => set({ q: e.target.value.trim() }, t('rhizome.auto.rackView.theClaudeEngineHasA')) }, p.q ?? ''),
      h('div', { class: 'rk-lcd tall' },
        h('div', { class: 'rk-lcd-head' }, h('span', {}, tr.stale ? t('rhizome.rackView.inputChanged') : tr.answered ? 'ANSWERED' : 'CLAUDE'), h('span', {}, t('rhizome.auto.rackView.in2', { x: tr.items ?? 0 }))),
        !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchFindingsIn'))
          : said.length ? h('ol', {}, said.slice(0, 4).map((f) => h('li', {}, f.text)))
            : h('p', {}, on ? t('rhizome.rackView.pressAskToSendIt') : t('rhizome.rackView.switchOnTheAiPlugin')),
        tr.stale ? h('small', { class: 'rk-ask-back' }, t('rhizome.rackView.theFindingsComingInHave')) : null),
      h('div', { class: 'rk-switchrow' },
        Pad('ASK', ask, { disabled: !on || !tr.items, title: on ? t('rhizome.rackView.sendThePromptThroughDashis') : t('rhizome.rackView.switchOnTheAiPlugin2') }),
        Pad('READ', () => openReadout(outs.out, t('rhizome.main.claudeEngine')), { alt: true, disabled: !said.length }),
        canSet && p.answer ? Pad('CLEAR', () => set({ answer: '', at: '', basis: '' }, t('rhizome.auto.rackView.claudesAnswerIsOutOf')), { alt: true, title: t('rhizome.rackView.takeTheAnswerOutOf') }) : null,
        Led('out', said.length, 'green')),
      p.at ? h('small', { class: 'rk-usage' }, t('rhizome.rackView.madeWithAi', { slice: String(p.at).slice(0, 10) })) : null);
  }

  /** A weave from AI › Weaves (final AI stage 7): pick a signed one, run it on the findings coming in. */
  function WeaveFace(m, ins, outs, p, set) {
    const tr = traces[m.id] ?? {};
    const on = aiOn(loadOrg());
    const offered = usable(loadDoc('ai')?.weaves, 'rack');
    const said = outs.out?.findings ?? [];
    const ok = p.weave && isSigned(p.weave);
    const Pad = (label, onclick, opts = {}) => h('button', { type: 'button', class: `rk-pad${opts.alt ? ' alt' : ''}`, disabled: opts.disabled ?? false, title: opts.title ?? label, onclick }, label);
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        const [{ runWeave }, { ask }] = await Promise.all([import('../ai/weaves.js'), import('../ai/ask.js')]);
        const r = await runWeave(p.weave, tr.words ?? '', { ask, purpose: `Rhizome: weave “${p.weave.name}”`, plugin: 'rhizome', task: 'weave', mask: true });
        if (r.status === 'answered') set({ answer: r.answer, at: new Date().toISOString(), basis: tr.basis }, t('rhizome.auto.rackView.theWeaveAnsweredReadIt', { x: r.flags.length ? ` ${t('rhizome.auto.rackView.onIt', { x: n(r.flags.length, 'flag') })}` : '' }));
        else set({}, r.note || t('rhizome.auto.rackView.theWeaveDidntAnswer'));
      } catch (e) { set({}, e.message); }
      running = false;
    };
    return h('div', { class: 'rk-face rk-neuro' },
      h('select', { class: 'rk-lcd-in', disabled: !canSet, 'aria-label': t('rhizome.rackView.whichWeave'), onchange: (e) => { const w = offered.find((x) => x.id === e.target.value); set({ weave: w ? structuredClone(w) : null, answer: '', at: '', basis: '' }, w ? t('rhizome.auto.rackView.theRackNowRuns', { name: w.name }) : t('rhizome.auto.rackView.noWeave')); } },
        h('option', { value: '' }, offered.length ? t('rhizome.rackView.pickAWeave') : t('rhizome.rackView.noWeavesOfferedToThe')),
        p.weave && !offered.some((x) => x.id === p.weave.id) && h('option', { value: p.weave.id, selected: true }, t('rhizome.rackView.keptCopy', { name: p.weave.name })),
        offered.map((w) => h('option', { value: w.id, selected: p.weave?.id === w.id }, w.name))),
      h('div', { class: 'rk-lcd tall' },
        h('div', { class: 'rk-lcd-head' }, h('span', {}, tr.stale ? t('rhizome.rackView.inputChanged') : tr.answered ? 'ANSWERED' : 'WEAVE'), h('span', {}, t('rhizome.auto.rackView.in2', { x: tr.items ?? 0 }))),
        !ins.in ? h('p', { class: 'rk-nosig' }, t('rhizome.rackView.patchFindingsIn'))
          : !p.weave ? h('p', {}, t('rhizome.rackView.pickASignedOffWeave'))
            : !ok ? h('p', {}, t('rhizome.rackView.thisCopyIsntSignedOff'))
              : said.length ? h('ol', {}, said.slice(0, 4).map((f) => h('li', {}, f.text)))
                : h('p', {}, on ? t('rhizome.rackView.pressRunToSendIt') : t('rhizome.rackView.switchOnTheAiPlugin3'))),
      h('div', { class: 'rk-switchrow' },
        Pad('RUN', run, { disabled: !on || !ok || !tr.items || !canSet, title: t('rhizome.rackView.runTheWeaveOnWhat') }),
        Pad('READ', () => openReadout(outs.out, t('rhizome.auto.rackView.weave', { x: p.weave?.name ?? '' })), { alt: true, disabled: !said.length }),
        Led('out', said.length, 'green')),
      p.at ? h('small', { class: 'rk-usage' }, t('rhizome.rackView.madeWithAi', { slice: String(p.at).slice(0, 10) })) : null);
  }

  /* ------------------------------------------------------ digital faces (the engines) */
  function Digital(m, def, ins) {
    const s = ins.in;
    const count = !s ? null : s.kind === 'findings' ? s.findings.length : s.rows.length;
    return h('div', { class: 'rk-face rk-glass' },
      h('div', { class: 'rk-glass-top' }, h('span', { class: 'rk-dot' }), h('span', {}, def.stage ? t('rhizome.main.arrivesInStage', { stage: def.stage }) : t('rhizome.rackView.openSlot'))),
      h('p', {}, def.blurb),
      h('div', { class: 'rk-glass-meter' }, h('span', { style: `width:${count ? Math.min(100, 12 + Math.log2(count + 1) * 12) : 0}%` })),
      h('small', {}, count == null ? t('rhizome.rackView.nothingPatchedInYet') : t('rhizome.auto.rackView.waitingAtTheInput', { x: n(count, s.kind === 'findings' ? 'finding' : 'row') })));
  }

  /* ------------------------------------------------------ controls */
  function Knob({ label, options = null, value, min = 0, max = 1, step = 0.05, show = (v) => v, onChange, small = false, big = false }) {
    const discrete = !!options;
    let idx = discrete ? Math.max(0, options.indexOf(value)) : 0;
    let val = discrete ? null : Number(value);
    const frac = () => (discrete ? (options.length > 1 ? idx / (options.length - 1) : 0.5) : (val - min) / (max - min));
    const text = () => (discrete ? show(options[idx]) : val.toFixed(2));
    const dial = svg('svg', { viewBox: '0 0 60 60', class: 'rk-dial' });
    for (let i = 0; i <= 10; i++) {
      const a = (-135 + i * 27) * Math.PI / 180;
      svg('line', { x1: 30 + Math.sin(a) * 25, y1: 30 - Math.cos(a) * 25, x2: 30 + Math.sin(a) * 28, y2: 30 - Math.cos(a) * 28, class: 'rk-tick' }, dial);
    }
    let pointer;
    if (big) {
      // The main input: a chunky fluted knob with a chrome skirt and a bright index line.
      svg('circle', { cx: 30, cy: 30, r: 23, class: 'rk-skirt big' }, dial);
      pointer = svg('g', {}, dial);
      const flutes = 18;
      let d = '';
      for (let i = 0; i < flutes * 2; i++) {
        const a = (i / (flutes * 2)) * Math.PI * 2, r = i % 2 ? 17.2 : 19;
        d += `${i ? 'L' : 'M'}${(30 + Math.sin(a) * r).toFixed(2)},${(30 - Math.cos(a) * r).toFixed(2)}`;
      }
      svg('path', { d: `${d}Z`, class: 'rk-cap big' }, pointer);
      svg('circle', { cx: 30, cy: 30, r: 12.5, class: 'rk-cap-top' }, pointer);
      svg('line', { x1: 30, y1: 26, x2: 30, y2: 12, class: 'rk-pointer big' }, pointer);
    } else {
      svg('circle', { cx: 30, cy: 30, r: 20, class: 'rk-skirt' }, dial);
      svg('circle', { cx: 30, cy: 30, r: 15, class: 'rk-cap' }, dial);
      pointer = svg('line', { x1: 30, y1: 30, x2: 30, y2: 13, class: 'rk-pointer' }, dial);
    }
    const out = h('span', { class: 'rk-knob-val' }, text());
    const paint = () => { pointer.setAttribute('transform', `rotate(${-135 + frac() * 270} 30 30)`); out.textContent = text(); el.setAttribute('aria-valuetext', text()); };
    const nudge = (d) => {
      if (discrete) idx = Math.min(options.length - 1, Math.max(0, idx + d));
      else val = Math.round(Math.min(max, Math.max(min, val + d * step)) / step) * step;
      paint();
    };
    const done = () => onChange(discrete ? options[idx] : Math.round(val * 100) / 100);
    const el = h('div', { class: `rk-knob${small ? ' small' : ''}${big ? ' big' : ''}`, role: 'slider', tabindex: canSet ? 0 : -1, 'aria-label': label, 'aria-disabled': String(!canSet),
      onkeydown: (e) => { if (!canSet) return; const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); nudge(d); done(); } },
      onpointerdown: (e) => {
        if (!canSet) return;
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        const y0 = e.clientY;
        let moved = 0;
        const move = (ev) => { const steps = Math.trunc((y0 - ev.clientY) / (discrete ? 14 : 6)); if (steps !== moved) { nudge(steps - moved); moved = steps; } };
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); if (moved) done(); else if (discrete) { idx = (idx + 1) % options.length; paint(); done(); } };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
      },
    }, dial, h('small', {}, label), out);
    paint();
    return el;
  }
  function Toggle(options, value, onChange) {
    return h('div', { class: 'rk-toggle', role: 'radiogroup' }, options.map((o) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(o === value), class: o === value ? 'on' : '', disabled: !canSet, onclick: () => { if (o !== value) onChange(o); },
    }, h('i', {}), o.toUpperCase())));
  }
  function Led(label, count, color) { return h('span', { class: `rk-led ${color}${count ? ' lit' : ''}` }, h('i', {}), h('small', {}, `${label} ${count}`)); }
  function Nixie(count) { return h('div', { class: 'rk-nixie', title: t('rhizome.rackView.rows', { count }) }, String(Math.min(9999, count)).padStart(4, '0').split('').map((d) => h('span', {}, d))); }
  function Vu(count, top) {
    const box = svg('svg', { viewBox: '0 0 120 74', class: 'rk-vu' });
    svg('rect', { x: 2, y: 2, width: 116, height: 70, rx: 6, class: 'rk-vu-face' }, box);
    // The scale: rows on a log scale, red past 100.
    const arc = (a) => [60 + Math.sin(a) * 46, 66 - Math.cos(a) * 46];
    for (let i = 0; i <= 8; i++) {
      const a = (-50 + i * 12.5) * Math.PI / 180;
      const [x1, y1] = arc(a);
      svg('line', { x1, y1, x2: 60 + Math.sin(a) * 52, y2: 66 - Math.cos(a) * 52, class: i >= 6 ? 'rk-vu-red' : 'rk-vu-tick' }, box);
    }
    const tt = Math.min(1, Math.log10(count + 1) / 2);
    const a = (-50 + tt * 100) * Math.PI / 180;
    svg('line', { x1: 60, y1: 66, x2: 60 + Math.sin(a) * 50, y2: 66 - Math.cos(a) * 50, class: 'rk-vu-needle' }, box);
    svg('circle', { cx: 60, cy: 66, r: 4, class: 'rk-vu-hub' }, box);
    const label = svg('text', { x: 60, y: 30, class: 'rk-vu-text' }, box);
    label.textContent = 'VU';
    return h('div', { class: 'rk-vu-wrap' }, box, h('small', {}, t('rhizome.auto.rackView.top2', { x: n(count, 'row'), x2: top ? top.toFixed(2) : '—' })));
  }

  /* ------------------------------------------------------ cables */
  const jackAt = (mid, port, dir) => stage.querySelector(`[data-jack="${mid}|${port}|${dir}"] i`);
  const centre = (el) => {
    const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
    return { x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top };
  };
  const sag = (a, b) => {
    const drop = 30 + Math.hypot(b.x - a.x, b.y - a.y) * 0.22;
    return `M${a.x},${a.y} C${a.x},${a.y + drop} ${b.x},${b.y + drop} ${b.x},${b.y}`;
  };
  function drawCables() {
    const s = stage.getBoundingClientRect();
    cables.setAttribute('width', s.width);
    cables.setAttribute('height', s.height);
    cables.replaceChildren();
    for (const c of patch.cables) {
      const a = jackAt(c.from.m, c.from.port, 'out'), b = jackAt(c.to.m, c.to.port, 'in');
      if (!a || !b) continue;
      const pa = centre(a), pb = centre(b);
      const g = svg('g', { class: 'rk-cable' }, cables);
      const d = sag(pa, pb);
      svg('path', { d, class: 'rk-cable-shadow' }, g);
      svg('path', { d, class: 'rk-cable-line', stroke: c.color }, g);
      // Press a cable to lift its nearer plug: drag it to a jack to re-patch, or let go off a jack to pull it out.
      svg('path', { d, class: 'rk-cable-hit' }, g).addEventListener('pointerdown', (e) => {
        const s = stage.getBoundingClientRect(), x = e.clientX - s.left, y = e.clientY - s.top;
        // A press over a jack (a plug, or a cable sagging across one) is a press on that jack.
        const under = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest?.('[data-jack]')).find(Boolean);
        if (under) { const [jm, jport, jdir] = under.dataset.jack.split('|'); return startCable(e, { id: jm }, jport, jdir); }
        const toIn = Math.hypot(pb.x - x, pb.y - y) <= Math.hypot(pa.x - x, pa.y - y);
        startCable(e, { id: toIn ? c.to.m : c.from.m }, toIn ? c.to.port : c.from.port, toIn ? 'in' : 'out', c);
      });
      for (const p of [pa, pb]) svg('circle', { cx: p.x, cy: p.y, r: 6.5, class: 'rk-plug', fill: c.color }, g);
    }
  }

  // Pressing a jack starts a cable. Pressing an input that has a cable pulls
  // that plug out: drag it to another jack to re-patch, or let go anywhere
  // else to take the cable away (like a real modular).
  function startCable(e, m, port, dir, lifted) {
    if (!canSet || e.button > 0) return;
    e.preventDefault();
    // An output can feed many inputs, so pressing one always starts a new cable;
    // pressing an input that has a cable lifts it (press the cable itself to move an output plug).
    const held = lifted ?? (dir === 'in' ? patch.cables.filter((x) => x.to.m === m.id && x.to.port === port).at(-1) : null);
    let start = { m: m.id, port, dir }, color = null;
    if (held) {
      // The fixed end is the other end of the lifted cable.
      start = dir === 'in' ? { m: held.from.m, port: held.from.port, dir: 'out' } : { m: held.to.m, port: held.to.port, dir: 'in' };
      color = held.color;
      disconnect(patch, held.id);
      drawCables();
    }
    const fixed = jackAt(start.m, start.port, start.dir);
    if (!fixed) return;
    const from = centre(fixed);
    const temp = svg('path', { class: 'rk-cable-temp', d: '' }, cables);
    if (color) temp.setAttribute('stroke', color);
    const at = (ev) => { const s = stage.getBoundingClientRect(); return { x: ev.clientX - s.left, y: ev.clientY - s.top }; };
    temp.setAttribute('d', sag(from, at(e)));
    const move = (ev) => temp.setAttribute('d', sag(from, at(ev)));
    const end = (ev, cancelled) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      temp.remove();
      const target = cancelled ? null : document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-jack]');
      if (!target) return held ? commit(t('rhizome.auto.rackView.cablePulledOut')) : undefined;
      const [tm, tport, tdir] = target.dataset.jack.split('|');
      if (held && tm === m.id && tport === port && tdir === dir) { connect(patch, held.from, held.to, held.color); return drawCables(); } // put back
      if (tdir === start.dir) { if (held) commit(t('rhizome.auto.rackView.cablePulledOut')); return env.toast(start.dir === 'out' ? t('rhizome.auto.rackView.patchAnOutputIntoAn') : t('rhizome.auto.rackView.patchAnInputFromAn')); }
      const a = start.dir === 'out' ? { m: start.m, port: start.port } : { m: tm, port: tport };
      const b = start.dir === 'out' ? { m: tm, port: tport } : { m: start.m, port: start.port };
      if (connect(patch, a, b, color || undefined)) commit(held ? t('rhizome.auto.rackView.rePatched') : t('rhizome.auto.rackView.patched'));
      else { if (held) commit(t('rhizome.auto.rackView.cablePulledOut')); env.toast(t('rhizome.auto.rackView.thatCableWouldMakeA')); }
    };
    const up = (ev) => end(ev, false);
    const cancel = (ev) => end(ev, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }
  // Draw once laid out, and again whenever the racks change size.
  requestAnimationFrame(drawCables);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => drawCables()).observe(racks);


  /* ------------------------------------------------------ the back of the rack */
  // Turn the rack round: the power bus along the top shows which plugins feed
  // the patch (and the ones that could), and the wiring shows the patch as a
  // flow, left to right, with how many rows run along every cable.
  function Back() {
    const count = (sig) => (!sig ? 0 : sig.kind === 'findings' ? sig.findings.length : sig.rows.length);
    const feeding = {};
    for (const m of patch.modules) {
      const plugin = m.type === 'facts' ? TYPE_SOURCE[m.params?.type] : m.type === 'measure' ? LIST_SOURCE[m.params?.list] : null;
      if (!plugin) continue;
      const f = (feeding[plugin] ??= { mods: 0, rows: 0 });
      f.mods++; f.rows += count(signals[m.id]?.out);
    }
    const available = {};
    for (const e of Object.values(facts.entities)) available[e.source] = (available[e.source] ?? 0) + 1;
    const plugIds = [...new Set([...Object.keys(feeding), ...Object.keys(available)])].filter((id) => PLUGINS.some((p) => p.id === id));
    const on = env.ctx().plugins;
    const bus = h('div', { class: 'rk-bus' },
      h('span', { class: 'rk-bus-label' }, t('rhizome.rackView.powerBus')),
      plugIds.map((id) => {
        const pl = PLUGINS.find((p) => p.id === id);
        const f = feeding[id];
        const off = on && !on.has(id);
        return h('div', { class: `rk-fuse${f ? ' live' : ''}${off ? ' off' : ''}`, style: `--tone:${pl.tone ?? '#888'}`, title: f ? t('rhizome.auto.rackView.feedsWith', { name: pl.name, x: n(f.mods, 'source module'), x2: n(f.rows, 'row') }) : off ? t('rhizome.auto.rackView.isSwitchedOffForYou', { name: pl.name }) : t('rhizome.auto.rackView.couldFeedThisPatchIn', { name: pl.name, x: n(available[id] ?? 0, 'thing') }) },
          h('i', {}), h('b', {}, pl.name), h('small', {}, f ? t('rhizome.auto.rackView.rows', { rows: f.rows }) : t('rhizome.auto.rackView.facts', { x: available[id] ?? 0 })));
      }));

    // Columns by depth: the longest run of cables from a source.
    const ids = order(patch);
    const depth = {};
    for (const id of ids) depth[id] = Math.max(0, ...patch.cables.filter((c) => c.to.m === id).map((c) => (depth[c.from.m] ?? 0) + 1));
    const cols = [];
    for (const id of ids) (cols[depth[id]] ??= []).push(id);
    const BW = 128, BH = 52, GX = 64, GY = 18, PAD = 18;
    const W = PAD * 2 + cols.length * BW + Math.max(0, cols.length - 1) * GX;
    const H = PAD * 2 + Math.max(1, ...cols.map((c) => c.length)) * (BH + GY) - GY;
    const pos = {};
    cols.forEach((col, x) => col.forEach((id, y) => { pos[id] = { x: PAD + x * (BW + GX), y: PAD + y * (BH + GY) + ((H - PAD * 2) - (col.length * (BH + GY) - GY)) / 2 }; }));
    const box = svg('svg', { viewBox: `0 0 ${Math.max(W, 320)} ${Math.max(H, 120)}`, class: 'rk-wiring', width: Math.max(W, 320), height: Math.max(H, 120), role: 'img', 'aria-label': `The patch as a flow: ${n(patch.modules.length, 'module')}, ${n(patch.cables.length, 'cable')}` });
    const byId = Object.fromEntries(patch.modules.map((m) => [m.id, m]));
    const tags = [];
    for (const c of patch.cables) {
      const a = pos[c.from.m], b = pos[c.to.m];
      if (!a || !b) continue;
      // Each jack has its own height on the box, so wires into a three-input Venn don't pile up.
      const at = (list, port) => (list.length > 1 ? (list.indexOf(port) + 1) / (list.length + 1) : 0.5);
      const x1 = a.x + BW, y1 = a.y + BH * at(MODULES[byId[c.from.m].type].outs, c.from.port), x2 = b.x, y2 = b.y + BH * at(MODULES[byId[c.to.m].type].ins, c.to.port);
      const mid = (x1 + x2) / 2;
      const rows = count(signals[c.from.m]?.[c.from.port]);
      const g = svg('g', { class: 'rk-wire' }, box);
      svg('path', { d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`, stroke: c.color, 'stroke-width': Math.min(7, 1.6 + Math.log2(rows + 1) * 0.9), class: rows ? '' : 'dead' }, g);
      // The row count rides near the far end of the wire, drawn after every wire so none hides it.
      const tx = x2 - 24, ty = y2;
      tags.push(() => {
        const tg = svg('g', { class: 'rk-wire-tagg' }, box);
        svg('rect', { x: tx - 14, y: ty - 7, width: 28, height: 14, rx: 7, class: 'rk-wire-tag', stroke: c.color }, tg);
        svg('text', { x: tx, y: ty + 3.5, class: 'rk-wire-n' }, tg).textContent = String(rows);
      });
      svg('title', {}, g).textContent = `${MODULES[byId[c.from.m].type].label} ${c.from.port} → ${MODULES[byId[c.to.m].type].label} ${c.to.port}: ${n(rows, 'row')}`;
    }
    for (const id of ids) {
      const m = byId[id], def = MODULES[m.type], { x, y } = pos[id];
      const g = svg('g', { class: `rk-node ${def.look}` }, box);
      svg('rect', { x, y, width: BW, height: BH, rx: 5, style: `--c:${CAT_TONE[def.cat]}` }, g);
      svg('rect', { x, y, width: 4, height: BH, class: 'rk-node-tab', fill: CAT_TONE[def.cat] }, g);
      const t1 = svg('text', { x: x + 12, y: y + 19, class: 'rk-node-t' }, g); t1.textContent = def.label;
      const d = describeModule(m);
      const t2 = svg('text', { x: x + 12, y: y + 35, class: 'rk-node-d' }, g); t2.textContent = d === def.label ? t('rhizome.auto.rackView.hpRack', { hp: def.hp, toUpperCase: (m.rack ?? 'a').toUpperCase() }) : d.length > 20 ? `${d.slice(0, 19)}…` : d;
    }
    tags.forEach((draw) => draw());
    const used = patch.modules.reduce((sum, m) => sum + (MODULES[m.type]?.hp ?? 0), 0);
    return h('section', { class: 'rk-back' },
      h('div', { class: 'rk-back-head' },
        h('span', { class: 'rk-serial' }, h('b', {}, 'Dashi'), h('small', {}, t('rhizome.rackView.rhizomeModel3ModulesCables', { n: patch.modules.length, n2: patch.cables.length, used }))),
        h('small', {}, t('rhizome.rackView.seenFromBehindThickerWires'))),
      bus,
      h('div', { class: 'rk-wiring-wrap' }, patch.modules.length ? box : h('p', { class: 'rk-nosig' }, t('rhizome.rackView.nothingWiredYet'))));
  }

  /* ------------------------------------------------------ the rule it makes */
  const ruleBox = h('details', { class: 'rz-panel rk-asrule' },
    h('summary', {}, compiled.rule ? t('rhizome.rackView.thisPatchAsARule') : t('rhizome.rackView.whyThisPatchIsntA')),
    compiled.rule ? h('pre', { class: 'rz-json' }, JSON.stringify(compiled.rule, null, 2)) : h('p', { class: 'rz-note' }, compiled.problem));

  if (!v2) return h('div', { class: 'rk-wrap' }, strip, h('div', { class: 'rk-work' }, drawer, flipped ? Back() : stage), ruleBox);

  /* ------------------------------------------------------ Rack 2.0: one tool tray over a wide rack */
  // One floating, draggable tray with tabs (like Teach's tool tray): Modules,
  // Neuro-symbolic and Inspect. Drag a module from it onto the rack, or click to add.
  const work = h('div', { class: 'rk-work rk2-work' }, flipped ? Back() : stage);
  stage.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/x-rk-module')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  stage.addEventListener('drop', (e) => {
    const type = e.dataTransfer?.getData('text/x-rk-module');
    if (!type || !MODULES[type] || !canSet) return;
    e.preventDefault();
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const ref = target?.closest('[data-mod]');
    const caseEl = target?.closest('.rk-case');
    const made = addModule(patch, type);
    if (!made) return;
    if (ref) { const r = ref.getBoundingClientRect(); const tm = patch.modules.find((x) => x.id === ref.dataset.mod); placeModule(patch, made.id, tm?.rack ?? made.rack, tm?.id, e.clientX > r.left + r.width / 2); }
    else if (caseEl) placeModule(patch, made.id, caseEl.classList.contains('rk-b') ? 'b' : 'a');
    selected = made.id;
    commit(`${MODULES[type].label} added`);
  });
  return h('div', { class: 'rk-wrap rk2' }, strip, work, ruleBox, Tray());

  function Tray() {
    let pos = { x: null, y: 260, folded: false };
    try { pos = { ...pos, ...JSON.parse(localStorage.getItem(TRAY_KEY) ?? '{}') }; } catch { /* fine */ }
    const keep = () => { try { localStorage.setItem(TRAY_KEY, JSON.stringify(pos)); } catch { /* fine */ } };
    const minTop = () => Math.ceil((document.querySelector('#shell')?.getBoundingClientRect().bottom ?? 60) + 8);
    const tray = h('aside', { class: `rk2-tray${pos.folded ? ' folded' : ''}`, 'aria-label': t('rhizome.rackView.rackTools') });
    const place = () => {
      pos.y = Math.max(minTop(), Math.min(innerHeight - 50, pos.y));
      if (pos.x != null) { pos.x = Math.max(0, Math.min(innerWidth - 140, pos.x)); tray.style.left = `${pos.x}px`; tray.style.right = 'auto'; }
      tray.style.top = `${pos.y}px`;
    };
    place();
    requestAnimationFrame(place);
    const head = h('header', { class: 'rk2-tray-head' }, icon('dragHandle', 14), h('b', {}, t('rhizome.rackView.rackTools')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': pos.folded ? t('rhizome.auto.rackView.openTheTray') : t('rhizome.auto.rackView.foldTheTray'), onclick: () => { pos.folded = !pos.folded; tray.classList.toggle('folded', pos.folded); keep(); } }, icon(pos.folded ? 'chevronDown' : 'chevronUp', 14)));
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = tray.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => { pos.x = ev.clientX - dx; pos.y = ev.clientY - dy; place(); };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); keep(); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    const tabs = [['modules', t('rhizome.rackView.modules')], ['neuro', t('rhizome.auto.rackView.neuroSymbolic')], ['inspect', t('rhizome.auto.rackView.inspect')]];
    const tabBar = h('div', { class: 'rk2-tray-tabs', role: 'tablist' }, tabs.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(trayTab === id), class: trayTab === id ? 'on' : '',
      onclick: () => { trayTab = id; tray.replaceWith(Tray()); } }, label, id === 'inspect' && selected ? h('i', { class: 'rk2-dot', 'aria-hidden': 'true' }) : null)));
    const body = trayTab === 'neuro' ? NeuroPanel() : trayTab === 'inspect' ? Inspector()
      : h('div', { class: 'rk2-panel' }, h('p', { class: 'rk-hint' }, t('rhizome.rackView.dragAModuleOntoThe')), h('div', { class: 'rk2-grid' }, addButtons(CATEGORIES.filter((c) => c !== 'Neuro-symbolic'))));
    tray.append(head, tabBar, body);
    return tray;
  }

  /** The neuro-symbolic tools: ask in words, add a tool, or wire the loop. */
  function NeuroPanel() {
    const q = h('textarea', { class: 'rk2-ask', rows: 3, placeholder: t('rhizome.rackView.askInPlainWordsE'), disabled: !canSet });
    const firstSay = patch.modules.find((m) => m.type === 'say' && patch.cables.some((c) => c.to.m === m.id));
    return h('div', { class: 'rk2-panel' },
      h('p', { class: 'rk2-mock' }, h('b', {}, t('rhizome.rackView.mocked')), ` ${t('rhizome.rackView.eachToolShowsThePrompt', { MOCK_MODEL })}`),
      q,
      h('button', { type: 'button', class: 'rk-pad wide', disabled: !canSet, onclick: () => {
        const text = q.value.trim();
        if (!text) return env.toast(t('rhizome.auto.rackView.askAQuestionFirst'));
        const tt = addModule(patch, 'translator', { q: text });
        selected = tt.id;
        commit(t('rhizome.auto.rackView.theTranslatorProposesAPatch'));
      } }, t('rhizome.rackView.translateToAPatch')),
      h('button', { type: 'button', class: 'rk-pad wide alt', disabled: !canSet || !firstSay, title: firstSay ? t('rhizome.rackView.narratorAndVerifierAfterYour') : t('rhizome.rackView.patchASayFirst'), onclick: () => {
        const nm = addModule(patch, 'narrator'), vf = addModule(patch, 'verifier'), pr = addModule(patch, 'printer');
        connect(patch, { m: firstSay.id, port: 'out' }, { m: nm.id, port: 'in' });
        connect(patch, { m: nm.id, port: 'out' }, { m: vf.id, port: 'in' });
        connect(patch, { m: vf.id, port: 'flag' }, { m: pr.id, port: 'in' });
        selected = nm.id;
        commit(t('rhizome.auto.rackView.wiredTheLoopSayNarrator'));
      } }, t('rhizome.rackView.wireTheLoopAfterSay')),
      addButtons([t('rhizome.auto.rackView.neuroSymbolic')]),
      h('dl', { class: 'rk2-kinds' },
        h('dt', {}, t('rhizome.rackView.wordsRules')), h('dd', {}, t('rhizome.rackView.translatorConceptLens')),
        h('dt', {}, t('rhizome.rackView.rulesWords')), h('dd', {}, t('rhizome.rackView.narrator')),
        h('dt', {}, t('rhizome.rackView.checks')), h('dd', {}, t('rhizome.rackView.verifierCriticGuardrail')),
        h('dt', {}, t('rhizome.rackView.learnAndMake')), h('dd', {}, t('rhizome.rackView.tutorMuseRoundTable'))),
      h('p', { class: 'rk-hint' }, t('rhizome.rackView.neuralToolsReadAndWrite')));
  }

  /** The selected module: what it is, its settings, what flows through it, and for a tool, its prompt. */
  function Inspector() {
    const m = patch.modules.find((x) => x.id === selected);
    if (!m) return h('div', { class: 'rk2-panel' }, h('p', { class: 'rk-hint' }, t('rhizome.rackView.clickAModulesNameIn')));
    const def = MODULES[m.type];
    const count = (sig) => (!sig ? '—' : sig.kind === 'findings' ? n(sig.findings.length, 'finding') : n(sig.rows.length, 'row'));
    const tr = traces[m.id];
    return h('div', { class: 'rk2-panel rk2-inspect' },
      h('header', {}, h('b', {}, def.label), h('small', { style: `--c:${CAT_TONE[def.cat]}` }, def.cat)),
      h('p', { class: 'rk-hint' }, def.blurb),
      h('dl', {},
        Object.entries(m.params ?? {}).filter(([, v]) => v != null && typeof v !== 'object').flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]),
        def.ins.flatMap((port) => [h('dt', {}, t('rhizome.rackView.in', { port })), h('dd', {}, count(inputs[m.id]?.[port]))]),
        def.outs.flatMap((port) => [h('dt', {}, t('rhizome.rackView.out', { port })), h('dd', {}, count(signals[m.id]?.[port]))])),
      h('div', { class: 'rk2-row' },
        def.outs.length > 0 && h('button', { type: 'button', class: 'rk-pad', onclick: () => openReadout(signals[m.id]?.[def.outs[0]], `${def.label} · ${def.outs[0]}`) }, t('rhizome.rackView.readOut')),
        tr?.prompt && h('button', { type: 'button', class: 'rk-pad alt', onclick: () => openPrompt(m, def) }, t('rhizome.rackView.prompt')),
        canSet && m.type !== 'patchbay' && h('button', { type: 'button', class: 'rk-pad', onclick: () => { removeModule(patch, m.id); selected = null; commit(t('rhizome.auto.rackView.takenOut', { label: def.label })); } }, t('rhizome.rackView.remove'))));
  }
}

export { describeModule };
