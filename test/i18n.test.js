// Alpha 0.9 (i18n): the translation engine, language choice, and the guards that keep catalogues whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, globSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Linter } from 'eslint';
import { translator, fill, slotsOf, merge } from '../src/i18n/core.js';
import { LANGUAGES, resolveLanguage, orgLanguages, localeFor } from '../src/i18n/languages.js';
import { t, fmt, locale, currentLanguage } from '../src/i18n/index.js';
import en from '../src/i18n/en/index.js';
import i18nRules from '../scripts/eslint-i18n.js';
import * as espree from 'espree';
import * as eslintScope from 'eslint-scope';
import { I18N_DONE } from '../src/i18n/done.js';

const CAT_EN = { 'x.hello': 'Hello, {name}', 'x.count': { one: '{n} place', other: '{n} places' }, 'x.items': { '=0': 'No items', one: '{n} item', other: '{n} items' }, 'x.only': 'Only in English' };
const CAT_FR = { 'x.hello': 'Bonjour, {name}', 'x.count': { one: '{n} lieu', other: '{n} lieux' }, 'x.items': { '=0': 'Aucun élément', one: '{n} élément', other: '{n} éléments' } };

test('t() fills slots, picks plurals by language, and falls back to English', () => {
  const tEn = translator('en', [CAT_EN], 'en-CA');
  const tFr = translator('fr', [CAT_FR, CAT_EN], 'fr-CA');
  assert.equal(tEn('x.hello', { name: 'Rosa' }), 'Hello, Rosa');
  assert.equal(tFr('x.hello', { name: 'Rosa' }), 'Bonjour, Rosa');
  assert.equal(tEn('x.count', { n: 1 }), '1 place');
  assert.equal(tEn('x.count', { n: 0 }), '0 places', 'English: 0 is plural');
  assert.equal(tFr('x.count', { n: 0 }), '0 lieu', 'French: 0 is singular');
  assert.equal(tFr('x.count', { n: 1 }), '1 lieu');
  assert.equal(tFr('x.count', { n: 2 }), '2 lieux');
  assert.equal(tFr('x.count', { n: 1500 }), '1 500 lieux', 'numbers in slots follow the locale');
  assert.equal(tFr('x.items', { n: 0 }), 'Aucun élément', '=0 wins over the plural rule');
  assert.equal(tFr('x.only'), 'Only in English', 'a missing French string shows English');
  assert.equal(tFr('x.nope'), 'x.nope');
  assert.ok(tFr.has('x.only') && !tFr.has('x.nope'));
  assert.equal(fill('{a} and {b}', { a: 'x' }), 'x and {b}', 'an unfilled slot stays visible');
  assert.deepEqual(slotsOf({ one: '{n} {thing}', other: '{n} {thing}s' }), ['n', 'thing']);
  assert.throws(() => merge({ a: '1' }, { a: '2' }), /defined twice/);
});

test('the language is the person’s pick, then the org default, then the browser, then English', () => {
  const on = ['en', 'fr'];
  assert.equal(resolveLanguage({ on }), 'en');
  assert.equal(resolveLanguage({ browser: ['fr-CA', 'en'], on }), 'fr');
  assert.equal(resolveLanguage({ user: 'fr', on }), 'fr');
  assert.equal(resolveLanguage({ user: 'fr', org: { languages: { default: 'en', allowed: ['en'] } }, on }), 'en', 'a pick the org doesn’t allow doesn’t count');
  assert.equal(resolveLanguage({ org: { languages: { default: 'fr', allowed: ['en', 'fr'] } }, browser: ['en-US'], on }), 'fr', 'an org default beats the browser');
  assert.equal(resolveLanguage({ stored: 'fr', on }), 'fr', 'a visitor keeps their pick on this device');
  assert.equal(resolveLanguage({ user: 'en', stored: 'fr', on }), 'en', 'a signed-in person’s account wins over the device');
  assert.equal(resolveLanguage({ user: 'fr', on: ['en'] }), 'en', 'a language the platform hasn’t switched on can’t be picked');
  assert.deepEqual(orgLanguages({ languages: { default: 'de', allowed: ['de'] } }, on), { default: 'en', allowed: ['en'] });
  assert.deepEqual(orgLanguages(null, on), { default: 'en', allowed: ['en', 'fr'] });
  assert.equal(localeFor('fr'), 'fr-CA');
  assert.equal(localeFor('en', 'US'), 'en-US');
  assert.equal(localeFor('zz'), 'en-CA');
});

