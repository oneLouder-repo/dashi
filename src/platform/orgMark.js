/**
 * The org's mark: its uploaded logo, or (until there is one) a small mark
 * Dashi draws from the org's name, in a few quiet styles and the org's own
 * colours. One place answers "what is this org's logo?" so the header,
 * public sites, the Plan designer, the library's PDF and print exports,
 * report packs and briefings all show the same thing.
 *
 *   org.mark = { style, hue, letters, place, font, worn, onDocs }
 *     style    one of MARK_STYLES ids (default 'monogram'), in three groups:
 *              classic, nordic (calm, muted, minimal) and bauhaus (like the
 *              people avatars in src/ui/avatars.js: disc, block, black rule)
 *     hue      'auto' (the org's theme colours, or a wheel triad picked by
 *              name) or a WHEEL id (a triad starting there)
 *     letters  up to three letters; '' = the org's initials
 *     place    'center' (large), 'topright' or 'bottomleft' (small)
 *     font     'sans' or 'serif'
 *     worn     a light, weathered print texture
 *     onDocs   false = no small mark on the back of documents and exports
 *
 *   orgLogoUrl(org)   the uploaded logo, or the drawn mark as an SVG data URL
 *   markSvg(org)      the drawn mark as SVG text (100 × 100, transparent outside its shapes)
 *   markOnDocs(org)   whether documents carry the small back mark
 *
 * Pure: no DOM, so the server and tests can use it too.
 */
import { WHEEL, INK, tint, shade, inkOn, wheelIndex } from '../ui/wheel.js';

export const MARK_GROUPS = [
  { id: 'classic', label: 'Classic' },
  { id: 'nordic', label: 'Nordic' },
  { id: 'bauhaus', label: 'Bauhaus' },
];

export const MARK_STYLES = [
  { id: 'monogram', group: 'classic', label: 'Monogram', blurb: 'Letters on a soft square' },
  { id: 'seal', group: 'classic', label: 'Seal', blurb: 'A round stamp with a fine double ring' },
  { id: 'tile', group: 'classic', label: 'Tile', blurb: 'Two colours split on the diagonal' },
  { id: 'chip', group: 'classic', label: 'Chip', blurb: 'Letters on white with a colour bar, like Dashi’s tags' },
  { id: 'ring', group: 'classic', label: 'Ring', blurb: 'An open ring around the letters' },
  { id: 'fjord', group: 'nordic', label: 'Fjord', blurb: 'A low sun over still water, on pale ground' },
  { id: 'linen', group: 'nordic', label: 'Linen', blurb: 'Warm paper with one band of colour' },
  { id: 'birch', group: 'nordic', label: 'Birch', blurb: 'Three slim trunks in quiet shades' },
  { id: 'frost', group: 'nordic', label: 'Frost', blurb: 'A pale square that deepens at the foot' },
  { id: 'pebble', group: 'nordic', label: 'Pebble', blurb: 'A soft round stone, muted' },
  { id: 'aurora', group: 'nordic', label: 'Aurora', blurb: 'Two gentle arcs across a pale sky' },
  { id: 'bh-disc', group: 'bauhaus', label: 'Disc', blurb: 'A disc over a block, cut by a black rule' },
  { id: 'bh-quarter', group: 'bauhaus', label: 'Quarters', blurb: 'Quarter circles turning around the middle' },
  { id: 'bh-stack', group: 'bauhaus', label: 'Stack', blurb: 'Stacked blocks with a small sun' },
  { id: 'bh-diagonal', group: 'bauhaus', label: 'Diagonal', blurb: 'A half disc on a black diagonal' },
  { id: 'bh-grid', group: 'bauhaus', label: 'Grid', blurb: 'Circle, square and triangle in a grid' },
  { id: 'bh-arch', group: 'bauhaus', label: 'Arch', blurb: 'An arch on a block, with a ring' },
];
const STYLE_IDS = MARK_STYLES.map((s) => s.id);

export const MARK_PLACES = [
  { id: 'center', label: 'Large, centred' },
  { id: 'topright', label: 'Small, top right' },
  { id: 'bottomleft', label: 'Small, bottom left' },
];
export const MARK_FONTS = [
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
];

export const defaultMark = () => ({ style: 'monogram', hue: 'auto', letters: '', place: 'center', font: 'sans', worn: false, onDocs: true });

