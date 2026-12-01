import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { EmptyState } from '../ui/EmptyState.js';
import { setCrumbs } from '../ui/crumbs.js';
import { saveDoc, canWriteDoc } from '../platform/storage.js';
import { loadOrg, loadHub, loadStrategy, loadSocial } from '../platform/docs.js';
import { kitFromPosts, kitState, kitPostsOf } from '../platform/campaignKit.js';
import { enabledPlugins, linkTo, PLUGINS } from '../plugins.js';
import { DEFAULT_PLANS } from '../platform/plans.js';
import { shareOf } from '../platform/network.js';
import {
  COST_SHARE_MODES, BRAND_PARTS, levelOf, levelIndex, levelCounts, childrenOf, pathOf, checkUnits, hubBill, networkCaps,
  publishDown, inbox, adopt, brandFor, alignment, isHubDoc, adoptionOf, rollup,
} from '../platform/federation.js';
import { locale } from '../i18n/index.js';

/**
 * Hub (alpha 0.6, first slice, experimental): federations. One page, two
 * sides. On the hub org it shows the whole federation; on a branch it shows
 * what the hub sent down and lets the branch adopt it.
 *
 *   #overview   hub: levels, what was sent down and how far it travelled. branch: the inbox
 *   #rollup     hub: each national objective with the measures offices share up
 *   #offices    every office by level (a branch sees where it sits)
 *   #billing    hub: who pays what each month. branch: its own share
 *   #brand      the brand kit, what is locked and what stays local
 *   #plan       branch: its objectives against the national framework
 *   #about      quick reference
 *
 * The branch side reads GET /api/network/federation, which walks up the
 * active links to the hub and sends only what is meant to travel (downView).
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'hub', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'hb-app');
let side = h('nav');
const main = h('section', { class: 'palette-main hb-main' });
app.replaceChildren(side, main);

const canEdit = canWriteDoc('hub');
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const doc = loadHub();
// Campaign kits live in Social: a branch adds them to its queue there, and a hub makes one from its own campaign posts.
const social = plugins.has('social') ? loadSocial() : null;
/** The server's answer: { role: 'hub', branches } | { role: 'branch', hub, federation } | { role: 'none' }, or null before it comes (or with no server). */
let net = null;
let asked = false;

