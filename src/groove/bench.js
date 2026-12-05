import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm, uiPrompt } from '../ui/dialog.js';
import { saveDoc, loadOrSeed } from '../platform/storage.js';
import { wheel, tint, shade } from '../ui/wheel.js';
import { t } from '../i18n/index.js';
import {
  REST, GHOST, HIT, ACCENT, SLOTS, STEP_COUNTS, BPM, SWING, MAX_SONG, VOICES, SCALES,
  voiceById, isMelodic, noteName, stepInScale, clamp, stepsPerBeat, rowOf, addTrack, removeTrack, moveTrack, setSteps,
  patternIsEmpty, copyPattern, blankGroove, blankGrooveDoc, migrateGroove,
} from './model.js';
import { run, write, kitNames } from './lang.js';
import { createEngine } from './engine.js';

/**
 * Groove (a personal experiment, stage 1): a groovebox with a pattern language.
 * Only the platform admin has it (`superOnly` in plugins.js).
 *
 * One screen, laid out as a rack of units screwed to rails (d, 2026-12-05: a Reason-style rack first): the transport, the patterns and the song strip, the sound tray beside
 * the rack of tracks and steps, and the prompt underneath. Things are moved by
 * dragging: a sound onto the rack, a track up or down (or back to the tray to take
 * it off), a pattern onto the song strip or onto another pattern to copy it. Every
 * drag has a button that does the same, for the keyboard.
 */
const main = /** @type {HTMLElement} */ (document.querySelector('.gv-main'));

const doc = migrateGroove(loadOrSeed('groove', blankGrooveDoc));
if (!doc.order.length) {
  const first = run(blankGroove(t('groove.firstName')), 'A', 'kit boom-bap').groove;
  doc.grooves[first.id] = first; doc.order.push(first.id); doc.open = first.id;
}
/** The open groove. */
const G = () => doc.grooves[doc.open];
const state = { slot: 'A', songAt: -1, log: [], history: [], historyAt: -1, lastNote: {}, undo: [] };

let saveTimer = null;
const save = () => {
  G().at = new Date().toISOString();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDoc('groove', doc, undefined, { quiet: true }), 400);
};
/** Keep the groove as it was, then change it: `change()` is the one way edits are made, so undo always works. */
const remember = () => { state.undo.push({ id: doc.open, groove: structuredClone(G()), slot: state.slot }); if (state.undo.length > 60) state.undo.shift(); };
const change = (fn, { redraw = true } = {}) => { remember(); fn(G()); save(); if (redraw) draw(); };
const undo = () => {
  const last = state.undo.pop();
  if (!last || !doc.grooves[last.id]) return;
  doc.grooves[last.id] = last.groove; doc.open = last.id; state.slot = last.slot;
  save(); draw();
};

const engine = createEngine({
  groove: G,
  slot: () => state.slot,
  onStep: (i) => showStep(i),
  onSlot: (slot, at) => { state.slot = slot; state.songAt = at; drawRack(); drawPatterns(); },
});
const toggle = async () => {
  if (engine.playing) engine.stop(); else await engine.start();
  if (!engine.playing) state.songAt = -1;
  drawTransport(); drawPatterns();
};

const voiceName = (id) => t(`groove.voice.${id}`);
const trackName = (track) => { const n = /\d+$/.exec(track.id)?.[0]; return n ? `${voiceName(track.voice)} ${n}` : voiceName(track.voice); };
const hueOf = (voice) => wheel(voiceById(voice)?.hue ?? 0);
const toneStyle = (voice) => { const c = hueOf(voice); return `--gv-tone:${c};--gv-tone-soft:${tint(c, 0.62)};--gv-tone-deep:${shade(c, 0.28)}`; };

// --- The page's parts: each has its own element and redraws alone -----------------

const transportEl = h('div', { class: 'gv-unit gv-transport' });
const patternsEl = h('div', { class: 'gv-unit gv-patterns' });
const trayEl = h('aside', { class: 'gv-tray', 'aria-label': t('groove.tray.label') });
const rackEl = h('div', { class: 'gv-unit gv-rack' });
const promptEl = h('div', { class: 'gv-unit gv-prompt' });
const headEl = h('div');
main.append(headEl, transportEl, patternsEl, h('div', { class: 'gv-body' }, trayEl, rackEl), promptEl);

