/**
 * Federations (alpha 0.6 "Networks", d 2026-11-28): a hub org and the orgs
 * under it, in named levels: a national office, its regions, their local
 * offices or branches. Each branch stays its own org with its own documents.
 * The hub publishes things down (a brand kit, a plan framework, a campaign,
 * a course); branches adopt them as linked copies and choose what to share
 * up. Pure: no storage, no DOM, so the server, the Hub plugin and the tests
 * share it.
 *
 *   hub doc (owned by the hub org's Hub plugin) = {
 *     version,
 *     name,                                   the federation's name
 *     levels: [{ id, name, plural }],         top down, 2 to 4 of them
 *     units: { id: Unit },                    every office or branch
 *     costShare: { mode, programs: { id: Program } },
 *     brand: { locked: [part], kit: { palette, logo, fonts, tone } },
 *     published: { id: Item },                what the hub has sent down
 *   }
 *   Unit    = { id, name, levelId, parentId | null, orgId | null, city, programId | null }
 *             orgId null = a grouping only (a region without its own Dashi org)
 *   Program = { id, name, pct, tiers?: [{ upTo, pct }] }   a subsidy: the hub pays pct% of the plan
 *             tiers by annual budget, smallest first; the last tier with no upTo catches the rest
 *   Item    = { id, kind, title, version, at, payload }     kind from a plugin's network.down
 *   Adopted (on the branch) = { [itemId]: { version, at } }
 */
import { PLUGINS } from '../plugins.js';

export const HUB_VERSION = 1;
export const COST_SHARE_MODES = [
  { id: 'hub', label: 'The hub pays for every branch' },
  { id: 'branch', label: 'Each branch pays its own plan' },
  { id: 'shared', label: 'The hub pays a share through a subsidy program; the branch pays the rest' },
];
export const BRAND_PARTS = [
  { id: 'logo', label: 'Logo' },
  { id: 'palette', label: 'Colours' },
  { id: 'fonts', label: 'Type' },
  { id: 'photos', label: 'Photos' },
  { id: 'name', label: 'Local name' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'pageOrder', label: 'Page order' },
];
/** d (2026-11-28): logo and palette locked; photos, local name, contacts and page order free. */
export const DEFAULT_LOCKED = ['logo', 'palette', 'fonts'];

export const blankHub = (name = 'Our federation') => ({
  version: HUB_VERSION,
  name,
  levels: [
    { id: 'national', name: 'National office', plural: 'National office' },
    { id: 'region', name: 'Region', plural: 'Regions' },
    { id: 'local', name: 'Branch', plural: 'Branches' },
  ],
  units: {},
  costShare: { mode: 'branch', programs: {} },
  brand: { locked: [...DEFAULT_LOCKED], kit: {} },
  published: {},
});

export function migrateHub(doc) {
  const d = { ...blankHub(), ...(doc ?? {}) };
  // Who pays for which plan: a mode and subsidy percentages, never payment details.
  d.costShare = { mode: 'branch', programs: {}, ...(d.costShare ?? {}) };
  d.brand = { locked: [...DEFAULT_LOCKED], kit: {}, ...(d.brand ?? {}) };
  d.version = HUB_VERSION;
  return d;
}

/* ----------------------------------------------------------------- levels */

/** Problems with a set of levels, as plain sentences: [] when they are fine. */
export function checkLevels(levels) {
  const out = [];
  if (!Array.isArray(levels) || levels.length < 2) out.push('A federation needs at least two levels: the hub and its branches.');
  if (levels?.length > 4) out.push('Four levels at most: deeper trees are hard to steer and to read.');
  const ids = new Set();
  for (const l of levels ?? []) {
    if (!l?.id || !l?.name) out.push('Every level needs a name.');
    else if (ids.has(l.id)) out.push(`Two levels share the id "${l.id}".`);
    ids.add(l?.id);
  }
  return out;
}

export const levelIndex = (doc, levelId) => doc.levels.findIndex((l) => l.id === levelId);
export const levelOf = (doc, unit) => doc.levels.find((l) => l.id === unit?.levelId) ?? null;

