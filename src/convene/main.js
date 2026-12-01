import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { EmptyState } from '../ui/EmptyState.js';
import { setCrumbs } from '../ui/crumbs.js';
import { uiConfirm } from '../ui/dialog.js';
import { saveDoc, canWriteDoc, isHosted, session } from '../platform/storage.js';
import { loadOrg, loadConvene, loadHub } from '../platform/docs.js';
import { enabledPlugins, linkTo } from '../plugins.js';
import { isHubDoc } from '../platform/federation.js';
import { AUDIENCES, ROLES, newEvent, checkEvent, byWhen, endOf, guestSeatsFor } from '../platform/convene.js';
import { locale, t } from '../i18n/index.js';

/**
 * Convene (alpha 0.6, first slice, experimental): gatherings for many orgs.
 *
 *   #upcoming                 what I can sign up for: ours, the federation's and the network's
 *   #hosting                  what we host, drafts included
 *   #event/<hostId>/<id>      one event: details, sign-up, who's coming, the board
 *   #new, #edit/<id>          the host's form
 *   #about                    quick reference
 *
 * Our events are in our own `convene` doc; everything that crosses orgs
 * (the list, sign-ups, the board) goes through /api/convene (server/convene.js).
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'convene', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'cv-app');
let side = h('nav');
const main = h('section', { class: 'palette-main cv-main' });
app.replaceChildren(side, main);

const canEdit = canWriteDoc('convene');
const doc = loadConvene();
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const amHub = plugins.has('hub') && isHubDoc(loadHub(), org.id);
/** The server's list: { events } or null before it comes; detail answers by key. */
let list = null;
let listAsked = false;
const detail = new Map();
let filter = 'all';

