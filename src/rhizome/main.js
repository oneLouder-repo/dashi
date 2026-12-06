import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { rhizomeTabs } from './tabs.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { uiConfirm } from '../ui/dialog.js';
import { saveDoc, canWriteDoc, loadDoc } from '../platform/storage.js';
import { loadOrg, loadAssets, loadMaps, loadLibrary, loadPodcasts, loadStrategy, loadStudio, loadRhizome } from '../platform/docs.js';
import { loadAllMaps } from '../platform/maps.js';
import { ABCD } from '../platform/assetHub.js';
import { enabledPlugins } from '../plugins.js';
import { buildFacts, factCounts, relationsOf, searchEntities, FACT_SOURCES, ENTITY_TYPES, typeLabel } from './facts.js';
import { measureFacts, SIGNALS, BANDS } from './measures.js';
import { SETUP_STEPS, STAGE_NOW, THEMES, SECTORS, themeById, nextStep, setupDone, runStep, resetSetup, profileFromOrg, cleanProfile, sinceBaseline, snapshot, recordRun } from './setup.js';
import { RULES, ANALYSES, analysisById, ruleById, runAnalysis, describeCheck, OPS } from './rules.js';
import { tipById, SOURCES, TIPS, TIP_PACK_VERSION } from './tips.js';
import { RHIZOME_HELP, RHIZOME_HELP_ID } from './help.js';
import { loadHelp } from '../platform/help.js';
import { HELP_SHOTS } from '../help/library.js';
import { Markdown } from '../ui/markdown.js';
import { linkTo } from '../plugins.js';
import './adapters.js';
import { Rack, rackVersion } from './RackView.js';
import { Lab, LAB_EXPERIMENTS } from './LabView.js';
import { Output } from './OutputView.js'; // not Rack.js: macOS would mix it up with rack.js
import { loadTips, saveTips } from '../platform/tipsLibrary.js';
import { can } from '../platform/session.js';
import { harvest, mergeHarvest, knownTexts, approve, reject, needsRewrite, sourceLabel, readingFor } from './harvest.js';
import { HARVEST_SOURCES, harvestSourceById, resourcesFor } from './harvestSources.js';
import { locale, t } from '../i18n/index.js';

/**
 * Rhizome (Rhizome stage 1, experimental): a systems analysis toolbox.
 * Stage 1 is its foundation: the fact layer, the measures, and the
 * switch-on set-up run. The rules engine, the patcher (a modular synth
 * rack), the AI visualiser and the Claude engine build on it.
 *
 *   #home      the set-up checklist until it's done, then the signals worth a look
 *   #facts     the fact layer: what came in from each plugin, every entity and its ties
 *   #measures  the network measures, calibrated to this org, and the ABCD balance
 *   #setup     the context profile and the set-up steps, to run again
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'rhizome', org });
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');
app.classList.add('frame', 'rz-app');
let side = h('nav');
const main = h('section', { class: 'palette-main rz-main' });
app.replaceChildren(side, main);

const canSet = canWriteDoc('rhizome');
const doc = loadRhizome();
function loadDocs() {
  const maps = plugins.has('mapper') ? loadMaps() : null;
  return {
    org, maps, mapContents: maps ? loadAllMaps(maps) : {},
    assets: plugins.has('assets') ? loadAssets() : null,
    library: plugins.has('library') ? loadLibrary() : null,
    podcasts: plugins.has('podcasts') ? loadPodcasts() : null,
    strategy: plugins.has('strategy') ? loadStrategy() : null,
    studio: plugins.has('studio') ? loadStudio() : null,
    // Place's own document, read as it is (Place makes it); its adapter turns it into facts.
    place: plugins.has('place') ? loadDoc('place') : null,
    practice: plugins.has('practice') ? loadDoc('practice') : null,
    // Installed AI profiles show as assets (stage 8).
    ai: plugins.has('ai') ? loadDoc('ai') : null,
  };
}
const docs = loadDocs();
const today = new Date().toISOString().slice(0, 10);
let facts = null;
let m = null;
function rebuild() {
  facts = buildFacts(docs, { plugins });
  m = measureFacts(facts, { today });
}
rebuild();
function save(note) {
  saveDoc('rhizome', doc);
  if (note) toast(note);
}
// Opening the page with the plugin on is the first step done.
if (!doc.setup?.switchOn && canSet) { runStep(doc, 'switchOn', { docs, plugins }); save(); }
// Once set up, keep a daily snapshot so the home page can show change since the baseline.
if (setupDone(doc) && canSet && !(doc.snapshots ?? []).some((s) => s.at.slice(0, 10) === today)) { snapshot(doc, facts, m); save(); }

const n = (count, word, _plural = null) => t(`rhizome.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const route = () => {
  // Alpha 0.4: Output became Report; old #output links still land there.
  const raw = (location.hash.slice(1) || 'home').replace(/^output\b/, 'report');
  const i = raw.indexOf('/');
  return i < 0 ? [raw, ''] : [raw.slice(0, i), decodeURIComponent(raw.slice(i + 1))];
};
const sourceOf = (id) => FACT_SOURCES.find((s) => s.id === id);
const mapName = (mapId) => facts.entities[`map:${mapId}`]?.name ?? '';
/** A short line under an entity's name: what it is, and where. */
function subOf(e) {
  const bits = [typeLabel(e.type)];
  if (e.type === 'actor') bits.push(mapName(e.attrs.mapId), e.attrs.zoneLabel);
  else if (e.type === 'group') bits.push(mapName(e.attrs.mapId));
  else if (e.type === 'soar') bits[0] = t('rhizome.auto.main.soar', { quadrantLabel: e.attrs.quadrantLabel });
  else if (e.type === 'outcome') bits.push(e.attrs.lane);
  else if (e.attrs.kindLabel) bits.push(e.attrs.kindLabel);
  return bits.filter(Boolean).join(' · ');
}

function render() {
  const [view, arg] = route();
  drawSide(view);
  const scroll = main.scrollTop;
  let page;
  if (view === 'analyses') page = Analyses(arg);
  else if (view === 'tips') page = Tips(arg);
  else if (view === 'rack') page = RackPage(arg);
  else if (view === 'lab') page = LabPage(arg);
  else if (view === 'report') page = ReportPage();
  else if (view === 'about') page = About(arg);
  else if (view === 'facts') page = Facts(arg);
  else if (view === 'measures') page = Measures();
  else if (view === 'setup') page = Setup();
  else page = Home();
  main.replaceChildren(page);
  main.scrollTop = view === 'facts' ? scroll : 0;
}

function drawSide(view) {
  const fc = factCounts(facts);
  // Rack 2.0 gives the rack the room: the side nav starts folded there, and keeps its own fold.
  const rack2 = view === 'rack' && rackVersion() === '2';
  side = swapSide(side, SideNav({ label: t('rhizome.main.rhizome'), ...(rack2 ? { foldKey: 'dashi.rhizome.rack2-nav', foldDefault: true } : {}), sections: [
    { title: t('rhizome.main.rhizomeExperimental'), items: [
      { label: t('rhizome.main.home'), sub: setupDone(doc) ? t('rhizome.main.signalsWorthALook') : t('rhizome.main.finishSettingUp'), icon: 'home', href: '#home', on: view === 'home' },
      { label: t('rhizome.outputView.analyses'), sub: `${n(ANALYSES.length, 'canned analysis', 'canned analyses')} · ${n(RULES.length, 'rule')}`, icon: 'spark', href: '#analyses', on: view === 'analyses' },
      { label: t('rhizome.main.lab'), sub: t('rhizome.auto.main.experimentsConsoleAndPatches', { length: LAB_EXPERIMENTS.length }), icon: 'flask', href: '#lab', on: view === 'lab' },
      { label: t('rhizome.main.theRack'), sub: t('rhizome.auto.main.inTheLab', { x: n(Math.max(1, Object.keys(doc.patches ?? {}).length), 'patch', 'patches') }), icon: 'connect', href: '#rack', on: view === 'rack' },
      linkTo('graph') && { label: t('rhizome.main.graph'), sub: t('rhizome.main.searchLoopsHubsAndBridges'), icon: 'sec-graph', href: linkTo('graph', '#explore') },
      { label: t('rhizome.main.facts'), sub: `${n(fc.entities, 'thing')} · ${n(fc.relations, 'tie')}`, icon: 'sec-rhizome', href: '#facts', on: view === 'facts' },
      { label: t('rhizome.main.report'), sub: t('rhizome.main.everythingRhizomeFoundToPrint'), icon: 'file', href: '#report', on: view === 'report' },
      { label: t('rhizome.main.tips'), sub: t('rhizome.auto.main.readingList', { x: n(TIPS.length + (tipsDoc?.approved.length ?? 0) + Object.keys(doc.ownTips ?? {}).length, 'tip') }), icon: 'book', href: '#tips', on: view === 'tips' },
      { label: t('rhizome.main.measures'), sub: t('rhizome.main.calibratedToThisOrganisation'), icon: 'chart', href: '#measures', on: view === 'measures' },
      { label: t('rhizome.main.setUp'), sub: setupDone(doc) ? t('rhizome.main.contextProfileRunAgain') : t('rhizome.auto.main.next', { x: nextStep(doc)?.label }), icon: 'settings', href: '#setup', on: view === 'setup' },
      { label: t('rhizome.main.about'), sub: t('rhizome.main.quickReferenceAndTutorials'), icon: 'help', href: '#about', on: view === 'about' },
    ] },
    { title: t('rhizome.main.comingNext'), items: [
      { label: t('rhizome.main.claudeEngine'), sub: t('rhizome.main.inTheRackNowReal'), icon: 'eye' },
    ] },
  ] }));
}

