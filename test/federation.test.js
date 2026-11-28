import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankHub, checkLevels, checkUnits, unitsUnder, pathOf, levelCounts, programPct, splitFor, hubBill, networkCaps, publishDown, adoptState, adopt, inbox, brandFor, alignment, ancestorsOf, downView, adoptionOf, isHubDoc, unitForOrg, rollup } from '../src/platform/federation.js';

const fed = () => {
  const d = blankHub('Test federation');
  d.units = {
    hq: { id: 'hq', name: 'HQ', levelId: 'national', parentId: null, orgId: 'org-hq' },
    atl: { id: 'atl', name: 'Atlantic', levelId: 'region', parentId: 'hq', orgId: 'org-atl' },
    pac: { id: 'pac', name: 'Pacific', levelId: 'region', parentId: 'hq', orgId: null },
    hfx: { id: 'hfx', name: 'Halifax', levelId: 'local', parentId: 'atl', orgId: 'org-hfx', programId: 'p1' },
    sj: { id: 'sj', name: 'Saint John', levelId: 'local', parentId: 'atl', orgId: 'org-sj' },
    van: { id: 'van', name: 'Vancouver', levelId: 'local', parentId: 'pac', orgId: 'org-van', programId: 'p1' },
  };
  d.costShare.programs.p1 = { id: 'p1', name: 'Small branches', pct: 25, tiers: [{ upTo: 100000, pct: 50 }, { upTo: 500000, pct: 25 }, { pct: 10 }] };
  return d;
};