const n = (count, word, plural = `${word}s`) => `${Number(count).toLocaleString(locale())} ${count === 1 ? word : plural}`;
const when = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const money = (cents) => (cents / 100).toLocaleString(locale(), { style: 'currency', currency: 'CAD', minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
const KIND_LABEL = { brand: 'Brand kit', 'plan-framework': 'Plan framework', campaign: 'Campaign', course: 'Course', 'site-template': 'Site template', folders: 'Library folders' };
const KIND_ICON = { brand: 'palette', 'plan-framework': 'target', campaign: 'flag', course: 'book', 'site-template': 'globe', folders: 'fileText' };
const kindPlugin = (kind) => PLUGINS.find((p) => p.id === networkCaps().down.get(kind))?.name ?? '';
const chip = (text, { ic = null, cls = '' } = {}) => h('span', { class: `hb-chip ${cls}` }, ic && icon(ic, 12), text);

/** Which side of the page this org sees. */
function role() {
  if (isHubDoc(doc, org.id)) return 'hub';
  if (net?.role === 'branch') return 'branch';
  return 'none';
}
/** The federation as this org can see it: the whole doc on the hub, the down view on a branch. */
const fed = () => (role() === 'hub' ? doc : net?.federation ?? null);

function save(note) {
  saveDoc('hub', doc);
  if (note) toast(note);
  render();
}

function ask() {
  if (asked) return;
  asked = true;
  fetch('/api/network/federation').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((out) => { net = out; render(); });
}

const route = () => { const [view = '', arg = null] = location.hash.slice(1).split('/'); return [view, arg]; };

function render() {
  ask();
  const [view] = route();
  const r = role();
  drawSide(view, r);
  setCrumbs([]);
  let body;
  if (view === 'about') body = About();
  else if (r === 'none') body = page('overview', net || !asked ? NotYet() : Waiting());
  else if (r === 'hub') {
    switch (view) {
      case 'offices': body = Offices(); break;
      case 'rollup': body = Rollup(); break;
      case 'billing': body = HubBilling(); break;
      case 'brand': body = Brand(); break;
      default: body = HubOverview();
    }
  } else {
    switch (view) {
      case 'offices': body = Offices(); break;
      case 'billing': body = BranchBilling(); break;
      case 'brand': body = Brand(); break;
      case 'plan': body = BranchPlan(); break;
      default: body = Inbox();
    }
  }
  main.replaceChildren(body);
  main.scrollTop = 0;
}
addEventListener('hashchange', render);

const TABS = () => [
  { id: 'overview', label: role() === 'branch' ? 'Inbox' : 'Overview', icon: role() === 'branch' ? 'check' : 'gauge' },
  role() === 'hub' && { id: 'rollup', label: 'Roll-up', icon: 'chart' },
  { id: 'offices', label: 'Offices', icon: 'users' },
  { id: 'billing', label: 'Billing', icon: 'chart' },
  { id: 'brand', label: 'Brand', icon: 'palette' },
  role() === 'branch' && { id: 'plan', label: 'Plan', icon: 'target' },
  { id: 'about', label: 'About', icon: 'help', more: true },
];
const page = (current, ...children) => h('div', { class: 'hb-page' }, PluginHeader('hub', { tabs: TABS(), current, title: fed()?.name ?? 'Hub' }), ...children);

/* ------------------------------------------------------------ side nav */

function drawSide(view, r) {
  const f = fed();
  const on = (id) => view === id || (!view && id === 'overview');
  const items = [];
  if (r === 'hub') {
    const sent = Object.keys(doc.published).length;
    items.push(
      { label: 'Overview', sub: `${n(sent, 'item')} sent down`, icon: 'gauge', href: '#overview', on: on('overview') },
      { label: 'Roll-up', sub: net?.role === 'hub' ? `${n(net.branches.filter((b) => b.joined && Array.isArray(b.measures)).length, 'office')} sharing measures` : 'Measures shared up', icon: 'chart', href: '#rollup', on: on('rollup') },
      { label: 'Offices', sub: levelCounts(doc).map((c) => `${c.n} ${(c.n === 1 ? c.level.name : c.level.plural).toLowerCase()}`).join(' · '), icon: 'users', href: '#offices', on: on('offices') },
      { label: 'Billing', sub: COST_SHARE_MODES.find((m) => m.id === doc.costShare.mode)?.label ?? '', icon: 'chart', href: '#billing', on: on('billing') },
      { label: 'Brand', sub: `${doc.brand.locked.length} parts locked`, icon: 'palette', href: '#brand', on: on('brand') },
    );
  } else if (r === 'branch') {
    const waiting = inbox(f, doc.adopted).filter((x) => x.state !== 'current').length;
    items.push(
      { label: 'Inbox', sub: waiting ? `${n(waiting, 'thing')} to look at` : 'Up to date', icon: 'check', href: '#overview', on: on('overview') },
      { label: 'Offices', sub: `Where ${f.units[f.unitId]?.name ?? 'you'} sits`, icon: 'users', href: '#offices', on: on('offices') },
      { label: 'Billing', sub: 'Your share', icon: 'chart', href: '#billing', on: on('billing') },
      { label: 'Brand', sub: 'From the hub, and your own', icon: 'palette', href: '#brand', on: on('brand') },
      { label: 'Plan', sub: 'Lined up with the framework', icon: 'target', href: '#plan', on: on('plan') },
    );
  } else items.push({ label: 'Overview', sub: 'Not in a federation yet', icon: 'gauge', href: '#overview', on: on('overview') });
  items.push({ label: 'About', sub: 'How a federation works', icon: 'help', href: '#about', on: view === 'about' });
  side = swapSide(side, SideNav({ label: 'Hub', sections: [
    { title: 'Hub · experimental', items },
    plugins.has('convene') && { title: 'Gatherings', items: [
      { label: 'Convene', sub: 'Events across offices', icon: 'calendar', href: linkTo('convene') },
    ] },
  ] }));
  side.classList.add('hb-side');
}

/* ------------------------------------------------------------ none yet */

function Waiting() {
  return h('p', { class: 'hb-note' }, 'Looking for your federation…');
}

function NotYet() {
  return EmptyState({ icon: 'sec-hub', title: 'Not part of a federation yet',
    text: 'A federation is a national office and the regions and branches under it. Each stays its own organisation, with its own people and documents. The hub sends down a brand, a plan framework and campaigns; each branch adopts them and keeps its local touches.',
    steps: ['Link your organisations (Organisation → Network).', 'The hub names its levels and lists its offices here.', 'Branches adopt what the hub sends down.'],
    actions: [h('a', { class: 'btn btn-sm', href: 'org.html#network' }, 'Organisation → Network'), h('a', { class: 'btn btn-sm btn-ghost', href: '#about' }, 'How it works')] });
}

/* ------------------------------------------------------------ hub side */

function HubOverview() {
  const branches = net?.role === 'hub' ? net.branches : [];
  const joined = branches.filter((b) => b.joined);
  const travel = adoptionOf(doc, branches);
  const problems = checkUnits(doc);
  const items = Object.values(doc.published).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return page('overview',
    h('div', { class: 'hb-stats' },
      levelCounts(doc).map((c) => h('div', {}, h('b', {}, String(c.n)), h('span', {}, c.n === 1 ? c.level.name : c.level.plural))),
      h('div', {}, h('b', {}, String(joined.length)), h('span', {}, 'Offices with Dashi linked'))),
    problems.length > 0 && h('section', { class: 'hb-panel hb-warn-panel' }, h('h3', {}, icon('warn', 15), ' The tree needs a look'), h('ul', {}, problems.map((p) => h('li', {}, p)))),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, 'Sent down'), h('span', { class: 'hb-note' }, net ? `Across ${n(joined.length, 'linked office')}` : 'Adoption shows when the server answers')),
      items.length ? h('ul', { class: 'hb-items' }, items.map((item) => {
        const t = travel[item.id] ?? { new: 0, current: 0, behind: 0 };
        const total = t.new + t.current + t.behind;
        return h('li', { class: 'hb-item' },
          h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon(KIND_ICON[item.kind] ?? 'link', 18)),
          h('div', { class: 'hb-item-text' }, h('strong', {}, item.title), h('small', {}, [KIND_LABEL[item.kind] ?? item.kind, kindPlugin(item.kind) && `from ${kindPlugin(item.kind)}`, `version ${item.version}`, `sent ${when(item.at)}`].filter(Boolean).join(' · '))),
          total ? h('div', { class: 'hb-travel', role: 'img', 'aria-label': `${t.current} up to date, ${t.behind} on an older version, ${t.new} not adopted yet` },
            h('span', { class: 'hb-bar' }, ['current', 'behind', 'new'].map((k) => (t[k] ? h('i', { class: `hb-${k}`, style: `flex:${t[k]}` }) : null))),
            h('small', {}, `${t.current} up to date · ${t.behind} behind · ${t.new} not yet`)) : h('small', { class: 'hb-note' }, 'No linked offices yet'),
          canEdit && h('button', { class: 'btn btn-xs btn-outline', onclick: () => { publishDown(doc, { id: item.id, kind: item.kind, title: item.title, payload: item.payload }); save(`Sent ${item.title} again as version ${item.version + 1}`); } }, 'Send again'));
      })) : h('p', { class: 'hb-note' }, 'Nothing sent down yet.')),
    KitMaker());
}

