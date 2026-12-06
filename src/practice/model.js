/**
 * Communities of Practice (Tamarack stage 4): looser ties than a project team. Member orgs
 * meet around a theme, learn at the kitchen table, and share supports and tools. Everything
 * here is the plugin's own document, `practice`; it never writes another plugin's documents.
 *
 *   networks   { id: { id, name, colour, about } }             the networks CoPs sit in (optional)
 *   cops       { id: { id, name, networkId, theme, about, rhythm, status, stewards: [text],
 *                      supports: [{ id, kind, title, url?, cartId? }],
 *                      gatherings: [{ id, date, title, kitId?, notes }], example, source } }
 *   members    { id: { id, name, town, province, lat, lng, about, networks: [ids], cops: [ids],
 *                      since, url, tags: [text], links: [{ kind, name }], example, source, importId? } }
 *   kits       { id: { id, title, about, minutes, steps: [{ title, minutes, prompt }],
 *                      cartId?, copIds: [ids], example } }     kitchen-table gathering kits
 *   imports    [{ id, at, file, by, added: [ids], updated: { id: previous }, skipped, rows }]
 *
 * Graph-friendly on purpose: every member, CoP and network has a stable id, and members carry
 * plain-text tags and typed links (fund, project, person) that a fact adapter can read later.
 */
import { uid } from '../core/ops.js';

export const blankPractice = () => ({ version: 1, networks: {}, cops: {}, members: {}, kits: {}, imports: [] });

export function migratePractice(doc) {
  const d = { ...blankPractice(), ...(doc ?? {}) };
  for (const k of ['networks', 'cops', 'members', 'kits']) d[k] = { ...(d[k] ?? {}) };
  d.imports = Array.isArray(d.imports) ? d.imports.slice(-20) : [];
  for (const c of Object.values(d.cops)) { c.supports ??= []; c.gatherings ??= []; c.stewards ??= []; }
  for (const m of Object.values(d.members)) { m.networks ??= []; m.cops ??= []; m.tags ??= []; m.links ??= []; }
  for (const k of Object.values(d.kits)) { k.steps ??= []; k.copIds ??= []; }
  return d;
}

export const newId = (prefix) => uid(prefix);

/** Kinds of support a CoP can offer, and kinds of tie between members. */
export const SUPPORT_KINDS = ['tool', 'cart', 'link', 'person'];
export const LINK_KINDS = ['fund', 'project', 'person'];
export const RHYTHMS = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'asNeeded'];

/** Lower case, no accents, single spaces: for matching names a spreadsheet spells its own way. */
export const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Members of a CoP, and the CoPs of a network, worked out from the members' own lists. */
export const membersOf = (doc, copId) => Object.values(doc.members).filter((m) => m.cops.includes(copId));
export const copsOf = (doc, networkId) => Object.values(doc.cops).filter((c) => c.networkId === networkId);
export const nextGathering = (cop, today = new Date().toISOString().slice(0, 10)) =>
  cop.gatherings.filter((g) => g.date && g.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;

/** Canada's provinces and territories: codes, English and French names, for the importer. */
export const PROVINCES = {
  NL: ['Newfoundland and Labrador', 'Terre-Neuve-et-Labrador', 'newfoundland', 'labrador', 'nfld', 'tnl'],
  PE: ['Prince Edward Island', 'Île-du-Prince-Édouard', 'pei', 'ipe'],
  NS: ['Nova Scotia', 'Nouvelle-Écosse', 'ne'],
  NB: ['New Brunswick', 'Nouveau-Brunswick'],
  QC: ['Quebec', 'Québec', 'que', 'pq'],
  ON: ['Ontario', 'ont'],
  MB: ['Manitoba', 'man'],
  SK: ['Saskatchewan', 'sask'],
  AB: ['Alberta', 'alta'],
  BC: ['British Columbia', 'Colombie-Britannique', 'cb'],
  YT: ['Yukon', 'yk'],
  NT: ['Northwest Territories', 'Territoires du Nord-Ouest', 'nwt', 'tno'],
  NU: ['Nunavut', 'nvt'],
};
/** @type {Map<string, string>} */
const provinceIndex = new Map(Object.entries(PROVINCES).flatMap(([code, names]) => [[fold(code), code], ...names.map((n) => /** @type {[string, string]} */ ([fold(n), code]))]).map((p) => /** @type {[string, string]} */ (p)));
export const provinceCode = (s) => provinceIndex.get(fold(s)) ?? null;
export const provinceName = (code) => PROVINCES[code]?.[0] ?? code;

/**
 * The spreadsheet's columns, in order: what the importer page sets out and the template holds.
 * `aliases` are other headers people use (English and French); `many` columns take several
 * values separated by semicolons.
 */
export const COLUMNS = [
  { id: 'name', required: true, aliases: ['org', 'organisation', 'organization', 'org name', 'organisation name', 'organization name', 'member', 'nom', 'organisme', 'nom de lorganisme'], example: ['Ecology Action Centre', 'Ville de Caraquet'] },
  { id: 'town', required: 'or-coords', aliases: ['city', 'community', 'municipality', 'place', 'location', 'ville', 'municipalite', 'communaute', 'localite'], example: ['Halifax', 'Caraquet'] },
  { id: 'province', aliases: ['prov', 'province territory', 'province or territory', 'territory', 'pt', 'region', 'province ou territoire'], example: ['NS', 'Nouveau-Brunswick'] },
  { id: 'lat', aliases: ['latitude', 'y', 'lat dd'], example: ['44.65', '47.79'] },
  { id: 'lng', aliases: ['long', 'lon', 'longitude', 'x', 'lng dd'], example: ['-63.57', '-64.96'] },
  { id: 'about', aliases: ['description', 'desc', 'summary', 'about us', 'notes', 'a propos'], example: ['Environmental charity working on energy poverty and climate.', 'Municipalité côtière en adaptation.'] },
  { id: 'networks', many: true, aliases: ['n4c', 'network', 'network for change', 'networks for change', 'reseau', 'reseaux', 'reseau pour le changement'], example: ['Climate Transitions; Wealth Building', 'Climate Transitions'] },
  { id: 'cops', many: true, aliases: ['cop', 'cops', 'community of practice', 'communities of practice', 'communaute de pratique', 'communautes de pratique', 'cdp'], example: ['Municipal Adaptation CoP; Community wealth building circle', 'Cohorte ClimatIC'] },
  { id: 'since', aliases: ['member since', 'joined', 'year', 'year joined', 'membre depuis', 'annee'], example: ['2023', '2023'] },
  { id: 'url', aliases: ['website', 'web', 'site', 'link', 'site web', 'lien'], example: ['https://ecologyaction.ca', ''] },
  { id: 'links', many: true, aliases: ['connections', 'dashi connections', 'ties', 'links', 'liens', 'connexions'], example: ['fund: Atlantic Shoreline Fund; project: Atlantic energy poverty study', 'person: Shared planner with Ville de Gatineau'] },
  { id: 'tags', many: true, aliases: ['tag', 'keywords', 'themes', 'mots cles', 'etiquettes'], example: ['energy poverty; coastal', 'côtier'] },
];
export const columnById = Object.fromEntries(COLUMNS.map((c) => [c.id, c]));
