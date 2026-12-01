import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { EmptyState } from '../ui/EmptyState.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm } from '../ui/dialog.js';
import { Markdown } from '../ui/markdown.js';
import { saveDoc, canWriteDoc } from '../platform/storage.js';
import { loadOrg, loadMobilize, loadStrategy, loadLibrary } from '../platform/docs.js';
import { loadHelp } from '../platform/help.js';
import { linkTo, currentWho, enabledPlugins, PLUGINS } from '../plugins.js';
import { NODE_TYPES } from '../platform/strategy.js';
import {
  KINDS, STRENGTHS, STAGES, stageById, LOOP, STREAMS, AUDIENCES, audienceLabel, OUTPUTS, outputById, OUTPUT_STATUS, UPTAKE, SHARES, SIGNALS,
  migrateMobilize, blankObject, readiness, nextStages, moveTo, addReview, addUptake, dueReviews, signalOf, planProposals, tally, mid,
} from './model.js';
import { MOBILIZE_HELP, MOBILIZE_HELP_ID } from './help.js';
import { loadMapIndex, loadMapContent } from '../platform/maps.js';
import { stage2Tally } from './reports.js';
import { starterFor } from './starters.js';
import { PathwayPage, DeliverablesPage, ConnectionsPage, UptakePage, StoriesPage, RollupPage } from './stage2.js';
import { AcademicPage, CallPage } from './academicPage.js';
import { academicTally } from './academic.js';
import { locale, t } from '../i18n/index.js';

/**
 * Mobilize (alpha 0.5, stage 1, experimental): knowledge mobilization.
 *
 *   #objects[/<stream>]   the board: knowledge objects by where they are in the loop
 *   #object/<id>          one object: the five questions, readiness, plan links, evidence, consent, listening, reviews
 *   #loop                 the loop: reviews due, what is coming back, and proposals for the plan
 *
 * Stage 2, the planners and reports for a two-year strategy (stage2.js, reports.js):
 *   #pathway              the pathway timeline over the strategy's span, and the practice rhythm
 *   #deliverables         the deliverables portfolio: major and minor, the knowledge behind each, what it waits on
 *   #connections          the knowledge constellation, the audience × output matrix and ecosystem reach
 *   #uptake               the uptake dashboard (quarters, Kirkpatrick levels, audiences) and impact pathways
 *   #stories[/<aud>/<level>/msc]   the stories wall
 *   #rollup[/<quarter>]   the quarterly roll-up and funder pack
 *
 * Stage 5, the academic stream (academicPage.js, academic.js):
 *   #academic             calls by deadline: conferences, journals, books, symposia, grants
 *   #call/<id>            one call: dates, the abstract and its word limit, CRediT authorship, ready to send?
 *   #about[/<page>]       the quick reference, and the same pages as Help
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'mobilize', org });
const app = document.querySelector('#app');
app.classList.add('frame', 'mb-app');
let side = h('nav');
const main = h('section', { class: 'palette-main mb-main' });
app.replaceChildren(side, main);

const canEdit = canWriteDoc('mobilize');
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const me = () => (/** @type {any} */ (currentWho(org))).staffId ?? null;
let doc = loadMobilize();
const strategy = plugins.has('strategy') ? loadStrategy() : null;
const library = plugins.has('library') ? loadLibrary() : null;
const today = () => new Date().toISOString().slice(0, 10);

function save(note) {
  doc = migrateMobilize(doc);
  saveDoc('mobilize', doc);
  if (note) toast(note);
  render();
}
const put = (o, note) => { doc.objects[o.id] = { ...o, updatedAt: new Date().toISOString() }; save(note); };

