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
import { t, locale } from '../i18n/index.js';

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

const n = (count, word, _plural = null) => t(`hub.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: Number(count) });
const when = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const money = (cents) => (cents / 100).toLocaleString(locale(), { style: 'currency', currency: 'CAD', minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
const KIND_LABEL = { brand: t('hub.auto.main.brandKit'), 'plan-framework': t('hub.auto.main.planFramework'), campaign: t('hub.auto.main.campaign'), course: t('hub.auto.main.course'), 'site-template': t('hub.auto.main.siteTemplate'), folders: t('hub.auto.main.libraryFolders') };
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
  { id: 'overview', label: role() === 'branch' ? t('hub.auto.main.inbox') : t('hub.auto.main.overview'), icon: role() === 'branch' ? 'check' : 'gauge' },
  role() === 'hub' && { id: 'rollup', label: t('hub.auto.main.rollUp'), icon: 'chart' },
  { id: 'offices', label: t('hub.auto.main.offices'), icon: 'users' },
  { id: 'billing', label: t('hub.auto.main.billing'), icon: 'chart' },
  { id: 'brand', label: t('hub.auto.main.brand'), icon: 'palette' },
  role() === 'branch' && { id: 'plan', label: 'Plan', icon: 'target' },
  { id: 'about', label: t('hub.auto.main.about'), icon: 'help', more: true },
];
const page = (current, ...children) => h('div', { class: 'hb-page' }, PluginHeader('hub', { tabs: TABS(), current, title: fed()?.name ?? t('hub.auto.main.hub') }), ...children);

/* ------------------------------------------------------------ side nav */

function drawSide(view, r) {
  const f = fed();
  const on = (id) => view === id || (!view && id === 'overview');
  const items = [];
  if (r === 'hub') {
    const sent = Object.keys(doc.published).length;
    items.push(
      { label: t('hub.auto.main.overview'), sub: t('hub.auto.main.sentDown', { x: n(sent, 'item') }), icon: 'gauge', href: '#overview', on: on('overview') },
      { label: t('hub.auto.main.rollUp'), sub: net?.role === 'hub' ? t('hub.auto.main.sharingMeasures', { x: n(net.branches.filter((b) => b.joined && Array.isArray(b.measures)).length, 'office') }) : t('hub.auto.main.measuresSharedUp'), icon: 'chart', href: '#rollup', on: on('rollup') },
      { label: t('hub.auto.main.offices'), sub: levelCounts(doc).map((c) => `${c.n} ${(c.n === 1 ? c.level.name : c.level.plural).toLowerCase()}`).join(' · '), icon: 'users', href: '#offices', on: on('offices') },
      { label: t('hub.auto.main.billing'), sub: COST_SHARE_MODES.find((m) => m.id === doc.costShare.mode)?.label ?? '', icon: 'chart', href: '#billing', on: on('billing') },
      { label: t('hub.auto.main.brand'), sub: t('hub.auto.main.partsLocked', { length: doc.brand.locked.length }), icon: 'palette', href: '#brand', on: on('brand') },
    );
  } else if (r === 'branch') {
    const waiting = inbox(f, doc.adopted).filter((x) => x.state !== 'current').length;
    items.push(
      { label: t('hub.auto.main.inbox'), sub: waiting ? t('hub.auto.main.toLookAt', { x: n(waiting, 'thing') }) : t('hub.auto.main.upToDate'), icon: 'check', href: '#overview', on: on('overview') },
      { label: t('hub.auto.main.offices'), sub: t('hub.auto.main.whereSits', { x: f.units[f.unitId]?.name ?? 'you' }), icon: 'users', href: '#offices', on: on('offices') },
      { label: t('hub.auto.main.billing'), sub: t('hub.auto.main.yourShare'), icon: 'chart', href: '#billing', on: on('billing') },
      { label: t('hub.auto.main.brand'), sub: t('hub.auto.main.fromTheHubAndYour'), icon: 'palette', href: '#brand', on: on('brand') },
      { label: 'Plan', sub: t('hub.auto.main.linedUpWithTheFramework'), icon: 'target', href: '#plan', on: on('plan') },
    );
  } else items.push({ label: t('hub.auto.main.overview'), sub: t('hub.auto.main.notInAFederationYet'), icon: 'gauge', href: '#overview', on: on('overview') });
  items.push({ label: t('hub.auto.main.about'), sub: t('hub.auto.main.howAFederationWorks'), icon: 'help', href: '#about', on: view === 'about' });
  side = swapSide(side, SideNav({ label: t('hub.auto.main.hub'), sections: [
    { title: t('hub.auto.main.hubExperimental'), items },
    plugins.has('convene') && { title: t('hub.auto.main.gatherings'), items: [
      { label: t('hub.auto.main.convene'), sub: t('hub.auto.main.eventsAcrossOffices'), icon: 'calendar', href: linkTo('convene') },
    ] },
  ] }));
  side.classList.add('hb-side');
}

/* ------------------------------------------------------------ none yet */

function Waiting() {
  return h('p', { class: 'hb-note' }, t('hub.auto.main.lookingForYourFederation'));
}

function NotYet() {
  return EmptyState({ icon: 'sec-hub', title: t('hub.auto.main.notPartOfAFederation'),
    text: 'A federation is a national office and the regions and branches under it. Each stays its own organisation, with its own people and documents. The hub sends down a brand, a plan framework and campaigns; each branch adopts them and keeps its local touches.',
    steps: [t('hub.auto.main.linkYourOrganisationsOrganisationNetwork'), t('hub.auto.main.theHubNamesItsLevels'), t('hub.auto.main.branchesAdoptWhatTheHub')],
    actions: [h('a', { class: 'btn btn-sm', href: 'org.html#network' }, t('hub.auto.main.organisationNetwork')), h('a', { class: 'btn btn-sm btn-ghost', href: '#about' }, t('hub.auto.main.howItWorks'))] });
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
      h('div', {}, h('b', {}, String(joined.length)), h('span', {}, t('hub.auto.main.officesWithDashiLinked')))),
    problems.length > 0 && h('section', { class: 'hb-panel hb-warn-panel' }, h('h3', {}, icon('warn', 15), ` ${t('hub.auto.main.theTreeNeedsALook')}`), h('ul', {}, problems.map((p) => h('li', {}, p)))),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.sentDown2')), h('span', { class: 'hb-note' }, net ? t('hub.auto.main.across', { x: n(joined.length, 'linked office') }) : t('hub.auto.main.adoptionShowsWhenTheServer'))),
      items.length ? h('ul', { class: 'hb-items' }, items.map((item) => {
        const tx = travel[item.id] ?? { new: 0, current: 0, behind: 0 };
        const total = tx.new + tx.current + tx.behind;
        return h('li', { class: 'hb-item' },
          h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon(KIND_ICON[item.kind] ?? 'link', 18)),
          h('div', { class: 'hb-item-text' }, h('strong', {}, item.title), h('small', {}, [KIND_LABEL[item.kind] ?? item.kind, kindPlugin(item.kind) && t('hub.auto.main.from', { kindPlugin: kindPlugin(item.kind) }), t('hub.auto.main.version', { version: item.version }), t('hub.auto.main.sent', { when: when(item.at) })].filter(Boolean).join(' · '))),
          total ? h('div', { class: 'hb-travel', role: 'img', 'aria-label': t('hub.auto.main.upToDateOnAn', { current: tx.current, behind: tx.behind, new: tx.new }) },
            h('span', { class: 'hb-bar' }, ['current', 'behind', 'new'].map((k) => (tx[k] ? h('i', { class: `hb-${k}`, style: `flex:${tx[k]}` }) : null))),
            h('small', {}, t('hub.auto.main.upToDateBehindNot', { current: tx.current, behind: tx.behind, new: tx.new }))) : h('small', { class: 'hb-note' }, t('hub.auto.main.noLinkedOfficesYet')),
          canEdit && h('button', { class: 'btn btn-xs btn-outline', onclick: () => { publishDown(doc, { id: item.id, kind: item.kind, title: item.title, payload: item.payload }); save(t('hub.auto.main.sentAgainAsVersion', { title: item.title, x: item.version + 1 })); } }, t('hub.auto.main.sendAgain')));
      })) : h('p', { class: 'hb-note' }, t('hub.auto.main.nothingSentDownYet'))),
    KitMaker());
}

/** The hub's own Social campaigns, ready to send down as kits. */
function KitMaker() {
  if (!social) return null;
  const byName = new Map();
  for (const p of Object.values(social.posts)) if (p.campaign && !p.kit && p.status !== 'posted') byName.set(p.campaign, [...(byName.get(p.campaign) ?? []), p]);
  const idOf = (name) => `campaign-${name.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
  return h('section', { class: 'hb-panel' },
    h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.sendACampaignKit')), h('a', { class: 'hb-note', href: linkTo('social', '#queue') }, t('hub.auto.main.yourCampaignsInSocial'))),
    h('p', { class: 'hb-note' }, t('hub.main.kitNote')),
    byName.size ? h('ul', { class: 'hb-items' }, [...byName].map(([name, posts]) => {
      const payload = kitFromPosts(posts);
      const sent = doc.published[idOf(name)];
      const same = !!sent && JSON.stringify(sent.payload) === JSON.stringify(payload);
      const gaps = !posts.some((p) => /\{(office|town|contact)\}/.test(p.text));
      return h('li', { class: 'hb-item' },
        h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon('flag', 18)),
        h('div', { class: 'hb-item-text' }, h('strong', {}, name), h('small', {}, [t('hub.auto.main.posts', { length: kitPostsOf(payload).length }), payload.window && t('hub.auto.main.to', { x: payload.window[0], x2: payload.window[1] }), sent && t('hub.auto.main.sentAsVersion', { version: sent.version }), gaps && t('hub.auto.main.noLocalDetailsYet')].filter(Boolean).join(' · '))),
        h('span'),
        same ? h('span', { class: 'hb-chip hb-current' }, t('hub.auto.main.sentNoChangesSince'))
          : canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => { const it = publishDown(doc, { id: idOf(name), kind: 'campaign', title: name, payload }); save(t('hub.auto.main.sentDownAsVersion', { name, version: it.version })); } }, sent ? t('hub.auto.main.sendTheChanges') : t('hub.auto.main.sendAsAKit')));
    })) : h('p', { class: 'hb-note' }, t('hub.auto.main.noCampaignsInSocialYet')));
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
  if (vals.length < 2) return h('span', { class: 'hb-spark-none' }, vals.length ? t('hub.auto.main.oneMonthSoFar') : '');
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