function draw() { drawHead(); drawTransport(); drawPatterns(); drawTray(); drawRack(); drawPrompt(); }

function drawHead() {
  headEl.replaceChildren(PluginHeader('groove', {
    title: G().name || t('groove.untitled'),
    actions: [
      h('button', { class: 'btn btn-sm', type: 'button', onclick: undo, disabled: !state.undo.length, title: t('groove.undo.title') }, t('groove.undo')),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: openWords }, icon('help', 15), t('groove.words')),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: openGrooves }, icon('listBullets', 15), t('groove.grooves')),
    ],
  }));
}

const field = (label, control, cls = '') => h('label', { class: `gv-field ${cls}` }, h('span', {}, label), control);

function drawTransport() {
  const g = G();
  const num = (value, { min, max }, apply) => h('input', {
    class: 'input input-sm gv-num', type: 'number', min, max, value,
    onchange: (e) => { const v = clamp(Math.round(Number(e.target.value) || min), min, max); change((x) => apply(x, v), { redraw: false }); e.target.value = v; },
  });
  const swingOut = h('output', {}, `${g.swing}%`);
  const echoOut = h('output', {}, `${Math.round(g.echo * 100)}`);
  transportEl.replaceChildren(
    h('button', { class: `btn gv-play${engine.playing ? ' on' : ''}`, type: 'button', onclick: toggle, 'aria-pressed': String(engine.playing), title: t('groove.play.title') },
      icon(engine.playing ? 'pause' : 'play', 18), engine.playing ? t('groove.stop') : t('groove.play')),
    field(t('groove.tempo'), num(g.bpm, BPM, (x, v) => { x.bpm = v; })),
    field(t('groove.swing'), h('span', { class: 'gv-range' },
      h('input', { type: 'range', class: 'range range-xs', min: SWING.min, max: SWING.max, value: g.swing, disabled: stepsPerBeat(g.steps) !== 4,
        oninput: (e) => { swingOut.textContent = `${e.target.value}%`; G().swing = Number(e.target.value); },
        onpointerdown: remember, onchange: save }), swingOut)),
    field(t('groove.steps'), h('select', { class: 'select select-sm', onchange: (e) => change((x) => setSteps(x, Number(e.target.value))) },
      STEP_COUNTS.map((n) => h('option', { value: n, selected: n === g.steps }, t(stepsPerBeat(n) === 3 ? 'groove.steps.threes' : 'groove.steps.fours', { n }))))),
    field(t('groove.key'), h('span', { class: 'gv-pair' },
      h('select', { class: 'select select-sm', 'aria-label': t('groove.key.root'), onchange: (e) => change((x) => { x.root = Number(e.target.value); }, { redraw: false }) },
        Array.from({ length: 12 }, (_, i) => h('option', { value: i, selected: i === g.root }, noteName(i + 12).slice(0, -1)))),
      h('select', { class: 'select select-sm', 'aria-label': t('groove.key.scale'), onchange: (e) => change((x) => { x.scale = e.target.value; }, { redraw: false }) },
        SCALES.map((s) => h('option', { value: s.id, selected: s.id === g.scale }, t(`groove.scale.${s.id}`)))))),
    field(t('groove.echo'), h('span', { class: 'gv-range' },
      h('input', { type: 'range', class: 'range range-xs', min: 0, max: 100, value: Math.round(g.echo * 100),
        oninput: (e) => { echoOut.textContent = e.target.value; G().echo = Number(e.target.value) / 100; },
        onpointerdown: remember, onchange: save }), echoOut)),
  );
}

// --- Patterns and the song strip ---------------------------------------------------

const DRAG = { voice: 'application/x-groove-voice', track: 'application/x-groove-track', slot: 'application/x-groove-slot' };
const has = (e, type) => [...(e.dataTransfer?.types ?? [])].includes(type);
/** Make an element a place to drop one kind of thing; `over` marks it while something hovers. */
function dropZone(el, type, onDrop, { onOver = null, onLeave = null } = {}) {
  el.addEventListener('dragover', (e) => { if (!has(e, type)) return; e.preventDefault(); el.classList.add('over'); onOver?.(e); });
  el.addEventListener('dragleave', (e) => { if (el.contains(e.relatedTarget)) return; el.classList.remove('over'); onLeave?.(); });
  el.addEventListener('drop', (e) => { if (!has(e, type)) return; e.preventDefault(); el.classList.remove('over'); onLeave?.(); onDrop(e.dataTransfer.getData(type), e); });
  return el;
}