/** Problems with the unit tree: each unit sits one level under its parent, and the top level has no parent. */
export function checkUnits(doc) {
  const out = [];
  for (const u of Object.values(doc.units)) {
    const i = levelIndex(doc, u.levelId);
    if (i < 0) { out.push(`${u.name}: its level "${u.levelId}" isn't one of the federation's levels.`); continue; }
    if (i === 0) { if (u.parentId) out.push(`${u.name}: the top level has no parent.`); continue; }
    const p = doc.units[u.parentId];
    if (!p) out.push(`${u.name}: needs a parent at the ${doc.levels.at(i - 1).name.toLowerCase()} level.`);
    else if (levelIndex(doc, p.levelId) !== i - 1) out.push(`${u.name}: sits under ${p.name}, which isn't one level up.`);
  }
  return out;
}

/** The units directly under a unit (or the top units, for null), by name. */
export const childrenOf = (doc, parentId) => Object.values(doc.units).filter((u) => (u.parentId ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name));

/** Every unit under a unit, at any depth. */
export function unitsUnder(doc, id) {
  const out = [];
  const walk = (pid) => { for (const c of childrenOf(doc, pid)) { out.push(c); walk(c.id); } };
  walk(id);
  return out;
}

/** The path from the top down to a unit: [national, region, unit]. */
export function pathOf(doc, id) {
  const out = [];
  for (let u = doc.units[id], guard = 0; u && guard < 8; u = doc.units[u.parentId], guard++) out.unshift(u);
  return out;
}

/** How many units sit at each level, for a header: [{ level, n }]. */
export const levelCounts = (doc) => doc.levels.map((level) => ({ level, n: Object.values(doc.units).filter((u) => u.levelId === level.id).length }));

/* ------------------------------------------------------------- cost share */

/** The share a program pays, as a percent, for a branch with this annual budget. */
export function programPct(program, budget = null) {
  if (!program) return 0;
  const tiers = (program.tiers ?? []).slice().sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  if (tiers.length && budget != null) {
    const t = tiers.find((x) => x.upTo == null || budget <= x.upTo);
    if (t) return clampPct(t.pct);
  }
  return clampPct(program.pct);
}
const clampPct = (p) => Math.max(0, Math.min(100, Number(p) || 0));

/**
 * Who pays what for one branch's monthly plan price, in whole cents:
 * { hub, branch, pct }. mode 'hub' = hub pays all; 'branch' = branch pays
 * all; 'shared' = the branch's subsidy program decides (none = branch pays).
 */
export function splitFor(doc, unit, monthly, { budget = null } = {}) {
  const cents = Math.round((Number(monthly) || 0) * 100);
  const mode = doc.costShare?.mode ?? 'branch';
  const pct = mode === 'hub' ? 100 : mode === 'shared' ? programPct(doc.costShare.programs?.[unit?.programId], budget) : 0;
  const hub = Math.round((cents * pct) / 100);
  return { hub, branch: cents - hub, pct };
}

/**
 * What the hub pays each month across every branch with an org, in cents: { total, rows }.
 * @param {any} doc
 * @param {(unit: any) => number} priceOf
 * @param {(unit: any) => number | null} [budgetOf]
 */
export function hubBill(doc, priceOf, budgetOf = (_unit) => null) {
  const rows = Object.values(doc.units).filter((u) => u.orgId && levelIndex(doc, u.levelId) > 0).map((u) => ({ unit: u, ...splitFor(doc, u, priceOf(u), { budget: budgetOf(u) }) }));
  return { total: rows.reduce((s, r) => s + r.hub, 0), rows };
}

/* ------------------------------------------------------ publishing down */

/** What each plugin can publish down and share up, from its `network` declaration. */
export function networkCaps(plugins = PLUGINS) {
  const down = new Map(), up = new Map();
  for (const p of plugins) {
    for (const k of p.network?.down ?? []) down.set(k, p.id);
    for (const k of p.network?.up ?? []) up.set(k, p.id);
  }
  return { down, up };
}

/** Publishes (or re-publishes) an item down; each new publish bumps its version. Returns the item. */
export function publishDown(doc, { id, kind, title, payload }, { now = new Date().toISOString() } = {}) {
  const { down } = networkCaps();
  if (!down.has(kind)) throw new Error(`Nothing publishes "${kind}" down. Try ${[...down.keys()].join(', ')}.`);
  const was = doc.published[id];
  const item = { id, kind, title: String(title ?? was?.title ?? kind), version: (was?.version ?? 0) + 1, at: now, payload: payload ?? was?.payload ?? null };
  doc.published[id] = item;
  return item;
}

