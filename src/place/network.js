/**
 * Connections and gaps (Tamarack stage 3): what the graph knows about a
 * network of orgs on the map, worked out from Rhizome's facts and Place's pins.
 *
 *   orgs     every pinned actor (one per org on the map), except the hub
 *            (an actor of kind 'agent', which links to everything)
 *   groups   the things orgs belong to without being on the map themselves:
 *            a community of practice, the network it is part of, a fund.
 *            An org is in a group when a link joins them directly, or when a
 *            group it is in is part of that group (member → CoP → network).
 *   ties     links straight between two orgs: a shared project or person
 *
 * From those it finds, for one org, its direct ties, the groups it shares
 * and the orgs it could meet (shared groups, no tie yet, nearest first);
 * and for the whole network, gaps: regions a network has no members in,
 * groups with no funded member, groups of one, and orgs with no tie or
 * funder at all. Pure: no storage, no DOM, so tests use it as is.
 */
import { geoOfPin } from './model.js';

/** Canada's regions, for regional gaps. Province codes come from the places' tags. */
export const REGIONS = [
  { id: 'atlantic', provinces: ['NL', 'PE', 'NS', 'NB'] },
  { id: 'quebec', provinces: ['QC'] },
  { id: 'ontario', provinces: ['ON'] },
  { id: 'prairies', provinces: ['MB', 'SK', 'AB'] },
  { id: 'bc', provinces: ['BC'] },
  { id: 'north', provinces: ['YT', 'NT', 'NU'] },
];
const regionOfProvince = Object.fromEntries(REGIONS.flatMap((r) => r.provinces.map((p) => [p, r.id])));

/** A rough region from a point, for places with no province tag. Canada only; elsewhere null. */
export function regionOfPoint(g) {
  if (!g || g.lat < 41.5 || g.lat > 84 || g.lng < -141.5 || g.lng > -52) return null;
  if (g.lat >= 60) return 'north';
  if (g.lng < -120) return 'bc';
  if (g.lng < -95) return 'prairies';
  if (g.lng < -79.5) return g.lat > 52 ? 'quebec' : 'ontario';
  if (g.lng < -64.5) return g.lng < -69 || g.lat > 48 ? 'quebec' : 'atlantic';
  return 'atlantic';
}

/** Kilometres between two points (haversine). */
export function km(a, b) {
  if (!a || !b) return Infinity;
  const r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(s)));
}

/** What sort of group an actor is, from its category on the map. */
export const groupSort = (category) => (category === 'resource' ? 'fund' : category === 'community' ? 'community' : category === 'ally' ? 'network' : 'group');

/**
 * The network on the map.
 * @param facts  Rhizome facts with Place's added ({ entities, relations })
 * @param doc    the Place document
 */
export function networkOf(facts, doc) {
  const orgs = new Map();
  for (const [key, pin] of Object.entries(doc?.pins ?? {})) {
    const e = facts.entities[key];
    if (!e || e.type !== 'actor' || e.attrs.kind === 'agent') continue;
    const geo = geoOfPin(doc, pin);
    const place = doc.places?.[pin.placeId];
    const prov = (place?.tags ?? []).find((t) => regionOfProvince[t]);
    orgs.set(key, { key, name: e.name, geo, placeId: pin.placeId ?? null, region: prov ? regionOfProvince[prov] : regionOfPoint(geo), groups: new Set(), ties: [] });
  }
  // Map connectors join actors; Collaborate's facts also join actors to groups (a CoP, a network, a fund) held nowhere on a map.
  const joinable = (k) => ['actor', 'group'].includes(facts.entities[k]?.type);
  const links = facts.relations.filter((r) => r.kind === 'link' && joinable(r.from) && joinable(r.to));
  const isGroup = (k) => !orgs.has(k) && facts.entities[k]?.attrs.kind !== 'agent';
  const up = new Map();
  for (const r of links) if (isGroup(r.from) && isGroup(r.to)) (up.get(r.from) ?? up.set(r.from, []).get(r.from)).push(r.to);
  const groups = new Map();
  const join = (orgKey, g, via) => {
    const e = facts.entities[g];
    const grp = groups.get(g) ?? groups.set(g, { key: g, name: e.name, sort: groupSort(e.attrs.category), members: new Set(), direct: new Set(), parents: new Set(up.get(g) ?? []) }).get(g);
    grp.members.add(orgKey);
    if (!via) grp.direct.add(orgKey);
    orgs.get(orgKey).groups.add(g);
  };
  for (const r of links) {
    const [o, g] = orgs.has(r.from) && isGroup(r.to) ? [r.from, r.to] : orgs.has(r.to) && isGroup(r.from) ? [r.to, r.from] : [null, null];
    if (!o) continue;
    join(o, g, null);
    // Upward only (a CoP is part of a network), so siblings never count as shared.
    const seen = new Set([g]);
    const queue = [...(up.get(g) ?? [])];
    while (queue.length) {
      const p = queue.shift();
      if (seen.has(p)) continue;
      seen.add(p);
      join(o, p, g);
      queue.push(...(up.get(p) ?? []));
    }
  }
  const ties = [];
  for (const r of links) {
    if (!orgs.has(r.from) || !orgs.has(r.to)) continue;
    const tie = { a: r.from, b: r.to, label: r.label || r.rel, basis: r.basis ?? null };
    ties.push(tie);
    orgs.get(r.from).ties.push(tie);
    orgs.get(r.to).ties.push(tie);
  }
  return { orgs, groups, ties };
}

