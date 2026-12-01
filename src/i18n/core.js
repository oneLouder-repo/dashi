/**
 * The translation engine, with no browser or server parts, so the app, the
 * server and the tests share it (alpha 0.9). src/i18n/index.js wires it to the
 * person's language in the browser; server code calls translator() directly.
 *
 * A catalogue is a flat object of keys, named area.place.thing:
 *   'shell.top.search': 'Search'
 *   'home.greeting': 'Good morning, {name}'
 *   'place.count': { one: '{n} place', other: '{n} places' }
 *
 * A plural entry picks its form with Intl.PluralRules for the language, so
 * French counts 0 and 1 as singular and English counts only 1. Forms are the
 * CLDR names: zero, one, two, few, many, other; 'other' is always required.
 * A string can also offer an exact form for zero with '=0'.
 */

const rulesCache = new Map();
const rules = (lang) => {
  if (!rulesCache.has(lang)) rulesCache.set(lang, new Intl.PluralRules(lang));
  return rulesCache.get(lang);
};

/** Fill {slots} from vars. A number slot is written for the locale (1 234 in French). */
export function fill(text, vars, locale) {
  if (!vars || !text.includes('{')) return text;
  return text.replace(/\{(\w+)\}/g, (all, name) => {
    if (!(name in vars) || vars[name] == null) return all;
    const v = vars[name];
    return typeof v === 'number' ? v.toLocaleString(locale) : String(v);
  });
}

/** Pick the plural form of an entry for a count. */
export function pluralForm(entry, n, lang) {
  if (typeof entry === 'string') return entry;
  if (n === 0 && entry['=0'] != null) return entry['=0'];
  const form = rules(lang).select(n);
  return entry[form] ?? entry.other ?? '';
}

/**
 * A t() for one language. `chain` is the catalogues to look in, in order,
 * ending with English. A key missing everywhere comes back as the key itself
 * (the key test stops that reaching anyone).
 */
export function translator(lang, chain, locale = lang) {
  const t = (key, vars) => {
    let entry;
    for (const cat of chain) {
      if (cat && cat[key] != null) { entry = cat[key]; break; }
    }
    if (entry == null) return key;
    const n = vars && typeof vars.n === 'number' ? vars.n : null;
    const text = typeof entry === 'string' ? entry : pluralForm(entry, n ?? 0, lang);
    return fill(text, vars, locale);
  };
  t.has = (key) => chain.some((cat) => cat && cat[key] != null);
  t.lang = lang;
  t.locale = locale;
  return t;
}

/** The {slots} a catalogue entry uses, sorted, for the parity test. */
export function slotsOf(entry) {
  const texts = typeof entry === 'string' ? [entry] : Object.values(entry ?? {});
  const out = new Set();
  for (const s of texts) for (const m of String(s).matchAll(/\{(\w+)\}/g)) out.add(m[1]);
  return [...out].sort();
}

/** Merge area catalogues into one, refusing a key defined twice. */
export function merge(...areas) {
  const out = {};
  for (const area of areas) {
    for (const [k, v] of Object.entries(area)) {
      if (k in out) throw new Error(`i18n: key "${k}" is defined twice`);
      out[k] = v;
    }
  }
  return out;
}