test('levels and units: 2 to 4 named levels, each unit one level under its parent', () => {
  assert.deepEqual(checkLevels(blankHub().levels), []);
  assert.equal(checkLevels([{ id: 'a', name: 'A' }]).length, 1);
  assert.equal(checkLevels(Array.from({ length: 5 }, (_, i) => ({ id: `l${i}`, name: `L${i}` }))).length, 1);
  const d = fed();
  assert.deepEqual(checkUnits(d), []);
  d.units.bad = { id: 'bad', name: 'Bad', levelId: 'local', parentId: 'hq' };
  assert.match(checkUnits(d)[0], /isn't one level up/);
  delete d.units.bad;
  assert.deepEqual(unitsUnder(d, 'atl').map((u) => u.name), ['Halifax', 'Saint John']);
  assert.equal(unitsUnder(d, 'hq').length, 5);
  assert.deepEqual(pathOf(d, 'hfx').map((u) => u.id), ['hq', 'atl', 'hfx']);
  assert.deepEqual(levelCounts(d).map((x) => x.n), [1, 2, 3]);
});

test('billing: hub pays all, branch pays all, or a subsidy program by budget tier', () => {
  const d = fed();
  assert.equal(programPct(d.costShare.programs.p1, 80000), 50);
  assert.equal(programPct(d.costShare.programs.p1, 300000), 25);
  assert.equal(programPct(d.costShare.programs.p1, 2e6), 10);
  assert.equal(programPct(d.costShare.programs.p1), 25);
  d.costShare.mode = 'shared';
  assert.deepEqual(splitFor(d, d.units.hfx, 119, { budget: 80000 }), { hub: 5950, branch: 5950, pct: 50 });
  assert.deepEqual(splitFor(d, d.units.sj, 119), { hub: 0, branch: 11900, pct: 0 }, 'no program: branch pays');
  d.costShare.mode = 'hub';
  assert.equal(splitFor(d, d.units.sj, 119).hub, 11900);
  d.costShare.mode = 'branch';
  assert.equal(splitFor(d, d.units.hfx, 119).hub, 0);
  d.costShare.mode = 'shared';
  const bill = hubBill(d, () => 119);
  assert.equal(bill.rows.length, 4, 'every unit with an org below the top: Atlantic and three branches');
  assert.equal(bill.total, 2975 * 2);
});

test('publishing down: plugins declare what they can send; branches adopt linked copies', () => {
  const { down, up } = networkCaps();
  assert.equal(down.get('plan-framework'), 'strategy');
  assert.equal(down.get('brand'), 'pages');
  assert.equal(up.get('measures'), 'strategy');
  const d = fed();
  assert.throws(() => publishDown(d, { id: 'x', kind: 'nonsense' }), /Nothing publishes/);
  const item = publishDown(d, { id: 'fw', kind: 'plan-framework', title: 'National framework 2027', payload: { objectives: [{ id: 'n1', title: 'Reach' }] } }, { now: '2026-12-01' });
  assert.equal(item.version, 1);
  let mine = {};
  assert.equal(adoptState(item, mine), 'new');
  mine = adopt(mine, item, '2026-12-02');
  assert.equal(adoptState(d.published.fw, mine), 'current');
  publishDown(d, { id: 'fw', kind: 'plan-framework' }, { now: '2027-01-10' });
  assert.equal(d.published.fw.version, 2);
  assert.equal(d.published.fw.payload.objectives[0].id, 'n1', 'a re-publish keeps the payload unless given a new one');
  assert.equal(adoptState(d.published.fw, mine), 'behind');
  publishDown(d, { id: 'kit', kind: 'brand', title: 'Brand kit' });
  assert.deepEqual(inbox(d, mine).map((x) => x.state), ['behind', 'new']);
});

test('brand: locked parts always come from the hub; the rest can be local', () => {
  const d = fed();
  d.brand.kit = { logo: 'hub.svg', palette: 'federal', photos: ['hub.jpg'], name: 'National' };
  assert.deepEqual(brandFor(d, { logo: 'mine.svg', photos: ['harbour.jpg'], name: 'Halifax office' }), { logo: 'hub.svg', palette: 'federal', photos: ['harbour.jpg'], name: 'Halifax office' });
});

test('plan alignment: branch objectives sit under the national ones they align to', () => {
  const fw = { objectives: [{ id: 'n1', title: 'Reach' }, { id: 'n2', title: 'Trust' }] };
  const s = { nodes: { a: { id: 'a', type: 'objective', title: 'Reach coastal towns', alignsTo: 'n1' }, b: { id: 'b', type: 'objective', title: 'Local harbour plan' }, t: { id: 't', type: 'task', alignsTo: 'n1' } } };
  const r = alignment(fw, s);
  assert.deepEqual(r.rows.map((x) => x.local.map((n) => n.id)), [['a'], []]);
  assert.deepEqual(r.loose.map((n) => n.id), ['b']);
});

test('the two seeded federations are well formed', async () => {
  const { FEDERATIONS, FEDERATION_CLIENTS, FEDERATION_LINKS, hubFederation } = await import('../src/platform/clients/federations.js');
  const { CLIENT_ORGS, CLIENT_LINKS } = await import('../src/platform/clients/index.js');
  const slugs = CLIENT_ORGS.map((o) => o.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'client slugs are unique');
  assert.equal(FEDERATION_CLIENTS.length, 32);
  for (const l of FEDERATION_LINKS) assert.ok(CLIENT_LINKS.includes(l));
  for (const f of FEDERATIONS) {
    const hub = hubFederation(f);
    assert.deepEqual(checkLevels(hub.levels), []);
    assert.deepEqual(checkUnits(hub), []);
    const hubOrg = FEDERATION_CLIENTS.find((c) => c.slug === f.hubSlug);
    const fw = Object.values(hubOrg.docs().hub.published).find((i) => i.kind === 'plan-framework');
    assert.equal(fw.version, 2);
    const branches = FEDERATION_CLIENTS.filter((c) => c !== hubOrg && c.slug.startsWith(f.hubSlug.split('-')[0]));
    for (const b of branches) {
      const d = b.docs();
      assert.ok(d.hub.memberOf?.hubOrgId === hubOrg.id, `${b.slug} knows its hub`);
      const a = alignment(fw.payload, d.strategy);
      assert.ok(a.rows.some((r) => r.local.length), `${b.slug} aligns to the national plan`);
    }
    assert.ok(branches.some((b) => adoptState(fw, b.docs().hub.adopted) === 'behind'), 'some branches are behind');
  }
});

test('what travels: the link walk up, the down view, and adoption across branches', async () => {
  const links = [{ hubId: 'nat', memberId: 'reg', status: 'active' }, { hubId: 'reg', memberId: 'loc', status: 'active' }, { hubId: 'nat', memberId: 'old', status: 'ended' }];
  assert.deepEqual(ancestorsOf('loc', links), ['reg', 'nat']);
  assert.deepEqual(ancestorsOf('old', links), [], 'an ended link reaches nothing');
  const { FEDERATIONS, hubFederation } = await import('../src/platform/clients/federations.js');
  const gn = hubFederation(FEDERATIONS.find((f) => f.key === 'gn'));
  const hubOrg = Object.values(gn.units).find((u) => !u.parentId).orgId;
  assert.ok(isHubDoc(gn, hubOrg));
  const club = Object.values(gn.units).find((u) => u.programId);
  assert.ok(!isHubDoc(gn, club.orgId));
  assert.equal(unitForOrg(gn, club.orgId).id, club.id);
  const view = downView(gn, club.id);
  assert.equal(view.costShare.mode, 'shared');
  assert.ok([50, 25].includes(view.costShare.program.pct), 'the club sees its own tier');
  assert.ok(Object.values(view.units).every((u) => !('budget' in u) && !('programId' in u)), 'no one else’s budget travels');
  const fw = gn.published.framework;
  const t = adoptionOf(gn, [{ joined: true, adopted: { framework: { version: 2 } } }, { joined: true, adopted: { framework: { version: 1 } } }, { joined: true, adopted: {} }, { joined: false, adopted: {} }]);
  assert.deepEqual(t[fw.id], { current: 1, behind: 1, new: 1 });
});

test('roll-up: measures shared up add up per national objective (percentages averaged)', async () => {
  const { sharedMeasures, sharedFor } = await import('../src/platform/network.js');
  const fw = { objectives: [
    { id: 'n1', title: 'Grow', measure: { name: 'Members', unit: 'people', target: '100' } },
    { id: 'n2', title: 'Clear guides', measure: { name: 'Rated clear', unit: '%', target: '80' } },
    { id: 'n3', title: 'Grants', measure: { name: 'Dollars', unit: 'CAD', target: '1000' } },
  ] };
  const strategy = { nodes: {
    a: { id: 'a', type: 'objective', title: 'Grow here', alignsTo: 'n1', measures: [{ id: 'ma', name: 'Members', unit: 'people', target: '10' }] },
    b: { id: 'b', type: 'objective', title: 'Clear here', alignsTo: 'n2', measures: [{ id: 'mb', name: 'Rated clear', unit: '%', target: '80' }] },
    c: { id: 'c', type: 'objective', title: 'Our own thing', measures: [{ id: 'mc', name: 'Secret', unit: '', target: '1' }] },
  } };
  const data = { series: { ma: { points: [{ date: '2026-10-01', value: 6 }, { date: '2026-11-01', value: 8 }] }, mb: { points: [{ date: '2026-11-01', value: 70 }] }, mc: { points: [{ date: '2026-11-01', value: 99 }] } } };
  const shared = sharedMeasures(strategy, data);
  assert.deepEqual(shared.map((m) => m.id), ['ma', 'mb'], 'local priorities stay home');
  assert.equal(sharedFor('measures', { org: { network: { share: {} } }, strategy, data }), null, 'off until switched on');
  assert.equal(sharedFor('measures', { org: { network: { share: { measures: true } } }, strategy, data }).length, 2);

  const other = [{ alignsTo: 'n1', objective: 'Grow there', name: 'Members', unit: 'people', target: '20', points: [{ date: '2026-09-01', value: 10 }, { date: '2026-10-01', value: 12 }] },
    { alignsTo: 'n2', objective: 'Clear there', name: 'Rated clear', unit: '%', target: '80', points: [{ date: '2026-11-01', value: 90 }] }];
  const r = rollup(fw, [
    { unitId: 'u1', joined: true, measures: shared },
    { unitId: 'u2', joined: true, measures: other },
    { unitId: 'u3', joined: true, measures: null },
    { unitId: 'u4', joined: false, measures: null },
  ]);
  assert.equal(r.sharing, 2);
  assert.equal(r.notSharing, 1);
  assert.equal(r.latest, '2026-11-01');
  const [grow, clear, grants] = r.rows;
  assert.equal(grow.mode, 'sum');
  assert.equal(grow.total, 20);
  assert.equal(grow.ofTarget, 20);
  assert.equal(grow.offices.find((o) => o.unitId === 'u1').ofTarget, 80);
  // A late office's last value carries forward, so the line never dips for want of a report.
  assert.deepEqual(grow.months.map((m) => m.value), [10, 18, 20]);
  assert.equal(clear.mode, 'mean');
  assert.equal(clear.total, 80);
  assert.equal(grow.aim, 30);
  assert.equal(grow.ofAim, 67);
  assert.equal(grants.offices.length, 0);
  assert.equal(grants.total, null);
});

test('roll-up: the seeded federations share measures up with values', async () => {
  const { FEDERATION_CLIENTS } = await import('../src/platform/clients/federations.js');
  const { sharedFor } = await import('../src/platform/network.js');
  const branches = FEDERATION_CLIENTS.filter((c) => c.slug.startsWith('neighbours') || c.name.includes(': ')).slice(0, 12).map((c) => c.docs());
  const shared = branches.map((d) => sharedFor('measures', d)).filter(Boolean);
  assert.ok(shared.length >= 8, 'most offices share');
  assert.ok(shared.some((m) => m.some((x) => x.points.length === 6)), 'with six months of values');
  for (const m of shared.flat()) assert.ok(m.unit !== '%' || Number(m.target) > 10, 'a percentage target stays a percentage');
});

test('setting one up: an indented outline becomes offices, orgs and links', async () => {
  const { parseOffices, buildFederation, federationSummary, checkUnits } = await import('../src/platform/federation.js');
  const levels = [{ id: 'national', name: 'National office', plural: 'National office' }, { id: 'region', name: 'Region', plural: 'Regions' }, { id: 'local', name: 'Branch', plural: 'Branches' }];
  const text = 'Atlantic Region\n  Halifax\n  Moncton\nPacific (grouping)\n  Vancouver\n  Victoria\n\nPrairies\n';
  const { offices, problems } = parseOffices(text, levels);
  assert.deepEqual(problems, []);
  assert.equal(offices.length, 7);
  assert.equal(offices.find((o) => o.name === 'Pacific').grouping, true);
  assert.equal(offices.find((o) => o.name === 'Victoria').parentKey, offices.find((o) => o.name === 'Pacific').key);
  assert.match(parseOffices('A\n  B\n    C', levels).problems[0], /deeper than your 3 levels/);

  const f = buildFederation({ name: 'Test Clubs', hubSlug: 'testclubs', levels, offices, mode: 'hub', plans: { local: 'free' } });
  assert.deepEqual(checkUnits(f.doc), []);
  assert.equal(f.orgs.length, 1 + 6, 'the grouping has no org');
  assert.ok(f.orgs.every((o) => o.slug.length <= 40));
  assert.equal(new Set(f.orgs.map((o) => o.slug)).size, f.orgs.length);
  assert.equal(f.orgs.find((o) => o.name.endsWith('Halifax')).plan, 'free');
  // Vancouver skips the Pacific grouping and links straight to the hub.
  assert.deepEqual(f.links.find(([, m]) => m === 'testclubs-vancouver'), ['testclubs', 'testclubs-vancouver']);
  assert.deepEqual(f.links.find(([, m]) => m === 'testclubs-halifax'), ['testclubs-atlantic-region', 'testclubs-halifax']);
  const s = federationSummary(f.doc);
  assert.equal(s.offices, 8);
  assert.equal(s.withOrg, 7);
  assert.equal(s.mode, 'hub');
  assert.deepEqual(s.levels.map((l) => l.n), [1, 3, 4]);
});