/**
 * Where a branch stands on one published item: 'new' (never adopted),
 * 'current', or 'behind' (the hub has published a newer version).
 */
export function adoptState(item, adopted) {
  const a = adopted?.[item.id];
  if (!a) return 'new';
  return a.version >= item.version ? 'current' : 'behind';
}

/** Records a branch taking the current version of an item. Returns the new adopted map. */
export const adopt = (adopted, item, now = new Date().toISOString()) => ({ ...(adopted ?? {}), [item.id]: { version: item.version, at: now } });

/** A branch's view of everything published down: [{ item, state }], what needs a look first. */
export function inbox(doc, adopted) {
  const rank = { behind: 0, new: 1, current: 2 };
  return Object.values(doc.published).map((item) => ({ item, state: adoptState(item, adopted) })).sort((a, b) => rank[a.state] - rank[b.state] || String(b.item.at).localeCompare(String(a.item.at)));
}

/**
 * A branch's brand: the hub's kit with the branch's own choices laid over
 * it, except for locked parts, which always come from the hub.
 */
export function brandFor(doc, local = {}) {
  const locked = new Set(doc.brand?.locked ?? DEFAULT_LOCKED);
  const out = { ...(doc.brand?.kit ?? {}) };
  for (const [k, v] of Object.entries(local ?? {})) if (!locked.has(k)) out[k] = v;
  return out;
}

/* ------------------------------------------------------ plan alignment */

/**
 * How a branch's plan lines up with the national framework. National
 * objectives arrive with the published framework; a branch objective aligns
 * to one with `alignsTo`. Returns { rows: [{ national, local: [nodes] }], loose: [nodes] }:
 * national objectives with the branch objectives under each, and branch
 * objectives that align to nothing (local priorities, which is fine).
 */
export function alignment(framework, branchStrategy) {
  const national = (framework?.objectives ?? []);
  const mine = Object.values(branchStrategy?.nodes ?? {}).filter((n) => n.type === 'objective');
  const rows = national.map((o) => ({ national: o, local: mine.filter((n) => n.alignsTo === o.id) }));
  const ids = new Set(national.map((o) => o.id));
  return { rows, loose: mine.filter((n) => !n.alignsTo || !ids.has(n.alignsTo)) };
}

/* ------------------------------------------------------ what travels */

/** The unit an org holds in a federation, or null. */
export const unitForOrg = (doc, orgId) => Object.values(doc?.units ?? {}).find((u) => u.orgId === orgId) ?? null;

/** Is this org the top unit of its own federation (a hub)? */
export const isHubDoc = (doc, orgId) => { const u = unitForOrg(doc, orgId); return !!u && levelIndex(doc, u.levelId) === 0; };

/**
 * The orgs above an org, nearest first, following active member → hub
 * links up (a local office → its region → the national office).
 * @param {string} orgId
 * @param {{ hubId: string, memberId: string, status: string }[]} links
 */
export function ancestorsOf(orgId, links, max = 4) {
  const out = [];
  let at = [orgId];
  for (let depth = 0; depth < max && at.length; depth++) {
    const up = links.filter((l) => l.status === 'active' && at.includes(l.memberId)).map((l) => l.hubId).filter((id) => id !== orgId && !out.includes(id));
    out.push(...new Set(up));
    at = [...new Set(up)];
  }
  return out;
}

/**
 * What a branch sees of its hub's federation: the tree (without anyone's
 * budget or program), the brand, everything published down, and only its
 * own share of the bill.
 */
export function downView(doc, unitId) {
  const units = Object.fromEntries(Object.values(doc.units).map(({ budget: _b, programId: _p, ...u }) => [u.id, u]));
  const mine = doc.units[unitId] ?? null;
  const program = doc.costShare?.programs?.[mine?.programId] ?? null;
  return {
    name: doc.name, levels: doc.levels, units, unitId, brand: doc.brand, published: doc.published,
    costShare: { mode: doc.costShare?.mode ?? 'branch', program: program ? { name: program.name, pct: programPct(program, mine?.budget ?? null) } : null },
  };
}