const api = async (method, url, body) => {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? t('learn.main.theServerSaid', { status: res.status }));
  return out;
};
/** A count with its noun, in the reader's language: n(3, 'block') → '3 blocks'. */
const n = (count, word, _plural = null) => t(`learn.count.${word.replace(/[ -](\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const at = (s) => new Date(`${s}:00`);
const day = (s) => at(s).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = (s) => at(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
const monthOf = (s) => at(s).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const ago = (iso) => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) + ', ' + new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const chip = (text, cls = '') => h('span', { class: `cv-chip ${cls}` }, text);
const REL = { self: t('learn.main.ours'), federation: t('learn.main.federation'), network: t('learn.main.network') };
// Inside a federation, "Federation: Office" reads as just "Office"; the hub keeps its full name.
const family = org.name.split(': ')[0];
const short = (name) => (name && name.startsWith(`${family}: `) ? name.slice(family.length + 2) : name ?? '');
const uid = () => `ev_${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;

function loadList(force = false) {
  if (!isHosted() || (listAsked && !force)) return;
  listAsked = true;
  api('GET', '/api/convene/events').then((out) => { list = out; render(); }).catch((err) => { list = { events: [], error: err.message }; render(); });
}
function loadDetail(host, id) {
  const key = `${host}/${id}`;
  api('GET', `/api/convene/event?host=${encodeURIComponent(host)}&id=${encodeURIComponent(id)}`)
    .then((out) => { detail.set(key, out); render(); })
    .catch((err) => { detail.set(key, { error: err.message }); render(); });
}
const refresh = (host, id) => { loadList(true); if (host) loadDetail(host, id); };

const route = () => location.hash.slice(1).split('/');

function render() {
  loadList();
  const [view = 'upcoming', a, b] = route();
  drawSide(view);
  setCrumbs([]);
  let body;
  if (view === 'about') body = About();
  else if (!isHosted()) body = page('upcoming', EmptyState({ icon: 'sec-convene', title: t('learn.main.conveneWorksOnTheHosted'), text: t('learn.main.eventsCrossOrganisationsSoSign') }));
  else if (view === 'event' && a && b) body = EventPage(a, b);
  else if (view === 'new' && canEdit) body = Form(null);
  else if (view === 'edit' && a && canEdit && doc.events[a]) body = Form(doc.events[a]);
  else if (view === 'hosting') body = Hosting();
  else body = Upcoming();
  main.replaceChildren(body);
}
addEventListener('hashchange', () => { main.scrollTop = 0; render(); });

const TABS = () => [
  { id: 'upcoming', label: t('learn.main.upcoming'), icon: 'calendar' },
  { id: 'hosting', label: t('learn.main.hosting'), icon: 'users' },
  canEdit && { id: 'new', label: t('learn.main.newEvent'), icon: 'plus' },
  { id: 'about', label: t('learn.main.about'), icon: 'help', more: true },
];
const page = (current, ...children) => h('div', { class: 'cv-page' }, PluginHeader('convene', { tabs: TABS(), current }), ...children);

function drawSide(view) {
  const events = list?.events ?? [];
  const { up } = byWhen(events, today());
  const going = up.filter((e) => e.going).length;
  const hosting = Object.values(doc.events);
  side = swapSide(side, SideNav({ label: t('learn.main.convene'), sections: [
    { title: t('learn.main.conveneExperimental'), items: [
      { label: t('learn.main.upcoming'), sub: list ? `${n(up.length, 'event')}${going ? ` · ${t('learn.tpl.signedUp', { n: going })}` : ''}` : t('learn.main.gatheringsYouCanJoin'), icon: 'calendar', href: '#upcoming', on: view === 'upcoming' || view === 'event' },
      { label: t('learn.main.hosting'), sub: hosting.length ? `${n(hosting.length, 'event')}, ${t('learn.tpl.drafts', { n: hosting.filter((e) => e.status === 'draft').length })}` : t('learn.main.nothingHostedYet'), icon: 'users', href: '#hosting', on: view === 'hosting' },
      canEdit && { label: t('learn.main.newEvent'), sub: t('learn.main.forYourPeopleNetworkOr'), icon: 'plus', href: '#new', on: view === 'new' || view === 'edit' },
      { label: t('learn.main.about'), sub: t('learn.main.howConveneWorks'), icon: 'help', href: '#about', on: view === 'about' },
    ] },
    { title: t('learn.main.comingNext'), items: [
      { label: t('learn.main.whiteboards'), sub: t('learn.main.forTeachSessions'), icon: 'notePencil' },
      { label: t('learn.main.sessionsFromAKit'), sub: t('learn.main.aNationalEventRunLocally'), icon: 'flag' },
    ] },
  ] }));
  side.classList.add('cv-side');
}

/* ------------------------------------------------------------ lists */

function Card(e) {
  const when = e.start ? at(e.start) : null;
  const full = e.seatsLeft === 0 && !e.going;
  const state = e.status === 'draft' ? chip(t('learn.main.draft'), 'cv-muted') : e.status === 'closed' ? chip(t('learn.main.signUpClosed'), 'cv-muted') : e.going ? chip(t('learn.join.youreSignedUp'), 'cv-going') : full ? chip(t('learn.main.full'), 'cv-warn') : null;
  return h('a', { class: `cv-card${e.going ? ' is-going' : ''}`, href: `#event/${e.host?.id ?? org.id}/${e.id}` },
    h('span', { class: 'cv-date', 'aria-hidden': 'true' }, when ? [h('b', {}, String(when.getDate())), h('small', {}, when.toLocaleDateString(locale(), { month: 'short' }))] : h('small', {}, t('learn.main.tbc'))),
    h('span', { class: 'cv-card-text' },
      h('strong', {}, e.title || t('learn.main.untitledEvent')),
      h('small', {}, [e.start && `${day(e.start)}, ${time(e.start)}`, e.online ? t('learn.main.online') : null, e.place || null].filter(Boolean).join(' · ')),
      h('span', { class: 'cv-tags' },
        chip(e.rel && e.rel !== 'self' ? `${REL[e.rel]} · ${short(e.host?.name)}` : t('learn.main.ours'), e.rel && e.rel !== 'self' ? 'cv-from' : 'cv-ours'),
        chip(AUDIENCES.find((x) => x.id === e.audience)?.label ?? e.audience, 'cv-aud'),
        state)),
    h('span', { class: 'cv-count' }, h('b', {}, String(e.count ?? 0)), h('small', {}, e.capacity ? t('learn.tpl.ofSeats', { n: e.capacity }) : t('learn.main.signedUp'))));
}

const FILTERS = [
  { id: 'all', label: t('learn.main.all'), test: () => true },
  { id: 'going', label: t('learn.main.signedUp2'), test: (e) => e.going },
  { id: 'self', label: t('learn.main.ours'), test: (e) => e.rel === 'self' },
  { id: 'federation', label: t('learn.main.federation'), test: (e) => e.rel === 'federation' },
  { id: 'network', label: t('learn.main.network'), test: (e) => e.rel === 'network' },
];

function Upcoming() {
  if (!list) return page('upcoming', h('p', { class: 'cv-note' }, t('learn.main.lookingForEvents')));
  if (list.error) return page('upcoming', h('p', { class: 'cv-note' }, list.error));
  const shown = list.events.filter((e) => e.status !== 'draft');
  const { up, past } = byWhen(shown.filter(FILTERS.find((f) => f.id === filter).test), today());
  const months = new Map();
  for (const e of up) months.set(monthOf(e.start), [...(months.get(monthOf(e.start)) ?? []), e]);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, byWhen(shown.filter(f.test), today()).up.length]));
  return page('upcoming',
    h('div', { class: 'cv-filters', role: 'group', 'aria-label': t('learn.main.show') }, FILTERS.filter((f) => f.id === 'all' || counts[f.id]).map((f) => h('button', {
      type: 'button', class: `btn btn-xs ${filter === f.id ? 'btn-primary' : 'btn-ghost'}`, 'aria-pressed': String(filter === f.id), onclick: () => { filter = f.id; render(); },
    }, f.label, h('span', { class: 'cv-n' }, String(counts[f.id]))))),
    up.length ? [...months].map(([m, evs]) => h('section', { class: 'cv-month' }, h('h3', {}, m), h('div', { class: 'cv-cards' }, evs.map(Card))))
      : EmptyState({ icon: 'sec-convene', title: t('learn.main.nothingComingUp'), text: t('learn.main.eventsYourOrganisationHostsAnd'), actions: canEdit ? [h('a', { class: 'btn btn-sm btn-primary', href: '#new' }, icon('plus', 14), t('learn.main.newEvent'))] : [] }),
    past.length > 0 && h('details', { class: 'cv-past' }, h('summary', {}, t('learn.main.past2', { n: past.length })), h('div', { class: 'cv-cards' }, past.slice(0, 30).map(Card))));
}

