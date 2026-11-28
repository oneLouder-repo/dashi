/**
 * Many organisations at a glance (platform admin home): each org's network
 * from the links between orgs, and the orgs grouped by network, so dozens
 * of linked offices fold into one row. Pure, so the server and tests share it.
 */
import { ancestorsOf } from './federation.js';

/**
 * The top of each org's network: the org at the end of its active member → hub
 * links, or null for an org with no live links. Also its role: 'hub' (top of
 * a network) or 'member'.
 * @param {{ id: string }[]} orgs
 * @param {{ hubId: string, memberId: string, status: string }[]} links
 * @returns {Map<string, { rootId: string, role: 'hub' | 'member' } | null>}
 */
export function networksOf(orgs, links) {
  const active = links.filter((l) => l.status === 'active');
  const out = new Map();
  for (const o of orgs) {
    const up = ancestorsOf(o.id, active, 6);
    const hasMembers = active.some((l) => l.hubId === o.id);
    if (up.length) out.set(o.id, { rootId: up.at(-1), role: 'member' });
    else out.set(o.id, hasMembers ? { rootId: o.id, role: 'hub' } : null);
  }
  return out;
}

/**
 * Orgs grouped for the picker: { networks: [{ root, orgs }], solo: [org] }.
 * Each org may carry `network: { rootId, role }`. A network lists its hub
 * first, then the rest by name; networks sort by size, biggest first.
 */
export function groupOrgs(orgs) {
  const byId = new Map(orgs.map((o) => [o.id, o]));
  const groups = new Map();
  const solo = [];
  for (const o of orgs) {
    const rootId = o.network?.rootId;
    if (!rootId || !byId.has(rootId)) { solo.push(o); continue; }
    if (!groups.has(rootId)) groups.set(rootId, []);
    groups.get(rootId).push(o);
  }
  const networks = [];
  for (const [rootId, list] of groups) {
    if (list.length < 2) { solo.push(...list); continue; }
    const root = byId.get(rootId);
    networks.push({ root, orgs: [root, ...list.filter((o) => o.id !== rootId).sort((a, b) => a.name.localeCompare(b.name))] });
  }
  networks.sort((a, b) => b.orgs.length - a.orgs.length || a.root.name.localeCompare(b.root.name));
  solo.sort((a, b) => a.name.localeCompare(b.name));
  return { networks, solo };
}

/** Does an org match what was typed? Name, address or plan, ignoring case and accents. */
const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
export const orgMatches = (o, q) => { const t = fold(q).trim(); return !t || [o.name, o.slug, o.url, o.plan].some((x) => fold(x).includes(t)); };
