import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm } from '../ui/dialog.js';
import { saveDoc, canWriteDoc, isHosted, loadDoc, session } from '../platform/storage.js';
import { LICENCES, licencesFor, SUBJECTS, LEVELS as LY_LEVELS, shareCheck, copyOf, attribution } from '../learning/lyceum.js';
import { loadOrg, loadTeach, loadLearn, loadPodcasts, loadAssets, loadMaps, loadLibrary, loadStrategy, loadRhizome } from '../platform/docs.js';
import { loadAllMaps } from '../platform/maps.js';
import { linkables, openLinkPicker, manifestEntry } from './LinkPicker.js';
import { WeaveField, WeavePreview } from './WeaveField.js';
import { AiMark } from '../learning/aiMark.js';
import { mayLead } from '../ai/rulecards.js';
import { blankLearn } from '../learning/records.js';
import { AUDIENCES, MODES, audienceOf, audienceLabel, addOffer, removeOffer, offersOf, rosterFor, courseSummary, STATUS_LABEL } from '../learning/distribution.js';
import { ROLES, teamList } from '../platform/org.js';
import { enabledPlugins, linkTo, currentWho } from '../plugins.js';
import {
  BLOCK_TYPES, BLOCK_GROUPS, groupLabel, TRACK_KINDS, KINDS, blockType, trackKind, kindLabel, blankCartridge, addBlock, updateBlock, removeBlock, duplicateBlock, bulkBlocks, outlineOf,
  addTrack, updateTrack, removeTrack, moveTrack, addPace, updatePace, removePace, updateCartridge, publish, phases, dateOf, dayOf, shortDate,
  pathByWeek, weekLoad, cartridgeStats, exportCartridge, importCartridge, weekOf, weekLabel,
  ROOM, lessonSections, isAiBlock, aiBlocksOf, STREAM_TEMPLATES, applyStream, linkStream, updateStream, unlinkBlock, dissolveStream, removeStream, streamBlocks, streamToTemplate, addToStream, STREAM_TONES,
} from '../learning/cartridge.js';
import { runChecks, canPublish, LEVELS, RULES, udlBalance, issuesFor } from '../learning/checks.js';
import { TEMPLATES, createBoard, templateLabel } from '../learning/collab.js';
import { About } from '../learning/About.js';
import { Timeline, ZOOMS, HEAD_WIDTH } from './Timeline.js';
import { WHEEL } from '../ui/wheel.js';
import { Markdown } from '../ui/markdown.js';
import { MOVE_ON } from '../learning/xapi.js';
import { toCommonCartridge, fromCommonCartridge } from '../learning/commonCartridge.js';
import { zipBytes } from '../core/zip.js';
import { unzip } from '../core/unzip.js';
import { fmt, t } from '../i18n/index.js';

/**
 * Teach (eLearning stage 1, experimental): the cartridge editor. A DAW
 * turned towards a calendar: tracks of blocks on a timeline of course days.
 *
 *   #home                  every cartridge
 *   #new                   start a new one
 *   #c/<id>                the timeline, with the checks beside it
 *   #c/<id>/path           the learner's-eye outline, week by week
 *   #c/<id>/checks         every check, with why it matters
 *   #c/<id>/people         who it's shared with, and where each learner is
 *   #people                every course shared out: reached, joined, finished, overdue
 *   #blocks                the block types, what each is for
 *   #about                 quick reference and tutorials
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'teach', org });
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');
app.classList.add('frame', 'tc-app');
let side = h('nav');
const main = h('section', { class: 'palette-main tc-main' });
app.replaceChildren(side, main);

const canEdit = canWriteDoc('teach');
let doc = loadTeach();
const podcasts = plugins.has('podcasts') ? loadPodcasts() : null;
const assets = plugins.has('assets') ? loadAssets() : null;
/** Everything a block can link to, read the first time the picker opens. */
let linkCache = null;
const allLinkables = () => {
  if (linkCache) return linkCache;
  const maps = plugins.has('mapper') ? loadMaps() : null;
  linkCache = linkables({ org, assets, podcasts, maps, mapContents: maps ? loadAllMaps(maps) : {}, library: plugins.has('library') ? loadLibrary() : null, strategy: plugins.has('strategy') ? loadStrategy() : null, rhizome: plugins.has('rhizome') ? loadRhizome() : null }, plugins);
  return linkCache;
};
/** Learn's records, read-only here, for who has joined and how far they are. */
const learn = plugins.has('learn') ? loadLearn() : blankLearn();
const me = currentWho(org).staffId;
const today = new Date().toISOString().slice(0, 10);
const ZOOM_KEY = 'dashi.teach-zoom';
let zoom = (() => { try { return localStorage.getItem(ZOOM_KEY) || 'fit'; } catch { return 'fit'; } })();
let selected = null;
let drawer = null;
/** Blocks picked with Shift-click, to link into a stream. */
let picked = new Set();
const TRAY_KEY = 'dashi.teach-tray';
const trayOn = () => { try { return localStorage.getItem(TRAY_KEY) !== '0'; } catch { return true; } };
function toggleTray() { try { localStorage.setItem(TRAY_KEY, trayOn() ? '0' : '1'); } catch { /* fine */ } render(); }
const templates = () => [...STREAM_TEMPLATES, ...Object.values(doc.streamTemplates ?? {})];

const route = () => {
  const raw = location.hash.slice(1) || 'home';
  const parts = raw.split('/').map(decodeURIComponent);
  return parts;
};
const cartridges = () => Object.values(doc.cartridges ?? {}).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
const save = (note) => { saveDoc('teach', doc); if (note) toast(note); };
function setCartridge(c, note) {
  doc = { ...doc, cartridges: { ...doc.cartridges, [c.id]: c } };
  save(note);
}
/** A count with its noun, in the reader's language: n(3, 'block') → '3 blocks'. */
const n = (count, word, _plural = null) => t(`learn.count.${word.replace(/[ -](\w)/g, (_, c) => c.toUpperCase())}`, { n: count });

function render() {
  const [view, id, sub] = route();
  drawSide(view, id, sub);
  if (view === 'new') return newCartridge();
  if (view === 'lyceum' && id) return fromLyceum(id);
  let page;
  if (view === 'c' && doc.cartridges[id]) page = sub === 'path' ? PathPage(doc.cartridges[id]) : sub === 'preview' ? PreviewPage(doc.cartridges[id]) : sub === 'checks' ? ChecksPage(doc.cartridges[id]) : sub === 'people' ? LearnersPage(doc.cartridges[id]) : TimelinePage(doc.cartridges[id]);
  else if (view === 'people') page = PeoplePage();
  else if (view === 'blocks') page = BlocksPage();
  else if (view === 'records') page = RecordsPage();
  else if (view === 'about') page = h('div', { class: 'lx-wrap' }, tabs('about'), About({ arg: id, title: t('learn.main.whatTeachDoes'), rerender: render,
    intro: t('learn.main.teachIsWhereYouMake'),
    refs: [
      [t('learn.main.wordsYoullSee'), [[t('learn.main.cartridge'), t('learn.main.oneCourseWorkshopOrModule')], [t('learn.main.track'), t('learn.main.aLaneOfBlocksContent')], [t('learn.main.block'), t('learn.main.oneThingToDoA')], [t('learn.main.day0'), t('learn.main.theStartBlocksSitOn')], [t('learn.main.run'), t('learn.main.aCartridgeOnRealDates')], [t('learn.main.paceNote'), t('learn.main.whatHappensWhenForLearners')]]],
      [t('learn.main.onTheTimeline'), [[t('learn.main.dragABlock'), t('learn.main.moveItToAnotherDay')], [t('learn.main.dragItsRightEdge'), t('learn.main.makeItLonger')], [t('learn.main.clickIt'), t('learn.main.editItInTheDrawer')], [t('learn.main.arrowKeys'), t('learn.tpl.arrowKeysHelp')], [t('learn.main.loadMeter'), t('learn.main.hoursAWeekAgainstWhat')], [t('learn.main.dotOnABlock'), t('learn.main.aCheckToLookAt')]]],
    ],
    data: t('learn.main.cartridgesLiveInYourOrganisations') }));
  else page = Home();
  main.replaceChildren(page);
}

function drawSide(view, id, id2) {
  const list = cartridges();
  side = swapSide(side, SideNav({ label: t('learn.main.teach'), sections: [
    { title: t('learn.main.teachExperimental'), items: [
      { label: t('learn.main.cartridges'), sub: `${n(list.length, 'cartridge')} · ${t('learn.tpl.published', { n: list.filter((c) => c.status === 'published').length })}`, icon: 'tiles', href: '#home', on: view === 'home' },
      { label: t('learn.main.learners'), sub: `${n(Object.keys(doc.offers ?? {}).length, 'share')} · ${t('learn.tpl.whosTakingWhat')}`, icon: 'users', href: '#people', on: view === 'people' },
      { label: t('learn.main.blockTypes'), sub: t('learn.tpl.kindsOfBlock', { n: BLOCK_TYPES.length }), icon: 'listBullets', href: '#blocks', on: view === 'blocks' },
      { label: t('learn.main.learningRecords'), sub: t('learn.main.sendThemToYourOwn'), icon: 'history', href: '#records', on: view === 'records' },
      { label: t('learn.main.about'), sub: t('learn.main.quickReferenceAndTutorials'), icon: 'help', href: '#about', on: view === 'about' },
    ] },
    view === 'c' && doc.cartridges[id] && !id2 && { title: t('learn.main.tools'), items: [
      { label: t('learn.main.toolTray'), sub: trayOn() ? t('learn.main.showingClickToHide') : t('learn.main.hiddenClickToShow'), icon: 'tiles', onclick: toggleTray },
      { label: t('learn.timeline.packs'), sub: `${n(Object.keys(doc.cartridges[id].streams ?? {}).length, 'pack')} · ${t('learn.tpl.shiftClickToLink')}`, icon: 'link', onclick: () => { if (!trayOn()) toggleTray(); paletteTab = 'streams'; render(); } },
    ] },
    list.length && { title: t('learn.main.yourCartridges'), items: list.map((c) => ({ label: c.title, sub: `${kindLabel(c.kind)} · ${c.status === 'published' ? `v${c.version}` : t('learn.tpl.draft')}`, icon: 'sec-teach', href: `#c/${c.id}`, on: view === 'c' && id === c.id })) },
    { title: t('learn.main.elsewhereInDashi'), items: [
      { label: t('learn.main.learn'), sub: t('learn.main.takeACourseAsA'), icon: 'sec-learn', href: linkTo('learn', '#home') },
      { label: t('learn.main.studio'), sub: t('learn.main.makeSlideshowPodcasts'), icon: 'mic', href: linkTo('podcasts', '#studio') },
      { label: t('learn.main.lyceum'), sub: t('learn.main.openCartsFromAcrossDashi'), icon: 'sec-lyceum', href: linkTo('lyceum', '#shelf') },
    ] },
    { title: t('learn.main.comingNext'), items: [
      { label: t('learn.main.convene'), sub: t('learn.main.runACartridgeForA'), icon: 'users' },
    ] },
  ].filter(Boolean) }));
}

const tabs = (current) => PluginHeader('teach', {
  tabs: [{ id: 'home', label: t('learn.main.cartridges'), icon: 'tiles' }, { id: 'people', label: t('learn.main.learners'), icon: 'users' }, { id: 'blocks', label: t('learn.main.blockTypes'), icon: 'listBullets' }, { id: 'records', label: t('learn.main.records'), icon: 'history' }, { id: 'about', label: t('learn.main.about'), icon: 'help' }],
  current,
});

/* ------------------------------------------------------------------ home */

function Home() {
  setCrumbs([]);
  const list = cartridges();
  const input = importInput();
  return h('div', { class: 'lx-wrap' }, tabs('home'),
    h('div', { class: 'tc-toolbar' },
      h('p', { class: 'lx-note' }, t('learn.main.aCartridgeIsOneCourse')),
      h('span', { class: 'tc-grow' }),
      canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => input.click() }, icon('upload', 14), t('learn.main.import')), input,
      canEdit && h('a', { class: 'btn btn-sm btn-primary', href: '#new' }, icon('plus', 14), t('learn.main.newCartridge'))),
    list.length ? h('div', { class: 'tc-cards' }, list.map(Card)) : h('p', { class: 'lx-note' }, t('learn.main.noCartridgesYet')));
}

/**
 * Import: a Dashi .cartridge.json, or a Common Cartridge (.imscc, or a .zip of one) from Moodle,
 * Canvas, Brightspace or Blackboard (alpha 0.8, stage 4). It comes in as a draft.
 */
function importInput() {
  const input = h('input', { type: 'file', accept: '.json,application/json,.imscc,.zip,application/zip', hidden: true, onchange: async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      if (/\.(imscc|zip)$/i.test(f.name)) {
        if (f.size > 200 * 1048576) throw new Error(t('learn.main.thatPackageIsOver200'));
        const { cartridge: c, report } = fromCommonCartridge(await unzip(new Uint8Array(await f.arrayBuffer())));
        setCartridge(c, report.dashi ? t('learn.main.imported', { title: c.title }) : report.skipped.length ? t('learn.main.importedSomeLeft', { title: c.title, blocks: n(report.blocks, 'block'), left: report.skipped.length }) : t('learn.main.importedBlocks', { title: c.title, blocks: n(report.blocks, 'block') }));
        if (report.skipped.length) toast(t('learn.main.leftOut', { list: report.skipped.slice(0, 4).join('; ') + (report.skipped.length > 4 ? '…' : '') }));
        location.hash = `#c/${c.id}`;
      } else { const c = importCartridge(await f.text()); setCartridge(c, t('learn.main.imported', { title: c.title })); location.hash = `#c/${c.id}`; }
    } catch (e) { toast(e.message, 'error'); }
  } });
  return input;
}
const fileSlug = (c) => c.title.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'course';
async function exportImscc(c) {
  const bytes = await zipBytes(toCommonCartridge(c));
  const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: `${fileSlug(c)}.imscc` });
  a.click();
  URL.revokeObjectURL(a.href);
}

/** A cartridge card: a little picture of its timeline, so each looks like itself. */
function Card(c) {
  const ph = phases(c);
  const from = ph[0].from;
  const days = ph.at(-1).to - from;
  const st = cartridgeStats(c);
  const issues = runChecks(c);
  const mustFix = issues.filter((i) => i.level === 'block').length;
  const mini = h('div', { class: 'tc-mini', 'aria-hidden': 'true' },
    h('i', { class: 'tc-mini-session', style: `left:${(-from / days) * 100}%;width:${(c.span.length / days) * 100}%` }),
    c.tracks.map((tt, r) => Object.values(c.blocks).filter((b) => b.trackId === tt.id).map((b) => h('b', { style: `left:${((b.start - from) / days) * 100}%;width:${Math.max(1.2, (b.length / days) * 100)}%;top:${6 + r * 9}px;background:${tt.tone}` }))));
  return h('a', { class: 'tc-card', href: `#c/${c.id}` }, mini,
    h('div', { class: 'tc-card-body' },
      h('span', { class: `tc-status s-${c.status}` }, c.status === 'published' ? t('learn.main.publishedV', { version: c.version }) : t('learn.main.draft')),
      h('h3', {}, c.title, aiBlocksOf(c.blocks).length ? [' ', AiMark({ size: 13, count: aiBlocksOf(c.blocks).length })] : null),
      c.subtitle && h('p', { class: 'tc-sub' }, c.subtitle),
      h('p', { class: 'tc-meta' }, [kindLabel(c.kind), c.pacing === 'self' ? t('learn.main.selfPacedLower') : t('learn.main.startsOn', { date: shortDate(c.run.start), year: c.run.start.slice(0, 4) }), t('learn.main.nWeeks', { n: st.weeks }), n(st.blocks, 'block')].join(' · ')),
      c.status === 'published' && CardReach(c),
      aiBlocksOf(c.blocks).length ? h('p', { class: 'tc-ai-line' }, AiMark({ size: 12 }), ' ', t('learn.main.hasAiBlocks', { n: aiBlocksOf(c.blocks).length })) : null,
      h('p', { class: `tc-checks${mustFix ? ' bad' : ''}` }, icon(mustFix ? 'warn' : 'check', 13), mustFix ? t('learn.tpl.toFixBeforePublishing', { n: mustFix }) : issues.length ? t('learn.tpl.ideasFromChecks', { n: issues.length }) : t('learn.main.allChecksPass'))));
}

function newCartridge() {
  if (!canEdit) { location.hash = '#home'; return; }
  const c = blankCartridge({ title: t('learn.main.newCartridge'), by: me });
  setCartridge(c, t('learn.main.newCartridgeMade'));
  history.replaceState(null, '', `#c/${c.id}`);
  render();
  openSettings(c.id);
}

/* -------------------------------------------------------------- timeline */

function CartridgeBar(c, current) {
  const issues = runChecks(c);
  const ok = canPublish(issues);
  const preview = linkTo('learn', `#preview/${c.id}`);
  return h('div', { class: 'tc-bar' },
    h('div', { class: 'tc-bar-title' },
      h('h2', {}, c.title),
      h('small', {}, `${kindLabel(c.kind)} · ${c.pacing === 'self' ? t('learn.tpl.selfPacedFromStart') : t('learn.tpl.dayZeroIs', { date: c.run.start })} · ${c.status === 'published' ? t('learn.tpl.publishedVersion', { v: c.version }) : t('learn.tpl.draft')}`)),
    h('nav', { class: 'tc-seg', 'aria-label': t('learn.main.cartridgeViews') },
      [['', t('learn.main.timeline'), 'timeline'], ['preview', t('learn.main.preview'), 'eye'], ['path', t('learn.main.path'), 'listNumbers'], ['checks', issues.length ? t('learn.main.checksN', { n: issues.length }) : t('learn.main.checks'), 'checklist'], ['people', t('learn.main.learners'), 'users']].map(([s, label, ic]) =>
        h('a', { href: `#c/${c.id}${s ? `/${s}` : ''}`, class: current === s ? 'on' : '', 'aria-current': current === s ? 'page' : null }, icon(ic, 14), label))),
    h('span', { class: 'tc-grow' }),
    current === '' && h('div', { class: 'tc-seg tc-zoom', role: 'group', 'aria-label': t('learn.main.zoom') }, ZOOMS.map((z) => h('button', { type: 'button', class: zoom === z.id ? 'on' : '', 'aria-pressed': String(zoom === z.id), onclick: () => { zoom = z.id; try { localStorage.setItem(ZOOM_KEY, zoom); } catch { /* fine */ } render(); } }, z.label))),
    preview && h('a', { class: 'btn btn-sm', href: preview, title: t('learn.main.openItInLearnAs') }, icon('export', 14), t('learn.main.openInLearn')),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openSettings(c.id) }, icon('settings', 14), t('learn.main.settings')),
    canEdit && (c.status === 'published'
      ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !ok, title: ok ? t('learn.main.publishYourChangesAsA') : t('learn.main.fixTheRedChecksFirst'), onclick: () => { setCartridge(publish(c, me), t('learn.main.publishedVersion', { num: String(c.version + 1) })); render(); } }, icon('upload', 14), t('learn.main.publishChanges'))
      : h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !ok, title: ok ? t('learn.main.learnersCanTakeItOnce') : t('learn.main.fixTheRedChecksFirst'), onclick: () => { setCartridge(publish(c, me), t('learn.main.publishedLearnersCanTakeIt')); render(); } }, icon('upload', 14), t('learn.main.publish'))));
}