function Hosting() {
  const server = new Map((list?.events ?? []).filter((e) => e.rel === 'self').map((e) => [e.id, e]));
  const mine = Object.values(doc.events).map((e) => ({ ...e, ...(server.get(e.id) ?? {}), status: e.status, title: e.title, rel: 'self', host: { id: org.id, name: org.name } }));
  const { up, past } = byWhen(mine.filter((e) => e.start), today());
  const undated = mine.filter((e) => !e.start);
  return page('hosting',
    h('p', { class: 'cv-note' }, t('learn.convene.guestSeatsNote', { seats: guestSeatsFor(session()?.org?.plan) ?? t('learn.convene.noLimit') })),
    mine.length ? [
      up.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, t('learn.main.comingUp')), h('div', { class: 'cv-cards' }, up.map(Card))),
      undated.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, t('learn.main.noDateYet')), h('div', { class: 'cv-cards' }, undated.map(Card))),
      past.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, t('learn.main.past')), h('div', { class: 'cv-cards' }, past.map(Card))),
    ] : EmptyState({ icon: 'sec-convene', title: t('learn.main.nothingHostedYet'), text: t('learn.main.hostAGatheringForYour'), actions: canEdit ? [h('a', { class: 'btn btn-sm btn-primary', href: '#new' }, icon('plus', 14), t('learn.main.newEvent'))] : [] }));
}

/* ------------------------------------------------------------ one event */

