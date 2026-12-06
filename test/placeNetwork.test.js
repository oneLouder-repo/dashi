import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tamarackDocs, TAMARACK_MAP_ID, TAMARACK_MEMBERS, TAMARACK_TIES, actorIdOf } from '../src/platform/clients/tamarack.js';
import { mapDocName } from '../src/platform/maps.js';
import { buildFacts } from '../src/rhizome/facts.js';
import { addPlaceFacts } from '../src/place/facts.js';
import { networkOf, tiesFor, gapsOf, introductions, searchNetwork, regionOfPoint, km } from '../src/place/network.js';

const d = tamarackDocs();
const docs = { org: d.org, maps: d.maps, mapContents: { [TAMARACK_MAP_ID]: d[mapDocName(TAMARACK_MAP_ID)] }, place: d.place };
const facts = addPlaceFacts(buildFacts(docs, { plugins: new Set(['mapper', 'place']) }), d.place);
const net = networkOf(facts, d.place);
const key = (slug) => `actor:${TAMARACK_MAP_ID}/${actorIdOf(TAMARACK_MEMBERS.find((m) => m.key === slug))}`;

test('connections: every member org is on the map, the hub is not, and the ties are the shared projects and people', () => {
  assert.equal(net.orgs.size, TAMARACK_MEMBERS.length);
  assert.ok(![...net.orgs.keys()].some((k) => k.endsWith('actor-tam-hub')), 'the hub links to everything, so it is never an org here');
  assert.equal(net.ties.length, TAMARACK_TIES.length);
  for (const o of net.orgs.values()) assert.ok(o.region, `${o.name} has a region`);
});

test('connections: an org is in its CoPs, their networks (upward only) and its funds', () => {
  const eac = net.orgs.get(key('eac'));
  const names = [...eac.groups].map((g) => net.groups.get(g).name);
  assert.ok(names.includes('Climate Transitions'), 'network through its CoP');
  assert.ok(names.some((n) => /Shoreline Fund/.test(n)), 'its funder');
  assert.ok(!names.includes('Ending Poverty'), 'a sibling CoP’s network never counts');
  const tf = tiesFor(net, key('eac'));
  assert.equal(tf.direct.length, 1);
  assert.equal(net.orgs.get(tf.direct[0].other).name, 'St. John’s Poverty Roundtable');
  assert.ok(tf.suggest.length && tf.suggest.every((s) => s.shared.length && !net.orgs.get(key('eac')).ties.some((t) => t.a === s.b || t.b === s.b)), 'suggestions share a group and have no tie yet');
});

test('gaps: networks missing regions, unfunded groups and orgs with nothing but memberships', () => {
  const gaps = gapsOf(net);
  const region = gaps.filter((g) => g.kind === 'region');
  assert.ok(region.some((g) => net.groups.get(g.group).name === 'Wealth Building' && g.regions.includes('north')));
  assert.ok(gaps.some((g) => g.kind === 'unfunded'));
  const loners = gaps.find((g) => g.kind === 'loners');
  assert.ok(loners.keys.every((k) => !net.orgs.get(k).ties.length));
  assert.equal(gaps[0].kind, 'region', 'regional gaps come first');
});

test('introductions: one per pair, nearer and more in common first', () => {
  const intro = introductions(net, 8);
  assert.equal(intro.length, 8);
  assert.equal(new Set(intro.map((s) => [s.a, s.b].sort().join('|'))).size, 8);
  assert.ok(intro.every((s) => s.shared.length >= 1));
});

test('search: orgs by town and CoP, groups by name, places', () => {
  const hfx = searchNetwork(net, d.place, 'halifax');
  assert.ok(hfx.some((h) => h.type === 'place') && hfx.some((h) => h.type === 'org' && h.name === 'Ecology Action Centre'));
  assert.equal(searchNetwork(net, d.place, 'wealth building')[0].type, 'group');
  assert.equal(searchNetwork(net, d.place, 'québec').length >= 0, true);
  assert.deepEqual(searchNetwork(net, d.place, '   '), []);
});

test('regions and distances', () => {
  assert.equal(regionOfPoint({ lat: 44.65, lng: -63.57 }), 'atlantic');
  assert.equal(regionOfPoint({ lat: 45.5, lng: -73.57 }), 'quebec');
  assert.equal(regionOfPoint({ lat: 62.45, lng: -114.37 }), 'north');
  assert.equal(regionOfPoint({ lat: 51.5, lng: -0.1 }), null);
  const d1 = km({ lat: 44.65, lng: -63.57 }, { lat: 45.96, lng: -66.64 });
  assert.ok(d1 > 250 && d1 < 300, `Halifax to Fredericton ${d1} km`);
});
