/**
 * The org's mark: its uploaded logo, or (until there is one) a small mark
 * Dashi draws from the org's name, in a few quiet styles and the colours of
 * the wheel (src/ui/wheel.js). One place answers "what is this org's logo?"
 * so the header, public sites, the Plan designer, the library's PDF and
 * print exports, report packs and briefings all show the same thing.
 *
 *   org.mark = { style, hue, letters, worn, onDocs }
 *     style    one of MARK_STYLES ids (default 'monogram')
 *     hue      'auto' (the org's brand colour, or one picked by name) or a WHEEL id
 *     letters  up to three letters; '' = the org's initials
 *     worn     a light, weathered print texture
 *     onDocs   false = no small mark on the back of documents and exports
 *
 *   orgLogoUrl(org)   the uploaded logo, or the drawn mark as an SVG data URL
 *   markSvg(org)      the drawn mark as SVG text (100 × 100)
 *   markOnDocs(org)   whether documents carry the small back mark
 *
 * Pure: no DOM, so the server and tests can use it too.
 */
import { WHEEL, INK, tint, shade, inkOn, wheelIndex } from '../ui/wheel.js';

export const MARK_STYLES = [
  { id: 'monogram', label: 'Monogram', blurb: 'Letters on a soft square' },
  { id: 'seal', label: 'Seal', blurb: 'A round stamp with a fine double ring' },
  { id: 'tile', label: 'Tile', blurb: 'Two colours split on the diagonal' },
  { id: 'chip', label: 'Chip', blurb: 'Letters on white with a colour bar, like Dashi’s tags' },
  { id: 'ring', label: 'Ring', blurb: 'An open ring around the letters' },
];
const STYLE_IDS = MARK_STYLES.map((s) => s.id);

export const defaultMark = () => ({ style: 'monogram', hue: 'auto', letters: '', worn: false, onDocs: true });

/** Fill in the mark settings on an org (from migrateOrg). */
export function migrateMark(org) {
  const m = { ...defaultMark(), ...(org.mark ?? {}) };
  if (!STYLE_IDS.includes(m.style)) m.style = 'monogram';
  if (m.hue !== 'auto' && !WHEEL.some((w) => w.id === m.hue)) m.hue = 'auto';
  m.letters = cleanLetters(m.letters);
  m.worn = !!m.worn;
  m.onDocs = m.onDocs !== false;
  org.mark = m;
  return org;
}

export const cleanLetters = (s) => [...String(s ?? '').replace(/[^\p{L}\p{N}&]/gu, '')].slice(0, 3).join('').toUpperCase();

const SMALL = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'the', 'to', '&']);
/** The org's initials, leaving out small words: "Strategic AI at Actua" → "SA". */
export function markLetters(org) {
  const own = cleanLetters(org?.mark?.letters);
  if (own) return own;
  const words = String(org?.name ?? '').split(/\s+/).filter((w) => w && !SMALL.has(w.toLowerCase()));
  return cleanLetters(words.slice(0, 2).map((w) => [...w][0]).join('')) || '?';
}

const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7);
const isHex = (c) => /^#[0-9a-f]{6}$/i.test(String(c ?? ''));

/** The mark's colour: a wheel hue, else the org's own brand colour, else one picked by name. */
export function markColour(org) {
  const hue = org?.mark?.hue ?? 'auto';
  const w = WHEEL.find((x) => x.id === hue);
  if (w) return w.hex;
  const brand = org?.theme?.palette === 'custom' ? org.theme.colors?.primary : null;
  if (isHex(brand)) return brand;
  // Mint and yellow are too pale to carry white letters at small sizes.
  const usable = WHEEL.filter((x) => !['mint', 'yellow'].includes(x.id));
  return usable[hash(org?.name ?? '') % usable.length].hex;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The drawn mark as SVG text. */
export function markSvg(org) {
  const m = { ...defaultMark(), ...(org?.mark ?? {}) };
  const c = markColour(org);
  const letters = esc(markLetters(org));
  const n = [...markLetters(org)].length;
  const size = n >= 3 ? 30 : n === 2 ? 38 : 50;
  const font = "font-family=\"'Helvetica Neue', Helvetica, Arial, sans-serif\" font-weight=\"700\" text-anchor=\"middle\" dominant-baseline=\"central\" letter-spacing=\"-0.5\"";
  const word = (x, y, fill, s = size) => `<text x="${x}" y="${y}" ${font} font-size="${s}" fill="${fill}">${letters}</text>`;
  const two = WHEEL[(wheelIndex(c) + 2) % 12].hex;
  const body = {
    monogram: `<rect x="2" y="2" width="96" height="96" rx="18" fill="${c}"/>${word(50, 52, inkOn(c))}`,
    seal: `<circle cx="50" cy="50" r="47" fill="${tint(c, 0.9)}" stroke="${c}" stroke-width="3"/><circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="1.2"/>${word(50, 52, shade(c, 0.15), size * 0.86)}`,
    tile: `<rect x="2" y="2" width="96" height="96" rx="6" fill="${c}"/><path d="M98 2 L98 98 L2 98Z" fill="${two}"/><rect x="2" y="2" width="96" height="96" rx="6" fill="none" stroke="${INK}" stroke-width="2"/>${word(50, 52, inkOn(c) === '#ffffff' && inkOn(two) === '#ffffff' ? '#ffffff' : INK)}`,
    chip: `<rect x="2" y="14" width="96" height="72" rx="8" fill="#ffffff" stroke="${INK}" stroke-width="2"/><rect x="80" y="15" width="17" height="70" rx="0" fill="${c}"/><path d="M80 15 L80 85" stroke="${INK}" stroke-width="2"/>${word(41, 51, INK, size * 0.92)}`,
    ring: `<path d="M50 4 A46 46 0 1 1 18.2 16.8" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>${word(50, 52, shade(c, 0.2), size * 0.9)}`,
  }[m.style] ?? '';
  // Worn: speckles of paper showing through, like a stamp or an old print.
  const worn = m.worn
    ? `<defs><filter id="w" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.12" numOctaves="4" seed="${hash(org?.name ?? '') % 97}"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -12 9.4"/><feComposite in="SourceGraphic" operator="in"/></filter></defs><g filter="url(#w)">${body}</g>`
    : body;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img"><title>${esc(org?.name ?? '')}</title>${worn}</svg>`;
}

const toB64 = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : globalThis.Buffer.from(s).toString('base64'));
/** The drawn mark as a data URL, for <img src>. */
export const markUrl = (org) => `data:image/svg+xml;base64,${toB64(markSvg(org))}`;

/** The org's logo: the one it uploaded, or the drawn mark. */
export const orgLogoUrl = (org) => org?.logo || markUrl(org);

/** Whether documents and exports carry the small mark on their back page. */
export const markOnDocs = (org) => org?.mark?.onDocs !== false;