function EventPage(host, id) {
  const key = `${host}/${id}`;
  const e = detail.get(key);
  if (!e) { loadDetail(host, id); return page('upcoming', h('p', { class: 'cv-note' }, t('learn.main.openingTheEvent'))); }
  if (e.error) return page('upcoming', h('p', { class: 'cv-note' }, e.error), h('a', { class: 'btn btn-sm', href: '#upcoming' }, t('learn.main.backToUpcoming')));
  const end = endOf(e);
  const sameDay = end && end.slice(0, 10) === e.start.slice(0, 10);
  const act = async (fn, note) => { try { await fn(); if (note) toast(note); refresh(host, id); } catch (err) { toast(err.message, 'error'); } };

  const consent = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'cv-consent' });
  const signUp = e.going
    ? h('div', { class: 'cv-signed' },
      h('p', {}, icon('check', 15), h('strong', {}, t('learn.main.youreSignedUp'))),
      e.online && /^https:/.test(e.online) && h('a', { class: 'btn btn-sm btn-primary', href: e.online, target: '_blank', rel: 'noopener' }, icon('video', 14), t('learn.main.joinTheCall')),
      h('button', { class: 'btn btn-xs btn-ghost', onclick: () => act(() => api('DELETE', `/api/convene/register?host=${encodeURIComponent(host)}&id=${encodeURIComponent(id)}`), t('learn.main.yourSeatIsCancelled')) }, t('learn.main.cancelMySeat')))
    : e.status !== 'open' ? h('p', { class: 'cv-note' }, e.status === 'draft' ? t('learn.main.aDraftOpenItFor') : t('learn.join.signUpHasClosed'))
      : e.seatsLeft === 0 ? h('p', { class: 'cv-note' }, t('learn.main.thisEventIsFull'))
        : h('form', { class: 'cv-signup', onsubmit: (ev) => { ev.preventDefault(); act(() => api('POST', '/api/convene/register', { host, id, consent: consent.checked }), t('learn.main.signedUpFor', { title: e.title })); } },
          h('label', { class: 'cv-consent' }, consent, h('span', {}, e.mine ? t('learn.main.shareMyNameWithThe') : t('learn.main.shareMyNameEmailAnd', { name: e.host.name, name2: e.host.name }))),
          h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, t('learn.join.signMeUp')),
          e.seatsLeft != null && h('small', { class: 'cv-note' }, t('learn.main.left', { num: n(e.seatsLeft, 'seat') })));

  const who = h('div', { class: 'cv-who' },
    h('b', {}, n(e.count, 'person', 'people')),
    h('small', {}, [e.from.ours && t('learn.tpl.fromWho', { n: e.from.ours, who: e.mine ? t('learn.tpl.us') : short(e.host.name) }), e.from.otherOrgs && t('learn.tpl.fromOrgs', { n: e.from.otherOrgs, orgs: n(e.from.orgs, 'other organisation') }), e.from.guests && n(e.from.guests, 'guest')].filter(Boolean).join(' · ') || t('learn.main.nobodyYet')));

  const guestLink = e.mine && e.audience === 'public' ? `${location.origin}/join.html?id=${encodeURIComponent(e.id)}` : null;
  return page(e.mine ? 'hosting' : 'upcoming',
    h('div', { class: 'cv-back' }, h('a', { href: e.mine ? '#hosting' : '#upcoming' }, '‹ ', e.mine ? t('learn.main.hosting') : t('learn.main.upcoming')),
      e.mine && canEdit && h('a', { class: 'btn btn-xs btn-outline', href: `#edit/${e.id}` }, icon('notePencil', 13), t('learn.main.edit'))),
    h('div', { class: 'cv-detail' },
      h('div', { class: 'cv-stack' },
        h('section', { class: 'cv-panel' },
          h('h2', {}, e.title),
          h('div', { class: 'cv-tags' }, chip(e.mine ? t('learn.main.ours') : `${REL[e.rel] ?? t('learn.main.from')} · ${short(e.host.name)}`, e.mine ? 'cv-ours' : 'cv-from'), chip(AUDIENCES.find((x) => x.id === e.audience)?.label ?? '', 'cv-aud'), e.status !== 'open' && chip(e.status === 'draft' ? t('learn.main.draft') : t('learn.main.signUpClosed'), 'cv-muted')),
          e.about ? h('div', { class: 'cv-about' }, e.about.split(/\n{2,}/).map((p) => h('p', {}, p))) : h('p', { class: 'cv-note' }, t('learn.main.noDescriptionYet'))),
        Board(e, host, id, act),
        e.registrations && Registrations(e)),
      h('aside', { class: 'cv-stack' },
        h('section', { class: 'cv-panel cv-when' },
          h('p', {}, icon('calendar', 15), h('span', {}, h('strong', {}, day(e.start)), h('br'), `${time(e.start)}${end ? ` ${t('learn.tpl.toTime', { time: sameDay ? time(end) : `${day(end)}, ${time(end)}` })}` : ''}${e.tz ? ` (${e.tz})` : ''}`)),
          e.place && h('p', {}, icon('pin', 15), h('span', {}, e.place)),
          e.online && h('p', {}, icon('video', 15), h('span', {}, /^https:/.test(e.online) ? (e.going || e.mine ? h('a', { href: e.online, target: '_blank', rel: 'noopener' }, t('learn.main.theCallLink')) : t('learn.main.online')) : t('learn.tpl.online', { where: e.online })))),
        e.mine ? h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.youreHosting')), h('p', { class: 'cv-note' }, e.status === 'open' ? t('learn.main.openForSignUpYour') : e.status === 'draft' ? t('learn.main.aDraftOnlyYourPeople') : t('learn.join.signUpHasClosed')))
          : h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.yourSeat')), signUp),
        h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.whosComing')), who,
          e.mine && e.guestSeatsLeft != null && e.audience === 'public' && h('small', { class: 'cv-note' }, t('learn.main.leftOnYourPlan', { num: n(e.guestSeatsLeft, 'guest seat') }))),
        guestLink && h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.guests')),
          h('p', { class: 'cv-note' }, t('learn.main.peopleWithNoDashiAccount')),
          h('div', { class: 'cv-link' }, h('code', {}, guestLink), h('button', { class: 'btn btn-xs', onclick: () => { navigator.clipboard?.writeText(guestLink).then(() => toast(t('learn.main.linkCopied')), () => toast(t('learn.main.copyItFromTheBox'))); } }, icon('copy', 13), t('learn.main.copy')))))));
}

