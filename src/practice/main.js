import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm, uiForm } from '../ui/dialog.js';
import { saveDoc, canWriteDoc } from '../platform/storage.js';
import { loadOrg, loadPractice, loadTeach } from '../platform/docs.js';
import { enabledPlugins, canOpen, linkTo } from '../plugins.js';
import { WHEEL } from '../ui/wheel.js';
import { download } from '../library/exports.js';
import { xlsx } from '../core/office.js';
import { locale, t } from '../i18n/index.js';
import { migratePractice, newId, membersOf, copsOf, nextGathering, COLUMNS, PROVINCES, provinceName, fold, RHYTHMS, SUPPORT_KINDS } from './model.js';
import { currentUser } from '../platform/session.js';
import enText from '../i18n/en/practice.js';
import frText from '../i18n/fr/practice.js';
import { rowsFromFile, sweep, applyImport, undoImport, templateRows, toCsv, MAX_ROWS } from './importer.js';

/**
 * Collaborate: communities of practice (Tamarack stage 4): looser ties than a team.
 *
 *   #cops          every CoP, by network (the home view); a CoP opens in a drawer
 *   #members       the member orgs, filtered by network, CoP or province
 *   #kits          kitchen-table kits: a gathering plan that can carry a Teach cartridge
 *   #import        the member importer: the spreadsheet's columns, a template, the safety sweep
 *
 * Its own document only (`practice`); it reads Teach's cartridges to attach one to a kit.
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'practice', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'cp-app');
let side = h('nav');
const main = h('section', { class: 'palette-main cp-main' });
app.replaceChildren(side, main);

const open = canOpen(org, 'practice');
const canEdit = open && canWriteDoc('practice');
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
let doc = loadPractice();
const teach = plugins.has('teach') ? loadTeach() : null;
const carts = Object.values(teach?.cartridges ?? {}).filter((c) => c.title).sort((a, b) => a.title.localeCompare(b.title));

function save(note) {
  doc = migratePractice(doc);
  saveDoc('practice', doc);
  if (note) toast(note);
  render();
}

const hex = (id) => WHEEL.find((w) => w.id === id)?.hex ?? '#56657f';
const netColour = (id) => hex(doc.networks[id]?.colour ?? 'blue');
const plural = (key, n) => t(`practice.count.${key}`, { n });
const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '');
/** A chip in the Dashi style: a small rounded rectangle with its colour bar on the right. */
const Chip = (label, colour, extra = {}) => h('span', { class: 'cp-chip', style: `--bar:${colour}`, ...extra }, label);
/** The Example tag, unless the name already says so (seeded names end in “(Example)”). */
const ExampleTag = (on, name = '') => (on && !/\(\s*(example|exemple)\s*\)\s*$/i.test(name) ? h('span', { class: 'cp-ex' }, t('practice.example')) : null);

/* ------------------------------------------------------------ routes */

const route = () => (location.hash.slice(1) || 'cops').split('/')[0];
function render() {
  const view = route();
  drawSide(view);
  if (!open) { main.replaceChildren(h('p', { class: 'cp-closed' }, t('practice.closed'))); return; }
  main.replaceChildren(header(view), viewFor(view)());
  setCrumbs([]);
}
/** The page for a route word (a switch, so the word from the address never indexes an object). */
function viewFor(view) {
  switch (view) {
    case 'members': return Members;
    case 'kits': return Kits;
    case 'import': return Importer;
    default: return Cops;
  }
}
addEventListener('hashchange', () => { render(); main.scrollTop = 0; });

const header = (current) => PluginHeader('practice', {
  tabs: [
    { id: 'cops', label: t('practice.tab.cops'), icon: 'circlesThree' },
    { id: 'members', label: t('practice.tab.members'), icon: 'users' },
    { id: 'kits', label: t('practice.tab.kits'), icon: 'chats' },
    { id: 'import', label: t('practice.tab.import'), icon: 'upload' },
  ],
  current,
  actions: canEdit && current === 'cops' ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => editCop(null) }, icon('plus', 15), t('practice.cop.new'))]
    : canEdit && current === 'kits' ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => editKit(null) }, icon('plus', 15), t('practice.kit.new'))] : null,
});

function drawSide(view) {
  const nets = Object.values(doc.networks);
  side = swapSide(side, SideNav({ label: t('practice.title'), sections: [
    { title: t('practice.sideTitle'), items: [
      { label: t('practice.tab.cops'), sub: plural('cops', Object.keys(doc.cops).length), icon: 'circlesThree', href: '#cops', on: view === 'cops' },
      { label: t('practice.tab.members'), sub: plural('members', Object.keys(doc.members).length), icon: 'users', href: '#members', on: view === 'members' },
      { label: t('practice.tab.kits'), sub: plural('kits', Object.keys(doc.kits).length), icon: 'chats', href: '#kits', on: view === 'kits' },
      canEdit && { label: t('practice.tab.import'), sub: t('practice.import.sideSub'), icon: 'upload', href: '#import', on: view === 'import' },
    ].filter(Boolean) },
    nets.length ? { title: t('practice.networks'), items: nets.map((n) => ({
      label: n.name, sub: plural('cops', copsOf(doc, n.id).length), lead: h('span', { class: 'cp-swatch', style: `--c:${netColour(n.id)}` }),
      href: `#members/net=${encodeURIComponent(n.id)}`,
    })) } : null,
  ].filter(Boolean) }));
  side.classList.add('cp-side');
}