const tabs = (current) => PluginHeader('rhizome', { tabs: rhizomeTabs('rhizome'), current });

/* ------------------------------------------------------------------ home */

function Home() {
  setCrumbs([]);
  if (!setupDone(doc)) {
    return h('div', { class: 'rz-page' }, tabs('home'),
      h('div', { class: 'rz-intro' },
        h('h2', {}, t('rhizome.main.letsGetRhizomeReadyFor'), org.name),
        h('p', {}, t('rhizome.main.rhizomeReadsYourMapsStrategy'))),
      Checklist(), Preview());
  }
  const delta = sinceBaseline(doc, m);
  const fc = factCounts(facts);
  return h('div', { class: 'rz-page' }, tabs('home'),
    h('div', { class: 'rz-stats' },
      Stat(fc.entities, 'things', delta.entities), Stat(fc.relations, 'ties'), Stat(m.counts.actors, t('rhizome.report.actorsOnMaps')), Stat(m.counts.links, t('rhizome.report.mapLinks'), delta.links),
      Stat(m.counts.assets, 'assets', delta.assets)),
    h('p', { class: 'rz-note' }, `${t('rhizome.auto.main.baseline', { slice: String(doc.baseline?.at ?? '').slice(0, 10) })} `, doc.profile ? t('rhizome.auto.main.tunedFor', { x: SECTORS.find((s) => s.id === doc.profile.sector)?.label.toLowerCase(), join: doc.profile.themes.map((tt) => themeById[tt]?.label).filter(Boolean).join(', ') }) : ''),
    // Signals with something in them first, the quiet ones after.
    Welcome(),
    h('h2', { class: 'rz-h2' }, t('rhizome.outputView.signals')),
    h('div', { class: 'rz-grid' }, SIGNALS.filter((s) => plugins.has(s.source)).sort((a, b) => !(m.lists[a.id] ?? []).length - !(m.lists[b.id] ?? []).length).map((s) => Signal(s, delta[s.id]))),
    Coming());
}

const Stat = (v, label, delta = 0) => h('div', { class: 'rz-stat' }, h('strong', {}, v.toLocaleString(locale())), h('span', {}, label),
  delta ? h('em', { class: delta > 0 ? 'up' : 'down' }, t('rhizome.auto.outputView.sinceBaseline', { x: delta > 0 ? '+' : '', delta })) : null);

/** One signal: a count, why it matters, and the first few things in it. */
function Signal(s, delta) {
  const items = m.lists[s.id] ?? [];
  const src = sourceOf(s.source);
  const rows = items.slice(0, 5).map((x) => {
    if (typeof x === 'string') return Row(x);
    if (s.id === 'oneWay') return h('li', { class: 'rz-row' }, Name(x.from), h('span', { class: 'rz-arrow' }, '→'), Name(x.to), h('small', {}, x.rel.replace('-', ' ')));
    if (s.id === 'zoneGaps') return h('li', { class: 'rz-row' }, h('span', { class: 'rz-name' }, x.kind === 'empty' ? t('rhizome.auto.main.nobodyIn', { label: x.label }) : t('rhizome.auto.main.neverLink', { label: x.label })), h('small', {}, facts.entities[x.map]?.name));
    if (s.id === 'overdue') return h('li', { class: 'rz-row' }, Name(x.id), h('small', {}, t('rhizome.main.daysLate', { num: n(x.open, 'open task'), late: x.late })));
    if (s.id === 'blockedWork') return h('li', { class: 'rz-row' }, Name(x.id), h('small', {}, t('rhizome.main.ofTasksBlocked', { blocked: x.blocked, of: x.of })));
    if (s.id === 'untestedLinks') return h('li', { class: 'rz-row' }, Name(x.from), h('span', { class: 'rz-arrow' }, '→'), Name(x.to), h('small', {}, x.confidence));
    return null;
  });
  return h('section', { class: `rz-signal${items.length ? '' : ' quiet'}`, style: `--src:${src?.id === 'mapper' ? '#3e8fa6' : src?.id === 'strategy' ? '#7b2fe8' : src?.id === 'assets' ? '#2c4fa3' : '#b05bd8'}` },
    h('header', {},
      h('span', { class: 'rz-signal-count' }, items.length.toLocaleString(locale())),
      h('div', {}, h('h3', {}, s.label), h('small', {}, icon(src?.icon ?? 'dots', 12), src?.label, delta ? ` ${t('rhizome.auto.main.sinceBaseline', { x: delta > 0 ? '+' : '', delta })}` : ''))),
    h('p', {}, s.why),
    items.length ? h('ul', { class: 'rz-rows' }, rows, items.length > 5 && h('li', { class: 'rz-more' }, t('rhizome.main.andMore', { num: String(items.length - 5) }))) : h('p', { class: 'rz-none' }, t('rhizome.main.nothingHereRightNow')));
}
const Name = (id) => {
  const e = facts.entities[id];
  return e ? h('a', { class: 'rz-name', href: `#facts/${encodeURIComponent(id)}`, title: subOf(e) }, e.name) : h('span', { class: 'rz-name' }, id);
};
const Row = (id) => {
  const e = facts.entities[id];
  if (!e) return null;
  const a = m.actors[id];
  return h('li', { class: 'rz-row' }, Name(id), h('small', {}, a ? `${mapName(e.attrs.mapId)} · ${n(a.degree, 'link')}` : subOf(e)));
};

function Coming() {
  const stages = [
    [t('rhizome.auto.main.next2'), t('rhizome.auto.main.claudeForReal'), t('rhizome.auto.main.theClaudeEngineIsIn')],
  ];
  return h('section', { class: 'rz-coming' }, h('h3', {}, t('rhizome.main.comingNext')),
    h('ol', {}, stages.map(([k, tt, d]) => h('li', {}, h('small', {}, k), h('b', {}, tt), h('span', {}, d)))));
}

/** Before set-up is done: what the fact layer already sees, so the steps feel worth it. */
function Preview() {
  const fc = factCounts(facts);
  return h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.whatRhizomeCanSeeAlready')),
    h('ul', { class: 'rz-sources' }, FACT_SOURCES.filter((s) => fc.sources[s.id]).map((s) => h('li', {},
      icon(s.icon, 16), h('b', {}, s.label), h('span', {}, `${n(fc.sources[s.id].entities, 'thing')} · ${n(fc.sources[s.id].relations, 'tie')}`)))));
}

/* -------------------------------------------------------------- set-up */

