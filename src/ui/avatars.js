/**
 * Stand-ins for people without a photo, drawn in Dashi's own colours.
 *
 * - monogram(name): initials in ink-dark type on a pale wheel tint, picked
 *   by the name so the same person always gets the same colour.
 * - mark(name): a small Bauhaus-style composition (a disc, a block and a
 *   rule) from three wheel colours and a black line, as an SVG data URL.
 *
 * Both are deterministic, offline and free of third-party art.
 */
import { WHEEL, INK, tint, shade } from './wheel.js';

/** A stable 32-bit hash of a name (FNV-1a). */
export function hashName(name = '') {
  let h = 0x811c9dc5;
  for (const ch of String(name).trim().toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
/** WCAG contrast ratio between two hex colours. */
export function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * The monogram's colours for a name: a pale tint of one wheel hue and type
 * in a deep shade of the same hue, darkened until it clears 4.5:1.
 */
export function monogramColours(name) {
  const hue = WHEEL[hashName(name) % WHEEL.length].hex;
  const bg = tint(hue, 0.78);
  let fg = shade(hue, 0.55);
  for (let t = 0.6; contrast(fg, bg) < 4.5 && t <= 0.9; t += 0.05) fg = shade(hue, t);
  if (contrast(fg, bg) < 4.5) fg = INK;
  return { bg, fg, ring: shade(hue, 0.35) };
}

/** Bauhaus-style mark for a name, as an SVG string (viewBox 0 0 80 80). */
export function markSvg(name) {
  let h = hashName(name);
  const next = (n) => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; h = (h ^ (h >>> 16)) >>> 0; return h % n; };
  const start = next(12);
  // A triad from the wheel: ground, disc and block.
  const [ground, disc, block] = [0, 4, 8].map((s) => WHEEL[(start + s) % 12].hex);
  const turn = next(4) * 90;
  const cx = 20 + next(40), cy = 20 + next(40), r = 14 + next(12);
  const bx = next(2) ? 0 : 40, bw = 40, bh = 30 + next(30);
  const rule = next(3);
  const line = rule === 0
    ? `<path d="M0 ${30 + next(30)}H80" stroke="${INK}" stroke-width="5"/>`
    : rule === 1
      ? `<path d="M${10 + next(20)} 80L${50 + next(20)} 0" stroke="${INK}" stroke-width="5"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${Math.round(r * 0.45)}" fill="none" stroke="${INK}" stroke-width="4"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${tint(ground, 0.55)}"/>`
    + `<g transform="rotate(${turn} 40 40)"><rect x="${bx}" y="${80 - bh}" width="${bw}" height="${bh}" fill="${block}"/>`
    + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${disc}"/>${line}</g></svg>`;
}

const svgUrl = (svg) => `data:image/svg+xml;base64,${typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(svg))) : globalThis.Buffer.from(svg).toString('base64')}`;
/** The mark as a data URL, ready for an <img>. */
export const mark = (name) => svgUrl(markSvg(name));