function TimelinePage(c) {
  setCrumbs([]);
  const issues = runChecks(c);
  const days = c.span.pre + c.span.length + c.span.post + 2 * ROOM;
  // Fit: the whole run in the window, from pre-start to post-end.
  const wide = main.clientWidth || 1100;
  const asideW = wide > 1500 ? 314 : 0;
  const fit = Math.max(8, Math.floor((wide - 60 - asideW - HEAD_WIDTH - 4) / days));
  const ppd = ZOOMS.find((z) => z.id === zoom)?.ppd ?? fit;
  const tl = Timeline({
    cartridge: c, issues, ppd, today, selected, canEdit, picked,
    onPick: (id) => { if (picked.has(id)) picked.delete(id); else picked.add(id); render(); },
    onStream: (sid) => openStream(c.id, sid),
    onAddStream: ({ tplId, start }) => dropStream(c.id, tplId, start),
    onChange: (next, id) => { selected = id; setCartridge(next); render(); },
    onOpen: (id) => { selected = id; render(); openBlock(c.id, id); },
    onAdd: ({ type, trackId, start }) => add(c.id, { type, trackId, start }),
    onPace: (pid, day) => (pid ? openPace(c.id, pid) : add(c.id, null, day)),
    onTrack: (tid, what) => {
      if (what === 'mute') { const tt = c.tracks.find((x) => x.id === tid); setCartridge(updateTrack(c, tid, { muted: !tt.muted }), tt.muted ? t('learn.tpl.trackShows', { name: tt.name }) : t('learn.tpl.trackHidden', { name: tt.name })); render(); }
      else openTrack(c.id, tid);
    },
  });
  for (const id of picked) if (!c.blocks[id]) picked.delete(id);
  const pickBar = canEdit && picked.size > 0 && h('div', { class: 'tc-pickbar', role: 'status' },
    icon('link', 14), h('span', {}, t('learn.main.picked', { num: n(picked.size, 'block') })),
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: picked.size < 2, title: picked.size < 2 ? t('learn.main.pickAtLeastTwo') : t('learn.main.theyllMoveTogether'), onclick: () => {
      const r = linkStream(doc.cartridges[c.id], [...picked]);
      picked = new Set();
      setCartridge(r.cartridge, t('learn.main.linkedIntoAPackDrag'));
      render();
      if (r.id) openStream(c.id, r.id);
    } }, t('learn.main.linkIntoAPack')),
    h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { picked = new Set(); render(); } }, t('learn.main.clear')),
    h('small', {}, t('learn.main.shiftClickBlocksToPick')));
  return h('div', { class: 'lx-wrap tc-wide' }, tabs('home'),
    CartridgeBar(c, ''),
    pickBar,
    h('div', { class: 'tc-work' },
      h('div', { class: 'tc-stage' }, tl, canEdit && trayOn() && Palette(c)),
      ChecksAside(c, issues)));
}

function add(cid, block, paceDay) {
  const c = doc.cartridges[cid];
  if (block === null) {
    const old = new Set((c.pace ?? []).map((p) => p.id));
    const next = addPace(c, paceDay);
    setCartridge(next, t('learn.main.paceNoteAdded'));
    render();
    openPace(cid, next.pace.find((p) => !old.has(p.id))?.id);
    return;
  }
  const { cartridge, id } = addBlock(c, block);
  selected = id;
  setCartridge(cartridge, t('learn.tpl.added', { what: blockType(block.type).label }));
  render();
  openBlock(cid, id);
}

/** Drop a stream template into a cartridge at a day: its blocks, linked. */
function dropStream(cid, tplId, start) {
  const tpl = templates().find((tt) => tt.id === tplId);
  if (!tpl) return;
  const r = applyStream(doc.cartridges[cid], tpl, start);
  setCartridge(r.cartridge, t('learn.tpl.templateAdded', { name: tpl.name, n: tpl.blocks.length }));
  render();
}

/** Tools for the tray. Mocked for now: each says what it will do. */
const TRAY_TOOLS = [
  { id: 'spread', label: t('learn.main.evenOutTheWeeks'), icon: 'sliders', blurb: t('learn.main.nudgeBlocksSoNoWeek') },
  { id: 'access', label: t('learn.main.accessibilityPass'), icon: 'eye', blurb: t('learn.main.walkThroughEveryBlockMissing') },
  { id: 'quizgen', label: t('learn.main.draftAQuizFromA'), icon: 'sparkle', blurb: t('learn.main.withTheAiPluginQuestions') },
  { id: 'cohort', label: t('learn.main.cloneForANewCohort'), icon: 'copy', blurb: t('learn.main.theSameCartridgeANew') },
  { id: 'import', label: t('learn.main.importACommonCartridge'), icon: 'upload', blurb: t('learn.main.bringInACourseFrom'), ready: true },
  { id: 'align', label: t('learn.main.mapToCompetencies'), icon: 'target', blurb: t('learn.main.seeWhichBlocksBuildWhich') },
];

/** The tool tray: a floating, draggable panel (the Plan designer's tool panel) with blocks, streams and tools. */
const PAL_KEY = 'dashi.teach-palette';
let paletteTab = 'blocks';
function Palette(c) {
  let pos = { x: null, y: 430, folded: false };
  try { pos = { ...pos, ...JSON.parse(localStorage.getItem(PAL_KEY) ?? '{}') }; } catch { /* fine */ }
  const keep = () => { try { localStorage.setItem(PAL_KEY, JSON.stringify(pos)); } catch { /* fine */ } };
  // Never under the plugin bar: the panel's top stays below the header, even if it was left over it.
  const minTop = () => Math.ceil((document.querySelector('#shell')?.getBoundingClientRect().bottom ?? 60) + 8);
  const panel = h('aside', { class: `tc-palette${pos.folded ? ' folded' : ''}`, 'aria-label': t('learn.main.toolTray') });
  const place = () => {
    pos.y = Math.max(minTop(), Math.min(innerHeight - 60, pos.y));
    if (pos.x != null) { pos.x = Math.max(0, Math.min(innerWidth - 120, pos.x)); panel.style.left = `${pos.x}px`; panel.style.right = 'auto'; }
    panel.style.top = `${pos.y}px`;
  };
  place();
  requestAnimationFrame(place);
  const head = h('header', { class: 'tc-pal-head' }, icon('dragHandle', 14), h('b', {}, t('learn.main.toolTray')),
    h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': pos.folded ? t('learn.main.openTheTray') : t('learn.main.foldTheTray'), onclick: () => { pos.folded = !pos.folded; panel.classList.toggle('folded', pos.folded); keep(); } }, icon(pos.folded ? 'chevronDown' : 'chevronUp', 14)),
    h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.hideTheTrayToolsIn'), title: t('learn.main.hideTheTray'), onclick: toggleTray }, icon('close', 13)));
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (ev) => { pos.x = ev.clientX - dx; pos.y = ev.clientY - dy; place(); };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); keep(); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
  });
  const todayDay = Math.max(0, Math.min(c.span.length - 1, dayOf(c.run.start, today)));
  const tabBar = h('div', { class: 'tc-pal-tabs', role: 'tablist' }, [['blocks', t('learn.main.blocks')], ['outline', t('learn.main.thisCourse')], ['streams', t('learn.timeline.packs')], ['tools', t('learn.main.tools')]].map(([id, label]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(paletteTab === id), class: paletteTab === id ? 'on' : '', onclick: () => { paletteTab = id; panel.replaceWith(Palette(c)); } }, label)));
  let body;
  if (paletteTab === 'outline') {
    body = BlockManager(c);
  } else if (paletteTab === 'streams') {
    body = h('div', { class: 'tc-pal-body' },
      h('p', { class: 'tc-pal-tip' }, t('learn.main.aPackIsBlocksLinked')),
      templates().map((tpl) => {
        const card = h('button', { type: 'button', class: 'tc-pal-stream', draggable: 'true', title: tpl.blurb,
          onclick: () => dropStream(c.id, tpl.id, todayDay) },
        h('b', {}, tpl.name, aiBlocksOf(tpl.blocks).length ? [' ', AiMark({ size: 11, count: aiBlocksOf(tpl.blocks).length })] : null, !tpl.builtIn && h('span', { class: 'tc-new' }, t('learn.main.yours'))),
        h('span', { class: 'tc-pal-seq', 'aria-hidden': 'true' }, tpl.blocks.map((b) => { const tt = blockType(b.type); return h('i', { style: `--tone:${trackKind(tt.track).tone}`, title: tt.label }, icon(tt.icon, 11)); })),
        h('small', {}, tpl.blurb || `${n(tpl.blocks.length, 'block')}`));
        card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-dashi-stream', tpl.id); e.dataTransfer.effectAllowed = 'copy'; });
        return card;
      }));
  } else if (paletteTab === 'tools') {
    body = h('div', { class: 'tc-pal-body' },
      h('p', { class: 'tc-pal-tip' }, t('learn.main.toolsForTheWholeCourse')),
      h('ul', { class: 'tc-pal-tools' }, TRAY_TOOLS.map((tt) => h('li', {}, h('button', { type: 'button', onclick: () => { if (tt.id === 'import') { const inp = importInput(); document.body.append(inp); inp.click(); setTimeout(() => inp.remove(), 60_000); } else toast(t('learn.tpl.isComing', { label: tt.label, blurb: tt.blurb })); } },
        icon(tt.icon, 14), h('span', {}, h('b', {}, tt.label), h('small', {}, tt.blurb)), tt.ready ? h('span', { class: 'tc-soon' }, t('learn.main.ready')) : h('span', { class: 'tc-soon' }, t('learn.main.soon')))))));
  } else {
    body = h('div', { class: 'tc-pal-body' },
      h('p', { class: 'tc-pal-tip' }, t('learn.main.dragOntoATrackOr')),
      BLOCK_GROUPS.map((g) => h('section', {}, h('h4', {}, groupLabel(g)),
        BLOCK_TYPES.filter((tt) => tt.group === g).map((tt) => {
          const tone = trackKind(tt.track).tone;
          const item = h('button', { type: 'button', class: `tc-pal-item${tt.preview ? ' new' : ''}`, draggable: 'true', style: `--tone:${tone}`, title: `${tt.blurb}${tt.preview ? ` ${t('learn.main.newAPreviewForNow')}` : ''}`,
            onclick: () => add(c.id, { type: tt.id, start: todayDay }) },
          icon(tt.icon, 14), h('span', {}, tt.label), tt.ai && AiMark({ size: 11 }), tt.preview && h('i', { class: 'tc-new-dot', 'aria-label': t('learn.main.newDot') }));
          item.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-dashi-block', tt.id); e.dataTransfer.effectAllowed = 'copy'; });
          return item;
        }))));
  }
  panel.append(head, tabBar, body);
  return panel;
}

/**
 * The block manager (alpha 0.8, stage 1): every block in the course, week by week, in the tool
 * tray. Tick blocks (the same picks as Shift-click on the timeline), then move them a week, choose
 * who sees them, or delete them together. Click a title to open the block. The action bar is
 * always there, greyed until something is ticked, so nothing shifts as you pick.
 */
let outlineQ = '';
function BlockManager(c) {
  const ids = () => [...picked].filter((id) => c.blocks[id]);
  const act = async (action) => {
    const list = ids();
    if (!list.length) return;
    if (action === 'remove' && !(await uiConfirm(t('learn.main.theyComeOutOfThe'), { title: t('learn.main.delete2', { n: n(list.length, 'block') }), ok: t('learn.main.delete'), danger: true }))) return;
    const notes = { earlier: t('learn.tpl.bulk.earlier'), later: t('learn.tpl.bulk.later'), teachers: t('learn.tpl.bulk.teachers'), learners: t('learn.tpl.bulk.learners'), remove: t('learn.tpl.bulk.remove') };
    setCartridge(bulkBlocks(doc.cartridges[c.id], list, action), `${n(list.length, 'block')} ${notes[action]}`);
    if (action === 'remove') picked = new Set();
    render();
  };
  const none = picked.size === 0;
  const allTeachers = ids().length > 0 && ids().every((id) => c.blocks[id].settings?.visibility === 'teachers');
  const bar = h('div', { class: 'tc-bm-bar', role: 'toolbar', 'aria-label': t('learn.main.changeTheTickedBlocks') },
    h('span', { class: 'tc-bm-count' }, none ? t('learn.main.tickBlocksToChangeThem') : t('learn.tpl.blocksTicked', { n: picked.size })),
    h('button', { type: 'button', class: 'btn btn-xs', disabled: none, title: t('learn.main.aWeekEarlier'), onclick: () => act('earlier') }, icon('chevronLeft', 12), t('learn.timeline.week')),
    h('button', { type: 'button', class: 'btn btn-xs', disabled: none, title: t('learn.main.aWeekLater'), onclick: () => act('later') }, t('learn.timeline.week'), icon('chevronRight', 12)),
    h('button', { type: 'button', class: 'btn btn-xs', disabled: none, title: allTeachers ? t('learn.timeline.showToLearners') : t('learn.main.teachersOnly'), onclick: () => act(allTeachers ? 'learners' : 'teachers') }, icon(allTeachers ? 'eye' : 'eyeOff', 12), allTeachers ? t('learn.main.show') : t('learn.main.hide')),
    h('button', { type: 'button', class: 'btn btn-xs', disabled: none, title: t('learn.main.deleteTheTickedBlocks'), onclick: () => act('remove') }, icon('trash', 12)),
    h('button', { type: 'button', class: 'btn btn-xs btn-ghost', disabled: none, title: t('learn.main.untickAll'), onclick: () => { picked = new Set(); render(); } }, t('learn.main.clear')));
  const weeks = outlineOf(c);
  const rows = [];
  const list = h('div', { class: 'tc-bm-list' }, weeks.length ? weeks.map((w) => {
    const all = w.blocks.every((b) => picked.has(b.id));
    const sec = h('div', { class: 'tc-bm-week' },
      h('h4', {}, h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: all, 'aria-label': t('learn.main.tickAllOf', { label: w.label }),
        onchange: (e) => { for (const b of w.blocks) { if (e.target.checked) picked.add(b.id); else picked.delete(b.id); } render(); } }), w.label), h('small', {}, n(w.blocks.length, 'block'))),
      w.blocks.map((b) => {
        const tt = blockType(b.type);
        const track = c.tracks.find((x) => x.id === b.trackId);
        const row = h('div', { class: `tc-bm-row${selected === b.id ? ' on' : ''}`, style: `--tone:${trackKind(tt.track).tone}`, 'data-find': `${b.title} ${tt.label}`.toLowerCase() },
          h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: picked.has(b.id), 'aria-label': t('learn.main.tick', { title: b.title }), onchange: (e) => { if (e.target.checked) picked.add(b.id); else picked.delete(b.id); render(); } }),
          icon(tt.icon, 13),
          h('button', { type: 'button', class: 'tc-bm-title', title: t('learn.main.open2', { title: b.title }), onclick: () => { selected = b.id; openBlock(c.id, b.id); } }, b.title, isAiBlock(b) ? [' ', AiMark({ size: 11 })] : null),
          h('small', {}, `${shortDate(dateOf(c.run.start, b.start))}${track ? ` · ${track.name}` : ''}`),
          b.settings?.visibility === 'teachers' ? h('span', { class: 'tc-bm-flag', title: t('learn.main.teachersOnly') }, icon('eyeOff', 11)) : h('span', { class: 'tc-bm-flag' }));
        rows.push(row);
        return row;
      }));
    return sec;
  }) : h('p', { class: 'tc-pal-tip' }, t('learn.main.noBlocksYetAddSome')));
  // Filtering hides rows in place (no redraw), so the words you type stay put.
  const filter = (q) => {
    outlineQ = q;
    const w = q.trim().toLowerCase();
    for (const r of rows) r.hidden = Boolean(w) && !r.dataset.find.includes(w);
    for (const sec of list.querySelectorAll('.tc-bm-week')) sec.hidden = [...sec.querySelectorAll('.tc-bm-row')].every((r) => r.hidden);
  };
  const find = h('input', { type: 'search', class: 'input input-xs tc-bm-find', placeholder: t('learn.main.findABlock'), 'aria-label': t('learn.main.findABlock'), value: outlineQ, oninput: (e) => filter(e.target.value) });
  const body = h('div', { class: 'tc-pal-body tc-bm' }, find, bar, list);
  if (outlineQ) filter(outlineQ);
  return body;
}

/* ------------------------------------------------------- learning records */

/**
 * Learning records (alpha 0.8, stage 3): link the org's own Learning Record Store, so what
 * learners do in Learn goes there as xAPI statements. Organization plan and up. The secret is
 * sealed on the server; only its last four show. Learners are named by their staff id, never
 * their name or email.
 */