/** The hub's own Social campaigns, ready to send down as kits. */
function KitMaker() {
  if (!social) return null;
  const byName = new Map();
  for (const p of Object.values(social.posts)) if (p.campaign && !p.kit && p.status !== 'posted') byName.set(p.campaign, [...(byName.get(p.campaign) ?? []), p]);
  const idOf = (name) => `campaign-${name.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
  return h('section', { class: 'hb-panel' },
    h('header', { class: 'hb-panel-head' }, h('h3', {}, 'Send a campaign kit'), h('a', { class: 'hb-note', href: linkTo('social', '#queue') }, 'Your campaigns in Social')),
    h('p', { class: 'hb-note' }, 'Posts in Social that share a campaign name become a kit: the same days and times, for every office to add to its queue. Write {office}, {town} or {contact} where each office’s own details should go.'),
    byName.size ? h('ul', { class: 'hb-items' }, [...byName].map(([name, posts]) => {
      const payload = kitFromPosts(posts);
      const sent = doc.published[idOf(name)];
      const same = !!sent && JSON.stringify(sent.payload) === JSON.stringify(payload);
      const gaps = !posts.some((p) => /\{(office|town|contact)\}/.test(p.text));
      return h('li', { class: 'hb-item' },
        h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon('flag', 18)),
        h('div', { class: 'hb-item-text' }, h('strong', {}, name), h('small', {}, [`${kitPostsOf(payload).length} posts`, payload.window && `${payload.window[0]} to ${payload.window[1]}`, sent && `sent as version ${sent.version}`, gaps && 'no local details yet'].filter(Boolean).join(' · '))),
        h('span'),
        same ? h('span', { class: 'hb-chip hb-current' }, 'Sent, no changes since')
          : canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => { const it = publishDown(doc, { id: idOf(name), kind: 'campaign', title: name, payload }); save(`${name} sent down as version ${it.version}`); } }, sent ? 'Send the changes' : 'Send as a kit'));
    })) : h('p', { class: 'hb-note' }, 'No campaigns in Social yet. Give a few posts the same campaign name there.'));
}

/* ------------------------------------------------------------ roll-up */

const fmt = (v, unit) => {
  if (v == null) return '–';
  if (unit === '%') return `${Math.round(v)}%`;
  if (unit === 'CAD') return v.toLocaleString(locale(), { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 });
  return `${Number(v).toLocaleString(locale())}${unit ? ` ${unit}` : ''}`;
};
const month = (d) => (d ? new Date(`${d.slice(0, 7)}-15T12:00:00`).toLocaleDateString(locale(), { month: 'short', year: 'numeric' }) : '');
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); el.append(...kids.filter(Boolean)); return el; };

/** A small line of monthly values, with the target as a dashed rule when it fits. */
function spark(points, { w = 120, ht = 28, target = null, label = '' } = {}) {
  const vals = points.map((p) => p.value).filter((v) => v != null);
  if (vals.length < 2) return h('span', { class: 'hb-spark-none' }, vals.length ? 'One month so far' : '');
  // Scaled to its own values, so a slow climb still shows; the target rule shows only when it falls in range.
  const lo = Math.min(...vals) * 0.9;
  const top = Math.max(...vals, lo + 1);
  const x = (i) => 2 + (i / (points.length - 1)) * (w - 4);
  const y = (v) => ht - 2 - ((v - lo) / (top - lo)) * (ht - 4);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = points.at(-1);
  return svg('svg', { class: 'hb-spark', viewBox: `0 0 ${w} ${ht}`, width: w, height: ht, role: 'img', 'aria-label': label || `${vals.length} months, from ${vals[0]} to ${vals.at(-1)}` },
    target && target <= top && target >= lo ? svg('line', { x1: 0, x2: w, y1: y(target), y2: y(target), class: 'hb-spark-target' }) : null,
    svg('path', { d: line, class: 'hb-spark-line' }),
    svg('circle', { cx: x(points.length - 1), cy: y(last.value), r: 2.5, class: 'hb-spark-dot' }));
}

const meter = (pct) => h('span', { class: 'hb-meter', role: 'img', 'aria-label': pct == null ? 'No target' : `${pct}% of target` },
  h('i', { class: pct >= 100 ? 'hb-met' : pct >= 60 ? 'hb-on' : 'hb-low', style: `width:${Math.max(2, Math.min(100, pct ?? 0))}%` }));

function Rollup() {
  const fw = Object.values(doc.published).find((i) => i.kind === 'plan-framework');
  if (!fw) return page('rollup', h('p', { class: 'hb-note' }, 'Send a plan framework down first (from Plan). Offices line their objectives up with it, and their measures roll up here.'));
  if (!net) return page('rollup', Waiting());
  const branches = net.role === 'hub' ? net.branches : [];
  const r = rollup(fw.payload, branches);
  const byUnit = new Map(branches.map((b) => [b.unitId, b]));
  const quiet = branches.filter((b) => b.joined && !Array.isArray(b.measures)).map((b) => doc.units[b.unitId]).filter(Boolean);
  return page('rollup',
    h('div', { class: 'hb-stats' },
      h('div', {}, h('b', {}, String(r.sharing)), h('span', {}, 'Offices sharing measures')),
      h('div', {}, h('b', {}, String(r.notSharing)), h('span', {}, 'Not sharing yet')),
      h('div', {}, h('b', {}, r.latest ? month(r.latest) : '–'), h('span', {}, 'Latest month reported'))),
    h('p', { class: 'hb-note hb-rollup-lede' }, `Each office’s objectives that line up with ${fw.title}, and the latest value of their measures. Counts add up across offices; percentages are averaged. An office chooses to share its measures (Organisation → Network), and nothing else in its plan comes up.`),
    r.rows.map((row) => RollupRow(row, byUnit)),
    quiet.length > 0 && h('section', { class: 'hb-panel' },
      h('h3', {}, 'Not shared up yet'),
      h('p', { class: 'hb-note' }, 'These offices are linked but keep their measures to themselves. Their admins can switch on Plan measures under Organisation → Network.'),
      h('p', { class: 'hb-quiet' }, quiet.map((u) => chip(u.name, { cls: 'hb-muted' })))));
}

function RollupRow(row, byUnit) {
  const unit = row.national.measure?.unit ?? '';
  const reporting = row.offices.filter((o) => o.value != null).sort((a, b) => (b.ofTarget ?? -1) - (a.ofTarget ?? -1));
  const waiting = row.offices.filter((o) => o.value == null);
  const officeRow = (o) => {
    const u = doc.units[o.unitId];
    return h('tr', {},
      h('th', { scope: 'row' }, u?.name ?? byUnit.get(o.unitId)?.slug ?? o.unitId, h('small', {}, levelOf(doc, u)?.name ?? '')),
      h('td', { class: 'num' }, fmt(o.value, unit)),
      h('td', { class: 'num hb-muted-cell' }, o.target ? fmt(o.target, unit) : '–'),
      h('td', {}, h('span', { class: 'hb-of' }, meter(o.ofTarget), h('small', {}, o.ofTarget == null ? '' : `${o.ofTarget}%`))),
      h('td', { class: 'hb-spark-cell' }, spark(o.points, { target: o.target, label: `${u?.name ?? 'Office'}: ${o.points.length} months` })));
  };
  const head = h('thead', {}, h('tr', {}, [['Office'], ['Latest', 'num'], ['Its target', 'num'], ['Of target'], ['Since June']].map(([c, cls]) => h('th', { scope: 'col', class: cls ?? null }, c))));
  const SHOW = 8;
  return h('section', { class: 'hb-panel hb-roll' },
    h('header', { class: 'hb-roll-head' },
      h('div', {}, h('small', { class: 'hb-note' }, 'National objective'), h('h3', {}, row.national.title),
        row.national.measure && h('small', { class: 'hb-note' }, `${row.national.measure.name} · national target ${fmt(Number(row.national.measure.target), unit)}`)),
      row.total != null && h('div', { class: 'hb-roll-total' },
        h('b', {}, fmt(row.total, unit)),
        h('small', {}, row.mode === 'sum' ? `across ${n(reporting.length, 'office')}` : `average of ${n(reporting.length, 'office')}`),
        row.aim != null && row.aim !== row.target && h('span', { class: 'hb-of' }, meter(row.ofAim), h('small', {}, `${row.ofAim}% of what these offices aim for`)),
        row.target && h('span', { class: 'hb-of' }, meter(row.ofTarget), h('small', {}, `${row.ofTarget}% of the national target`)),
        spark(row.months, { w: 200, ht: 40, label: `${row.national.title}, month by month: ${row.months.map((m) => fmt(m.value, unit)).join(', ')}` }))),
    !row.offices.length ? h('p', { class: 'hb-note' }, 'No office has shared a measure lined up with this one yet.')
      : h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table hb-roll-table' }, head, h('tbody', {}, reporting.slice(0, SHOW).map(officeRow)))),
    reporting.length > SHOW && h('details', { class: 'hb-more' }, h('summary', {}, `${n(reporting.length - SHOW, 'more office')}`),
      h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table hb-roll-table' }, head.cloneNode(true), h('tbody', {}, reporting.slice(SHOW).map(officeRow))))),
    waiting.length > 0 && h('p', { class: 'hb-note' }, `No values yet from ${waiting.map((o) => doc.units[o.unitId]?.name ?? o.unitId).join(', ')}.`));
}

function HubBilling() {
  const branches = new Map((net?.role === 'hub' ? net.branches : []).map((b) => [b.unitId, b]));
  const planOf = (u) => branches.get(u.id)?.plan ?? null;
  const price = (u) => DEFAULT_PLANS[planOf(u)]?.price?.monthly ?? 0;
  const bill = hubBill(doc, price, (u) => u.budget ?? null);
  const progs = Object.values(doc.costShare.programs ?? {});
  return page('billing',
    h('section', { class: 'hb-panel' },
      h('h3', {}, 'Who pays'),
      h('div', { class: 'hb-modes', role: 'radiogroup', 'aria-label': 'Who pays' }, COST_SHARE_MODES.map((m) => h('label', { class: `hb-mode${doc.costShare.mode === m.id ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'mode', value: m.id, checked: doc.costShare.mode === m.id, disabled: !canEdit, onchange: () => { doc.costShare.mode = m.id; save('Billing changed'); } }), m.label))),
      progs.length > 0 && h('div', { class: 'hb-progs' }, progs.map((p) => h('div', { class: 'hb-prog' }, h('strong', {}, p.name),
        h('small', {}, p.tiers?.length ? p.tiers.map((t) => `${t.pct}% ${t.upTo == null ? 'above that' : `up to ${money(t.upTo * 100)} a year`}`).join(' · ') : `${p.pct}% of the plan`))))),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, 'Each month'), h('span', { class: 'hb-note' }, `The hub pays ${money(bill.total)} a month across ${n(bill.rows.length, 'office')}`)),
      h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table' },
        h('thead', {}, h('tr', {}, ['Office', 'Level', 'Plan', 'Plan price', 'Hub pays', 'Office pays'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, bill.rows.sort((a, b) => levelIndex(doc, a.unit.levelId) - levelIndex(doc, b.unit.levelId) || a.unit.name.localeCompare(b.unit.name)).map((r) => h('tr', {},
          h('td', {}, r.unit.name), h('td', {}, levelOf(doc, r.unit)?.name ?? ''), h('td', {}, DEFAULT_PLANS[planOf(r.unit)]?.label ?? (net ? 'Not linked' : '…')),
          h('td', { class: 'num' }, money(r.hub + r.branch)), h('td', { class: 'num' }, `${money(r.hub)}${r.pct && r.pct < 100 ? ` (${r.pct}%)` : ''}`), h('td', { class: 'num' }, money(r.branch))))))),
      h('p', { class: 'hb-note' }, 'Custom plans show as zero here; their price is set with us. Payments go live with Stripe in alpha 0.6.')));
}

