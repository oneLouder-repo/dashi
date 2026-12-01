/**
 * Dashi's language modules (alpha 0.9). One entry per language: its name in
 * its own language, its writing direction, the region used for dates, numbers
 * and money, and whether people can pick it yet.
 *
 * status:
 *   'on'       people can pick it (the platform has switched it on)
 *   'building' its catalogue is being written; nobody can pick it yet
 *   'draft'    machine-drafted, waiting for a person to review it; hidden
 *
 * English is the source language and the fallback for every missing string.
 * A new language is a folder under src/i18n/<id>/ plus an entry here; nothing
 * else in the code needs to change.
 */
export const LANGUAGES = [
  { id: 'en', name: 'English', english: 'English', dir: 'ltr', region: 'CA', status: 'on' },
  { id: 'fr', name: 'Français', english: 'French', dir: 'ltr', region: 'CA', status: 'draft' },
];

export const SOURCE = 'en';

export const languageOf = (id) => LANGUAGES.find((l) => l.id === id) ?? null;

/**
 * The languages people can pick on this platform. A language whose catalogue
 * is ready ('on') is offered unless the platform admin switched it off; a
 * 'draft' one only once the platform admin switches it on (to test it); one
 * still 'building' never. English is always offered.
 * `platform` is the platform admin's setting: { default, on: { fr: true } }.
 */
export function pickable(platform = null) {
  const on = platform?.on ?? {};
  return LANGUAGES.filter((l) => l.id === SOURCE || (l.status === 'on' ? on[l.id] !== false : l.status === 'draft' && on[l.id] === true)).map((l) => l.id);
}

/** The platform's default language: the admin's pick if it can be picked, else English. */
export const platformDefault = (platform = null, on = pickable(platform)) => (on.includes(platform?.default) ? platform.default : SOURCE);

/**
 * An org's language settings, cleaned: { default, allowed[] }, each only from
 * the pickable languages. An org that never set them allows every pickable
 * language and defaults to the platform's default.
 */
export function orgLanguages(org, on = pickable(), platform = null) {
  const set = org?.languages ?? {};
  let allowed = Array.isArray(set.allowed) ? set.allowed.filter((id) => on.includes(id)) : [...on];
  if (!allowed.length) allowed = [SOURCE];
  const pdef = platformDefault(platform, on);
  const def = allowed.includes(set.default) ? set.default : allowed.includes(pdef) ? pdef : allowed.includes(SOURCE) ? SOURCE : allowed[0];
  if (!allowed.includes(def)) allowed.unshift(def);
  return { default: def, allowed };
}

/** The base language of a browser tag: 'fr-CA' → 'fr'. */
const base = (tag) => String(tag ?? '').toLowerCase().split(/[-_]/)[0];

/**
 * Which language to show, in this order: the person's own pick, the org's
 * default, the platform's default, then (when neither was ever set) the
 * browser's languages, then English. A pick only counts if the org allows it;
 * the org only allows languages the platform offers.
 */
export function resolveLanguage({ user = null, org = null, stored = null, browser = [], platform = null, on = pickable(platform) } = {}) {
  const { default: def, allowed } = orgLanguages(org, on, platform);
  const ok = (id) => id && allowed.includes(id);
  if (ok(user)) return user;
  // Someone not signed in (a public site visitor) keeps the pick they made on this device.
  if (!user && ok(stored)) return stored;
  if (org?.languages?.default || platform?.default) return def;
  for (const tag of browser ?? []) if (ok(base(tag))) return base(tag);
  return def;
}

/** The locale tag for dates, numbers and money: language plus the org's region, e.g. 'fr-CA'. */
export function localeFor(lang, region) {
  const l = languageOf(lang) ?? languageOf(SOURCE);
  const r = /^[A-Z]{2}$/.test(region ?? '') ? region : l.region;
  return r ? `${l.id}-${r}` : l.id;
}