let lrsState = null;
async function lrsCall(method, path, body) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || t('learn.main.somethingWentWrong'));
  return out;
}
function RecordsPage() {
  setCrumbs([]);
  const wrap = (...kids) => h('div', { class: 'lx-wrap' }, tabs('records'),
    h('p', { class: 'lx-note' }, t('learn.main.aLearningRecordStoreLrs')),
    ...kids, isHosted() && LtiPanel());
  if (!isHosted()) return wrap(h('p', { class: 'lx-note' }, icon('alert', 13), t('learn.main.linkingAnLrsWorksOn')));
  if (lrsState === null) {
    lrsState = { loading: true };
    lrsCall('GET', '/api/xapi/link').then((r) => { lrsState = { link: r.link }; }, (e) => { lrsState = { error: e.message }; }).finally(() => { if (location.hash.startsWith('#records')) render(); });
  }
  if (lrsState.loading) return wrap(h('p', { class: 'lx-note' }, t('learn.main.loading')));
  if (lrsState.error) return wrap(h('p', { class: 'lx-note' }, icon('alert', 13), ` ${lrsState.error}`));
  const l = lrsState.link;
  const f = { endpoint: h('input', { class: 'input input-sm', type: 'url', name: 'lrs-endpoint', value: l?.endpoint ?? '', placeholder: 'https://lrs.example.org/xapi/', disabled: !canEdit }),
    username: h('input', { class: 'input input-sm', name: 'lrs-key', value: l?.username ?? '', autocomplete: 'off', disabled: !canEdit }),
    password: h('input', { class: 'input input-sm', type: 'password', name: 'lrs-secret', value: '', autocomplete: 'new-password', placeholder: l?.hint ? t('learn.tpl.secretSaved', { hint: l.hint }) : '', disabled: !canEdit }),
    enabled: h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'lrs-on', checked: l ? l.enabled : true, disabled: !canEdit }) };
  const note = h('p', { class: 'lx-note', role: 'status' });
  const saveLink = async () => {
    try { const r = await lrsCall('PUT', '/api/xapi/link', { endpoint: f.endpoint.value, username: f.username.value, password: f.password.value || undefined, enabled: f.enabled.checked }); lrsState = { link: r.link }; toast(t('learn.main.lrsLinkSaved')); render(); }
    catch (e) { note.textContent = e.message; }
  };
  const test = async () => { note.textContent = t('learn.main.askingTheLrs'); try { const r = await lrsCall('POST', '/api/xapi/link/test'); note.textContent = r.note; } catch (e) { note.textContent = e.message; } };
  const forget = async () => {
    if (!(await uiConfirm(t('learn.main.statementsNotSentYetAre'), { title: t('learn.main.forgetThisLrsLink'), ok: t('learn.main.forgetIt'), danger: true }))) return;
    try { await lrsCall('DELETE', '/api/xapi/link'); lrsState = { link: null }; render(); } catch (e) { note.textContent = e.message; }
  };
  return wrap(
    h('section', { class: 'lx-panel' }, h('h3', {}, t('learn.main.yourLrs')),
      h('div', { class: 'lx-form' },
        field(t('learn.main.addressTheXapiEndpoint'), f.endpoint, t('learn.main.yourLrsShowsItBeside')),
        field(t('learn.main.keyUserName'), f.username),
        field(t('learn.main.secret'), f.password, t('learn.main.sealedOnTheServerOnly')),
        h('label', { class: 'lx-check' }, f.enabled, t('learn.main.sendStatements')),
        canEdit && h('div', { class: 'lx-row' },
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: saveLink }, t('learn.main.save')),
          l && h('button', { type: 'button', class: 'btn btn-sm', onclick: test }, t('learn.main.testTheLink')),
          l && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: forget }, t('learn.main.forgetIt'))),
        note)),
    l && h('section', { class: 'lx-panel' }, h('h3', {}, t('learn.main.howSendingIsGoing')),
      h('dl', { class: 'tc-lrs-stats' },
        h('div', {}, h('dt', {}, t('learn.main.sent')), h('dd', {}, String(l.sent))),
        h('div', {}, h('dt', {}, t('learn.main.waiting')), h('dd', {}, String(l.waiting))),
        h('div', {}, h('dt', {}, t('learn.main.gaveUpOn')), h('dd', {}, String(l.failed)))),
      h('p', { class: 'lx-note' }, l.lastError ? t('learn.main.lastTry', { lastError: l.lastError }) : l.lastOkAt ? t('learn.main.lastSentUtc', { what: l.lastOkAt.slice(0, 16).replace('T', ' ') }) : t('learn.main.nothingSentYetStatementsGo'))));
}

/**
 * LTI 1.3 (alpha 0.8, stage 5): Dashi as a tool inside the org's own LMS. Teach writers copy Dashi's
 * addresses into the LMS, then register the LMS here with what it shows back. Organization plan and up.
 */
let ltiState = null;
const LTI_FIELDS = [
  ['name', t('learn.main.name'), t('learn.main.yourOwnNameForIt'), 'text'],
  ['issuer', t('learn.main.platformIdIssuer'), t('learn.tpl.issuerHint'), 'url'],
  ['clientId', t('learn.main.clientId'), t('learn.main.theLmsMakesItWhen'), 'text'],
  ['deploymentIds', t('learn.main.deploymentIdS'), t('learn.main.leaveItEmptyToAccept'), 'text'],
  ['authUrl', t('learn.main.authenticationRequestAddress'), t('learn.main.moodleModLtiAuthPhp'), 'url'],
  ['tokenUrl', t('learn.main.accessTokenAddress'), t('learn.main.neededToSendGradesBack'), 'url'],
  ['jwksUrl', t('learn.main.publicKeysetAddress'), t('learn.main.moodleModLtiCertsPhp'), 'url'],
  ['siteUrl', t('learn.main.lmsWebAddress'), t('learn.main.wherePeopleOpenTheLms'), 'url'],
];
function openLtiPlatform(p = null) {
  const inputs = Object.fromEntries(LTI_FIELDS.map(([k, , , type]) => [k, h('input', { class: 'input input-sm', type, name: `lti-${k}`, autocomplete: 'off',
    value: k === 'deploymentIds' ? (p?.deploymentIds ?? []).join(', ') : p?.[k] ?? '' })]));
  const note = h('p', { class: 'lx-note', role: 'status' });
  const saveIt = async () => {
    try {
      const body = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      const r = await lrsCall('POST', '/api/lti/platforms', { ...body, id: p?.id });
      ltiState = { setup: r }; drawer?.close(); toast(p ? t('learn.main.lmsChanged') : t('learn.main.lmsRegistered')); render();
    } catch (e) { note.textContent = e.message; }
  };
  openDrawer({ title: p ? p.name : t('learn.main.registerAnLms'), sub: t('learn.main.lti13'), lead: h('span', { class: 'tc-lead', style: 'background:#3d6b8f' }, icon('link', 18)),
    actions: [h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => drawer?.close() }, t('learn.main.cancel')), h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: saveIt }, t('learn.main.save'))] });
  drawer.setBody(h('div', { class: 'lx-form' }, LTI_FIELDS.map(([k, label, help]) => field(label, inputs[k], help)), note));
}
function LtiPanel() {
  const head = [h('h3', {}, t('learn.main.yourLmsLti13')),
    h('p', { class: 'lx-note' }, t('learn.main.openDashiCoursesInsideMoodle'))];
  if (ltiState === null) {
    ltiState = { loading: true };
    lrsCall('GET', '/api/lti/setup').then((r) => { ltiState = { setup: r }; }, (e) => { ltiState = { error: e.message }; }).finally(() => { if (location.hash.startsWith('#records')) render(); });
  }
  if (ltiState.loading) return h('section', { class: 'lx-panel' }, head, h('p', { class: 'lx-note' }, t('learn.main.loading')));
  if (ltiState.error) return h('section', { class: 'lx-panel' }, head, h('p', { class: 'lx-note' }, icon('alert', 13), ` ${ltiState.error}`));
  const { tool, platforms } = ltiState.setup;
  const note = h('p', { class: 'lx-note', role: 'status' });
  const copy = async (v) => { try { await navigator.clipboard.writeText(v); toast(t('learn.main.copied')); } catch { toast(v); } };
  const urls = [[t('learn.main.toolUrlTargetLink'), tool.launchUrl], [t('learn.main.initiateLoginUrl'), tool.loginUrl], [t('learn.main.redirectionUri'), tool.launchUrl], [t('learn.main.publicKeysetUrl'), tool.jwksUrl], [t('learn.main.deepLinkingContentPicker'), tool.deepLinkUrl], [t('learn.main.domain'), tool.domain]];
  const test = async (p) => { note.textContent = t('learn.main.askingForItsKeys', { name: p.name }); try { note.textContent = (await lrsCall('POST', `/api/lti/platforms/${p.id}/test`)).note; } catch (e) { note.textContent = e.message; } };
  const forget = async (p) => {
    if (!(await uiConfirm(t('learn.main.coursesAddedFromItStop'), { title: t('learn.main.forget2', { name: p.name }), ok: t('learn.main.forgetIt'), danger: true }))) return;
    try { ltiState = { setup: await lrsCall('DELETE', `/api/lti/platforms/${p.id}`) }; render(); } catch (e) { note.textContent = e.message; }
  };
  return h('section', { class: 'lx-panel' }, head,
    h('h4', {}, t('learn.main.n1AddDashiToYour')),
    h('dl', { class: 'tc-lti-urls' }, urls.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', 'aria-label': t('learn.main.copy2', { k }), onclick: () => copy(v) }, t('learn.main.copy'))))),
    h('p', { class: 'lx-note' }, t('learn.main.turnOnDeepLinkingContent')),
    h('h4', {}, t('learn.main.n2RegisterTheLmsHere')),
    platforms.length ? h('ul', { class: 'tc-lti-list' }, platforms.map((p) => h('li', {},
      h('div', {}, h('b', {}, p.name), h('small', {}, t('learn.main.client', { issuer: p.issuer, clientId: p.clientId })),
        h('small', {}, p.lastError ? t('learn.main.lastLaunchFailed', { lastError: p.lastError }) : p.lastLaunchAt ? t('learn.main.lastLaunch', { when: p.lastLaunchAt.slice(0, 16).replace('T', ' '), n: p.learners }) : t('learn.main.noLaunchesYet'))),
      h('div', { class: 'lx-row' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => test(p) }, t('learn.main.test')),
        canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openLtiPlatform(p) }, t('learn.main.change')),
        canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => forget(p) }, t('learn.main.forget')))))) : h('p', { class: 'lx-note' }, t('learn.main.noLmsRegisteredYet')),
    canEdit && h('div', { class: 'lx-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => openLtiPlatform() }, icon('plus', 14), t('learn.main.registerAnLms'))),
    note,
    h('p', { class: 'lx-note' }, t('learn.main.thenInTheLmsAdd')));
}

/** A stream's drawer: name and colour, its blocks, save as a template, unlink. */
function openStream(cid, sid) {
  const draw = () => {
    const c = doc.cartridges[cid];
    const st = c?.streams?.[sid];
    if (!st) { drawer?.close(); return h('div'); }
    const bs = streamBlocks(c, sid);
    const set = (patch, note) => { setCartridge(updateStream(doc.cartridges[cid], sid, patch), note); render(); drawer?.setBody(draw()); };
    const nearby = Object.values(c.blocks).filter((b) => !b.streamId).sort((a, b) => a.start - b.start);
    const ai = bs.filter(isAiBlock).length;
    return h('div', { class: 'lx-form' },
      ai ? h('p', { class: 'tc-ai-line' }, AiMark({ size: 13 }), ' ', t('learn.main.packHasAi', { n: ai })) : null,
      field(t('learn.main.name'), text(st.name, (v) => set({ name: v || 'Pack' }))),
      field(t('learn.main.colour'), h('div', { class: 'tc-swatches' }, STREAM_TONES.map((tone) => h('button', { type: 'button', class: `tc-swatch${tone === st.tone ? ' on' : ''}`, style: `background:${tone}`, 'aria-label': t('learn.main.useThisColour'), 'aria-pressed': String(tone === st.tone), disabled: !canEdit, onclick: () => set({ tone }) })))),
      h('section', { class: 'lx-field' }, h('span', {}, t('learn.main.blocksInIt', { n: bs.length })),
        h('ol', { class: 'tc-stream-list' }, bs.map((b) => {
          const tt = blockType(b.type);
          const tr = c.tracks.find((x) => x.id === b.trackId);
          return h('li', { style: `--tone:${tr?.tone ?? '#999'}` },
            h('span', { class: 'tc-stream-ic' }, icon(tt.icon, 13)),
            h('button', { type: 'button', class: 'tc-linkish', onclick: () => openBlock(cid, b.id) }, h('b', {}, b.title, isAiBlock(b) ? [' ', AiMark({ size: 11 })] : null), h('small', {}, `${tt.label} · ${shortDate(dateOf(c.run.start, b.start))} · ${tr?.name ?? ''}`)),
            canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: t('learn.main.takeItOutOfThe'), onclick: () => { setCartridge(unlinkBlock(doc.cartridges[cid], b.id), t('learn.main.unlinked')); render(); drawer?.setBody(draw()); } }, icon('close', 12), t('learn.main.unlink')));
        })),
        canEdit && nearby.length > 0 && h('div', { class: 'lx-row' }, field(t('learn.main.addABlock'), h('select', { class: 'select select-sm', onchange: (e) => { if (e.target.value) { setCartridge(addToStream(doc.cartridges[cid], sid, e.target.value), t('learn.main.addedToThePack')); render(); drawer?.setBody(draw()); } } },
          h('option', { value: '' }, t('learn.main.pickABlock')), nearby.map((b) => h('option', { value: b.id }, `${b.title} (${shortDate(dateOf(c.run.start, b.start))})`)))))),
      h('p', { class: 'lx-note' }, t('learn.main.dragAnyBlockInA')),
      canEdit && h('div', { class: 'lx-row' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => {
          const tpl = streamToTemplate(doc.cartridges[cid], sid);
          doc = { ...doc, streamTemplates: { ...(doc.streamTemplates ?? {}), [tpl.id]: tpl } };
          save(t('learn.main.savedFindItUnderPacks', { name: tpl.name }));
          render();
        } }, icon('download', 14), t('learn.main.saveAsATemplate')),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { setCartridge(dissolveStream(doc.cartridges[cid], sid), t('learn.main.unlinkedTheBlocksStay')); drawer?.close(); render(); } }, icon('link', 14), t('learn.main.unlinkAll')),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: async () => { if (await uiConfirm(t('learn.main.removeAndItsBlocks', { name: st.name, n: bs.length }), { ok: t('learn.main.remove'), danger: true })) { setCartridge(removeStream(doc.cartridges[cid], sid), t('learn.main.packRemoved')); drawer?.close(); render(); } } }, icon('trash', 14), t('learn.main.removeWithItsBlocks'))));
  };
  const st = doc.cartridges[cid]?.streams?.[sid];
  if (!st) return;
  openDrawer({ title: st.name, sub: t('learn.main.aPackOfLinkedBlocks'), lead: h('span', { class: 'tc-lead', style: `background:${st.tone}` }, icon('link', 18)), actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => drawer?.close() }, t('learn.linkPicker.done'))] });
  drawer.setBody(draw());
}

/* Esc clears picked blocks. */
addEventListener('keydown', (e) => { if (e.key === 'Escape' && picked.size && !document.querySelector('dialog[open]')) { picked = new Set(); render(); } });

function ChecksAside(c, issues) {
  const counts = Object.fromEntries(LEVELS.map((l) => [l.id, issues.filter((i) => i.level === l.id).length]));
  const udl = udlBalance(c);
  const max = Math.max(1, udl.engage, udl.represent, udl.express);
  return h('aside', { class: 'tc-aside', 'aria-label': t('learn.main.checks') },
    h('section', { class: 'lx-panel' },
      h('h3', {}, icon('checklist', 15), t('learn.main.checks')),
      h('div', { class: 'tc-counts' }, LEVELS.map((l) => h('span', { class: `l-${l.id}` }, h('b', {}, counts[l.id]), l.id === 'block' ? t('learn.main.toFix') : l.id === 'warn' ? t('learn.tpl.worthFixing') : t('learn.tpl.ideas')))),
      issues.length ? h('ul', { class: 'tc-issues' }, issues.slice(0, 8).map(Issue(c))) : h('p', { class: 'lx-note' }, t('learn.main.everythingChecksOut')),
      issues.length > 8 && h('a', { class: 'lx-more', href: `#c/${c.id}/checks` }, t('learn.main.allChecks', { n: issues.length }))),
    h('section', { class: 'lx-panel' },
      h('h3', {}, icon('target', 15), t('learn.main.udlBalance')),
      h('p', { class: 'lx-note' }, t('learn.main.blocksServingEachPrincipleOf')),
      h('div', { class: 'tc-udl' }, [['engage', t('learn.main.engagement'), t('learn.tpl.udlWhy')], ['represent', t('learn.main.representation'), t('learn.tpl.udlWhat')], ['express', t('learn.main.actionAndExpression'), t('learn.tpl.udlHow')]].map(([k, label, sub]) =>
        h('div', {}, h('span', {}, h('b', {}, label), h('small', {}, sub)), h('i', { style: `--w:${(udl[k] / max) * 100}%` }), h('em', {}, udl[k]))))));
}
const Issue = (c) => (i) => h('li', { class: `l-${i.level}` },
  h('i', { class: `tc-lvl l-${i.level}`, 'aria-label': LEVELS.find((l) => l.id === i.level).label }),
  i.blockId ? h('a', { href: `#c/${c.id}`, onclick: (e) => { e.preventDefault(); selected = i.blockId; if (route()[2]) { pendingOpen = [c.id, i.blockId]; location.hash = `#c/${c.id}`; } else { render(); openBlock(c.id, i.blockId); } } }, i.title) : h('span', {}, i.title));

/* ------------------------------------------------------------ path, checks */

/* The path as a mixing desk: each week is a channel strip, with a master strip at the end. */
const WAYS = [['text', t('learn.main.read')], ['audio', t('learn.main.listen')], ['visual', t('learn.main.watch')], ['live', t('learn.main.live')], ['hands-on', t('learn.tpl.do')]];
const PRES = [['teaching', 'T', t('learn.main.teaching')], ['social', 'S', t('learn.main.social')], ['reflective', 'R', t('learn.main.reflective')]];
const ALT_WAY = { transcript: 'text', captions: 'text', reading: 'text', audio: 'audio' };
const hrs = (min) => `${Math.round(min / 6) / 10} h`;

function weekProfile(c, blocks, issues) {
  const muted = new Set(c.tracks.filter((tt) => tt.muted).map((tt) => tt.id));
  const live = blocks.filter((b) => !muted.has(b.trackId));
  const ways = new Set(live.flatMap((b) => [...blockType(b.type).modes, ...(b.alts ?? []).map((a) => ALT_WAY[a])]).filter(Boolean));
  const pres = new Set(live.flatMap((b) => blockType(b.type).presence));
  const ids = new Set(blocks.map((b) => b.id));
  return {
    minutes: live.reduce((k, b) => k + (Number(b.minutes) || 0), 0),
    ways, pres,
    required: live.filter((b) => b.required !== false).length,
    optional: live.filter((b) => b.required === false).length,
    assessed: live.filter((b) => blockType(b.type).assessed).length,
    issues: issues.filter((i) => ids.has(i.blockId)),
  };
}

function Meter(minutes, promise, tall = false) {
  const r = promise ? minutes / promise : 0;
  const state = r > 1.5 ? 'over' : r > 1.15 ? 'high' : r === 0 ? 'none' : 'ok';
  const segs = 12;
  const lit = Math.min(segs, Math.round((r / 1.5) * segs));
  return h('div', { class: `tc-meter ${state}${tall ? ' tall' : ''}`, title: t('learn.main.ofPromised', { hrs: hrs(minutes), hrs2: hrs(promise) }) },
    h('div', { class: 'tc-meter-col' }, Array.from({ length: segs }, (_, i) => h('i', { class: i < lit ? (i >= segs * (1.15 / 1.5) ? 'on hot' : 'on') : '' })).reverse(),
      h('span', { class: 'tc-meter-line', style: `bottom:${(1 / 1.5) * 100}%` })),
    h('b', {}, hrs(minutes)), h('small', {}, t('learn.main.of', { hrs: hrs(promise) })));
}

const Leds = (title, list, on, short = false) => h('div', { class: 'tc-leds' }, h('small', {}, title),
  h('div', {}, list.map(([id, a, b]) => h('span', { class: on.has(id) ? 'on' : '', title: b ?? a }, short ? a : a))));

/**
 * Preview, inside Teach (d, 2026-11-27): the course as learners will read it, week by week, with
 * every block as it appears in Learn. Click a block to edit it in the tray beside; the page
 * redraws as you type, so it works like editing the course in place.
 */
