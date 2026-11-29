import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphHealth, healthLine, CHECKS } from '../src/ai/graphHealth.js';

// AI governance stage 5: graph health on the fact layer the NS AI tools give Claude.
const ent = (id, type, name, attrs = {}, source = 'mapper') => [id, { id, type, name, source, attrs }];
const facts = (entities, relations = []) => ({ entities: Object.fromEntries(entities), relations });

test('a clean small graph scores 100 with nothing to fix', () => {
  const f = facts([ent('actor:m/a', 'actor', 'Library'), ent('actor:m/b', 'actor', 'School'), ent('map:m', 'map', 'Town')],
    [{ from: 'actor:m/a', rel: 'works with', to: 'actor:m/b', kind: 'link' }]);
  const h = graphHealth(f, { today: '2026-11-29' });
  assert.equal(h.score, 100);
  assert.equal(h.fixes.length, 0);
  assert.match(healthLine(h), /100 out of 100, nothing to fix/);
  assert.deepEqual(h.checks.map((c) => c.id), CHECKS.map((c) => c.id));
});

test('integrity finds duplicates, back-to-front dates, dangling ties and loose ends', () => {
  const f = facts([
    ent('actor:m/a', 'actor', 'Town council'), ent('actor:m/b', 'actor', 'Town Council'), ent('actor:n/c', 'actor', 'Town council'),
    ent('node:g', 'goal', 'Open the hub', { start: '2027-05-01', end: '2027-01-01' }, 'strategy'),
    ent('card:s', 'soar', 'A loose idea', {}, 'studio'),
  ], [
    { from: 'actor:m/a', rel: 'works with', to: 'actor:m/b', kind: 'link' },
    { from: 'actor:n/c', rel: 'works with', to: 'actor:gone', kind: 'link' },
    { from: 'node:g', rel: 'part of', to: 'actor:m/a', kind: 'structure' },
  ]);
  const h = graphHealth(f, { today: '2026-11-29' });
  const why = h.checks.find((c) => c.id === 'integrity').findings.map((x) => x.why).join('\n');
  assert.match(why, /same actor twice \(2 called/, 'same name on one map is a duplicate; on another map it is not');
  assert.match(why, /Ends \(2027-01-01\) before it starts/);
  assert.match(why, /isn’t there any more/);
  assert.match(why, /loose end/);
  assert.ok(h.score < 100);
});

test('provenance flags hand-written plan assets and facts untouched for a year', () => {
  const f = facts([
    ent('asset:x', 'asset', 'A report someone mentioned', { asset: true }, 'strategy'),
    ent('asset:y', 'asset', 'Annual report 2023', { asset: true, updatedAt: '2023-06-01T00:00:00Z' }, 'assets'),
    ent('asset:z', 'asset', 'Annual report 2026', { asset: true, updatedAt: '2026-10-01T00:00:00Z' }, 'assets'),
  ]);
  const p = graphHealth(f, { today: '2026-11-29' }).checks.find((c) => c.id === 'provenance');
  assert.deepEqual(p.findings.map((x) => x.id).sort(), ['asset:x', 'asset:y']);
  assert.equal(p.checked, 3);
});

test('the leak check finds held knowledge in the facts and restricted assets tied into a plan', () => {
  const f = facts([
    ent('asset:h', 'asset', 'Eel weir stories', { asset: true }, 'assets'),
    ent('node:o', 'objective', 'Share river knowledge', {}, 'strategy'),
    ent('asset:r', 'asset', 'Donor list', { asset: true, sensitivity: 'restricted' }, 'assets'),
    ent('node:p', 'plan', 'Fundraising', {}, 'strategy'),
  ], [{ from: 'asset:h', rel: 'supports', to: 'node:o', kind: 'support' }, { from: 'asset:r', rel: 'supports', to: 'node:p', kind: 'support' }]);
  const h = graphHealth(f, { today: '2026-11-29', held: [{ id: 'k1', title: 'Eel weir stories', holders: 'the knowledge keepers' }] });
  const leak = h.checks.find((c) => c.id === 'leak');
  assert.equal(leak.findings.length, 2);
  assert.match(leak.findings[0].why, /held knowledge/);
  assert.match(leak.findings[0].fix, /the knowledge keepers/);
  assert.equal(leak.score, 50);
  assert.equal(h.fixes[0].check, 'leak', 'leaks lead the fix list');
});
