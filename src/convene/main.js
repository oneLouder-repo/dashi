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
import { locale } from '../i18n/index.js';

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
  if (!res.ok) throw new Error(out.error ?? `The server said ${res.status}`);
  return out;
};
const n = (count, word, plural = `${word}s`) => `${Number(count).toLocaleString(locale())} ${count === 1 ? word : plural}`;
const at = (s) => new Date(`${s}:00`);
const day = (s) => at(s).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = (s) => at(s).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
const monthOf = (s) => at(s).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const ago = (iso) => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) + ', ' + new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const chip = (text, cls = '') => h('span', { class: `cv-chip ${cls}` }, text);
const REL = { self: 'Ours', federation: 'Federation', network: 'Network' };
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
  else if (!isHosted()) body = page('upcoming', EmptyState({ icon: 'sec-convene', title: 'Convene works on the hosted platform', text: 'Events cross organisations, so sign-ups and boards live on the server. Open Dashi at your organisation’s address to use it.' }));
  else if (view === 'event' && a && b) body = EventPage(a, b);
  else if (view === 'new' && canEdit) body = Form(null);
  else if (view === 'edit' && a && canEdit && doc.events[a]) body = Form(doc.events[a]);
  else if (view === 'hosting') body = Hosting();
  else body = Upcoming();
  main.replaceChildren(body);
}
addEventListener('hashchange', () => { main.scrollTop = 0; render(); });

const TABS = () => [
  { id: 'upcoming', label: 'Upcoming', icon: 'calendar' },
  { id: 'hosting', label: 'Hosting', icon: 'users' },
  canEdit && { id: 'new', label: 'New event', icon: 'plus' },
  { id: 'about', label: 'About', icon: 'help', more: true },
];
const page = (current, ...children) => h('div', { class: 'cv-page' }, PluginHeader('convene', { tabs: TABS(), current }), ...children);

function drawSide(view) {
  const events = list?.events ?? [];
  const { up } = byWhen(events, today());
  const going = up.filter((e) => e.going).length;
  const hosting = Object.values(doc.events);
  side = swapSide(side, SideNav({ label: 'Convene', sections: [
    { title: 'Convene · experimental', items: [
      { label: 'Upcoming', sub: list ? `${n(up.length, 'event')}${going ? ` · ${going} signed up` : ''}` : 'Gatherings you can join', icon: 'calendar', href: '#upcoming', on: view === 'upcoming' || view === 'event' },
      { label: 'Hosting', sub: hosting.length ? `${n(hosting.length, 'event')}, ${hosting.filter((e) => e.status === 'draft').length} drafts` : 'Nothing hosted yet', icon: 'users', href: '#hosting', on: view === 'hosting' },
      canEdit && { label: 'New event', sub: 'For your people, network or anyone', icon: 'plus', href: '#new', on: view === 'new' || view === 'edit' },
      { label: 'About', sub: 'How Convene works', icon: 'help', href: '#about', on: view === 'about' },
    ] },
    { title: 'Coming next', items: [
      { label: 'Whiteboards', sub: 'For Teach sessions', icon: 'notePencil' },
      { label: 'Sessions from a kit', sub: 'A national event, run locally', icon: 'flag' },
    ] },
  ] }));
  side.classList.add('cv-side');
}

/* ------------------------------------------------------------ lists */