let previewWeek = null;
function PreviewPage(c) {
  setCrumbs([{ label: t('learn.main.preview') }]);
  const weeks = pathByWeek(c);
  if (!weeks.some((w) => w.week === previewWeek)) previewWeek = weeks.find((w) => w.week >= 1)?.week ?? weeks[0]?.week ?? null;
  const w = weeks.find((x) => x.week === previewWeek);
  const hidden = Object.values(c.blocks).length - weeks.reduce((k, x) => k + x.blocks.length, 0);
  return h('div', { class: 'lx-wrap' }, tabs('home'), CartridgeBar(c, 'preview'),
    h('div', { class: 'tc-pvpage' },
      h('nav', { class: 'tc-pv-weeks', 'aria-label': t('learn.main.weeks') },
        h('p', { class: 'lx-note' }, t('learn.main.whatLearnersSeeWeekBy')),
        weeks.map((x) => h('button', { type: 'button', class: x.week === previewWeek ? 'on' : '', 'aria-current': x.week === previewWeek ? 'true' : null, onclick: () => { previewWeek = x.week; render(); } },
          h('b', {}, x.label), h('small', {}, `${n(x.blocks.length, 'block')} · ${shortDate(dateOf(c.run.start, x.from))}`))),
        hidden > 0 && h('p', { class: 'lx-note' }, icon('eyeOff', 13), ` ${t('learn.main.forTeachersOnlyOrOn', { num: n(hidden, 'block') })}`)),
      h('div', { class: 'tc-pv-stage' },
        w ? [h('header', { class: 'tc-pv-weekhead' }, h('h3', {}, w.label), h('small', {}, `${shortDate(dateOf(c.run.start, w.from))} – ${shortDate(dateOf(c.run.start, w.to - 1))}`)),
          w.blocks.map((b) => h('div', { class: `tc-pv-live${selected === b.id ? ' on' : ''}`, role: 'button', tabindex: 0, title: canEdit ? t('learn.main.clickToEdit') : b.title,
            onclick: () => { selected = b.id; render(); openBlock(c.id, b.id); },
            onkeydown: (e) => { if (e.key === 'Enter') { selected = b.id; render(); openBlock(c.id, b.id); } } },
            canEdit && h('span', { class: 'tc-pv-edit' }, icon('pencil', 12), t('learn.main.edit')),
            LearnerPreview(c, b)))]
          : h('p', { class: 'empty' }, t('learn.main.noBlocksYetAddSome2')))));
}

function PathPage(c) {
  setCrumbs([{ label: t('learn.main.path') }]);
  const issues = runChecks(c);
  const weeks = pathByWeek(c, { teacher: true });
  const promise = (Number(c.hoursPerWeek) || 3) * 60;
  const muted = new Set(c.tracks.filter((tt) => tt.muted).map((tt) => tt.id));
  const all = weekProfile(c, Object.values(c.blocks), issues);
  const inSession = weeks.filter((w) => w.week >= 1);
  const strip = (w) => {
    const p = weekProfile(c, w.blocks, issues);
    const weekIssues = issues.filter((i) => i.week === w.week).concat(p.issues);
    const worst = weekIssues.some((i) => i.level === 'block') ? 'block' : weekIssues.some((i) => i.level === 'warn') ? 'warn' : weekIssues.length ? 'hint' : 'ok';
    return h('section', { class: `tc-strip${w.week === 0 ? ' pre' : ''}` },
      h('header', {}, h('b', {}, w.label), h('small', {}, `${shortDate(dateOf(c.run.start, w.from))} – ${shortDate(dateOf(c.run.start, w.to - 1))}`)),
      h('div', { class: 'tc-strip-body' },
        Meter(p.minutes, w.week === 0 ? promise / 2 : promise),
        h('div', { class: 'tc-strip-side' },
          Leds(t('learn.main.waysIn'), WAYS, p.ways),
          Leds(t('learn.checks.presence'), PRES, p.pres, true),
          h('dl', { class: 'tc-strip-counts' },
            h('div', {}, h('dt', {}, t('learn.main.blocks')), h('dd', {}, w.blocks.length)),
            h('div', {}, h('dt', {}, t('learn.main.required')), h('dd', {}, p.required)),
            h('div', {}, h('dt', {}, t('learn.main.assessed')), h('dd', {}, p.assessed))))),
      h('a', { class: `tc-strip-check l-${worst}`, href: `#c/${c.id}/checks` }, worst === 'ok' ? icon('check', 13) : h('i', { class: `tc-lvl l-${worst}` }), worst === 'ok' ? t('learn.main.allClear') : t('learn.tpl.toLookAt', { n: weekIssues.length })),
      h('ol', { class: 'tc-strip-blocks' }, w.blocks.map((b) => {
        const tt = c.tracks.find((x) => x.id === b.trackId);
        const st = b.stream && c.streams?.[b.stream];
        const bad = issuesFor(issues, b.id);
        return h('li', { class: muted.has(b.trackId) ? 'muted' : '', style: `--tone:${tt?.tone ?? '#999'}` },
          h('button', { type: 'button', onclick: () => openBlock(c.id, b.id), title: `${blockType(b.type).label} · ${shortDate(dateOf(c.run.start, b.start))}${b.minutes ? ` · ${t('learn.tpl.min', { n: b.minutes })}` : ''}${b.required === false ? ` · ${t('learn.tpl.optional')}` : ''}` },
            icon(blockType(b.type).icon, 13), h('span', {}, b.title),
            st && h('i', { class: 'tc-sdot', style: `background:${st.tone}`, title: st.name }),
            bad.length ? h('i', { class: `tc-lvl l-${bad[0].level}` }) : null,
            h('small', {}, `${shortDate(dateOf(c.run.start, b.start))}${b.minutes ? ` · ${b.minutes}m` : ''}${b.required === false ? ` · ${t('learn.tpl.optShort')}` : ''}`)));
      })));
  };
  const avg = inSession.length ? inSession.reduce((k, w) => k + weekProfile(c, w.blocks, issues).minutes, 0) / inSession.length : 0;
  const master = h('section', { class: 'tc-strip master' },
    h('header', {}, h('b', {}, t('learn.main.wholeCourse')), h('small', {}, t('learn.main.weeksInSession', { n: inSession.length }))),
    h('div', { class: 'tc-strip-body' },
      Meter(avg, promise, true),
      h('div', { class: 'tc-strip-side' },
        Leds(t('learn.main.waysIn'), WAYS, all.ways),
        Leds(t('learn.checks.presence'), PRES, all.pres, true),
        h('dl', { class: 'tc-strip-counts' },
          h('div', {}, h('dt', {}, t('learn.main.blocks')), h('dd', {}, Object.keys(c.blocks).length)),
          h('div', {}, h('dt', {}, t('learn.main.total')), h('dd', {}, hrs(all.minutes))),
          h('div', {}, h('dt', {}, t('learn.main.assessed')), h('dd', {}, all.assessed)),
          h('div', {}, h('dt', {}, t('learn.timeline.packs')), h('dd', {}, Object.keys(c.streams ?? {}).length))))),
    h('p', { class: 'tc-strip-note' }, t('learn.main.theMeterShowsAnAverage')));
  return h('div', { class: 'lx-wrap' }, tabs('home'), CartridgeBar(c, 'path'),
    h('p', { class: 'lx-note' }, t('learn.main.theCourseAsALearner')),
    h('div', { class: 'tc-mixer' }, h('div', { class: 'tc-mixer-strips' }, weeks.map(strip)), master));
}

/* Checks: a full report, rule by rule, whether or not anything is wrong. */
const PASS = {
  alt: (n) => t('learn.main.passAlt', { n: n.images }),
  transcript: (n) => t('learn.main.passTranscript', { n: n.media }),
  contrast: (n) => t('learn.main.textOnAllTrackColours', { tracks: n.tracks }),
  reading: () => t('learn.main.everyBlockWithWordsReads'),
  timing: () => t('learn.main.noTimedQuizOrExam'),
  load: (n) => t('learn.main.everyWeekStaysWithinThe', { hours: n.hours }),
  udl: () => t('learn.main.eachWeekOffersContentMore'),
  presence: () => t('learn.main.eachWeekInSessionHas'),
  feedback: (n) => t('learn.main.passFeedback', { n: n.assessed }),
  dates: () => t('learn.main.nothingIsDueInThe'),
  ref: () => t('learn.main.everyContentBlockHasIts'),
};

function ChecksPage(c) {
  setCrumbs([{ label: t('learn.main.checks') }]);
  const issues = runChecks(c);
  const blocks = Object.values(c.blocks);
  const n = {
    images: blocks.reduce((k, b) => k + (b.settings?.images ?? []).filter((i) => i?.src).length, 0),
    media: blocks.filter((b) => blockType(b.type).media).length,
    tracks: c.tracks.length, hours: c.hoursPerWeek || 3,
    assessed: blocks.filter((b) => blockType(b.type).assessed && b.type !== 'milestone').length,
  };
  const count = (lvl) => issues.filter((i) => i.level === lvl).length;
  const passed = RULES.filter((r) => !issues.some((i) => i.rule === r.id)).length;
  const state = count('block') ? 'bad' : count('warn') ? 'good' : 'great';
  const sevOf = (r) => { const l = issues.filter((i) => i.rule === r.id); return l.some((i) => i.level === 'block') ? 0 : l.some((i) => i.level === 'warn') ? 1 : l.length ? 2 : 3; };
  const rules = [...RULES].sort((a, b) => sevOf(a) - sevOf(b));
  const weeks = weekLoad(c).filter((w) => w.minutes || w.week);
  const promise = (Number(c.hoursPerWeek) || 3) * 60;
  const maxMin = Math.max(promise * 1.5, ...weeks.map((w) => w.minutes));
  const path = pathByWeek(c).filter((w) => w.week >= 1);
  const udl = udlBalance(c);
  const udlMax = Math.max(1, udl.engage, udl.represent, udl.express);
  const head = h('section', { class: `tc-report-head ${state}` },
    h('div', { class: 'tc-report-badge' }, icon(state === 'bad' ? 'warn' : 'check', 26)),
    h('div', {},
      h('h2', {}, state === 'great' ? t('learn.main.readyToPublishAndNothing') : state === 'good' ? t('learn.main.readyToPublishWithA') : t('learn.tpl.toFixBeforePublishing', { n: count('block') })),
      h('p', {}, t('learn.main.checksRanOverBlocksTracks', { n: RULES.length, n2: blocks.length, n3: c.tracks.length, n4: path.length, passed, n5: RULES.length }))),
    h('dl', { class: 'tc-report-stats' },
      h('div', { class: 'l-block' }, h('dt', {}, t('learn.main.toFix2')), h('dd', {}, count('block'))),
      h('div', { class: 'l-warn' }, h('dt', {}, t('learn.main.worthFixing')), h('dd', {}, count('warn'))),
      h('div', { class: 'l-hint' }, h('dt', {}, t('learn.main.ideas')), h('dd', {}, count('hint'))),
      h('div', { class: 'l-ok' }, h('dt', {}, t('learn.main.passing')), h('dd', {}, passed))));
  const list = h('ol', { class: 'tc-rulelist' }, rules.map((r) => {
    const mine = issues.filter((i) => i.rule === r.id);
    const lvl = mine[0]?.level;
    return h('li', { class: mine.length ? `l-${lvl}` : 'pass' },
      h('details', { open: !!mine.length && lvl !== 'hint' },
        h('summary', {},
          mine.length ? h('i', { class: `tc-lvl l-${lvl}` }) : h('span', { class: 'tc-pass' }, icon('check', 12)),
          h('b', {}, r.label),
          h('span', { class: 'tc-rule-sum' }, mine.length ? t(`learn.tpl.ruleSum.${lvl === 'block' ? 'fix' : lvl === 'warn' ? 'worth' : 'idea'}`, { n: mine.length }) : t('learn.main.passes'))),
        h('div', { class: 'tc-rule-body' },
          !mine.length && h('p', { class: 'tc-rule-pass' }, PASS[r.id]?.(n) ?? t('learn.main.passes2')),
          h('p', { class: 'tc-rule-why' }, r.why),
          mine.length ? h('ul', { class: 'tc-issues' }, mine.map(Issue(c))) : null)));
  }));
  const aside = h('aside', { class: 'tc-report-aside' },
    h('section', { class: 'lx-panel' }, h('h3', {}, icon('gauge', 15), t('learn.main.loadByWeek')),
      h('div', { class: 'tc-loadbars', style: `--p:${promise / maxMin}` }, weeks.map((w) => {
        const r = w.minutes / promise;
        return h('div', { class: r > 1.5 ? 'over' : r > 1.15 ? 'high' : '', title: `${weekLabel(w.week)}: ${hrs(w.minutes)}` }, h('i', { style: `--h:${(w.minutes / maxMin) * 100}%` }), h('small', {}, w.week === 0 ? t('learn.main.pre') : `W${w.week}`));
      })),
      h('p', { class: 'lx-note' }, t('learn.main.theLineIsTheHours', { value: c.hoursPerWeek || 3 }))),
    h('section', { class: 'lx-panel' }, h('h3', {}, icon('users', 15), t('learn.main.presenceByWeek')),
      h('table', { class: 'tc-pres' }, h('thead', {}, h('tr', {}, h('th', {}, ''), PRES.map(([, s, l]) => h('th', { title: l }, s)))),
        h('tbody', {}, path.map((w) => { const have = new Set(w.blocks.flatMap((b) => blockType(b.type).presence)); return h('tr', {}, h('th', {}, `W${w.week}`), PRES.map(([id]) => h('td', { class: have.has(id) ? 'on' : '' }, have.has(id) ? '●' : '○'))); }))),
      h('p', { class: 'lx-note' }, t('learn.main.teachingSocialAndReflectivePresence'))),
    h('section', { class: 'lx-panel' }, h('h3', {}, icon('target', 15), t('learn.main.udlBalance')),
      h('div', { class: 'tc-udl' }, [['engage', t('learn.main.engagement')], ['represent', t('learn.main.representation')], ['express', t('learn.main.actionAndExpression')]].map(([k, label]) =>
        h('div', {}, h('span', {}, h('b', {}, label)), h('i', { style: `--w:${(udl[k] / udlMax) * 100}%` }), h('em', {}, udl[k]))))));
  return h('div', { class: 'lx-wrap' }, tabs('home'), CartridgeBar(c, 'checks'),
    head,
    h('div', { class: 'tc-report' },
      h('div', {}, h('p', { class: 'lx-note' }, t('learn.main.teachChecksTheDesignAs')), list),
      aside));
}

/* -------------------------------------------------------------- learners */

const fmtDue = (d) => (d ? `${shortDate(d)}${d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : ''}` : '');
function CardReach(c) {
  const k = courseSummary(doc, learn, org, c.id, today);
  if (!k.reached) return h('p', { class: 'tc-meta' }, icon('users', 13), t('learn.main.notSharedWithAnyoneYet'));
  return h('p', { class: 'tc-meta tc-reach' }, icon('users', 13), ` ${t('learn.main.ofJoinedFinished', { joined: k.joined, reached: k.reached, finished: k.finished })}`, k.overdue ? h('b', { class: 'tc-late' }, ` ${t('learn.main.overdue2', { overdue: k.overdue })}`) : null);
}

/** Every course and who it's shared with: Teach's distribution overview. */
function PeoplePage() {
  setCrumbs([]);
  const pub = cartridges().filter((c) => c.status === 'published');
  const rows = pub.map((c) => ({ c, k: courseSummary(doc, learn, org, c.id, today), offers: offersOf(doc, c.id) }));
  const onStaff = (id) => org.staff?.[id] && !['guest', 'viewer'].includes(org.staff[id].roleId);
  const learners = new Set(Object.entries(learn.people ?? {}).filter(([id]) => onStaff(id)).filter(([, p]) => Object.keys(p.enrolments ?? {}).some((cid) => doc.cartridges[cid])).map(([id]) => id));
  const sum = (f) => rows.reduce((tt, r) => tt + f(r.k), 0);
  const tile = (label, value, sub, cls = '') => h('div', { class: `tc-tile ${cls}` }, h('b', {}, String(value)), h('span', {}, label), sub && h('small', {}, sub));
  return h('div', { class: 'lx-wrap' }, tabs('people'),
    h('p', { class: 'lx-note' }, t('learn.main.shareAPublishedCourseWith')),
    h('div', { class: 'tc-tiles' },
      tile(t('learn.tpl.tile.peopleLearning'), learners.size, t('learn.tpl.ofOnStaff', { n: Object.values(org.staff ?? {}).filter((s) => !['guest', 'viewer'].includes(s.roleId)).length })),
      tile(t('learn.tpl.tile.coursesShared'), rows.filter((r) => r.offers.length).length, t('learn.tpl.ofPublished', { n: pub.length })),
      tile(t('learn.tpl.tile.finished'), sum((k) => k.finished), t('learn.tpl.ofEnrolments', { n: sum((k) => k.joined) })),
      tile(t('learn.tpl.tile.overdue'), sum((k) => k.overdue), t('learn.tpl.tile.overdueSub'), sum((k) => k.overdue) ? 'late' : '')),
    h('section', { class: 'lx-panel' },
      h('div', { class: 'lx-ahead' }, h('h3', {}, icon('users', 15), t('learn.main.coursesAndWhoTheyReach'))),
      pub.length ? h('div', { class: 'tc-table-wrap' }, h('table', { class: 'tc-table' },
        h('thead', {}, h('tr', {}, [t('learn.cartridge.course'), t('learn.main.sharedWith'), t('learn.main.reached'), t('learn.main.joined'), t('learn.main.progress'), t('learn.main.overdue'), t('learn.main.nextDate'), ''].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, rows.map(({ c, k, offers }) => h('tr', {},
          h('th', { scope: 'row' }, h('a', { href: `#c/${c.id}/people` }, c.title), h('small', {}, [c.series, kindLabel(c.kind), `v${c.version}`].filter(Boolean).join(' · '))),
          h('td', {}, offers.length ? h('div', { class: 'tc-aud' }, offers.map((o) => h('span', { class: `tc-aud-chip m-${o.mode}` }, o.mode === 'assigned' ? icon('flag', 11) : icon('sparkle', 11), audienceLabel(org, o.to)))) : h('span', { class: 'tc-muted' }, t('learn.main.anyoneCanJoinFromThe'))),
          h('td', { class: 'num' }, String(k.reached)),
          h('td', { class: 'num' }, String(k.joined)),
          h('td', {}, Stack(k)),
          h('td', { class: `num${k.overdue ? ' tc-late' : ''}` }, k.overdue ? String(k.overdue) : '–'),
          h('td', { class: 'tc-nowrap' }, k.nextDue ? fmtDue(k.nextDue) : '–'),
          h('td', {}, canEdit && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => openShare(c.id) }, icon('share', 12), t('learn.main.share'))))))))
        : h('p', { class: 'lx-note' }, t('learn.main.publishACartridgeToShare'))),
    cartridges().some((c) => c.status !== 'published') && h('p', { class: 'lx-note' }, t('learn.main.notShownPublishACartridge', { num: n(cartridges().filter((c) => c.status !== 'published').length, 'draft') })));
}