function Checklist() {
  const next = nextStep(doc);
  return h('section', { class: 'rz-panel rz-steps' },
    h('h3', {}, t('rhizome.main.setUp')),
    h('ol', {}, SETUP_STEPS.map((s) => {
      const done = doc.setup?.[s.id];
      const later = s.stage > STAGE_NOW;
      const isNext = next?.id === s.id;
      return h('li', { class: `rz-step${done ? ' done' : ''}${isNext ? ' next' : ''}${later ? ' later' : ''}` },
        h('span', { class: 'rz-step-mark', 'aria-hidden': 'true' }, done ? icon('check', 14) : later ? '·' : ''),
        h('div', {}, h('b', {}, s.label, s.optional ? h('small', {}, t('rhizome.main.optional')) : null), h('span', {}, s.blurb),
          done ? h('small', {}, t('rhizome.main.done', { slice: String(done).slice(0, 10) })) : later ? h('small', {}, t('rhizome.main.arrivesInStage', { stage: s.stage })) : null),
        isNext && canSet ? h('button', { class: 'btn btn-sm btn-primary', onclick: () => doStep(s.id) }, s.id === 'profile' ? t('rhizome.main.fillIn') : t('rhizome.labView.run')) : null,
        s.optional && !done && !later && canSet ? h('button', { class: 'btn btn-sm btn-ghost', onclick: () => doStep(s.id) }, t('rhizome.labView.run')) : null,
        done && !later && canSet && s.id !== 'switchOn' ? h('button', { class: 'btn btn-sm btn-ghost', onclick: () => doStep(s.id) }, t('rhizome.main.runAgain')) : null);
    })),
    !canSet && h('p', { class: 'rz-note' }, t('rhizome.main.askAnAdminToFinish')));
}

function doStep(id) {
  if (id === 'profile' && !doc.profile) doc.profile = profileFromOrg(org, docs.strategy);
  if (id === 'profile' && route()[0] !== 'setup') { location.hash = '#setup'; return; }
  runStep(doc, id, { docs, plugins, profile: doc.profile });
  rebuild();
  save(id === 'index' ? t('rhizome.auto.main.readInAndKeptA', { x: n(factCounts(facts).entities, 'thing') }) : id === 'calibrate' ? t('rhizome.auto.main.thresholdsSetFromYourOwn') : t('rhizome.auto.main.saved'));
  render();
}

function Setup() {
  setCrumbs([]);
  const p = doc.profile ?? profileFromOrg(org, docs.strategy);
  const draft = structuredClone(p);
  const field = (label, control, hint) => h('label', { class: 'rz-field' }, h('span', {}, label), control, hint && h('small', {}, hint));
  const ta = (key, rows = 3) => h('textarea', { class: 'textarea textarea-bordered', rows, disabled: !canSet, oninput: (e) => { draft[key] = e.target.value; } }, Array.isArray(draft[key]) ? draft[key].join('\n') : draft[key] ?? '');
  const themeChips = h('div', { class: 'rz-chips' }, THEMES.map((tt) => {
    const b = h('button', { type: 'button', class: `rz-chip${draft.themes.includes(tt.id) ? ' on' : ''}`, title: tt.blurb, disabled: !canSet, onclick: () => {
      draft.themes = draft.themes.includes(tt.id) ? draft.themes.filter((x) => x !== tt.id) : [...draft.themes, tt.id];
      b.classList.toggle('on');
    } }, tt.label);
    return b;
  }));
  const spec = h('input', { type: 'range', min: 0, max: 1, step: 0.1, value: draft.weights?.speculative ?? 1, class: 'range range-xs', disabled: !canSet, oninput: (e) => { draft.weights = { ...draft.weights, speculative: Number(e.target.value) }; specOut.textContent = `${Math.round(Number(e.target.value) * 100)}%`; } });
  const specOut = h('b', {}, `${Math.round((draft.weights?.speculative ?? 1) * 100)}%`);
  const saveProfile = () => {
    runStep(doc, 'profile', { docs, plugins, profile: cleanProfile(draft) });
    save(t('rhizome.auto.main.contextProfileSaved'));
    location.hash = '#home';
  };
  return h('div', { class: 'rz-page' }, tabs('setup'),
    h('div', { class: 'rz-two' },
      h('section', { class: 'rz-panel' },
        h('h3', {}, t('rhizome.main.contextProfile')),
        h('p', { class: 'rz-note' }, t('rhizome.main.thisTunesRhizomeToYour')),
        field(t('rhizome.main.sector'), h('select', { class: 'select select-bordered select-sm', disabled: !canSet, onchange: (e) => { draft.sector = e.target.value; } }, SECTORS.map((s) => h('option', { value: s.id, selected: s.id === draft.sector }, s.label)))),
        field(t('rhizome.main.focusAreas'), ta('focus', 4), t('rhizome.main.oneALine')),
        field(t('rhizome.outputView.whoYouServe'), ta('serves', 2)),
        field(t('rhizome.main.yourWords'), ta('words', 3), t('rhizome.main.wordsAndPhrasesYourField')),
        field(t('rhizome.main.themesThatMatter'), themeChips),
        field(t('rhizome.main.speculativeLinksCountFor'), h('div', { class: 'rz-range' }, spec, specOut), t('rhizome.main.mapLinksMarkedSpeculativeNot')),
        canSet && h('div', { class: 'rz-actions' }, h('button', { class: 'btn btn-primary btn-sm', onclick: saveProfile }, doc.setup?.profile ? t('rhizome.main.saveProfile') : t('rhizome.main.saveAndGoOn')))),
      h('div', { class: 'rz-stack' }, Checklist(),
        canSet && setupDone(doc) && h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.startAgain')),
          h('p', { class: 'rz-note' }, t('rhizome.main.runsTheWholeSetUp')),
          h('div', { class: 'rz-actions' }, h('button', { class: 'btn btn-sm btn-outline', onclick: async () => {
            if (!(await uiConfirm(t('rhizome.main.runTheSetUpAgain')))) return;
            resetSetup(doc); runStep(doc, 'switchOn', { docs, plugins }); save(t('rhizome.auto.main.setUpStartedAgain')); render();
          } }, t('rhizome.main.runSetUpAgain')))))));
}

/* ------------------------------------------------------------ analyses */

// Your own rules (made in the rack) run as one more analysis, "Your rules".
const ownAnalysis = () => (Object.keys(doc.ownRules ?? {}).length ? { own: { id: 'own', name: t('rhizome.main.yourRules'), blurb: t('rhizome.main.rulesYouBuiltInThe'), icon: 'connect', rules: Object.keys(doc.ownRules) } } : {});
const ctx = () => ({ facts, measures: m, calibration: doc.calibration ?? m.calibration, profile: doc.profile, plugins, customRules: doc.ownRules ?? {}, custom: ownAnalysis() });
const mySet = () => doc.analyses ?? ANALYSES.map((a) => a.id);
const THEME_TONE = { network: '#3e8fa6', leverage: '#7b2fe8', water: '#2c4fa3', abcd: '#ef7f2d', soar: '#4da65c', toc: '#c77deb', impact: '#e35a2c', hygiene: '#56657f', equity: '#c8432f', ai: '#2c4fa3', curriculum: '#4da65c', evaluation: '#f4a93b', place: '#3f8f6b' };

/** The welcome report: the latest run's top findings, on Home. */
function Welcome() {
  const run = doc.runs?.[0];
  if (!run) return null;
  const live = runAnalysis(mySet(), ctx(), { dismissed: doc.dismissed ?? {} });
  return h('section', { class: 'rz-panel rz-welcome' },
    h('header', { class: 'rz-welcome-head' },
      h('div', {}, h('h3', {}, run.analysis === 'welcome' ? t('rhizome.main.yourWelcomeReport') : t('rhizome.main.yourLatestFindings')),
        h('small', {}, t('rhizome.main.fromLastRun', { num: n(live.length, 'finding'), num2: n(mySet().length, 'analysis', 'analyses'), slice: String(run.at).slice(0, 10) }))),
      h('a', { class: 'btn btn-sm btn-outline', href: '#analyses' }, t('rhizome.main.seeThemAll'), icon('chevronRight', 13))),
    // The best finding from each rule, so the report shows a spread, not one rule four times.
    h('ol', { class: 'rz-findings compact' }, live.filter((f, i) => live.findIndex((x) => x.ruleId === f.ruleId) === i).slice(0, 4).map((f) => Finding(f, { compact: true }))));
}

