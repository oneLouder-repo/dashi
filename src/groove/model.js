/**
 * Groove (a personal experiment, stage 1): the groovebox's data and its timing.
 * Pure: no DOM, no audio, so the tests and the pattern language (lang.js) share it.
 *
 *   doc    = { v, grooves: { [id]: groove }, order: [ids], open: id }
 *   groove = { id, name, bpm, swing, steps, root, scale, echo, tracks, patterns, song, at }
 *   track  = { id, voice, vol (0..1), mute, swing (null = the groove's) }
 *   patterns[slot][trackId] = { s: [0|1|2|3 per step], n: [midi | null per step] }
 *
 * A step is 0 rest, 1 ghost, 2 hit, 3 accent. Melodic voices (bass, keys) keep a note per step in `n`.
 * `steps` is 16 or 32 (four to the beat) or 12 or 24 (three to the beat, for 12/8 feels).
 * Swing is the MPC kind: 50 is straight, 66 is a triplet shuffle; it moves every second step of a four-to-the-beat grid.
 */

export const REST = 0;
export const GHOST = 1;
export const HIT = 2;
export const ACCENT = 3;
/** How loud each kind of step plays. */
export const LEVELS = [0, 0.35, 0.78, 1];

export const SLOTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const STEP_COUNTS = [12, 16, 24, 32];
export const BPM = { min: 60, max: 180 };
export const SWING = { min: 50, max: 75 };
export const MAX_TRACKS = 12;
export const MAX_SONG = 32;

/** The sounds in the tray. `hue` is a place on Dashi's colour wheel (ui/wheel.js), `note` the pitch a melodic voice starts on. */
export const VOICES = [
  { id: 'kick', hue: 4 },
  { id: 'snare', hue: 2 },
  { id: 'clap', hue: 3 },
  { id: 'rim', hue: 1 },
  { id: 'hat', hue: 0 },
  { id: 'ohat', hue: 11 },
  { id: 'tom', hue: 10 },
  { id: 'shaker', hue: 5 },
  { id: 'bell', hue: 8 },
  { id: 'bass', hue: 7, melodic: true, note: 36 },
  { id: 'keys', hue: 9, melodic: true, note: 60 },
];
export const voiceById = (id) => VOICES.find((v) => v.id === id) ?? null;
export const isMelodic = (voice) => !!voiceById(voice)?.melodic;