function drawPatterns() {
  const g = G();
  const slots = SLOTS.map((s) => {
    const chip = h('button', {
      class: `gv-slot${s === state.slot ? ' on' : ''}${patternIsEmpty(g, s) ? ' gv-blank' : ''}`, type: 'button', draggable: true,
      'aria-pressed': String(s === state.slot), title: t('groove.slot.title', { slot: s }),
      onclick: () => { state.slot = s; drawPatterns(); drawRack(); },
      ondragstart: (e) => { e.dataTransfer.setData(DRAG.slot, s); e.dataTransfer.effectAllowed = 'copy'; },
    }, s);
    // A pattern dropped on another is copied there.
    return dropZone(chip, DRAG.slot, (from) => {
      if (from === s) return;
      change((x) => copyPattern(x, from, s));
      toast(t('groove.copied', { from, to: s }));
    });
  });
  const songOn = engine.song;
  const strip = dropZone(h('div', { class: `gv-song${g.song.length ? '' : ' gv-blank'}`, role: 'list', 'aria-label': t('groove.song.label') },
    g.song.length
      ? g.song.map((s, i) => h('span', { class: `gv-song-chip${i === state.songAt ? ' now' : ''}`, role: 'listitem' }, s,
        h('button', { type: 'button', class: 'gv-x', 'aria-label': t('groove.song.remove', { slot: s, n: i + 1 }), onclick: () => change((x) => { x.song.splice(i, 1); }) }, icon('close', 11))))
      : h('span', { class: 'gv-hint' }, t('groove.song.empty'))),
  DRAG.slot, (s) => { if (G().song.length < MAX_SONG) change((x) => { x.song.push(s); }); });
  patternsEl.replaceChildren(
    h('div', { class: 'gv-slots', role: 'group', 'aria-label': t('groove.patterns') }, h('span', { class: 'gv-label' }, t('groove.patterns')), slots),
    h('div', { class: 'gv-songrow' },
      h('span', { class: 'gv-label' }, t('groove.song')),
      strip,
      h('button', { class: 'btn btn-xs', type: 'button', disabled: g.song.length >= MAX_SONG, onclick: () => change((x) => { x.song.push(state.slot); }), title: t('groove.song.add.title', { slot: state.slot }) }, icon('plus', 12), state.slot),
      h('label', { class: 'gv-songmode' },
        h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: songOn, disabled: !g.song.length, onchange: (e) => { engine.setSong(e.target.checked); if (!e.target.checked) state.songAt = -1; drawPatterns(); } }),
        t('groove.song.play'))));
}

// --- The tray ----------------------------------------------------------------------

function drawTray() {
  trayEl.replaceChildren(
    h('h2', { class: 'gv-label' }, t('groove.tray')),
    h('div', { class: 'gv-tray-list' }, VOICES.map((v) => h('div', { class: 'gv-sound', style: toneStyle(v.id), draggable: true,
      ondragstart: (e) => { e.dataTransfer.setData(DRAG.voice, v.id); e.dataTransfer.effectAllowed = 'copy'; } },
    h('button', { type: 'button', class: 'gv-sound-name', title: t('groove.tray.hear', { sound: voiceName(v.id) }), onclick: () => engine.audition(v.id) }, voiceName(v.id)),
    h('button', { type: 'button', class: 'gv-sound-add', 'aria-label': t('groove.tray.add', { sound: voiceName(v.id) }), title: t('groove.tray.add', { sound: voiceName(v.id) }),
      onclick: () => { if (!addVoice(v.id)) toast(t('groove.err.full'), 'warn'); } }, icon('plus', 13))))),
    h('p', { class: 'gv-hint' }, t('groove.tray.hint')));
}
const addVoice = (voice, at) => {
  let made = null;
  change((x) => { made = addTrack(x, voice, at); });
  if (!made) state.undo.pop();
  return made;
};
// A track dragged back to the tray leaves the rack.
dropZone(trayEl, DRAG.track, (id) => change((x) => removeTrack(x, id)));