function Card(e) {
  const when = e.start ? at(e.start) : null;
  const full = e.seatsLeft === 0 && !e.going;
  const state = e.status === 'draft' ? chip('Draft', 'cv-muted') : e.status === 'closed' ? chip('Sign-up closed', 'cv-muted') : e.going ? chip('You’re signed up', 'cv-going') : full ? chip('Full', 'cv-warn') : null;
  return h('a', { class: `cv-card${e.going ? ' is-going' : ''}`, href: `#event/${e.host?.id ?? org.id}/${e.id}` },
    h('span', { class: 'cv-date', 'aria-hidden': 'true' }, when ? [h('b', {}, String(when.getDate())), h('small', {}, when.toLocaleDateString(locale(), { month: 'short' }))] : h('small', {}, 'TBC')),
    h('span', { class: 'cv-card-text' },
      h('strong', {}, e.title || 'Untitled event'),
      h('small', {}, [e.start && `${day(e.start)}, ${time(e.start)}`, e.online ? 'Online' : null, e.place || null].filter(Boolean).join(' · ')),
      h('span', { class: 'cv-tags' },
        chip(e.rel && e.rel !== 'self' ? `${REL[e.rel]} · ${short(e.host?.name)}` : 'Ours', e.rel && e.rel !== 'self' ? 'cv-from' : 'cv-ours'),
        chip(AUDIENCES.find((x) => x.id === e.audience)?.label ?? e.audience, 'cv-aud'),
        state)),
    h('span', { class: 'cv-count' }, h('b', {}, String(e.count ?? 0)), h('small', {}, e.capacity ? `of ${e.capacity} seats` : 'signed up')));
}

const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'going', label: 'Signed up', test: (e) => e.going },
  { id: 'self', label: 'Ours', test: (e) => e.rel === 'self' },
  { id: 'federation', label: 'Federation', test: (e) => e.rel === 'federation' },
  { id: 'network', label: 'Network', test: (e) => e.rel === 'network' },
];

function Upcoming() {
  if (!list) return page('upcoming', h('p', { class: 'cv-note' }, 'Looking for events…'));
  if (list.error) return page('upcoming', h('p', { class: 'cv-note' }, list.error));
  const shown = list.events.filter((e) => e.status !== 'draft');
  const { up, past } = byWhen(shown.filter(FILTERS.find((f) => f.id === filter).test), today());
  const months = new Map();
  for (const e of up) months.set(monthOf(e.start), [...(months.get(monthOf(e.start)) ?? []), e]);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, byWhen(shown.filter(f.test), today()).up.length]));
  return page('upcoming',
    h('div', { class: 'cv-filters', role: 'group', 'aria-label': 'Show' }, FILTERS.filter((f) => f.id === 'all' || counts[f.id]).map((f) => h('button', {
      type: 'button', class: `btn btn-xs ${filter === f.id ? 'btn-primary' : 'btn-ghost'}`, 'aria-pressed': String(filter === f.id), onclick: () => { filter = f.id; render(); },
    }, f.label, h('span', { class: 'cv-n' }, String(counts[f.id]))))),
    up.length ? [...months].map(([m, evs]) => h('section', { class: 'cv-month' }, h('h3', {}, m), h('div', { class: 'cv-cards' }, evs.map(Card))))
      : EmptyState({ icon: 'sec-convene', title: 'Nothing coming up', text: 'Events your organisation hosts, and open ones from your federation and network, show here.', actions: canEdit ? [h('a', { class: 'btn btn-sm btn-primary', href: '#new' }, icon('plus', 14), 'New event')] : [] }),
    past.length > 0 && h('details', { class: 'cv-past' }, h('summary', {}, `Past · ${past.length}`), h('div', { class: 'cv-cards' }, past.slice(0, 30).map(Card))));
}

function Hosting() {
  const server = new Map((list?.events ?? []).filter((e) => e.rel === 'self').map((e) => [e.id, e]));
  const mine = Object.values(doc.events).map((e) => ({ ...e, ...(server.get(e.id) ?? {}), status: e.status, title: e.title, rel: 'self', host: { id: org.id, name: org.name } }));
  const { up, past } = byWhen(mine.filter((e) => e.start), today());
  const undated = mine.filter((e) => !e.start);
  return page('hosting',
    h('p', { class: 'cv-note' }, `Guest seats on your plan: ${guestSeatsFor(session()?.org?.plan) ?? 'no limit'} per event. Your own people, and people from other Dashi organisations, don’t count toward them.`),
    mine.length ? [
      up.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, 'Coming up'), h('div', { class: 'cv-cards' }, up.map(Card))),
      undated.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, 'No date yet'), h('div', { class: 'cv-cards' }, undated.map(Card))),
      past.length > 0 && h('section', { class: 'cv-month' }, h('h3', {}, 'Past'), h('div', { class: 'cv-cards' }, past.map(Card))),
    ] : EmptyState({ icon: 'sec-convene', title: 'Nothing hosted yet', text: 'Host a gathering for your people, your federation, your network, or anyone with the link.', actions: canEdit ? [h('a', { class: 'btn btn-sm btn-primary', href: '#new' }, icon('plus', 14), 'New event')] : [] }));
}

