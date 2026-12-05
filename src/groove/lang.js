/**
 * Groove's pattern language (stage 1): one instruction a line, typed at the prompt.
 * Pure, like model.js. In stage 2 the AI writes these same lines, so whatever it
 * does can be read, edited and kept.
 *
 *   kick  x...x...x..x....     x hit, X accent, o ghost, . rest (a short row repeats to fill)
 *   hat   euclid 7/16 +2       7 hits spread over 16 steps, turned 2 steps later
 *   snare on 2 4               on beats 2 and 4
 *   hat   every 2              every second step (every 4 from 3: from step 3)
 *   bass  C2 . . Eb2 . G1 . .  a note or a rest per step
 *   hat   shift +1             turn a row one step later
 *   hat   swing 62             a track's own lean (swing off: back to the groove's)
 *   hat   vol 70 | mute | unmute | clear
 *   tempo 92 · swing 58 · steps 32 · key C minor
 *   add shaker · remove hat2 · pattern B · copy A B · song A A B A
 *   kit boom-bap               a starting kit and groove (KITS below)
 *   fill                       a busier last beat
 *
 *   run(groove, slot, text) → { groove, slot, done: [{ code, ...vars }], errors: [{ line, code, ...vars }] }
 *
 * run() never changes what it is given; done and errors carry codes the page words (groove.say.*, groove.err.*).
 */
import {
  REST, GHOST, HIT, ACCENT, SLOTS, STEP_COUNTS, BPM, SWING, MAX_SONG, SCALES, VOICES,
  voiceById, isMelodic, parseNote, noteName, clamp, euclid, rotate, tile, rowOf, addTrack, removeTrack, setSteps, copyPattern, stepsPerBeat,
} from './model.js';

const STEP_CHARS = { x: HIT, X: ACCENT, o: GHOST, '.': REST, '-': REST, _: REST };
const isStepText = (words) => words.length > 0 && words.every((w) => /^[xXo.\-_|]+$/.test(w));
const stepsFrom = (words) => [...words.join('').replaceAll('|', '')].map((c) => STEP_CHARS[c]);

/** A track by its id (hat2), or the first track of a voice (hat). */
const findTrack = (groove, word) => groove.tracks.find((t) => t.id === word) ?? groove.tracks.find((t) => t.voice === word) ?? null;

const ROOTS = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };
const int = (w) => (/^[+-]?\d+$/.test(w ?? '') ? Number(w) : null);

/** Starting kits, written in the language itself. */
export const KITS = {
  'four-on-the-floor': `tempo 122
swing 52
steps 16
kick x...x...x...x...
clap ....x.......x...
hat ..x...x...x...x.
ohat ......x.......x.
bass C2 . . C2 . . Eb2 . C2 . . C2 . G1 . .`,
  'boom-bap': `tempo 90
swing 60
steps 16
kick X......x..x.....
snare ....X.......X...
hat x.xox.x.x.xox.x.
rim .......o.....o..
bass C2 . . . . . . C2 . . Eb2 . . . . .`,
  'trip-hop': `tempo 78
swing 56
steps 32
kick X.........x.....x......x..x.....
snare ....X.......X.......X.......X..o
hat x.x.x.xox.x.x.x.x.x.x.xox.x.x.xo
shaker ..o...o...o...o...o...o...o...o.
bass C2 . . . . . . . . . Bb1 . . . . . C2 . . . . . . . Eb2 . . . G1 . . .`,
  electro: `tempo 126
swing 50
steps 16
kick X.....x...x..x..
snare ....X.......X...
hat x.x.x.x.x.x.x.x.
bell ..x.....x.x.....
tom ..............xx
bass C2 C2 . C3 . C2 . . C2 . C3 . . Bb1 . .`,
  'half-time': `tempo 140
swing 50
steps 16
kick X.........x.....
snare ........X.......
hat x.x.x.xxx.x.x.x.
ohat ..............x.
bass C2 . . . . . . . . . Eb2 . . . . .`,
  'log-drum': `tempo 112
swing 54
steps 16
kick x...x...x...x...
shaker x.xxx.xxx.xxx.xx
rim ..x..x....x..x..
clap ....x.......x...
bass C2 . . C2 . . . Eb2 . . C2 . . G1 . Bb1`,
  'bell-12-8': `tempo 108
steps 12
bell X.x.xx.x.x.x
kick x.....x.....
shaker x.xx.xx.xx.x
tom ....o.....o.
bass C2 . . . . . G1 . . Bb1 . .`,
};
const KIT_ALIASES = { house: 'four-on-the-floor', '4floor': 'four-on-the-floor', boombap: 'boom-bap', triphop: 'trip-hop', halftime: 'half-time', amapiano: 'log-drum', afrobeat: 'bell-12-8', '12/8': 'bell-12-8' };
export const kitNames = () => Object.keys(KITS);