/* ------------------------------------------------------------ CoPs */

function Cops() {
  const nets = [...Object.values(doc.networks), { id: null, name: t('practice.noNetwork') }];
  const today = new Date().toISOString().slice(0, 10);
  const all = Object.values(doc.cops);
  if (!all.length) return Empty(t('practice.cop.none'), canEdit ? t('practice.cop.noneEdit') : null);
  const upcoming = all.flatMap((c) => c.gatherings.filter((g) => g.date >= today).map((g) => ({ g, c }))).sort((a, b) => a.g.date.localeCompare(b.g.date)).slice(0, 4);
  return h('div', { class: 'cp-page' },
    h('p', { class: 'lede' }, t('practice.cop.lede', { cops: all.length, members: Object.keys(doc.members).length, nets: Object.keys(doc.networks).length })),
    upcoming.length ? h('section', { class: 'cp-next' }, h('h2', {}, t('practice.cop.comingUp')),
      h('ul', {}, upcoming.map(({ g, c }) => h('li', {}, h('button', { type: 'button', onclick: () => openCop(c.id) },
        h('time', {}, fmtDate(g.date)), h('b', {}, g.title), h('small', {}, c.name, g.kitId && doc.kits[g.kitId] ? ` · ${doc.kits[g.kitId].title}` : '')))))) : null,
    ...nets.map((n) => {
      const cs = all.filter((c) => (c.networkId ?? null) === n.id && (n.id !== null || !doc.networks[c.networkId]));
      if (!cs.length) return null;
      return h('section', { class: 'cp-net' },
        h('h2', { class: 'cp-net-head', style: n.id ? `--bar:${netColour(n.id)}` : '' }, n.name, h('small', {}, plural('cops', cs.length))),
        h('div', { class: 'cp-cards' }, cs.sort((a, b) => membersOf(doc, b.id).length - membersOf(doc, a.id).length).map((c) => CopCard(c))));
    }));
}

function CopCard(c) {
  const ms = membersOf(doc, c.id);
  const next = nextGathering(c);
  return h('button', { type: 'button', class: 'cp-card', onclick: () => openCop(c.id), style: `--bar:${netColour(c.networkId)}` },
    h('span', { class: 'cp-card-top' }, h('b', {}, c.name), ExampleTag(c.example, c.name)),
    c.theme ? h('span', { class: 'cp-card-theme' }, c.theme) : null,
    h('span', { class: 'cp-card-meta' },
      h('span', {}, icon('users', 13), plural('members', ms.length)),
      h('span', {}, icon('clock', 13), t(`practice.rhythm.${c.rhythm ?? 'monthly'}`)),
      c.supports.length ? h('span', {}, icon('package', 13), plural('supports', c.supports.length)) : null),
    next ? h('span', { class: 'cp-card-next' }, icon('calendar', 13), t('practice.cop.next', { date: fmtDate(next.date), title: next.title })) : null);
}