/* ------------------------------------------------------------ branch side */

function Inbox() {
  const f = fed();
  const me = f.units[f.unitId];
  const path = pathOf(f, f.unitId).slice(0, -1);
  // A campaign kit is taken in Social (its drafts in the queue), so its state comes from there.
  const list = inbox(f, doc.adopted).map((x) => (x.item.kind === 'campaign' ? { ...x, state: social ? kitState(social, x.item) : x.state } : x));
  const STATE = { new: { label: 'New', cls: 'hb-new' }, behind: { label: 'Newer version', cls: 'hb-behind' }, current: { label: 'Up to date', cls: 'hb-current' } };
  return page('overview',
    h('p', { class: 'hb-where' }, icon('pin', 14), h('span', {}, h('strong', {}, me?.name ?? org.name), `, a ${(levelOf(f, me)?.name ?? 'branch').toLowerCase()} of ${f.name}`, path.length ? `, under ${path.map((u) => u.name).reverse().join(', ')}` : '', '.')),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, 'From the hub'), h('span', { class: 'hb-note' }, 'Adopting takes a linked copy: you see when the hub sends a newer version.')),
      list.length ? h('ul', { class: 'hb-items' }, list.map(({ item, state }) => h('li', { class: `hb-item hb-is-${state}` },
        h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon(KIND_ICON[item.kind] ?? 'link', 18)),
        h('div', { class: 'hb-item-text' }, h('strong', {}, item.title), h('small', {}, [KIND_LABEL[item.kind] ?? item.kind, `version ${item.version}`, `sent ${when(item.at)}`, state === 'behind' && `you have version ${doc.adopted[item.id].version}`].filter(Boolean).join(' · '))),
        chip(STATE[state].label, { cls: STATE[state].cls }),
        item.kind === 'campaign'
          ? (social && h('a', { class: `btn btn-xs ${state === 'current' ? 'btn-ghost' : 'btn-primary'}`, href: linkTo('social', '#kits') }, state === 'current' ? 'Open in Social' : 'Add in Social'))
          : state !== 'current' && canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => { doc.adopted = adopt(doc.adopted, item); save(`${item.title}: version ${item.version} adopted`); } }, state === 'new' ? 'Adopt' : `Take version ${item.version}`)))) : h('p', { class: 'hb-note' }, 'The hub hasn’t sent anything down yet.')));
}

