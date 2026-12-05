import { h } from '../../ui/dom.js';
import { normaliseSlides, frameAt } from './format.js';
import { Face, CARD_W, CARD_H, shrinkToFit } from './face.js';

/**
 * A slideshow podcast as a video file (d, 2026-12-05), made in the browser
 * from the format we already have: the slides, timed to the audio. For
 * TikTok, YouTube, Reels and anywhere else that wants a video.
 *
 *   videoSupport()  → { fast, aac, realtime }       what this browser can do
 *   makeVideo(show, { shape, from, to, audioUrl, onProgress, signal, how })
 *        → { blob, type, ext, width, height, duration, how, audio, poster }
 *
 * Two ways, the same picture:
 *   fast      WebCodecs: each frame is drawn and encoded as H.264, the audio
 *             as AAC, wrapped as an MP4 (vendor/mp4-muxer). Faster than real
 *             time, because still slides compress to almost nothing.
 *   realtime  the fallback: the show plays on a canvas while the browser
 *             records it. Takes as long as the show; the tab stays open.
 *
 * A slide is the same phone card the player shows (face.js): it is drawn
 * once, through an SVG picture of the card, and reused for every frame it
 * is on screen. Transitions are drawn frame by frame.
 *
 * Shapes: 'upright' 9:16 (the card itself), 'square' and 'landscape' 16:9
 * (the card in the middle, over a soft, darkened copy of itself).
 */
export const SHAPES = {
  upright: { id: 'upright', width: 1080, height: 1920 },
  square: { id: 'square', width: 1080, height: 1080 },
  landscape: { id: 'landscape', width: 1920, height: 1080 },
};
export const FPS = 30;
const H264 = ['avc1.640028', 'avc1.4d0028', 'avc1.42002a'];
/** Decoded sound is held in memory: past this many seconds the fast way hands over to the real-time one. */
export const FAST_MAX_SECONDS = 45 * 60;

const has = (name) => typeof globalThis[name] !== 'undefined';
async function pickVideoCodec(width, height, bitrate) {
  if (!has('VideoEncoder')) return null;
  for (const codec of H264) {
    try { if ((await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: FPS })).supported) return codec; } catch { /* next */ }
  }
  return null;
}
async function pickAudioCodec(sampleRate, numberOfChannels) {
  if (!has('AudioEncoder')) return null;
  for (const [codec, name] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    try { if ((await AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels, bitrate: 128_000 })).supported) return { codec, name }; } catch { /* next */ }
  }
  return null;
}
const RECORD_TYPES = ['video/mp4;codecs=avc1.64002A,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const recordType = () => (has('MediaRecorder') ? RECORD_TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null : null);

/** What this browser can do: the fast way, whether its sound will be AAC, and the recording type of the fallback. */
export async function videoSupport() {
  const video = await pickVideoCodec(1080, 1920, 3_000_000);
  const audio = await pickAudioCodec(48_000, 2);
  return { fast: !!video && !!audio, aac: audio?.name === 'aac', realtime: recordType() };
}

/* ------------------------------------------------------------ a slide as a picture */

const dataUrl = async (url) => {
  if (!url || url.startsWith('data:')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => resolve(null); r.readAsDataURL(blob); });
  } catch { return null; }
};
let cssText = null;
/** The card's own styles, for the picture of it (a picture can't see the page's stylesheets). */
async function cardCss() {
  if (cssText != null) return cssText;
  const sheet = [...document.styleSheets].find((s) => /(^|\/)show\.css(\?|$)/.test(s.href ?? ''));
  try { cssText = await (await fetch(sheet?.href ?? 'show.css')).text(); } catch { cssText = ''; }
  return cssText;
}

/**
 * One slide as a bitmap of the card, k times its laid-out size. The card is
 * built off screen (so the type can be fitted as the player fits it), its
 * pictures are folded in, and the whole is drawn through an SVG.
 */