/* ------------------------------------------------------------ one event */

function EventPage(host, id) {
  const key = `${host}/${id}`;
  const e = detail.get(key);
  if (!e) { loadDetail(host, id); return page('upcoming', h('p', { class: 'cv-note' }, 'Opening the event…')); }
  if (e.error) return page('upcoming', h('p', { class: 'cv-note' }, e.error), h('a', { class: 'btn btn-sm', href: '#upcoming' }, 'Back to upcoming'));
  const end = endOf(e);
  const sameDay = end && end.slice(0, 10) === e.start.slice(0, 10);
  const act = async (fn, note) => { try { await fn(); if (note) toast(note); refresh(host, id); } catch (err) { toast(err.message, 'error'); } };

  const consent = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'cv-consent' });
  const signUp = e.going
    ? h('div', { class: 'cv-signed' },
      h('p', {}, icon('check', 15), h('strong', {}, 'You’re signed up.')),
      e.online && /^https:/.test(e.online) && h('a', { class: 'btn btn-sm btn-primary', href: e.online, target: '_blank', rel: 'noopener' }, icon('video', 14), 'Join the call'),
      h('button', { class: 'btn btn-xs btn-ghost', onclick: () => act(() => api('DELETE', `/api/convene/register?host=${encodeURIComponent(host)}&id=${encodeURIComponent(id)}`), 'Your seat is cancelled') }, 'Cancel my seat'))
    : e.status !== 'open' ? h('p', { class: 'cv-note' }, e.status === 'draft' ? 'A draft: open it for sign-up from Edit.' : 'Sign-up has closed.')
      : e.seatsLeft === 0 ? h('p', { class: 'cv-note' }, 'This event is full.')
        : h('form', { class: 'cv-signup', onsubmit: (ev) => { ev.preventDefault(); act(() => api('POST', '/api/convene/register', { host, id, consent: consent.checked }), `Signed up for ${e.title}`); } },
          h('label', { class: 'cv-consent' }, consent, h('span', {}, e.mine ? 'Share my name with the people taking part.' : `Share my name, email and organisation with ${e.host.name} for this event. Signing up doesn’t make me a member of ${e.host.name}.`)),
          h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, 'Sign me up'),
          e.seatsLeft != null && h('small', { class: 'cv-note' }, `${n(e.seatsLeft, 'seat')} left`));

  const who = h('div', { class: 'cv-who' },
    h('b', {}, n(e.count, 'person', 'people')),
    h('small', {}, [e.from.ours && `${e.from.ours} from ${e.mine ? 'us' : short(e.host.name)}`, e.from.otherOrgs && `${e.from.otherOrgs} from ${n(e.from.orgs, 'other organisation')}`, e.from.guests && n(e.from.guests, 'guest')].filter(Boolean).join(' · ') || 'Nobody yet'));

  const guestLink = e.mine && e.audience === 'public' ? `${location.origin}/join.html?id=${encodeURIComponent(e.id)}` : null;
  return page(e.mine ? 'hosting' : 'upcoming',
    h('div', { class: 'cv-back' }, h('a', { href: e.mine ? '#hosting' : '#upcoming' }, '‹ ', e.mine ? 'Hosting' : 'Upcoming'),
      e.mine && canEdit && h('a', { class: 'btn btn-xs btn-outline', href: `#edit/${e.id}` }, icon('notePencil', 13), 'Edit')),
    h('div', { class: 'cv-detail' },
      h('div', { class: 'cv-stack' },
        h('section', { class: 'cv-panel' },
          h('h2', {}, e.title),
          h('div', { class: 'cv-tags' }, chip(e.mine ? 'Ours' : `${REL[e.rel] ?? 'From'} · ${short(e.host.name)}`, e.mine ? 'cv-ours' : 'cv-from'), chip(AUDIENCES.find((x) => x.id === e.audience)?.label ?? '', 'cv-aud'), e.status !== 'open' && chip(e.status === 'draft' ? 'Draft' : 'Sign-up closed', 'cv-muted')),
          e.about ? h('div', { class: 'cv-about' }, e.about.split(/\n{2,}/).map((p) => h('p', {}, p))) : h('p', { class: 'cv-note' }, 'No description yet.')),
        Board(e, host, id, act),
        e.registrations && Registrations(e)),
      h('aside', { class: 'cv-stack' },
        h('section', { class: 'cv-panel cv-when' },
          h('p', {}, icon('calendar', 15), h('span', {}, h('strong', {}, day(e.start)), h('br'), `${time(e.start)}${end ? ` to ${sameDay ? time(end) : `${day(end)}, ${time(end)}`}` : ''}${e.tz ? ` (${e.tz})` : ''}`)),
          e.place && h('p', {}, icon('pin', 15), h('span', {}, e.place)),
          e.online && h('p', {}, icon('video', 15), h('span', {}, /^https:/.test(e.online) ? (e.going || e.mine ? h('a', { href: e.online, target: '_blank', rel: 'noopener' }, 'The call link') : 'Online') : `Online: ${e.online}`))),
        e.mine ? h('section', { class: 'cv-panel' }, h('h3', {}, 'You’re hosting'), h('p', { class: 'cv-note' }, e.status === 'open' ? 'Open for sign-up. Your own people see the call link without a seat.' : e.status === 'draft' ? 'A draft: only your people see it. Open it for sign-up from Edit.' : 'Sign-up has closed.'))
          : h('section', { class: 'cv-panel' }, h('h3', {}, 'Your seat'), signUp),
        h('section', { class: 'cv-panel' }, h('h3', {}, 'Who’s coming'), who,
          e.mine && e.guestSeatsLeft != null && e.audience === 'public' && h('small', { class: 'cv-note' }, `${n(e.guestSeatsLeft, 'guest seat')} left on your plan`)),
        guestLink && h('section', { class: 'cv-panel' }, h('h3', {}, 'Guests'),
          h('p', { class: 'cv-note' }, 'People with no Dashi account sign up here. Share the link in an email, on your site or on social.'),
          h('div', { class: 'cv-link' }, h('code', {}, guestLink), h('button', { class: 'btn btn-xs', onclick: () => { navigator.clipboard?.writeText(guestLink).then(() => toast('Link copied'), () => toast('Copy it from the box')); } }, icon('copy', 13), 'Copy'))))));
}