function BranchBilling() {
  const f = fed();
  const mode = COST_SHARE_MODES.find((m) => m.id === f.costShare.mode);
  const p = f.costShare.program;
  const share = f.costShare.mode === 'hub' ? 'The hub pays for your plan.' : f.costShare.mode === 'shared' && p ? `${p.name}: the hub pays ${p.pct}% of your plan; you pay the rest.` : 'You pay your own plan.';
  return page('billing', h('section', { class: 'hb-panel' }, h('h3', {}, 'Your share'), h('p', {}, share), h('p', { class: 'hb-note' }, `Across ${f.name}: ${mode?.label.toLowerCase() ?? ''}.`)));
}

function BranchPlan() {
  const f = fed();
  const fw = Object.values(f.published).find((i) => i.kind === 'plan-framework');
  if (!fw) return page('plan', h('p', { class: 'hb-note' }, 'The hub hasn’t sent a plan framework yet.'));
  if (!plugins.has('strategy')) return page('plan', h('p', { class: 'hb-note' }, 'Plan isn’t switched on here, so there is nothing to line up yet.'));
  const a = alignment(fw.payload, loadStrategy());
  const obj = (o) => h('li', {}, icon('target', 13), h('span', {}, o.title));
  return page('plan',
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, fw.title), h('a', { class: 'btn btn-xs btn-outline', href: linkTo('strategy') }, 'Open Plan')),
      fw.payload?.mission && h('p', { class: 'hb-note' }, fw.payload.mission),
      h('p', { class: 'hb-share-note' }, icon(shareOf(org).measures ? 'check' : 'lock', 13), shareOf(org).measures
        ? h('span', {}, 'The measures on your lined-up objectives go into the hub’s roll-up. Local priorities stay here. ', h('a', { href: 'org.html#network' }, 'Change'))
        : h('span', {}, 'Your measures stay here. To add them to the hub’s roll-up, switch on Plan measures in ', h('a', { href: 'org.html#network' }, 'Organisation → Network'), '.')),
      h('ol', { class: 'hb-align' }, a.rows.map((r) => h('li', { class: r.local.length ? '' : 'hb-gap' },
        h('div', { class: 'hb-national' }, h('small', {}, 'National'), h('strong', {}, r.national.title), r.national.measure && h('small', {}, `${r.national.measure.name}: ${r.national.measure.target} ${r.national.measure.unit}`)),
        r.local.length ? h('ul', { class: 'hb-local' }, r.local.map(obj)) : h('p', { class: 'hb-note' }, 'Nothing here lines up with this one yet.'))))),
    a.loose.length > 0 && h('section', { class: 'hb-panel' }, h('h3', {}, 'Local priorities'), h('p', { class: 'hb-note' }, 'Your own objectives, outside the framework. That’s fine.'), h('ul', { class: 'hb-local' }, a.loose.map(obj))));
}