// --- The rack: tracks and steps ----------------------------------------------------

/** cells[trackIndex][step], for the play-head and for painting. */
let cells = [];
let shown = -1;
function showStep(i) {
  if (shown >= 0) for (const row of cells) row[shown]?.classList.remove('now');
  shown = i;
  if (i >= 0) for (const row of cells) row[i]?.classList.add('now');
}

const stepLabel = (track, i, v, note) => t(`groove.step.${v}`, { track: trackName(track), n: i + 1, note: note == null ? '' : noteName(note) });
function paintCell(el, track, i) {
  const row = rowOf(G(), state.slot, track.id);
  const v = row.s[i];
  el.className = `gv-step v${v}${i === shown ? ' now' : ''}`;
  el.setAttribute('aria-label', stepLabel(track, i, v, isMelodic(track.voice) && v ? row.n[i] : null));
  el.setAttribute('aria-pressed', String(v > 0));
  el.textContent = isMelodic(track.voice) && v ? noteName(row.n[i] ?? voiceById(track.voice).note) : '';
}
/** Set one step. A melodic step that comes on takes the track's last note. */
function setStep(track, i, v) {
  const row = rowOf(G(), state.slot, track.id);
  if (row.s[i] === v) return false;
  row.s[i] = v;
  if (v && isMelodic(track.voice)) row.n[i] ??= state.lastNote[track.id] ?? stepInScale(voiceById(track.voice).note + G().root - 1, 1, G().root, G().scale);
  return true;
}
function nudgeNote(track, i, dir) {
  const row = rowOf(G(), state.slot, track.id);
  if (!row.s[i] || !isMelodic(track.voice)) return;
  remember();
  row.n[i] = stepInScale(row.n[i] ?? voiceById(track.voice).note, dir, G().root, G().scale);
  state.lastNote[track.id] = row.n[i];
  save();
  engine.audition(track.voice, row.n[i], 0.7);
}

let paint = null;
function drawRack() {
  const g = G();
  const per = stepsPerBeat(g.steps);
  cells = [];
  if (!g.tracks.length) {
    rackEl.replaceChildren(h('div', { class: 'gv-empty' }, h('strong', {}, t('groove.rack.empty')), h('span', {}, t('groove.rack.empty.how'))));
    return;
  }
  const ruler = h('div', { class: 'gv-row gv-ruler', 'aria-hidden': 'true' }, h('div', { class: 'gv-head' }),
    h('div', { class: 'gv-steps', style: `--gv-n:${g.steps}` }, Array.from({ length: g.steps }, (_, i) => h('span', { class: `gv-tick${i % per === 0 ? ' beat' : ''}` }, i % per === 0 ? String(i / per + 1) : ''))));
  const rows = g.tracks.map((track, ti) => {
    const row = rowOf(g, state.slot, track.id);
    const line = cells[ti] = [];
    const steps = h('div', { class: 'gv-steps', style: `--gv-n:${g.steps}`, role: 'group', 'aria-label': t('groove.steps.of', { track: trackName(track) }) },
      row.s.map((_, i) => {
        const el = h('button', { type: 'button', 'data-t': String(ti), 'data-i': String(i), 'data-beat': String(Math.floor(i / per) % 2) });
        paintCell(el, track, i);
        line.push(el);
        return el;
      }));
    const volOut = h('input', { type: 'range', class: 'gv-vol', min: 0, max: 100, value: Math.round(track.vol * 100), 'aria-label': t('groove.track.vol', { track: trackName(track) }),
      oninput: (e) => { track.vol = Number(e.target.value) / 100; }, onpointerdown: remember, onchange: save });
    const head = h('div', { class: 'gv-head', draggable: true, title: t('groove.track.drag'),
      ondragstart: (e) => { e.dataTransfer.setData(DRAG.track, track.id); e.dataTransfer.effectAllowed = 'move'; } },
    h('span', { class: 'gv-grip', 'aria-hidden': 'true' }),
    h('button', { type: 'button', class: 'gv-name', title: t('groove.tray.hear', { sound: trackName(track) }), onclick: () => engine.audition(track.voice) }, trackName(track)),
    h('button', { type: 'button', class: `gv-mute${track.mute ? ' on' : ''}`, 'aria-pressed': String(track.mute), 'aria-label': t('groove.track.mute', { track: trackName(track) }), title: t('groove.track.mute', { track: trackName(track) }),
      onclick: () => change((x) => { const tr = x.tracks.find((y) => y.id === track.id); tr.mute = !tr.mute; }) }, t('groove.track.m')),
    volOut,
    h('button', { type: 'button', class: 'gv-x', 'aria-label': t('groove.track.remove', { track: trackName(track) }), title: t('groove.track.remove', { track: trackName(track) }),
      onclick: () => change((x) => removeTrack(x, track.id)) }, icon('close', 12)));
    const el = h('div', { class: `gv-row${track.mute ? ' muted' : ''}`, style: toneStyle(track.voice), 'data-track': track.id }, head, steps);
    // A sound or a track dropped on a row lands above it.
    dropZone(el, DRAG.voice, (voice) => { if (!addVoice(voice, ti)) toast(t('groove.err.full'), 'warn'); });
    dropZone(el, DRAG.track, (id) => { if (id !== track.id) change((x) => moveTrack(x, id, ti)); });
    return el;
  });
  rackEl.replaceChildren(ruler, ...rows);
}
// A sound dropped below the last row joins the end.
dropZone(rackEl, DRAG.voice, (voice, e) => { if (e.target.closest('.gv-row:not(.gv-ruler)')) return; if (!addVoice(voice)) toast(t('groove.err.full'), 'warn'); });