const n = (count, word, _plural = null) => t(`mobilize.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const when = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const kindOf = (id) => KINDS.find((k) => k.id === id) ?? KINDS[0];
const staffName = (id) => org.staff?.[id]?.name ?? null;
const node = (id) => strategy?.nodes?.[id] ?? null;
const source = (id) => library?.items?.[id] ?? null;
const pluginName = (id) => (id === 'plandoc' ? t('mobilize.auto.main.thePlanDesigner') : PLUGINS.find((p) => p.id === id)?.name ?? id);

/** The ecosystem map reach points at (settings.mapId), when the org has the Mapper. */
let mapCache;
function reachMap() {
  if (mapCache !== undefined) return mapCache;
  mapCache = null;
  const id = doc.settings.mapId;
  try { if (id && plugins.has('mapper') && loadMapIndex().maps?.[id]) mapCache = loadMapContent(id); } catch { mapCache = null; }
  return mapCache;
}

/** What the stage 2 pages need (stage2.js). Each page writes to doc, then calls save. */
const ctx = () => ({
  doc, org, canEdit, today: today(), page, Panel, chip, n, when, staffName, form, text, area, pick, staffOptions, map: reachMap(),
  planTitle: (id) => node(id)?.title ?? t('mobilize.auto.main.planItem'), sourceTitle: (id) => source(id)?.meta?.title ?? t('mobilize.auto.main.source'), save,
});

/* ------------------------------------------------------------ routes */

const route = () => {
  const raw = location.hash.slice(1) || 'objects';
  const i = raw.indexOf('/');
  return i < 0 ? [raw, ''] : [raw.slice(0, i), decodeURIComponent(raw.slice(i + 1))];
};

function render() {
  const [view, arg] = route();
  drawSide(view, arg);
  setCrumbs([]);
  // A plain switch, so the route's word is never used as a lookup key.
  let body;
  switch (view) {
    case 'object': body = ObjectPage(arg); break;
    case 'loop': body = LoopPage(); break;
    case 'pathway': body = PathwayPage(ctx()); break;
    case 'deliverables': body = DeliverablesPage(ctx()); break;
    case 'connections': body = ConnectionsPage(ctx()); break;
    case 'uptake': body = UptakePage(ctx()); break;
    case 'stories': body = StoriesPage(ctx(), arg); break;
    case 'rollup': body = RollupPage(ctx(), arg); break;
    case 'academic': body = AcademicPage(ctx()); break;
    case 'call': body = CallPage(ctx(), arg); break;
    case 'about': body = About(arg); break;
    default: body = Board(arg);
  }
  main.replaceChildren(body);
  main.scrollTop = 0;
}
addEventListener('hashchange', render);

const TABS = [
  { id: 'objects', label: t('mobilize.main.objects'), icon: 'lightbulb' },
  { id: 'pathway', label: t('mobilize.main.pathway'), icon: 'calendar' },
  { id: 'deliverables', label: t('mobilize.main.deliverables'), icon: 'fileText' },
  { id: 'connections', label: t('mobilize.main.connections'), icon: 'connect' },
  { id: 'uptake', label: t('mobilize.main.uptake'), icon: 'chart' },
  { id: 'stories', label: t('mobilize.main.stories'), icon: 'quotes' },
  { id: 'rollup', label: t('mobilize.main.rollUp'), icon: 'notePencil' },
  { id: 'academic', label: t('mobilize.main.academic'), icon: 'graduation' },
  { id: 'loop', label: t('mobilize.main.loop'), icon: 'refresh' },
  { id: 'about', label: t('mobilize.main.about'), icon: 'help', more: true },
];
const newButton = () => canEdit && h('button', { class: 'btn btn-sm btn-primary', onclick: () => editObject(null) }, icon('plus', 15), t('mobilize.main.newKnowledgeObject'));
const page = (current, ...children) => h('div', { class: 'mb-page' }, PluginHeader('mobilize', { tabs: TABS, current, actions: current === 'objects' ? newButton() : null }), ...children);

/* ------------------------------------------------------------ side nav */

function drawSide(view, arg) {
  const tt = tally(doc, today());
  const s2 = stage2Tally(doc, today());
  const ac = academicTally(doc, today());
  const recent = Object.values(doc.objects).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 6);
  side = swapSide(side, SideNav({ label: t('mobilize.main.mobilize'), sections: [
    { title: t('mobilize.main.mobilizeExperimental'), items: [
      { label: t('mobilize.main.objects'), sub: t('mobilize.auto.main.out', { x: n(tt.objects, 'knowledge object'), out: tt.out }), icon: 'lightbulb', href: '#objects', on: view === 'objects' || (!view) },
      { label: t('mobilize.main.loop'), sub: tt.due ? t('mobilize.auto.main.due', { x: n(tt.due, 'review') }) : t('mobilize.main.nothingDue'), icon: 'refresh', href: '#loop', on: view === 'loop' },
      { label: t('mobilize.main.about'), sub: t('mobilize.main.quickReferenceAndGuides'), icon: 'help', href: '#about', on: view === 'about' },
    ] },
    { title: t('mobilize.main.twoYearStrategy'), items: [
      { label: t('mobilize.main.pathway'), sub: s2.practice ? t('mobilize.auto.main.timelineAnd', { x: n(s2.practice, 'rhythm') }) : t('mobilize.main.timelineAndPracticeRhythm'), icon: 'calendar', href: '#pathway', on: view === 'pathway' },
      { label: t('mobilize.main.deliverables'), sub: s2.deliverables ? `${n(s2.deliverables, 'deliverable')}${s2.flagged ? ` ${t('mobilize.auto.main.needALook', { flagged: s2.flagged })}` : ''}` : t('mobilize.main.noneYet'), icon: 'fileText', href: '#deliverables', on: view === 'deliverables' },
      { label: t('mobilize.main.connections'), sub: t('mobilize.main.constellationMatrixReach'), icon: 'connect', href: '#connections', on: view === 'connections' },
      { label: t('mobilize.main.uptake'), sub: t('mobilize.main.quartersLevelsImpactPathways'), icon: 'chart', href: '#uptake', on: view === 'uptake' },
      { label: t('mobilize.main.stories'), sub: n(s2.stories, 'story', 'stories'), icon: 'quotes', href: '#stories', on: view === 'stories' },
      { label: t('mobilize.main.rollUp'), sub: t('mobilize.main.quarterlyFunderPack'), icon: 'notePencil', href: '#rollup', on: view === 'rollup' },
    ] },
    { title: t('mobilize.academicPage.academicStream'), items: [
      { label: t('mobilize.main.calls'), sub: ac.open ? `${n(ac.open, 'open call')}${ac.next ? ` ${t('mobilize.auto.main.next', { toLowerCase: ac.next.when.label.toLowerCase() })}` : ''}` : t('mobilize.main.conferencesJournalsBooks'), icon: 'graduation', href: '#academic', on: view === 'academic' || view === 'call' },
    ] },
    { title: t('mobilize.main.recentlyChanged'), items: recent.length ? recent.map((o) => ({ label: o.title || t('mobilize.main.untitled'), sub: `${kindOf(o.kind).label} · ${stageById[o.stage].label}`, icon: kindOf(o.kind).icon, href: `#object/${o.id}`, on: view === 'object' && arg === o.id })) : [{ label: t('mobilize.main.noObjectsYet'), sub: t('mobilize.main.startWithOneFinding'), icon: 'info' }] },
  ] }));
  side.classList.add('mb-side');
}

/* ------------------------------------------------------------ small parts */

const chip = (text, { ic = null, cls = '', title = null } = {}) => h('span', { class: `mb-chip ${cls}`, title }, ic && icon(ic, 12), text);
const shareChip = (o) => chip(SHARES[o.consent.share].label, { ic: SHARES[o.consent.share].icon, cls: `mb-share-${o.consent.share}`, title: SHARES[o.consent.share].about });
const signalChip = (o) => { const s = signalOf(o, today()); return s ? chip(SIGNALS[s].label, { ic: SIGNALS[s].icon, cls: `mb-sig-${s}` }) : null; };
const meter = (r) => h('span', { class: 'mb-meter', title: t('mobilize.main.ofReadinessChecks', { done: r.done, n: r.checks.length }) }, r.checks.map((c) => h('i', { class: c.ok ? 'on' : '' })), h('small', {}, `${r.done}/${r.checks.length}`));

/* ------------------------------------------------------------ board */

const COLUMNS = [
  { id: 'make', label: t('mobilize.main.making'), stages: ['draft', 'revised'], about: t('mobilize.auto.main.beingShaped') },
  { id: 'ready', label: t('mobilize.main.readyToShare'), stages: ['ready'], about: t('mobilize.auto.main.checkedAndSignedOff') },
  { id: 'out', label: t('mobilize.main.outInTheWorld'), stages: ['out'], about: t('mobilize.auto.main.listeningForWhatHappens') },
  { id: 'reviewed', label: t('mobilize.main.reviewed'), stages: ['reviewed'], about: t('mobilize.auto.main.lookedBackOn') },
];

