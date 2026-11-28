import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSee, checkEvent, byWhen, whoIsComing, seatsLeft, endOf, migrateConvene, newEvent, guestSeatsFor } from '../src/platform/convene.js';

test('who sees an event: the host always; drafts and our-people events stay home', () => {
  const e = (audience, status = 'open') => ({ audience, status });
  assert.equal(canSee(e('org', 'draft'), 'self'), true);
  assert.equal(canSee(e('public', 'draft'), 'network'), false);
  assert.equal(canSee(e('org'), 'federation'), false);
  assert.equal(canSee(e('federation'), 'federation'), true);
  assert.equal(canSee(e('federation'), 'network'), false);
  assert.equal(canSee(e('network'), 'network'), true);
  assert.equal(canSee(e('public'), 'federation'), true);
  assert.equal(canSee(e('public'), 'none'), false, 'guests come in by the link, not the list');
});

test('an event needs a title, a start and a sensible call link before it opens', () => {
  const ok = newEvent('e1', { title: 'Briefing', start: '2026-12-10T19:00', online: 'https://meet.example/x' });
  assert.deepEqual(checkEvent(ok), []);
  assert.equal(checkEvent({ ...ok, title: ' ' }).length, 1);
  assert.match(checkEvent({ ...ok, online: 'http://insecure.example' })[0], /https/);
  assert.match(checkEvent({ ...ok, start: '2026-12-10' })[0], /date/);
  assert.equal(endOf({ start: '2026-12-10T23:30', minutes: 90 }), '2026-12-11T01:00');
  assert.equal(migrateConvene({ events: { a: { id: 'a', audience: 'odd' } } }).events.a.audience, 'org');
});

test('who is coming, seats and guest seats', () => {
  const regs = [
    { homeOrgId: 'host', role: 'host', status: 'going' },
    { homeOrgId: 'b1', role: 'learner', status: 'going' },
    { homeOrgId: 'b1', role: 'learner', status: 'going' },
    { homeOrgId: 'b2', role: 'learner', status: 'cancelled' },
    { homeOrgId: null, role: 'guest', status: 'going' },
  ];
  const w = whoIsComing(regs, 'host');
  assert.equal(w.total, 4);
  assert.equal(w.ours, 1);
  assert.equal(w.otherOrgs, 2);
  assert.deepEqual(w.orgs, [{ id: 'b1', n: 2 }]);
  assert.equal(w.guests, 1);
  assert.deepEqual(seatsLeft({ capacity: 5 }, regs, 'free'), { seats: 1, guests: guestSeatsFor('free') - 1 });
  assert.deepEqual(seatsLeft({ capacity: null }, regs, 'custom'), { seats: null, guests: null });
  const { up, past } = byWhen([{ start: '2026-12-01T10:00' }, { start: '2026-11-01T10:00' }, { start: '2026-11-28T09:00' }], '2026-11-28');
  assert.deepEqual(up.map((e) => e.start.slice(0, 10)), ['2026-11-28', '2026-12-01']);
  assert.equal(past.length, 1);
});

test('the seeded events: every sign-up names a real seeded org and staff member', async () => {
  const { CONVENE_SEED, federationDocs } = await import('../src/platform/clients/federations.js');
  for (const s of CONVENE_SEED) {
    const host = federationDocs(s.hostOrgId);
    assert.ok(host.convene.events[s.eventId], `${s.eventId} is in ${s.hostOrgId}`);
    for (const r of [...s.regs, ...s.posts]) if (!r.guest) assert.ok(federationDocs(r.orgId).org.staff[r.staffId], `${r.staffId} exists`);
  }
});
