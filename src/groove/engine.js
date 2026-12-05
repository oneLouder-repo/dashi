/**
 * Groove's Web Audio engine (stage 1). Everything is synthesised in the browser:
 * no samples, no network. It follows the Rhizome Lab player's way of keeping time
 * (rhizome/labPlayer.js): a look-ahead scheduler on the audio clock.
 *
 *   const e = createEngine({ groove: () => groove, slot: () => 'A', onStep, onSlot })
 *   e.start(); e.stop(); e.audition('kick'); e.setSong(true)
 *
 * `groove()` and `slot()` are read at every step, so edits are heard on the next one.
 * In song mode the engine walks groove.song and tells the page each new pattern (onSlot).
 */
import { eventsAt, stepTime, patternSeconds, stepsPerBeat, voiceById } from './model.js';

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** @param {{ groove: () => any, slot: () => string, onStep?: (step: number) => void, onSlot?: (slot: string, at: number) => void }} opts */
export function createEngine({ groove, slot, onStep = (_s) => {}, onSlot = (_slot, _at) => {} }) {
  const AC = window.AudioContext || window['webkitAudioContext'];
  /** @type {AudioContext | null} */
  let ctx = null;
  let out, echo, send, noise;
  let openHat = null;

  // Built on the first sound, since a browser only lets audio start from a click or a key.
  const boot = () => {
    if (ctx) return ctx;
    ctx = new AC();
    out = ctx.createGain(); out.gain.value = 0.85;
    // A gentle limiter so busy moments don't clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
    out.connect(comp).connect(ctx.destination);
    // Dub echo: three steps long, fed back through a darkening filter.
    echo = ctx.createDelay(2);
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const dark = ctx.createBiquadFilter(); dark.type = 'lowpass'; dark.frequency.value = 2200;
    echo.connect(dark).connect(fb).connect(echo);
    dark.connect(out);
    send = ctx.createGain(); send.gain.value = 0; send.connect(echo);
    const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    noise = b;
    return ctx;
  };

  const env = (g, t, attack, peak, decay) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  /** A voice's output: straight to the mix, with a share to the echo. */
  const strip = (wet = 0) => {
    const g = ctx.createGain();
    g.connect(out);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w).connect(send); }
    return g;
  };
  const hiss = (t, dest, { type, freq, q = 1, peak, decay, attack = 0.002 }) => {
    const n = ctx.createBufferSource(); n.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); n.connect(f).connect(g).connect(dest);
    env(g, t, attack, peak, decay); n.start(t, Math.random() * 0.8); n.stop(t + attack + decay + 0.05);
    return g;
  };
  const tone = (t, dest, { type = 'sine', from, to = from, glide = 0.1, peak, decay, attack = 0.003 }) => {
    const o = ctx.createOscillator(); o.type = /** @type {OscillatorType} */ (type);
    const g = ctx.createGain(); o.connect(g).connect(dest);
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + glide);
    env(g, t, attack, peak, decay); o.start(t); o.stop(t + attack + decay + 0.05);
  };

  /** One sound per voice in the tray: (time, level 0..1, accent?, midi note, seconds a step lasts). */
  const VOICE = {
    kick: (t, v, acc) => {
      const d = strip();
      tone(t, d, { from: acc ? 165 : 140, to: 44, glide: 0.16, peak: v * 0.95, decay: acc ? 0.42 : 0.32 });
      tone(t, d, { type: 'triangle', from: 900, to: 120, glide: 0.02, peak: v * 0.25, decay: 0.03 });
    },
    snare: (t, v) => {
      const d = strip(0.25);
      hiss(t, d, { type: 'bandpass', freq: 2100, q: 0.6, peak: v * 0.55, decay: 0.17 });
      tone(t, d, { type: 'triangle', from: 240, to: 170, glide: 0.06, peak: v * 0.4, decay: 0.09 });
    },
    clap: (t, v) => {
      const d = strip(0.35);
      for (const off of [0, 0.011, 0.023]) hiss(t + off, d, { type: 'bandpass', freq: 1300, q: 1.1, peak: v * 0.4, decay: 0.02 });
      hiss(t + 0.032, d, { type: 'bandpass', freq: 1300, q: 0.9, peak: v * 0.45, decay: 0.16 });
    },
    rim: (t, v) => {
      const d = strip(0.4);
      tone(t, d, { type: 'square', from: 1720, peak: v * 0.2, decay: 0.022, attack: 0.001 });
      tone(t, d, { type: 'triangle', from: 480, peak: v * 0.3, decay: 0.03, attack: 0.001 });
    },
    hat: (t, v) => {
      // A closed hat chokes the open one, as on a real kit.
      if (openHat) { try { openHat.gain.cancelScheduledValues(t); openHat.gain.setTargetAtTime(0.0001, t, 0.006); } catch { /* already over */ } openHat = null; }
      hiss(t, strip(), { type: 'highpass', freq: 7600, peak: v * 0.2, decay: 0.045 });
    },
    ohat: (t, v) => { openHat = hiss(t, strip(0.15), { type: 'highpass', freq: 6800, peak: v * 0.2, decay: 0.34 }); },
    tom: (t, v, acc) => tone(t, strip(0.2), { from: acc ? 210 : 170, to: 92, glide: 0.2, peak: v * 0.6, decay: 0.3 }),
    shaker: (t, v) => hiss(t, strip(), { type: 'bandpass', freq: 5200, q: 1.4, peak: v * 0.16, decay: 0.07, attack: 0.012 }),
    bell: (t, v) => {
      // Two detuned squares through a band: the old drum machine cowbell, close to an iron bell.
      const d = strip(0.3);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2640; f.Q.value = 1.2; f.connect(d);
      tone(t, f, { type: 'square', from: 540, peak: v * 0.4, decay: 0.22, attack: 0.001 });
      tone(t, f, { type: 'square', from: 800, peak: v * 0.4, decay: 0.22, attack: 0.001 });
    },
    bass: (t, v, acc, midi, stepDur) => {
      const d = strip();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
      f.frequency.setValueAtTime(acc ? 900 : 520, t); f.frequency.exponentialRampToValueAtTime(140, t + 0.22);
      const g = ctx.createGain(); f.connect(g).connect(d);
      const len = Math.max(0.12, stepDur * 1.6);
      for (const type of /** @type {OscillatorType[]} */ (['sawtooth', 'sine'])) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(midi); o.connect(f); o.start(t); o.stop(t + len + 0.06); }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v * 0.5, t + 0.012); g.gain.setValueAtTime(v * 0.5, t + len * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    },
    keys: (t, v, acc, midi) => {
      // A soft electric piano: a sine with a quiet detuned triangle above it.
      const d = strip(0.45);
      const g = ctx.createGain(); g.connect(d);
      for (const [type, mul, lvl] of /** @type {[OscillatorType, number, number][]} */ ([['sine', 1, 1], ['triangle', 2.001, 0.2]])) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(midi) * mul;
        const l = ctx.createGain(); l.gain.value = lvl; o.connect(l).connect(g); o.start(t); o.stop(t + 1.1);
      }
      env(g, t, 0.008, v * 0.3, acc ? 1 : 0.8);
    },
  };

  const play = (voice, t, level, accent, note, stepDur) => { const v = voiceById(voice); VOICE[voice]?.(t, level, accent, note ?? v?.note ?? 60, stepDur); };

  let playing = false, song = false, timer = null;
  let step = 0, origin = 0, songAt = 0, now = 'A', timing = '';
  const visual = [];

  const schedule = () => {
    const g = groove();
    const stepDur = 60 / g.bpm / stepsPerBeat(g.steps);
    // A new tempo or length keeps the step it is on and carries on from now, with no jump.
    const key = `${g.bpm}/${g.steps}`;
    if (key !== timing) { timing = key; if (step >= g.steps) step = 0; origin = ctx.currentTime + 0.03 - stepTime(step, g); }
    while (true) {
      if (step >= g.steps) {
        // The pattern's end: the next one starts exactly where this one stops.
        origin += patternSeconds(g);
        step = 0;
        if (song && g.song.length) { songAt = (songAt + 1) % g.song.length; now = g.song[songAt]; visual.push({ slot: now, at: songAt, t: origin }); }
      }
      if (!song || !g.song.length) now = slot();
      const t = origin + stepTime(step, g);
      if (t > ctx.currentTime + 0.12) break;
      // A step that fell behind (a tab asleep, a tempo change) is skipped, not played late in a burst.
      if (t >= ctx.currentTime - 0.03) {
        echo.delayTime.setTargetAtTime(Math.min(1.9, stepDur * 3), t, 0.05);
        send.gain.setTargetAtTime(g.echo ?? 0, t, 0.05);
        for (const ev of eventsAt(g, now, step)) play(ev.track.voice, Math.max(ctx.currentTime, t + ev.late), ev.level, ev.accent, ev.note, stepDur);
        visual.push({ s: step, t });
      }
      step++;
    }
    while (visual.length && visual[0].t <= ctx.currentTime) { const v = visual.shift(); if (v.slot) onSlot(v.slot, v.at); else onStep(v.s); }
  };

  return {
    get playing() { return playing; },
    get song() { return song; },
    async start() {
      if (playing) return;
      boot();
      await ctx.resume();
      const g = groove();
      playing = true; step = 0; songAt = 0; origin = ctx.currentTime + 0.06; visual.length = 0; timing = `${g.bpm}/${g.steps}`;
      if (song && g.song.length) { now = g.song[0]; onSlot(now, 0); }
      timer = setInterval(schedule, 25);
      schedule();
    },
    stop() {
      playing = false; clearInterval(timer); timer = null; visual.length = 0;
      onStep(-1);
    },
    /** Play the song chain (true) or loop the open pattern (false). */
    setSong(on) { song = !!on; },
    /** Hear one sound now: a tray chip, a step just set. */
    async audition(voice, note = null, level = 0.8) {
      boot();
      await ctx.resume();
      send.gain.setTargetAtTime(groove().echo ?? 0, ctx.currentTime, 0.02);
      play(voice, ctx.currentTime + 0.01, level, false, note, 60 / groove().bpm / 4);
    },
    close() { this.stop(); ctx?.close(); ctx = null; },
  };
}