export async function slideBitmap(slide, { n = 0, total = 0, k = 1920 / CARD_H } = {}) {
  const face = slide ? Face(slide, { n, total }) : h('div', { class: 'sf sf-blank' });
  const host = h('div', { 'aria-hidden': 'true', style: `position:fixed;left:-10000px;top:0;width:${CARD_W}px;height:${CARD_H}px;pointer-events:none;contain:strict` }, face);
  document.body.append(host);
  let markup;
  try {
    if (slide) shrinkToFit(face);
    for (const el of face.querySelectorAll('.sf-bg, .sf-banner')) {
      const m = el.style.backgroundImage.match(/url\("?(.*?)"?\)/);
      const d = m && await dataUrl(m[1]);
      el.style.backgroundImage = d ? `url("${d}")` : 'none';
    }
    for (const img of face.querySelectorAll('img')) {
      const d = await dataUrl(img.currentSrc || img.src);
      if (d) { img.removeAttribute('loading'); img.setAttribute('src', d); } else img.remove();
    }
    const font = getComputedStyle(face).fontFamily;
    markup = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${CARD_W}px;height:${CARD_H}px;font-family:${font.replace(/"/g, '&quot;')}"><style>${(await cardCss()).replace(/<\/style/gi, '')} .sf{border-radius:0!important;box-shadow:none!important}</style>${new XMLSerializer().serializeToString(face)}</div>`;
  } finally { host.remove(); }
  const w = Math.round(CARD_W * k);
  const hgt = Math.round(CARD_H * k);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${CARD_W} ${CARD_H}"><foreignObject x="0" y="0" width="${CARD_W}" height="${CARD_H}">${markup}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = makeCanvas(w, hgt);
  c.getContext('2d').drawImage(img, 0, 0, w, hgt);
  return c;
}
const makeCanvas = (w, hgt) => Object.assign(document.createElement('canvas'), { width: w, height: hgt });

/** The card set into the video's shape: itself when upright, else centred over a soft dark copy. */
function frameOf(card, shape) {
  const { width, height } = shape;
  const c = makeCanvas(width, height);
  const g = c.getContext('2d');
  if (shape.id === 'upright') { g.drawImage(card, 0, 0, width, height); return c; }
  const cover = Math.max(width / card.width, height / card.height) * 1.15;
  g.filter = 'blur(48px) saturate(1.1)';
  g.drawImage(card, (width - card.width * cover) / 2, (height - card.height * cover) / 2, card.width * cover, card.height * cover);
  g.filter = 'none';
  g.fillStyle = 'rgb(10 12 18 / .45)';
  g.fillRect(0, 0, width, height);
  const fit = Math.min(width / card.width, height / card.height) * 0.94;
  const w = card.width * fit;
  const hgt = card.height * fit;
  const x = (width - w) / 2;
  const y = (height - hgt) / 2;
  g.shadowColor = 'rgb(0 0 0 / .45)';
  g.shadowBlur = 48;
  g.shadowOffsetY = 12;
  g.beginPath();
  g.roundRect(x, y, w, hgt, 28 * fit * (card.height / CARD_H));
  g.fill();
  g.shadowColor = 'transparent';
  g.save();
  g.clip();
  g.drawImage(card, x, y, w, hgt);
  g.restore();
  return c;
}

/** The player's easing for transitions: cubic-bezier(.3, .7, .2, 1), near enough. */
const ease = (p) => 1 - (1 - p) ** 3;
/** Draw what the screen shows: the slide, or the slide arriving over the one before it. */
function paint(g, shape, now, prev, type, p) {
  const { width: w, height: hgt } = shape;
  if (!now) { g.fillStyle = '#0d0f14'; g.fillRect(0, 0, w, hgt); return; }
  if (p >= 1 || type === 'cut' || !type) { g.drawImage(now, 0, 0); return; }
  const e = ease(p);
  if (prev) g.drawImage(prev, type === 'push' ? -w * e : 0, 0); else { g.fillStyle = '#0d0f14'; g.fillRect(0, 0, w, hgt); }
  g.save();
  if (type === 'fade') { g.globalAlpha = e; g.drawImage(now, 0, 0); }
  else if (type === 'slide' || type === 'push') g.drawImage(now, w * (1 - e), 0);
  else if (type === 'zoom') { const s = 0.86 + 0.14 * e; g.globalAlpha = e; g.translate(w / 2, hgt / 2); g.scale(s, s); g.drawImage(now, -w / 2, -hgt / 2); }
  else if (type === 'wipe') { g.beginPath(); g.rect(0, 0, w * e, hgt); g.clip(); g.drawImage(now, 0, 0); }
  else g.drawImage(now, 0, 0);
  g.restore();
}

/** What changes from frame to frame: which slide, and how far its transition has come (to a 60th). */
const keyOf = (f) => `${f.index}:${f.p >= 1 ? 1 : Math.round(f.p * 60)}`;

class Stopped extends Error { constructor() { super('Stopped'); this.name = 'AbortError'; } }
const check = (signal) => { if (signal?.aborted) throw new Stopped(); };

/* ------------------------------------------------------------ making the video */

/**
 * Make the video. `show` is a Show (format.js); from and to are seconds
 * into it. how: 'auto' (fast if it can, else real time), 'fast' or 'realtime'.
 * onProgress({ step: 'slides' | 'sound' | 'video' | 'recording', done: 0–1 }).
 */
export async function makeVideo(show, { shape = 'upright', from = 0, to = null, audioUrl = show.audioUrl, onProgress = /** @type {(p: { step: string, done: number }) => void} */ (() => {}), signal = null, how = 'auto' } = {}) {
  const sh = SHAPES[shape] ?? SHAPES.upright;
  const slides = normaliseSlides(show.slides ?? []);
  if (!slides.length) throw new Error('This show has no slides yet.');
  const end = Math.max(0, to ?? show.duration ?? 0) || (slides.at(-1).at + 5);
  const start = Math.max(0, Math.min(from || 0, end - 0.5));
  const duration = end - start;
  const url = await Promise.resolve(audioUrl).catch(() => null);

  // Every slide on screen in this stretch, drawn once.
  const first = Math.max(0, frameAt(slides, start).index - 1);
  const last = Math.max(first, frameAt(slides, end).index);
  const frames = new Map();
  for (let i = first; i <= last; i++) {
    check(signal);
    frames.set(i, frameOf(await slideBitmap(slides[i], { n: i + 1, total: slides.length, k: Math.min(sh.height, 1920) / CARD_H }), sh));
    onProgress({ step: 'slides', done: (i - first + 1) / (last - first + 1) });
  }
  let poster = null;
  try { poster = (frames.get(Math.max(first, frameAt(slides, start).index)) ?? frames.get(first)).toDataURL('image/jpeg', 0.82); } catch { /* a picture from elsewhere the browser won't let us read back */ }
  const draw = (g, tt) => {
    const f = frameAt(slides, tt);
    paint(g, sh, frames.get(f.index) ?? null, frames.get(f.index - 1) ?? null, f.slide?.transition?.type, f.p);
    return f;
  };
  const meta = { width: sh.width, height: sh.height, duration, poster, shape: sh.id };

  const support = how === 'realtime' ? { fast: false } : await videoSupport();
  if (how !== 'realtime' && support.fast && duration <= FAST_MAX_SECONDS) {
    try { return { ...meta, ...(await fast({ sh, start, duration, url, draw, slides, onProgress, signal })) }; } catch (err) {
      if (err.name === 'AbortError' || how === 'fast') throw err;
      console.warn('Fast video export failed, recording instead:', err.message);
    }
  } else if (how === 'fast') throw new Error('This browser can’t make the video the fast way.');
  return { ...meta, ...(await realtime({ sh, start, duration, url, draw, onProgress, signal })) };
}

/** The fast way: encode every frame and the sound, and wrap them as an MP4. */
async function fast({ sh, start, duration, url, draw, slides, onProgress, signal }) {
  const { Muxer, ArrayBufferTarget } = await import('../../../vendor/mp4-muxer/mp4-muxer.mjs');
  const bitrate = sh.width * sh.height >= 1920 * 1080 ? 3_000_000 : 2_000_000;
  const codec = await pickVideoCodec(sh.width, sh.height, bitrate);
  if (!codec) throw new Error('No H.264 encoder here');

  // The sound, decoded whole and cut to the stretch asked for.
  let pcm = null;
  if (url) {
    onProgress({ step: 'sound', done: 0 });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The audio couldn’t be read (${res.status})`);
    const bytes = await res.arrayBuffer();
    check(signal);
    const Ctx = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
    const buf = await new Ctx(2, 1, 48_000).decodeAudioData(bytes);
    const a = Math.min(buf.length, Math.round(start * buf.sampleRate));
    const b = Math.min(buf.length, Math.round((start + duration) * buf.sampleRate));
    const channels = Math.min(2, buf.numberOfChannels);
    pcm = { sampleRate: buf.sampleRate, channels, length: b - a, data: Array.from({ length: channels }, (_, ch) => buf.getChannelData(ch).subarray(a, b)) };
    onProgress({ step: 'sound', done: 1 });
  }
  const audioCodec = pcm ? await pickAudioCodec(pcm.sampleRate, pcm.channels) : null;
  if (pcm && !audioCodec) throw new Error('No audio encoder here');

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: sh.width, height: sh.height, frameRate: FPS },
    ...(pcm && { audio: { codec: audioCodec.name, numberOfChannels: pcm.channels, sampleRate: pcm.sampleRate } }),
  });
  let failed = null;
  const fail = (e) => { failed ??= e; };

  const venc = new VideoEncoder({ output: (chunk, m) => muxer.addVideoChunk(chunk, m), error: fail });
  venc.configure({ codec, width: sh.width, height: sh.height, bitrate, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } });
  const canvas = makeCanvas(sh.width, sh.height);
  const g = canvas.getContext('2d', { alpha: false });
  const total = Math.max(1, Math.round(duration * FPS));
  let shown = null;
  for (let i = 0; i < total; i++) {
    if (failed) throw failed;
    if (i % 30 === 0) { check(signal); onProgress({ step: 'video', done: i / total }); }
    const tt = start + i / FPS;
    const key = keyOf(frameAt(slides, tt));
    if (key !== shown) { draw(g, tt); shown = key; }
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(frame, { keyFrame: i % (FPS * 5) === 0 });
    frame.close();
    // Let the encoder catch up, and the page breathe.
    if (venc.encodeQueueSize > 12) await new Promise((r) => { venc.addEventListener('dequeue', r, { once: true }); setTimeout(r, 250); });
    else if (i % 120 === 0) await new Promise((r) => { setTimeout(r, 0); });
  }
  await venc.flush();
  venc.close();

  if (pcm) {
    const aenc = new AudioEncoder({ output: (chunk, m) => muxer.addAudioChunk(chunk, m), error: fail });
    aenc.configure({ codec: audioCodec.codec, sampleRate: pcm.sampleRate, numberOfChannels: pcm.channels, bitrate: 128_000 });
    const STEP = 4800;
    for (let at = 0; at < pcm.length; at += STEP) {
      if (failed) throw failed;
      const n = Math.min(STEP, pcm.length - at);
      const plane = new Float32Array(n * pcm.channels);
      for (let ch = 0; ch < pcm.channels; ch++) plane.set(pcm.data[ch].subarray(at, at + n), ch * n);
      const data = new AudioData({ format: 'f32-planar', sampleRate: pcm.sampleRate, numberOfFrames: n, numberOfChannels: pcm.channels, timestamp: Math.round((at / pcm.sampleRate) * 1e6), data: plane });
      aenc.encode(data);
      data.close();
      if (aenc.encodeQueueSize > 40) { check(signal); await new Promise((r) => { aenc.addEventListener('dequeue', r, { once: true }); setTimeout(r, 250); }); }
    }
    await aenc.flush();
    aenc.close();
  }
  if (failed) throw failed;
  muxer.finalize();
  onProgress({ step: 'video', done: 1 });
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), type: 'video/mp4', ext: 'mp4', how: 'fast', audio: pcm ? audioCodec.name : null };
}

