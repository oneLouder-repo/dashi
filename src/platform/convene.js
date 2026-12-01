import { t } from '../i18n/index.js';
/**
 * Convene (alpha 0.6, first slice, d 2026-11-28): gatherings for many orgs.
 * An org hosts an event; people sign up from the host org, from other Dashi
 * orgs in its network or federation, or as guests with no account. A seat is
 * not a membership: signing up never adds anyone to the host's people.
 * Pure: the server, the plugin and the tests share it.
 *
 *   convene doc (owned by the host org's Convene plugin) = { version, events: { id: Event } }
 *   Event = { id, title, about, start: 'YYYY-MM-DDTHH:MM' (host's local time), minutes, tz,
 *             online: url | '', place: text | '', audience, capacity: n | null,
 *             status: 'draft' | 'open' | 'closed', createdAt }
 *
 *   Registrations and board posts live on the server (they come from people
 *   outside the host org, so they can't be written into its document):
 *   Reg  = { id, hostOrgId, eventId, userId | null, homeOrgId | null, name, email, role, status, createdAt }
 *   Post = { id, hostOrgId, eventId, userId, homeOrgId, name, body, createdAt }
 *
 * Live video stays outside Dashi: `online` is a link to the call tool the
 * host already uses, shown only to the people signed up and the host.
 */

export const CONVENE_VERSION = 1;

export const AUDIENCES = [
  { id: 'org', label: t('learn.convene.ourPeople'), about: 'Only people in this organisation see it and sign up.' },
  { id: 'federation', label: t('learn.convene.ourFederation'), about: 'Every office in your federation sees it beside its own events.' },
  { id: 'network', label: t('learn.convene.ourNetwork'), about: 'Organisations linked with yours: your hub, members and their siblings.' },
  { id: 'public', label: t('learn.convene.anyoneWithTheLink'), about: 'Your network sees it, and guests with no Dashi account sign up from a link you share.' },
];
export const ROLES = [
  { id: 'host', label: t('learn.main.host') },
  { id: 'facilitator', label: t('learn.convene.facilitator') },
  { id: 'learner', label: t('learn.convene.takingPart') },
  { id: 'guest', label: t('learn.convene.guest') },
];

/** Guest seats per event, by plan (d: a per-plan guest allowance; numbers to be confirmed). null = no limit. */
export const GUEST_SEATS = { free: 10, basic: 50, standard: 200, network: 1000, custom: null };
export const guestSeatsFor = (plan) => (plan in GUEST_SEATS ? GUEST_SEATS[plan] : 10);

export const blankConvene = () => ({ version: CONVENE_VERSION, events: {} });

export function migrateConvene(doc) {
  const d = { ...blankConvene(), ...(doc ?? {}) };
  for (const e of Object.values(d.events)) {
    e.minutes ??= 60;
    e.audience = AUDIENCES.some((a) => a.id === e.audience) ? e.audience : 'org';
    e.status ??= 'open';
    e.capacity ??= null;
  }
  d.version = CONVENE_VERSION;
  return d;
}

/** A new event with sensible defaults. */
export const newEvent = (id, fields = {}) => ({
  id, title: '', about: '', start: '', minutes: 60, tz: 'local time', online: '', place: '', audience: 'org', capacity: null, status: 'draft', createdAt: new Date().toISOString(), ...fields,
});

/** Problems that stop an event from opening for sign-up. */
export function checkEvent(e) {
  const out = [];
  if (!String(e.title ?? '').trim()) out.push('Give it a title.');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(e.start ?? '')) out.push('Choose a date and a start time.');
  if (!(Number(e.minutes) > 0)) out.push('How long does it run?');
  if (e.online && !/^https:\/\/[^\s]+$/.test(e.online)) out.push('The call link should start with https://.');
  if (e.capacity != null && !(Number(e.capacity) > 0)) out.push('Seats should be a number, or left empty for no limit.');
  return out;
}

/**
 * Can an org see an event? rel is how the viewing org stands to the host:
 * 'self', 'federation' (an office in the host's federation), 'network'
 * (linked), or 'none'. Drafts are the host's own.
 */
export function canSee(event, rel) {
  if (rel === 'self') return true;
  if (event.status === 'draft') return false;
  if (event.audience === 'org') return false;
  if (event.audience === 'federation') return rel === 'federation';
  return rel === 'federation' || rel === 'network';
}

/** Upcoming first (soonest at the top), then past ones (latest first); today counts as upcoming. */
export function byWhen(events, today) {
  const up = events.filter((e) => (e.start ?? '').slice(0, 10) >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = events.filter((e) => (e.start ?? '').slice(0, 10) < today).sort((a, b) => b.start.localeCompare(a.start));
  return { up, past };
}

/** Who signed up, by where they come from: { total, ours, orgs: [{ id, n }], otherOrgs, guests, roles: { [role]: n } }. */
export function whoIsComing(regs, hostOrgId) {
  const live = regs.filter((r) => r.status !== 'cancelled');
  const orgs = new Map();
  for (const r of live) if (r.homeOrgId && r.homeOrgId !== hostOrgId) orgs.set(r.homeOrgId, (orgs.get(r.homeOrgId) ?? 0) + 1);
  const roles = {};
  for (const r of live) roles[r.role] = (roles[r.role] ?? 0) + 1;
  return {
    total: live.length,
    ours: live.filter((r) => r.homeOrgId === hostOrgId).length,
    orgs: [...orgs].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n),
    otherOrgs: live.filter((r) => r.homeOrgId && r.homeOrgId !== hostOrgId).length,
    guests: live.filter((r) => !r.homeOrgId).length,
    roles,
  };
}

/** Seats left (null = no limit), and guest seats left under the host's plan. */
export function seatsLeft(event, regs, plan) {
  const live = regs.filter((r) => r.status !== 'cancelled');
  const cap = event.capacity == null ? null : Number(event.capacity);
  const guestCap = guestSeatsFor(plan);
  return {
    seats: cap == null ? null : Math.max(0, cap - live.length),
    guests: guestCap == null ? null : Math.max(0, guestCap - live.filter((r) => !r.homeOrgId).length),
  };
}

/** When it ends, as 'YYYY-MM-DDTHH:MM' in the same local time. */
export function endOf(event) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(event.start ?? '')) return null;
  const [d, tt] = event.start.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [hh, mm] = tt.split(':').map(Number);
  const end = new Date(Date.UTC(y, mo - 1, da, hh, mm + Number(event.minutes || 0)));
  return end.toISOString().slice(0, 16);
}
