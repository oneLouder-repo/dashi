import { t } from '../i18n/index.js';
/**
 * Themes for an org's public sites: a colour palette and a shape.
 * Palettes are DaisyUI themes (vendor/daisyui/themes.css), so any DaisyUI
 * component on a page picks them up. A shape sets DaisyUI's radius,
 * border and depth variables on top.
 *
 * org.theme = { palette: 'corporate', shape: 'rounded' }
 * A custom palette (no maker yet; set by a client's seed):
 * org.theme = { palette: 'custom', base: 'light', colors: { primary: '#9b1d3a', 'primary-content': '#fff', … } }
 *   base     the DaisyUI theme underneath, for anything colors leaves out
 *   colors   DaisyUI colour names (primary, secondary, accent, neutral, base-100…) → CSS colours
 *
 * To offer another palette, add a DaisyUI theme name here (and make sure
 * vendor/daisyui/themes.css includes it).
 */
export const PALETTES = [
  { id: 'corporate', label: t('web.themes.corporateBlue') },
  { id: 'light', label: t('web.themes.bright') },
  { id: 'emerald', label: t('web.themes.emerald') },
  { id: 'garden', label: t('web.themes.garden') },
  { id: 'nord', label: t('web.siteDesign.nordic') },
  { id: 'winter', label: t('web.themes.winter') },
  { id: 'autumn', label: t('web.themes.autumn') },
  { id: 'caramellatte', label: t('web.themes.caramel') },
  { id: 'lofi', label: t('web.themes.blackAndWhite') },
  { id: 'pastel', label: t('web.themes.pastel') },
  { id: 'retro', label: t('web.themes.retro') },
  { id: 'dim', label: t('web.themes.dimDark') },
  { id: 'business', label: t('web.themes.businessDark') },
];

export const SHAPES = [
  { id: 'rounded', label: t('web.themes.rounded'), blurb: t('web.themes.softCornersAndGentleDepth'), vars: { '--radius-box': '1rem', '--radius-field': '0.5rem', '--radius-selector': '1rem', '--border': '1px', '--depth': '1' } },
  { id: 'squared', label: t('web.themes.squared'), blurb: t('web.themes.squareCornersFirmEdges'), vars: { '--radius-box': '0', '--radius-field': '0', '--radius-selector': '0', '--border': '1px', '--depth': '0' } },
  { id: 'flat', label: t('web.themes.minimalAndFlat'), blurb: t('web.themes.barelyThereCornersNoDepth'), vars: { '--radius-box': '0.25rem', '--radius-field': '0.25rem', '--radius-selector': '0.25rem', '--border': '1px', '--depth': '0', '--noise': '0' } },
];

export const paletteById = Object.fromEntries(PALETTES.map((p) => [p.id, p]));
export const shapeById = Object.fromEntries(SHAPES.map((s) => [s.id, s]));

/** Apply a theme to an element (usually <html> on a public site, or a preview box). */
const COLOUR_KEYS = ['primary', 'primary-content', 'secondary', 'secondary-content', 'accent', 'accent-content', 'neutral', 'neutral-content', 'base-100', 'base-200', 'base-300', 'base-content', 'info', 'success', 'warning', 'error'];
const isColour = (v) => typeof v === 'string' && /^(#[0-9a-f]{3,8}|(rgb|hsl|oklch)a?\([\d\s.,%/-]+\))$/i.test(v.trim());
export const isCustomTheme = (theme = {}) => theme.palette === 'custom' && !!theme.colors;

export function applyTheme(el, theme = {}) {
  const custom = isCustomTheme(theme);
  const base = custom ? theme.base : theme.palette;
  el.setAttribute('data-theme', paletteById[base] ? base : custom ? 'light' : 'corporate');
  for (const k of COLOUR_KEYS) el.style.removeProperty(`--color-${k}`);
  if (custom) for (const [k, v] of Object.entries(theme.colors)) if (COLOUR_KEYS.includes(k) && isColour(v)) el.style.setProperty(`--color-${k}`, v.trim());
  el.dataset.palette = custom ? 'custom' : el.getAttribute('data-theme');
  const shape = shapeById[theme.shape] ?? SHAPES[0];
  for (const s of SHAPES) for (const k of Object.keys(s.vars)) el.style.removeProperty(k);
  for (const [k, v] of Object.entries(shape.vars)) el.style.setProperty(k, v);
  el.dataset.shape = shape.id;
}

/** A theme in words: "Emerald", "Emerald, adjusted", "Your own". */
export function themeLabel(theme = {}) {
  if (!isCustomTheme(theme)) return paletteById[theme.palette]?.label ?? t('web.themes.corporateBlue');
  const from = paletteById[theme.from]?.label;
  return from ? t('web.themes.adjusted', { from }) : t('web.themes.yourOwn');
}

/** The colour roles a cover or chip can follow ('theme:primary' and so on). */
export const TONE_ROLES = ['primary', 'secondary', 'accent', 'neutral'];
/**
 * A theme's main colours as CSS colours: a custom palette's own, or a named
 * palette's, read from a hidden element wearing it. { primary, secondary, accent, neutral }
 */
const toneCache = new Map();
export function themeColours(theme = {}) {
  if (isCustomTheme(theme)) return Object.fromEntries(TONE_ROLES.filter((k) => isColour(theme.colors[k])).map((k) => [k, theme.colors[k].trim()]));
  const key = theme.palette ?? 'corporate';
  if (toneCache.has(key)) return toneCache.get(key);
  if (typeof document === 'undefined' || !document.body) return {};
  const probe = document.createElement('div');
  probe.hidden = true;
  applyTheme(probe, theme);
  document.body.append(probe);
  const cs = getComputedStyle(probe);
  // Named palettes are written in oklch; the cover art mixes hex, so paint each one and read it back.
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const hex = (c) => {
    if (!c || !ctx) return c;
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };
  const out = Object.fromEntries(TONE_ROLES.map((k) => [k, hex(cs.getPropertyValue(`--color-${k}`).trim())]).filter(([, v]) => v));
  probe.remove();
  if (Object.keys(out).length) toneCache.set(key, out);
  return out;
}