/** The fallback: play the show on a canvas and record it, in real time. */
async function realtime({ sh, start, duration, url, draw, onProgress, signal }) {
  const type = recordType();
  if (!type) throw new Error('This browser can’t make a video. Try a recent Chrome, Edge, Firefox or Safari.');
  const canvas = makeCanvas(sh.width, sh.height);
  const g = canvas.getContext('2d', { alpha: false });
  draw(g, start);
  const stream = canvas.captureStream(FPS);
  let audio = null;
  let ctx = null;
  if (url) {
    audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = url;
    await new Promise((resolve, reject) => { audio.addEventListener('loadedmetadata', resolve, { once: true }); audio.addEventListener('error', () => reject(new Error('The audio couldn’t be played')), { once: true }); });
    audio.currentTime = start;
    ctx = new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    const out = ctx.createMediaStreamDestination();
    ctx.createMediaElementSource(audio).connect(out);
    for (const track of out.stream.getAudioTracks()) stream.addTrack(track);
  }
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 128_000 });
  const parts = [];
  rec.addEventListener('dataavailable', (e) => { if (e.data.size) parts.push(e.data); });
  const stopped = new Promise((resolve) => { rec.addEventListener('stop', resolve, { once: true }); });
  const began = performance.now();
  rec.start(1000);
  if (audio) await audio.play();
  try {
    await new Promise((resolve, reject) => {
      // A timer, not animation frames: those stop when the tab is behind another.
      const tick = setInterval(() => {
        const tt = audio ? audio.currentTime : start + (performance.now() - began) / 1000;
        if (signal?.aborted) { clearInterval(tick); reject(new Stopped()); return; }
        draw(g, tt);
        onProgress({ step: 'recording', done: Math.min(1, (tt - start) / duration) });
        if (tt >= start + duration || audio?.ended) { clearInterval(tick); resolve(); }
      }, 1000 / FPS);
    });
  } finally {
    audio?.pause();
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    await ctx?.close().catch(() => {});
  }
  const mp4 = type.startsWith('video/mp4');
  return { blob: new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' }), type: mp4 ? 'video/mp4' : 'video/webm', ext: mp4 ? 'mp4' : 'webm', how: 'realtime', audio: audio ? (mp4 ? 'aac' : 'opus') : null };
}