function openCop(id) {
  let d = null;
  const body = () => {
    const c = doc.cops[id];
    if (!c) { d?.close(); return h('p', {}); }
    const ms = membersOf(doc, id);
    const today = new Date().toISOString().slice(0, 10);
    const gs = [...c.gatherings].sort((a, b) => b.date.localeCompare(a.date));
    return h('div', { class: 'cp-drawer' },
      h('p', { class: 'cp-d-chips' }, c.networkId && doc.networks[c.networkId] ? Chip(doc.networks[c.networkId].name, netColour(c.networkId)) : null,
        Chip(t(`practice.rhythm.${c.rhythm ?? 'monthly'}`), '#8a919c'), ExampleTag(c.example, c.name)),
      c.theme ? h('p', { class: 'cp-d-theme' }, c.theme) : null,
      c.about ? h('p', { class: 'muted' }, c.about) : null,
      c.stewards.length ? h('p', { class: 'cp-d-line' }, h('b', {}, t('practice.cop.stewards')), ' ', c.stewards.join(', ')) : null,
      c.source ? h('p', { class: 'cp-d-line' }, h('a', { href: c.source, target: '_blank', rel: 'noopener' }, icon('link', 13), t('practice.source'))) : null,
      h('section', {}, h('h3', {}, t('practice.cop.gatherings'), canEdit ? h('button', { class: 'btn btn-xs btn-ghost', onclick: () => editGathering(id, null, redraw) }, icon('plus', 13), t('practice.add')) : null),
        gs.length ? h('ul', { class: 'cp-list' }, gs.map((g) => h('li', { class: g.date < today ? 'past' : '' },
          h('time', {}, fmtDate(g.date)),
          h('span', {}, h('b', {}, g.title), g.kitId && doc.kits[g.kitId] ? h('small', {}, icon('chats', 12), ' ', h('a', { href: '#kits', onclick: () => { d.close(); setTimeout(() => openKit(g.kitId), 200); } }, doc.kits[g.kitId].title)) : null, g.notes ? h('small', {}, g.notes) : null),
          canEdit ? h('button', { class: 'btn btn-xs btn-ghost btn-square', 'aria-label': t('practice.edit'), onclick: () => editGathering(id, g.id, redraw) }, icon('pencil', 13)) : null))) : h('p', { class: 'muted' }, t('practice.cop.noGatherings'))),
      h('section', {}, h('h3', {}, t('practice.cop.supports'), canEdit ? h('button', { class: 'btn btn-xs btn-ghost', onclick: () => editSupport(id, null, redraw) }, icon('plus', 13), t('practice.add')) : null),
        c.supports.length ? h('ul', { class: 'cp-list cp-supports' }, c.supports.map((s) => h('li', {},
          Chip(t(`practice.support.${s.kind}`), { tool: '#2e9e8f', cart: '#c98a12', link: '#5b6fd6', person: '#c77deb' }[s.kind] ?? '#8a919c'),
          h('span', {}, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title) : s.cartId && linkTo('teach') ? h('a', { href: linkTo('teach', `#c/${s.cartId}`) }, s.title) : h('b', {}, s.title)),
          canEdit ? h('button', { class: 'btn btn-xs btn-ghost btn-square', 'aria-label': t('practice.remove'), onclick: () => { c.supports = c.supports.filter((x) => x.id !== s.id); save(); redraw(); } }, icon('close', 13)) : null))) : h('p', { class: 'muted' }, t('practice.cop.noSupports'))),
      h('section', {}, h('h3', {}, t('practice.cop.members', { n: ms.length })),
        ms.length ? h('ul', { class: 'cp-list cp-members' }, ms.sort((a, b) => a.name.localeCompare(b.name)).map((m) => h('li', {},
          h('button', { type: 'button', class: 'cp-link', onclick: () => { d.close(); setTimeout(() => openMember(m.id), 200); } }, m.name), h('small', {}, [m.town, m.province].filter(Boolean).join(', '))))) : h('p', { class: 'muted' }, t('practice.cop.noMembers'))));
  };
  const redraw = () => d?.setBody(body());
  const c = doc.cops[id];
  d = Drawer({ title: c.name, sub: t('practice.cop.kind'), lead: h('span', { class: 'cp-swatch big', style: `--c:${netColour(c.networkId)}` }), body: body(), wide: true,
    actions: canEdit ? [
      h('button', { class: 'btn btn-sm btn-ghost cp-danger', onclick: async () => {
        if (!(await uiConfirm(t('practice.cop.deleteAsk', { name: doc.cops[id].name }), { danger: true, ok: t('practice.delete') }))) return;
        delete doc.cops[id];
        for (const m of Object.values(doc.members)) m.cops = m.cops.filter((x) => x !== id);
        d.close(); save(t('practice.deleted'));
      } }, t('practice.delete')),
      h('button', { class: 'btn btn-sm', onclick: () => editCop(id, redraw) }, icon('pencil', 14), t('practice.edit')),
    ] : [] });
}

async function editCop(id, after) {
  const c = id ? doc.cops[id] : null;
  const v = await uiForm({ title: c ? t('practice.cop.edit') : t('practice.cop.new'), ok: t('practice.save'), cancel: t('practice.cancel'), fields: [
    { name: 'name', label: t('practice.field.name'), value: c?.name ?? '', required: true },
    { name: 'networkId', label: t('practice.field.network'), type: 'select', value: c?.networkId ?? '', options: [{ id: '', label: t('practice.noNetwork') }, ...Object.values(doc.networks).map((n) => ({ id: n.id, label: n.name }))] },
    { name: 'theme', label: t('practice.field.theme'), value: c?.theme ?? '' },
    { name: 'rhythm', label: t('practice.field.rhythm'), type: 'select', value: c?.rhythm ?? 'monthly', options: RHYTHMS.map((r) => ({ id: r, label: t(`practice.rhythm.${r}`) })) },
    { name: 'stewards', label: t('practice.field.stewards'), value: (c?.stewards ?? []).join(', '), help: t('practice.field.stewardsHelp') },
    { name: 'about', label: t('practice.field.about'), type: 'textarea', value: c?.about ?? '' },
  ] });
  if (!v) return;
  const next = c ?? { id: newId('cop'), supports: [], gatherings: [], status: 'active' };
  Object.assign(next, { name: v.name.trim(), networkId: v.networkId || null, theme: v.theme.trim(), rhythm: v.rhythm, stewards: v.stewards.split(',').map((s) => s.trim()).filter(Boolean), about: v.about.trim() });
  doc.cops[next.id] = next;
  save(t('practice.saved'));
  if (after) after(); else if (!c) openCop(next.id);
}