const cellAt = (el) => {
  const c = el?.closest?.('.gv-step');
  if (!c || !rackEl.contains(c)) return null;
  const ti = Number(c.dataset.t), i = Number(c.dataset.i);
  return { el: c, ti, i, track: G().tracks[ti] };
};
/** What a press does to a step: plain toggles it, Shift makes an accent, Alt or the right button a ghost note. */
const pressed = (now, e) => {
  if (e.shiftKey) return now === ACCENT ? HIT : ACCENT;
  if (e.altKey || e.button === 2) return now === GHOST ? REST : GHOST;
  return now ? REST : HIT;
};
rackEl.addEventListener('pointerdown', (e) => {
  const c = cellAt(e.target);
  if (!c || (e.button !== 0 && e.button !== 2)) return;
  const row = rowOf(G(), state.slot, c.track.id);
  const v = pressed(row.s[c.i], e);
  remember();
  paint = { ti: c.ti, v, changed: setStep(c.track, c.i, v) };
  paintCell(c.el, c.track, c.i);
  if (v) engine.audition(c.track.voice, row.n[c.i], v === GHOST ? 0.3 : v === ACCENT ? 1 : 0.75);
  c.el.focus();
  e.preventDefault();
});
// Dragging across a row paints it with whatever the first step became.
window.addEventListener('pointermove', (e) => {
  if (!paint) return;
  const c = cellAt(document.elementFromPoint(e.clientX, e.clientY));
  if (!c || c.ti !== paint.ti) return;
  if (setStep(c.track, c.i, paint.v)) { paint.changed = true; paintCell(c.el, c.track, c.i); }
});
window.addEventListener('pointerup', () => {
  if (!paint) return;
  if (paint.changed) { save(); drawHead(); drawPatterns(); } else state.undo.pop();
  paint = null;
});
rackEl.addEventListener('contextmenu', (e) => { if (cellAt(e.target)) e.preventDefault(); });
rackEl.addEventListener('wheel', (e) => {
  const c = cellAt(e.target);
  if (!c || !isMelodic(c.track.voice) || !rowOf(G(), state.slot, c.track.id).s[c.i]) return;
  e.preventDefault();
  nudgeNote(c.track, c.i, e.deltaY < 0 ? 1 : -1);
  paintCell(c.el, c.track, c.i);
}, { passive: false });
rackEl.addEventListener('keydown', (e) => {
  const c = cellAt(e.target);
  if (!c) return;
  const row = rowOf(G(), state.slot, c.track.id);
  const set = (v) => { remember(); setStep(c.track, c.i, v); paintCell(c.el, c.track, c.i); save(); if (v) engine.audition(c.track.voice, row.n[c.i]); drawHead(); };
  const go = (ti, i) => cells[ti]?.[(i + G().steps) % G().steps]?.focus();
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'enter') set(row.s[c.i] ? REST : HIT);
  else if (key === 'a') set(row.s[c.i] === ACCENT ? HIT : ACCENT);
  else if (key === 'g') set(row.s[c.i] === GHOST ? REST : GHOST);
  else if (key === 'arrowright') go(c.ti, c.i + 1);
  else if (key === 'arrowleft') go(c.ti, c.i - 1);
  else if ((key === 'arrowup' || key === 'arrowdown') && isMelodic(c.track.voice) && row.s[c.i] && !e.ctrlKey) { nudgeNote(c.track, c.i, key === 'arrowup' ? 1 : -1); paintCell(c.el, c.track, c.i); }
  else if (key === 'arrowup') go(c.ti - 1, c.i);
  else if (key === 'arrowdown') go(c.ti + 1, c.i);
  else return;
  e.preventDefault();
  e.stopPropagation();
});