export const SCALES = [
  { id: 'minor-pent', steps: [0, 3, 5, 7, 10] },
  { id: 'minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'major-pent', steps: [0, 2, 4, 7, 9] },
  { id: 'chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];
export const scaleById = (id) => SCALES.find((s) => s.id === id) ?? SCALES[0];

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 36 → "C2" (middle C, 60, is C4). */
export const noteName = (midi) => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
/** "Eb2" → 39, or null when it isn't a note. */
export function parseNote(text) {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(text).trim());
  if (!m) return null;
  const midi = LETTER[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return midi >= 12 && midi <= 108 ? midi : null;
}
/** The next note up or down that belongs to the groove's key. */
export function stepInScale(midi, dir, root = 0, scale = 'minor-pent') {
  const set = new Set(scaleById(scale).steps.map((s) => (s + root) % 12));
  let n = midi;
  for (let i = 0; i < 12; i++) {
    n += dir;
    if (set.has(((n % 12) + 12) % 12)) break;
  }
  return Math.max(12, Math.min(108, n));
}

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const stepsPerBeat = (steps) => (steps % 3 === 0 && steps % 16 !== 0 ? 3 : 4);

/** Seconds from the start of a pattern to a step, with swing. */
export function stepTime(i, { bpm, swing = 50, steps = 16 }) {
  const per = stepsPerBeat(steps);
  const dur = 60 / bpm / per;
  const late = per === 4 && i % 2 === 1 ? ((clamp(swing, SWING.min, SWING.max) - 50) / 50) * dur : 0;
  return i * dur + late;
}
export const patternSeconds = ({ bpm, steps = 16 }) => (steps / stepsPerBeat(steps)) * (60 / bpm);

/** k hits spread as evenly as they go over n steps (Bjorklund's rhythm), turned by `rotate` steps. */
export function euclid(k, n, rotate = 0) {
  n = clamp(Math.round(n), 1, 64);
  k = clamp(Math.round(k), 0, n);
  const out = [];
  for (let i = 0; i < n; i++) out.push(((i * k) % n) < k ? HIT : REST);
  const r = ((Math.round(rotate) % n) + n) % n;
  return r ? [...out.slice(n - r), ...out.slice(0, n - r)] : out;
}
/** Turn a row by `by` steps: +1 moves every hit one step later. */
export function rotate(list, by) {
  const n = list.length;
  if (!n) return [];
  const r = ((Math.round(by) % n) + n) % n;
  return r ? [...list.slice(n - r), ...list.slice(0, n - r)] : [...list];
}
/** Fill a row of `steps` by repeating a shorter one. */
export const tile = (list, steps, blank = REST) => Array.from({ length: steps }, (_, i) => (list.length ? list[i % list.length] : blank));

let seq = 0;
const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export const blankRow = (steps) => ({ s: Array(steps).fill(REST), n: Array(steps).fill(null) });
export const blankPatterns = () => Object.fromEntries(SLOTS.map((s) => [s, {}]));

/** A track's row in a pattern, made (and sized to the groove) on first touch. */
export function rowOf(groove, slot, trackId) {
  const pat = (groove.patterns[slot] ??= {});
  const row = (pat[trackId] ??= blankRow(groove.steps));
  if (row.s.length !== groove.steps) { row.s = resize(row.s, groove.steps, REST); row.n = resize(row.n ?? [], groove.steps, null); }
  row.n ??= Array(groove.steps).fill(null);
  return row;
}
const resize = (list, steps, blank) => Array.from({ length: steps }, (_, i) => list[i] ?? blank);

/** The id a new track of this voice gets: hat, hat2, hat3. */
export function nextTrackId(groove, voice) {
  const taken = new Set(groove.tracks.map((t) => t.id));
  if (!taken.has(voice)) return voice;
  for (let i = 2; i < 99; i++) if (!taken.has(`${voice}${i}`)) return `${voice}${i}`;
  return newId(voice);
}
export function addTrack(groove, voice, at = groove.tracks.length) {
  if (!voiceById(voice) || groove.tracks.length >= MAX_TRACKS) return null;
  const track = { id: nextTrackId(groove, voice), voice, vol: 0.8, mute: false, swing: null };
  groove.tracks.splice(clamp(at, 0, groove.tracks.length), 0, track);
  return track;
}
export function removeTrack(groove, trackId) {
  const i = groove.tracks.findIndex((t) => t.id === trackId);
  if (i < 0) return false;
  groove.tracks.splice(i, 1);
  for (const slot of SLOTS) delete groove.patterns[slot]?.[trackId];
  return true;
}
export function moveTrack(groove, trackId, to) {
  const i = groove.tracks.findIndex((t) => t.id === trackId);
  if (i < 0) return false;
  const [t] = groove.tracks.splice(i, 1);
  groove.tracks.splice(clamp(to, 0, groove.tracks.length), 0, t);
  return true;
}
/** Change the number of steps: every row keeps what fits and gains rests. */
export function setSteps(groove, steps) {
  if (!STEP_COUNTS.includes(steps)) return false;
  groove.steps = steps;
  for (const slot of SLOTS) for (const id of Object.keys(groove.patterns[slot] ?? {})) rowOf(groove, slot, id);
  return true;
}
export const patternIsEmpty = (groove, slot) => !Object.values(groove.patterns[slot] ?? {}).some((row) => row.s.some((v) => v));
export function copyPattern(groove, from, to) {
  if (!SLOTS.includes(from) || !SLOTS.includes(to) || from === to) return false;
  groove.patterns[to] = structuredClone(groove.patterns[from] ?? {});
  return true;
}

export function blankGroove(name = '') {
  return {
    id: newId('g'), name, bpm: 92, swing: 54, steps: 16, root: 0, scale: 'minor-pent', echo: 0.2,
    tracks: [], patterns: blankPatterns(), song: [], at: new Date().toISOString(),
  };
}
export const blankGrooveDoc = () => ({ v: 1, grooves: {}, order: [], open: null });

/** Make a saved document safe to draw: every field present and in range. */
export function migrateGroove(doc) {
  const d = doc && typeof doc === 'object' ? doc : blankGrooveDoc();
  d.v = 1;
  d.grooves = d.grooves && typeof d.grooves === 'object' ? d.grooves : {};
  for (const [id, g] of Object.entries(d.grooves)) {
    g.id = id;
    g.name = String(g.name ?? '');
    g.bpm = clamp(Number(g.bpm) || 92, BPM.min, BPM.max);
    g.swing = clamp(Number(g.swing) || 50, SWING.min, SWING.max);
    g.steps = STEP_COUNTS.includes(g.steps) ? g.steps : 16;
    g.root = clamp(Number(g.root) || 0, 0, 11);
    g.scale = scaleById(g.scale).id;
    g.echo = clamp(Number(g.echo ?? 0.2) || 0, 0, 1);
    g.tracks = (Array.isArray(g.tracks) ? g.tracks : []).filter((t) => t?.id && voiceById(t.voice)).slice(0, MAX_TRACKS)
      .map((t) => ({ id: String(t.id), voice: t.voice, vol: clamp(Number(t.vol ?? 0.8), 0, 1), mute: !!t.mute, swing: t.swing == null ? null : clamp(Number(t.swing), SWING.min, SWING.max) }));
    g.patterns = g.patterns && typeof g.patterns === 'object' ? g.patterns : {};
    const ids = new Set(g.tracks.map((t) => t.id));
    for (const slot of SLOTS) {
      const pat = (g.patterns[slot] ??= {});
      for (const tid of Object.keys(pat)) {
        if (!ids.has(tid) || !Array.isArray(pat[tid]?.s)) { delete pat[tid]; continue; }
        const row = rowOf(g, slot, tid);
        row.s = row.s.map((v) => clamp(Math.round(Number(v) || 0), REST, ACCENT));
        row.n = row.n.map((v) => (v == null ? null : clamp(Math.round(Number(v)), 12, 108)));
      }
    }
    g.song = (Array.isArray(g.song) ? g.song : []).filter((s) => SLOTS.includes(s)).slice(0, MAX_SONG);
  }
  d.order = (Array.isArray(d.order) ? d.order : []).filter((id) => d.grooves[id]);
  for (const id of Object.keys(d.grooves)) if (!d.order.includes(id)) d.order.push(id);
  d.open = d.grooves[d.open] ? d.open : d.order[0] ?? null;
  return d;
}

/** What the engine plays at one step of one pattern: [{ track, level, note, late }]. */
export function eventsAt(groove, slot, i) {
  const pat = groove.patterns[slot] ?? {};
  const out = [];
  for (const track of groove.tracks) {
    if (track.mute) continue;
    const row = pat[track.id];
    const v = row?.s?.[i] ?? REST;
    if (!v) continue;
    const voice = voiceById(track.voice);
    const own = track.swing == null ? 0 : stepTime(i, { ...groove, swing: track.swing }) - stepTime(i, groove);
    out.push({ track, level: LEVELS[v] * track.vol, accent: v === ACCENT, note: voice?.melodic ? row.n?.[i] ?? voice.note : null, late: own });
  }
  return out;
}