/* ------------------------------------------------------------ both sides */

function Offices() {
  const f = fed();
  const branches = new Map((net?.role === 'hub' ? net.branches : []).map((b) => [b.unitId, b]));
  const mine = role() === 'branch' ? f.unitId : null;
  const Node = (u) => {
    const kids = childrenOf(f, u.id);
    const b = branches.get(u.id);
    return h('li', { class: u.id === mine ? 'hb-mine' : '' },
      h('div', { class: 'hb-office' },
        h('strong', {}, u.name), chip(levelOf(f, u)?.name ?? ''),
        u.city && h('small', {}, u.city),
        !u.orgId && chip('Grouping', { cls: 'hb-muted' }),
        u.id === mine && chip('You', { cls: 'hb-current' }),
        b && (b.joined ? chip(DEFAULT_PLANS[b.plan]?.label ?? b.plan, { ic: 'link' }) : chip('Not linked yet', { cls: 'hb-behind' }))),
      kids.length > 0 && h('ul', {}, kids.map(Node)));
  };
  return page('offices', h('section', { class: 'hb-panel' },
    h('header', { class: 'hb-panel-head' }, h('h3', {}, 'Offices'), h('span', { class: 'hb-note' }, f.levels.map((l) => l.plural).join(' → '))),
    h('ul', { class: 'hb-tree' }, childrenOf(f, null).map(Node))));
}