function Board(stream) {
  const all = Object.values(doc.objects);
  if (!all.length) return page('objects', firstRun());
  const list = all.filter((o) => !stream || o.stream === stream || o.stream === 'both');
  const retired = list.filter((o) => o.stage === 'retired');
  return page('objects',
    doc.settings.note && h('p', { class: 'mb-seed-note' }, icon('info', 14), doc.settings.note),
    h('div', { class: 'mb-row mb-filters' },
      h('span', { class: 'mb-note' }, t('mobilize.main.stream')),
      [{ id: '', label: t('mobilize.main.all') }, ...STREAMS.filter((s) => s.id !== 'both')].map((s) => h('a', { class: `btn btn-xs ${stream === s.id || (!stream && !s.id) ? 'btn-primary' : 'btn-ghost'}`, href: s.id ? `#objects/${s.id}` : '#objects' }, s.label)),
      h('span', { class: 'mb-note mb-push' }, t('mobilize.main.dueForThePlan', { num: n(dueReviews(doc, today()).length, 'review'), num2: n(planProposals(doc).length, 'proposal') }))),
    h('div', { class: 'mb-board' }, COLUMNS.map((c) => {
      const items = list.filter((o) => c.stages.includes(o.stage));
      return h('section', { class: `mb-col mb-col-${c.id}` },
        h('header', {}, h('strong', {}, c.label), h('span', { class: 'mb-note' }, `${items.length} · ${c.about}`)),
        items.length ? items.map(Card) : h('p', { class: 'mb-note mb-empty' }, t('mobilize.main.noneHereYet')));
    })),
    retired.length > 0 && h('details', { class: 'mb-panel' }, h('summary', {}, t('mobilize.main.retired', { n: retired.length })), h('div', { class: 'mb-retired' }, retired.map(Card))));
}

function Card(o) {
  const r = readiness(o);
  const k = kindOf(o.kind);
  return h('a', { class: `mb-card mb-kind-${o.kind}`, href: `#object/${o.id}` },
    h('header', {}, h('span', { class: 'mb-kind' }, icon(k.icon, 14), k.label), o.stream !== 'practice' && chip(o.stream === 'academic' ? t('mobilize.main.academic') : t('mobilize.auto.main.bothStreams'), { ic: 'graduation' })),
    h('strong', {}, o.title || t('mobilize.main.untitled')),
    o.message && h('p', {}, o.message),
    h('footer', {},
      ['draft', 'revised'].includes(o.stage) ? meter(r) : signalChip(o),
      shareChip(o),
      o.outputs.length > 0 && chip(n(o.outputs.length, 'output'), { ic: 'fileText' }),
      o.uptake.length > 0 && chip(String(o.uptake.length), { ic: 'chats', title: n(o.uptake.length, 'thing came back', 'things came back') }),
      staffName(o.ownerId) && h('span', { class: 'mb-note mb-push' }, staffName(o.ownerId))));
}

function firstRun() {
  return EmptyState({ icon: 'sec-mobilize', title: t('mobilize.main.startWithOneThingWorth'),
    text: t('mobilize.main.aKnowledgeObjectHoldsOne'),
    steps: [
      { title: t('mobilize.main.writeTheMessage'), text: t('mobilize.main.theFindingInOnePlain') },
      { title: t('mobilize.main.answerTheFiveQuestions'), text: t('mobilize.main.whatToWhomByWhom') },
      { title: t('mobilize.main.shareListenReview'), text: t('mobilize.main.logWhatComesBackLook') },
    ],
    actions: [newButton()] });
}

/* ------------------------------------------------------------ one object */

function ObjectPage(id) {
  const o = doc.objects[id];
  if (!o) return page('objects', EmptyState({ icon: 'warn', title: t('mobilize.main.thatKnowledgeObjectIsntHere'), text: t('mobilize.academicPage.itMayHaveBeenRemoved'), actions: [h('a', { class: 'btn btn-sm', href: '#objects' }, t('mobilize.main.allObjects'))] }));
  // The side nav already names the open object in the crumbs.
  setCrumbs([]);
  const k = kindOf(o.kind);
  const r = readiness(o);
  const strength = STRENGTHS.find((s) => s.id === o.strength);
  return page('objects',
    h('section', { class: `mb-intro mb-kind-${o.kind}` },
      h('div', { class: 'mb-row' }, h('span', { class: 'mb-kind' }, icon(k.icon, 14), k.label), chip(stageById[o.stage].label, { cls: 'mb-stage' }), chip(strength.label, { title: strength.about }), shareChip(o), signalChip(o),
        canEdit && h('button', { class: 'btn btn-xs mb-push', onclick: () => editObject(o) }, icon('pencil', 13), t('mobilize.main.edit'))),
      h('h2', {}, o.title || t('mobilize.main.untitled')),
      o.message && h('p', { class: 'mb-message' }, o.message),
      o.summary && h('p', { class: 'mb-note' }, o.summary)),
    h('div', { class: 'mb-two' },
      h('div', { class: 'mb-stack' },
        Panel(t('mobilize.main.toWhom'), t('mobilize.auto.main.whoNeedsItAndWhat'), o.audiences.length ? h('ul', { class: 'mb-list' }, o.audiences.map((a) => h('li', {},
          h('div', {}, h('strong', {}, a.who || audienceLabel(a.group)), h('span', { class: 'mb-note' }, ` · ${audienceLabel(a.group)}`), a.use && h('p', { class: 'mb-note' }, a.use)),
          remove(o, 'audiences', a.id)))) : h('p', { class: 'mb-note' }, t('mobilize.main.noAudiencesYet')),
        canEdit && h('button', { class: 'btn btn-xs', onclick: () => addAudience(o) }, icon('plus', 13), t('mobilize.main.addAnAudience'))),
        Panel(t('mobilize.auto.main.byWhom'), t('mobilize.auto.main.theMessengersEachAudienceTrusts'), o.messengers.length ? h('ul', { class: 'mb-list' }, o.messengers.map((m) => h('li', {},
          h('div', {}, h('strong', {}, m.staffId ? staffName(m.staffId) ?? m.name : m.name), m.for?.length > 0 && h('span', { class: 'mb-note' }, ` ${t('mobilize.auto.main.for', { join: m.for.map((f) => o.audiences.find((a) => a.id === f)?.who ?? '').filter(Boolean).join(', ') })}`)),
          remove(o, 'messengers', m.id)))) : h('p', { class: 'mb-note' }, t('mobilize.main.noMessengersYet')),
        canEdit && h('button', { class: 'btn btn-xs', onclick: () => addMessenger(o) }, icon('plus', 13), t('mobilize.main.addAMessenger'))),
        Panel(t('mobilize.auto.main.how'), t('mobilize.auto.main.whatIsMadeFromIt'), o.outputs.length ? h('ul', { class: 'mb-list' }, o.outputs.map((x) => OutputRow(o, x))) : h('p', { class: 'mb-note' }, t('mobilize.main.noOutputsPlannedYet')),
          canEdit && h('button', { class: 'btn btn-xs', onclick: () => addOutput(o) }, icon('plus', 13), t('mobilize.main.planAnOutput'))),
        Panel(t('mobilize.auto.main.withWhatEffect'), t('mobilize.auto.main.theChangeHopedForAnd'), h('dl', { class: 'mb-ref' },
          h('dt', {}, t('mobilize.main.hopedFor')), h('dd', {}, o.effect.hoped || '–'), h('dt', {}, t('mobilize.main.signsToWatch')), h('dd', {}, o.effect.signs || '–'))),
        Listening(o),
        Reviews(o)),
      h('div', { class: 'mb-stack' },
        Readiness(o, r),
        PlanLinks(o),
        Evidence(o),
        Consent(o))));
}