test('in Node, pages’ helpers are English with Canadian formats', () => {
  assert.equal(currentLanguage(), 'en');
  assert.equal(locale(), 'en-CA');
  assert.equal(t('core.language'), 'Language');
  assert.equal(fmt.number(1234.5), '1,234.5');
  assert.equal(fmt.money(1250), '$1,250.00');
  assert.equal(fmt.date('2026-12-01T15:00:00Z', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }), 'Dec 1, 2026');
  assert.equal(fmt.list(['Plan', 'Web', 'Listen']), 'Plan, Web and Listen');
});

// --- Guards: catalogues stay whole as plugins move over ---------------------------------

const dir = (lang) => new URL(`../src/i18n/${lang}/`, import.meta.url);
// data.js and packs.js hold French for data (lenses, AI profiles), keyed by English text, so English has none.
const areasOf = (lang) => readdirSync(dir(lang)).filter((f) => f.endsWith('.js') && f !== 'index.js' && f !== 'data.js' && f !== 'packs.js').sort();

test('every language has the same area files as English, each listed in its index', () => {
  const enAreas = areasOf('en');
  for (const { id } of LANGUAGES) {
    assert.deepEqual(areasOf(id), enAreas, `${id} has the same area files as English`);
    const index = readFileSync(new URL('index.js', dir(id)), 'utf8');
    for (const f of enAreas) assert.ok(index.includes(`'./${f}'`), `${id}/index.js imports ${f}`);
  }
});

test('every language has English’s keys, slots and plural forms, and nothing extra', async () => {
  for (const { id } of LANGUAGES.filter((l) => l.id !== 'en')) {
    const cat = (await import(`../src/i18n/${id}/index.js`)).default;
    for (const [k, v] of Object.entries(en)) {
      if (typeof v === 'object') assert.ok(v.other != null, `en ${k} has an "other" form`);
      if (cat[k] == null) continue; // Missing = falls back to English; the completeness score counts it.
      assert.deepEqual(slotsOf(cat[k]), slotsOf(v), `${id} ${k} uses the same {slots} as English`);
      assert.equal(typeof cat[k], typeof v, `${id} ${k} is plural if English is`);
      if (typeof cat[k] === 'object') assert.ok(cat[k].other != null, `${id} ${k} has an "other" form`);
    }
    for (const k of Object.keys(cat)) assert.ok(k in en, `${id} key ${k} exists in English`);
    if (LANGUAGES.find((l) => l.id === id).status === 'on') {
      const missing = Object.keys(en).filter((k) => cat[k] == null);
      assert.deepEqual(missing, [], `${id} is switched on, so every string is translated`);
    }
  }
});

test('lens and taxonomy text has French, and every French entry still matches a lens', async () => {
  const { localiseText, LENS_FILES } = await import('../src/lenses/index.js');
  const texts = new Set();
  for (const f of ['taxonomy', ...LENS_FILES]) localiseText(JSON.parse(readFileSync(new URL(`../src/lenses/${f}.json`, import.meta.url), 'utf8')), (s) => { texts.add(s); return s; });
  for (const { id } of LANGUAGES.filter((l) => l.id !== 'en')) {
    let data;
    try { data = (await import(`../src/i18n/${id}/data.js`)).default; } catch { continue; }
    for (const k of Object.keys(data)) assert.ok(texts.has(k), `${id}/data.js: "${k.slice(0, 60)}" no longer appears in a lens file`);
    if (LANGUAGES.find((l) => l.id === id).status === 'on') for (const s of texts) assert.ok(data[s], `${id}/data.js has no text for "${s.slice(0, 60)}"`);
  }
});

