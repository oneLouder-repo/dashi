/**
 * Dashi National (Tamarack stage 5b): an opt-in layer that links orgs across
 * the platform by what they choose to say about themselves. Pure, so the
 * server, the pages and tests share it.
 *
 * An org's admin opts in and picks what goes on its national card; the card
 * is a copy made at that moment (never a live view of the org's documents),
 * and withdrawing deletes it. Orgs only: no people, no private content.
 *
 *   card = { name, slug, about?, where?, website?, tags: [text], networks: [text], cops: [text], example }
 *
 * The platform admin and hubs (orgs that are the hub of a linked network)
 * see every card, grouped by hub, with "Independent orgs" for the rest, and
 * the bridges between orgs in different groups that share a word.
 */
import { migratePractice } from '../practice/model.js';

/** What an org can choose to put on its card. All on by default; the name always goes. */
export const NATIONAL_CHOICES = ['about', 'tags', 'practice'];
export const defaultChoices = () => Object.fromEntries(NATIONAL_CHOICES.map((k) => [k, true]));
export const cleanChoices = (c) => Object.fromEntries(NATIONAL_CHOICES.map((k) => [k, c?.[k] !== false]));

const clip = (s, n) => { const v = String(s ?? '').replace(/\s+/g, ' ').trim(); return v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v; };
const list = (xs, n = 24) => [...new Set((xs ?? []).map((x) => clip(x, 80)).filter(Boolean))].slice(0, n);
const isExample = (s) => /\(\s*example\s*\)|^example$/i.test(String(s ?? ''));

/**
 * The card an org would publish. `org` = { name, slug }, `orgDoc` its org
 * document, `practiceDoc` its Collaborate document when that plugin is on.
 * Only names travel from Collaborate: the networks and CoPs the org runs or
 * belongs to, never members, notes or gatherings.
 */
export function buildCard(org, orgDoc, practiceDoc, choices = defaultChoices()) {
  const c = cleanChoices(choices);
  const d = orgDoc ?? {};
  const card = { name: clip(org.name ?? d.name, 120), slug: org.slug ?? '', tags: [], networks: [], cops: [], example: isExample(org.name ?? d.name) };
  if (c.about) {
    const about = clip(d.description || d.mission, 280);
    if (about) card.about = about;
    const where = clip(d.contact?.address, 80);
    if (where) card.where = where;
    if (/^https:\/\//.test(d.contact?.website ?? '')) card.website = clip(d.contact.website, 200);
  }
  if (c.tags) card.tags = list((d.tags ?? []).filter((x) => !isExample(x)));
  if (c.practice && practiceDoc) {
    const p = migratePractice(practiceDoc);
    card.networks = list(Object.values(p.networks).map((n) => n.name));
    card.cops = list(Object.values(p.cops).map((x) => x.name.replace(/\s*\(\s*example\s*\)\s*$/i, '')));
  }
  return card;
}

/** Words to match cards on: lower case, no accents, a trailing "(Example)" left off. */
export const word = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\(\s*example\s*\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const wordsOf = (card) => new Set([...card.tags, ...card.networks, ...card.cops].map(word).filter(Boolean));

/**
 * Cards grouped by hub: [{ hubId, hubName, cards }], hubs by size, then
 * "Independent orgs" (hubId null) last. `hubOf` maps an org id to its hub's
 * id; a hub is in its own group.
 */
export function groupByHub(cards, hubOf, nameOf = (id) => id) {
  const groups = new Map();
  for (const c of cards) {
    const hub = hubOf[c.orgId] ?? (Object.values(hubOf).includes(c.orgId) ? c.orgId : null);
    const g = groups.get(hub) ?? groups.set(hub, { hubId: hub, hubName: hub ? nameOf(hub) : null, cards: [] }).get(hub);
    g.cards.push(c);
  }
  for (const g of groups.values()) g.cards.sort((a, b) => (a.orgId === g.hubId ? -1 : b.orgId === g.hubId ? 1 : a.card.name.localeCompare(b.card.name)));
  return [...groups.values()].sort((a, b) => Number(a.hubId === null) - Number(b.hubId === null) || b.cards.length - a.cards.length || String(a.hubName).localeCompare(String(b.hubName)));
}

/**
 * Bridges: pairs of orgs in different groups that share words (a tag, a
 * network, a CoP), most shared first. Within a hub the hub already joins them.
 */
export function bridgesOf(cards, hubOf, { limit = 60 } = {}) {
  const groupOf = (c) => hubOf[c.orgId] ?? (Object.values(hubOf).includes(c.orgId) ? c.orgId : `solo:${c.orgId}`);
  const words = new Map(cards.map((c) => [c.orgId, wordsOf(c.card)]));
  const out = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i], b = cards[j];
      if (groupOf(a) === groupOf(b)) continue;
      const wb = words.get(b.orgId);
      const shared = [...words.get(a.orgId)].filter((w) => wb.has(w));
      if (shared.length) out.push({ a: a.orgId, b: b.orgId, shared });
    }
  }
  return out.sort((x, y) => y.shared.length - x.shared.length).slice(0, limit);
}

/**
 * Bridges summed up by group: for each pair of groups (a hub's network, or an
 * independent org on its own), the words they share and how many org pairs
 * share them. Most words first, then most pairs. What the side panel lists.
 */
export function groupBridges(cards, hubOf) {
  const groupOf = (id) => hubOf[id] ?? id;
  const out = new Map();
  for (const b of bridgesOf(cards, hubOf, { limit: Infinity })) {
    const [x, y] = [groupOf(b.a), groupOf(b.b)].sort();
    const key = `${x}|${y}`;
    const g = out.get(key) ?? out.set(key, { a: x, b: y, words: new Set(), pairs: 0 }).get(key);
    for (const w of b.shared) g.words.add(w);
    g.pairs++;
  }
  return [...out.values()].map((g) => ({ ...g, words: [...g.words] })).sort((p, q) => q.words.length - p.words.length || q.pairs - p.pairs);
}

/** Cards whose name, place or words hold every word typed. */
export function searchCards(cards, text) {
  const ws = word(text).split(' ').filter(Boolean);
  if (!ws.length) return cards;
  return cards.filter((c) => { const hay = word([c.card.name, c.card.where, c.card.about, ...c.card.tags, ...c.card.networks, ...c.card.cops].join(' ')); return ws.every((w) => hay.includes(w)); });
}