const Panel = (title, sub, ...children) => h('section', { class: 'mb-panel' }, h('header', { class: 'mb-panel-head' }, h('h3', {}, title), sub && h('span', { class: 'mb-note' }, sub)), ...children);

function remove(o, key, itemId) {
  return canEdit && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.main.remove'), title: t('mobilize.main.remove'), onclick: () => put({ ...o, [key]: o[key].filter((x) => x.id !== itemId) }) }, icon('close', 12));
}

function OutputRow(o, x) {
  const kind = outputById[x.kind];
  const href = kind?.plugin ? linkTo(kind.plugin) : null;
  return h('li', {},
    h('span', { class: 'mb-out-icon' }, icon(kind?.icon ?? 'fileText', 15)),
    h('div', {},
      h('strong', {}, x.title || kind?.label),
      h('p', { class: 'mb-note' }, kind?.label, kind?.plugin ? t('mobilize.main.madeIn') : '', kind?.plugin ? (href ? h('a', { href }, pluginName(kind.plugin)) : h('span', { title: t('mobilize.main.someoneWithThisPluginCan') }, pluginName(kind.plugin))) : '',
        x.audienceIds?.length ? ` ${t('mobilize.auto.main.for', { join: x.audienceIds.map((a) => o.audiences.find((y) => y.id === a)?.who).filter(Boolean).join(', ') })}` : '',
        x.at ? ` ${t('mobilize.auto.main.out2', { when: when(x.at) })}` : x.due ? ` ${t('mobilize.auto.main.planned', { when: when(x.due) })}` : ''),
      h('button', { class: 'btn btn-ghost btn-xs mb-draft-btn', onclick: () => draftOutput(o, x) }, icon('notePencil', 12), x.draft ? t('mobilize.main.draft') : t('mobilize.main.startADraft'))),
    canEdit ? h('select', { class: 'select select-xs', 'aria-label': t('mobilize.main.outputStatus'), onchange: (e) => put({ ...o, outputs: o.outputs.map((y) => (y.id === x.id ? { ...y, status: e.target.value } : y)) }) },
      Object.entries(OUTPUT_STATUS).map(([id, label]) => h('option', { value: id, selected: x.status === id }, label))) : chip(OUTPUT_STATUS[x.status] ?? x.status),
    remove(o, 'outputs', x.id));
}

function Readiness(o, r) {
  const moves = canEdit ? nextStages(o) : [];
  return h('section', { class: `mb-panel ${r.ready ? 'mb-ready' : ''}` },
    h('header', { class: 'mb-panel-head' }, h('h3', {}, t('mobilize.main.readyToShare2')), meter(r)),
    h('ul', { class: 'mb-checks' }, r.checks.map((c) => h('li', { class: c.ok ? 'ok' : '' }, icon(c.ok ? 'check' : 'alert', 14), h('div', {}, h('strong', {}, c.q), ' ', c.label, !c.ok && h('p', { class: 'mb-note' }, c.hint))))),
    h('div', { class: 'mb-row' },
      h('span', { class: 'mb-note' }, t('mobilize.main.stage', { label: stageById[o.stage].label })),
      moves.map((s) => h('button', { class: `btn btn-xs ${s === 'ready' || s === 'out' ? 'btn-primary' : ''}`, onclick: () => put(moveTo(o, s), `Moved to ${stageById[s].label}`) }, stageById[s].label)),
      !moves.length && o.stage === 'draft' && h('span', { class: 'mb-note' }, t('mobilize.main.finishTheChecksToMake'))));
}

function PlanLinks(o) {
  return Panel(t('mobilize.auto.main.inThePlan'), t('mobilize.auto.main.theObjectivesGoalsAndWorkplans'),
    !strategy ? h('p', { class: 'mb-note' }, t('mobilize.main.switchOnPlanToLink'))
      : o.links.plan.length ? h('ul', { class: 'mb-list' }, o.links.plan.map((pid) => {
        const nd = node(pid);
        const href = nd ? linkTo('strategy', `#${pid}`) : null;
        return h('li', {}, h('span', { class: 'mb-glyph' }, NODE_TYPES[nd?.type]?.glyph ?? '·'), h('div', {}, nd ? (href ? h('a', { href }, nd.title) : h('strong', {}, nd.title)) : h('span', { class: 'mb-note' }, t('mobilize.main.removedFromThePlan')), nd && h('p', { class: 'mb-note' }, NODE_TYPES[nd.type]?.label)));
      })) : h('p', { class: 'mb-note' }, t('mobilize.main.notLinkedToThePlan')),
    canEdit && strategy && h('button', { class: 'btn btn-xs', onclick: () => pickPlan(o) }, icon('pencil', 13), t('mobilize.main.choosePlanItems')));
}

function Evidence(o) {
  return Panel(t('mobilize.auto.main.evidence'), t('mobilize.auto.main.howStrong', { toLowerCase: STRENGTHS.find((s) => s.id === o.strength).label.toLowerCase() }),
    o.evidence.from && h('p', {}, h('strong', {}, t('mobilize.main.from')), o.evidence.from),
    o.evidence.sources.length > 0 && h('ul', { class: 'mb-list' }, o.evidence.sources.map((sid) => {
      const it = source(sid);
      const href = it ? linkTo('library', `#item/${sid}`) : null;
      return h('li', {}, icon('book', 14), h('div', {}, it ? (href ? h('a', { href }, it.meta?.title ?? sid) : it.meta?.title ?? sid) : h('span', { class: 'mb-note' }, library ? t('mobilize.main.notInTheLibraryAny') : t('mobilize.main.aLibrarySource')), it?.meta?.issued && h('span', { class: 'mb-note' }, ` · ${String(it.meta.issued).slice(0, 4)}`)));
    })),
    o.evidence.notes && h('p', { class: 'mb-note' }, o.evidence.notes),
    canEdit && library && h('button', { class: 'btn btn-xs', onclick: () => pickSources(o) }, icon('pencil', 13), t('mobilize.main.chooseSources')));
}