/** Run lines of the language over a groove. Returns a changed copy; the groove given is untouched. */
export function run(groove, slot, text) {
  const g = structuredClone(groove);
  const state = { slot: SLOTS.includes(slot) ? slot : 'A' };
  const done = [];
  const errors = [];
  const lines = String(text ?? '').split(/[\n;]/).map((l) => l.replace(/(^|\s)(#|\/\/).*$/, '').trim()).filter(Boolean);
  lines.forEach((line, i) => {
    try { one(g, state, line, done, 0); } catch (e) {
      if (!e?.code) throw e;
      errors.push({ line: i + 1, text: line, ...e });
    }
  });
  return { groove: g, slot: state.slot, done, errors };
}

const fail = (code, vars = {}) => { throw { code, ...vars }; };

function one(g, state, line, done, depth) {
  const words = line.split(/\s+/);
  const head = words[0].toLowerCase();
  const rest = words.slice(1);
  const n = int(rest[0]);

  if (head === 'tempo' || head === 'bpm') {
    if (n == null) fail('number', { what: head });
    g.bpm = clamp(n, BPM.min, BPM.max);
    return done.push({ code: 'tempo', n: g.bpm });
  }
  if (head === 'swing') {
    if (n == null) fail('number', { what: head });
    g.swing = clamp(n, SWING.min, SWING.max);
    return done.push({ code: 'swing', n: g.swing });
  }
  if (head === 'steps') {
    if (!STEP_COUNTS.includes(n)) fail('steps', { options: STEP_COUNTS.join(', ') });
    setSteps(g, n);
    return done.push({ code: 'steps', n });
  }
  if (head === 'key') {
    const root = ROOTS[(rest[0] ?? '').toLowerCase()];
    if (root == null) fail('key', { word: rest[0] ?? '' });
    g.root = root;
    const scale = rest.slice(1).join('-').toLowerCase();
    if (scale) {
      const s = SCALES.find((x) => x.id === scale || x.id === `${scale}-pent`);
      if (!s) fail('scale', { word: scale, options: SCALES.map((x) => x.id).join(', ') });
      g.scale = SCALES.find((x) => x.id === scale)?.id ?? s.id;
    }
    return done.push({ code: 'key', key: rest[0], scale: g.scale });
  }
  if (head === 'pattern') {
    const s = (rest[0] ?? '').toUpperCase();
    if (!SLOTS.includes(s)) fail('slot', { word: rest[0] ?? '' });
    state.slot = s;
    return done.push({ code: 'pattern', slot: s });
  }
  if (head === 'copy') {
    const [from, to] = [(rest[0] ?? '').toUpperCase(), (rest[1] ?? '').toUpperCase()];
    if (!copyPattern(g, from, to)) fail('copy');
    return done.push({ code: 'copy', from, to });
  }
  if (head === 'song') {
    const list = rest.map((w) => w.toUpperCase());
    if (rest[0]?.toLowerCase() === 'clear') { g.song = []; return done.push({ code: 'songClear' }); }
    if (!list.length || list.some((s) => !SLOTS.includes(s))) fail('song');
    g.song = list.slice(0, MAX_SONG);
    return done.push({ code: 'song', n: g.song.length });
  }
  if (head === 'add') {
    const voice = (rest[0] ?? '').toLowerCase();
    if (!voiceById(voice)) fail('voice', { word: rest[0] ?? '', options: VOICES.map((v) => v.id).join(', ') });
    const t = addTrack(g, voice);
    if (!t) fail('full');
    return done.push({ code: 'add', track: t.id });
  }
  if (head === 'remove') {
    const t = findTrack(g, (rest[0] ?? '').toLowerCase());
    if (!t) fail('track', { word: rest[0] ?? '' });
    removeTrack(g, t.id);
    return done.push({ code: 'remove', track: t.id });
  }
  if (head === 'kit') {
    const name = rest.join('-').toLowerCase();
    const kit = KITS[name] ?? KITS[KIT_ALIASES[name]];
    if (!kit || depth) fail('kit', { word: rest.join(' '), options: kitNames().join(', ') });
    // A kit replaces the open pattern: its rows are cleared, then the kit's lines run.
    for (const t of g.tracks) { const row = rowOf(g, state.slot, t.id); row.s.fill(REST); row.n.fill(null); }
    for (const l of kit.split('\n')) one(g, state, l, [], depth + 1);
    return done.push({ code: 'kit', name: KITS[name] ? name : KIT_ALIASES[name] });
  }
  if (head === 'fill') return done.push(fill(g, state.slot));
  if (head === 'clear' && !rest.length) {
    for (const t of g.tracks) { const row = rowOf(g, state.slot, t.id); row.s.fill(REST); row.n.fill(null); }
    return done.push({ code: 'clearAll', slot: state.slot });
  }
  // "shift hat +1" reads as well as "hat shift +1".
  if (head === 'shift' && rest.length === 2) return one(g, state, `${rest[0]} shift ${rest[1]}`, done, depth);

  // Everything else starts with a track; a voice not on the rack yet joins it.
  let track = findTrack(g, head);
  if (!track) {
    if (!voiceById(head)) fail('unknown', { word: words[0] });
    track = addTrack(g, head);
    if (!track) fail('full');
  }
  const row = rowOf(g, state.slot, track.id);
  const verb = (rest[0] ?? '').toLowerCase();
  const melodic = isMelodic(track.voice);
  const voice = voiceById(track.voice);
  const setRow = (s) => { row.s = s; if (melodic) row.n = row.n.map((v, i) => (s[i] ? v ?? voice.note : v)); };

  if (!rest.length) fail('nothing', { track: track.id });
  if (isStepText(rest)) {
    setRow(tile(stepsFrom(rest), g.steps));
    return done.push({ code: 'row', track: track.id, n: row.s.filter(Boolean).length });
  }
  if (verb === 'euclid') {
    const m = /^(\d+)\/(\d+)$/.exec(rest[1] ?? '');
    const k = m ? Number(m[1]) : int(rest[1]);
    const over = m ? Number(m[2]) : int(rest[2]) ?? g.steps;
    const turn = int(rest[m ? 2 : 3]) ?? 0;
    if (k == null || !over) fail('euclid');
    setRow(tile(euclid(k, over, turn), g.steps));
    return done.push({ code: 'row', track: track.id, n: row.s.filter(Boolean).length });
  }
  if (verb === 'on') {
    const beats = rest.slice(1).map(int);
    const per = stepsPerBeat(g.steps);
    if (!beats.length || beats.some((b) => b == null || b < 1 || (b - 1) * per >= g.steps)) fail('beats', { n: g.steps / per });
    // The beats are counted in a bar; a 32-step pattern is two bars, so they repeat.
    const bar = per * 4;
    const s = Array(g.steps).fill(REST);
    for (const b of beats) for (let at = (b - 1) * per; at < g.steps; at += bar) s[at] = HIT;
    setRow(s);
    return done.push({ code: 'row', track: track.id, n: s.filter(Boolean).length });
  }
  if (verb === 'every') {
    const gap = int(rest[1]);
    const from = rest[2]?.toLowerCase() === 'from' ? int(rest[3]) : 1;
    if (!gap || gap < 1 || !from || from < 1 || from > g.steps) fail('every');
    setRow(Array.from({ length: g.steps }, (_, i) => (i >= from - 1 && (i - (from - 1)) % gap === 0 ? HIT : REST)));
    return done.push({ code: 'row', track: track.id, n: row.s.filter(Boolean).length });
  }
  if (verb === 'shift') {
    const by = int(rest[1]);
    if (by == null) fail('number', { what: 'shift' });
    row.s = rotate(row.s, by);
    row.n = rotate(row.n, by);
    return done.push({ code: 'shift', track: track.id, n: by });
  }
  if (verb === 'swing') {
    if (rest[1]?.toLowerCase() === 'off') { track.swing = null; return done.push({ code: 'trackSwingOff', track: track.id }); }
    const v = int(rest[1]);
    if (v == null) fail('number', { what: 'swing' });
    track.swing = clamp(v, SWING.min, SWING.max);
    return done.push({ code: 'trackSwing', track: track.id, n: track.swing });
  }
  if (verb === 'vol') {
    const v = int(rest[1]);
    if (v == null) fail('number', { what: 'vol' });
    track.vol = clamp(v, 0, 100) / 100;
    return done.push({ code: 'vol', track: track.id, n: Math.round(track.vol * 100) });
  }
  if (verb === 'mute' || verb === 'unmute') {
    track.mute = verb === 'mute';
    return done.push({ code: verb, track: track.id });
  }
  if (verb === 'clear') {
    row.s.fill(REST); row.n.fill(null);
    return done.push({ code: 'clear', track: track.id });
  }
  if (melodic) {
    // A note or a rest per step. A capital after the note name is an accent: "C2!" plays it loud.
    const cells = rest.map((w) => {
      if (/^[.\-_]$/.test(w)) return { s: REST, n: null };
      const loud = w.endsWith('!');
      const midi = parseNote(loud ? w.slice(0, -1) : w);
      if (midi == null) fail('note', { word: w });
      return { s: loud ? ACCENT : HIT, n: midi };
    });
    const tiled = Array.from({ length: g.steps }, (_, i) => cells[i % cells.length]);
    row.s = tiled.map((c) => c.s);
    row.n = tiled.map((c) => c.n);
    return done.push({ code: 'notes', track: track.id, n: row.s.filter(Boolean).length });
  }
  fail('verb', { word: rest[0], track: track.id });
}

/** A busier last beat: the snare (or the first drum) rolls up to an accent, and the hat doubles. */
function fill(g, slot) {
  const per = stepsPerBeat(g.steps);
  const from = g.steps - per;
  const drum = findTrack(g, 'snare') ?? findTrack(g, 'tom') ?? g.tracks.find((t) => !isMelodic(t.voice)) ?? addTrack(g, 'snare');
  if (!drum) fail('full');
  const row = rowOf(g, slot, drum.id);
  const roll = per === 4 ? [GHOST, GHOST, HIT, ACCENT] : [GHOST, HIT, ACCENT];
  roll.forEach((v, i) => { row.s[from + i] = Math.max(row.s[from + i], v); });
  const hat = findTrack(g, 'hat');
  if (hat && hat.id !== drum.id) { const h = rowOf(g, slot, hat.id); for (let i = from; i < g.steps; i++) h.s[i] ||= GHOST; }
  return { code: 'fill', track: drum.id };
}

/** A pattern written back out as lines of the language: what `run` would need to rebuild it. */
export function write(groove, slot) {
  const chars = ['.', 'o', 'x', 'X'];
  const lines = [`tempo ${groove.bpm}`, `swing ${groove.swing}`, `steps ${groove.steps}`];
  for (const t of groove.tracks) {
    const row = groove.patterns[slot]?.[t.id];
    if (!row) continue;
    lines.push(isMelodic(t.voice)
      ? `${t.id} ${row.s.map((v, i) => (v ? `${noteName(row.n[i] ?? voiceById(t.voice).note)}${v === ACCENT ? '!' : ''}` : '.')).join(' ')}`
      : `${t.id} ${row.s.map((v) => chars[v]).join('')}`);
  }
  return lines.join('\n');
}
