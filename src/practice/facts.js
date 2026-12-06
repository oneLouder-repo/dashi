/**
 * Collaborate's adapter for Rhizome's fact layer (Tamarack stage 5): its
 * networks, communities of practice and member orgs become facts, so Place's
 * connections and gaps, Rhizome and the AI plugin see who meets with whom.
 *
 * Graph fit: a member, CoP or network that is already on an ecosystem map
 * (an actor with the same name) is that actor, not a second thing. Only what
 * no map holds gets an entity of its own:
 *
 *   member:<id>    type 'actor'  attrs { kind: 'org', geo?, practiceId }
 *   cop:<id>       type 'group'  attrs { category: 'community', practice: 'cop' }
 *   network:<id>   type 'group'  attrs { category: 'ally', practice: 'network' }
 *   tie:<kind>/<name>  type 'group' for a fund, project or person a member names
 *
 * Relations are kind 'link', like a map's connectors, so the network
 * reading (src/place/network.js) treats them alike: member → CoP 'member of',
 * CoP → network 'part of', member → fund 'funded by', member → project or
 * person 'works with'. Every relation says source 'practice'.
 */
import { migratePractice, fold } from './model.js';
import { addFactAdapter } from '../rhizome/facts.js';

/** A name to match on: folded, with a trailing "(Example)" left off. */
export const matchName = (s) => fold(s).replace(/\s+(example|exemple)$/, '');

const TIE = { fund: { category: 'resource', rel: 'funded by' }, project: { category: 'project', rel: 'works with' }, person: { category: 'person', rel: 'works with' } };

export function buildPracticeFacts(practiceDoc, ent, rel, entities) {
  if (!practiceDoc) return;
  const doc = migratePractice(practiceDoc);
  // Actors already on a map, by name (the first one wins when two maps share a name).
  const byName = new Map();
  for (const e of Object.values(entities)) if (e.type === 'actor' && !byName.has(matchName(e.name))) byName.set(matchName(e.name), e.id);
  const keyOf = {};
  const place = (id, fresh, type, name, attrs) => {
    const found = byName.get(matchName(name));
    const key = found ?? fresh;
    ent(key, found ? entities[found].type : type, name, found ? entities[found].source : 'practice', attrs);
    keyOf[id] = key;
    return key;
  };
  for (const n of Object.values(doc.networks)) place(n.id, `network:${n.id}`, 'group', n.name, { practice: 'network', ...(byName.has(matchName(n.name)) ? {} : { category: 'ally' }) });
  for (const c of Object.values(doc.cops)) {
    const key = place(c.id, `cop:${c.id}`, 'group', c.name, { practice: 'cop', rhythm: c.rhythm ?? null, theme: c.theme ?? '', ...(byName.has(matchName(c.name)) ? {} : { category: 'community' }) });
    if (c.networkId && keyOf[c.networkId]) rel(key, 'part of', keyOf[c.networkId], 'practice', 'link');
  }
  const ties = new Map();
  for (const m of Object.values(doc.members)) {
    const onMap = byName.has(matchName(m.name));
    const geo = m.lat != null && m.lng != null ? { lat: m.lat, lng: m.lng, precision: 'approx' } : null;
    const key = place(m.id, `member:${m.id}`, 'actor', m.name, {
      practiceId: m.id, tags: [...m.tags], ...(m.province ? { province: m.province } : {}),
      ...(onMap ? {} : { kind: 'org', category: 'community', ...(geo ? { geo } : {}) }),
    });
    for (const c of m.cops) if (keyOf[c]) rel(key, 'member of', keyOf[c], 'practice', 'link');
    // A member in no CoP still belongs to its networks directly.
    for (const n of m.networks) if (keyOf[n] && !m.cops.some((c) => doc.cops[c]?.networkId === n)) rel(key, 'member of', keyOf[n], 'practice', 'link');
    for (const l of m.links) {
      const tie = TIE[l.kind];
      if (!tie || !l.name) continue;
      let to = byName.get(matchName(l.name)) ?? ties.get(`${l.kind}/${matchName(l.name)}`);
      if (!to) {
        to = `tie:${l.kind}/${matchName(l.name).replace(/\s+/g, '-')}`;
        ent(to, 'group', l.name, 'practice', { category: tie.category, practice: l.kind });
        ties.set(`${l.kind}/${matchName(l.name)}`, to);
      }
      rel(key, tie.rel, to, 'practice', 'link');
    }
  }
}

// Rhizome runs this after its own adapters, only when Collaborate is on (src/rhizome/adapters.js imports this file).
addFactAdapter('practice', buildPracticeFacts);