function Consent(o) {
  const c = o.consent;
  return Panel(t('mobilize.auto.main.consent'), t('mobilize.auto.main.whoseKnowledgeThisIsAnd'), h('dl', { class: 'mb-ref' },
    h('dt', {}, t('mobilize.main.sharing')), h('dd', {}, shareChip(o), ' ', SHARES[c.share].about),
    c.holders && [h('dt', {}, t('mobilize.main.holders')), h('dd', {}, c.holders)],
    c.terms && [h('dt', {}, t('mobilize.main.terms')), h('dd', {}, c.terms)],
    (c.ocap || c.share === 'held') && [h('dt', {}, t('mobilize.main.signOff')), h('dd', {}, c.signedOff ? t('mobilize.auto.main.holdersSignedOff', { when: when(c.signedOff) }) : h('span', { class: 'mb-warn' }, t('mobilize.main.waitingForTheHolders')))]),
  c.ocap && h('p', { class: 'mb-note' }, icon('shield', 13), t('mobilize.main.ocapTheCommunitiesOwnControl')),
  canEdit && (c.ocap || c.share === 'held') && !c.signedOff && h('button', { class: 'btn btn-xs', onclick: () => recordSignOff(o) }, icon('check', 13), t('mobilize.main.recordTheHoldersSignOff')));
}

function Listening(o) {
  const list = [...o.uptake].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return Panel(t('mobilize.model.listen'), t('mobilize.auto.main.whatCameBack'),
    list.length ? h('ul', { class: 'mb-list mb-uptake' }, list.map((u) => {
      const kind = UPTAKE.find((k) => k.id === u.kind);
      const output = o.outputs.find((x) => x.id === u.outputId);
      return h('li', {}, icon(kind?.icon ?? 'chats', 14), h('div', {}, u.n != null && h('b', {}, `${u.n.toLocaleString(locale())} `), u.text, h('p', { class: 'mb-note' }, `${kind?.label ?? ''} · ${when(u.at)}${output ? ` ${t('mobilize.stage2.from', { title: output.title })}` : ''}`)), remove(o, 'uptake', u.id));
    })) : h('p', { class: 'mb-note' }, o.stage === 'out' ? t('mobilize.main.nothingBackYetAskWhat') : t('mobilize.main.onceItIsOutLog')),
    canEdit && h('button', { class: 'btn btn-xs', onclick: () => logUptake(o) }, icon('plus', 13), t('mobilize.main.logWhatCameBack')));
}

function Reviews(o) {
  const due = o.nextReview && o.nextReview <= today();
  return Panel(t('mobilize.auto.main.reviews'), o.nextReview ? t('mobilize.auto.main.nextReview', { when: when(o.nextReview) }) : t('mobilize.auto.main.noReviewDateYet'),
    due && h('p', { class: 'mb-warn' }, icon('alert', 13), t('mobilize.main.thisReviewIsDue')),
    o.reviews.length ? h('ol', { class: 'mb-reviews' }, [...o.reviews].reverse().map((rv) => h('li', { class: rv.loop === 'double' ? 'double' : '' },
      h('p', { class: 'mb-note' }, `${when(rv.at)} · ${staffName(rv.by) ?? t('mobilize.auto.main.someone')} · ${rv.loop === 'double' ? t('mobilize.auto.main.doubleLoop') : t('mobilize.auto.main.singleLoop')}`),
      h('p', {}, h('strong', {}, t('mobilize.main.heard')), rv.heard),
      h('p', {}, h('strong', {}, t('mobilize.main.change')), rv.change),
      rv.planChange && h('p', { class: 'mb-plan-change' }, icon('strategy', 13), h('strong', {}, t('mobilize.main.proposedForThePlan')), rv.planChange)))) : h('p', { class: 'mb-note' }, t('mobilize.main.noReviewsYet')),
    canEdit && h('button', { class: `btn btn-xs ${due ? 'btn-primary' : ''}`, onclick: () => reviewNow(o) }, icon('refresh', 13), t('mobilize.main.reviewNow')));
}

/* ------------------------------------------------------------ drawers */

const field = (label, control, hint) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, label), control, hint && h('span', { class: 'label' }, hint));
const text = (value, props = {}) => h('input', { class: 'input input-sm w-full', value: value ?? '', ...props });
const area = (value, rows = 3, props = {}) => h('textarea', { class: 'textarea textarea-sm w-full', rows, ...props }, value ?? '');
const pick = (items, selected, props = {}) => h('select', { class: 'select select-sm w-full', ...props }, items.map(({ id, label }) => h('option', { value: id, selected: id === selected }, label)));
const staffOptions = () => [{ id: '', label: t('mobilize.main.noOneYet') }, ...Object.values(org.staff ?? {}).map((s) => ({ id: s.id, label: s.name }))];

/** @param {any[]} fields  @param {(v: (k: string) => any) => any} onSave  @param {{ title: string, sub?: any, saveLabel?: string, wide?: boolean }} opts */
function form(fields, onSave, { title, sub = null, saveLabel = t('mobilize.main.save'), wide = false }) {
  const els = {};
  const body = h('div', { class: 'mb-form' }, fields.map(([key, label, el, hint]) => { if (key) els[key] = el; return field(label, el, hint); }));
  const val = (k) => { const el = els[k]; return el?.type === 'checkbox' ? el.checked : el?.value?.trim() ?? ''; };
  const d = Drawer({ title, sub, body, wide, actions: [
    h('button', { class: 'btn btn-sm btn-ghost', onclick: () => d.close() }, t('mobilize.main.cancel')),
    h('button', { class: 'btn btn-sm btn-primary', onclick: () => { if (onSave(val) !== false) d.close(); } }, saveLabel),
  ] });
  return d;
}