let openWhy = null;
function Analyses(arg) {
  const A = { ...analysisById, ...ownAnalysis() };
  const current = arg === 'set' || !arg ? 'set' : arg === 'dismissed' ? 'dismissed' : A[arg] ? arg : 'set';
  setCrumbs(current === 'set' ? [] : [{ label: current === 'dismissed' ? t('rhizome.main.dismissed') : A[current].name }]);
  const findings = current === 'dismissed' ? [] : runAnalysis(current === 'set' ? mySet() : current, ctx(), { dismissed: doc.dismissed ?? {} });
  const dismissedCount = Object.keys(doc.dismissed ?? {}).length;
  const card = (a) => {
    const count = runAnalysis(a.id, ctx(), { dismissed: doc.dismissed ?? {} }).length;
    const inSet = mySet().includes(a.id);
    return h('li', { class: `rz-analysis${current === a.id ? ' on' : ''}` },
      h('a', { href: `#analyses/${a.id}` }, icon(a.icon, 16), h('span', {}, h('b', {}, a.name), h('small', {}, `${n(a.rules.length, 'rule')} · ${n(count, 'finding')}`))),
      canSet ? h('label', { class: 'rz-inset', title: t('rhizome.main.inMySet') }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: inSet, onchange: (e) => {
        doc.analyses = e.target.checked ? [...new Set([...mySet(), a.id])] : mySet().filter((x) => x !== a.id);
        save(); render();
      } }), t('rhizome.main.inMySet')) : null);
  };
  const head = current === 'set'
    ? h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.mySet')), h('p', { class: 'rz-note' }, t('rhizome.main.chosenForYourContextTick', { num: n(mySet().length, 'analysis', 'analyses') }))),
      canSet && h('button', { class: 'btn btn-sm btn-primary', onclick: () => { recordRun(doc, 'set', findings); save(t('rhizome.auto.main.ranYourSet', { x: n(findings.length, 'finding') })); render(); } }, icon('play', 14), t('rhizome.main.runMySet')))
    : current === 'dismissed'
      ? h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.dismissed')), h('p', { class: 'rz-note' }, t('rhizome.main.findingsYouPutAwayEach'))),
        canSet && dismissedCount ? h('button', { class: 'btn btn-sm btn-outline', onclick: () => { doc.dismissed = {}; save(t('rhizome.auto.main.allFindingsBroughtBack')); render(); } }, t('rhizome.main.bringThemAllBack')) : null)
      : h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, A[current].name), h('p', { class: 'rz-note' }, A[current].blurb)));
  const body = current === 'dismissed'
    ? (dismissedCount ? h('ul', { class: 'rz-rows rz-dismissed' }, Object.entries(doc.dismissed).map(([id, d]) => h('li', { class: 'rz-row' }, h('span', { class: 'rz-name' }, d.title ?? id), h('small', {}, t('rhizome.main.putAway', { slice: String(d.at).slice(0, 10) })),
      canSet ? h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { delete doc.dismissed[id]; save(t('rhizome.auto.main.broughtBack')); render(); } }, t('rhizome.main.bringBack')) : null))) : h('p', { class: 'rz-none' }, t('rhizome.main.nothingDismissed')))
    : findings.length ? h('ol', { class: 'rz-findings' }, findings.map((f) => Finding(f))) : h('p', { class: 'rz-none' }, t('rhizome.main.nothingFoundEitherAllIs'));
  return h('div', { class: 'rz-page' }, tabs('analyses'),
    h('div', { class: 'rz-analyses' },
      h('aside', { class: 'rz-panel rz-alist' },
        h('ul', {}, h('li', { class: `rz-analysis${current === 'set' ? ' on' : ''}` }, h('a', { href: '#analyses/set' }, icon('star', 16), h('span', {}, h('b', {}, t('rhizome.main.mySet')), h('small', {}, `${n(mySet().length, 'analysis', 'analyses')}`))))),
        h('h4', {}, t('rhizome.main.cannedAnalyses')),
        h('ul', {}, [...ANALYSES, ...Object.values(ownAnalysis())].map(card)),
        h('ul', {}, h('li', { class: `rz-analysis${current === 'dismissed' ? ' on' : ''}` }, h('a', { href: '#analyses/dismissed' }, icon('eyeOff', 16), h('span', {}, h('b', {}, t('rhizome.main.dismissed')), h('small', {}, n(dismissedCount, 'finding'))))))),
      h('div', { class: 'rz-stack' }, h('section', { class: 'rz-panel' }, head, body), RulesList())));
}

/** One finding: its score, the tip, what it's about, and Why?, Dismiss and Show on map. */
function Finding(f, { compact = false } = {}) {
  const rule = ruleById[f.ruleId] ?? doc.ownRules?.[f.ruleId];
  const tone = THEME_TONE[rule?.theme] ?? '#56657f';
  const first = facts.entities[f.items[0]];
  const mapHref = f.show === 'map' && first?.attrs.mapId ? linkTo('mapper', `#${f.items[0].startsWith('actor:') ? f.items[0].slice(6) : first.attrs.mapId}`) : null;
  // Things with a real-world location can be shown on Place's map (only for people who can open Place).
  const placeHref = f.placed?.length && plugins.has('place') ? linkTo('place', `#show/${f.placed.slice(0, 40).map(encodeURIComponent).join(',')}`) : null;
  const whyOpen = openWhy === f.id;
  return h('li', { class: 'rz-finding', style: `--t:${tone}` },
    h('div', { class: 'rz-score', title: t('rhizome.main.score', { score: f.score }) }, h('span', { style: `height:${Math.round(f.score * 100)}%` })),
    h('div', { class: 'rz-finding-body' },
      h('header', {}, h('b', {}, f.title), h('span', { class: 'rz-theme' }, themeById[rule?.theme]?.label ?? rule?.theme)),
      h('p', {}, f.text),
      !compact && resourcesFor(rule?.theme).length ? h('p', { class: 'rz-readmore' }, t('rhizome.outputView.readMore'), resourcesFor(rule.theme).slice(0, 2).flatMap((s, i) => [i ? ' · ' : '', ext(s.url, s.title)])) : null,
      !compact && f.items.length ? h('div', { class: 'rz-items' }, f.items.slice(0, 8).map((id) => facts.entities[id] ? h('a', { class: 'rz-item', href: `#facts/${encodeURIComponent(id)}` }, facts.entities[id].name) : null),
        f.items.length > 8 ? h('span', { class: 'rz-more' }, `+${f.items.length - 8}`) : null) : null,
      !compact && h('div', { class: 'rz-finding-actions' },
        h('button', { class: `btn btn-xs ${whyOpen ? 'btn-active' : 'btn-ghost'}`, onclick: () => { openWhy = whyOpen ? null : f.id; render(); } }, t('rhizome.main.why')),
        mapHref && h('a', { class: 'btn btn-xs btn-ghost', href: mapHref }, icon('sec-mapper', 13), t('rhizome.main.showOnMap')),
        rule?.own && rule.patchId && doc.patches?.[rule.patchId] ? h('a', { class: 'btn btn-xs btn-ghost', href: `#rack/${rule.patchId}` }, icon('connect', 13), t('rhizome.main.openInTheRack')) : null,
        placeHref && h('a', { class: 'btn btn-xs btn-ghost', href: placeHref }, icon('globe', 13), t('rhizome.main.showOnPlace')),
        canSet && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { (doc.dismissed ??= {})[f.id] = { sig: f.sig, at: new Date().toISOString(), title: f.title, text: f.text }; save(t('rhizome.main.dismissed')); render(); } }, t('rhizome.main.dismiss'))),
      !compact && whyOpen ? Why(f) : null));
}