function Board(e, host, id, act) {
  if (!e.board) return h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.board')), h('p', { class: 'cv-note' }, t('learn.main.signUpToReadAnd')));
  const box = h('textarea', { class: 'textarea textarea-sm', name: 'cv-post', rows: 3, placeholder: e.going || e.mine ? t('learn.main.askAQuestionShareA') : '', 'aria-label': t('learn.main.writeOnTheBoard') });
  return h('section', { class: 'cv-panel cv-board' },
    h('header', { class: 'cv-panel-head' }, h('h3', {}, t('learn.main.board')), h('small', { class: 'cv-note' }, e.mine ? t('learn.convene.forSignedUpAndYours') : t('learn.convene.forSignedUpAndHosts', { host: e.host.name }))),
    e.board.length ? h('ol', { class: 'cv-posts' }, e.board.map((p) => h('li', {},
      h('div', { class: 'cv-post-head' }, h('strong', {}, p.name), p.home && h('small', {}, short(p.home)), h('small', { class: 'cv-note' }, ago(p.createdAt)),
        (p.yours || (e.mine && canEdit)) && h('button', { class: 'btn btn-ghost btn-xs', 'aria-label': t('learn.main.takeThisPostDown'), onclick: async () => { if (await uiConfirm(t('learn.main.takeThisPostDown2'), { ok: t('learn.main.takeItDown') })) act(() => api('DELETE', `/api/convene/board/${p.id}`), t('learn.main.postTakenDown')); } }, icon('trash', 13))),
      h('p', {}, p.body)))) : h('p', { class: 'cv-note' }, t('learn.main.nothingOnTheBoardYet')),
    h('form', { class: 'cv-compose', onsubmit: (ev) => { ev.preventDefault(); if (box.value.trim()) act(() => api('POST', '/api/convene/board', { host, id, body: box.value })); } },
      box, h('button', { class: 'btn btn-sm', type: 'submit' }, t('learn.main.post'))));
}

