import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actuaFigjamMap, STICKIES, boardPlace, boardTier, bucketOf, FIGJAM_MAP_ENTRY } from '../src/platform/clients/actuaFigjam.js';
import { actuaDocs } from '../src/platform/clients/actua.js';
import { CLIENT_TOPUPS } from '../src/platform/clients/index.js';
import { prepareLens, project, regionAt } from '../src/lenses/index.js';
import { mapDocName } from '../src/platform/maps.js';

const lens = prepareLens(JSON.parse(readFileSync(new URL('../src/lenses/macro-meso-micro.json', import.meta.url))));

test('the Actua board keeps every sticky from the export, in its corner', () => {
  const map = actuaFigjamMap();
  const notes = Object.values(map.actors).filter((a) => a.meta.source === 'figjam');
  assert.equal(notes.length, STICKIES.length);
  assert.equal(STICKIES.length, 105);
  const cats = Object.groupBy(notes, (a) => a.category);
  assert.deepEqual(Object.keys(cats).sort(), ['ally', 'community', 'other', 'problem', 'resource']);
  assert.equal(cats.community.length, 5); // the salmon priority-youth stickies
  // Nudging notes apart never moves one out of its corner or its ring.
  const QUAD = { ally: [-0.5, 0], problem: [0, 0.5], other: [0.5, 1], resource: [-1, -0.5] };
  for (const a of notes) {
    const [lo, hi] = QUAD[a.meta.bucket];
    assert.ok(a.place.spread >= lo && a.place.spread <= hi, a.label);
    const tier = a.meta.boardTier === 'outside' ? 'micro' : a.meta.boardTier;
    assert.equal(regionAt(lens, a.place).id, tier, a.label);
  }
});

test('the board reads macro at the centre and micro at the edge', () => {
  assert.equal(boardTier(2581, 1415), 'macro');
  assert.equal(boardTier(2581 + 600, 1415), 'meso');
  assert.equal(boardTier(2581 + 800, 1415), 'micro');
  assert.equal(boardTier(1369, 422), 'outside');
  assert.ok(boardPlace(2581, 1415 - 100).depth < boardPlace(2581, 1415 - 800).depth);
  assert.equal(bucketOf(1369, 422), 'ally');
  assert.equal(bucketOf(3259, 771), 'problem');
  assert.equal(bucketOf(1483, 1743), 'resource');
  assert.equal(bucketOf(2856, 1687), 'other');
});

test('the macro-at-the-centre lens draws depth outward', () => {
  const at = (depth) => Math.hypot(project(lens, { depth, spread: 0 }).x, project(lens, { depth, spread: 0 }).y);
  assert.equal(at(0), 0);
  assert.ok(at(0.2) < at(0.5) && at(0.5) < at(0.9));
});

test('notes on the rebuilt board do not sit on top of each other', () => {
  const map = actuaFigjamMap();
  const pts = Object.values(map.actors).map((a) => project(lens, a.place));
  let overlaps = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[i].x - pts[j].x) < 120 && Math.abs(pts[i].y - pts[j].y) < 60) overlaps++;
  assert.ok(overlaps <= 3, `${overlaps} overlaps`);
});

test('links are speculative, on their own layer, and Actua is seeded with the board', () => {
  const map = actuaFigjamMap();
  const links = Object.values(map.connectors);
  assert.ok(links.length >= 10);
  for (const c of links) { assert.equal(c.meta.basis, 'speculative'); assert.equal(c.layerId, 'layer-fj-speculative'); }
  const docs = actuaDocs();
  assert.ok(docs.maps.maps[FIGJAM_MAP_ENTRY.id]);
  assert.equal(docs[mapDocName(FIGJAM_MAP_ENTRY.id)].lensId, 'macro-meso-micro');
});

test('the top-up adds the board to an Actua set up before it, once', () => {
  const t = CLIENT_TOPUPS.find((x) => x.id === 'a04-actua-figjam');
  const old = { maps: { maps: { 'map-actua-ai': { id: 'map-actua-ai' } } } };
  const out = t.run((name) => old[name] ?? null);
  assert.deepEqual(Object.keys(out.maps.maps).sort(), ['map-actua-ai', FIGJAM_MAP_ENTRY.id].sort());
  assert.ok(out[mapDocName(FIGJAM_MAP_ENTRY.id)]);
  assert.deepEqual(t.run((name) => (name === 'maps' ? out.maps : null)), {});
});