function editObject(o) {
  const ob = o ?? blankObject({ ownerId: me() });
  form([
    ['title', t('mobilize.auto.main.title'), text(ob.title, { placeholder: t('mobilize.main.youthAreAheadOfTheir') })],
    ['kind', t('mobilize.auto.academicPage.kind'), pick(KINDS, ob.kind)],
    ['message', t('mobilize.auto.main.messageWhat'), area(ob.message, 3, { placeholder: t('mobilize.main.theFindingInOnePlain2') }), t('mobilize.auto.main.plainWordsSomeoneOutsideThe')],
    ['summary', t('mobilize.auto.main.summary'), area(ob.summary, 4)],
    ['strength', t('mobilize.auto.main.howStrongIsTheEvidence'), pick(STRENGTHS, ob.strength)],
    ['stream', t('mobilize.main.stream'), pick(STREAMS, ob.stream)],
    ['hoped', t('mobilize.auto.main.hopedForChangeWithWhat'), area(ob.effect.hoped, 2)],
    ['signs', t('mobilize.main.signsToWatch'), area(ob.effect.signs, 2), t('mobilize.auto.main.theLightestWayToNotice')],
    ['from', t('mobilize.model.whereItComesFrom'), text(ob.evidence.from, { placeholder: t('mobilize.main.aProjectASurveyA') })],
    ['notes', t('mobilize.auto.main.evidenceNotes'), area(ob.evidence.notes, 2)],
    ['share', t('mobilize.main.sharing'), pick(Object.entries(SHARES).map(([id, s]) => ({ id, label: `${s.label}: ${s.about}` })), ob.consent.share)],
    ['holders', t('mobilize.auto.main.whoseKnowledgeIsIt'), text(ob.consent.holders)],
    ['terms', t('mobilize.main.terms'), area(ob.consent.terms, 2)],
    ['ocap', t('mobilize.auto.main.communityOrIndigenousKnowledgeOcap'), h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: !!ob.consent.ocap }), t('mobilize.auto.main.needsTheHoldersSignOff')],
    ['ownerId', t('mobilize.auto.main.owner'), pick(staffOptions(), ob.ownerId ?? '')],
    ['nextReview', t('mobilize.auto.main.nextReview2'), text(ob.nextReview, { type: 'date' })],
    ['tags', t('mobilize.auto.main.tags'), text(ob.tags.join(', '), { placeholder: t('mobilize.main.educatorsAiLiteracy') })],
  ], (v) => {
    if (!v('title')) { toast(t('mobilize.main.giveItATitle')); return false; }
    const next = { ...ob, title: v('title'), kind: v('kind'), message: v('message'), summary: v('summary'), strength: v('strength'), stream: v('stream'),
      effect: { hoped: v('hoped'), signs: v('signs') }, evidence: { ...ob.evidence, from: v('from'), notes: v('notes') },
      consent: { ...ob.consent, share: v('share'), holders: v('holders'), terms: v('terms'), ocap: v('ocap') },
      ownerId: v('ownerId') || null, nextReview: v('nextReview') || null, tags: v('tags').split(',').map((tt) => tt.trim().toLowerCase()).filter(Boolean) };
    put(next, o ? 'Saved' : 'Knowledge object made');
    if (!o) location.hash = `#object/${next.id}`;
  }, { title: o ? t('mobilize.main.editKnowledgeObject') : t('mobilize.main.newKnowledgeObject'), sub: t('mobilize.main.lavissFiveQuestionsWhatTo'), wide: true });
}

function addAudience(o) {
  form([
    ['group', t('mobilize.stage2.audience'), pick(AUDIENCES, 'educators')],
    ['who', t('mobilize.auto.main.whoExactly'), text('', { placeholder: t('mobilize.main.k12TeachersAndSchool') })],
    ['use', t('mobilize.auto.main.whatWouldTheyDoWith'), area('', 2), t('mobilize.auto.main.oneActionIfYouCant')],
  ], (v) => put({ ...o, audiences: [...o.audiences, { id: mid('a'), group: v('group'), who: v('who') || audienceLabel(v('group')), use: v('use') }] }, 'Audience added'), { title: t('mobilize.main.addAnAudience'), sub: t('mobilize.main.toWhom') });
}

function addMessenger(o) {
  form([
    ['staffId', t('mobilize.auto.academicPage.someoneOnTheTeam'), pick([{ id: '', label: t('mobilize.academicPage.someoneOutsideTheTeam') }, ...Object.values(org.staff ?? {}).map((s) => ({ id: s.id, label: s.name }))], '')],
    ['name', t('mobilize.auto.main.orNameThem'), text('', { placeholder: t('mobilize.main.aTeacherFromTheCommunity') })],
    ['for', t('mobilize.auto.main.forWhichAudience'), pick([{ id: '', label: t('mobilize.main.everyAudience') }, ...o.audiences.map((a) => ({ id: a.id, label: a.who }))], '')],
  ], (v) => {
    const name = v('name') || staffName(v('staffId'));
    if (!name) { toast(t('mobilize.main.nameTheMessenger')); return false; }
    put({ ...o, messengers: [...o.messengers, { id: mid('m'), name, staffId: v('staffId') || null, for: v('for') ? [v('for')] : [] }] }, 'Messenger added');
  }, { title: t('mobilize.main.addAMessenger'), sub: t('mobilize.main.byWhomOftenNotThe') });
}

function addOutput(o) {
  form([
    ['kind', t('mobilize.auto.main.output'), pick(OUTPUTS.map((x) => ({ id: x.id, label: `${x.label}${x.plugin ? ` · ${pluginName(x.plugin)}` : ''}` })), 'brief')],
    ['title', t('mobilize.auto.main.workingTitle'), text('')],
    ['for', t('mobilize.auto.main.forWhichAudience'), pick([{ id: '', label: t('mobilize.main.everyAudience') }, ...o.audiences.map((a) => ({ id: a.id, label: a.who }))], '')],
    ['due', t('mobilize.auto.main.plannedFor'), text('', { type: 'date' }), t('mobilize.auto.main.putsItOnThePathway')],
  ], (v) => put({ ...o, outputs: [...o.outputs, { id: mid('o'), kind: v('kind'), title: v('title') || outputById[v('kind')].label, status: 'idea', audienceIds: v('for') ? [v('for')] : [], note: '', due: v('due') || null }] }, 'Output planned'),
  { title: t('mobilize.main.planAnOutput'), sub: t('mobilize.main.howEachOutputIsMade') });
}

/** The output starter: a first draft from the object, kept on the output, finished in its plugin. */
function draftOutput(o, x) {
  const kind = outputById[x.kind];
  const fresh = () => starterFor(o, x, { sourceTitle: (id) => source(id)?.meta?.title ?? null, staffName, org: org.name });
  const box = area(x.draft ?? fresh(), 18, { class: 'textarea textarea-sm w-full mb-draft', readOnly: !canEdit, 'aria-label': t('mobilize.main.draft') });
  const href = kind?.plugin ? linkTo(kind.plugin) : null;
  const d = Drawer({ title: x.title || kind?.label, sub: t('mobilize.auto.main.starter', { x: kind?.label ?? '', x2: kind?.plugin ? t('mobilize.auto.main.toFinishIn', { pluginName: pluginName(kind.plugin) }) : '' }), wide: true,
    body: h('div', { class: 'mb-form' }, h('p', { class: 'mb-note' }, t('mobilize.main.builtFromTheObjectsOwn')), box),
    actions: [
      canEdit && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { box.value = fresh(); } }, icon('refresh', 13), t('mobilize.main.startOver')),
      h('button', { class: 'btn btn-sm', onclick: () => navigator.clipboard?.writeText(box.value).then(() => toast(t('mobilize.main.copied')), () => toast(t('mobilize.academicPage.couldntCopy'))) }, icon('copy', 13), t('mobilize.academicPage.copy')),
      href && h('a', { class: 'btn btn-sm', href, target: '_blank', rel: 'noopener' }, icon('link', 13), t('mobilize.main.open', { pluginName: pluginName(kind.plugin) })),
      canEdit && h('button', { class: 'btn btn-sm btn-primary', onclick: () => { d.close(); put({ ...o, outputs: o.outputs.map((y) => (y.id === x.id ? { ...y, draft: box.value, status: y.status === 'idea' ? 'drafting' : y.status } : y)) }, 'Draft saved'); } }, t('mobilize.main.saveDraft')),
    ] });
}