// --- The prompt --------------------------------------------------------------------

const say = (entry) => t(`groove.say.${entry.code}`, { ...entry, track: entry.track ?? '' });
const complain = (entry) => t(`groove.err.${entry.code}`, entry);
/** Run lines of the pattern language over the open groove. */
function runText(text) {
  const out = run(G(), state.slot, text);
  if (out.done.length) {
    remember();
    doc.grooves[doc.open] = out.groove;
    state.slot = out.slot;
    save();
  }
  state.log.unshift({ text, done: out.done.map(say), errors: out.errors.map((x) => ({ text: x.text, why: complain(x) })) });
  state.log.length = Math.min(state.log.length, 6);
  draw();
  return out;
}
function drawPrompt(keep = '') {
  const input = h('input', { class: 'input gv-line', type: 'text', value: keep, placeholder: t('groove.prompt.placeholder'), 'aria-label': t('groove.prompt.label'), autocomplete: 'off', spellcheck: false,
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); go(); }
      else if (e.key === 'ArrowUp' && state.history.length) { e.preventDefault(); state.historyAt = Math.min(state.history.length - 1, state.historyAt + 1); input.value = state.history[state.historyAt]; }
      else if (e.key === 'ArrowDown' && state.historyAt >= 0) { e.preventDefault(); state.historyAt -= 1; input.value = state.historyAt < 0 ? '' : state.history[state.historyAt]; }
    } });
  const go = () => {
    const text = input.value.trim();
    if (!text) return;
    state.history.unshift(text); state.historyAt = -1;
    const out = runText(text);
    promptEl.querySelector('input')?.focus();
    // A line that failed stays in the box to be fixed.
    if (out.errors.length && !out.done.length) { const again = /** @type {HTMLInputElement} */ (promptEl.querySelector('input')); again.value = text; }
  };
  promptEl.replaceChildren(
    h('div', { class: 'gv-prompt-row' },
      h('span', { class: 'gv-caret', 'aria-hidden': 'true' }, '›'),
      input,
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: go }, t('groove.prompt.run'))),
    state.log.length
      ? h('ol', { class: 'gv-log', 'aria-live': 'polite' }, state.log.map((entry) => h('li', {},
        h('code', {}, entry.text),
        entry.done.length > 0 && h('span', { class: 'gv-ok' }, entry.done.join(' · ')),
        entry.errors.map((x) => h('span', { class: 'gv-bad' }, x.why)))))
      : h('p', { class: 'gv-hint' }, t('groove.prompt.hint')));
}

// --- Drawers: the words, and the grooves --------------------------------------------