const tied = (net, a, b) => net.orgs.get(a)?.ties.some((t) => (t.a === b || t.b === b));
const funded = (net, o) => [...net.orgs.get(o).groups].some((g) => net.groups.get(g).sort === 'fund');

/** Orgs that share a group but have no tie yet: most in common first, nearer ones ahead (1,500 km costs one group). */
const fit = (s) => s.shared.length - Math.min(s.km, 6000) / 1500;
function couldMeet(net, a, others) {
  const A = net.orgs.get(a);
  return others.filter((b) => b !== a && !tied(net, a, b)).map((b) => {
    const B = net.orgs.get(b);
    const shared = [...A.groups].filter((g) => B.groups.has(g) && net.groups.get(g).direct.has(a) && net.groups.get(g).direct.has(b));
    return { a, b, shared, km: km(A.geo, B.geo) };
  }).filter((s) => s.shared.length).sort((x, y) => fit(y) - fit(x));
}

/** One org's connections: direct ties, groups shared with others, and orgs it could meet. */
export function tiesFor(net, key) {
  const o = net.orgs.get(key);
  if (!o) return null;
  const direct = o.ties.map((t) => ({ other: t.a === key ? t.b : t.a, label: t.label, basis: t.basis }));
  const shared = [...o.groups].map((g) => net.groups.get(g))
    .map((g) => ({ group: g.key, name: g.name, sort: g.sort, others: [...g.members].filter((k) => k !== key), direct: g.direct.has(key) }))
    .sort((x, y) => (y.direct - x.direct) || ['fund', 'community', 'group', 'network'].indexOf(x.sort) - ['fund', 'community', 'group', 'network'].indexOf(y.sort) || x.name.localeCompare(y.name));
  const suggest = couldMeet(net, key, [...net.orgs.keys()]).slice(0, 5);
  return { direct, shared, suggest };
}

/**
 * Gaps across the network, most telling first. Each is { kind, group?, regions?, keys }:
 *   region    a network (or a large group) with no members in some regions
 *   unfunded  a group none of whose members has a funder on the map
 *   alone     a group with one member
 *   loners    orgs with no tie and no funder (only their memberships)
 */
export function gapsOf(net) {
  const out = [];
  const present = new Set([...net.orgs.values()].map((o) => o.region).filter(Boolean));
  for (const g of net.groups.values()) {
    if (g.sort === 'fund') continue;
    const members = [...g.members];
    if (g.sort === 'network' || members.length >= 8) {
      const here = new Set(members.map((k) => net.orgs.get(k).region));
      const missing = REGIONS.map((r) => r.id).filter((r) => present.has(r) && !here.has(r));
      if (missing.length) out.push({ kind: 'region', group: g.key, regions: missing, keys: members });
    }
    if (members.length > 1 && !members.some((k) => funded(net, k))) out.push({ kind: 'unfunded', group: g.key, keys: members });
    if (members.length === 1 && g.sort !== 'network') out.push({ kind: 'alone', group: g.key, keys: members });
  }
  const loners = [...net.orgs.keys()].filter((k) => !net.orgs.get(k).ties.length && !funded(net, k));
  if (loners.length) out.push({ kind: 'loners', keys: loners });
  const rank = { region: 0, unfunded: 1, alone: 2, loners: 3 };
  return out.sort((x, y) => rank[x.kind] - rank[y.kind] || y.keys.length - x.keys.length);
}

/** The best introductions across the whole network: one per org pair, ranked as above. */
export function introductions(net, limit = 8) {
  const seen = new Set();
  const all = [];
  for (const a of net.orgs.keys()) {
    for (const s of couldMeet(net, a, [...net.orgs.keys()])) {
      const id = [s.a, s.b].sort().join('|');
      if (seen.has(id)) continue;
      seen.add(id);
      all.push(s);
    }
  }
  return all.sort((x, y) => fit(y) - fit(x)).slice(0, limit);
}

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/**
 * Search the map: orgs, groups (networks, CoPs, funds) and places, best match first.
 * Each hit is { type: 'org' | 'group' | 'place', key, name, sub? }.
 */
export function searchNetwork(net, doc, q, limit = 12) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (name, extra = '') => {
    const n = fold(name), all = `${n} ${fold(extra)}`;
    if (!words.every((w) => all.includes(w))) return -1;
    return (n.startsWith(words[0]) ? 3 : 0) + (words.every((w) => n.includes(w)) ? 2 : 0);
  };
  const hits = [];
  for (const o of net.orgs.values()) {
    const where = doc.places?.[o.placeId]?.name ?? '';
    const s = score(o.name, `${where} ${[...o.groups].map((g) => net.groups.get(g).name).join(' ')}`);
    if (s >= 0) hits.push({ type: 'org', key: o.key, name: o.name, sub: where, s: s + 1 });
  }
  for (const g of net.groups.values()) {
    const s = score(g.name);
    if (s >= 0) hits.push({ type: 'group', key: g.key, name: g.name, sort: g.sort, count: g.members.size, s: s + 2 });
  }
  for (const p of Object.values(doc.places ?? {})) {
    const s = score(p.name, (p.tags ?? []).join(' '));
    if (s >= 0) hits.push({ type: 'place', key: p.id, name: p.name, s });
  }
  return hits.sort((a, b) => b.s - a.s || a.name.localeCompare(b.name)).slice(0, limit).map(({ s: _s, ...hit }) => hit);
}
