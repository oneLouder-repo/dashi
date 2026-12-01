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
 * with their account), else the org's default, else the browser's language if
 * the org allows it, else English (languages.js resolveLanguage). Changing it
 * reloads the page, so every screen is built in one language.
 *
 * In Node (the server and tests) this module is English with the en-CA locale;
 * server code that answers in someone's language uses core.js translator().
 */
import { translator } from './core.js';
import { resolveLanguage, localeFor, languageOf, orgLanguages, SOURCE } from './languages.js';
import { sessionReady } from '../platform/sessionFetch.js';
import en from './en/index.js';

const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
const STORE = 'dashi.lang';

const readStored = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
const writeStored = (id) => { try { localStorage.setItem(STORE, id); } catch { /* private window */ } };

let session = null;
let lang = SOURCE;
let catalogue = null;
if (inBrowser) {
  session = await sessionReady;
  const org = session?.org ?? null;
  lang = resolveLanguage({ user: session?.user?.lang ?? null, org, stored: readStored(), browser: [...(navigator.languages ?? [navigator.language])] });
  if (lang !== SOURCE) {
    try { catalogue = (await import(`./${lang}/index.js`)).default; } catch { lang = SOURCE; }
  }
  document.documentElement.lang = lang;
  document.documentElement.dir = languageOf(lang)?.dir ?? 'ltr';
}

const region = () => session?.org?.region ?? null;

/** The locale tag for Intl: 'en-CA', 'fr-CA'. */
export const locale = () => localeFor(lang, region());

/** Look up interface text by key, with {slots} filled from vars and plurals picked by vars.n. */
export const t = translator(lang, catalogue ? [catalogue, en] : [en], locale());

/** The language this page is in. */
export const currentLanguage = () => lang;

/** The languages this person may pick here: the org's list, or every pickable one off an org. */
export const languageChoices = () => orgLanguages(session?.org ?? null).allowed.map((id) => languageOf(id)).filter(Boolean);

/**
 * Switch language: kept with the person's account when signed in, and on this
 * device either way. The page reloads so it is rebuilt in the new language.
 */
export async function setLanguage(id, { reload = true } = {}) {
  if (!languageOf(id)) throw new Error(`Unknown language: ${id}`);
  writeStored(id);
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