function logUptake(o) {
  form([
    ['kind', t('mobilize.auto.main.whatCameBack'), pick(UPTAKE.map((u) => ({ id: u.id, label: `${u.label}: ${u.about}` })), 'story')],
    ['text', t('mobilize.auto.main.whatHappened'), area('', 3, { placeholder: t('mobilize.main.aMemberUsedTheBrief') })],
    ['n', t('mobilize.auto.main.aNumberForCounts'), text('', { type: 'number', min: '0' })],
    ['outputId', t('mobilize.auto.main.fromWhichOutput'), pick([{ id: '', label: t('mobilize.main.notOneInParticular') }, ...o.outputs.map((x) => ({ id: x.id, label: x.title }))], '')],
  ], (v) => {
    if (!v('text')) { toast(t('mobilize.main.sayWhatHappened')); return false; }
    put(addUptake(o, { kind: v('kind'), text: v('text'), n: v('n') === '' ? null : Number(v('n')), outputId: v('outputId') || null, by: me() }), 'Logged');
  }, { title: t('mobilize.main.logWhatCameBack'), sub: t('mobilize.main.listenCountsStoriesOfUse') });
}

function reviewNow(o) {
  const heardSoFar = o.uptake.length ? t('mobilize.auto.main.cameBackSinceItWent', { x: n(o.uptake.length, 'thing') }) : t('mobilize.auto.main.nothingHasComeBackYet');
  const planChange = area('', 2, { placeholder: t('mobilize.main.addAMeasureForFamilies') });
  const holder = field(t('mobilize.main.proposedChangeToThePlan'), planChange, t('mobilize.main.whoeverLooksAfterThePlan'));
  holder.hidden = true;
  const loop = pick([{ id: 'single', label: t('mobilize.main.singleLoopChangeTheNext') }, { id: 'double', label: t('mobilize.main.doubleLoopQuestionThePlan') }], 'single', { onchange: (e) => { holder.hidden = e.target.value !== 'double'; } });
  const d = form([
    ['heard', t('mobilize.auto.main.whatDidWeHear'), area('', 3), heardSoFar],
    ['change', t('mobilize.auto.main.whatDoWeChange'), area('', 3)],
    ['loop', t('mobilize.auto.main.whichLoop'), loop],
    [null, '', h('div')],
  ], (v) => {
    if (!v('heard') || !v('change')) { toast(t('mobilize.main.sayWhatYouHeardAnd')); return false; }
    put(addReview(o, { heard: v('heard'), change: v('change'), loop: v('loop'), planChange: planChange.value.trim(), by: me(), every: doc.settings.reviewEvery }), 'Review saved');
  }, { title: t('mobilize.main.review'), sub: o.title });
  d.el.querySelector('.mb-form')?.append(holder);
}

function pickPlan(o) {
  const chosen = new Set(o.links.plan);
  const nodes = Object.values(strategy.nodes).filter((x) => ['objective', 'goal', 'workplan'].includes(x.type));
  const byParent = (pid) => nodes.filter((x) => x.parentId === pid).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const row = (x, depth) => [h('label', { class: 'mb-pick', style: `--d:${depth}` }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: chosen.has(x.id), onchange: (e) => (e.target.checked ? chosen.add(x.id) : chosen.delete(x.id)) }), h('span', { class: 'mb-glyph' }, NODE_TYPES[x.type].glyph), x.title), ...byParent(x.id).flatMap((c) => row(c, depth + 1))];
  const plans = Object.values(strategy.nodes).filter((x) => x.type === 'plan');
  const body = h('div', { class: 'mb-picks' }, plans.map((p) => h('section', {}, h('h4', {}, p.title), byParent(p.id).flatMap((x) => row(x, 0)))));
  const d = Drawer({ title: t('mobilize.main.choosePlanItems'), sub: t('mobilize.main.theObjectivesGoalsAndWorkplans'), body, wide: true, actions: [
    h('button', { class: 'btn btn-sm btn-ghost', onclick: () => d.close() }, t('mobilize.main.cancel')),
    h('button', { class: 'btn btn-sm btn-primary', onclick: () => { put({ ...o, links: { ...o.links, plan: [...chosen] } }, 'Plan links saved'); d.close(); } }, t('mobilize.main.save')),
  ] });
}

function pickSources(o) {
  const chosen = new Set(o.evidence.sources);
  const items = Object.values(library.items).sort((a, b) => String(a.meta?.title ?? '').localeCompare(String(b.meta?.title ?? '')));
  const filter = text('', { placeholder: t('mobilize.main.findASource'), type: 'search' });
  const listEl = h('div', { class: 'mb-picks' });
  const draw = () => listEl.replaceChildren(...items.filter((it) => !filter.value || (it.meta?.title ?? '').toLowerCase().includes(filter.value.toLowerCase())).map((it) => h('label', { class: 'mb-pick' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: chosen.has(it.id), onchange: (e) => (e.target.checked ? chosen.add(it.id) : chosen.delete(it.id)) }), icon('book', 13), it.meta?.title ?? it.id)));
  filter.addEventListener('input', draw);
  draw();
  const d = Drawer({ title: t('mobilize.main.chooseSources'), sub: t('mobilize.main.fromTheLibrary'), body: h('div', { class: 'mb-form' }, filter, listEl), wide: true, actions: [
    h('button', { class: 'btn btn-sm btn-ghost', onclick: () => d.close() }, t('mobilize.main.cancel')),
    h('button', { class: 'btn btn-sm btn-primary', onclick: () => { put({ ...o, evidence: { ...o.evidence, sources: [...chosen] } }, 'Sources saved'); d.close(); } }, t('mobilize.main.save')),
  ] });
}

async function recordSignOff(o) {
  const ok = await uiConfirm(t('mobilize.auto.main.onlyRecordThisWhenHave', { x: o.consent.holders || t('mobilize.auto.main.theHolders') }), { title: t('mobilize.main.recordTheHoldersSignOff2'), ok: t('mobilize.main.theyHaveAgreed'), danger: false });
  if (ok) put({ ...o, consent: { ...o.consent, signedOff: today() } }, 'Sign-off recorded');
}

/* ------------------------------------------------------------ the loop */