/** How far each published item has travelled: { [itemId]: { new, current, behind } } over the branches that joined. */
export function adoptionOf(doc, branches) {
  const out = {};
  for (const item of Object.values(doc.published)) {
    const t = { new: 0, current: 0, behind: 0 };
    for (const b of branches) if (b.joined) t[adoptState(item, b.adopted)]++;
    out[item.id] = t;
  }
  return out;
}

/* ------------------------------------------------------ roll-up */

/** Units whose values make sense to average rather than add. */
const AVERAGED = /^(%|percent|rate|score|ratio|\/10|out of \d+)$/i;

/**
 * The roll-up: each national objective with what the offices share up
 * against it. Counts add up (members, hours, dollars); percentages and
 * scores are averaged. Uses each office's latest month.
 *
 *   rollup(framework, branches) -> { rows: [{ national, mode: 'sum' | 'mean', total, target, ofTarget, aim, ofAim,
 *     months: [{ date, value }], offices: [{ unitId, objective, value, date, target, ofTarget, points }] }],
 *     sharing, notSharing, latest }
 * @param {{ objectives?: { id: string, title: string, measure?: { name: string, unit: string, target: string | number } }[] }} framework
 * @param {{ unitId: string, joined: boolean, measures?: { alignsTo: string, objective: string, name: string, unit: string, target: string | number, points: { date: string, value: number }[] }[] | null }[]} branches
 */
export function rollup(framework, branches) {
  const joined = branches.filter((b) => b.joined);
  const sharing = joined.filter((b) => Array.isArray(b.measures));
  const num = (x) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : null; };
  let latest = null;
  const rows = (framework?.objectives ?? []).map((national) => {
    const mode = AVERAGED.test(String(national.measure?.unit ?? '').trim()) ? 'mean' : 'sum';
    const offices = [];
    for (const b of sharing) {
      // One measure per office per objective: the first that lines up (an office rarely has two).
      const m = b.measures.find((x) => x.alignsTo === national.id);
      if (!m) continue;
      const last = m.points.at(-1) ?? null;
      const target = num(m.target);
      if (last && (!latest || last.date > latest)) latest = last.date;
      offices.push({ unitId: b.unitId, objective: m.objective, value: last?.value ?? null, date: last?.date ?? null, target, ofTarget: last && target ? Math.round((last.value / target) * 100) : null, points: m.points });
    }
    const reporting = offices.filter((o) => o.value != null);
    const combine = (vals) => (!vals.length ? null : mode === 'sum' ? vals.reduce((s, v) => s + v, 0) : Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10);
    const total = combine(reporting.map((o) => o.value));
    // Month by month, carrying each office's last known value forward so a late report doesn't dip the line.
    const dates = [...new Set(reporting.flatMap((o) => o.points.map((p) => p.date)))].sort();
    const months = dates.map((date) => {
      const vals = reporting.map((o) => o.points.filter((p) => p.date <= date).at(-1)?.value).filter((v) => v != null);
      return { date, value: combine(vals) };
    });
    const target = num(national.measure?.target);
    // What the reporting offices aim for between them: their own targets added up (or averaged), beside the national one.
    const aim = combine(reporting.map((o) => o.target).filter((v) => v != null));
    return { national, mode, total, target, ofTarget: total != null && target ? Math.round((total / target) * 100) : null, aim, ofAim: total != null && aim ? Math.round((total / aim) * 100) : null, months, offices };
  });
  return { rows, sharing: sharing.length, notSharing: joined.length - sharing.length, latest };
}

/* ------------------------------------------------------ setting one up */

const slugOf = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The offices under a hub, written as an indented outline, one per line:
 * no indent is the level under the hub, each deeper indent the next level.
 * A line ending in "(grouping)" is a grouping only, with no org of its own.
 *
 *   Atlantic Region
 *     Halifax
 *     Moncton
 *   Pacific (grouping)
 *     Vancouver
 *
 * Returns { offices: [{ key, name, depth, levelId, parentKey, grouping }], problems: [string] }.
 * @param {string} text
 * @param {{ id: string, name: string, plural: string }[]} levels
 */