function Board(e, host, id, act) {
  if (!e.board) return h('section', { class: 'cv-panel' }, h('h3', {}, 'Board'), h('p', { class: 'cv-note' }, 'Sign up to read and post on this event’s board.'));
  const box = h('textarea', { class: 'textarea textarea-sm', name: 'cv-post', rows: 3, placeholder: e.going || e.mine ? 'Ask a question, share a link, say hello…' : '', 'aria-label': 'Write on the board' });
  return h('section', { class: 'cv-panel cv-board' },
    h('header', { class: 'cv-panel-head' }, h('h3', {}, 'Board'), h('small', { class: 'cv-note' }, `For the people signed up and ${e.mine ? 'your own people' : `${e.host.name}’s people`}`)),
    e.board.length ? h('ol', { class: 'cv-posts' }, e.board.map((p) => h('li', {},
      h('div', { class: 'cv-post-head' }, h('strong', {}, p.name), p.home && h('small', {}, short(p.home)), h('small', { class: 'cv-note' }, ago(p.createdAt)),
        (p.yours || (e.mine && canEdit)) && h('button', { class: 'btn btn-ghost btn-xs', 'aria-label': 'Take this post down', onclick: async () => { if (await uiConfirm('Take this post down?', { ok: 'Take it down' })) act(() => api('DELETE', `/api/convene/board/${p.id}`), 'Post taken down'); } }, icon('trash', 13))),
      h('p', {}, p.body)))) : h('p', { class: 'cv-note' }, 'Nothing on the board yet.'),
    h('form', { class: 'cv-compose', onsubmit: (ev) => { ev.preventDefault(); if (box.value.trim()) act(() => api('POST', '/api/convene/board', { host, id, body: box.value })); } },
      box, h('button', { class: 'btn btn-sm', type: 'submit' }, 'Post')));
}