function openWords() {
  const WORDS = [
    ['kick x...x...x..x....', 'row'], ['hat euclid 7/16 +2', 'euclid'], ['snare on 2 4', 'on'], ['hat every 2', 'every'],
    ['bass C2 . . Eb2 . G1! . .', 'notes'], ['hat shift +1', 'shift'], ['hat swing 62', 'trackSwing'], ['hat vol 70', 'vol'],
    ['hat mute', 'mute'], ['hat clear', 'clear'], ['tempo 92', 'tempo'], ['swing 58', 'swing'], ['steps 32', 'steps'], ['key Eb minor', 'key'],
    ['add shaker', 'add'], ['remove hat2', 'remove'], ['pattern B', 'pattern'], ['copy A B', 'copy'], ['song A A B A', 'song'], ['fill', 'fill'],
  ];
  const text = h('textarea', { class: 'textarea w-full gv-code', rows: 9, spellcheck: false, 'aria-label': t('groove.words.asText') });
  text.value = write(G(), state.slot);
  const d = Drawer({
    title: t('groove.words.title'), sub: t('groove.words.sub'), wide: true,
    body: h('div', { class: 'gv-words' },
      h('h3', {}, t('groove.words.kits')),
      h('div', { class: 'gv-kits' }, kitNames().map((k) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { runText(`kit ${k}`); d.close(); } }, k))),
      h('h3', {}, t('groove.words.lines')),
      h('dl', { class: 'gv-dl' }, WORDS.flatMap(([line, key]) => [h('dt', {}, h('code', {}, line)), h('dd', {}, t(`groove.words.${key}`))])),
      h('h3', {}, t('groove.words.keys')),
      h('p', { class: 'gv-hint' }, t('groove.words.keys.text')),
      h('h3', {}, t('groove.words.asText')),
      h('p', { class: 'gv-hint' }, t('groove.words.asText.sub', { slot: state.slot })),
      text),
    actions: [h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { const out = runText(text.value); if (!out.errors.length) d.close(); else toast(complain(out.errors[0]), 'warn'); } }, t('groove.words.run'))],
  });
}

function openGrooves() {
  const open = (id) => { engine.stop(); doc.open = id; state.slot = 'A'; state.songAt = -1; state.undo = []; engine.setSong(false); save(); draw(); };
  const body = () => h('div', { class: 'gv-grooves' },
    h('ul', {}, doc.order.map((id) => {
      const g = doc.grooves[id];
      return h('li', { class: id === doc.open ? 'on' : '' },
        h('button', { type: 'button', class: 'gv-groove-open', 'aria-current': id === doc.open ? 'true' : null, onclick: () => { open(id); d.close(); } },
          h('strong', {}, g.name || t('groove.untitled')), h('small', {}, t('groove.grooves.meta', { bpm: g.bpm, n: g.tracks.length }))),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: async () => {
          const name = await uiPrompt(t('groove.grooves.name'), g.name, { ok: t('groove.grooves.rename') });
          if (name == null) return;
          g.name = String(name).trim().slice(0, 60); save(); drawHead(); d.setBody(body());
        } }, t('groove.grooves.rename')),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => {
          const copy = structuredClone(g);
          copy.id = blankGroove().id; copy.name = t('groove.grooves.copyOf', { name: g.name || t('groove.untitled') });
          doc.grooves[copy.id] = copy; doc.order.splice(doc.order.indexOf(id) + 1, 0, copy.id);
          save(); d.setBody(body());
        } }, t('groove.grooves.duplicate')),
        doc.order.length > 1 && h('button', { type: 'button', class: 'btn btn-xs gv-del', onclick: async () => {
          if (!(await uiConfirm(t('groove.grooves.delete.sure', { name: g.name || t('groove.untitled') }), { ok: t('groove.grooves.delete'), danger: true }))) return;
          delete doc.grooves[id]; doc.order = doc.order.filter((x) => x !== id);
          if (doc.open === id) open(doc.order[0]); else save();
          d.setBody(body());
        } }, t('groove.grooves.delete')));
    })));
  const d = Drawer({
    title: t('groove.grooves'), sub: t('groove.grooves.sub'),
    body: body(),
    actions: [h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      const name = await uiPrompt(t('groove.grooves.name'), '', { ok: t('groove.grooves.new'), required: false });
      if (name == null) return;
      const g = blankGroove(String(name).trim().slice(0, 60));
      for (const v of ['kick', 'snare', 'hat']) addTrack(g, v);
      doc.grooves[g.id] = g; doc.order.unshift(g.id);
      open(g.id); d.close();
    } }, icon('plus', 15), t('groove.grooves.new'))],
  });
}

// The space bar starts and stops, except where it types or sets a step.
window.addEventListener('keydown', (e) => {
  const el = /** @type {HTMLElement} */ (e.target);
  const typing = el.closest?.('input, textarea, select, dialog, [contenteditable]');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); return; }
  if (e.key !== ' ' || typing || el.closest?.('.gv-step')) return;
  if (el.closest?.('button, a')) return;
  e.preventDefault();
  toggle();
});

draw();
