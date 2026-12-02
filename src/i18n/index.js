/**
 * Interface text and formats in the person's language (alpha 0.9).
 *
 *   import { t, fmt, locale } from '../i18n/index.js';
 *   h('button', {}, t('teach.tray.cancel'))
 *   t('place.count', { n: 3 })          → "3 places" / "3 lieux"
 *   fmt.date(iso)                       → "Dec 1, 2026" / "1 déc. 2026"
 *   fmt.money(1250, 'CAD')              → "$1,250.00" / "1 250,00 $"
 *
 * The language is settled once, as the page loads: the person's own pick (kept
 * with their account), else the org's default, else the platform's default,
 * else the browser's language, else English (languages.js resolveLanguage). Changing it
 * reloads the page, so every screen is built in one language.
 *
 * In Node (the server and tests) this module is English with the en-CA locale;
 * server code that answers in someone's language uses core.js translator().
 */
import { translator } from './core.js';
import { resolveLanguage, localeFor, languageOf, orgLanguages, pickable, SOURCE } from './languages.js';
import { sessionReady } from '../platform/sessionFetch.js';
import en from './en/index.js';

const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
const STORE = 'dashi.lang';

const readCookie = () => { try { return /(?:^|;\s*)dashi_lang=([a-z]{2,3})/.exec(document.cookie)?.[1] ?? null; } catch { return null; } };
/** The pick made on this device: the cookie first, since a page's EN|FR switch (?lang=) sets it on the server. */
const readStored = () => { const c = readCookie(); if (c) return c; try { return localStorage.getItem(STORE); } catch { return null; } };
const writeStored = (id) => { try { localStorage.setItem(STORE, id); } catch { /* private window */ } };
/** The server reads the same pick (server/i18n.js), so its messages and emails match the page. */
const writeCookie = (id) => { try { document.cookie = `dashi_lang=${id}; path=/; max-age=31536000; samesite=lax`; } catch { /* no cookies */ } };

let session = null;
let lang = SOURCE;
let catalogue = null;
let data = null;
if (inBrowser) {
  session = await sessionReady;
  const org = session?.org ?? null;
  // A public site (site.html) speaks its org's language to every visitor, so the frame
  // matches the pages the org wrote. Two-language sites, with a visitor's own pick, come later.
  const publicSite = document.documentElement.dataset.surface === 'public';
  lang = publicSite
    ? resolveLanguage({ org, platform: session?.platformLanguages ?? null })
    : resolveLanguage({ user: session?.user?.lang ?? null, org, stored: readStored(), browser: [...(navigator.languages ?? [navigator.language])], platform: session?.platformLanguages ?? null });
  if (lang !== SOURCE) {
    try { catalogue = (await import(`./${lang}/index.js`)).default; } catch { lang = SOURCE; }
    if (catalogue) try { data = (await import(`./${lang}/data.js`)).default; } catch { /* no data text in this language yet */ }
  }
  if (!publicSite) writeCookie(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = languageOf(lang)?.dir ?? 'ltr';
}

const region = () => session?.org?.region ?? null;

/** The locale tag for Intl: 'en-CA', 'fr-CA'. */
export const locale = () => localeFor(lang, region());

/** Look up interface text by key, with {slots} filled from vars and plurals picked by vars.n. */
export const t = translator(lang, catalogue ? [catalogue, en] : [en], locale());

// Text written into a page's HTML (its <title>, mostly) carries data-i18n="<key>".
if (inBrowser && lang !== SOURCE) for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(/** @type {HTMLElement} */ (el).dataset.i18n ?? '');

/**
 * Text that comes from a data file (a lens's name, a region's hint) in the page's
 * language. Keyed by the English text, which is also the fallback (<lang>/data.js).
 */
export const dataText = (s) => (data && typeof s === 'string' && data[s]) || s;

/** The language this page is in. */
export const currentLanguage = () => lang;

const platform = () => session?.platformLanguages ?? null;
/** The languages this person may pick here: the org's list, or every pickable one off an org. */
export const languageChoices = () => orgLanguages(session?.org ?? null, pickable(platform()), platform()).allowed.map((id) => languageOf(id)).filter(Boolean);
/** The languages the platform offers (an org admin picks from these). */
export const platformChoices = () => pickable(platform()).map((id) => languageOf(id)).filter(Boolean);
/** The org's settings, cleaned, for Organisation settings: { default, allowed }. */
export const orgLanguageSettings = (org) => orgLanguages(org, pickable(platform()), platform());

/**
 * Switch language: kept with the person's account when signed in, and on this
 * device either way. The page reloads so it is rebuilt in the new language.
 */
export async function setLanguage(id, { reload = true } = {}) {
  if (!languageOf(id)) throw new Error(`Unknown language: ${id}`);
  writeStored(id);
  writeCookie(id);
  if (session?.user) {
    const res = await fetch('/api/me/language', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify({ lang: id }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save your language');
  }
  if (reload && inBrowser) location.reload();
}

/** @param {Date|string|number} d */
const asDate = (d) => (d instanceof Date ? d : new Date(d));
/** @typedef {Intl.DateTimeFormatOptions} DateOpts */

/**
 * Dates, numbers and money for the page's language and the org's region.
 * Each takes the same options as the Intl formatter it wraps.
 */
export const fmt = {
  date: (d, /** @type {DateOpts} */ opts = { year: 'numeric', month: 'short', day: 'numeric' }) => asDate(d).toLocaleDateString(locale(), opts),
  time: (d, /** @type {DateOpts} */ opts = { hour: 'numeric', minute: '2-digit' }) => asDate(d).toLocaleTimeString(locale(), opts),
  dateTime: (d, /** @type {DateOpts} */ opts = { dateStyle: 'medium', timeStyle: 'short' }) => asDate(d).toLocaleString(locale(), opts),
  number: (n, opts) => Number(n).toLocaleString(locale(), opts),
  money: (amount, currency = 'CAD', opts = {}) => Number(amount).toLocaleString(locale(), { style: 'currency', currency, ...opts }),
  percent: (ratio, opts = { maximumFractionDigits: 0 }) => Number(ratio).toLocaleString(locale(), { style: 'percent', ...opts }),
  relative: (value, unit) => new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(value, unit),
  list: (items, /** @type {'conjunction'|'disjunction'|'unit'} */ type = 'conjunction') => new Intl.ListFormat(locale(), { style: 'long', type }).format(items),
};