function Brand() {
  const f = fed();
  const locked = new Set(f.brand?.locked ?? []);
  const kit = role() === 'branch' ? brandFor(f, doc.local) : f.brand?.kit ?? {};
  // The four colours people recognise; the -content and base shades follow from them.
  const colours = Object.entries(kit.colours ?? {}).filter(([k]) => ['primary', 'secondary', 'accent', 'neutral'].includes(k));
  const toggle = (id) => { doc.brand.locked = locked.has(id) ? doc.brand.locked.filter((x) => x !== id) : [...doc.brand.locked, id]; save(locked.has(id) ? 'Unlocked: branches can change it' : 'Locked: it comes from the hub'); };
  return page('brand',
    h('section', { class: 'hb-panel' },
      h('h3', {}, role() === 'branch' ? 'Your brand' : 'The brand kit'),
      colours.length > 0 && h('div', { class: 'hb-swatches' }, colours.map(([k, v]) => h('div', { class: 'hb-swatch' }, h('span', { style: `background:${v}` }), h('small', {}, k), h('code', {}, v)))),
      kit.fonts && h('p', {}, h('strong', {}, 'Type: '), Array.isArray(kit.fonts) ? kit.fonts.join(', ') : String(kit.fonts)),
      kit.tone && h('p', {}, h('strong', {}, 'Tone: '), kit.tone)),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, 'Locked and local'), h('span', { class: 'hb-note' }, role() === 'hub' ? 'Locked parts always come from the hub. The rest each office can make its own.' : 'Locked parts come from the hub; the rest are yours.')),
      h('ul', { class: 'hb-parts' }, BRAND_PARTS.map((p) => h('li', {},
        icon(locked.has(p.id) ? 'lock' : 'notePencil', 15), h('span', {}, p.label),
        role() === 'hub' && canEdit ? h('button', { class: 'btn btn-xs btn-ghost', onclick: () => toggle(p.id) }, locked.has(p.id) ? 'Unlock' : 'Lock')
          : h('small', { class: 'hb-note' }, locked.has(p.id) ? 'From the hub' : role() === 'branch' ? 'Yours' : 'Local'))))));
}

function About() {
  const ref = (title, rows) => h('section', { class: 'hb-panel' }, h('h3', {}, title), h('dl', { class: 'hb-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return page('about', h('div', { class: 'hb-two' },
    ref('How a federation works', [
      ['Offices', 'A national office, its regions or districts, and local offices or clubs, in two to four named levels. Each office with Dashi stays its own organisation.'],
      ['Sent down', 'The hub sends a brand kit, a plan framework, a campaign or a course. Each office adopts it as a linked copy and sees when a newer version comes.'],
      ['Shared up', 'Each office chooses what its network sees: its people directory, knowledge, data, measures.'],
      ['Roll-up', 'Offices that share their plan measures show on the hub’s roll-up, against each national objective. Counts add up; percentages are averaged.'],
      ['Groupings', 'A level can be a grouping only, like a zone, with no organisation of its own.'],
    ]),
    ref('Who pays', COST_SHARE_MODES.map((m) => [m.id === 'hub' ? 'The hub' : m.id === 'branch' ? 'Each office' : 'Shared', m.label])),
    ref('Brand', BRAND_PARTS.map((p) => [p.label, ['logo', 'palette', 'fonts'].includes(p.id) ? 'Locked by default' : 'Local by default']))));
}

render();