function Registrations(e) {
  const rows = [...e.registrations].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const role = (r) => ROLES.find((x) => x.id === r.role)?.label ?? r.role;
  return h('section', { class: 'cv-panel' },
    h('header', { class: 'cv-panel-head' }, h('h3', {}, t('learn.main.signedUp2')), h('small', { class: 'cv-note' }, t('learn.main.onlyYourOrganisationsEditorsSee'))),
    rows.length ? h('div', { class: 'cv-table-wrap' }, h('table', { class: 'cv-table' },
      h('thead', {}, h('tr', {}, [t('learn.main.name'), t('learn.main.from'), t('learn.main.email'), t('learn.main.takingPartAs'), t('learn.main.signedUp2')].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', {}, r.name), h('td', {}, r.homeOrgId === org.id ? chip(t('learn.main.ours'), 'cv-ours') : r.home ? short(r.home) : chip(t('learn.convene.guest'), 'cv-aud')),
        h('td', {}, r.email ? h('a', { href: `mailto:${r.email}` }, r.email) : ''), h('td', {}, role(r)), h('td', {}, ago(r.createdAt))))))) : h('p', { class: 'cv-note' }, t('learn.main.nobodyYet2')));
}

/* ------------------------------------------------------------ the host's form */

function Form(existing) {
  const e = existing ? structuredClone(existing) : newEvent(uid(), { tz: Intl.DateTimeFormat().resolvedOptions().timeZone?.split('/').pop()?.replace(/_/g, ' ') ?? 'local time' });
  const [d0, t0] = (e.start || 'T').split('T');
  const f = {
    title: h('input', { class: 'input input-sm', name: 'cv-title', value: e.title, placeholder: t('learn.main.whatIsItCalled'), required: true }),
    about: h('textarea', { class: 'textarea textarea-sm', name: 'cv-about', rows: 6, placeholder: t('learn.main.whatHappensWhoItsFor') }, e.about),
    date: h('input', { class: 'input input-sm', type: 'date', name: 'cv-date', value: d0 }),
    time: h('input', { class: 'input input-sm', type: 'time', name: 'cv-time', value: t0 }),
    minutes: h('select', { class: 'select select-sm', name: 'cv-minutes', 'aria-label': t('learn.main.howLong') }, options([30, 45, 60, 90, 120, 180, 240, 360, 480].map((m) => ({ id: String(m), label: m < 60 ? t('learn.tpl.minutes', { n: m }) : t('learn.tpl.hours', { n: m / 60 }) })), String(e.minutes))),
    tz: h('input', { class: 'input input-sm', name: 'cv-tz', value: e.tz, placeholder: t('learn.main.halifaxTime') }),
    online: h('input', { class: 'input input-sm', type: 'url', name: 'cv-online', value: e.online, placeholder: t('learn.tpl.callPlaceholder') }),
    place: h('input', { class: 'input input-sm', name: 'cv-place', value: e.place, placeholder: t('learn.main.aRoomOrAddressIf') }),
    capacity: h('input', { class: 'input input-sm', type: 'number', min: 1, name: 'cv-capacity', value: e.capacity ?? '', placeholder: t('learn.main.noLimit') }),
  };
  const audiences = AUDIENCES.filter((a) => a.id !== 'federation' || amHub || e.audience === 'federation');
  const aud = h('div', { class: 'cv-auds', role: 'radiogroup', 'aria-label': t('learn.main.whoCanSeeIt') }, audiences.map((a) => h('label', { class: 'cv-aud-opt' },
    h('input', { type: 'radio', name: 'cv-aud', value: a.id, checked: e.audience === a.id }), h('span', {}, h('strong', {}, a.label), h('small', {}, a.about)))));
  const problems = h('ul', { class: 'cv-problems', 'aria-live': 'polite' });
  const read = () => ({
    ...e, title: f.title.value.trim(), about: f.about.value.trim(), start: f.date.value && f.time.value ? `${f.date.value}T${f.time.value}` : '',
    minutes: Number(f.minutes.value), tz: f.tz.value.trim(), online: f.online.value.trim(), place: f.place.value.trim(),
    capacity: f.capacity.value ? Number(f.capacity.value) : null, audience: aud.querySelector('input:checked')?.value ?? 'org',
  });
  const save = (status) => {
    const next = { ...read(), status };
    const bad = status === 'draft' ? (next.title ? [] : [t('learn.main.giveItATitle')]) : checkEvent(next);
    problems.replaceChildren(...bad.map((p) => h('li', {}, icon('warn', 13), p)));
    if (bad.length) return;
    doc.events[next.id] = next;
    saveDoc('convene', doc);
    toast(status === 'open' ? t('learn.tpl.openForSignUp', { title: next.title }) : status === 'closed' ? t('learn.main.signUpClosed') : t('learn.main.savedAsADraft'));
    detail.delete(`${org.id}/${next.id}`);
    loadList(true);
    location.hash = `#event/${org.id}/${next.id}`;
  };
  const row = (label, ...kids) => h('label', { class: 'cv-field' }, h('span', {}, label), ...kids);
  return page(existing ? 'hosting' : 'new',
    h('form', { class: 'cv-panel cv-form', onsubmit: (ev) => { ev.preventDefault(); save('open'); } },
      h('h2', {}, existing ? t('learn.tpl.editEvent', { title: existing.title || t('learn.tpl.event') }) : t('learn.main.newEvent')),
      row(t('learn.main.title'), f.title),
      row(t('learn.main.about'), f.about),
      h('div', { class: 'cv-row3' }, row(t('learn.main.date'), f.date), row(t('learn.main.starts2'), f.time), row(t('learn.main.howLong'), f.minutes)),
      h('div', { class: 'cv-row2' }, row(t('learn.main.timeZone'), f.tz), row(t('learn.main.seats'), f.capacity)),
      row(t('learn.main.online'), f.online),
      row(t('learn.main.inPerson'), f.place),
      h('fieldset', { class: 'cv-field' }, h('legend', {}, t('learn.main.whoCanSeeItAnd')), aud),
      problems,
      h('div', { class: 'cv-actions' },
        h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, e.status === 'open' ? t('learn.main.save') : t('learn.main.openForSignUp')),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => save('draft') }, t('learn.main.saveAsADraft')),
        existing && e.status === 'open' && h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => save('closed') }, t('learn.main.closeSignUp')),
        existing && h('button', { class: 'btn btn-sm btn-ghost btn-error', type: 'button', onclick: async () => {
          if (!await uiConfirm(t('learn.main.deletePeopleSignedUpLose', { value: existing.title || 'this event' }), { ok: t('learn.main.delete') })) return;
          delete doc.events[existing.id]; saveDoc('convene', doc); toast(t('learn.main.eventDeleted')); loadList(true); location.hash = '#hosting';
        } }, t('learn.main.delete'))),
      h('p', { class: 'cv-note' }, t('learn.main.theCallLinkShowsOnly'))));
}

function About() {
  const ref = (title, rows) => h('section', { class: 'cv-panel' }, h('h3', {}, title), h('dl', { class: 'cv-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return page('about', h('div', { class: 'cv-two' },
    ref(t('learn.main.howConveneWorks'), [
      [t('learn.main.events'), t('learn.main.anOrganisationHostsAnEvent')],
      [t('learn.main.aSeatNotAMembership'), t('learn.main.peopleSignUpFromYour')],
      [t('learn.main.theBoard'), t('learn.main.eachEventHasABoard')],
      [t('learn.main.federations'), t('learn.main.everyOfficeSeesTheHubs')],
      [t('learn.main.video'), t('learn.main.aLinkToTheCall')],
    ]),
    ref(t('learn.main.whoCanSeeIt'), AUDIENCES.map((a) => [a.label, a.about])),
    plugins.has('hub') && h('section', { class: 'cv-panel' }, h('h3', {}, t('learn.main.yourFederation')), h('p', {}, h('a', { href: linkTo('hub') }, t('learn.main.openTheHub')), t('learn.main.toSeeTheOfficesWhat')))));
}

render();