/** Finished, in progress, not started and not joined, as one bar. */
function Stack(k) {
  const notStarted = k.joined - k.progress - k.finished;
  const parts = [['finished', k.finished], ['progress', k.progress], ['todo', notStarted], ['none', k.notJoined]];
  const total = parts.reduce((tt, [, v]) => tt + v, 0) || 1;
  return h('span', { class: 'tc-stack', role: 'img', 'aria-label': t('learn.main.finishedInProgressNotStarted', { finished: k.finished, progress: k.progress, notStarted, notJoined: k.notJoined }) },
    parts.map(([cls, v]) => v ? h('i', { class: `p-${cls}`, style: `width:${(v / total) * 100}%`, title: `${v} ${{ finished: 'finished', progress: 'in progress', todo: 'not started', none: 'not joined' }[cls]}` }) : null));
}

let rosterFilter = 'all';
const ROSTER_FILTERS = [
  { id: 'all', label: t('learn.main.everyone'), test: () => true },
  { id: 'none', label: t('learn.main.notJoined'), test: (r) => r.status === 'not-joined' },
  { id: 'todo', label: t('learn.main.notStarted'), test: (r) => r.status === 'not-started' },
  { id: 'progress', label: t('learn.main.inProgress'), test: (r) => r.status === 'in-progress' },
  { id: 'done', label: t('learn.main.finished'), test: (r) => r.status === 'finished' },
  { id: 'late', label: t('learn.main.overdue'), test: (r) => r.overdue },
];

/** One course: who it's shared with, and where each learner is. */
function LearnersPage(c) {
  setCrumbs([{ label: t('learn.main.learners') }]);
  const offers = offersOf(doc, c.id);
  const roster = rosterFor(doc, learn, org, c.id, today);
  const k = courseSummary(doc, learn, org, c.id, today);
  const f = ROSTER_FILTERS.find((x) => x.id === rosterFilter) ?? ROSTER_FILTERS[0];
  const shown = roster.filter(f.test);
  const nudgeable = shown.filter((r) => r.status !== 'finished');
  const how = (r) => (r.assigned ? t('learn.main.assigned') : r.offered ? t('learn.main.offered') : t('learn.main.choseIt'));
  return h('div', { class: 'lx-wrap' }, tabs('home'), CartridgeBar(c, 'people'),
    c.status !== 'published' ? h('section', { class: 'lx-panel' }, h('p', {}, icon('info', 15), t('learn.main.thisCartridgeIsADraft')))
      : h('div', { class: 'tc-learners' },
        h('section', { class: 'lx-panel' },
          h('div', { class: 'lx-ahead' }, h('h3', {}, icon('share', 15), t('learn.main.sharedWith')), canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => openShare(c.id) }, icon('plus', 14), t('learn.main.share'))),
          offers.length ? h('ul', { class: 'tc-offers' }, offers.map((o) => {
            const reach = audienceOf(org, o.to).length;
            return h('li', { class: `m-${o.mode}` },
              h('span', { class: 'tc-offer-ic', 'aria-hidden': 'true' }, icon(o.mode === 'assigned' ? 'flag' : 'sparkle', 14)),
              h('div', {}, h('b', {}, audienceLabel(org, o.to)),
                h('small', {}, [o.mode === 'assigned' ? (o.due ? t('learn.main.assignedFinishBy', { date: fmtDue(o.due) }) : t('learn.main.assignedPlain')) : t('learn.main.offeredInTheirCatalogue'), n(reach, 'person'), o.by && org.staff?.[o.by] && t('learn.main.byName', { name: org.staff[o.by].name })].filter(Boolean).join(' · ')),
                o.note && h('small', { class: 'tc-offer-note' }, `“${o.note}”`)),
              canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.stopSharingWith', { audienceLabel: audienceLabel(org, o.to) }), title: t('learn.main.stopSharingPeopleWhoJoined'), onclick: async () => { if (await uiConfirm(t('learn.main.stopSharingWithAnyoneWho', { title: c.title, audienceLabel: audienceLabel(org, o.to) }), { ok: t('learn.main.stopSharing') })) { doc = removeOffer(doc, o.id); save(t('learn.main.noLongerShared')); render(); } } }, icon('close', 13)));
          })) : h('p', { class: 'lx-note' }, t('learn.main.notSharedWithAnyoneYet2')),
          h('div', { class: 'tc-tiles small' },
            h('div', { class: 'tc-tile' }, h('b', {}, String(k.joined)), h('span', {}, t('learn.main.ofJoined', { reached: k.reached }))),
            h('div', { class: 'tc-tile' }, h('b', {}, String(k.finished)), h('span', {}, t('learn.main.tileFinished'))),
            h('div', { class: `tc-tile${k.overdue ? ' late' : ''}` }, h('b', {}, String(k.overdue)), h('span', {}, t('learn.main.tileOverdue')))),
          Stack(k)),
        h('section', { class: 'lx-panel' },
          h('div', { class: 'lx-ahead' }, h('h3', {}, icon('users', 15), t('learn.main.learners')),
            canEdit && nudgeable.length > 0 && h('button', { type: 'button', class: 'btn btn-sm', title: t('learn.main.aFriendlyReminderSentWith'), onclick: () => toast(t('learn.main.aKindNudgeIsQueued', { n: n(nudgeable.length, 'person', 'people') })) }, icon('mail', 14), t('learn.main.nudge', { n: nudgeable.length }))),
          h('div', { class: 'tc-seg', role: 'group', 'aria-label': t('learn.main.show') }, ROSTER_FILTERS.map((x) => h('button', { type: 'button', class: f.id === x.id ? 'on' : '', 'aria-pressed': String(f.id === x.id), onclick: () => { rosterFilter = x.id; render(); } }, x.label, h('small', { class: 'tc-count' }, String(roster.filter(x.test).length))))),
          shown.length ? h('div', { class: 'tc-table-wrap' }, h('table', { class: 'tc-table' },
            h('thead', {}, h('tr', {}, [t('learn.main.person'), t('learn.main.how'), t('learn.main.whereTheyAre'), t('learn.main.finishBy'), t('learn.main.lastActive')].map((x) => h('th', { scope: 'col' }, x)))),
            h('tbody', {}, shown.map((r) => h('tr', { class: r.overdue ? 'late' : '' },
              h('th', { scope: 'row' }, h('span', {}, r.staff.name), h('small', {}, r.staff.title ?? '')),
              h('td', {}, how(r)),
              h('td', {}, h('div', { class: 'tc-where' }, h('span', { class: `tc-st s-${r.status}` }, STATUS_LABEL[r.status]), r.e && h('span', { class: 'tc-mbar' }, h('i', { style: `width:${r.pct}%` })), r.e && h('small', {}, `${r.pct}%`))),
              h('td', { class: r.overdue ? 'tc-late' : '' }, r.due ? `${fmtDue(r.due)}${r.overdue ? ` · ${t('learn.tpl.tile.overdue')}` : ''}` : '–'),
              h('td', {}, r.last ? shortDate(r.last.slice(0, 10)) : '–'))))))
            : h('p', { class: 'lx-note' }, t('learn.main.noOneHere')),
          h('p', { class: 'lx-note' }, t('learn.main.teachSeesWherePeopleAre')))));
}

/** Share a course: assign it or offer it, to everyone, a team, a role or one person. */
function openShare(cid) {
  const c = doc.cartridges[cid];
  if (!canEdit || !c) return;
  const st = { mode: 'assigned', kind: 'team', id: teamList(org)[0]?.id ?? '', due: dateOf(today, 28), note: '' };
  const staffList = Object.values(org.staff ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  const targets = () => (st.kind === 'team' ? teamList(org).map((tt) => ({ id: tt.id, label: tt.name }))
    : st.kind === 'role' ? ROLES.filter((r) => !['guest', 'viewer'].includes(r.id)).map((r) => ({ id: r.id, label: r.label }))
      : st.kind === 'person' ? staffList.map((s) => ({ id: s.id, label: `${s.name}${s.title ? ` · ${s.title}` : ''}` })) : []);
  const draw = () => {
    const to = { kind: st.kind, id: st.kind === 'everyone' ? null : st.id };
    const reach = audienceOf(org, to);
    const already = reach.filter((id) => learn.people?.[id]?.enrolments?.[cid]).length;
    return h('div', { class: 'lx-form' },
      h('div', { class: 'tc-modes', role: 'radiogroup', 'aria-label': t('learn.main.how') }, MODES.map((m) => h('label', { class: `tc-mode${st.mode === m.id ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'share-mode', value: m.id, checked: st.mode === m.id, onchange: () => { st.mode = m.id; d.setBody(draw()); } }),
        icon(m.id === 'assigned' ? 'flag' : 'sparkle', 16), h('b', {}, m.label), h('small', {}, m.blurb)))),
      h('div', { class: 'lx-row' },
        field(t('learn.main.with'), h('select', { class: 'select select-sm', onchange: (e) => { st.kind = e.target.value; st.id = targets()[0]?.id ?? ''; d.setBody(draw()); } }, options(AUDIENCES, st.kind))),
        st.kind !== 'everyone' && field(st.kind === 'team' ? t('learn.main.team') : st.kind === 'role' ? t('learn.main.role') : t('learn.main.person'), h('select', { class: 'select select-sm', onchange: (e) => { st.id = e.target.value; d.setBody(draw()); } }, options(targets(), st.id)))),
      st.mode === 'assigned' && field(t('learn.main.finishBy'), h('input', { type: 'date', class: 'input input-sm', value: st.due, min: today, onchange: (e) => { st.due = e.target.value; } }), t('learn.main.aKindDateNotA')),
      field(t('learn.main.aNoteForThemOptional'), h('input', { class: 'input input-sm', value: st.note, placeholder: t('learn.main.eGBeforeTheStrategy'), oninput: (e) => { st.note = e.target.value; } })),
      h('p', { class: 'tc-reach-preview' }, icon('users', 14), ' ', already ? t('learn.main.reachesAlready', { people: n(reach.length, 'person'), already }) : t('learn.main.reaches', { people: n(reach.length, 'person') })));
  };
  const d = openDrawer({ title: t('learn.main.share2', { title: c.title }), sub: t('learn.main.assignItOrOfferIt'), actions: [
    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => d.close() }, t('learn.main.cancel')),
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => {
      const to = { kind: st.kind, id: st.kind === 'everyone' ? null : st.id };
      if (st.kind !== 'everyone' && !st.id) { toast(t('learn.main.pickWhoToShareIt'), 'error'); return; }
      doc = addOffer(doc, { cid, to, mode: st.mode, due: st.mode === 'assigned' ? st.due || null : null, note: st.note.trim(), by: me });
      save(t('learn.tpl.sentTo', { what: st.mode === 'assigned' ? t('learn.main.assigned') : t('learn.main.offered'), who: audienceLabel(org, to) }));
      d.close();
      render();
    } }, icon('share', 14), t('learn.main.share')),
  ] });
  d.setBody(draw());
}

/* ---------------------------------------------------------------- blocks */

function BlocksPage() {
  setCrumbs([]);
  return h('div', { class: 'lx-wrap' }, tabs('blocks'),
    h('p', { class: 'lx-note' }, t('learn.main.everyKindOfBlockA')),
    h('div', { class: 'tc-rules' }, BLOCK_GROUPS.map((g) => h('section', { class: 'lx-panel' }, h('h3', {}, groupLabel(g)),
      h('ul', { class: 'tc-types' }, BLOCK_TYPES.filter((tt) => tt.group === g).map((tt) => h('li', { style: `--tone:${trackKind(tt.track).tone}` }, icon(tt.icon, 15), h('b', {}, tt.label), h('small', {}, `${tt.blurb}${tt.minutes ? ` ${t('learn.main.aboutMinutes', { minutes: tt.minutes })}` : ''}`))))))));
}

/* --------------------------------------------------------------- drawers */

/** One drawer at a time; a closing one never clears the one that replaced it. */
function openDrawer(opts) {
  drawer?.close();
  const d = Drawer({ ...opts, body: h('div'), onClose: () => { if (drawer === d) drawer = null; } });
  drawer = d;
  return d;
}
const field = (label, input, help = null) => h('label', { class: 'lx-field' }, h('span', {}, label), input, help && h('small', {}, help));
const text = (value, onchange, attrs = {}) => h('input', { class: 'input input-sm', value: value ?? '', disabled: !canEdit, onchange: (e) => onchange(e.target.value), ...attrs });

/* ------------------------------------------------------- the block tray */

let blockTab = 'content';
let trayFull = false;
/** Where each kind of block is made in full, in another plugin. Hidden if that plugin is off for you. */
function fullEditor(b) {
  const go = (plugin, hash, label) => { const href = linkTo(plugin, hash); return href ? { href, label } : null; };
  if (b.type === 'slideshow') return go('podcasts', '#studio', t('learn.main.openInTheStudio'));
  if (b.type === 'podcast') return go('podcasts', b.ref?.id ? `#episodes/${b.ref.id}` : '#episodes', t('learn.main.openInListen'));
  if (b.type === 'page') return go('pages', '#pages', t('learn.main.openInWeb'));
  if (['reading', 'case'].includes(b.type)) return go('library', '#', t('learn.main.openTheLibrary'));
  if (b.type === 'resource') return go('assets', '#', t('learn.main.openTheAssetManager'));
  if (b.type === 'mapwalk') return go('mapper', '#', t('learn.main.openEcosystem'));
  return null;
}

/** The block tray: a large drawer with a quick editor and a learner's-eye preview side by side. */
function openBlock(cid, bid) {
  drawer?.close();
  // Changes save as you type; Cancel puts the cartridge back the way it was when the tray opened.
  const before = structuredClone(doc.cartridges[cid]);
  const cancel = () => {
    if (JSON.stringify(doc.cartridges[cid]) !== JSON.stringify(before)) { setCartridge(structuredClone(before), t('learn.main.changesToTheBlockUndone')); render(); }
    drawer?.close();
  };
  const sub = () => { const c = doc.cartridges[cid]; const x = c.blocks[bid]; return `${blockType(x.type).label} · ${shortDate(dateOf(c.run.start, x.start))}${x.length > 1 ? ` – ${shortDate(dateOf(c.run.start, x.start + x.length - 1))}` : ''}${x.streamId ? ` · ${t('learn.tpl.inPack', { name: c.streams?.[x.streamId]?.name ?? t('learn.tpl.aPack') })}` : ''}`; };
  const draw = () => {
    const c = doc.cartridges[cid];
    const b = c?.blocks[bid];
    if (!b) { drawer?.close(); return h('div'); }
    const tt = blockType(b.type);
    const set = (patch, note) => { setCartridge(updateBlock(doc.cartridges[cid], bid, patch), note); render(); drawer?.setBody(draw()); drawer?.setTitle(doc.cartridges[cid].blocks[bid].title, sub()); };
    const issues = runChecks(c).filter((i) => i.blockId === bid);
    const full = fullEditor(b);
    const tabsEl = h('div', { class: 'tc-tray-tabs', role: 'tablist' },
      [['content', t('learn.main.content'), tt.icon], ['when', t('learn.main.whenAndWhere'), 'calendar'], ['access', t('learn.main.accessAndLinks'), 'eye'], ['checks', issues.length ? t('learn.main.checksN', { n: issues.length }) : t('learn.main.checks'), 'checklist']].map(([id, label, ic]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(blockTab === id), class: blockTab === id ? 'on' : '', onclick: () => { blockTab = id; drawer?.setBody(draw()); } }, icon(ic, 14), label)),
      h('span', { class: 'tc-grow' }),
      full && h('a', { class: 'btn btn-sm', href: full.href }, icon('export', 14), full.label),
      h('button', { type: 'button', class: `btn btn-sm${trayFull ? ' on' : ''}`, 'aria-pressed': String(trayFull), title: trayFull ? t('learn.main.backToATray') : t('learn.main.useTheWholeScreen'), onclick: () => { trayFull = !trayFull; drawer?.el.classList.toggle('full', trayFull); drawer?.setBody(draw()); } }, icon(trayFull ? 'arrowsIn' : 'fit', 14), trayFull ? t('learn.main.tray') : t('learn.main.fullScreen')));
    let pane;
    if (blockTab === 'when') pane = h('div', { class: 'tc-tray-split' }, WhenPane(c, b, set), Glance(c, b, issues));
    else if (blockTab === 'access') pane = h('div', { class: 'tc-tray-split' }, AccessPane(c, b, set), Glance(c, b, issues));
    else if (blockTab === 'checks') pane = issues.length ? h('ul', { class: 'tc-issues tc-drawer-issues' }, issues.map((i) => h('li', { class: `l-${i.level}` }, h('i', { class: `tc-lvl l-${i.level}` }), h('span', {}, i.title, h('small', {}, i.why))))) : h('p', { class: 'lx-note' }, icon('check', 14), t('learn.main.nothingToLookAtFor'));
    else pane = h('div', { class: 'tc-tray-split' },
      h('div', { class: 'tc-tray-edit lx-form' },
        isAiBlock(b) && h('p', { class: 'tc-ai-line' }, AiMark({ size: 13 }), t('learn.main.thisBlockUsesAiWhat')),
        tt.preview && h('p', { class: 'tc-preview-note' }, icon('sparkle', 14), ` ${t('learn.main.isNewYouCanPlace', { label: tt.label })}`),
        ContentEditor(c, b, set, field(t('learn.main.title'), text(b.title, (v) => set({ title: v || tt.label }))))),
      h('aside', { class: 'tc-tray-preview', 'aria-label': t('learn.main.whatLearnersSee') }, h('h4', {}, icon('eye', 13), t('learn.main.whatLearnersSee')), LearnerPreview(c, b)));
    drawer?.setActions?.(canEdit ? [
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: async () => { if (await uiConfirm(t('learn.main.remove2', { title: b.title }), { ok: t('learn.main.remove'), danger: true })) { setCartridge(removeBlock(doc.cartridges[cid], bid), t('learn.main.blockRemoved')); selected = null; drawer.close(); render(); } } }, icon('trash', 14), t('learn.main.remove')),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { const r = duplicateBlock(doc.cartridges[cid], bid); setCartridge(r.cartridge, t('learn.main.copiedAWeekLater')); selected = r.id; render(); openBlock(cid, r.id); } }, icon('copy', 14), t('learn.main.copyToNextWeek')),
      b.streamId && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openStream(cid, b.streamId) }, icon('link', 14), t('learn.main.itsPack')),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: t('learn.main.undoWhatYouChangedSince'), onclick: cancel }, t('learn.main.cancel')),
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => drawer.close() }, t('learn.linkPicker.done')),
    ].filter(Boolean) : []);
    return h('div', { class: 'tc-tray' }, tabsEl, pane);
  };
  const c = doc.cartridges[cid];
  const b = c.blocks[bid];
  const tt = blockType(b.type);
  const tone = c.tracks.find((x) => x.id === b.trackId)?.tone ?? '#888';
  openDrawer({ title: b.title, sub: sub(), wide: 'xl', lead: h('span', { class: 'tc-lead', style: `background:${tone}` }, icon(tt.icon, 18)) });
  drawer.el.classList.toggle('full', trayFull);
  drawer.setBody(draw());
}

