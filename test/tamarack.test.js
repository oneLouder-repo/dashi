// Tamarack national network (Example): the pitch sample, a hub and its member orgs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIENT_ORGS, CLIENT_LINKS } from '../src/platform/clients/index.js';
import { tamarackMap, tamarackPlace, TAMARACK_MEMBERS, TAMARACK_COPS, TAMARACK_NETWORKS, TAMARACK_MAP_ID, actorIdOf } from '../src/platform/clients/tamarack.js';
import { readFileSync } from 'node:fs';

test('Tamarack is a hub client with 30 to 40 linked member orgs', () => {
  assert.ok(CLIENT_ORGS.some((o) => o.id === 'org-tamarack' && o.slug === 'tamarack' && o.plan === 'network'));
  assert.ok(TAMARACK_MEMBERS.length >= 30 && TAMARACK_MEMBERS.length <= 40);
  for (const m of TAMARACK_MEMBERS) {
    assert.ok(CLIENT_ORGS.some((o) => o.id === m.id), m.id);
    assert.ok(CLIENT_LINKS.some(([h, x]) => h === 'org-tamarack' && x === m.id), m.id);
  }
  assert.equal(new Set(CLIENT_ORGS.map((o) => o.slug)).size, CLIENT_ORGS.length, 'slugs are unique');
});

test('every org is in one or more CoPs, and every CoP and network has members', () => {
  const copIds = new Set(TAMARACK_COPS.map((c) => c.id));
  for (const m of TAMARACK_MEMBERS) {
    assert.ok(m.cops.length >= 1);
    assert.equal(m.example, !m.source);
    for (const c of m.cops) assert.ok(copIds.has(c), c);
  }
  for (const c of TAMARACK_COPS) assert.ok(TAMARACK_MEMBERS.some((m) => m.cops.includes(c.id)), c.id);
  for (const n of TAMARACK_NETWORKS) assert.ok(TAMARACK_MEMBERS.some((m) => m.nets.includes(n.id)), n.id);
});

test('the ecosystem map: Tamarack at the centre, networks and CoPs on the Macro/Meso border, orgs on the Meso/Micro border', () => {
  const map = tamarackMap();
  const lens = JSON.parse(readFileSync(new URL(`../src/lenses/${map.lensId}.json`, import.meta.url), 'utf8'));
  assert.equal(lens.outward, true, 'macro at the centre');
  assert.equal(map.actors['actor-tam-hub'].place.depth, 0);
  for (const n of TAMARACK_NETWORKS) { const d = map.actors[`actor-tam-net-${n.id}`].place.depth; assert.ok(d > 0.25 && d < 0.333); }
  for (const c of TAMARACK_COPS) { const d = map.actors[`actor-tam-${c.id}`].place.depth; assert.ok(d > 0.333 && d < 0.42); }
  for (const m of TAMARACK_MEMBERS) { const d = map.actors[actorIdOf(m)].place.depth; assert.ok(d > 0.6 && d < 0.75, m.key); }
  // Every connector joins two actors that exist.
  for (const c of Object.values(map.connectors)) assert.ok(map.actors[c.from.actorId] && map.actors[c.to.actorId], c.id);
  // Made-up ties are marked.
  for (const c of Object.values(map.connectors).filter((x) => x.layerId === 'layer-tam-ties')) assert.match(c.label, /Example/);
});

test('Place: one pin per org, each pin is the org’s actor on the map', () => {
  const p = tamarackPlace();
  const map = tamarackMap();
  assert.equal(Object.keys(p.pins).length, TAMARACK_MEMBERS.length + 1);
  for (const key of Object.keys(p.pins)) {
    const [, rest] = key.split(':');
    const [mapId, actorId] = rest.split('/');
    assert.equal(mapId, TAMARACK_MAP_ID);
    assert.ok(map.actors[actorId], key);
  }
  assert.equal(Object.keys(p.data).length, TAMARACK_NETWORKS.length);
});

test('the network site shows the public map: network layers only, never pins', async () => {
  const { tamarackDocs, TAMARACK_SITE } = await import('../src/platform/clients/tamarack.js');
  const { publicPlace } = await import('../src/place/model.js');
  const docs = tamarackDocs();
  assert.ok(docs.org.sites[TAMARACK_SITE.id]);
  const pub = publicPlace(docs.place);
  assert.ok(pub);
  assert.deepEqual(pub.pins, {});
  assert.equal(Object.keys(pub.data).length, TAMARACK_NETWORKS.length);
  const f = pub.data['data-tam-climate'].features[0];
  assert.ok(f.properties.about && f.properties.cops && f.properties.province);
  const bodies = Object.values(docs.pages.pages).map((p) => p.body).join('\n');
  assert.match(bodies, /\[\[map:place\]\]/);
});

test('Web → Map: finds map pages and builds the embed address another site frames', async () => {
  const { mapPages, mapEmbedUrl } = await import('../src/sites/mapAdmin.js');
  const pages = { a: { id: 'a', body: 'Hi\n\n[[map:place]]\n' }, b: { id: 'b', body: 'no map' }, c: { id: 'c', body: '[[map:data-x]]' } };
  assert.deepEqual(mapPages(pages).map((x) => [x.p.id, x.m]), [['a', 'place'], ['c', 'data-x']]);
  assert.equal(mapEmbedUrl('https://tamarack.dashiapp.ca', 'site-network'), 'https://tamarack.dashiapp.ca/site.html?site=site-network&map=place&embed=1');
});