export function parseOffices(text, levels) {
  const offices = [];
  const problems = [];
  const indents = [];           // indent width at each depth
  const lastAt = [];            // last office key at each depth
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const width = raw.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
    while (indents.length && width < indents.at(-1)) indents.pop();
    if (!indents.length || width > indents.at(-1)) indents.push(width);
    const depth = indents.length - 1;
    let name = raw.trim();
    const grouping = /\(grouping\)\s*$/i.test(name);
    if (grouping) name = name.replace(/\s*\(grouping\)\s*$/i, '').trim();
    const level = levels[depth + 1];
    if (!level) { problems.push(`Line ${i + 1}, “${name}”: deeper than your ${levels.length} levels.`); return; }
    if (depth > 0 && !lastAt[depth - 1]) { problems.push(`Line ${i + 1}, “${name}”: has nothing above it.`); return; }
    if (name.length > 80) { problems.push(`Line ${i + 1}: keep a name under 80 characters.`); return; }
    const key = `o${offices.length + 1}`;
    offices.push({ key, name, depth, levelId: level.id, parentKey: depth ? lastAt[depth - 1] : null, grouping });
    lastAt[depth] = key;
    lastAt.length = depth + 1;
  });
  if (offices.length > 300) problems.push('Up to 300 offices at a time.');
  return { offices, problems };
}

/**
 * Everything a new federation needs, before any org exists: the hub's doc
 * (units point at org slugs until the orgs are made), the orgs to create,
 * and the links (member → the nearest org above it). Pure.
 * @param {{ name: string, hubSlug: string, levels: { id: string, name: string, plural: string }[], offices: ReturnType<typeof parseOffices>['offices'], mode?: string, plans?: Record<string, string>, hubPlan?: string }} spec
 */
export function buildFederation({ name, hubSlug, levels, offices, mode = 'branch', plans = {}, hubPlan = 'network' }) {
  const doc = blankHub(name);
  doc.levels = levels.map((l) => ({ id: l.id, name: l.name, plural: l.plural || l.name }));
  doc.costShare.mode = COST_SHARE_MODES.some((m) => m.id === mode) ? mode : 'branch';
  const used = new Set([hubSlug]);
  const slugFor = (n) => {
    const base = `${hubSlug}-${slugOf(n)}`.slice(0, 40).replace(/-$/, '');
    let s = base;
    for (let k = 2; used.has(s); k++) s = `${base.slice(0, 37)}-${k}`;
    used.add(s);
    return s;
  };
  const orgs = [{ key: 'hub', slug: hubSlug, name, levelId: levels[0].id, plan: hubPlan }];
  doc.units.hub = { id: 'hub', name, levelId: levels[0].id, parentId: null, orgId: hubSlug, city: '', programId: null };
  const byKey = new Map();
  for (const o of offices) {
    const slug = o.grouping ? null : slugFor(o.name);
    const unit = { id: o.key, name: o.name, levelId: o.levelId, parentId: o.parentKey ?? 'hub', orgId: slug, city: '', programId: null };
    doc.units[o.key] = unit;
    byKey.set(o.key, unit);
    if (slug) orgs.push({ key: o.key, slug, name: `${name}: ${o.name}`, levelId: o.levelId, plan: plans[o.levelId] ?? 'basic' });
  }
  // Each org links to the nearest org above it; groupings are skipped over.
  const links = [];
  for (const o of offices) {
    const u = byKey.get(o.key);
    if (!u.orgId) continue;
    let up = doc.units[u.parentId];
    while (up && !up.orgId) up = doc.units[up.parentId];
    links.push([up?.orgId ?? hubSlug, u.orgId]);
  }
  return { doc, orgs, links };
}

/** One line about a federation for the platform admin: levels and counts. */
export function federationSummary(doc) {
  const units = Object.values(doc.units ?? {});
  return {
    name: doc.name,
    levels: levelCounts(doc).map((c) => ({ id: c.level.id, name: c.n === 1 ? c.level.name : c.level.plural, n: c.n })),
    offices: units.length,
    withOrg: units.filter((u) => u.orgId).length,
    mode: doc.costShare?.mode ?? 'branch',
    published: Object.values(doc.published ?? {}).map((i) => ({ id: i.id, kind: i.kind, title: i.title, version: i.version, at: i.at })),
  };
}
