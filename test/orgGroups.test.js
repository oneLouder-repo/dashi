// The platform admin home with many orgs: networks from links, groups, and matching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { networksOf, groupOrgs, orgMatches } from '../src/platform/orgGroups.js';

test('each org finds the top of its network; linked orgs fold into one group, hub first', () => {
  const orgs = [{ id: 'nat', name: 'National' }, { id: 'reg', name: 'National: Region' }, { id: 'loc', name: 'National: Local' }, { id: 'solo', name: 'Alone' }, { id: 'pend', name: 'Pending' }];
  const links = [{ hubId: 'nat', memberId: 'reg', status: 'active' }, { hubId: 'reg', memberId: 'loc', status: 'active' }, { hubId: 'nat', memberId: 'pend', status: 'pending' }];
  const nets = networksOf(orgs, links);
  assert.deepEqual(nets.get('nat'), { rootId: 'nat', role: 'hub' });
  assert.deepEqual(nets.get('loc'), { rootId: 'nat', role: 'member' });
  assert.equal(nets.get('solo'), null);
  assert.equal(nets.get('pend'), null, 'a pending link is not a network yet');
  const g = groupOrgs(orgs.map((o) => ({ ...o, network: nets.get(o.id) })));
  assert.equal(g.networks.length, 1);
  assert.deepEqual(g.networks[0].orgs.map((o) => o.id), ['nat', 'loc', 'reg']);
  assert.deepEqual(g.solo.map((o) => o.id), ['solo', 'pend']);
});

test('search matches name, address or plan, ignoring case and accents', () => {
  const o = { name: 'Québec City Office', slug: 'shared-qcc', url: 'https://shared-qcc.dashiapp.ca/', plan: 'standard' };
  assert.ok(orgMatches(o, 'quebec'));
  assert.ok(orgMatches(o, 'QCC'));
  assert.ok(orgMatches(o, 'standard'));
  assert.ok(orgMatches(o, ''));
  assert.ok(!orgMatches(o, 'halifax'));
});