/** Fill in the mark settings on an org (from migrateOrg). */
export function migrateMark(org) {
  const m = { ...defaultMark(), ...(org.mark ?? {}) };
  if (!STYLE_IDS.includes(m.style)) m.style = 'monogram';
  if (m.hue !== 'auto' && !WHEEL.some((w) => w.id === m.hue)) m.hue = 'auto';
  if (!MARK_PLACES.some((p) => p.id === m.place)) m.place = 'center';
  if (!MARK_FONTS.some((f) => f.id === m.font)) m.font = 'sans';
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

/** The mark's main colour: a wheel hue, else the org's own brand colour, else one picked by name. */
export function markColour(org) {
  return markColours(org)[0];
}

/**
 * Three colours for the mark: the org's theme (primary, secondary, accent)
 * when it has its own, else a wheel triad from the chosen or name-picked hue.
 */
export function markColours(org) {
  const hue = org?.mark?.hue ?? 'auto';
  const triad = (i) => [0, 4, 8].map((s) => WHEEL[(i + s) % 12].hex);
  const w = WHEEL.findIndex((x) => x.id === hue);
  if (w >= 0) return triad(w);
  const cs = org?.theme?.palette === 'custom' ? org.theme.colors ?? {} : {};
  if (isHex(cs.primary)) {
    const fill = triad(wheelIndex(cs.primary));
    return [cs.primary, isHex(cs.secondary) ? cs.secondary : fill[1], isHex(cs.accent) ? cs.accent : fill[2]];
  }
  // Mint and yellow are too pale to carry white letters at small sizes.
  const usable = WHEEL.map((x, i) => ({ id: x.id, i })).filter((x) => !['mint', 'yellow'].includes(x.id));
  return triad(usable[hash(org?.name ?? '') % usable.length].i);
}

/** A colour taken a little towards grey: the Nordic styles' quieter shade. */
function mute(hex, t = 0.3) {
  const n = parseInt(hex.slice(1), 16);
  const g = 0x8a;
  const mix = (v) => Math.round(v + (g - v) * t).toString(16).padStart(2, '0');
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const FONT_STACK = { sans: "'Helvetica Neue', Helvetica, Arial, sans-serif", serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif" };

/**
 * Each style's art (no letters) and how its letters look: fill, an optional
 * halo (a stroke behind the letters so they read on busy art) and a size factor.
 */
/** @param {string} style @param {string[]} colours @param {number} seed */
function artOf(style, colours, seed) {
  const [c, c2, c3] = colours;
  let h = seed || 1;
  const next = (n) => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; h = (h ^ (h >>> 16)) >>> 0; return h % n; };
  const paper = '#f4f1ea';
  switch (style) {
    case 'monogram': return { art: `<rect x="2" y="2" width="96" height="96" rx="18" fill="${c}"/>`, ink: inkOn(c) };
    case 'seal': return { art: `<circle cx="50" cy="50" r="47" fill="${tint(c, 0.9)}" stroke="${c}" stroke-width="3"/><circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="1.2"/>`, ink: shade(c, 0.15), k: 0.86 };
    case 'tile': {
      const two = WHEEL[(wheelIndex(c) + 2) % 12].hex;
      return { art: `<rect x="2" y="2" width="96" height="96" rx="6" fill="${c}"/><path d="M98 2 L98 98 L2 98Z" fill="${two}"/><rect x="2" y="2" width="96" height="96" rx="6" fill="none" stroke="${INK}" stroke-width="2"/>`, ink: inkOn(c) === '#ffffff' && inkOn(two) === '#ffffff' ? '#ffffff' : INK };
    }
    case 'chip': return { art: `<rect x="2" y="14" width="96" height="72" rx="8" fill="#ffffff" stroke="${INK}" stroke-width="2"/><rect x="80" y="15" width="17" height="70" fill="${c}"/><path d="M80 15 L80 85" stroke="${INK}" stroke-width="2"/>`, ink: INK, k: 0.92, cx: 41 };
    case 'ring': return { art: `<path d="M50 4 A46 46 0 1 1 18.2 16.8" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`, ink: shade(c, 0.2), k: 0.9 };

    // Nordic: pale grounds, muted colour, thin lines, lots of air.
    case 'fjord': {
      const m = mute(c);
      return { art: `<rect x="2" y="2" width="96" height="96" rx="10" fill="${tint(m, 0.88)}"/><circle cx="76" cy="52" r="10" fill="${tint(mute(c3), 0.25)}"/><rect x="2" y="60" width="96" height="38" fill="${m}"/><path d="M2 60 H98" stroke="${shade(m, 0.35)}" stroke-width="1"/><path d="M20 72 H44 M56 80 H86" stroke="${tint(m, 0.5)}" stroke-width="1.2" stroke-linecap="round"/><rect x="2" y="2" width="96" height="96" rx="10" fill="none" stroke="${shade(m, 0.2)}" stroke-width="0.8" stroke-opacity="0.4"/>`, ink: shade(m, 0.55), k: 0.72, cy: 31, nordic: true };
    }
    case 'linen': {
      const m = mute(c, 0.2);
      return { art: `<rect x="2" y="2" width="96" height="96" rx="4" fill="${paper}"/><rect x="2" y="2" width="22" height="96" fill="${m}"/><path d="M34 82 H86" stroke="${INK}" stroke-width="1" stroke-opacity="0.5"/>`, ink: shade(m, 0.45), cx: 58, k: 0.85, nordic: true };
    }
    case 'birch': {
      const [a, b, d] = [mute(c, 0.25), mute(c2, 0.35), mute(c3, 0.35)];
      return { art: `<rect x="2" y="2" width="96" height="96" rx="12" fill="${tint(a, 0.9)}"/><rect x="18" y="12" width="6" height="76" rx="3" fill="${a}"/><rect x="30" y="22" width="4" height="66" rx="2" fill="${b}"/><rect x="40" y="8" width="5" height="80" rx="2.5" fill="${d}"/><path d="M12 88 H88" stroke="${shade(a, 0.3)}" stroke-width="1"/>`, ink: shade(a, 0.5), cx: 68, k: 0.8, nordic: true };
    }
    case 'frost': {
      const m = mute(c, 0.15);
      return { art: `<defs><linearGradient id="fr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tint(m, 0.92)}"/><stop offset="0.55" stop-color="${tint(m, 0.7)}"/><stop offset="1" stop-color="${m}"/></linearGradient></defs><rect x="2" y="2" width="96" height="96" rx="22" fill="url(#fr)"/>`, ink: shade(m, 0.6), k: 0.9, cy: 40, nordic: true };
    }
    case 'pebble': {
      const m = mute(c, 0.25);
      return { art: `<path d="M50 6 C78 5 95 24 94 50 C93 77 74 95 49 94 C22 93 6 76 6 50 C6 24 23 7 50 6Z" fill="${m}"/>`, ink: inkOn(m) === INK ? INK : '#fbfaf7', nordic: true };
    }
    case 'aurora': {
      const [a, b] = [mute(c, 0.2), mute(c2, 0.25)];
      return { art: `<rect x="2" y="2" width="96" height="96" rx="10" fill="${tint(a, 0.9)}"/><path d="M2 72 C26 54 60 50 98 60" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round" stroke-opacity="0.85"/><path d="M2 86 C30 72 64 68 98 78" fill="none" stroke="${b}" stroke-width="5" stroke-linecap="round" stroke-opacity="0.75"/>`, ink: shade(a, 0.55), k: 0.75, cy: 28, nordic: true };
    }

    // Bauhaus, like the people avatars: a triad of theme colours, a black line, white letters with an ink halo.
    case 'bh-disc': {
      const cx = 34 + next(32), cy = 30 + next(30), r = 20 + next(8);
      return { art: `<rect x="2" y="2" width="96" height="96" fill="${tint(c3, 0.6)}"/><rect x="${next(2) ? 2 : 50}" y="${50 - next(14)}" width="48" height="${48 + next(14)}" fill="${c2}"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/><path d="M2 ${58 + next(16)} H98" stroke="${INK}" stroke-width="5"/>`, bh: true };
    }
    case 'bh-quarter': {
      const t = next(4) * 90;
      return { art: `<rect x="2" y="2" width="96" height="96" fill="${tint(c2, 0.65)}"/><g transform="rotate(${t} 50 50)"><path d="M2 2 H50 A48 48 0 0 1 2 50Z" fill="${c}"/><path d="M98 98 H50 A48 48 0 0 1 98 50Z" fill="${c3}"/><path d="M50 2 A48 48 0 0 0 98 50 H50Z" fill="${c2}"/></g><path d="M2 50 H98" stroke="${INK}" stroke-width="4"/>`, bh: true };
    }
    case 'bh-stack': {
      const sx = 20 + next(50);
      return { art: `<rect x="2" y="2" width="96" height="96" fill="${tint(c, 0.75)}"/><rect x="2" y="66" width="96" height="32" fill="${c}"/><rect x="${10 + next(20)}" y="42" width="${44 + next(20)}" height="24" fill="${c2}"/><circle cx="${sx}" cy="24" r="12" fill="${c3}"/><path d="M2 66 H98" stroke="${INK}" stroke-width="4"/>`, bh: true };
    }
    case 'bh-diagonal': {
      const flip = next(2);
      return { art: `<rect x="2" y="2" width="96" height="96" fill="${tint(c2, 0.6)}"/><path d="${flip ? 'M2 98 L98 2 L98 98Z' : 'M2 2 L98 98 L2 98Z'}" fill="${c}"/><path d="M${flip ? 26 : 74} 50 A24 24 0 0 1 ${flip ? 74 : 26} 50Z" fill="${c3}" transform="rotate(${flip ? 0 : 180} 50 50)"/><path d="${flip ? 'M2 98 L98 2' : 'M2 2 L98 98'}" stroke="${INK}" stroke-width="5"/>`, bh: true };
    }
    case 'bh-grid': {
      const order = [c, c2, c3, tint(c, 0.55)];
      const rot = next(4);
      const [a, b, d, e] = order.map((_, i) => order[(i + rot) % 4]);
      return { art: `<rect x="2" y="2" width="48" height="48" fill="${a}"/><rect x="50" y="2" width="48" height="48" fill="${tint(b, 0.6)}"/><circle cx="74" cy="26" r="18" fill="${b}"/><rect x="2" y="50" width="48" height="48" fill="${tint(d, 0.6)}"/><path d="M8 92 L26 58 L44 92Z" fill="${d}"/><rect x="50" y="50" width="48" height="48" fill="${e}"/><path d="M50 2 V98 M2 50 H98" stroke="${INK}" stroke-width="3"/>`, bh: true };
    }
    case 'bh-arch': {
      const rx = 22 + next(56);
      return { art: `<rect x="2" y="2" width="96" height="96" fill="${tint(c3, 0.65)}"/><rect x="18" y="62" width="64" height="36" fill="${c2}"/><path d="M18 62 A32 32 0 0 1 82 62Z" fill="${c}"/><circle cx="${rx}" cy="22" r="10" fill="none" stroke="${INK}" stroke-width="4"/><path d="M2 98 H98" stroke="${INK}" stroke-width="4"/>`, bh: true };
    }
    default: return { art: '', ink: INK };
  }
}

/** The drawn mark as SVG text. */
export function markSvg(org) {
  const m = { ...defaultMark(), ...(org?.mark ?? {}) };
  const colours = markColours(org);
  const word = markLetters(org);
  const n = [...word].length;
  const look = artOf(STYLE_IDS.includes(m.style) ? m.style : 'monogram', colours, hash(org?.name ?? ''));
  const serif = m.font === 'serif';
  const big = (n >= 3 ? 30 : n === 2 ? 38 : 50) * (look.k ?? 1) * (serif ? 1.05 : 1);
  const small = n >= 3 ? 15 : n === 2 ? 18 : 22;
  const at = {
    center: { x: look.cx ?? 50, y: look.cy ?? 52, size: big, anchor: 'middle' },
    topright: { x: 88, y: 20, size: small, anchor: 'end' },
    bottomleft: { x: 12, y: 82, size: small, anchor: 'start' },
  }[m.place] ?? { x: 50, y: 52, size: big, anchor: 'middle' };
  // Bauhaus art is busy: white letters with an ink halo read on any part of it.
  const fill = look.bh ? '#ffffff' : look.ink;
  const halo = look.bh ? INK : look.halo;
  const haloAttrs = halo ? ` stroke="${halo}" stroke-width="${(at.size / 11).toFixed(1)}" stroke-linejoin="round" paint-order="stroke"` : '';
  const text = `<text x="${at.x}" y="${at.y}" font-family="${FONT_STACK[serif ? 'serif' : 'sans'].replace(/"/g, '&quot;')}" font-weight="${look.nordic ? (serif ? 500 : 600) : serif ? 600 : 700}" text-anchor="${at.anchor}" dominant-baseline="central" letter-spacing="${look.nordic ? 1 : serif ? 0 : -0.5}" font-size="${at.size.toFixed(1)}" fill="${fill}"${haloAttrs}>${esc(word)}</text>`;
  const body = look.art + text;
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