function Registrations(e) {
  const rows = [...e.registrations].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const role = (r) => ROLES.find((x) => x.id === r.role)?.label ?? r.role;
  return h('section', { class: 'cv-panel' },
    h('header', { class: 'cv-panel-head' }, h('h3', {}, 'Signed up'), h('small', { class: 'cv-note' }, 'Only your organisation’s editors see this list. A seat is not a membership: nobody here joins your organisation.')),
    rows.length ? h('div', { class: 'cv-table-wrap' }, h('table', { class: 'cv-table' },
      h('thead', {}, h('tr', {}, ['Name', 'From', 'Email', 'Taking part as', 'Signed up'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', {}, r.name), h('td', {}, r.homeOrgId === org.id ? chip('Ours', 'cv-ours') : r.home ? short(r.home) : chip('Guest', 'cv-aud')),
        h('td', {}, r.email ? h('a', { href: `mailto:${r.email}` }, r.email) : ''), h('td', {}, role(r)), h('td', {}, ago(r.createdAt))))))) : h('p', { class: 'cv-note' }, 'Nobody yet.'));
}

/* ------------------------------------------------------------ the host's form */

function Form(existing) {
  const e = existing ? structuredClone(existing) : newEvent(uid(), { tz: Intl.DateTimeFormat().resolvedOptions().timeZone?.split('/').pop()?.replace(/_/g, ' ') ?? 'local time' });
  const [d0, t0] = (e.start || 'T').split('T');
  const f = {
    title: h('input', { class: 'input input-sm', name: 'cv-title', value: e.title, placeholder: 'What is it called?', required: true }),
    about: h('textarea', { class: 'textarea textarea-sm', name: 'cv-about', rows: 6, placeholder: 'What happens, who it’s for, what to bring or read first.' }, e.about),
    date: h('input', { class: 'input input-sm', type: 'date', name: 'cv-date', value: d0 }),
    time: h('input', { class: 'input input-sm', type: 'time', name: 'cv-time', value: t0 }),
    minutes: h('select', { class: 'select select-sm', name: 'cv-minutes', 'aria-label': 'How long' }, options([30, 45, 60, 90, 120, 180, 240, 360, 480].map((m) => ({ id: String(m), label: m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours` })), String(e.minutes))),
    tz: h('input', { class: 'input input-sm', name: 'cv-tz', value: e.tz, placeholder: 'Halifax time' }),
    online: h('input', { class: 'input input-sm', type: 'url', name: 'cv-online', value: e.online, placeholder: 'https:// link to your call (Zoom, Teams, Meet…)' }),
    place: h('input', { class: 'input input-sm', name: 'cv-place', value: e.place, placeholder: 'A room or address, if in person' }),
    capacity: h('input', { class: 'input input-sm', type: 'number', min: 1, name: 'cv-capacity', value: e.capacity ?? '', placeholder: 'No limit' }),
  };
  const audiences = AUDIENCES.filter((a) => a.id !== 'federation' || amHub || e.audience === 'federation');
  const aud = h('div', { class: 'cv-auds', role: 'radiogroup', 'aria-label': 'Who can see it' }, audiences.map((a) => h('label', { class: 'cv-aud-opt' },
    h('input', { type: 'radio', name: 'cv-aud', value: a.id, checked: e.audience === a.id }), h('span', {}, h('strong', {}, a.label), h('small', {}, a.about)))));
  const problems = h('ul', { class: 'cv-problems', 'aria-live': 'polite' });
  const read = () => ({
    ...e, title: f.title.value.trim(), about: f.about.value.trim(), start: f.date.value && f.time.value ? `${f.date.value}T${f.time.value}` : '',
    minutes: Number(f.minutes.value), tz: f.tz.value.trim(), online: f.online.value.trim(), place: f.place.value.trim(),
    capacity: f.capacity.value ? Number(f.capacity.value) : null, audience: aud.querySelector('input:checked')?.value ?? 'org',
  });
  const save = (status) => {
    const next = { ...read(), status };
    const bad = status === 'draft' ? (next.title ? [] : ['Give it a title.']) : checkEvent(next);
    problems.replaceChildren(...bad.map((p) => h('li', {}, icon('warn', 13), p)));
    if (bad.length) return;
    doc.events[next.id] = next;
    saveDoc('convene', doc);
    toast(status === 'open' ? `${next.title} is open for sign-up` : status === 'closed' ? 'Sign-up closed' : 'Saved as a draft');
    detail.delete(`${org.id}/${next.id}`);
    loadList(true);
    location.hash = `#event/${org.id}/${next.id}`;
  };
  const row = (label, ...kids) => h('label', { class: 'cv-field' }, h('span', {}, label), ...kids);
  return page(existing ? 'hosting' : 'new',
    h('form', { class: 'cv-panel cv-form', onsubmit: (ev) => { ev.preventDefault(); save('open'); } },
      h('h2', {}, existing ? `Edit: ${existing.title || 'event'}` : 'New event'),
      row('Title', f.title),
      row('About', f.about),
      h('div', { class: 'cv-row3' }, row('Date', f.date), row('Starts', f.time), row('How long', f.minutes)),
      h('div', { class: 'cv-row2' }, row('Time zone', f.tz), row('Seats', f.capacity)),
      row('Online', f.online),
      row('In person', f.place),
      h('fieldset', { class: 'cv-field' }, h('legend', {}, 'Who can see it and sign up'), aud),
      problems,
      h('div', { class: 'cv-actions' },
        h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, e.status === 'open' ? 'Save' : 'Open for sign-up'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => save('draft') }, 'Save as a draft'),
        existing && e.status === 'open' && h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => save('closed') }, 'Close sign-up'),
        existing && h('button', { class: 'btn btn-sm btn-ghost btn-error', type: 'button', onclick: async () => {
          if (!await uiConfirm(`Delete ${existing.title || 'this event'}? People signed up lose their seats, and its board goes with it.`, { ok: 'Delete' })) return;
          delete doc.events[existing.id]; saveDoc('convene', doc); toast('Event deleted'); loadList(true); location.hash = '#hosting';
        } }, 'Delete')),
      h('p', { class: 'cv-note' }, 'The call link shows only to the people signed up and your own people. Video stays in the call tool you already use.')));
}

function About() {
  const ref = (title, rows) => h('section', { class: 'cv-panel' }, h('h3', {}, title), h('dl', { class: 'cv-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return page('about', h('div', { class: 'cv-two' },
    ref('How Convene works', [
      ['Events', 'An organisation hosts an event: a briefing, a workshop, a meet-up, a training day. It chooses who can see it.'],
      ['A seat, not a membership', 'People sign up from your organisation, from other Dashi organisations, or as guests with no account. Nobody joins your organisation by signing up, and nobody sees another person’s email except your editors.'],
      ['The board', 'Each event has a board for the people signed up and the host’s own people.'],
      ['Federations', 'Every office sees the hub’s federation events beside its own. Open the Hub to see the federation itself.'],
      ['Video', 'A link to the call tool you already use, shown only to the people signed up.'],
    ]),
    ref('Who can see it', AUDIENCES.map((a) => [a.label, a.about])),
    plugins.has('hub') && h('section', { class: 'cv-panel' }, h('h3', {}, 'Your federation'), h('p', {}, h('a', { href: linkTo('hub') }, 'Open the Hub'), ' to see the offices, what was sent down and the roll-up.'))));
}

render();