const formSec = (title, ic, ...kids) => h('section', { class: 'tc-fsec' }, h('h4', {}, icon(ic, 14), title), ...kids);

function WhenPane(c, b, set) {
  const start = c.run.start;
  const end = b.start + b.length - 1;
  return h('div', { class: 'tc-tray-narrow tc-fsecs' },
    formSec(t('learn.main.whereItSits'), 'rows',
      h('div', { class: 'tc-grid-2' },
        field(t('learn.main.track'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ trackId: e.target.value }) }, options(c.tracks.map((x) => ({ id: x.id, label: x.name })), b.trackId))),
        field(t('learn.main.kindOfBlock'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ type: e.target.value }) }, BLOCK_GROUPS.map((g) => h('optgroup', { label: groupLabel(g) }, options(BLOCK_TYPES.filter((x) => x.group === g).map((x) => ({ id: x.id, label: x.label })), b.type)))))),
      b.streamId && h('p', { class: 'tc-fnote' }, icon('link', 13), ' ', c.streams?.[b.streamId]?.name ? t('learn.main.partOfPack', { name: c.streams[b.streamId].name }) : t('learn.main.partOfAPack'))),
    formSec(t('learn.main.when'), 'calendar',
      h('div', { class: 'tc-grid-3' },
        field(t('learn.main.opens'), h('input', { type: 'date', class: 'input input-sm', disabled: !canEdit, value: dateOf(start, b.start), onchange: (e) => e.target.value && set({ start: dayOf(start, e.target.value) }) }), c.pacing === 'self' ? t('learn.main.courseDaySelf', { day: b.start }) : t('learn.main.courseDay', { day: b.start })),
        field(t('learn.main.daysOpen'), h('input', { type: 'number', min: '1', max: '120', class: 'input input-sm', disabled: !canEdit, value: String(b.length), onchange: (e) => set({ length: Math.max(1, Number(e.target.value) || 1) }) }), b.length > 1 ? t('learn.main.until', { date: shortDate(dateOf(start, end)) }) : t('learn.main.justThatDay')),
        field(t('learn.main.time'), h('input', { type: 'time', class: 'input input-sm', disabled: !canEdit, value: b.at ?? '', onchange: (e) => set({ at: e.target.value || null }) }), b.at ? c.run.tz : t('learn.main.anyTimeThatDay'))),
      DayStrip(c, b)),
    formSec(t('learn.main.effort'), 'clock',
      h('div', { class: 'tc-grid-3' },
        field(t('learn.main.learnerEffortMinutes'), h('input', { type: 'number', min: '0', max: '600', step: '5', class: 'input input-sm', disabled: !canEdit, value: String(b.minutes ?? 0), onchange: (e) => set({ minutes: Math.max(0, Number(e.target.value) || 0) }) }), t('learn.main.countsTowardsTheWeeksLoad')),
        h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.toFinishTheCourse')), h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!b.required, onchange: (e) => set({ required: e.target.checked }) }), t('learn.main.required')), h('small', {}, b.required ? t('learn.main.learnersNeedItToFinish') : t('learn.main.niceToDoNeverNeeded'))),
        h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.whoSeesIt')), h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: b.settings?.visibility === 'teachers', onchange: (e) => set({ settings: { ...b.settings, visibility: e.target.checked ? 'teachers' : 'learners' } }) }), t('learn.main.teachersOnly')), h('small', {}, t('learn.main.aNoteToYourselfHidden'))))),
    formSec(t('learn.main.order'), 'flow', WaitsFor(c, b, set)));
}

/** A little strip of the run with this block on it, so the dates mean something. */
function DayStrip(c, b) {
  const from = -c.span.pre;
  const to = c.span.length + c.span.post;
  const pct = (d) => ((d - from) / (to - from)) * 100;
  return h('div', { class: 'tc-daystrip', 'aria-hidden': 'true' },
    h('i', { class: 'tc-ds-session', style: `left:${pct(0)}%;width:${pct(c.span.length) - pct(0)}%` }),
    h('b', { class: 'tc-ds-block', style: `left:${pct(b.start)}%;width:${Math.max(0.8, pct(b.start + b.length) - pct(b.start))}%` }),
    h('small', { style: 'left:0' }, shortDate(dateOf(c.run.start, from))),
    h('small', { style: `left:${pct(0)}%` }, t('learn.main.day0')),
    h('small', { style: 'right:0' }, shortDate(dateOf(c.run.start, to - 1))));
}

/** Waits for: the earlier blocks as a list to tick, by week, instead of a multi-select. */
function WaitsFor(c, b, set) {
  const earlier = Object.values(c.blocks).filter((x) => x.id !== b.id && x.start <= b.start).sort((x, y) => x.start - y.start || x.title.localeCompare(y.title));
  const after = new Set(b.after ?? []);
  if (!earlier.length) return h('p', { class: 'tc-fnote' }, t('learn.main.nothingComesBeforeThisBlock'));
  const byWeek = new Map();
  for (const x of earlier) { const w = weekLabel(weekOf(x.start)); if (!byWeek.has(w)) byWeek.set(w, []); byWeek.get(w).push(x); }
  const toggle = (id, on) => set({ after: on ? [...after, id] : [...after].filter((x) => x !== id) });
  const list = h('div', { class: 'tc-waits' }, [...byWeek].map(([w, xs]) => h('div', { class: 'tc-waits-week' }, h('h5', {}, w),
    xs.map((x) => {
      const tt = blockType(x.type);
      const tone = c.tracks.find((tr) => tr.id === x.trackId)?.tone ?? '#999';
      return h('label', { class: `tc-wait${after.has(x.id) ? ' on' : ''}`, style: `--tone:${tone}` },
        h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', disabled: !canEdit, checked: after.has(x.id), onchange: (e) => toggle(x.id, e.target.checked) }),
        h('span', { class: 'tc-wait-ic' }, icon(tt.icon, 12)),
        h('span', { class: 'tc-wait-t' }, x.title), h('small', {}, shortDate(dateOf(c.run.start, x.start))));
    }))));
  return h('div', { class: 'lx-field' },
    h('span', {}, after.size ? t('learn.main.waitsFor', { n: n(after.size, 'block') }) : t('learn.main.waitsForNothingLearnersChoose')),
    after.size > 0 && h('div', { class: 'tc-wait-chips' }, [...after].filter((id) => c.blocks[id]).map((id) => h('button', { type: 'button', class: 'tc-wait-chip', disabled: !canEdit, title: t('learn.main.remove'), onclick: () => toggle(id, false) }, c.blocks[id].title, icon('close', 11)))),
    list,
    h('small', {}, t('learn.main.learnersCanOpenThisOnce')));
}

function AccessPane(c, b, set) {
  const tt = blockType(b.type);
  return h('div', { class: 'tc-fsecs tc-tray-narrow' },
    formSec(t('learn.main.otherWaysIn'), 'eye', field(t('learn.main.alternatives'), h('div', { class: 'lx-chips' }, [['transcript', t('learn.main.transcript')], ['captions', t('learn.main.captions')], ['reading', t('learn.main.readingVersion')], ['audio', t('learn.main.audioVersion')]].map(([k, label]) =>
      h('label', { class: 'lx-chip' }, h('input', { type: 'checkbox', disabled: !canEdit, checked: (b.alts ?? []).includes(k), onchange: (e) => set({ alts: e.target.checked ? [...(b.alts ?? []), k] : (b.alts ?? []).filter((a) => a !== k) }) }), label))),
      tt.media ? t('learn.main.audioAndVideoNeedA') : t('learn.main.alternativesLetLearnersChooseHow'))),
    c.competencies?.length > 0 && formSec(t('learn.main.buildsTowards'), 'target', field(t('learn.main.competencies'), h('div', { class: 'lx-chips' }, c.competencies.map((k) => h('label', { class: 'lx-chip' }, h('input', { type: 'checkbox', disabled: !canEdit, checked: (b.competencies ?? []).includes(k.id), onchange: (e) => set({ competencies: e.target.checked ? [...(b.competencies ?? []), k.id] : (b.competencies ?? []).filter((x) => x !== k.id) }) }), k.name))))),
    formSec(t('learn.main.pack'), 'link', field(t('learn.main.linkedTo'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => { const v = e.target.value; setCartridge(v ? addToStream(doc.cartridges[c.id], v, b.id) : unlinkBlock(doc.cartridges[c.id], b.id), v ? t('learn.main.addedToThePack') : t('learn.main.unlinked')); render(); openBlock(c.id, b.id); } },
      h('option', { value: '' }, t('learn.main.notLinked')), Object.values(c.streams ?? {}).map((st) => h('option', { value: st.id, selected: b.streamId === st.id }, st.name))), t('learn.main.blocksInAPackMove'))));
}

/** The quick editor for the block's content, by kind. */
function ContentEditor(c, b, set, titleEl = null) {
  const parts = [];
  const extra = [];
  const secs = [];
  if (b.type === 'lesson') parts.push(LessonBuilder(b, set));
  else if (['slideshow', 'podcast'].includes(b.type)) parts.push(ShowEditor(b, set));
  else if (['quiz', 'exam'].includes(b.type)) {
    extra.push(
      field(t('learn.main.timeLimitMinutes'), h('input', { type: 'number', min: '0', class: 'input input-sm', disabled: !canEdit, value: String(b.settings?.timeLimit ?? 0), onchange: (e) => set({ settings: { ...b.settings, timeLimit: Math.max(0, Number(e.target.value) || 0) } }) }), t('learn.main.n0MeansNoLimit')),
      h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.moreTime')), h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!b.settings?.extensions, onchange: (e) => set({ settings: { ...b.settings, extensions: e.target.checked } }) }), t('learn.main.teachersCanGrantExtensions')), h('small', {}, t('learn.main.neededForAnyTimedQuiz'))));
    parts.push(QuestionsField(b, set),
    DocEditor(b, set, { label: t('learn.main.beforeTheyStartOptional'), rows: 3 }));
  } else if (b.type === 'flashcards') parts.push(CardsField(b, set), DocEditor(b, set, { label: t('learn.main.aNoteForLearners'), rows: 3 }));
  else if (b.type === 'poll') parts.push(PollField(b, set));
  else if (b.type === 'scenario') parts.push(DocEditor(b, set, { label: t('learn.main.theSituation'), rows: 4 }), ScenarioField(b, set));
  else {
    const label = { page: t('learn.main.thePage'), reading: t('learn.main.theReading'), case: t('learn.main.theCase'), assignment: t('learn.cartridge.theBrief'), discussion: t('learn.main.theQuestionForTheGroup'), reflection: t('learn.main.thePrompt'), voice: t('learn.main.whatToTalkAbout'), showcase: t('learn.main.whatToShare'), mapwalk: t('learn.main.promptsAlongTheWalk'), live: t('learn.main.agenda'), office: t('learn.main.whatToBring'), meetup: t('learn.main.whatItsFor'), whiteboard: t('learn.main.whatYoullDoOnThe') }[b.type] ?? t('learn.main.words');
    parts.push(DocEditor(b, set, { label, rows: ['page', 'reading', 'case'].includes(b.type) ? 12 : 6 }));
  }
  // Type-specific settings.
  if (b.type === 'resource') {
    const assetItems = Object.values(assets?.items ?? {}).filter((a) => a.kind !== 'ref').slice(0, 200);
    extra.push(field(t('learn.main.asset'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ ref: e.target.value ? { plugin: 'assets', type: 'item', id: e.target.value } : null }) },
      h('option', { value: '' }, t('learn.main.aLinkInstead')), assetItems.map((a) => h('option', { value: a.id, selected: b.ref?.id === a.id }, a.title ?? a.id)))));
  }
  if (['live', 'office', 'meetup', 'whiteboard'].includes(b.type)) secs.push(SessionFields(c, b, set));
  if (['resource', 'video'].includes(b.type)) extra.push(field(b.type === 'video' ? t('learn.main.videoLink') : b.type === 'resource' ? t('learn.main.link') : t('learn.main.meetingLinkZoomMeetTeams'), text(b.settings?.url, (v) => set({ settings: { ...b.settings, url: v } }), { type: 'url', placeholder: 'https://' })));
  if (b.type === 'whiteboard') secs.push(formSec(t('learn.main.theBoard'), 'palette', WhiteboardField(c, b, set)));
  if (b.type === 'weave') {
    // The AI plugin's weaves, when this person can see them (they keep a copy of the one they pick).
    const ai = loadDoc('ai');
    secs.push(...WeaveField(doc.cartridges[c.id] ?? c, b, set, {
      canEdit, me, weaves: ai ? Object.values(ai.weaves ?? {}) : null,
      lead: mayLead({ isAdmin: session() ? !!session().canAdmin : org.staff?.[me]?.roleId === 'admin', staffId: me, ai }),
      setCourse: (next, note) => { setCartridge({ ...doc.cartridges[c.id], ai: next }, note); set({}); },
      aiHref: linkTo('ai', '#weaves'),
    }));
  }
  if (b.type === 'cmi5') {
    extra.push(field(t('learn.main.packageLaunchAddress'), text(b.settings?.url, (v) => set({ settings: { ...b.settings, url: v.trim() } }), { type: 'url', placeholder: t('learn.tpl.packageUrlPlaceholder') }), t('learn.main.whereTheCmi5PackageIts')));
    extra.push(field(t('learn.main.doneWhen'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ settings: { ...b.settings, moveOn: e.target.value } }) }, options(MOVE_ON, b.settings?.moveOn ?? 'CompletedOrPassed')), t('learn.main.thePackageTellsDashiLearn')));
  }
  if (b.type === 'assignment') extra.push(field(t('learn.main.learnersHandIn'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ settings: { ...b.settings, handIn: e.target.value } }) }, options([{ id: 'doc', label: t('learn.main.aDashiDoc') }, { id: 'file', label: t('learn.main.aFile') }, { id: 'any', label: t('learn.main.theirChoiceADocA') }], b.settings?.handIn ?? 'doc')), t('learn.main.offeringAChoiceOfFormat')));
  if (b.type === 'page') extra.push(field(t('learn.main.webPage'), text(b.settings?.slug, (v) => set({ settings: { ...b.settings, slug: v } }), { placeholder: t('learn.main.eGGrantsHowTo') }), t('learn.main.linkThisBlockToA')));
  const tt = blockType(b.type);
  return h('div', { class: 'tc-fsecs' },
    formSec(tt.label, tt.icon, h('div', { class: 'lx-form' }, titleEl, parts)),
    formSec(b.assets?.length ? t('learn.main.linkedToBlockN', { n: b.assets.length }) : t('learn.main.linkedToBlock'), 'link', Manifest(c, b, set)),
    extra.length > 0 && formSec(t('learn.main.settings'), 'settings', h('div', { class: 'tc-grid-2' }, extra)),
    ...secs);
}

/**
 * The block's manifest (d, 2026-11-27): other things that go with it, linked from wherever they live
 * (documents, more episodes and slideshows, ecosystem maps, plans and work). Learners see them under
 * the block as "Also in this block"; nothing is copied.
 */
function Manifest(c, b, set) {
  const list = b.assets ?? [];
  const live = new Map(allLinkables().map((it) => [it.key, it]));
  const put = (next, note) => set({ assets: next }, note);
  return h('div', { class: 'tc-manifest' },
    list.length ? h('ul', { class: 'tc-manifest-list' }, list.map((a, i) => {
      const now = live.get(a.key);
      const href = now?.href ?? a.href;
      return h('li', { class: now ? '' : 'gone' },
        h('span', { class: 'tc-linker-ic' }, icon(now?.icon ?? a.icon ?? 'file', 15)),
        h('span', { class: 'tc-linker-text' }, h('b', {}, now?.title ?? a.title), h('small', {}, now ? now.kind : `${a.kind ?? t('learn.main.item')} · ${t('learn.tpl.noLongerThere')}`)),
        href && h('a', { class: 'btn btn-ghost btn-xs', href, target: '_blank', rel: 'noopener', title: t('learn.main.openItWhereItLives') }, icon('export', 13)),
        canEdit && i > 0 && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.moveUp'), onclick: () => { const nx = [...list]; [nx[i - 1], nx[i]] = [nx[i], nx[i - 1]]; put(nx); } }, icon('chevronUp', 13)),
        canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.unlink2', { title: a.title }), onclick: () => put(list.filter((_, j) => j !== i), t('learn.main.unlinked')) }, icon('close', 13)));
    })) : h('p', { class: 'lx-note' }, b.type === 'experiment' ? t('learn.main.nothingLinkedYetLinkA') : t('learn.main.nothingLinkedYetAddDocuments')),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openLinkPicker({
      items: allLinkables(), start: b.type === 'experiment' ? 'lab' : null,
      current: () => new Set((doc.cartridges[c.id]?.blocks[b.id]?.assets ?? b.assets ?? []).map((a) => a.key)),
      onPick: (it) => { const cur = doc.cartridges[c.id]?.blocks[b.id]?.assets ?? []; if (!cur.some((a) => a.key === it.key)) set({ assets: [...cur, manifestEntry(it)] }, t('learn.tpl.linked')); },
    }) }, icon('plus', 14), t('learn.main.linkItems')));
}

/** At a glance: the block's facts in one card, beside the When and Access forms. */
function Glance(c, b, issues) {
  const tt = blockType(b.type);
  const tr = c.tracks.find((x) => x.id === b.trackId);
  const st = b.streamId && c.streams?.[b.streamId];
  const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
  return h('aside', { class: 'tc-tray-preview tc-glance', 'aria-label': t('learn.main.atAGlance') }, h('h4', {}, icon('eye', 13), t('learn.main.atAGlance')),
    h('div', { class: 'tc-glance-card', style: `--tone:${tr?.tone ?? '#999'}` },
      h('header', {}, h('span', { class: 'tc-wait-ic' }, icon(tt.icon, 13)), h('b', {}, b.title)),
      h('dl', {},
        row(t('learn.main.kind'), tt.label),
        row(t('learn.main.track'), tr?.name ?? '—'),
        row(t('learn.main.opens'), `${shortDate(dateOf(c.run.start, b.start))}${b.at ? ` ${t('learn.tpl.at', { at: b.at })}` : ''}`),
        row(t('learn.main.openFor'), n(b.length, 'day')),
        row(t('learn.main.effort'), b.minutes ? t('learn.tpl.min', { n: b.minutes }) : t('learn.main.noneCounted')),
        row(t('learn.main.needed'), b.required ? t('learn.main.required') : t('learn.courseware.optional')),
        row(t('learn.main.seenBy'), b.settings?.visibility === 'teachers' ? t('learn.main.teachersOnly') : t('learn.main.learners')),
        row(t('learn.main.waitsFor2'), b.after?.length ? n(b.after.length, 'block') : t('learn.main.nothing')),
        row(t('learn.main.otherWaysIn'), (b.alts ?? []).length ? b.alts.join(', ') : t('learn.main.noneYet')),
        st && row(t('learn.main.pack'), st.name),
        row(t('learn.main.checks'), issues.length ? t('learn.tpl.toLookAt', { n: issues.length }) : t('learn.main.allClear')))));
}

