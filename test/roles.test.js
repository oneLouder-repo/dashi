import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestFromRoles, quadrantOf, placed, toPlace, ROLES } from '../src/systems/roles.js';

test('roles: four, each with a colour', () => {
  assert.deepEqual(ROLES.map((r) => r.id), ['convener', 'funder', 'connector', 'gatekeeper']);
  assert.ok(ROLES.every((r) => /^#[0-9a-f]{6}$/i.test(r.color)));
});

test('suggestFromRoles: funders and gatekeepers hold power, conveners and connectors care', () => {
  assert.equal(suggestFromRoles([]), null);
  assert.equal(quadrantOf(suggestFromRoles(['funder'])).id, 'satisfy');
  assert.equal(quadrantOf(suggestFromRoles(['convener'])).id, 'inform');
  assert.equal(quadrantOf(suggestFromRoles(['gatekeeper', 'connector'])).id, 'manage');
});

test('placed and toPlace: clamped to the grid, two decimals', () => {
  assert.equal(placed({ power: 0.2 }), false);
  assert.equal(placed({ power: null, interest: null }), false);
  assert.deepEqual(toPlace(1.4, -0.2), { power: 1, interest: 0 });
  assert.deepEqual(toPlace(0.12345, 0.5), { power: 0.12, interest: 0.5 });
  assert.equal(quadrantOf({ power: 0.1, interest: 0.1 }).id, 'monitor');
});