function LoopPage() {
  const all = Object.values(doc.objects).filter((o) => o.stage !== 'retired');
  const phase = (id) => all.filter((o) => stageById[o.stage].loop === id).length;
  const counts = { make: phase('make'), share: phase('share'), listen: all.filter((o) => o.uptake.length).length, review: phase('review') };
  const due = dueReviews(doc, today());
  const proposals = planProposals(doc);
  /** @type {[string, any[]][]} */
  const bySignal = Object.keys(SIGNALS).map((s) => [s, all.filter((o) => signalOf(o, today()) === s)]);
  return page('loop',
    h('section', { class: 'mb-panel mb-loop' },
      h('header', { class: 'mb-panel-head' }, h('h3', {}, t('mobilize.main.theLoop')), h('span', { class: 'mb-note' }, t('mobilize.main.planActObserveReflectThen'))),
      h('ol', { class: 'mb-loop-steps' }, LOOP.map((l) => h('li', {}, h('span', { class: 'mb-loop-n' }, String(counts[l.id])), h('strong', {}, l.label), h('small', {}, l.step), h('p', { class: 'mb-note' }, l.about))))),
    h('div', { class: 'mb-two' },
      h('div', { class: 'mb-stack' },
        Panel(t('mobilize.auto.main.reviewsDue'), due.length ? n(due.length, 'object') : t('mobilize.main.nothingDue'),
          due.length ? h('ul', { class: 'mb-list' }, due.map((o) => h('li', {}, icon('alert', 14), h('div', {}, h('a', { href: `#object/${o.id}` }, o.title), h('p', { class: 'mb-note' }, t('mobilize.auto.main.due2', { when: when(o.nextReview), x: staffName(o.ownerId) ?? t('mobilize.auto.main.noOwner') }))), canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => reviewNow(o) }, t('mobilize.main.review'))))) : h('p', { class: 'mb-note' }, t('mobilize.main.everyObjectIsUpTo'))),
        Panel(t('mobilize.auto.main.whatIsComingBack'), t('mobilize.auto.main.objectsThatAreOutBy'),
          bySignal.map(([s, list]) => list.length > 0 && h('div', { class: 'mb-signal-group' }, chip(`${SIGNALS[s].label} · ${list.length}`, { ic: SIGNALS[s].icon, cls: `mb-sig-${s}` }), h('ul', { class: 'mb-list' }, list.map((o) => h('li', {}, h('a', { href: `#object/${o.id}` }, o.title), h('span', { class: 'mb-note' }, ` ${t('mobilize.main.back', { num: n(o.uptake.length, 'thing') })}`)))))),
          !bySignal.some(([, l]) => l.length) && h('p', { class: 'mb-note' }, t('mobilize.main.nothingIsOutYet')))),
      h('div', { class: 'mb-stack' },
        Panel(t('mobilize.auto.main.proposalsForThePlan'), t('mobilize.auto.main.doubleLoopReviewsFindingsThat'),
          proposals.length ? h('ul', { class: 'mb-list' }, proposals.map(({ object: o, review: rv }) => h('li', {}, icon('strategy', 14), h('div', {},
            h('p', {}, rv.planChange),
            h('p', { class: 'mb-note' }, t('mobilize.main.from2'), h('a', { href: `#object/${o.id}` }, o.title), ` · ${when(rv.at)}`, o.links.plan.length && strategy ? [' · ', ...(/** @type {string[]} */ (o.links.plan)).slice(0, 2).map((pid, i) => [i ? ', ' : '', linkTo('strategy', `#${pid}`) ? h('a', { href: linkTo('strategy', `#${pid}`) }, node(pid)?.title ?? t('mobilize.main.planItem')) : node(pid)?.title ?? ''])] : null))))) : h('p', { class: 'mb-note' }, t('mobilize.main.noneYetAReviewThat'))),
        Panel(t('mobilize.auto.main.howTheLoopWorks'), null, h('p', { class: 'mb-note' }, t('mobilize.main.aSingleLoopReviewChanges'))))));
}

/* ------------------------------------------------------------ about */

let helpDoc = null;
loadHelp().then(({ doc: hd }) => { helpDoc = hd.sections.find((s) => s.id === MOBILIZE_HELP_ID) ?? MOBILIZE_HELP; if (route()[0] === 'about') render(); }).catch(() => { helpDoc = MOBILIZE_HELP; });

function About(arg) {
  const section = helpDoc ?? MOBILIZE_HELP;
  const pg = section.pages.find((p) => p.id === arg) ?? null;
  setCrumbs(pg ? [{ label: pg.title }] : []);
  const ref = (title, rows) => h('section', { class: 'mb-panel' }, h('h3', {}, title), h('dl', { class: 'mb-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return page('about',
    pg ? h('article', { class: 'mb-panel mb-help' }, h('header', { class: 'mb-panel-head' }, h('h3', {}, pg.title), h('a', { class: 'btn btn-xs btn-outline', href: `help.html#${MOBILIZE_HELP_ID}/${pg.id}` }, t('mobilize.main.openInHelp'))), Markdown(pg.body), h('a', { href: '#about' }, t('mobilize.main.quickReference')))
      : h('div', { class: 'mb-two' },
        h('div', { class: 'mb-stack' },
          ref(t('mobilize.auto.main.theFiveQuestionsLavis'), [[t('mobilize.auto.main.what'), t('mobilize.auto.main.theMessageInPlainWords')], [t('mobilize.main.toWhom'), t('mobilize.auto.main.audiencesAndWhatEachWould')], [t('mobilize.auto.main.byWhom'), t('mobilize.auto.main.theMessengersEachAudienceTrusts')], [t('mobilize.auto.main.how'), t('mobilize.auto.main.theOutputsMadeInEach')], [t('mobilize.auto.main.withWhatEffect'), t('mobilize.auto.main.theChangeHopedForAnd')]]),
          ref(t('mobilize.auto.main.stages'), STAGES.map((s) => [s.label, s.about])),
          ref(t('mobilize.auto.main.kinds'), KINDS.map((k) => [k.label, k.about]))),
        h('div', { class: 'mb-stack' },
          h('section', { class: 'mb-panel' }, h('h3', {}, t('mobilize.main.guides')), h('p', { class: 'mb-note' }, t('mobilize.main.theSamePagesAreIn')),
            h('ul', { class: 'mb-guides' }, section.pages.map((p) => h('li', {}, h('a', { href: `#about/${p.id}` }, icon('book', 15), p.title))))),
          ref(t('mobilize.main.sharing'), Object.values(SHARES).map((s) => [s.label, s.about])),
          h('section', { class: 'mb-panel' }, h('h3', {}, t('mobilize.main.groundedIn')), h('p', { class: 'mb-note' }, t('mobilize.main.lavisAndColleaguesFiveQuestions'))))));
}

render();