/** Why?: the rule behind a finding, laid bare. */
function Why(f) {
  const rule = ruleById[f.ruleId] ?? doc.ownRules?.[f.ruleId];
  const w = f.why.weigh;
  const tip = tipById[f.why.tip];
  return h('div', { class: 'rz-why' },
    h('dl', {},
      h('dt', {}, t('rhizome.main.rule')), h('dd', {}, rule.name, h('code', {}, rule.id)),
      h('dt', {}, t('rhizome.main.lookedAt')), h('dd', {}, rule.from.list ? `the “${rule.from.list}” measure` : t('rhizome.auto.main.every', { typeLabel: typeLabel(rule.from.type) }), f.why.matched > 1 ? `, ${n(f.why.matched, 'match', 'matches')}` : ''),
      h('dt', {}, t('rhizome.main.when')), h('dd', {}, f.why.checks.length ? h('ul', {}, f.why.checks.map((c) => h('li', {}, c.ok ? '✓ ' : '✗ ', describeCheck(c), h('small', {}, ` ${t('rhizome.auto.main.here', { x: c.got ?? 'none' })}`)))) : t('rhizome.main.everythingInThatMeasure')),
      h('dt', {}, t('rhizome.main.weigh')), h('dd', {}, t('rhizome.main.toStart', { base: w.base }), w.terms.map((tt) => t('rhizome.auto.main.for', { part: tt.part, field: tt.field, value: tt.value })).join(''), w.themed ? t('rhizome.main.n006ForATheme') : '', w.speculative != null ? t('rhizome.auto.main.forASpeculativeLink', { speculative: w.speculative }) : '', ` = ${w.score}`),
      h('dt', {}, t('rhizome.main.say')), h('dd', {}, t('rhizome.auto.main.tip', { x: tip?.id, x2: themeById[tip?.theme]?.label ?? tip?.theme }), f.why.source ? h('small', {}, ` ${t('rhizome.main.after2', { source: f.why.source })}`) : null),
      h('dt', {}, t('rhizome.main.show')), h('dd', {}, rule.show === 'map' ? t('rhizome.main.onTheMap') : rule.show === 'geo' ? t('rhizome.auto.main.onPlacesMap') : t('rhizome.auto.main.asAList'), f.placed?.length ? ` ${t('rhizome.auto.main.withALocation', { x: n(f.placed.length, 'thing') })}` : '')));
}

let rulesAsData = false;
function RulesList() {
  return h('section', { class: 'rz-panel rz-rules' },
    h('header', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.everyRule')), h('p', { class: 'rz-note' }, t('rhizome.main.andTipPackRulesAre', { num: n(RULES.length, 'rule'), num2: n(TIPS.length, 'tip'), TIP_PACK_VERSION }))),
      h('button', { class: 'btn btn-xs btn-outline', onclick: () => { rulesAsData = !rulesAsData; render(); } }, rulesAsData ? t('rhizome.main.viewAsATable') : t('rhizome.main.viewAsData'))),
    rulesAsData ? h('pre', { class: 'rz-json' }, JSON.stringify(RULES, null, 2))
      : h('table', { class: 'rz-table' }, h('thead', {}, h('tr', {}, [t('rhizome.main.rule'), t('rhizome.main.theme'), t('rhizome.auto.outputView.looksAt'), t('rhizome.main.when'), t('rhizome.auto.main.says')].map((x) => h('th', {}, x)))),
        h('tbody', {}, RULES.map((r) => h('tr', {}, h('td', {}, h('b', {}, r.name)), h('td', {}, themeById[r.theme]?.label ?? r.theme),
          h('td', {}, r.from.list ? r.from.list : t('rhizome.auto.main.every', { typeLabel: typeLabel(r.from.type) }), r.group ? h('small', {}, t('rhizome.main.grouped')) : null),
          h('td', {}, r.when.length ? r.when.map((c) => `${c.field} ${OPS[c.op]?.label} ${c.pct ? t('rhizome.auto.main.your', { pct: c.pct }) : c.value ?? ''}`.trim()).join('; ') : '·'),
          h('td', {}, h('code', {}, r.say)))))));
}

/* ---------------------------------------------------------------- rack */

function RackPage(arg) {
  const p = doc.patches?.[arg];
  setCrumbs(p ? [{ label: p.name }] : []);
  return h('div', { class: 'rz-page rz-page-wide' }, tabs('lab'),
    Rack({ doc, save, render, ctx, canSet, toast, confirm: uiConfirm }, arg));
}

/* ----------------------------------------------------------------- lab */

function LabPage(arg) {
  // #lab/console?run=<command> opens the console with that command run (a Teach block links patches this way).
  const [sub, run = null] = arg.split('?run=');
  const x = LAB_EXPERIMENTS.find((e) => e.id === sub);
  setCrumbs(x ? [{ label: x.name }] : []);
  return h('div', { class: 'rz-page rz-page-wide' }, tabs('lab'),
    Lab({ doc, facts, save, render, canSet, toast, run }, x ? sub : null));
}

/* -------------------------------------------------------------- report */

function ReportPage() {
  setCrumbs([]);
  return h('div', { class: 'rz-page rz-page-wide' }, tabs('report'),
    Output({ ctx, doc, save, render, canSet, toast, org, tipsDoc: () => tipsDoc }));
}

/* ---------------------------------------------------------------- tips */

// The platform's tip library and review queue (the tip harvester), loaded once.
let tipsDoc = null;
const reviewer = can.editHelp();
loadTips().then((tt) => { tipsDoc = tt; if (['tips', 'home', 'analyses', 'report'].includes(route()[0])) render(); }).catch(() => { tipsDoc = { queue: [], approved: [], rejected: [], runs: [] }; });
let tipTheme = null;
const tipWords = (text) => String(text).split(/(\{\w+\})/).map((bit) => (/^\{\w+\}$/.test(bit) ? h('span', { class: 'rz-slot', title: t('rhizome.main.filledInFromWhatMatched') }, bit.slice(1, -1)) : bit));
const ThemePill = (theme) => h('span', { class: 'rz-theme', style: `--t:${THEME_TONE[theme] ?? '#56657f'}` }, themeById[theme]?.label ?? theme);
const ext = (url, label) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'rz-ext' }, label, icon('link', 11));

function Tips(arg) {
  const part = ['reading', 'own', 'queue'].includes(arg) ? arg : 'library';
  setCrumbs(part === 'library' ? [] : [{ label: { reading: t('rhizome.report.readingList'), own: t('rhizome.auto.main.yourTips'), queue: t('rhizome.main.reviewQueue') }[part] }]);
  const approved = tipsDoc?.approved ?? [];
  const own = Object.values(doc.ownTips ?? {});
  const queue = tipsDoc?.queue ?? [];
  const sub = [
    ['library', t('rhizome.auto.main.library'), TIPS.length + approved.length + own.length],
    ['reading', t('rhizome.report.readingList'), (doc.reading ?? readingFor(doc.profile)).length],
    ['own', t('rhizome.auto.main.yourTips'), own.length],
    ...(reviewer ? [['queue', t('rhizome.main.reviewQueue'), queue.length]] : []),
  ];
  return h('div', { class: 'rz-page' }, tabs('tips'),
    h('div', { class: 'rz-chips' }, sub.map(([id, label, count]) => h('a', { class: `rz-chip${part === id ? ' on' : ''}`, href: `#tips/${id}` }, `${label} ${count}`))),
    part === 'reading' ? Reading() : part === 'own' ? OwnTips() : part === 'queue' ? Queue() : Library(approved, own));
}

function Library(approved, own) {
  const all = [
    ...TIPS.map((tt) => ({ ...tt, from: t('rhizome.auto.main.builtIn'), sourceText: SOURCES[tt.source] })),
    ...approved.map((tt) => ({ ...tt, from: t('rhizome.auto.main.harvested', { slice: String(tt.approvedAt).slice(0, 10) }), sourceText: sourceLabel(tt.source) })),
    ...own.map((tt) => ({ ...tt, from: tt.visibility === 'private' ? t('rhizome.auto.main.yoursPrivate') : t('rhizome.auto.main.yoursPublic'), sourceText: tt.source })),
  ];
  const themes = THEMES.filter((tt) => all.some((x) => x.theme === tt.id));
  const shown = all.filter((tt) => !tipTheme || tt.theme === tipTheme);
  return h('section', { class: 'rz-panel' },
    h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.theTipLibrary')),
      h('p', { class: 'rz-note' }, t('rhizome.main.tipPackTheTipsThe', { TIP_PACK_VERSION })))),
    h('div', { class: 'rz-chips' },
      h('button', { class: `rz-chip${tipTheme ? '' : ' on'}`, onclick: () => { tipTheme = null; render(); } }, t('rhizome.main.all', { n: all.length })),
      themes.map((tt) => h('button', { class: `rz-chip${tipTheme === tt.id ? ' on' : ''}`, onclick: () => { tipTheme = tt.id; render(); } }, `${tt.label} ${all.filter((x) => x.theme === tt.id).length}`))),
    h('ul', { class: 'rz-tips' }, shown.map((tt) => h('li', { class: 'rz-tip', style: `--t:${THEME_TONE[tt.theme] ?? '#56657f'}` },
      h('p', {}, tipWords(tt.text)),
      h('footer', {}, ThemePill(tt.theme), h('small', {}, tt.from), tt.sourceText ? h('small', {}, t('rhizome.main.after3', { sourceText: tt.sourceText })) : null)))));
}