test('a translated file never hides t() behind a local t', () => {
  const files = [...new Set(I18N_DONE.flatMap((g) => globSync(g)))];
  const hidden = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'module', loc: true, range: true });
    for (const scope of eslintScope.analyze(ast, { ecmaVersion: 2024, sourceType: 'module' }).scopes) {
      for (const ref of scope.references) {
        const def = ref.identifier.name === 't' && ref.resolved?.defs[0];
        if (!def || def.type === 'ImportBinding') continue;
        const at = src.slice(ref.identifier.range[0], ref.identifier.range[0] + 60);
        if (/^t\(\s*['`][a-z]+\.[\w.-]+['`]/.test(at)) hidden.push(`${f}:${ref.identifier.loc.start.line}`);
      }
    }
  }
  assert.deepEqual(hidden, [], 'these t(key) calls reach a local t, not the translator');
});

test('every key the code asks for exists in English, under its area’s prefix', () => {
  const files = execFileSync('git', ['ls-files', 'src', 'server'], { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.js') && !f.startsWith('src/i18n/'));
  const used = new Set();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-z][\w-]*(?:\.[\w-]+)+)'/g)) used.add(m[1]);
  const missing = [...used].filter((k) => en[k] == null);
  assert.deepEqual(missing, [], 'keys used in code but missing from the English catalogue');
  for (const area of areasOf('en')) {
    const prefix = area.replace(/\.js$/, '');
    const own = readFileSync(new URL(area, dir('en')), 'utf8');
    for (const m of own.matchAll(/^\s*'([^']+)':/gm)) assert.ok(m[1].startsWith(`${prefix}.`), `${area}: key ${m[1]} starts with "${prefix}."`);
  }
});

test('dates and numbers in the app use the page’s locale, not a fixed one', () => {
  const files = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.js') && !f.startsWith('src/i18n/'));
  const fixed = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/\.toLocale(String|DateString|TimeString)\((\)|'[a-z]{2}(-[A-Z]{2})?'|undefined|\[\])/.test(line)) fixed.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(fixed, [], 'use locale() from src/i18n/index.js (or fmt) for dates and numbers');
});

test('lint refuses inline interface text in translated files', () => {
  const linter = new Linter({ configType: 'flat' });
  const config = [{ languageOptions: { ecmaVersion: 2024, sourceType: 'module' }, plugins: { i18n: i18nRules }, rules: { 'i18n/no-literal-text': 'error' } }];
  const bad = linter.verify("h('button', { title: 'Save it' }, 'Save'); h('p', {}, `Hi ${name}`);", config);
  assert.equal(bad.length, 3);
  const ok = linter.verify("h('button', { title: t('x.save'), class: 'btn btn-sm' }, t('x.save'), ' · ', icon('x'));", config);
  assert.deepEqual(ok, []);
});

test('every data-i18n key written in a page’s HTML exists in English', () => {
  const pages = readdirSync('.').filter((f) => f.endsWith('.html'));
  const keys = pages.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/data-i18n="([^"]+)"/g)].map((m) => [f, m[1]]));
  assert.ok(keys.length >= 5);
  for (const [f, k] of keys) assert.ok(k in en, `${f}: ${k} is not in the English catalogue`);
});

test('a public site speaks its org’s language, not the visitor’s browser', () => {
  const on = ['en', 'fr'];
  const org = { languages: { default: 'fr', allowed: ['en', 'fr'] } };
  assert.equal(resolveLanguage({ org, on }), 'fr');
  assert.equal(resolveLanguage({ org: { languages: { allowed: ['en', 'fr'] } }, on }), 'en');
});

test('the French for AI profiles matches text the profiles still have', async () => {
  const { PACKS } = await import('../src/ai/profiles.js');
  const fr = (await import('../src/i18n/fr/packs.js')).default;
  const all = new Set();
  const walk = (v) => { if (typeof v === 'string') all.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(PACKS);
  for (const k of Object.keys(fr)) assert.ok(all.has(k), `packs.js: "${k.slice(0, 50)}" is no longer in src/ai/profiles.js`);
});