async function editGathering(copId, gid, after) {
  const c = doc.cops[copId];
  const g = gid ? c.gatherings.find((x) => x.id === gid) : null;
  const v = await uiForm({ title: g ? t('practice.gathering.edit') : t('practice.gathering.new'), ok: t('practice.save'), cancel: t('practice.cancel'), fields: [
    { name: 'title', label: t('practice.field.title'), value: g?.title ?? '', required: true },
    { name: 'date', label: t('practice.field.date'), type: 'date', value: g?.date ?? new Date().toISOString().slice(0, 10), required: true },
    { name: 'kitId', label: t('practice.field.kit'), type: 'select', value: g?.kitId ?? '', options: [{ id: '', label: t('practice.none') }, ...Object.values(doc.kits).map((k) => ({ id: k.id, label: k.title }))] },
    { name: 'notes', label: t('practice.field.notes'), type: 'textarea', value: g?.notes ?? '', help: t('practice.field.notesHelp') },
  ] });
  if (!v) return;
  if (g) Object.assign(g, { title: v.title.trim(), date: v.date, kitId: v.kitId || null, notes: v.notes.trim() });
  else c.gatherings.push({ id: newId('g'), title: v.title.trim(), date: v.date, kitId: v.kitId || null, notes: v.notes.trim() });
  save(t('practice.saved'));
  after?.();
}