function Reading() {
  const picked = doc.reading ?? readingFor(doc.profile);
  const rest = HARVEST_SOURCES.filter((s) => s.url && !picked.includes(s.id));
  const card = (s) => h('li', { class: 'rz-read', style: `--t:${THEME_TONE[s.theme] ?? '#56657f'}` },
    h('div', {}, ext(s.url, s.title), h('small', {}, [s.author, s.year, s.kind].filter(Boolean).join(' · '))),
    h('p', {}, s.points?.[0] ?? ''), ThemePill(s.theme));
  return h('div', { class: 'rz-stack' },
    h('section', { class: 'rz-panel' },
      h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.yourReadingList')),
        h('p', { class: 'rz-note' }, doc.setup?.harvest ? t('rhizome.auto.main.pickedForYourThemesOn', { slice: String(doc.setup.harvest).slice(0, 10) }) : t('rhizome.main.pickedForYourThemesRun'))),
        canSet && h('button', { class: 'btn btn-sm btn-outline', onclick: () => { runStep(doc, 'harvest', { docs, plugins }); save(t('rhizome.auto.main.readingListPickedForYour')); render(); } }, doc.setup?.harvest ? t('rhizome.main.pickAgain') : t('rhizome.main.keepThisList'))),
      h('ul', { class: 'rz-reading' }, picked.map((id) => harvestSourceById[id]).filter(Boolean).map(card))),
    rest.length ? h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.moreFromTheHarvestersSources')), h('ul', { class: 'rz-reading' }, rest.map(card))) : null);
}

function OwnTips() {
  const draft = { theme: doc.profile?.themes?.[0] ?? 'network', text: '', source: '', visibility: 'public' };
  const add = () => {
    const text = draft.text.trim();
    if (!text) return toast(t('rhizome.main.writeTheTipFirst'));
    const id = `own-${Date.now().toString(36)}`;
    (doc.ownTips ??= {})[id] = { id, theme: draft.theme, text: text.slice(0, 500), source: draft.source.trim().slice(0, 200), visibility: draft.visibility, at: new Date().toISOString() };
    save(t('rhizome.auto.main.tipAdded')); render();
  };
  const list = Object.values(doc.ownTips ?? {}).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return h('div', { class: 'rz-two' },
    canSet ? h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.addATipOfYour')),
      h('p', { class: 'rz-note' }, t('rhizome.main.somethingYourOrganisationHasLearned')),
      h('label', { class: 'rz-field' }, h('span', {}, t('rhizome.main.theme')), h('select', { class: 'select select-bordered select-sm', onchange: (e) => { draft.theme = e.target.value; } }, THEMES.map((tt) => h('option', { value: tt.id, selected: tt.id === draft.theme }, tt.label)))),
      h('label', { class: 'rz-field' }, h('span', {}, t('rhizome.main.theTip')), h('textarea', { class: 'textarea textarea-bordered', rows: 3, maxlength: 500, oninput: (e) => { draft.text = e.target.value; } })),
      h('label', { class: 'rz-field' }, h('span', {}, t('rhizome.main.whereItComesFrom')), h('input', { class: 'input input-bordered input-sm', placeholder: t('rhizome.main.aPersonAProjectA'), oninput: (e) => { draft.source = e.target.value; } })),
      h('label', { class: 'rz-field rz-inline' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: true, onchange: (e) => { draft.visibility = e.target.checked ? 'public' : 'private'; } }), h('span', {}, t('rhizome.rackView.public')), h('small', {}, t('rhizome.main.publicTipsWillBeOffered'))),
      h('div', { class: 'rz-actions' }, h('button', { class: 'btn btn-sm btn-primary', onclick: add }, t('rhizome.main.addTip')))) : null,
    h('section', { class: 'rz-panel' }, h('h3', {}, n(list.length, 'tip of your own', 'tips of your own')),
      list.length ? h('ul', { class: 'rz-tips' }, list.map((tt) => h('li', { class: 'rz-tip', style: `--t:${THEME_TONE[tt.theme] ?? '#56657f'}` },
        h('p', {}, tt.text),
        h('footer', {}, ThemePill(tt.theme), tt.source ? h('small', {}, t('rhizome.main.from2', { source: tt.source })) : null,
          canSet ? h('label', { class: 'rz-vis' }, h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: tt.visibility !== 'private', onchange: (e) => { tt.visibility = e.target.checked ? 'public' : 'private'; save(e.target.checked ? t('rhizome.rackView.public') : t('rhizome.rackView.private')); render(); } }), tt.visibility === 'private' ? t('rhizome.rackView.private') : t('rhizome.rackView.public')) : h('small', {}, tt.visibility),
          canSet ? h('button', { class: 'btn btn-xs btn-ghost', onclick: async () => { if (await uiConfirm(t('rhizome.main.deleteThisTip'))) { delete doc.ownTips[tt.id]; save(t('rhizome.auto.main.deleted')); render(); } } }, t('rhizome.main.delete')) : null)))) : h('p', { class: 'rz-none' }, t('rhizome.main.noneYet'))));
}

function Queue() {
  if (!tipsDoc) return h('p', { class: 'rz-none' }, t('rhizome.main.loading'));
  const store = async (note) => { try { await saveTips(tipsDoc); toast(note); } catch (err) { toast(t('rhizome.auto.main.notSaved', { message: err.message })); } render(); };
  const distil = () => {
    const res = harvest({ known: knownTexts(tipsDoc, TIPS), rejectedIds: tipsDoc.rejected.map((r) => r.id) });
    const run = mergeHarvest(tipsDoc, res, { mode: 'offline', by: 'Rhizome' });
    store(t('rhizome.auto.main.inTheQueue', { x: n(run.added, 'new candidate') }));
  };
  const last = tipsDoc.runs?.[0];
  return h('div', { class: 'rz-stack' },
    h('section', { class: 'rz-panel' },
      h('div', { class: 'rz-ahead' }, h('div', {}, h('h3', {}, t('rhizome.main.reviewQueue')),
        h('p', { class: 'rz-note' }, t('rhizome.main.candidatesFromTheTipHarvester'))),
        h('button', { class: 'btn btn-sm btn-outline', onclick: distil }, icon('download', 14), t('rhizome.main.distilFromTheRegistry'))),
      h('p', { class: 'rz-note' }, last ? t('rhizome.auto.main.lastRunSourcesPagesFetched', { replace: String(last.at).slice(0, 16).replace('T', ' '), mode: last.mode, sources: last.sources, fetched: last.fetched, added: last.added }) : t('rhizome.main.notRunYet'),
        t('rhizome.main.forFreshExcerptsFromThe'), h('code', {}, t('rhizome.main.npmRunTipsRefreshOnline')), t('rhizome.main.onTheServer'))),
    queue().length ? h('ol', { class: 'rz-queue' }, [...queue()].sort((a, b) => (a.kind !== 'excerpt') - (b.kind !== 'excerpt') || b.score - a.score).map(Candidate)) : h('section', { class: 'rz-panel' }, h('p', { class: 'rz-none' }, t('rhizome.main.nothingWaiting'))));
  function queue() { return tipsDoc.queue ?? []; }
  function Candidate(c) {
    let text = c.text;
    let visibility = 'public';
    const warn = h('small', { class: 'rz-warn', hidden: !needsRewrite(c, text) }, t('rhizome.main.stillCloseToTheSource'));
    const ok = h('button', { class: 'btn btn-xs btn-primary', disabled: needsRewrite(c, text), onclick: () => {
      try { approve(tipsDoc, c.id, { text, visibility, by: signedName() }); store(t('rhizome.auto.main.approvedItsInTheLibrary')); } catch (err) { toast(err.message); }
    } }, t('rhizome.main.approve'));
    return h('li', { class: 'rz-panel rz-cand', style: `--t:${THEME_TONE[c.theme] ?? '#56657f'}` },
      h('header', {}, ThemePill(c.theme), h('span', { class: `rz-kind ${c.kind}` }, c.kind === 'excerpt' ? t('rhizome.main.excerptRewrite') : t('rhizome.main.fromTheRegistry')), h('small', {}, t('rhizome.main.score', { score: c.score })),
        h('small', {}, t('rhizome.main.after'), harvestSourceById[c.source]?.url ? ext(harvestSourceById[c.source].url, sourceLabel(c.source)) : sourceLabel(c.source))),
      h('textarea', { class: 'textarea textarea-bordered', rows: 2, oninput: (e) => { text = e.target.value; const bad = needsRewrite(c, text); warn.hidden = !bad; ok.disabled = bad; } }, c.text),
      warn,
      h('div', { class: 'rz-actions' },
        h('select', { class: 'select select-bordered select-xs', onchange: (e) => { visibility = e.target.value; } }, h('option', { value: 'public' }, t('rhizome.rackView.public')), h('option', { value: 'private' }, t('rhizome.rackView.private'))),
        ok,
        h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { reject(tipsDoc, c.id); store(t('rhizome.auto.main.rejected')); } }, t('rhizome.main.reject'))));
  }
}
const signedName = () => org.staff?.[Object.keys(org.staff ?? {}).find((k) => org.staff[k].userId)]?.name ?? null;

