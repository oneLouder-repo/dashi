/**
 * The server's own words in the reader's language (alpha 0.9, stage 7).
 *
 *   langFor(req, a)         which language this request reads: the person's own
 *                           pick, the dashi_lang cookie the page sets, the org's
 *                           default, the platform's, then the browser's
 *   says(lang, english)     an English message the server wrote, in that language
 *                           (src/i18n/server/<lang>.js), or as written when there is none
 *   mailText(lang)          t() for emails: src/i18n/<lang>/mail.js
 *   withLang(lang, fn)      run fn with that language as the current one, so
 *                           page() and errors thrown inside speak it
 *   currentLang()           the language set by withLang, or English
 *
 * Messages stay English in the code (and in logs); only what a person reads changes.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { translator } from '../src/i18n/core.js';
import { resolveLanguage, localeFor, SOURCE } from '../src/i18n/languages.js';
import en from '../src/i18n/en/index.js';
import fr from '../src/i18n/fr/index.js';
import frServer from '../src/i18n/server/fr.js';

const CATALOGUES = { fr };
const SERVER = { fr: frServer };
const store = new AsyncLocalStorage();

/** Each message as a matcher: exact text first, then patterns with {} parts. */
const matchers = {};
function matcherFor(lang) {
  if (matchers[lang]) return matchers[lang];
  const exact = new Map();
  const patterns = [];
  for (const [k, v] of Object.entries(SERVER[lang] ?? {})) {
    if (!k.includes('{}')) { exact.set(k, v); continue; }
    const re = new RegExp(`^${k.split('{}').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)')}$`);
    patterns.push([re, v]);
  }
  return (matchers[lang] = { exact, patterns });
}

export function says(lang, english) {
  if (!english || !lang || lang === SOURCE || !SERVER[lang]) return english;
  const text = String(english);
  const { exact, patterns } = matcherFor(lang);
  if (exact.has(text)) return exact.get(text);
  for (const [re, v] of patterns) {
    const m = re.exec(text);
    if (m) return v.replace(/\{(\d)\}/g, (_, i) => says(lang, m[Number(i) + 1]) ?? '');
  }
  return text;
}

const COOKIE = 'dashi_lang';
const cookieLang = (header) => {
  const m = /(?:^|;\s*)dashi_lang=([a-z]{2,3})/.exec(String(header ?? ''));
  return m ? m[1] : null;
};

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {{ user?: { lang?: string|null }|null, orgLanguages?: object|null, platform?: object|null }} who
 */
export function langFor(req, { user = null, orgLanguages = null, platform = null } = {}) {
  const browser = String(req?.headers?.['accept-language'] ?? '').split(',').map((x) => x.split(';')[0].trim()).filter(Boolean);
  return resolveLanguage({ user: user?.lang ?? null, org: orgLanguages ? { languages: orgLanguages } : null, stored: cookieLang(req?.headers?.cookie), browser, platform });
}

/** A language for someone who isn't here (an email): their pick, else their org's or the platform's default. */
export function langOfPerson({ user = null, orgLanguages = null, platform = null } = {}) {
  return resolveLanguage({ user: user?.lang ?? null, org: orgLanguages ? { languages: orgLanguages } : null, platform });
}

const mailers = {};
export function mailText(lang) {
  const id = CATALOGUES[lang] ? lang : SOURCE;
  return (mailers[id] ??= translator(id, id === SOURCE ? [en] : [CATALOGUES[id], en], localeFor(id, 'CA')));
}

export const withLang = (lang, fn) => store.run({ lang }, fn);
/** Settle the current request's language once it is known who is asking. */
export const setLang = (lang) => { const st = store.getStore(); if (st && lang) st.lang = lang; };
export const currentLang = () => store.getStore()?.lang ?? SOURCE;
export { COOKIE as LANG_COOKIE };