/** A live session's details: when, how long, where, who hosts, and what happens after. */
function SessionFields(c, b, set) {
  const st = b.settings ?? {};
  const put = (patch) => set({ settings: { ...st, ...patch } });
  return formSec(t('learn.main.theSession'), 'video',
    h('p', { class: 'tc-fnote' }, icon('calendar', 13), ' ', b.at ? t('learn.main.whenAt', { date: shortDate(dateOf(c.run.start, b.start)), time: b.at, tz: c.run.tz }) : t('learn.main.whenNoTime', { date: shortDate(dateOf(c.run.start, b.start)), tz: c.run.tz })),
    h('div', { class: 'tc-grid-2' },
      b.type !== 'whiteboard' && field(t('learn.main.meetingLink'), text(st.url, (v) => put({ url: v }), { type: 'url', placeholder: 'https://zoom.us/j/…' }), t('learn.main.zoomMeetOrTeams')),
      field(t('learn.main.lengthMinutes'), h('input', { type: 'number', min: '0', max: '480', step: '5', class: 'input input-sm', disabled: !canEdit, value: String(b.minutes ?? 60), onchange: (e) => set({ minutes: Math.max(0, Number(e.target.value) || 0) }) })),
      field(t('learn.main.host'), text(st.host, (v) => put({ host: v }), { placeholder: t('learn.main.eGProgrammeLead') })),
      field(t('learn.main.repeats'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => put({ repeat: e.target.value }) }, options([{ id: 'none', label: t('learn.main.justThisOnce') }, { id: 'weekly', label: t('learn.main.everyWeekOfTheRun') }], st.repeat ?? 'none')))),
    h('div', { class: 'tc-grid-2' },
      h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!st.recording, onchange: (e) => put({ recording: e.target.checked }) }), t('learn.main.shareARecordingAfterWith')),
      h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!st.reminder, onchange: (e) => put({ reminder: e.target.checked }) }), t('learn.main.remindLearnersTheDayBefore'))));
}

/** A light markdown editor: a few buttons, the words, and the preview beside it in the tray. */
function DocEditor(b, set, { label = t('learn.main.words'), rows = 6, key = 'body' } = {}) {
  const area = h('textarea', { class: 'textarea textarea-sm tc-doc-area', rows, disabled: !canEdit, value: b[key] ?? '', onchange: (e) => set({ [key]: e.target.value }) });
  const wrap = (before, after = before, placeholder = 'text') => {
    const { selectionStart: s0, selectionEnd: s1, value } = area;
    const mid = value.slice(s0, s1) || placeholder;
    area.value = value.slice(0, s0) + before + mid + after + value.slice(s1);
    area.focus();
    area.setSelectionRange(s0 + before.length, s0 + before.length + mid.length);
    set({ [key]: area.value });
  };
  const line = (prefix) => {
    const { selectionStart: s0, value } = area;
    const at = value.lastIndexOf('\n', s0 - 1) + 1;
    area.value = value.slice(0, at) + prefix + value.slice(at);
    set({ [key]: area.value });
  };
  const words = String(b[key] ?? '').trim().split(/\s+/).filter(Boolean).length;
  return h('div', { class: 'lx-field' }, h('span', {}, label),
    canEdit && h('div', { class: 'tc-doc-bar', role: 'toolbar', 'aria-label': t('learn.main.formatting') },
      h('button', { type: 'button', title: t('learn.main.bold'), 'aria-label': t('learn.main.bold'), onclick: () => wrap('**') }, h('b', {}, 'B')),
      h('button', { type: 'button', title: t('learn.main.italic'), 'aria-label': t('learn.main.italic'), onclick: () => wrap('*') }, h('i', {}, 'I')),
      h('button', { type: 'button', title: t('learn.main.heading'), 'aria-label': t('learn.main.heading'), onclick: () => line('## ') }, 'H'),
      h('button', { type: 'button', title: t('learn.main.bulletList'), 'aria-label': t('learn.main.bulletList'), onclick: () => line('- ') }, icon('listBullets', 13)),
      h('button', { type: 'button', title: t('learn.main.numberedList'), 'aria-label': t('learn.main.numberedList'), onclick: () => line('1. ') }, icon('listNumbers', 13)),
      h('button', { type: 'button', title: t('learn.main.quote'), 'aria-label': t('learn.main.quote'), onclick: () => line('> ') }, icon('quotes', 13)),
      h('button', { type: 'button', title: t('learn.main.link'), 'aria-label': t('learn.main.link'), onclick: () => wrap('[', '](https://)', t('learn.tpl.linkText')) }, icon('link', 13)),
      h('span', { class: 'tc-grow' }),
      h('small', {}, words > 400 ? t('learn.main.wordsLong', { n: words }) : t('learn.main.wordsN', { n: words }))),
    area);
}

/**
 * The lesson builder (lite): a lesson as a short run of sections. Text,
 * a picture, a callout, a question to think about, a video. The words are
 * kept in the block's body too, so the checks and Learn read them as before.
 */
const SECTION_KINDS = [
  { id: 'text', label: t('learn.main.text'), icon: 'alignLeft' },
  { id: 'image', label: t('learn.main.picture'), icon: 'image' },
  { id: 'callout', label: t('learn.main.callout'), icon: 'lightbulb' },
  { id: 'question', label: t('learn.main.thinkAbout'), icon: 'question' },
  { id: 'video', label: t('learn.main.video'), icon: 'video' },
];
function LessonBuilder(b, set) {
  const secs = lessonSections(b);
  const put = (list, note) => set({
    body: list.filter((x) => x.kind === 'text').map((x) => x.text ?? '').join('\n\n'),
    settings: { ...b.settings, sections: list, images: list.filter((x) => x.kind === 'image' && x.src).map((x) => ({ src: x.src, alt: x.alt ?? '', decorative: !!x.decorative })) },
  }, note);
  const patch = (i, p) => put(secs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i, d) => { const l = [...secs]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); put(l); };
  const addSec = (kind) => put([...secs, { id: `sec_${Math.random().toString(36).slice(2, 8)}`, kind, text: '', src: '', alt: '' }], `${SECTION_KINDS.find((k) => k.id === kind).label} added`);
  return h('div', { class: 'lx-field tc-lesson' }, h('span', {}, t('learn.main.lessonBuilder', { num: n(secs.length, 'section') })),
    secs.length ? h('ol', { class: 'tc-secs' }, secs.map((x, i) => {
      const k = SECTION_KINDS.find((y) => y.id === x.kind) ?? SECTION_KINDS[0];
      let bodyEl;
      if (x.kind === 'image') bodyEl = h('div', { class: 'lx-row' }, field(t('learn.main.pictureAddress'), text(x.src, (v) => patch(i, { src: v }), { placeholder: '/media/photos/…' })), field(t('learn.main.altText'), text(x.alt, (v) => patch(i, { alt: v }), { placeholder: t('learn.main.whatItShows') })));
      else if (x.kind === 'video') bodyEl = h('div', { class: 'lx-row' }, field(t('learn.main.videoLink'), text(x.src, (v) => patch(i, { src: v }), { type: 'url', placeholder: 'https://' })), field(t('learn.main.caption'), text(x.text, (v) => patch(i, { text: v }))));
      else bodyEl = h('textarea', { class: 'textarea textarea-sm', rows: x.kind === 'text' ? 4 : 2, disabled: !canEdit, value: x.text ?? '', placeholder: x.kind === 'callout' ? t('learn.main.somethingToRemember') : x.kind === 'question' ? t('learn.main.aQuestionToSitWith') : t('learn.main.aShortParagraphOrTwo'), onchange: (e) => patch(i, { text: e.target.value }) });
      return h('li', { class: `tc-sec k-${x.kind}` },
        h('header', {}, icon(k.icon, 13), h('b', {}, k.label), h('span', { class: 'tc-grow' }),
          canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', disabled: i === 0, 'aria-label': t('learn.main.moveUp'), onclick: () => move(i, -1) }, icon('chevronUp', 12)),
          canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', disabled: i === secs.length - 1, 'aria-label': t('learn.main.moveDown'), onclick: () => move(i, 1) }, icon('chevronDown', 12)),
          canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.removeSection'), onclick: () => put(secs.filter((_, j) => j !== i)) }, icon('trash', 12))),
        bodyEl);
    })) : h('p', { class: 'lx-note' }, t('learn.main.emptySoFarStartWith')),
    canEdit && h('div', { class: 'tc-sec-add' }, h('small', {}, t('learn.main.add')), SECTION_KINDS.map((k) => h('button', { type: 'button', class: 'btn btn-xs', onclick: () => addSec(k.id) }, icon(k.icon, 12), k.label))));
}

/** The slideshow editor (lite): pick a show, see its slides, leave a note per slide. The show itself is made in the Studio. */
function ShowEditor(b, set) {
  const episodes = Object.values(podcasts?.episodes ?? {}).sort((x, y) => (y.publishedAt ?? '').localeCompare(x.publishedAt ?? ''));
  const ep = b.ref?.id ? podcasts?.episodes?.[b.ref.id] : null;
  const slides = (ep?.show?.slides ?? ep?.slides ?? []).length ? (ep.show?.slides ?? ep.slides).map((s, i) => ({ title: s.title ?? s.text ?? t('learn.main.slide', { num: String(i + 1) }) }))
    : [t('learn.main.title'), t('learn.main.theQuestion'), t('learn.main.whatWeFound'), t('learn.main.oneStory'), t('learn.main.whatItMeans'), t('learn.main.thanks')].map((title) => ({ title }));
  const notes = b.settings?.slideNotes ?? {};
  return h('div', { class: 'lx-form' },
    field(b.type === 'slideshow' ? t('learn.main.slideshowPodcast') : t('learn.main.episode'),
      h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ ref: e.target.value ? { plugin: 'podcasts', type: 'episode', id: e.target.value } : null }) },
        h('option', { value: '' }, t('learn.main.chooseAShow')),
        b.ref && !ep && h('option', { value: b.ref.id, selected: true }, t('learn.main.notInTheStationYet', { id: b.ref.id })),
        episodes.map((e) => h('option', { value: e.id, selected: b.ref?.id === e.id }, e.title))),
      t('learn.main.showsAreMadeInThe')),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm tc-swap', onclick: () => openLinkPicker({
      items: allLinkables().filter((it) => it.ref?.type === 'episode'), only: ['show'], single: true,
      title: b.type === 'slideshow' ? t('learn.main.linkASlideshowInIts') : t('learn.main.linkAnEpisodeInIts'),
      current: () => new Set(b.ref?.id ? [`episode:${b.ref.id}`] : []),
      onPick: (it) => set({ ref: { plugin: 'podcasts', type: 'episode', id: it.ref.id } }, t('learn.tpl.nowLinkedTo', { title: it.title })),
    }) }, icon('swap', 14), b.ref ? t('learn.main.linkADifferentOne') : t('learn.main.findOne')),
    b.type === 'slideshow' && h('div', { class: 'lx-field' }, h('span', {}, ep ? t('learn.main.slides') : t('learn.main.slidesSample')),
      h('ol', { class: 'tc-slides' }, slides.map((sl, i) => h('li', {},
        h('span', { class: 'tc-slide-thumb', 'aria-hidden': 'true' }, String(i + 1)),
        h('div', {}, h('b', {}, sl.title),
          h('input', { class: 'input input-xs', disabled: !canEdit, value: notes[i] ?? '', placeholder: t('learn.main.aNoteOrQuestionFor'), onchange: (e) => set({ settings: { ...b.settings, slideNotes: { ...notes, [i]: e.target.value } } }) })))))),
    DocEditor(b, set, { label: t('learn.main.introduceIt'), rows: 3 }));
}

function CardsField(b, set) {
  const cards = b.settings?.cards ?? [];
  const put = (list) => set({ settings: { ...b.settings, cards: list } });
  return h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.cards', { n: cards.length })),
    h('ol', { class: 'tc-cardlist' }, cards.map((cd, i) => h('li', {},
      text(cd.front, (v) => put(cards.map((x, j) => (j === i ? { ...x, front: v } : x))), { placeholder: t('learn.main.frontAWordOrQuestion') }),
      text(cd.back, (v) => put(cards.map((x, j) => (j === i ? { ...x, back: v } : x))), { placeholder: t('learn.main.backTheAnswer') }),
      canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.removeCard'), onclick: () => put(cards.filter((_, j) => j !== i)) }, icon('trash', 12))))),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => put([...cards, { front: '', back: '' }]) }, icon('plus', 14), t('learn.main.addACard')));
}

function PollField(b, set) {
  const opts = b.settings?.options ?? ['', ''];
  const put = (list) => set({ settings: { ...b.settings, options: list } });
  return h('div', { class: 'lx-form' },
    field(t('learn.main.theQuestion'), text(b.body, (v) => set({ body: v }), { placeholder: t('learn.main.eGWhichOfThese') })),
    h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.choices')),
      h('ol', { class: 'tc-cardlist' }, opts.map((o, i) => h('li', {}, text(o, (v) => put(opts.map((x, j) => (j === i ? v : x))), { placeholder: t('learn.main.choice', { num: String(i + 1) }) }),
        canEdit && opts.length > 2 && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.removeChoice'), onclick: () => put(opts.filter((_, j) => j !== i)) }, icon('trash', 12))))),
      canEdit && opts.length < 8 && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => put([...opts, '']) }, icon('plus', 14), t('learn.main.addAChoice'))),
    h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: b.settings?.showResults !== false, onchange: (e) => set({ settings: { ...b.settings, showResults: e.target.checked } }) }), t('learn.main.showEveryoneTheResultsAfter')));
}

function ScenarioField(b, set) {
  const ch = b.settings?.choices ?? [{ text: '', outcome: '' }, { text: '', outcome: '' }];
  const put = (list) => set({ settings: { ...b.settings, choices: list } });
  return h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.whatCouldTheyDoOne')),
    h('ol', { class: 'tc-cardlist' }, ch.map((x, i) => h('li', {},
      text(x.text, (v) => put(ch.map((y, j) => (j === i ? { ...y, text: v } : y))), { placeholder: t('learn.main.choice', { num: String(i + 1) }) }),
      text(x.outcome, (v) => put(ch.map((y, j) => (j === i ? { ...y, outcome: v } : y))), { placeholder: t('learn.main.whatHappens') }),
      canEdit && ch.length > 2 && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.removeChoice'), onclick: () => put(ch.filter((_, j) => j !== i)) }, icon('trash', 12))))),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => put([...ch, { text: '', outcome: '' }]) }, icon('plus', 14), t('learn.main.addAChoice')));
}

/** A learner's-eye view of the block, updated as you type. */
function LearnerPreview(c, b) {
  const tt = blockType(b.type);
  const tone = c.tracks.find((x) => x.id === b.trackId)?.tone ?? '#888';
  const head = h('div', { class: 'tc-pv-head', style: `--tone:${tone}` }, h('span', {}, icon(tt.icon, 14)), h('small', {}, `${tt.label}${b.minutes ? ` · ${t('learn.tpl.aboutMin', { n: b.minutes })}` : ''}${b.required ? '' : ` · ${t('learn.tpl.optional')}`}`));
  let bodyEl;
  if (b.type === 'lesson') {
    bodyEl = lessonSections(b).map((x) => x.kind === 'image' ? (x.src ? h('img', { src: x.src, alt: x.decorative ? '' : x.alt ?? '' }) : h('div', { class: 'tc-pv-ph' }, icon('image', 18), t('learn.main.aPicture')))
      : x.kind === 'video' ? h('div', { class: 'tc-pv-ph' }, icon('video', 18), x.text || t('learn.main.aVideo'))
        : x.kind === 'callout' ? h('div', { class: 'tc-pv-callout' }, icon('lightbulb', 14), h('div', {}, Markdown(x.text || '…')))
          : x.kind === 'question' ? h('div', { class: 'tc-pv-question' }, h('b', {}, t('learn.main.thinkAbout')), h('p', {}, x.text || '…'))
            : h('div', { class: 'tc-pv-text' }, Markdown(x.text || '')));
  } else if (b.type === 'weave') {
    bodyEl = WeavePreview(b);
  } else if (b.type === 'slideshow') {
    bodyEl = [h('div', { class: 'tc-pv-show' }, icon('play', 22), h('span', {}, b.ref ? t('learn.main.theSlideshowPlaysHere') : t('learn.main.chooseAShow2'))), b.body && Markdown(b.body)];
  } else if (['quiz', 'exam'].includes(b.type)) {
    bodyEl = (b.settings?.questions ?? []).slice(0, 3).map((q, i) => h('div', { class: 'tc-pv-q' }, h('b', {}, `${i + 1}. ${q.q || t('learn.main.aQuestion')}`), h('ul', {}, q.options.map((o) => h('li', {}, o || '…')))));
  } else if (b.type === 'poll') {
    bodyEl = [h('b', {}, b.body || t('learn.main.aQuestion')), h('ul', { class: 'tc-pv-poll' }, (b.settings?.options ?? []).map((o) => h('li', {}, o || '…')))];
  } else if (b.type === 'flashcards') {
    const cd = b.settings?.cards?.[0];
    bodyEl = h('div', { class: 'tc-pv-card' }, h('b', {}, cd?.front || t('learn.main.frontOfACard')), h('small', {}, t('learn.main.tapToTurn', { cards: n(b.settings?.cards?.length ?? 0, 'card') })));
  } else {
    bodyEl = b.body ? h('div', { class: 'tc-pv-text' }, Markdown(b.body)) : h('p', { class: 'lx-note' }, t('learn.main.nothingWrittenYet'));
  }
  return h('div', { class: 'tc-pv' }, head, h('h3', {}, b.title), bodyEl, AlsoHere(b));
}

/** What learners see under a block: the things linked to it. */
const AlsoHere = (b) => (b.assets?.length ? h('aside', { class: 'ln-also' }, h('h4', {}, icon('link', 13), t('learn.main.alsoInThisBlock')),
  h('ul', {}, b.assets.map((a) => h('li', {}, icon(a.icon ?? 'file', 14), a.href ? h('a', { href: a.href, target: '_blank', rel: 'noopener' }, a.title) : h('span', {}, a.title), h('small', {}, a.kind ?? ''))))) : null);

function WhiteboardField(c, b, set) {
  const board = b.ref?.plugin === 'collab' ? b.ref : null;
  return h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.whiteboardCollabComingSoon')),
    h('div', { class: 'lx-row' },
      field(t('learn.main.template'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ settings: { ...b.settings, template: e.target.value } }) }, options(TEMPLATES, b.settings?.template ?? 'blank'))),
      canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { const brd = createBoard({ title: b.title, template: b.settings?.template, cartridgeId: c.id, blockId: b.id }); set({ ref: { plugin: 'collab', type: 'board', id: brd.id } }, t('learn.tpl.boardMade')); } }, icon('brush', 14), board ? t('learn.main.makeANewBoard') : t('learn.main.makeTheBoard'))),
    h('small', {}, board ? t('learn.main.boardMock', { id: board.id, template: templateLabel(b.settings?.template) }) : t('learn.main.collabIsDashisWhiteboardPlugin')));
}