/* --------------------------------------------------------------- about */

let helpDoc = null;
loadHelp().then(({ doc: hd }) => { helpDoc = hd.sections.find((s) => s.id === RHIZOME_HELP_ID) ?? RHIZOME_HELP; if (route()[0] === 'about') render(); }).catch(() => { helpDoc = RHIZOME_HELP; });
const helpHref = (pageId) => `help.html#${RHIZOME_HELP_ID}/${pageId}`;

/** About: an immediate reference beside the work, and the same tutorials as Help. */
function About(arg) {
  // A help library saved before a page was added still gets the new built-in pages.
  const saved = helpDoc ?? RHIZOME_HELP;
  const missing = RHIZOME_HELP.pages.filter((p) => !saved.pages.some((x) => x.id === p.id));
  const section = missing.length ? { ...saved, pages: [...missing.filter((p) => p.id === 'rhizome-how'), ...saved.pages, ...missing.filter((p) => p.id !== 'rhizome-how')] } : saved;
  const page = section.pages.find((p) => p.id === arg) ?? null;
  setCrumbs(page ? [{ label: page.title }] : []);
  const flow = [[t('rhizome.main.facts'), t('rhizome.auto.main.everythingYourPluginsKnowAs'), 'sec-rhizome'], [t('rhizome.main.measures'), t('rhizome.auto.main.numbersOverTheFactsCalibrated'), 'chart'], [t('rhizome.auto.main.rules'), t('rhizome.auto.main.whenWeighSayShow'), 'spark'], [t('rhizome.auto.main.findings'), t('rhizome.auto.main.rankedTipsEachWithA'), 'check']];
  const ref = (title, rows) => h('section', { class: 'rz-panel' }, h('h3', {}, title), h('dl', { class: 'rz-ref' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
  return h('div', { class: 'rz-page' }, tabs('about'),
    h('div', { class: 'rz-intro' },
      h('h2', {}, t('rhizome.main.whatRhizomeDoes')),
      h('p', {}, t('rhizome.main.rhizomeReadsYourMapsStrategy2'))),
    h('ol', { class: 'rz-flow' }, flow.map(([tt, d, ic], i) => h('li', {}, h('span', {}, icon(ic, 16)), h('b', {}, tt), h('small', {}, d), i < flow.length - 1 ? h('i', { 'aria-hidden': 'true' }, '→') : null))),
    page
      ? h('article', { class: 'rz-panel rz-help' }, h('header', { class: 'rz-ahead' }, h('h3', {}, page.title), h('a', { class: 'btn btn-xs btn-outline', href: helpHref(page.id) }, t('rhizome.main.openInHelp'))), Markdown(page.body, { embeds: ['shot'], embed: ({ id }) => HELP_SHOTS[id] ? h('figure', { class: 'rz-shot' }, h('img', { src: `media/help/${id}.jpg`, alt: HELP_SHOTS[id], loading: 'lazy' }), h('figcaption', {}, HELP_SHOTS[id])) : null }),
        h('a', { class: 'rz-back', href: '#about' }, t('rhizome.main.quickReference')))
      : h('div', { class: 'rz-stack' },
        h('a', { class: 'rz-panel rz-how', href: '#about/rhizome-how' },
          h('div', {}, h('h3', {}, t('rhizome.main.howRhizomeThinks')), h('p', { class: 'rz-note' }, t('rhizome.main.whatHappensBetweenYourData')), h('span', { class: 'rz-how-go' }, t('rhizome.main.readTheIntroduction'))),
          h('ol', { class: 'rz-sentence', 'aria-label': t('rhizome.main.aGraphQuestionAsModules') }, [[t('rhizome.auto.main.whichThings'), t('rhizome.auto.main.factsMeasure')], [t('rhizome.auto.main.thatMeetConditions'), t('rhizome.auto.main.filterGate')], [t('rhizome.auto.main.rankedBy'), t('rhizome.main.weigh')], [t('rhizome.auto.main.andSo'), t('rhizome.main.say')]].map(([w, m]) => h('li', {}, h('b', {}, w), h('small', {}, m))))),
        h('div', { class: 'rz-two' },
        h('div', { class: 'rz-stack' },
          ref(t('rhizome.auto.main.theTabs'), [[t('rhizome.main.home'), t('rhizome.auto.main.yourWelcomeReportAndThe')], [t('rhizome.outputView.analyses'), t('rhizome.auto.main.cannedAnalysesYourSetFindings')], [t('rhizome.main.lab'), t('rhizome.auto.main.experimentsTheConsoleAndPatch')], [t('rhizome.main.facts'), t('rhizome.auto.main.everyThingRhizomeKnowsAnd')], [t('rhizome.main.measures'), t('rhizome.auto.main.theNetworkActorByActor')], [t('rhizome.main.setUp'), t('rhizome.auto.main.yourContextProfileAndThe')], [t('rhizome.main.about'), t('rhizome.auto.main.thisPage')]]),
          ref(t('rhizome.auto.main.wordsYoullSee'), [[t('rhizome.main.singlePointOfFailure'), t('rhizome.auto.main.anActorWhoseLossSplits')], [t('rhizome.auto.main.hub'), t('rhizome.auto.main.top10ForLinksFor')], [t('rhizome.report.betweenness'), t('rhizome.auto.main.howOftenAnActorSits')], [t('rhizome.auto.main.oneWayFlow'), t('rhizome.auto.main.resourcesInformationOrPowerWith')], [t('rhizome.auto.main.zoneGap'), t('rhizome.auto.main.aPartOfALens')], [t('rhizome.main.calibration'), t('rhizome.auto.main.cutOffsFromYourOwn')]]),
          ref(t('rhizome.auto.main.aRuleHasFourParts'), [[t('rhizome.main.when'), t('rhizome.auto.main.whatItLooksFor')], [t('rhizome.main.weigh'), t('rhizome.auto.main.aScoreFrom0To')], [t('rhizome.main.say'), t('rhizome.auto.main.aTipFromTheLibrary')], [t('rhizome.main.show'), t('rhizome.auto.main.onTheMapOrAs')]])),
        h('div', { class: 'rz-stack' },
          h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.tutorials')), h('p', { class: 'rz-note' }, t('rhizome.main.theSamePagesAreIn')),
            h('ul', { class: 'rz-tutorials' }, section.pages.map((p) => h('li', {}, h('a', { href: `#about/${p.id}` }, icon('book', 15), p.title), h('a', { class: 'rz-out', href: helpHref(p.id), title: t('rhizome.main.openInHelp') }, t('rhizome.main.help')))))),
          h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.yourData')), h('p', { class: 'rz-note' }, t('rhizome.main.rhizomeOnlyReadsThePlugins'))),
          h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.whereTheTipsComeFrom')), h('ul', { class: 'rz-sourcelist' }, Object.values(SOURCES).map((s) => h('li', {}, s))))))));
}

/* --------------------------------------------------------------- facts */

let factType = null;
let factQuery = '';
function Facts(arg) {
  const focus = arg && facts.entities[arg] ? arg : null;
  setCrumbs(focus ? [{ label: facts.entities[focus].name }] : []);
  const fc = factCounts(facts);
  const types = Object.keys(ENTITY_TYPES).filter((tt) => fc.types[tt]);
  const listBox = h('ul', { class: 'rz-entities' });
  const fill = () => {
    const found = searchEntities(facts, factQuery, { type: factType, limit: 300 });
    // replaceChildren turns null into the text "null" (unlike h()), so leave the note out rather than pass null.
    const rows = found.map((e) => h('li', { class: e.id === focus ? 'on' : '' },
      h('a', { href: `#facts/${encodeURIComponent(e.id)}` }, h('b', {}, e.name), h('small', {}, subOf(e)))));
    if (found.length === 300) rows.push(h('li', { class: 'rz-more' }, t('rhizome.main.showingTheFirst300Narrow')));
    if (!found.length) rows.push(h('li', { class: 'rz-more' }, t('rhizome.main.nothingMatchesThat')));
    listBox.replaceChildren(...rows);
  };
  fill();
  const search = h('input', { class: 'input input-bordered input-sm rz-search', type: 'search', placeholder: t('rhizome.main.findAThingByName'), value: factQuery, oninput: (e) => { factQuery = e.target.value; fill(); } });
  return h('div', { class: 'rz-page' }, tabs('facts'),
    h('div', { class: 'rz-sources-strip' }, FACT_SOURCES.filter((s) => fc.sources[s.id]).map((s) => h('div', { class: 'rz-stat' },
      h('strong', {}, fc.sources[s.id].entities.toLocaleString(locale())), h('span', {}, icon(s.icon, 13), ' ', s.label), h('em', {}, n(fc.sources[s.id].relations, 'tie'))))),
    h('div', { class: 'rz-chips' },
      h('button', { class: `rz-chip${factType ? '' : ' on'}`, onclick: () => { factType = null; render(); } }, t('rhizome.main.all2', { entities: fc.entities })),
      types.map((tt) => h('button', { class: `rz-chip${factType === tt ? ' on' : ''}`, onclick: () => { factType = tt; render(); } }, `${typeLabel(tt, 2)} ${fc.types[tt]}`))),
    h('div', { class: 'rz-facts' },
      h('div', { class: 'rz-panel rz-list' }, search, listBox),
      focus ? Entity(focus) : h('div', { class: 'rz-panel rz-empty' }, h('p', {}, t('rhizome.main.pickAThingToSee')))));
}

function Entity(id) {
  const e = facts.entities[id];
  const ties = relationsOf(facts, id);
  const a = m.actors[id];
  const attrs = Object.entries(e.attrs).filter(([k, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length) && !['asset', 'mapId', 'planId', 'layerId', 'zone', 'quadrant', 'centre', 'collections'].includes(k));
  const val = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v && typeof v === 'object' && 'lat' in v ? `${v.lat.toFixed(4)}, ${v.lng.toFixed(4)} (${v.precision})` : String(v));
  return h('section', { class: 'rz-panel rz-entity' },
    h('header', {}, h('small', {}, subOf(e)), h('h3', {}, e.name), h('small', {}, t('rhizome.main.from'), sourceOf(e.source)?.label ?? e.source)),
    a && h('div', { class: 'rz-measure-strip' },
      Mini(t('rhizome.auto.outputView.links'), a.degree, BANDS[a.band.degree]), Mini(t('rhizome.auto.rackView.in'), a.inDeg), Mini(t('rhizome.auto.rackView.out'), a.outDeg), Mini(t('rhizome.auto.main.between'), a.betweenness, BANDS[a.band.betweenness]),
      a.cut ? h('span', { class: 'rz-flag' }, t('rhizome.main.singlePointOfFailure')) : null),
    attrs.length ? h('dl', { class: 'rz-attrs' }, attrs.flatMap(([k, v]) => [h('dt', {}, k.replace(/([A-Z])/g, ' $1').toLowerCase()), h('dd', {}, val(v))])) : null,
    h('h4', {}, n(ties.length, 'tie')),
    ties.length ? h('ul', { class: 'rz-ties' }, ties.map((tt) => h('li', {},
      h('span', { class: 'rz-rel' }, tt.out ? tt.rel : `← ${tt.rel}`), Name(tt.other),
      h('small', {}, [tt.weight && tt.weight !== 1 ? t('rhizome.auto.main.strength', { weight: tt.weight }) : null, tt.basis, tt.confidence].filter(Boolean).join(' · '))))) : h('p', { class: 'rz-none' }, t('rhizome.main.notTiedToAnythingYet')));
}
const Mini = (label, v, band = null) => h('div', { class: 'rz-mini' }, h('b', {}, v), h('span', {}, label), band && h('small', {}, band));

/* ------------------------------------------------------------ measures */

function Measures() {
  setCrumbs([]);
  const c = doc.calibration ?? m.calibration;
  const ids = Object.keys(m.actors).sort((x, y) => m.actors[y].degree - m.actors[x].degree || m.actors[y].betweenness - m.actors[x].betweenness);
  const abcdMax = Math.max(1, ...Object.values(m.abcd));
  const cut = (label, k) => h('tr', {}, h('th', {}, label), ['p25', 'p50', 'p75', 'p90'].map((p) => h('td', {}, c[k]?.[p] ?? '·')));
  return h('div', { class: 'rz-page' }, tabs('measures'),
    h('div', { class: 'rz-two' },
      h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.calibration')),
        h('p', { class: 'rz-note' }, doc.calibration ? `Set from your own data on ${String(doc.calibration.at).slice(0, 10)}. “Few links” is at or under the 25th percentile; a hub is in the top 10%.` : t('rhizome.main.notCalibratedYetTheseAre')),
        h('table', { class: 'rz-table' }, h('thead', {}, h('tr', {}, h('th', {}), ['25%', t('rhizome.auto.main.median'), '75%', '90%'].map((x) => h('th', {}, x)))),
          h('tbody', {}, cut(t('rhizome.report.linksPerActor'), 'degree'), cut(t('rhizome.report.betweenness'), 'betweenness')))),
      h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.abcdBalance')),
        h('p', { class: 'rz-note' }, t('rhizome.main.assetsByAssetBasedCommunity')),
        h('ul', { class: 'rz-bars' }, ABCD.map((tt) => h('li', {}, h('span', {}, tt.label),
          h('span', { class: 'rz-bar', style: `--c:${tt.color}` }, h('span', { style: `width:${Math.round((100 * (m.abcd[tt.id] ?? 0)) / abcdMax)}%` })), h('b', {}, m.abcd[tt.id] ?? 0)))))),
    h('section', { class: 'rz-panel' }, h('h3', {}, t('rhizome.main.theNetworkActorByActor')),
      h('p', { class: 'rz-note' }, t('rhizome.main.linksCountEachMapLink')),
      ids.length ? h('table', { class: 'rz-table rz-net' },
        h('thead', {}, h('tr', {}, [t('rhizome.facts.actor'), t('rhizome.facts.map'), t('rhizome.auto.outputView.zone'), t('rhizome.auto.outputView.links'), t('rhizome.auto.rackView.in'), t('rhizome.auto.rackView.out'), t('rhizome.report.betweenness'), ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, ids.map((id) => {
          const e = facts.entities[id];
          const a = m.actors[id];
          return h('tr', {}, h('td', {}, Name(id)), h('td', {}, mapName(e.attrs.mapId)), h('td', {}, e.attrs.zoneLabel ?? ''),
            h('td', {}, h('span', { class: `rz-band ${a.band.degree}` }, a.degree)), h('td', {}, a.inDeg), h('td', {}, a.outDeg),
            h('td', {}, h('span', { class: `rz-band ${a.band.betweenness}` }, a.betweenness)), h('td', {}, a.cut ? h('span', { class: 'rz-flag' }, t('rhizome.main.singlePoint')) : ''));
        }))) : h('p', { class: 'rz-none' }, t('rhizome.main.noActorsOnYourMaps'))));
}

window.addEventListener('hashchange', render);
render();