async function editSupport(copId, _sid, after) {
  const v = await uiForm({ title: t('practice.support.new'), ok: t('practice.save'), cancel: t('practice.cancel'), fields: [
    { name: 'kind', label: t('practice.field.kind'), type: 'select', value: 'tool', options: SUPPORT_KINDS.map((k) => ({ id: k, label: t(`practice.support.${k}`) })) },
    { name: 'title', label: t('practice.field.title'), value: '', required: true },
    { name: 'url', label: t('practice.field.url'), type: 'url', value: '', help: t('practice.field.urlHelp') },
    carts.length ? { name: 'cartId', label: t('practice.field.cart'), type: 'select', value: '', options: [{ id: '', label: t('practice.none') }, ...carts.map((x) => ({ id: x.id, label: x.title }))] } : null,
  ].filter(Boolean), validate: (x) => { if (x.url && !/^https:\/\//.test(x.url)) throw new Error(t('practice.field.urlHelp')); } });
  if (!v) return;
  doc.cops[copId].supports.push({ id: newId('s'), kind: v.kind, title: v.title.trim(), ...(v.url ? { url: v.url } : {}), ...(v.cartId ? { cartId: v.cartId } : {}) });
  save(t('practice.saved'));
  after?.();
}

/* ------------------------------------------------------------ members */

function Members() {
  const q = new URLSearchParams((location.hash.split('/')[1] ?? '').replace(/,/g, '&'));
  const f = { net: q.get('net') ?? '', cop: q.get('cop') ?? '', prov: q.get('prov') ?? '', text: '' };
  const tableBox = h('div', { class: 'cp-table-box' });
  const sel = (key, options, label) => h('select', { class: 'select select-sm', 'aria-label': label, onchange: (e) => { f[key] = e.target.value; draw(); } },
    h('option', { value: '' }, label), options.map((o) => h('option', { value: o.id, selected: f[key] === o.id }, o.label)));
  const draw = () => {
    const words = fold(f.text).split(' ').filter(Boolean);
    const rows = Object.values(doc.members).filter((m) => (!f.net || m.networks.includes(f.net)) && (!f.cop || m.cops.includes(f.cop)) && (!f.prov || m.province === f.prov)
      && words.every((w) => fold(`${m.name} ${m.town} ${m.tags.join(' ')}`).includes(w))).sort((a, b) => a.name.localeCompare(b.name));
    tableBox.replaceChildren(rows.length ? h('table', { class: 'cp-table' },
      h('thead', {}, h('tr', {}, [t('practice.col.name.label'), t('practice.members.where'), t('practice.col.networks.label'), t('practice.col.cops.label'), t('practice.col.since.label')].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((m) => h('tr', { tabindex: 0, onclick: () => openMember(m.id), onkeydown: (e) => { if (e.key === 'Enter') openMember(m.id); } },
        h('td', {}, h('b', {}, m.name), ExampleTag(m.example, m.name)),
        h('td', {}, [m.town, m.province].filter(Boolean).join(', '), m.lat == null ? h('span', { class: 'cp-nospot', title: t('practice.members.noSpot') }, ' ○') : null),
        h('td', {}, m.networks.filter((n) => doc.networks[n]).map((n) => Chip(doc.networks[n].name, netColour(n)))),
        h('td', { class: 'cp-td-cops' }, m.cops.filter((c) => doc.cops[c]).map((c) => doc.cops[c].name).join(', ')),
        h('td', {}, m.since ?? ''))))) : h('p', { class: 'muted' }, t('practice.members.noneMatch')));
  };
  draw();
  return h('div', { class: 'cp-page' },
    h('div', { class: 'cp-filters' },
      h('label', { class: 'cp-search' }, icon('search', 14), h('input', { type: 'search', placeholder: t('practice.members.search'), 'aria-label': t('practice.members.search'), oninput: (e) => { f.text = e.target.value; draw(); } })),
      sel('net', Object.values(doc.networks).map((n) => ({ id: n.id, label: n.name })), t('practice.members.anyNetwork')),
      sel('cop', Object.values(doc.cops).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name })), t('practice.members.anyCop')),
      sel('prov', Object.keys(PROVINCES).map((p) => ({ id: p, label: provinceName(p) })), t('practice.members.anyProvince'))),
    tableBox);
}

function openMember(id) {
  const m = doc.members[id];
  if (!m) return;
  const body = h('div', { class: 'cp-drawer' },
    h('p', { class: 'cp-d-chips' }, m.networks.filter((n) => doc.networks[n]).map((n) => Chip(doc.networks[n].name, netColour(n))), ExampleTag(m.example, m.name)),
    m.about ? h('p', {}, m.about) : null,
    h('dl', { class: 'cp-dl' },
      h('dt', {}, t('practice.members.where')), h('dd', {}, [m.town, m.province && provinceName(m.province)].filter(Boolean).join(', ') || '—', m.lat != null ? h('small', {}, ` (${m.lat}, ${m.lng})`) : h('small', {}, ` ${t('practice.members.noSpot')}`)),
      h('dt', {}, t('practice.col.since.label')), h('dd', {}, m.since ?? '—'),
      m.url ? [h('dt', {}, t('practice.col.url.label')), h('dd', {}, h('a', { href: m.url, target: '_blank', rel: 'noopener' }, m.url.replace(/^https?:\/\//, '')))] : null,
      m.tags.length ? [h('dt', {}, t('practice.col.tags.label')), h('dd', {}, m.tags.join(', '))] : null,
      h('dt', {}, t('practice.members.source')), h('dd', {}, t(`practice.members.from.${m.source === 'import' ? 'import' : 'seed'}`))),
    h('section', {}, h('h3', {}, t('practice.col.cops.label')),
      m.cops.length ? h('ul', { class: 'cp-list' }, m.cops.filter((c) => doc.cops[c]).map((c) => h('li', {}, h('button', { type: 'button', class: 'cp-link', onclick: () => { d.close(); setTimeout(() => openCop(c), 200); } }, doc.cops[c].name)))) : h('p', { class: 'muted' }, t('practice.members.noCops'))),
    h('section', {}, h('h3', {}, t('practice.col.links.label')),
      m.links.length ? h('ul', { class: 'cp-list cp-supports' }, m.links.map((l) => h('li', {}, Chip(t(`practice.link.${l.kind}`), { fund: '#d9a441', project: '#2e9e8f', person: '#c77deb' }[l.kind]), h('span', {}, l.name)))) : h('p', { class: 'muted' }, t('practice.members.noLinks'))));
  const d = Drawer({ title: m.name, sub: t('practice.members.kind'), body, wide: true,
    actions: canEdit ? [
      h('button', { class: 'btn btn-sm btn-ghost cp-danger', onclick: async () => {
        if (!(await uiConfirm(t('practice.members.deleteAsk', { name: m.name }), { danger: true, ok: t('practice.delete') }))) return;
        delete doc.members[id]; d.close(); save(t('practice.deleted'));
      } }, t('practice.delete')),
      h('button', { class: 'btn btn-sm', onclick: () => editMember(id, d) }, icon('pencil', 14), t('practice.edit')),
    ] : [] });
}

async function editMember(id, d) {
  const m = doc.members[id];
  const v = await uiForm({ title: t('practice.members.edit'), ok: t('practice.save'), cancel: t('practice.cancel'), fields: [
    { name: 'name', label: t('practice.col.name.label'), value: m.name, required: true },
    { name: 'town', label: t('practice.col.town.label'), value: m.town ?? '', half: true },
    { name: 'province', label: t('practice.col.province.label'), type: 'select', value: m.province ?? '', half: true, options: [{ id: '', label: '—' }, ...Object.keys(PROVINCES).map((p) => ({ id: p, label: provinceName(p) }))] },
    { name: 'about', label: t('practice.col.about.label'), type: 'textarea', value: m.about ?? '' },
    { name: 'url', label: t('practice.col.url.label'), type: 'url', value: m.url ?? '' },
  ], validate: (x) => { if (x.url && !/^https?:\/\//.test(x.url)) throw new Error(t('practice.field.urlHelp')); } });
  if (!v) return;
  Object.assign(m, { name: v.name.trim(), town: v.town.trim(), province: v.province || null, about: v.about.trim(), url: v.url.trim() });
  d.close();
  save(t('practice.saved'));
  setTimeout(() => openMember(id), 200);
}

/* ------------------------------------------------------------ kitchen-table kits */

function Kits() {
  const kits = Object.values(doc.kits);
  return h('div', { class: 'cp-page' },
    h('p', { class: 'lede' }, t('practice.kit.lede')),
    kits.length ? h('div', { class: 'cp-cards' }, kits.map((k) => h('button', { type: 'button', class: 'cp-card cp-kit', onclick: () => openKit(k.id) },
      h('span', { class: 'cp-card-top' }, h('b', {}, k.title), ExampleTag(k.example, k.title)),
      k.about ? h('span', { class: 'cp-card-theme' }, k.about) : null,
      h('span', { class: 'cp-card-meta' },
        h('span', {}, icon('clock', 13), t('practice.kit.minutes', { n: k.minutes ?? k.steps.reduce((a, s) => a + (s.minutes ?? 0), 0) })),
        h('span', {}, icon('list', 13), plural('steps', k.steps.length)),
        k.cartId ? h('span', {}, icon('sec-teach', 13), t('practice.kit.hasCart')) : null),
      k.copIds.length ? h('span', { class: 'cp-card-next' }, k.copIds.filter((c) => doc.cops[c]).map((c) => doc.cops[c].name).join(', ')) : null))) : Empty(t('practice.kit.none'), canEdit ? t('practice.kit.noneEdit') : null));
}

function openKit(id) {
  let d = null;
  const body = () => {
    const k = doc.kits[id];
    const cart = k.cartId ? teach?.cartridges?.[k.cartId] : null;
    const total = k.steps.reduce((a, s) => a + (s.minutes ?? 0), 0);
    return h('div', { class: 'cp-drawer' },
      h('p', { class: 'cp-d-chips' }, Chip(t('practice.kit.minutes', { n: total || k.minutes || 0 }), '#8a919c'), ExampleTag(k.example, k.title)),
      k.about ? h('p', {}, k.about) : null,
      h('section', {}, h('h3', {}, t('practice.kit.steps')),
        h('ol', { class: 'cp-steps' }, k.steps.map((s) => h('li', {}, h('span', { class: 'cp-step-min' }, t('practice.kit.min', { n: s.minutes ?? 0 })), h('span', {}, h('b', {}, s.title), s.prompt ? h('q', {}, s.prompt) : null))))),
      h('section', {}, h('h3', {}, t('practice.kit.cart')),
        cart ? h('p', {}, icon('sec-teach', 14), ' ', linkTo('teach') ? h('a', { href: linkTo('teach', `#c/${cart.id}`) }, cart.title) : cart.title)
          : h('p', { class: 'muted' }, carts.length ? t('practice.kit.noCart') : plugins.has('teach') ? t('practice.kit.noCartsYet') : t('practice.kit.teachOff')),
        canEdit && carts.length ? h('select', { class: 'select select-sm', 'aria-label': t('practice.kit.attach'), onchange: (e) => { k.cartId = e.target.value || null; save(t('practice.saved')); d.setBody(body()); } },
          h('option', { value: '' }, t('practice.kit.attachNone')), carts.map((x) => h('option', { value: x.id, selected: x.id === k.cartId }, x.title))) : null),
      h('section', {}, h('h3', {}, t('practice.kit.usedBy')),
        k.copIds.length ? h('ul', { class: 'cp-list' }, k.copIds.filter((c) => doc.cops[c]).map((c) => h('li', {}, h('button', { type: 'button', class: 'cp-link', onclick: () => { d.close(); setTimeout(() => openCop(c), 200); } }, doc.cops[c].name)))) : h('p', { class: 'muted' }, t('practice.kit.anyCop'))));
  };
  d = Drawer({ title: doc.kits[id].title, sub: t('practice.kit.kind'), body: body(), wide: true,
    actions: canEdit ? [
      h('button', { class: 'btn btn-sm btn-ghost cp-danger', onclick: async () => {
        if (!(await uiConfirm(t('practice.kit.deleteAsk', { name: doc.kits[id].title }), { danger: true, ok: t('practice.delete') }))) return;
        delete doc.kits[id]; d.close(); save(t('practice.deleted'));
      } }, t('practice.delete')),
      h('button', { class: 'btn btn-sm', onclick: () => editKit(id, () => d.setBody(body())) }, icon('pencil', 14), t('practice.edit')),
    ] : [] });
}

/** A kit's steps are written one per line: "15 | Title | Prompt". Plain, so anyone can edit them. */
async function editKit(id, after) {
  const k = id ? doc.kits[id] : null;
  const v = await uiForm({ title: k ? t('practice.kit.edit') : t('practice.kit.new'), ok: t('practice.save'), cancel: t('practice.cancel'), wide: true, fields: [
    { name: 'title', label: t('practice.field.title'), value: k?.title ?? '', required: true },
    { name: 'about', label: t('practice.field.about'), type: 'textarea', value: k?.about ?? '' },
    { name: 'steps', label: t('practice.kit.steps'), type: 'textarea', rows: 7, value: (k?.steps ?? []).map((s) => `${s.minutes ?? ''} | ${s.title} | ${s.prompt ?? ''}`).join('\n'), help: t('practice.kit.stepsHelp') },
  ] });
  if (!v) return;
  const steps = v.steps.split('\n').map((line) => line.split('|').map((x) => x.trim())).filter((p) => p.some(Boolean)).map(([min, title, prompt]) => ({ minutes: Number(min) || 0, title: title || t('practice.kit.untitledStep'), prompt: prompt ?? '' }));
  const next = k ?? { id: newId('kit'), copIds: [], cartId: null };
  Object.assign(next, { title: v.title.trim(), about: v.about.trim(), steps, minutes: steps.reduce((a, s) => a + s.minutes, 0) });
  doc.kits[next.id] = next;
  save(t('practice.saved'));
  if (after) after(); else if (!k) openKit(next.id);
}

/* ------------------------------------------------------------ the importer */

/** Headers match in the page's language and in both catalogues, so an English sheet imports in a French UI. */
const labelsForColumns = () => Object.fromEntries(COLUMNS.map((c) => [c.id, [t(`practice.col.${c.id}.label`), enText[`practice.col.${c.id}.label`], frText[`practice.col.${c.id}.label`]].filter(Boolean)]));
let swept = null;
let sweptFile = '';
let rowFilter = 'all';

function Importer() {
  if (!canEdit) return h('p', { class: 'muted' }, t('practice.import.readOnly'));
  const fileIn = h('input', { type: 'file', class: 'sr-only', accept: '.csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) readFile(f); } });
  const drop = h('div', { class: 'cp-drop', tabindex: 0, role: 'button', 'aria-label': t('practice.import.choose'), onclick: () => fileIn.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } } },
    icon('upload', 22), h('b', {}, t('practice.import.drop')), h('small', {}, t('practice.import.dropSub', { rows: MAX_ROWS.toLocaleString(locale()) })), fileIn);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) readFile(f); });
  return h('div', { class: 'cp-page cp-import' },
    h('p', { class: 'lede' }, t('practice.import.lede')),
    Structure(),
    h('section', {}, h('h2', {}, t('practice.import.step2')), drop),
    swept ? Preview() : null,
    History());
}

/** The spreadsheet's layout, set out before anything else: what each column holds, and a template. */
function Structure() {
  const label = (id) => t(`practice.col.${id}.label`);
  const dl = async (kind) => {
    const rows = templateRows(label);
    if (kind === 'csv') download(`\ufeff${toCsv(rows)}`, `${t('practice.import.templateName')}.csv`, 'text/csv;charset=utf-8');
    else download(await xlsx([{ name: t('practice.import.sheetName'), rows }, { name: t('practice.import.guideSheet'), rows: [[t('practice.import.guideCol'), t('practice.import.guideWhat'), t('practice.import.guideNeed')], ...COLUMNS.map((c) => [label(c.id), t(`practice.col.${c.id}.help`), need(c)])] }], { title: t('practice.import.templateName') }),
      `${t('practice.import.templateName')}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  const need = (c) => (c.required === true ? t('practice.import.required') : c.required === 'or-coords' ? t('practice.import.orCoords') : t('practice.import.optional'));
  return h('section', { class: 'cp-structure' },
    h('h2', {}, t('practice.import.step1')),
    h('p', { class: 'muted' }, t('practice.import.structureLede')),
    h('div', { class: 'cp-dl-row' },
      h('button', { class: 'btn btn-sm', onclick: () => dl('xlsx') }, icon('download', 14), t('practice.import.templateXlsx')),
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => dl('csv') }, icon('download', 14), t('practice.import.templateCsv'))),
    h('table', { class: 'cp-table cp-cols' },
      h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, t('practice.import.guideCol')), h('th', {}, t('practice.import.guideNeed')), h('th', {}, t('practice.import.guideWhat')), h('th', {}, t('practice.import.guideExample')))),
      h('tbody', {}, COLUMNS.map((c, i) => h('tr', {},
        h('td', { class: 'cp-colno' }, String.fromCharCode(65 + i)),
        h('td', {}, h('code', {}, label(c.id)), c.many ? h('small', { class: 'cp-many' }, t('practice.import.many')) : null),
        h('td', {}, h('span', { class: `cp-need ${c.required === true ? 'req' : c.required ? 'or' : ''}` }, need(c))),
        h('td', {}, t(`practice.col.${c.id}.help`)),
        h('td', { class: 'cp-example' }, c.example[0]))))),
    h('ul', { class: 'cp-rules' },
      h('li', {}, t('practice.import.rule1')), h('li', {}, t('practice.import.rule2')), h('li', {}, t('practice.import.rule3')), h('li', {}, t('practice.import.rule4'))));
}

async function readFile(f) {
  try {
    const rows = await rowsFromFile(f.name, new Uint8Array(await f.arrayBuffer()));
    swept = sweep(rows, doc, { labels: labelsForColumns() });
    sweptFile = f.name;
    rowFilter = 'all';
  } catch (e) {
    swept = null;
    toast(t(`practice.import.err.${['too-big', 'not-a-sheet', 'empty', 'not-xlsx', 'no-sheet'].includes(e.message) ? e.message : 'read'}`));
  }
  render();
  document.querySelector('.cp-preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const issueText = (x) => t(`practice.sweep.${x.code}`, { ...x.params, field: t(`practice.col.${x.field}.label`) });

function Preview() {
  const s = swept;
  const filters = { all: () => true, add: (r) => r.action === 'add', update: (r) => r.action === 'update', skip: (r) => r.action === 'skip', fixed: (r) => r.issues.some((x) => x.level === 'fix'), warned: (r) => r.issues.some((x) => x.level === 'warn' || x.level === 'error') };
  const rows = s.rows.filter(filters[rowFilter]);
  const tile = (key, n, tone) => h('button', { type: 'button', class: `cp-tile ${tone}${rowFilter === key ? ' on' : ''}`, 'aria-pressed': String(rowFilter === key), onclick: () => { rowFilter = rowFilter === key ? 'all' : key; render(); } }, h('b', {}, String(n)), h('small', {}, t(`practice.import.tile.${key}`)));
  const blocked = s.missingColumns.length > 0 || !(s.summary.add + s.summary.update);
  return h('section', { class: 'cp-preview' },
    h('h2', {}, t('practice.import.step3', { file: sweptFile })),
    s.missingColumns.length ? h('p', { class: 'cp-alert err' }, icon('warn', 15), t('practice.import.missingColumns', { cols: s.missingColumns.map((c) => t(`practice.col.${c}.label`)).join(', ') })) : null,
    s.unknown.length ? h('p', { class: 'cp-alert' }, icon('info', 15), t('practice.import.unknownColumns', { cols: s.unknown.join(', ') })) : null,
    s.tooMany ? h('p', { class: 'cp-alert' }, icon('warn', 15), t('practice.import.tooMany', { n: MAX_ROWS.toLocaleString(locale()), total: s.total.toLocaleString(locale()) })) : null,
    h('div', { class: 'cp-tiles' }, tile('add', s.summary.add, 'good'), tile('update', s.summary.update, 'good'), tile('skip', s.summary.skip, 'bad'), tile('fixed', s.summary.fixed, 'fix'), tile('warned', s.summary.warned, 'warn'),
      h('span', { class: 'cp-tile plain' }, h('b', {}, String(s.summary.onMap)), h('small', {}, t('practice.import.tile.onMap')))),
    s.newNetworks.length || s.newCops.length ? h('p', { class: 'cp-alert' }, icon('info', 15), t('practice.import.newThings', { nets: s.newNetworks.map((n) => n.name).join(', ') || '—', cops: s.newCops.map((c) => c.name).join(', ') || '—' })) : null,
    h('div', { class: 'cp-table-box' }, h('table', { class: 'cp-table cp-sweep' },
      h('thead', {}, h('tr', {}, [t('practice.import.row'), t('practice.import.what'), t('practice.col.name.label'), t('practice.members.where'), t('practice.col.cops.label'), t('practice.import.checks')].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.slice(0, 400).map((r) => h('tr', { class: r.action },
        h('td', { class: 'cp-colno' }, r.n),
        h('td', {}, h('span', { class: `cp-act ${r.action}` }, t(`practice.import.act.${r.action}`))),
        h('td', {}, h('b', {}, r.data.name || '—')),
        h('td', {}, [r.data.town, r.data.province].filter(Boolean).join(', '), r.data.lat != null ? h('small', {}, ` ${r.data.lat}, ${r.data.lng}`) : null),
        h('td', { class: 'cp-td-cops' }, r.data.cops.map((c) => doc.cops[c]?.name ?? s.newCops.find((x) => x.id === c)?.name).join(', ')),
        h('td', {}, r.issues.length ? h('ul', { class: 'cp-issues' }, r.issues.map((x) => h('li', { class: x.level }, issueText(x)))) : h('span', { class: 'cp-ok' }, icon('check', 13), t('practice.import.clean')))))))),
    rows.length > 400 ? h('p', { class: 'muted' }, t('practice.import.firstRows', { n: 400 })) : null,
    h('div', { class: 'cp-go' },
      h('button', { class: 'btn btn-primary', disabled: blocked, onclick: async () => {
        if (!(await uiConfirm(t('practice.import.confirm', { add: s.summary.add, update: s.summary.update, skip: s.summary.skip }), { ok: t('practice.import.go') }))) return;
        doc = applyImport(doc, s, { file: sweptFile, by: currentUser(org)?.name ?? null });
        swept = null;
        save(t('practice.import.done', { add: s.summary.add, update: s.summary.update }));
      } }, icon('check', 15), t('practice.import.go')),
      h('button', { class: 'btn btn-ghost', onclick: () => { swept = null; render(); } }, t('practice.cancel')),
      h('small', { class: 'muted' }, t('practice.import.nothingYet'))));
}

function History() {
  const list = [...doc.imports].reverse();
  if (!list.length) return null;
  return h('section', {}, h('h2', {}, t('practice.import.history')),
    h('ul', { class: 'cp-list cp-history' }, list.map((x, i) => h('li', {},
      h('time', {}, new Date(x.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })),
      h('span', {}, h('b', {}, x.file || t('practice.import.aFile')), h('small', {}, t('practice.import.historyLine', { added: x.added.length, updated: Object.keys(x.updated).length, skipped: x.skipped }))),
      i === 0 ? h('button', { class: 'btn btn-xs', onclick: async () => {
        if (!(await uiConfirm(t('practice.import.undoAsk', { added: x.added.length, updated: Object.keys(x.updated).length }), { ok: t('practice.import.undo') }))) return;
        doc = undoImport(doc, x.id);
        save(t('practice.import.undone'));
      } }, icon('undo', 13), t('practice.import.undo')) : null))));
}

/* ------------------------------------------------------------ bits */

const Empty = (title, sub) => h('div', { class: 'cp-empty' }, icon('circlesThree', 28), h('b', {}, title), sub ? h('p', { class: 'muted' }, sub) : null);

render();