function QuestionsField(b, set) {
  const qs = b.settings?.questions ?? [];
  const put = (list) => set({ settings: { ...b.settings, questions: list } });
  return h('div', { class: 'lx-field' }, h('span', {}, t('learn.main.questions', { n: qs.length })),
    h('ol', { class: 'tc-qs' }, qs.map((q, i) => h('li', {},
      text(q.q, (v) => put(qs.map((x, j) => (j === i ? { ...x, q: v } : x))), { placeholder: t('learn.main.theQuestion') }),
      h('div', { class: 'tc-opts' }, q.options.map((o, k) => h('label', {},
        h('input', { type: 'radio', name: `q-${b.id}-${i}`, disabled: !canEdit, checked: q.answer === k, title: t('learn.main.theRightAnswer'), onchange: () => put(qs.map((x, j) => (j === i ? { ...x, answer: k } : x))) }),
        text(o, (v) => put(qs.map((x, j) => (j === i ? { ...x, options: x.options.map((y, m) => (m === k ? v : y)) } : x))))))),
      canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => put(qs.filter((_, j) => j !== i)) }, icon('trash', 12), t('learn.main.removeQuestion'))))),
    canEdit && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => put([...qs, { q: '', options: ['', '', ''], answer: 0 }]) }, icon('plus', 14), t('learn.main.addAQuestion')));
}


/* ------------------------------------------------------------- the Lyceum */

/** What we've shared (from the server), so a cartridge's settings know if it's on the shelf. */
let lyceumMine = null;
let lyceumShelf = null;
const lyApi = async (method, url, body) => {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? t('learn.main.theServerSaid', { status: res.status }));
  return out;
};

/** Settings → Share in the Lyceum: an open licence, a subject or two, then share (or update, or take down). */
function LyceumShare(cid, redraw) {
  const c = doc.cartridges[cid];
  const box = h('section', { class: 'lx-field tc-lyceum' }, h('span', {}, t('learn.main.shareInTheLyceum')));
  if (c.adaptedFrom) box.append(h('p', { class: 'small tc-credit' }, icon('sec-lyceum', 13), ' ', c.adaptedFrom.credit ? t('learn.main.adaptedFromCredit', { from: c.adaptedFrom.credit }) : t('learn.main.adaptedFromTitle', { title: c.adaptedFrom.title }), c.adaptedFrom.lyceumId && linkTo('lyceum') ? [' ', h('a', { href: linkTo('lyceum', `#cart/${c.adaptedFrom.lyceumId}`) }, t('learn.main.seeTheOriginal'))] : null));
  if (!isHosted() || !linkTo('lyceum')) { box.append(h('small', {}, t('learn.main.sharingWorksOnTheHosted'))); return box; }
  if (!lyceumMine) {
    box.append(h('small', {}, t('learn.main.checkingTheShelf')));
    Promise.all([lyApi('GET', '/api/lyceum/mine'), lyApi('GET', '/api/lyceum/carts')]).then(([m, s]) => { lyceumMine = m.carts; lyceumShelf = s.carts; redraw(); }).catch(() => { lyceumMine = []; lyceumShelf = []; redraw(); });
    return box;
  }
  const shared = lyceumMine.find((x) => x.cartridgeId === cid);
  const pick = { licence: LICENCES.some((l) => l.id === c.licence) ? c.licence : t('learn.lyceum.ccBy40'), subjects: [...(shared?.subjects ?? [])], level: shared?.level ?? 'intro', next: [...(shared?.next ?? [])], badge: shared ? !!shared.badge : true };
  const problems = h('ul', { class: 'small tc-ly-problems' });
  const showProblems = () => { const r = shareCheck(doc.cartridges[cid], pick); problems.replaceChildren(...r.problems.map((p) => h('li', {}, p))); shareBtn.disabled = !canEdit || !r.ok; };
  const subjects = h('div', { class: 'tc-ly-subjects', role: 'group', 'aria-label': t('learn.main.subjectsUpToFour') }, SUBJECTS.map((sub) => h('label', { class: 'lx-check' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', disabled: !canEdit, checked: pick.subjects.includes(sub.id), onchange: (e) => {
      if (e.target.checked && pick.subjects.length >= 4) { e.target.checked = false; toast(t('learn.main.upToFourSubjects')); return; }
      pick.subjects = e.target.checked ? [...pick.subjects, sub.id] : pick.subjects.filter((x) => x !== sub.id);
      showProblems();
    } }), sub.label)));
  const others = (lyceumShelf ?? []).filter((x) => x.id !== shared?.id && x.cartridgeId !== cid);
  const shareBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: async () => {
    if (doc.cartridges[cid].licence !== pick.licence) setCartridge(updateCartridge(doc.cartridges[cid], { licence: pick.licence }));
    try {
      const out = await lyApi('POST', '/api/lyceum/share', { cartridgeId: cid, ...pick });
      lyceumMine = [out, ...lyceumMine.filter((x) => x.id !== out.id)];
      toast(shared ? t('learn.main.updatedInTheLyceumVersion', { version: out.version }) : t('learn.main.sharedInTheLyceum'));
      redraw();
    } catch (err) { toast(err.message, 'error'); }
  } }, icon('upload', 14), shared?.status === 'open' ? t('learn.main.shareTheNewVersion') : t('learn.main.shareInTheLyceum'));
  box.append(
    shared ? h('p', { class: 'small' }, shared.status === 'open' ? t('learn.main.onShelfVersion', { version: shared.version, copies: n(shared.copies, 'copy') }) + ' ' : t('learn.main.takenOffTheShelfShare'), h('a', { href: linkTo('lyceum', `#cart/${shared.id}`) }, t('learn.main.openInTheLyceum'))) : h('small', {}, t('learn.main.anyoneCanReadAShared')),
    h('div', { class: 'lx-row' },
      field(t('learn.main.licence'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => { pick.licence = e.target.value; showProblems(); } }, options(licencesFor(c.adaptedFrom?.licence).map((l) => ({ id: l.id, label: l.label })), pick.licence)), LICENCES.find((l) => l.id === pick.licence)?.blurb),
      field(t('learn.main.level'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => { pick.level = e.target.value; } }, options(LY_LEVELS, pick.level))),
      field(t('learn.main.followsOnToOptional'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => { pick.next = e.target.value ? [e.target.value] : []; } }, options([{ id: '', label: t('learn.main.nothingYet') }, ...others.map((x) => ({ id: x.id, label: `${x.title} (${x.org?.name ?? ''})` }))], pick.next[0] ?? '')), t('learn.main.aCartOnTheShelf'))),
    field(t('learn.main.subjects'), subjects),
    h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', name: 'ly-badge', disabled: !canEdit, checked: pick.badge, onchange: (e) => { pick.badge = e.target.checked; } }),
      t('learn.main.anyoneCanEarn', { name: c.credential?.name || c.title })),
    problems,
    h('div', { class: 'lx-row' }, shareBtn,
      shared?.status === 'open' && canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: async () => {
        if (!(await uiConfirm(t('learn.main.takeItOffTheShelf')))) return;
        try { const out = await lyApi('POST', `/api/lyceum/carts/${shared.id}/withdraw`); lyceumMine = lyceumMine.map((x) => (x.id === out.id ? out : x)); toast(t('learn.main.takenOffTheShelf')); redraw(); } catch (err) { toast(err.message, 'error'); }
      } }, t('learn.main.takeDown'))));
  showProblems();
  return box;
}

/** teach.html#lyceum/<id>: copy a shared cart into a new draft here, keeping the credit. */
function fromLyceum(id) {
  main.replaceChildren(h('div', { class: 'lx-wrap' }, tabs('home'), h('p', { class: 'muted' }, t('learn.main.copyingFromTheLyceum'))));
  if (!canEdit) { toast(t('learn.main.copyingNeedsPermissionToChange'), 'error'); location.hash = '#home'; return; }
  lyApi('GET', `/api/lyceum/carts/${encodeURIComponent(id)}`).then((cart) => {
    const by = /** @type {any} */ (currentWho(org)).staffId ?? null;
    const c = copyOf(cart, { by });
    setCartridge(c, t('learn.main.copiedFromTheLyceumIts', { title: c.title, attribution: attribution(cart) }));
    lyApi('POST', `/api/lyceum/carts/${encodeURIComponent(id)}/copied`).catch(() => {});
    location.replace(`#c/${c.id}`);
  }).catch((err) => { toast(err.message, 'error'); location.hash = '#home'; });
}

function openSettings(cid) {
  drawer?.close();
  const draw = () => {
    const c = doc.cartridges[cid];
    const set = (patch, note) => { setCartridge(updateCartridge(doc.cartridges[cid], patch), note); render(); drawer?.setBody(draw()); drawer?.setTitle(doc.cartridges[cid].title, t('learn.main.cartridgeSettings')); };
    return h('div', { class: 'lx-form' },
      field(t('learn.main.title'), text(c.title, (v) => set({ title: v || t('learn.tpl.untitledCartridge') }))),
      field(t('learn.main.subtitle'), text(c.subtitle, (v) => set({ subtitle: v }))),
      field(t('learn.main.summary'), h('textarea', { class: 'textarea textarea-sm', rows: 3, disabled: !canEdit, value: c.summary ?? '', onchange: (e) => set({ summary: e.target.value }) }), t('learn.main.learnersSeeThisInThe')),
      h('div', { class: 'lx-row' },
        field(t('learn.main.kind'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ kind: e.target.value }) }, options(KINDS, c.kind))),
        field(t('learn.main.pacing'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ pacing: e.target.value }) }, options([{ id: 'cohort', label: t('learn.main.togetherOnTheRunsDates') }, { id: 'self', label: t('learn.main.selfPacedFromEachLearners') }], c.pacing)))),
      h('div', { class: 'lx-row' },
        field(t('learn.main.day0TheStart'), h('input', { type: 'date', class: 'input input-sm', disabled: !canEdit, value: c.run.start, onchange: (e) => e.target.value && set({ run: { ...c.run, start: e.target.value } }) }), t('learn.main.moveTheWholeRunBlocks')),
        field(t('learn.main.hoursAWeekPromised'), h('input', { type: 'number', min: '0.5', step: '0.5', class: 'input input-sm', disabled: !canEdit, value: String(c.hoursPerWeek), onchange: (e) => set({ hoursPerWeek: Math.max(0.5, Number(e.target.value) || 3) }) }))),
      h('div', { class: 'lx-row' },
        field(t('learn.main.preStartDays'), h('input', { type: 'number', min: '0', max: '60', class: 'input input-sm', disabled: !canEdit, value: String(c.span.pre), onchange: (e) => set({ span: { ...c.span, pre: Math.max(0, Number(e.target.value) || 0) } }) })),
        field(t('learn.main.inSessionWeeks'), h('input', { type: 'number', min: '1', max: '52', class: 'input input-sm', disabled: !canEdit, value: String(Math.round(c.span.length / 7)), onchange: (e) => set({ span: { ...c.span, length: Math.max(1, Number(e.target.value) || 1) * 7 } }) })),
        field(t('learn.main.postEndDays'), h('input', { type: 'number', min: '0', max: '60', class: 'input input-sm', disabled: !canEdit, value: String(c.span.post), onchange: (e) => set({ span: { ...c.span, post: Math.max(0, Number(e.target.value) || 0) } }) }))),
      h('div', { class: 'lx-row' },
        field(t('learn.main.whoCanSeeIt'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ visibility: e.target.value }) }, options([{ id: 'org', label: t('learn.main.peopleInTheOrganisation') }, { id: 'public', label: t('learn.main.anyoneAnOpenOffering') }], c.visibility === 'lyceum' ? 'public' : c.visibility))),
        field(t('learn.main.licence'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ licence: e.target.value }) }, options([...licencesFor(c.adaptedFrom?.licence).map((l) => ({ id: l.id, label: l.label })), ...(c.adaptedFrom ? [] : [{ id: t('learn.main.allRightsReserved'), label: t('learn.main.allRightsReserved') }])], c.licence)))),
      h('section', { class: 'lx-field' }, h('span', {}, t('learn.timeline.tracks')),
        h('ul', { class: 'tc-track-list' }, c.tracks.map((tt, i) => h('li', { style: `--tone:${tt.tone}` },
          h('i', { 'aria-hidden': 'true' }), h('b', {}, tt.name), h('small', {}, trackKind(tt.kind).label),
          canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', disabled: i === 0, 'aria-label': t('learn.main.moveUp2', { name: tt.name }), onclick: () => { setCartridge(moveTrack(doc.cartridges[cid], tt.id, -1)); render(); drawer.setBody(draw()); } }, icon('chevronUp', 13)),
          canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('learn.main.edit2', { name: tt.name }), onclick: () => openTrack(cid, tt.id) }, icon('pencil', 13))))),
        canEdit && h('div', { class: 'lx-row' }, TRACK_KINDS.map((k) => h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { setCartridge(addTrack(doc.cartridges[cid], k.id), t('learn.tpl.trackAdded', { label: k.label })); render(); drawer.setBody(draw()); } }, icon('plus', 12), k.label)))),
      LyceumShare(cid, () => drawer?.setBody(draw())),
      field(t('learn.main.badgeName'), text(c.credential?.name, (v) => set({ credential: { ...c.credential, name: v } }), { placeholder: t('learn.main.eGKestrelGrantmakingVolunteer') }), c.competencies?.length ? t('learn.tpl.builds', { list: fmt.list(c.competencies.map((k) => k.name)) }) : t('learn.main.microcredentialsArriveWithStage5')),
      h('div', { class: 'lx-row' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { const blob = new Blob([exportCartridge(c)], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: `${c.title.replace(/[^\w]+/g, '-').toLowerCase()}.cartridge.json` }); a.click(); URL.revokeObjectURL(a.href); } }, icon('download', 14), t('learn.main.saveAsJson')),
        h('button', { type: 'button', class: 'btn btn-sm', title: t('learn.main.imsCommonCartridge13'), onclick: () => exportImscc(c) }, icon('download', 14), t('learn.main.commonCartridgeImscc')),
        canEdit && c.status === 'published' && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { set({ status: 'draft' }, t('learn.tpl.backToDraft')); } }, t('learn.main.unpublish')),
        canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: async () => { if (await uiConfirm(t('learn.main.deleteAndAllItsBlocks', { title: c.title }), { ok: t('learn.main.delete'), danger: true })) { const next = { ...doc.cartridges }; delete next[cid]; doc = { ...doc, cartridges: next }; save(t('learn.main.cartridgeDeleted')); drawer.close(); location.hash = '#home'; } } }, icon('trash', 14), t('learn.main.delete'))));
  };
  openDrawer({ title: doc.cartridges[cid].title, sub: t('learn.main.cartridgeSettings'), wide: true, actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => drawer.close() }, t('learn.linkPicker.done'))] });
  drawer.setBody(draw());
}

function openTrack(cid, tid) {
  drawer?.close();
  const draw = () => {
    const c = doc.cartridges[cid];
    const tt = c.tracks.find((x) => x.id === tid);
    if (!tt) return h('p', {}, t('learn.main.thatTrackIsGone'));
    const set = (patch) => { setCartridge(updateTrack(doc.cartridges[cid], tid, patch)); render(); drawer.setBody(draw()); };
    return h('div', { class: 'lx-form' },
      field(t('learn.main.name'), text(tt.name, (v) => set({ name: v || trackKind(tt.kind).label }))),
      field(t('learn.main.kind'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ kind: e.target.value }) }, options(TRACK_KINDS, tt.kind))),
      field(t('learn.main.colour'), h('div', { class: 'tc-swatches' }, WHEEL.map((w) => h('button', { type: 'button', class: tt.tone === w.hex ? 'on' : '', style: `background:${w.hex}`, 'aria-label': w.label, title: w.label, disabled: !canEdit, onclick: () => set({ tone: w.hex }) })))),
      h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!tt.muted, onchange: (e) => set({ muted: e.target.checked }) }), t('learn.main.hiddenFromLearnersWhileYou')),
      canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: async () => { const k = Object.values(c.blocks).filter((b) => b.trackId === tid).length; if (await uiConfirm(k ? t('learn.main.removeAndItsBlocks2', { name: tt.name, k }) : t('learn.main.remove3', { name: tt.name }), { ok: t('learn.main.remove'), danger: true })) { setCartridge(removeTrack(doc.cartridges[cid], tid), t('learn.main.trackRemoved')); drawer.close(); render(); } } }, icon('trash', 14), t('learn.main.removeTrack')));
  };
  openDrawer({ title: t('learn.main.track'), sub: doc.cartridges[cid].tracks.find((x) => x.id === tid)?.name, actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => drawer.close() }, t('learn.linkPicker.done'))] });
  drawer.setBody(draw());
}

function openPace(cid, pid) {
  if (!pid) return;
  drawer?.close();
  const draw = () => {
    const c = doc.cartridges[cid];
    const p = c.pace.find((x) => x.id === pid);
    if (!p) return h('p', {}, t('learn.main.thatNoteIsGone'));
    const set = (patch) => { setCartridge(updatePace(doc.cartridges[cid], pid, patch)); render(); drawer.setBody(draw()); };
    return h('div', { class: 'lx-form' },
      field(t('learn.main.note'), h('textarea', { class: 'textarea textarea-sm', rows: 3, disabled: !canEdit, value: p.text, onchange: (e) => set({ text: e.target.value }) })),
      h('div', { class: 'lx-row' },
        field(t('learn.timeline.day'), h('input', { type: 'date', class: 'input input-sm', disabled: !canEdit, value: dateOf(c.run.start, p.day), onchange: (e) => e.target.value && set({ day: dayOf(c.run.start, e.target.value) }) })),
        field(t('learn.main.for'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ to: e.target.value }) }, options([{ id: 'learners', label: t('learn.main.learners') }, { id: 'teachers', label: t('learn.main.teachers') }], p.to))),
        field(t('learn.main.send'), h('select', { class: 'select select-sm', disabled: !canEdit, onchange: (e) => set({ send: e.target.value }) }, options([{ id: 'none', label: t('learn.main.justANote') }, { id: 'email', label: t('learn.main.emailOnTheDayStage') }], p.send)))),
      canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: () => { setCartridge(removePace(doc.cartridges[cid], pid), t('learn.main.paceNoteRemoved')); drawer.close(); render(); } }, icon('trash', 14), t('learn.main.removeNote')));
  };
  openDrawer({ title: t('learn.main.paceNote'), actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => drawer.close() }, t('learn.linkPicker.done'))] });
  drawer.setBody(draw());
}

let pendingOpen = null;
addEventListener('hashchange', () => {
  drawer?.close();
  render();
  if (pendingOpen) { const [cid, bid] = pendingOpen; pendingOpen = null; openBlock(cid, bid); }
});
render();