const meter = (pct) => h('span', { class: 'hb-meter', role: 'img', 'aria-label': pct == null ? t('hub.auto.main.noTarget') : t('hub.auto.main.ofTarget', { pct }) },
  h('i', { class: pct >= 100 ? 'hb-met' : pct >= 60 ? 'hb-on' : 'hb-low', style: `width:${Math.max(2, Math.min(100, pct ?? 0))}%` }));

function Rollup() {
  const fw = Object.values(doc.published).find((i) => i.kind === 'plan-framework');
  if (!fw) return page('rollup', h('p', { class: 'hb-note' }, t('hub.auto.main.sendAPlanFrameworkDown')));
  if (!net) return page('rollup', Waiting());
  const branches = net.role === 'hub' ? net.branches : [];
  const r = rollup(fw.payload, branches);
  const byUnit = new Map(branches.map((b) => [b.unitId, b]));
  const quiet = branches.filter((b) => b.joined && !Array.isArray(b.measures)).map((b) => doc.units[b.unitId]).filter(Boolean);
  return page('rollup',
    h('div', { class: 'hb-stats' },
      h('div', {}, h('b', {}, String(r.sharing)), h('span', {}, t('hub.auto.main.officesSharingMeasures'))),
      h('div', {}, h('b', {}, String(r.notSharing)), h('span', {}, t('hub.auto.main.notSharingYet'))),
      h('div', {}, h('b', {}, r.latest ? month(r.latest) : '–'), h('span', {}, t('hub.auto.main.latestMonthReported')))),
    h('p', { class: 'hb-note hb-rollup-lede' }, t('hub.main.eachOfficesObjectivesThatLine', { title: fw.title })),
    r.rows.map((row) => RollupRow(row, byUnit)),
    quiet.length > 0 && h('section', { class: 'hb-panel' },
      h('h3', {}, t('hub.auto.main.notSharedUpYet')),
      h('p', { class: 'hb-note' }, t('hub.auto.main.theseOfficesAreLinkedBut')),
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
      h('td', { class: 'hb-spark-cell' }, spark(o.points, { target: o.target, label: t('hub.auto.main.months', { x: u?.name ?? t('hub.auto.main.office'), length: o.points.length }) })));
  };
  const head = h('thead', {}, h('tr', {}, [[t('hub.auto.main.office')], [t('hub.auto.main.latest'), 'num'], [t('hub.auto.main.itsTarget'), 'num'], [t('hub.auto.main.ofTarget2')], [t('hub.auto.main.sinceJune')]].map(([c, cls]) => h('th', { scope: 'col', class: cls ?? null }, c))));
  const SHOW = 8;
  return h('section', { class: 'hb-panel hb-roll' },
    h('header', { class: 'hb-roll-head' },
      h('div', {}, h('small', { class: 'hb-note' }, t('hub.auto.main.nationalObjective')), h('h3', {}, row.national.title),
        row.national.measure && h('small', { class: 'hb-note' }, t('hub.auto.main.nationalTarget', { name: row.national.measure.name, fmt: fmt(Number(row.national.measure.target), unit) }))),
      row.total != null && h('div', { class: 'hb-roll-total' },
        h('b', {}, fmt(row.total, unit)),
        h('small', {}, row.mode === 'sum' ? t('hub.auto.main.across2', { x: n(reporting.length, 'office') }) : t('hub.auto.main.averageOf', { x: n(reporting.length, 'office') })),
        row.aim != null && row.aim !== row.target && h('span', { class: 'hb-of' }, meter(row.ofAim), h('small', {}, t('hub.auto.main.ofWhatTheseOfficesAim', { ofAim: row.ofAim }))),
        row.target && h('span', { class: 'hb-of' }, meter(row.ofTarget), h('small', {}, t('hub.auto.main.ofTheNationalTarget', { ofTarget: row.ofTarget }))),
        spark(row.months, { w: 200, ht: 40, label: t('hub.auto.main.monthByMonth', { title: row.national.title, join: row.months.map((m) => fmt(m.value, unit)).join(', ') }) }))),
    !row.offices.length ? h('p', { class: 'hb-note' }, t('hub.auto.main.noOfficeHasSharedA'))
      : h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table hb-roll-table' }, head, h('tbody', {}, reporting.slice(0, SHOW).map(officeRow)))),
    reporting.length > SHOW && h('details', { class: 'hb-more' }, h('summary', {}, `${n(reporting.length - SHOW, 'more office')}`),
      h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table hb-roll-table' }, head.cloneNode(true), h('tbody', {}, reporting.slice(SHOW).map(officeRow))))),
    waiting.length > 0 && h('p', { class: 'hb-note' }, t('hub.auto.main.noValuesYetFrom', { join: waiting.map((o) => doc.units[o.unitId]?.name ?? o.unitId).join(', ') })));
}

function HubBilling() {
  const branches = new Map((net?.role === 'hub' ? net.branches : []).map((b) => [b.unitId, b]));
  const planOf = (u) => branches.get(u.id)?.plan ?? null;
  const price = (u) => DEFAULT_PLANS[planOf(u)]?.price?.monthly ?? 0;
  const bill = hubBill(doc, price, (u) => u.budget ?? null);
  const progs = Object.values(doc.costShare.programs ?? {});
  return page('billing',
    h('section', { class: 'hb-panel' },
      h('h3', {}, t('hub.auto.main.whoPays')),
      h('div', { class: 'hb-modes', role: 'radiogroup', 'aria-label': t('hub.auto.main.whoPays') }, COST_SHARE_MODES.map((m) => h('label', { class: `hb-mode${doc.costShare.mode === m.id ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'mode', value: m.id, checked: doc.costShare.mode === m.id, disabled: !canEdit, onchange: () => { doc.costShare.mode = m.id; save(t('hub.auto.main.billingChanged')); } }), m.label))),
      progs.length > 0 && h('div', { class: 'hb-progs' }, progs.map((p) => h('div', { class: 'hb-prog' }, h('strong', {}, p.name),
        h('small', {}, p.tiers?.length ? p.tiers.map((tx) => `${tx.pct}% ${tx.upTo == null ? t('hub.auto.main.aboveThat') : t('hub.auto.main.upToAYear', { money: money(tx.upTo * 100) })}`).join(' · ') : t('hub.auto.main.ofThePlan', { pct: p.pct })))))),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.eachMonth')), h('span', { class: 'hb-note' }, t('hub.auto.main.theHubPaysAMonth', { money: money(bill.total), x: n(bill.rows.length, 'office') }))),
      h('div', { class: 'hb-table-wrap' }, h('table', { class: 'hb-table' },
        h('thead', {}, h('tr', {}, [t('hub.auto.main.office'), t('hub.auto.main.level'), 'Plan', t('hub.auto.main.planPrice'), t('hub.auto.main.hubPays'), t('hub.auto.main.officePays')].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, bill.rows.sort((a, b) => levelIndex(doc, a.unit.levelId) - levelIndex(doc, b.unit.levelId) || a.unit.name.localeCompare(b.unit.name)).map((r) => h('tr', {},
          h('td', {}, r.unit.name), h('td', {}, levelOf(doc, r.unit)?.name ?? ''), h('td', {}, DEFAULT_PLANS[planOf(r.unit)]?.label ?? (net ? t('hub.auto.main.notLinked') : '…')),
          h('td', { class: 'num' }, money(r.hub + r.branch)), h('td', { class: 'num' }, `${money(r.hub)}${r.pct && r.pct < 100 ? ` (${r.pct}%)` : ''}`), h('td', { class: 'num' }, money(r.branch))))))),
      h('p', { class: 'hb-note' }, t('hub.main.customPlansZero'))));
}

/* ------------------------------------------------------------ branch side */

function Inbox() {
  const f = fed();
  const me = f.units[f.unitId];
  const path = pathOf(f, f.unitId).slice(0, -1);
  // A campaign kit is taken in Social (its drafts in the queue), so its state comes from there.
  const list = inbox(f, doc.adopted).map((x) => (x.item.kind === 'campaign' ? { ...x, state: social ? kitState(social, x.item) : x.state } : x));
  const STATE = { new: { label: t('hub.auto.main.new'), cls: 'hb-new' }, behind: { label: t('hub.auto.main.newerVersion'), cls: 'hb-behind' }, current: { label: t('hub.auto.main.upToDate'), cls: 'hb-current' } };
  return page('overview',
    h('p', { class: 'hb-where' }, icon('pin', 14), h('span', {}, h('strong', {}, me?.name ?? org.name), t('hub.auto.main.aOf', { toLowerCase: (levelOf(f, me)?.name ?? 'branch').toLowerCase(), name: f.name }), path.length ? t('hub.auto.main.under', { join: path.map((u) => u.name).reverse().join(', ') }) : '', '.')),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.fromTheHub')), h('span', { class: 'hb-note' }, t('hub.auto.main.adoptingTakesALinkedCopy'))),
      list.length ? h('ul', { class: 'hb-items' }, list.map(({ item, state }) => h('li', { class: `hb-item hb-is-${state}` },
        h('span', { class: 'hb-item-ico', 'aria-hidden': 'true' }, icon(KIND_ICON[item.kind] ?? 'link', 18)),
        h('div', { class: 'hb-item-text' }, h('strong', {}, item.title), h('small', {}, [KIND_LABEL[item.kind] ?? item.kind, t('hub.auto.main.version', { version: item.version }), t('hub.auto.main.sent', { when: when(item.at) }), state === 'behind' && t('hub.auto.main.youHaveVersion', { version: doc.adopted[item.id].version })].filter(Boolean).join(' · '))),
        chip(STATE[state].label, { cls: STATE[state].cls }),
        item.kind === 'campaign'
          ? (social && h('a', { class: `btn btn-xs ${state === 'current' ? 'btn-ghost' : 'btn-primary'}`, href: linkTo('social', '#kits') }, state === 'current' ? t('hub.auto.main.openInSocial') : t('hub.auto.main.addInSocial')))
          : state !== 'current' && canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => { doc.adopted = adopt(doc.adopted, item); save(t('hub.auto.main.versionAdopted', { title: item.title, version: item.version })); } }, state === 'new' ? t('hub.auto.main.adopt') : t('hub.auto.main.takeVersion', { version: item.version }))))) : h('p', { class: 'hb-note' }, t('hub.auto.main.theHubHasntSentAnything'))));
}

function BranchBilling() {
  const f = fed();
  const mode = COST_SHARE_MODES.find((m) => m.id === f.costShare.mode);
  const p = f.costShare.program;
  const share = f.costShare.mode === 'hub' ? t('hub.auto.main.theHubPaysForYour') : f.costShare.mode === 'shared' && p ? t('hub.main.sharePays', { name: p.name, pct: p.pct }) : t('hub.auto.main.youPayYourOwnPlan');
  return page('billing', h('section', { class: 'hb-panel' }, h('h3', {}, t('hub.auto.main.yourShare')), h('p', {}, share), h('p', { class: 'hb-note' }, t('hub.auto.main.across3', { name: f.name, x: mode?.label.toLowerCase() ?? '' }))));
}

function BranchPlan() {
  const f = fed();
  const fw = Object.values(f.published).find((i) => i.kind === 'plan-framework');
  if (!fw) return page('plan', h('p', { class: 'hb-note' }, t('hub.auto.main.theHubHasntSentA')));
  if (!plugins.has('strategy')) return page('plan', h('p', { class: 'hb-note' }, t('hub.auto.main.planIsntSwitchedOnHere')));
  const a = alignment(fw.payload, loadStrategy());
  const obj = (o) => h('li', {}, icon('target', 13), h('span', {}, o.title));
  return page('plan',
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, fw.title), h('a', { class: 'btn btn-xs btn-outline', href: linkTo('strategy') }, t('hub.auto.main.openPlan'))),
      fw.payload?.mission && h('p', { class: 'hb-note' }, fw.payload.mission),
      h('p', { class: 'hb-share-note' }, icon(shareOf(org).measures ? 'check' : 'lock', 13), shareOf(org).measures
        ? h('span', {}, `${t('hub.auto.main.theMeasuresOnYourLined')} `, h('a', { href: 'org.html#network' }, t('hub.auto.main.change')))
        : h('span', {}, `${t('hub.auto.main.yourMeasuresStayHereTo')} `, h('a', { href: 'org.html#network' }, t('hub.auto.main.organisationNetwork')), '.')),
      h('ol', { class: 'hb-align' }, a.rows.map((r) => h('li', { class: r.local.length ? '' : 'hb-gap' },
        h('div', { class: 'hb-national' }, h('small', {}, t('hub.auto.main.national')), h('strong', {}, r.national.title), r.national.measure && h('small', {}, `${r.national.measure.name}: ${r.national.measure.target} ${r.national.measure.unit}`)),
        r.local.length ? h('ul', { class: 'hb-local' }, r.local.map(obj)) : h('p', { class: 'hb-note' }, t('hub.auto.main.nothingHereLinesUpWith')))))),
    a.loose.length > 0 && h('section', { class: 'hb-panel' }, h('h3', {}, t('hub.auto.main.localPriorities')), h('p', { class: 'hb-note' }, t('hub.auto.main.yourOwnObjectivesOutsideThe')), h('ul', { class: 'hb-local' }, a.loose.map(obj))));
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
        !u.orgId && chip(t('hub.auto.main.grouping'), { cls: 'hb-muted' }),
        u.id === mine && chip(t('hub.auto.main.you'), { cls: 'hb-current' }),
        b && (b.joined ? chip(DEFAULT_PLANS[b.plan]?.label ?? b.plan, { ic: 'link' }) : chip(t('hub.auto.main.notLinkedYet'), { cls: 'hb-behind' }))),
      kids.length > 0 && h('ul', {}, kids.map(Node)));
  };
  return page('offices', h('section', { class: 'hb-panel' },
    h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.offices')), h('span', { class: 'hb-note' }, f.levels.map((l) => l.plural).join(' → '))),
    h('ul', { class: 'hb-tree' }, childrenOf(f, null).map(Node))));
}

function Brand() {
  const f = fed();
  const locked = new Set(f.brand?.locked ?? []);
  const kit = role() === 'branch' ? brandFor(f, doc.local) : f.brand?.kit ?? {};
  // The four colours people recognise; the -content and base shades follow from them.
  const colours = Object.entries(kit.colours ?? {}).filter(([k]) => ['primary', 'secondary', 'accent', 'neutral'].includes(k));
  const toggle = (id) => { doc.brand.locked = locked.has(id) ? doc.brand.locked.filter((x) => x !== id) : [...doc.brand.locked, id]; save(locked.has(id) ? t('hub.auto.main.unlockedBranchesCanChangeIt') : t('hub.auto.main.lockedItComesFromThe')); };
  return page('brand',
    h('section', { class: 'hb-panel' },
      h('h3', {}, role() === 'branch' ? t('hub.auto.main.yourBrand') : t('hub.auto.main.theBrandKit')),
      colours.length > 0 && h('div', { class: 'hb-swatches' }, colours.map(([k, v]) => h('div', { class: 'hb-swatch' }, h('span', { style: `background:${v}` }), h('small', {}, k), h('code', {}, v)))),
      kit.fonts && h('p', {}, h('strong', {}, `${t('hub.auto.main.type')} `), Array.isArray(kit.fonts) ? kit.fonts.join(', ') : String(kit.fonts)),
      kit.tone && h('p', {}, h('strong', {}, `${t('hub.auto.main.tone')} `), kit.tone)),
    h('section', { class: 'hb-panel' },
      h('header', { class: 'hb-panel-head' }, h('h3', {}, t('hub.auto.main.lockedAndLocal')), h('span', { class: 'hb-note' }, role() === 'hub' ? t('hub.auto.main.lockedPartsAlwaysComeFrom') : t('hub.main.lockedYours'))),
      h('ul', { class: 'hb-parts' }, BRAND_PARTS.map((p) => h('li', {},
        icon(locked.has(p.id) ? 'lock' : 'notePencil', 15), h('span', {}, p.label),
        role() === 'hub' && canEdit ? h('button', { class: 'btn btn-xs btn-ghost', onclick: () => toggle(p.id) }, locked.has(p.id) ? t('hub.auto.main.unlock') : t('hub.auto.main.lock'))
          : h('small', { class: 'hb-note' }, locked.has(p.id) ? t('hub.auto.main.fromTheHub') : role() === 'branch' ? t('hub.auto.main.yours') : t('hub.auto.main.local')))))));
}

function About() {
  const ref = (title, rows) => h('section', { class: 'hb-panel' }, h('h3', {}, title), h('dl', { class: 'hb-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return page('about', h('div', { class: 'hb-two' },
    ref(t('hub.auto.main.howAFederationWorks'), [
      [t('hub.auto.main.offices'), t('hub.auto.main.aNationalOfficeItsRegions')],
      [t('hub.auto.main.sentDown2'), t('hub.auto.main.theHubSendsABrand')],
      [t('hub.auto.main.sharedUp'), t('hub.auto.main.eachOfficeChoosesWhatIts')],
      [t('hub.auto.main.rollUp'), 'Offices that share their plan measures show on the hub’s roll-up, against each national objective. Counts add up; percentages are averaged.'],
      [t('hub.auto.main.groupings'), t('hub.auto.main.aLevelCanBeA')],
    ]),
    ref(t('hub.auto.main.whoPays'), COST_SHARE_MODES.map((m) => [m.id === 'hub' ? t('hub.auto.main.theHub') : m.id === 'branch' ? t('hub.auto.main.eachOffice') : t('hub.auto.main.shared'), m.label])),
    ref(t('hub.auto.main.brand'), BRAND_PARTS.map((p) => [p.label, ['logo', 'palette', 'fonts'].includes(p.id) ? t('hub.auto.main.lockedByDefault') : t('hub.auto.main.localByDefault')]))));
}

render();
