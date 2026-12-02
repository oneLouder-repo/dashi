import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, toast, Avatar, BackMark } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Drawer } from '../ui/drawer.js';
import { loadDoc, saveDoc, canWriteDoc, session } from '../platform/storage.js';
import { loadOrg, loadTeach, loadLearn } from '../platform/docs.js';
import { currentUser } from '../platform/session.js';
import { PLUGINS, enabledPlugins, linkTo } from '../plugins.js';
import { AI_TOOLS } from '../platform/pluginRegistry.js';
import { uid } from '../core/ops.js';
import { LEVELS } from './literacy.js';
import { ask, requests as listRequests, review as reviewRequest } from './ask.js';
import { STATUS_LABELS, REVIEW_DEFAULT, KEEP_DAYS_DEFAULT, KEY_MODES, costOf, scanPrompt, policyRules } from './proxy.js';
import { PACKS, PACK_TARGETS, VOCAB_NAMES, installPlan, uninstallPlan, packAllowed, packStatus } from './profiles.js';
import { uiConfirm, uiForm } from '../ui/dialog.js';
import { makeWeave, updateWeave, signOff, isSigned, weaveFacts, withInput } from './weaves.js';
import { cardsOf, mayLead, newFlag, digestOf, digestLines, newNearMiss, CAUGHT, HARM } from './rulecards.js';
import { ROLES, SELF_CHECK, ANSWERS, pathFor, withAiLiteracy, literacyOf, LITERACY_PACK } from './path.js';
import { briefingOf, monthName } from './briefing.js';
import { compileRules, contradictions, ruleText } from './rulecheck.js';
import { agreement, linesOnlyIn } from './agree.js';
import { SLIPS, SLIP_KINDS, scoreSlips, GYM, gymScore, whyOf } from './gym.js';
import { locale, t, currentLanguage, fmt } from '../i18n/index.js';

/** French for the sector profiles (src/i18n/fr/packs.js), loaded only for a French reader. */
const PACK_FR = currentLanguage() === 'fr' ? (await import('../i18n/fr/packs.js')).default : null;
/** Fields whose values the plugin reads as settings, not words: they stay as written. */
const PACK_SETTINGS = new Set(['light', 'dataAllowed', 'dataOk', 'status', 'task', 'vendor', 'dataHome', 'url', 'tool', 'example']);
/** A profile in the reader's language, so a French org installs French records (flag words gain French ones). */
function localPack(pack) {
  if (!PACK_FR) return pack;
  const tr = (s) => (typeof s === 'string' ? PACK_FR[s] ?? s : s);
  const value = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k,
    PACK_SETTINGS.has(k) ? x : k === 'words' && Array.isArray(x) ? [...new Set([...x, ...x.map((w) => PACK_FR[w]).filter(Boolean)])] : tr(x)]));
  return { ...pack, name: tr(pack.name), sector: tr(pack.sector), summary: tr(pack.summary), licence: tr(pack.licence), items: (pack.items ?? []).map((it) => ({ ...it, value: value(it.value) })) };
}
const LOCAL_PACKS = PACKS.map(localPack);

/**
 * AI (alpha 0.4, experimental): one home for AI at an organisation, where
 * AI is a collaborator in the change ecosystem, with people in charge.
 * The AI tools that were plugins of their own (AI Policy Studio, AI Use
 * Register, Prompt Commons, Plain Words) live inside it as sub-plugins.
 *
 * Prompts sent from here go through the Claude proxy (server/ai.js): checked
 * again on the server, recorded, held for a person when the settings say so,
 * and answered by the mock engine until a key is added (alpha 0.7).
 *
 *   #home      what AI is for here, and where everything is
 *   weaveAI (make): #pipes, #muse (creative pipes), #ns (the NS tools), #bench (ontology bench), #practice
 *   temperAI (guard): the rest below, plus #profiles, #rules, #briefing
 *   #check     AI literacy: look a prompt over before it goes anywhere
 *   #log       the org's prompt log (redacted text only)
 *   #review    human in the loop: prompts waiting for a person to look
 *   #tools     the AI tools inside this plugin
 *   #keys      connecting an AI provider (planned: keys live on the server, never in a document)
 *   #proxy     the plan for a Claude proxy: record, validate, scan, then send
 *
 * Its document `ai` = { id, log: { [id]: { id, at, by, text, level, findings: [ids], purpose, status, reviewer, note } },
 *                       settings: { review: 'stop' | 'care' | 'all', keepDays } }
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'ai', org });
const me = currentUser(org);
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');
app.classList.add('frame', 'ai-app');
let side = h('nav');
const main = h('section', { class: 'palette-main ai-main' });
app.replaceChildren(side, main);

const canEdit = canWriteDoc('ai');
const blank = () => ({ id: 'ai', log: {}, settings: { review: REVIEW_DEFAULT, keepDays: KEEP_DAYS_DEFAULT } });
const doc = { ...blank(), ...(loadDoc('ai') ?? {}) };
doc.settings = { ...blank().settings, ...doc.settings };
const save = (note) => { saveDoc('ai', doc); if (note) toast(note); };
const staffNames = Object.values(org.staff ?? {}).map((s) => s.name).filter(Boolean);
const nameOf = (id) => org.staff?.[id]?.name ?? t('ai.main.someone');

/*
 * Two sub-tools under one AI plugin (d, 2026-11-30): weaveAI, where people make
 * things with AI (Pipes, the NS tools, the ontology bench, practice), and
 * temperAI, where the organisation looks after how AI is used (checks, log,
 * review, profiles, rule cards, briefing, keys). Making and guarding are the
 * same job from two sides: the rules kept in temperAI are what weaveAI runs on.
 */
const GROUPS = [
  { id: 'weave', label: 'weaveAI', sub: t('ai.main.makeWithAiShapeWhat') },
  { id: 'temper', label: 'temperAI', sub: t('ai.main.lookAfterHowYourOrganisation') },
];
const TABS = [
  { id: 'home', label: t('ai.main.home'), icon: 'home' },
  { id: 'pipes', label: t('ai.main.pipes'), icon: 'flow', group: 'weave' },
  { id: 'muse', label: t('ai.main.muse'), icon: 'spark', group: 'weave' },
  { id: 'weaves', label: t('ai.main.weaves'), icon: 'seal', group: 'weave' },
  { id: 'compare', label: t('ai.compare.tab'), icon: 'swap', group: 'weave' },
  { id: 'ns', label: t('ai.main.nsTools'), icon: 'sparkle', group: 'weave' },
  { id: 'bench', label: t('ai.main.ontologyBench'), icon: 'books', group: 'weave' },
  { id: 'practice', label: t('ai.main.practice'), icon: 'sec-learn', group: 'weave' },
  { id: 'check', label: t('ai.main.checkAPrompt'), icon: 'checklist', group: 'temper' },
  { id: 'log', label: t('ai.main.promptLog'), icon: 'history', group: 'temper' },
  { id: 'review', label: t('ai.main.review'), icon: 'handshake', group: 'temper' },
  { id: 'profiles', label: t('ai.main.profiles'), icon: 'package', group: 'temper' },
  { id: 'rules', label: t('ai.main.ruleCards'), icon: 'scales', group: 'temper' },
  { id: 'briefing', label: t('ai.main.boardBriefing'), icon: 'doc', group: 'temper' },
  { id: 'usage', label: t('ai.usage.tab'), icon: 'chart', group: 'temper' },
  { id: 'tools', label: t('ai.main.aiTools'), icon: 'plug', group: 'temper', more: true },
  { id: 'keys', label: t('ai.main.keys'), icon: 'key', group: 'temper', more: true },
  { id: 'proxy', label: t('ai.main.claudeProxy'), icon: 'flow', group: 'temper', more: true },
];
/* The Lab's sub-tabs, by the AI plugin's route. */
const LAB_TAB = { pipes: 'pipes', muse: 'muse', ns: 'tools', bench: 'bench' };
const tools = () => AI_TOOLS.map((id) => PLUGINS.find((p) => p.id === id)).filter((p) => p && plugins.has(p.id));
const waiting = () => Object.values(doc.log).filter((x) => x.status === 'review');
/** What the Claude proxy has on the server: loaded when the log or review is opened. */
const proxy = { list: /** @type {any[] | null} */ (null), canReview: false, error: '', loading: false };
async function loadProxy() {
  if (proxy.loading) return;
  proxy.loading = true;
  try { const out = await listRequests(); proxy.list = out.requests; proxy.canReview = out.canReview; proxy.error = ''; } catch (e) { proxy.list = []; proxy.error = e.message; }
  proxy.loading = false;
  render();
}
const proxyHeld = () => (proxy.list ?? []).filter((r) => r.status === 'held');
const route = () => (location.hash.slice(1) || 'home').split('/')[0];
const n = (count, word, _plural = null) => t(`ai.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const when = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function render() {
  const view = TABS.some((tt) => tt.id === route()) ? route() : 'home';
  drawSide(view);
  setCrumbs([]);
  if (proxy.list === null && !proxy.loading) loadProxy();
  const pages = { home: Home, check: Check, log: Log, review: Review, tools: Tools, profiles: Profiles, rules: Rules, practice: Practice, briefing: Briefing, usage: UsageTab, keys: Keys, proxy: Proxy, pipes: Lab, muse: Lab, weaves: Weaves, compare: Compare, ns: Lab, bench: Lab };
  const group = TABS.find((tt) => tt.id === view)?.group;
  const g = GROUPS.find((x) => x.id === group);
  // The header's tabs: the open sub-tool's own, or (on Home) the two sub-tools.
  const tabs = g ? [TABS[0], ...TABS.filter((tt) => tt.group === group)]
    : [TABS[0], { id: 'weave', label: 'weaveAI', icon: 'flow', href: '#pipes' }, { id: 'temper', label: 'temperAI', icon: 'shield', href: '#check' }];
  main.classList.toggle('ai-on-lab', view in LAB_TAB);
  main.replaceChildren(h('div', { class: 'ai-page' }, PluginHeader('ai', { title: g ? t('ai.main.ai2', { label: g.label }) : undefined, tabs, current: view }), (Object.hasOwn(pages, view) ? pages[view] : Home)(view)));
  if (view in LAB_TAB) lab?.setTab(LAB_TAB[view]);
}

function drawSide(view) {
  const subs = { home: t('ai.main.aiAsACollaboratorPeople'), check: t('ai.main.lookItOverBeforeIt'), log: n(Object.keys(doc.log).length + (proxy.list?.length ?? 0), 'prompt'), review: waiting().length + proxyHeld().length ? t('ai.auto.main.waiting', { x: n(waiting().length + proxyHeld().length, 'prompt') }) : t('ai.main.nothingWaiting'), tools: n(tools().length, 'tool'), profiles: Object.keys(doc.profiles ?? {}).length ? t('ai.auto.main.installed', { x: LOCAL_PACKS.filter((p) => doc.profiles?.[p.id]).map((p) => p.name).join(', ') || t('ai.main.aPack') }) : t('ai.main.packsForYourSector'), rules: openFlags() ? t('ai.auto.main.toLookAt', { x: n(openFlags(), 'flag') }) : t('ai.main.whoLooksAfterEachRule'), practice: t('ai.main.yourLearningPathPromptGym'), pipes: t('ai.main.blocksAndPipesThatCarry'), muse: t('ai.main.constraintsPossibilitiesAndRolesFor'), weaves: Object.keys(doc.weaves ?? {}).length ? t('ai.auto.main.signedOff', { x: n(Object.values(doc.weaves).filter(isSigned).length, 'weave') }) : t('ai.main.savedPipesThatTravel'), ns: t('ai.main.theNeuroSymbolicToolsOn'), bench: t('ai.main.ontologiesSectorGuardsScopeChecks'), briefing: t('ai.main.onePageForTheBoard2'), usage: t('ai.usage.sub'), compare: t('ai.compare.sub'), keys: keyState ? keyState.label : t('ai.main.platformTurnkeyOrYourOwn'), proxy: t('ai.main.mockedUntilAKeyIs') };
  const item = (tt) => ({ label: tt.label, sub: subs[tt.id], icon: tt.icon, href: `#${tt.id}`, on: view === tt.id, badge: tt.id === 'review' && waiting().length + proxyHeld().length ? String(waiting().length + proxyHeld().length) : tt.id === 'rules' && openFlags() && leading() ? String(openFlags()) : null });
  side = swapSide(side, SideNav({ label: t('ai.main.ai'), sections: [
    { title: t('ai.main.aiExperimental'), items: [item(TABS[0])] },
    ...GROUPS.map((g) => ({ title: g.label, items: TABS.filter((tt) => tt.group === g.id).map(item) })),
    tools().length > 0 && { title: t('ai.main.aiTools'), items: tools().map((p) => ({ label: p.name, sub: p.short, icon: p.icon ?? 'plug', href: linkTo(p.id) })) },
  ].filter(Boolean) }));
}

/* ------------------------------------------------------------- weaveAI lab */
/*
 * The NS AI Lab (Pipes, the NS tools and the ontology bench) lives here now;
 * it was a tab on Home until 2026-11-30. One Lab for the page, so a pipe or a
 * question survives moving between the tabs. While Pipes is open the side nav
 * carries its tools, scenarios and Inspector, like the mapper's panel.
 */
let lab = null;
let labLoading = false;
const labHost = h('div', { class: 'ai-lab' });
let labFacts = null;
async function labContext() {
  if (!labFacts) {
    const [D, { loadAllMaps }, { buildFacts }] = await Promise.all([import('../platform/docs.js'), import('../platform/maps.js'), import('../rhizome/facts.js'), import('../rhizome/adapters.js')]);
    const on = plugins;
    const safe = (fn) => { try { return fn(); } catch { return null; } };
    const maps = on.has('mapper') ? safe(D.loadMaps) : null;
    const facts = on.has('rhizome') ? safe(() => buildFacts({
      org, maps, mapContents: maps ? loadAllMaps(maps) : {},
      assets: on.has('assets') ? D.loadAssets() : null, library: on.has('library') ? D.loadLibrary() : null, podcasts: on.has('podcasts') ? D.loadPodcasts() : null,
      strategy: on.has('strategy') ? D.loadStrategy() : null, studio: on.has('studio') ? D.loadStudio() : null, place: on.has('place') ? loadDoc('place') : null, ai: doc,
    }, { plugins: on })) : null;
    labFacts = { facts, rhizome: on.has('rhizome') ? safe(D.loadRhizome) : null };
  }
  return { ...labFacts, plugins: [...plugins], me, today: new Date().toISOString().slice(0, 10) };
}
function labSide(sections) {
  if (sections && (route() === 'pipes' || route() === 'muse')) side = swapSide(side, SideNav({ label: 'weaveAI', sections: [{ title: t('ai.main.ai'), items: [{ label: t('ai.main.aiHome'), sub: t('ai.main.weaveaiAndTemperai'), icon: 'home', href: '#home' }] }, ...sections] }));
}

/* ------------------------------------------------------------------ weaves */
/** Pipes and Muse save weaves here, and list them in their side nav. */
const weaveHooks = {
  async save(patch) {
    if (!canEdit) { toast(t('ai.main.youCanLookButNot')); return; }
    if (!patch.blocks.some((b) => b.type === 'prompt')) { toast(t('ai.main.aWeaveStartsFromA')); return; }
    const v = await uiForm({ title: t('ai.main.saveAsAWeave'), message: t('ai.main.aWeaveIsACopy'),
      fields: [{ name: 'name', label: t('ai.main.name'), required: true, placeholder: t('ai.main.plainWordsCheck') }, { name: 'purpose', label: t('ai.main.whatItIsFor'), type: 'textarea', placeholder: t('ai.main.turnsADraftIntoPlain') }], ok: t('ai.main.saveWeave') });
    if (!v) return;
    doc.weaves ??= {};
    const same = Object.values(doc.weaves).find((w) => w.name.toLowerCase() === String(v.name).trim().toLowerCase());
    const w = same ? { ...updateWeave(same, patch), purpose: String(v.purpose ?? '').trim() || same.purpose } : makeWeave(patch, { id: uid('wv'), name: v.name, purpose: v.purpose, by: me?.id ?? null });
    doc.weaves[w.id] = w;
    save(same ? `${t('ai.tpl.savedNewVersion', { name: w.name })} ${isSigned(w) ? '' : t('ai.main.itNeedsSigningOffAgain')}` : t('ai.main.savedAnAiLeadSigns', { name: w.name }));
    labSide(lab?.side());
  },
  list: () => Object.values(doc.weaves ?? {}).map((w) => ({ ...w, signed: isSigned(w) })),
};

function Weaves() {
  const all = Object.values(doc.weaves ?? {}).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const who = (id) => (id === me?.id ? 'you' : nameOf(id));
  const set = (w, patch, note) => { doc.weaves[w.id] = { ...w, ...patch }; save(note); render(); };
  const card = (w) => {
    const f = weaveFacts(w), ok = isSigned(w);
    return h('article', { class: `card ai-weave${ok ? ' signed' : ''}` },
      h('header', { class: 'ai-weave-head' }, icon('flow', 16), h('h3', {}, w.name),
        h('span', { class: `ai-weave-state ${ok ? 'ok' : 'wait'}` }, ok ? t('ai.main.signedOffBy', { who: who(w.signedBy) }) : w.signedBy ? t('ai.main.changedSinceSignOff') : t('ai.pipesUi.waitingForSignOff'))),
      w.purpose && h('p', {}, w.purpose),
      h('p', { class: 'muted small' }, t('ai.tpl.weaveRuns', { blocks: f.blocks.join(' → '), n: f.asks })),
      h('div', { class: 'ai-weave-uses' },
        h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!w.helper, disabled: !canEdit, onchange: (e) => set(w, { helper: e.target.checked }, e.target.checked ? t('ai.auto.main.offeredInTheCommandBox') : t('ai.auto.main.notInTheCommandBox')) }), t('ai.main.inTheCommandBoxType'), w.name, t('ai.main.yourWords')),
        h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!w.rack, disabled: !canEdit, onchange: (e) => set(w, { rack: e.target.checked }, e.target.checked ? t('ai.auto.main.offeredAsARackModule') : t('ai.auto.main.notInTheRack')) }), t('ai.main.asAModuleInRhizomes')),
        h('p', { class: 'muted small' }, icon('sec-learn', 12), t('ai.main.inTeachPickItIn'))),
      h('footer', { class: 'ai-weave-foot' },
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { location.hash = '#pipes'; const open = () => (lab ? lab.openPatch('pipes', w.patch, t('ai.main.opened', { name: w.name })) : setTimeout(open, 150)); setTimeout(open, 0); } }, icon('flow', 12), t('ai.main.openOnTheCanvas')),
        leading() && canEdit && !ok && h('button', { type: 'button', class: 'btn btn-xs btn-primary', onclick: async () => {
          if (!(await uiConfirm(t('ai.tpl.signOffWeave', { name: w.name, n: f.asks }), { title: t('ai.main.signOffAWeave'), ok: t('ai.main.signOff') }))) return;
          set(signOff(w, me?.id ?? 'admin'), {}, t('ai.auto.main.signedOff2', { name: w.name }));
        } }, icon('seal', 12), t('ai.main.signOff')),
        leading() && canEdit && ok && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => set(w, { signedBy: null, signedAt: null, signedHash: null }, t('ai.auto.main.signOffTakenBackFrom', { name: w.name })) }, t('ai.main.takeBackSignOff')),
        !leading() && !ok && h('span', { class: 'muted small' }, t('ai.main.anAiLeadOrThe')),
        canEdit && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: async () => { if (await uiConfirm(t('ai.main.deleteTheWeaveTeachBlocks', { name: w.name }), { danger: t('ai.main.delete') })) { delete doc.weaves[w.id]; save(t('ai.main.weaveDeleted')); render(); } } }, icon('trash', 12), t('ai.main.delete'))));
  };
  return h('div', {},
    h('p', { class: 'muted ai-lead' }, t('ai.main.aWeaveIsASaved')),
    all.length ? h('div', { class: 'ai-weaves' }, all.map(card)) : h('div', { class: 'card empty-card' }, h('p', {}, t('ai.main.noWeavesYetBuildA'))));
}

function Lab(view) {
  if (!lab && !labLoading) {
    labLoading = true;
    import('./sandbox.js').then(({ NsLab }) => {
      lab = NsLab({ ctx: labContext, profile: org.aiProfile ?? '', orgId: org.id, bare: true, tab: LAB_TAB[view] ?? 'pipes', onSide: labSide, weaves: weaveHooks });
      labHost.replaceChildren(lab.el);
      const params = new URLSearchParams(location.search);
      const q = params.get('q');
      const w = doc.weaves?.[params.get('weave') ?? ''];
      // From the command box: the weave opens with what was typed as its prompt, ready to Play.
      if (w) lab.openPatch('pipes', withInput(w, q ?? ''), t('ai.main.openedTheWeaveWithYour', { name: w.name }));
      else if (q) lab.setQuestion(q);
      if (route() in LAB_TAB) lab.setTab(LAB_TAB[route()]);
    });
  }
  return h('div', {},
    view !== 'pipes' && view !== 'muse' && h('p', { class: 'ai-lab-note muted small' }, icon('info', 13), t('ai.main.testingAndDev'), view === 'ns' ? t('ai.main.aQuestionRunsThroughThe') : t('ai.main.ontologiesPlugInHereAnd')),
    labHost);
}

/* ------------------------------------------------------------------ home */
function Home() {
  const log = Object.values(doc.log);
  return h('div', {},
    h('div', { class: 'ai-intro' },
      h('h2', {}, t('ai.main.aiAt'), org.name),
      h('p', {}, t('ai.main.aiCanBeACollaborator')),
      h('p', { class: 'ai-soon' }, icon('info', 14), t('ai.main.experimentalPromptsGoThroughDashis'))),
    h('div', { class: 'ai-stats' },
      Stat(log.length, t('ai.auto.main.promptsLogged')), Stat(waiting().length, t('ai.auto.main.waitingForReview')), Stat(log.filter((x) => x.level === 'stop').length, t('ai.auto.main.stoppedByTheChecks')), Stat(tools().length, t('ai.main.aiToolsHere'))),
    h('div', { class: 'ai-cards' },
      Card('checklist', t('ai.main.checkAPrompt'), t('ai.main.aiLiteracyAsYouType'), '#check'),
      Card('handshake', t('ai.main.humanInTheLoop'), t('ai.main.promptsTheChecksFlagWait'), '#review'),
      Card('history', t('ai.main.promptLog'), t('ai.main.whatTheOrgAsksAi'), '#log'),
      Card('flow', t('ai.main.claudeThroughDashi'), t('ai.main.thePlanPromptsRecordedChecked'), '#proxy')),
    GraphHealth(),
    tools().length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.aiTools')), ToolList()));
}

/* ----------------------------------------------------------- graph health */
let health = null;
/** The facts the NS AI tools give Claude (Rhizome's fact layer, over what this person can see), checked. */
async function loadHealth() {
  const [{ loadAssets, loadMaps, loadLibrary, loadPodcasts, loadStrategy, loadStudio }, { loadAllMaps }, { buildFacts }, { graphHealth }, { heldOf }] = await Promise.all([
    import('../platform/docs.js'), import('../platform/maps.js'), import('../rhizome/facts.js'), import('./graphHealth.js'), import('./proxy.js'), import('../rhizome/adapters.js'),
  ]);
  const on = plugins;
  const maps = on.has('mapper') ? loadMaps() : null;
  const facts = buildFacts({
    org, maps, mapContents: maps ? loadAllMaps(maps) : {},
    assets: on.has('assets') ? loadAssets() : null, library: on.has('library') ? loadLibrary() : null, podcasts: on.has('podcasts') ? loadPodcasts() : null,
    strategy: on.has('strategy') ? loadStrategy() : null, studio: on.has('studio') ? loadStudio() : null, place: on.has('place') ? loadDoc('place') : null, ai: doc,
  }, { plugins: on });
  return graphHealth(facts, { held: heldOf(on.has('mobilize') ? loadDoc('mobilize') : null) });
}
const GRADE_WORD = { good: t('ai.main.inGoodShape'), fair: t('ai.main.someWeedingToDo'), poor: t('ai.main.needsAttention') };
function GraphHealth() {
  const box = h('section', { class: 'ai-health', 'aria-live': 'polite' }, h('h2', { class: 'ai-h2' }, t('ai.main.graphHealth')),
    h('p', { class: 'muted small' }, t('ai.main.theNsAiToolsGround')));
  if (!plugins.has('rhizome')) {
    box.replaceChildren(h('h2', { class: 'ai-h2' }, t('ai.main.graphHealth')), h('p', { class: 'muted small' }, t('ai.main.switchOnRhizomeToGive')));
    return box;
  }
  const draw = (hh) => box.replaceChildren(
    h('h2', { class: 'ai-h2' }, t('ai.main.graphHealth')),
    h('p', { class: 'muted small' }, t('ai.main.theNsAiToolsGround2')),
    h('div', { class: `ai-health-top is-${hh.grade}` },
      h('div', { class: 'ai-health-score' }, h('strong', {}, String(hh.score)), h('span', {}, t('ai.main.outOf100'))),
      h('div', {}, h('b', {}, GRADE_WORD[hh.grade]), h('p', { class: 'small muted' }, `${t('ai.tpl.factsChecked', { facts: n(hh.entities, 'fact') })} ${hh.fixes.length ? t('ai.tpl.startWithFixes') : t('ai.main.nothingToFixRightNow')}`))),
    h('div', { class: 'ai-health-checks' }, hh.checks.map((c) => h('button', { type: 'button', class: 'ai-health-check', onclick: () => openHealth(c), disabled: !c.findings.length },
      h('span', { class: 'ai-health-label' }, h('b', {}, c.label), h('small', { class: 'muted' }, c.about)),
      h('span', { class: 'ai-health-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${c.score}%` })),
      h('span', { class: 'ai-health-n' }, c.findings.length ? n(c.findings.length, 'to fix', 'to fix') : t('ai.main.allClear'))))),
    hh.fixes.length > 0 && h('ol', { class: 'ai-health-fixes' }, hh.fixes.slice(0, 5).map((f) => h('li', {}, h('b', {}, f.name || t('ai.main.something')), ` · ${f.why} `, h('span', { class: 'muted' }, f.fix)))));
  if (health) draw(health);
  else loadHealth().then((hh) => { health = hh; draw(hh); }).catch(() => box.replaceChildren(h('h2', { class: 'ai-h2' }, t('ai.main.graphHealth')), h('p', { class: 'muted small' }, t('ai.main.couldntReadTheFactsJust'))));
  return box;
}
function openHealth(c) {
  Drawer({
    title: c.label, sub: t('ai.auto.main.outOf100ToFix', { score: c.score, x: n(c.findings.length, 'thing', 'things') }),
    body: h('div', {}, h('p', { class: 'small' }, c.about),
      h('ul', { class: 'ai-health-list' }, c.findings.slice(0, 200).map((f) => h('li', {},
        h('b', {}, f.name || t('ai.main.something')), f.type && h('span', { class: 'ai-chip' }, f.type),
        h('p', { class: 'small' }, f.why), h('p', { class: 'small muted' }, f.fix)))),
      c.findings.length > 200 && h('p', { class: 'muted small' }, t('ai.main.andMore', { num: String(c.findings.length - 200) }))),
  });
}
const Stat = (v, label) => h('div', { class: 'ai-stat' }, h('strong', {}, String(v)), h('span', {}, label));
const Card = (ic, title, text, href) => h('a', { class: 'ai-card', href }, icon(ic, 20), h('b', {}, title), h('span', {}, text));

/* ----------------------------------------------------------------- check */
const draft = { text: '', purpose: '' };
let lastAnswer = null;
function Check() {
  const out = h('div', { class: 'ai-result', 'aria-live': 'polite' });
  const answer = h('div', { class: 'ai-answer-slot', 'aria-live': 'polite' }, lastAnswer && Answer(lastAnswer));
  const area = h('textarea', { class: 'textarea ai-text', rows: 9, name: 'ai-prompt', placeholder: t('ai.main.writeOrPasteAPrompt'), oninput: (e) => { draft.text = e.target.value; draw(); } }, draft.text);
  const purpose = h('input', { class: 'input input-sm', name: 'ai-purpose', placeholder: t('ai.main.whatIsItForE'), value: draft.purpose, oninput: (e) => { draft.purpose = e.target.value; draw(); } });
  function draw() {
    const tt = draft.text.trim();
    if (!tt) { out.replaceChildren(h('p', { class: 'muted' }, t('ai.main.theChecksShowHereAs'))); return; }
    // The org's own policy rules (and any profile's) count here too, the same way the proxy reads them.
    const r = scanPrompt(tt, { staffNames, policy: policyRules(loadDoc('plugin/ai-policy')), purpose: draft.purpose });
    const lv = LEVELS[r.level];
    out.replaceChildren(
      h('div', { class: `ai-verdict lv-${r.level}` }, h('b', {}, lv.label), h('span', {}, lv.note)),
      h('ul', { class: 'ai-findings' }, r.findings.map((f) => h('li', { class: `lv-${f.level}` },
        h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
        h('div', {}, h('b', {}, f.title), h('p', {}, f.note), f.hits && h('p', { class: 'ai-hits' }, f.hits.map((x) => h('code', {}, x))),
          canEdit && ['block', 'stop', 'care'].includes(f.level) && h('button', { type: 'button', class: 'btn btn-xs btn-ghost ai-flaglink', onclick: () => flagIt(f, r.redacted) }, icon('flag', 12), t('ai.main.thisWasWrong')))))),
      r.redacted !== tt && r.findings.some((f) => f.level === 'stop' || f.id === 'names') && h('div', { class: 'ai-safe' },
        h('h3', {}, t('ai.main.aSaferCopy')),
        h('pre', {}, r.redacted),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { draft.text = r.redacted; area.value = r.redacted; draw(); } }, icon('magic', 13), t('ai.main.useTheSaferCopy'))),
      h('div', { class: 'ai-actions' },
        canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => logIt(r) }, icon('history', 14), r.level === 'ok' && doc.settings.review !== 'all' ? t('ai.main.logIt') : t('ai.main.logItForReview')),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: (e) => send(e.currentTarget) }, icon('sparkle', 14), t('ai.main.sendThroughTheProxy'))),
      answer);
  }
  async function send(btn) {
    btn.disabled = true;
    answer.replaceChildren(h('p', { class: 'muted' }, t('ai.main.checkingOnTheServer')));
    try {
      const { request, usage } = await ask({ prompt: draft.text.trim(), purpose: draft.purpose.trim(), plugin: 'ai' });
      proxy.list = [request, ...(proxy.list ?? [])];
      lastAnswer = request;
      if (keyState) keyState.usage = usage;
      answer.replaceChildren(Answer(request), usage?.level === 'warn' ? h('p', { class: 'ai-warn small' }, icon('warn', 13), ' ', usage.why) : null);
    } catch (e) {
      answer.replaceChildren(h('p', { class: 'ai-err' }, e.message));
    }
    btn.disabled = false;
  }
  function logIt(r) {
    const needs = doc.settings.review === 'all' || (doc.settings.review === 'care' && r.level !== 'ok') || (doc.settings.review === 'stop' && r.level === 'stop');
    const id = uid('pr');
    doc.log[id] = { id, at: new Date().toISOString(), by: me?.id ?? null, text: r.redacted, level: r.level, findings: r.findings.map((f) => f.id), purpose: draft.purpose.trim(), status: needs ? 'review' : 'logged' };
    save(needs ? t('ai.main.loggedAndWaitingForA') : t('ai.main.logged'));
    draft.text = ''; draft.purpose = '';
    render();
  }
  draw();
  return h('div', { class: 'ai-check' },
    h('section', { class: 'panel' }, h('h2', {}, t('ai.main.checkAPromptBeforeIt')), area, purpose,
      h('p', { class: 'muted small' }, t('ai.main.onlyTheSaferCopyIs')),
      h('p', { class: 'muted small ai-notice' }, icon('shield', 13), t('ai.main.sentPromptsAreCheckedAgain'), String(doc.settings.keepDays ?? KEEP_DAYS_DEFAULT), t('ai.main.daysYouAndThePeople'))),
    h('section', { class: 'panel' }, out),
    h('section', { class: 'panel ai-tipsbox' }, h('h2', {}, t('ai.main.goodPromptsBriefly')),
      h('ol', {},
        h('li', {}, h('b', {}, t('ai.main.sayWhoItsFor')), t('ai.main.andWhatTheyAlreadyKnow')),
        h('li', {}, h('b', {}, t('ai.main.giveItWhatItNeeds')), t('ai.main.theFactsYourNotesAn')),
        h('li', {}, h('b', {}, t('ai.main.askForAShape')), t('ai.main.threeBullets150WordsA')),
        h('li', {}, h('b', {}, t('ai.main.checkWhatComesBack')), t('ai.main.everyFigureNameAndSource')),
        h('li', {}, h('b', {}, t('ai.main.saySo')), t('ai.main.whenAiHelpedMakeSomething')))));
}

/** "This was wrong": for each finding that stopped or held a prompt, a way to tell the rule's owner. */
function FlagRow(findings, prompt) {
  const flaggable = findings.filter((f) => ['block', 'stop', 'care'].includes(f.level) && f.id !== 'short');
  if (!canEdit || !flaggable.length) return null;
  return h('div', { class: 'ai-flagrow' }, h('span', { class: 'muted small' }, t('ai.main.didARuleGetThis')),
    flaggable.map((f) => h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => flagIt(f, prompt) }, icon('flag', 12), f.title.replace(/^Your AI policy: /, ''))));
}
function flagIt(f, prompt) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-flag-note', placeholder: t('ai.main.whatDidItGetWrong') });
  const share = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'ai-flag-share' });
  const d = Drawer({
    title: t('ai.main.thisRuleGotItWrong'), sub: f.title,
    body: h('div', { class: 'ai-entry' },
      h('p', {}, t('ai.main.yourNoteGoesToThe')),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.yourNote')), note),
      prompt && h('label', { class: 'check small' }, share, h('span', {}, t('ai.main.shareTheSaferCopyOf')))),
    actions: [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      const id = uid('fl');
      doc.flags ??= {};
      doc.flags[id] = newFlag({ id, by: me?.id ?? null, findingId: f.id, title: f.title, note: note.value, prompt: share.checked ? prompt : null });
      save(t('ai.main.sentToTheRulesOwner')); d.close(); render();
    } }, icon('flag', 14), t('ai.main.send'))],
  });
}

/** What the proxy did with a prompt. */
function Answer(r) {
  const head = {
    answered: [r.engine ?? t('ai.main.answered'), t('ai.main.aPersonReadsThisChecks')],
    held: [t('ai.askUi.waitingForReview'), t('ai.main.theChecksFlaggedThisSo')],
    blocked: [t('ai.askUi.notSent'), r.findings?.find((f) => f.level === 'block')?.note ?? t('ai.askUi.theChecksStoppedThis')],
    declined: [t('ai.main.declined'), r.note ?? t('ai.main.aReviewerDecidedNotTo')],
  }[r.status] ?? [r.status, ''];
  return h('div', { class: `ai-answer st-${r.status}` },
    h('div', { class: 'ai-answer-head' }, h('b', {}, head[0]), r.engine?.includes('mocked') && h('span', { class: 'ai-chip' }, t('ai.askUi.mocked')), h('span', { class: 'muted small' }, head[1])),
    r.reply && h('pre', { class: 'ai-reply' }, r.reply),
    r.status === 'answered' && r.reply && h('button', { type: 'button', class: 'btn btn-xs btn-ghost ai-whylink', onclick: () => openWhy(r) }, icon('help', 13), t('ai.main.whyDidItSayThat')),
    ['blocked', 'held'].includes(r.status) && FlagRow(r.findings ?? [], r.text),
    r.usage?.inTok > 0 && h('p', { class: 'muted small' }, t('ai.main.aboutTokensInOutRoughly', { num: String(r.usage.inTok + r.usage.outTok), inTok: r.usage.inTok, outTok: r.usage.outTok, toFixed: costOf(r.usage.inTok, r.usage.outTok).toFixed(4) })));
}
function ProxyRow(r) {
  return h('li', { class: `ai-row lv-${r.level}` },
    h('button', { type: 'button', onclick: () => openRequest(r) },
      h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ai-row-text' }, h('b', {}, r.purpose || r.text.slice(0, 80)), h('small', {}, `${r.by ?? t('ai.main.someone')} · ${when(r.at)} · ${r.plugin}`)),
      h('span', { class: `badge badge-sm ${r.status === 'held' ? 'badge-warning' : r.status === 'answered' ? 'badge-success' : 'badge-ghost'} badge-soft` }, STATUS_LABELS[r.status] ?? r.status)));
}
/** One proxy request in a drawer: the safer copy, the findings, the answer, and the review. */
function openRequest(r) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-proxy-note', placeholder: t('ai.main.aNoteForTheLog') }, r.note ?? '');
  const decide = async (decision) => {
    try {
      const { request } = await reviewRequest(r.id, decision, note.value.trim());
      proxy.list = (proxy.list ?? []).map((x) => (x.id === request.id ? request : x));
      toast(decision === 'send' ? t('ai.main.sent') : t('ai.main.declined'));
      d.close(); render();
    } catch (e) { toast(e.message); }
  };
  const d = Drawer({
    title: r.purpose || t('ai.main.aPromptSentThroughThe'), sub: `${r.by ?? t('ai.main.someone')} · ${when(r.at)} · ${STATUS_LABELS[r.status] ?? r.status}`,
    body: h('div', { class: 'ai-entry' },
      h('pre', {}, r.text),
      r.findings?.length > 0 && h('ul', { class: 'ai-findings' }, r.findings.map((f) => h('li', { class: `lv-${f.level === 'block' ? 'stop' : f.level}` }, h('span', { class: 'ai-dot', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, f.title), h('p', {}, f.note))))),
      Answer(r),
      r.reviewer && h('p', { class: 'small' }, t('ai.tpl.byWho', { what: r.status === 'declined' ? t('ai.main.declined') : t('ai.main.sent'), who: r.reviewer }), r.note ? `: ${r.note}` : ''),
      proxy.canReview && r.status === 'held' && h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.reviewNote')), note)),
    actions: [
      r.mine && h('button', { class: 'btn btn-sm btn-ghost', onclick: async () => {
        try { await askApi('DELETE', `/api/ai/requests/${encodeURIComponent(r.id)}`); proxy.list = (proxy.list ?? []).filter((x) => x.id !== r.id); toast(t('ai.main.deleted')); d.close(); render(); } catch (e) { toast(e.message); }
      } }, icon('trash', 14), t('ai.main.deleteMyPrompt')),
      ...(proxy.canReview && r.status === 'held' ? [
        h('button', { class: 'btn btn-sm', onclick: () => decide('decline') }, t('ai.main.decline')),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => decide('send') }, icon('check', 14), t('ai.main.sendIt')),
      ] : []),
    ].filter(Boolean),
  });
}

/* ------------------------------------------------------------------- log */
function Log() {
  const rows = Object.values(doc.log).sort((a, b) => b.at.localeCompare(a.at));
  const sent = proxy.list ?? [];
  const through = h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.throughTheClaudeProxy')),
    proxy.error ? h('p', { class: 'ai-err' }, proxy.error)
      : sent.length ? h('ul', { class: 'ai-log' }, sent.map(ProxyRow))
        : h('p', { class: 'muted' }, proxy.list === null ? t('ai.main.loading') : t('ai.main.nothingSentYetPromptsSent')));
  if (!rows.length) return h('div', {}, through, h('h2', { class: 'ai-h2' }, t('ai.main.checkedAndLogged')), h('div', { class: 'card empty-card' }, h('p', {}, t('ai.main.nothingLoggedYetPromptsYou')), h('a', { class: 'btn btn-sm', href: '#check' }, t('ai.main.checkAPrompt'))));
  return h('div', {}, through,
    h('h2', { class: 'ai-h2' }, t('ai.main.checkedAndLogged')),
    h('p', { class: 'muted ai-lead' }, t('ai.main.loggedOnlySaferCopiesAre', { n: n(rows.length, 'prompt') })),
    h('ul', { class: 'ai-log' }, rows.map(Row)));
}
function Row(x) {
  return h('li', { class: `ai-row lv-${x.level}` },
    h('button', { type: 'button', onclick: () => openEntry(x) },
      h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ai-row-text' }, h('b', {}, x.purpose || x.text.slice(0, 80)), h('small', {}, `${nameOf(x.by)} · ${when(x.at)}`)),
      h('span', { class: `badge badge-sm ${x.status === 'review' ? 'badge-warning' : x.status === 'cleared' ? 'badge-success' : 'badge-ghost'} badge-soft` }, { review: t('ai.askUi.waitingForReview'), cleared: t('ai.main.cleared'), logged: t('ai.main.logged'), held: t('ai.main.heldBack') }[x.status] ?? x.status)));
}
/** One prompt in a drawer: its text, what the checks found, and the review. */
function openEntry(x) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-note', placeholder: t('ai.main.aNoteForTheLog2') }, x.note ?? '');
  const decide = (status) => { x.status = status; x.reviewer = me?.id ?? null; x.note = note.value.trim(); x.reviewedAt = new Date().toISOString(); save(status === 'cleared' ? t('ai.main.cleared') : t('ai.main.heldBack')); d.close(); render(); };
  const d = Drawer({
    title: x.purpose || t('ai.main.aLoggedPrompt'), sub: `${nameOf(x.by)} · ${when(x.at)} · ${LEVELS[x.level]?.label ?? ''}`,
    body: h('div', { class: 'ai-entry' },
      h('pre', {}, x.text),
      x.findings?.length > 0 && h('p', { class: 'muted small' }, t('ai.main.theChecksFound'), x.findings.join(', ')),
      x.reviewer && h('p', { class: 'small' }, t('ai.tpl.byWho', { what: x.status === 'cleared' ? t('ai.main.cleared') : t('ai.main.heldBack'), who: nameOf(x.reviewer) }), x.note ? `: ${x.note}` : ''),
      canEdit && x.status === 'review' && h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.reviewNote')), note)),
    actions: canEdit && x.status === 'review' ? [
      h('button', { class: 'btn btn-sm', onclick: () => decide('held') }, t('ai.main.holdItBack')),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => decide('cleared') }, icon('check', 14), t('ai.main.clearIt')),
    ] : [],
  });
}

/* ---------------------------------------------------------------- review */
function Review() {
  const list = waiting();
  const opts = [['stop', t('ai.main.onlyPromptsTheChecksStop')], ['care', t('ai.main.promptsThatNeedCareOr')], ['all', t('ai.main.everyPrompt')]];
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.main.humanInTheLoop')),
      h('p', {}, t('ai.main.aiHelpsPeopleDecidePrompts'))),
    h('section', { class: 'panel ai-setting' }, h('h3', {}, t('ai.main.whatWaitsForAPerson')),
      h('div', { role: 'radiogroup', class: 'ai-radios' }, opts.map(([v, label]) => h('label', {},
        h('input', { type: 'radio', name: 'ai-review', value: v, checked: doc.settings.review === v, disabled: !canEdit, onchange: () => { doc.settings.review = v; save(t('ai.main.saved')); render(); } }), label)))),
    proxyHeld().length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.heldByTheClaudeProxy')),
      h('p', { class: 'muted small' }, proxy.canReview ? t('ai.main.nothingHereHasBeenSent') : t('ai.main.yourPromptsWaitingForSomeone')),
      h('ul', { class: 'ai-log' }, proxyHeld().map(ProxyRow))),
    list.length ? h('section', {}, proxyHeld().length > 0 && h('h2', { class: 'ai-h2' }, t('ai.main.loggedForReview')), h('ul', { class: 'ai-log' }, list.map(Row)))
      : !proxyHeld().length && h('div', { class: 'card empty-card' }, h('p', {}, t('ai.main.nothingWaitingFlaggedPromptsShow'))));
}

/* ----------------------------------------------------------------- tools */
function ToolList() {
  const list = tools();
  return h('div', { class: 'ai-cards' }, list.map((p) => h('a', { class: 'ai-card', href: linkTo(p.id) }, icon(p.icon ?? 'plug', 20), h('b', {}, p.name), h('span', {}, p.blurb ?? ''))));
}
function Tools() {
  const off = AI_TOOLS.map((id) => PLUGINS.find((p) => p.id === id)).filter((p) => p && !plugins.has(p.id));
  return h('div', {},
    h('p', { class: 'muted ai-lead' }, t('ai.main.theAiToolsLiveInside')),
    tools().length ? ToolList() : h('div', { class: 'card empty-card' }, h('p', {}, t('ai.main.noAiToolsAreSwitched'))),
    off.length > 0 && h('p', { class: 'muted small ai-off' }, `${t('ai.main.notSwitchedOnHereAn', { list: off.map((p) => p.name).join(', ') })} `, linkTo('org', '#plugins') ? h('a', { href: linkTo('org', '#plugins') }, t('ai.main.organisationPlugins')) : t('ai.main.organisationPlugins'), '.'));
}

/* -------------------------------------------------------------- profiles */
/** The AI tools' documents as they stand, for the installer. */
const targetDocs = () => Object.fromEntries(Object.keys(PACK_TARGETS).map((name) => [name, loadDoc(name)]).filter(([, d]) => d));
/** Org admins install profiles (d, 2026-11-29; an AI lead role later). Offline (no server), the page's own user. */
const isAdmin = () => (session() ? !!session().canAdmin : me?.roleId === 'admin');
/** The admin, or someone the admin named an AI lead (Rule cards). */
const leading = () => mayLead({ isAdmin: isAdmin(), staffId: me?.id ?? null, ai: doc });
const openFlags = () => Object.values(doc.flags ?? {}).filter((f) => f.status !== 'done').length;
function Profiles() {
  doc.profiles ??= {};
  const tier = org.platform?.tier ?? 'free';
  const docs = targetDocs();
  const writable = Object.keys(PACK_TARGETS).filter((name) => canWriteDoc(name));
  const missing = Object.entries(PACK_TARGETS).filter(([name]) => !writable.includes(name)).map(([, label]) => label);
  const apply = (plan) => { for (const [name, d] of Object.entries(plan.docs)) saveDoc(name, d); };
  const install = async (pack) => {
    const installed = doc.profiles[pack.id] ?? null;
    const scoped = { ...pack, items: (pack.items ?? []).filter((i) => writable.includes(i.doc)) };
    const ok = await uiConfirm(t('ai.tpl.installPack', { action: installed ? t('ai.main.updateTo') : t('ai.main.install'), name: pack.name, version: pack.version, records: n(scoped.items.length, 'record'), who: me?.name ?? t('ai.tpl.theAdmin') }), { title: installed ? t('ai.main.updateTheProfile') : t('ai.main.installTheProfile'), ok: installed ? t('ai.main.update') : t('ai.main.installAndSignOff') });
    if (!ok) return;
    const plan = installPlan(docs, scoped, { by: me?.id ?? null, signedBy: me?.id ?? null, installed });
    apply(plan);
    doc.profiles[pack.id] = plan.record;
    save(t('ai.auto.main.added', { name: pack.name, x: n(plan.added.length, 'record'), x2: plan.updated.length ? t('ai.auto.main.updated', { length: plan.updated.length }) : '', x3: plan.kept.length ? t('ai.auto.main.ofYoursKept', { length: plan.kept.length }) : '' }));
    render();
  };
  const remove = async (pack) => {
    if (!(await uiConfirm(t('ai.main.takeOutItsRecordsLeave', { name: pack.name }), { title: t('ai.main.takeTheProfileOut'), ok: t('ai.main.takeItOut'), danger: true }))) return;
    const plan = uninstallPlan(docs, doc.profiles[pack.id]);
    apply(plan);
    delete doc.profiles[pack.id];
    save(t('ai.auto.main.takenOut', { name: pack.name, x: plan.kept.length ? `; ${n(plan.kept.length, 'record')} you changed stayed` : '' }));
    render();
  };
  const fits = (pack) => !!org.aiProfile && org.aiProfile === pack.id;
  const whatsIn = (pack) => {
    const count = (coll) => (pack.items ?? []).filter((i) => i.collection === coll).length;
    return [n(count('principles'), 'principle'), n(count('rules'), 'use rule'), n(count('prompts'), 'starter prompt'), n(count('tools'), 'register entry', 'register entries')].join(', ');
  };
  const card = (pack) => {
    const inst = doc.profiles[pack.id];
    const allowed = packAllowed(pack, tier);
    const st = inst ? packStatus(docs, inst) : null;
    const newer = inst && pack.version && inst.version !== pack.version;
    return h('article', { class: `ai-pack${inst ? ' is-on' : ''}${pack.soon ? ' is-soon' : ''}` },
      h('div', { class: 'ai-pack-head' }, icon(pack.soon ? 'package' : 'seal', 18), h('b', {}, pack.name),
        h('span', { class: 'ai-chip' }, pack.soon ? (pack.placeholder ? t('ai.main.placeholder') : t('ai.main.coming')) : inst ? t('ai.main.installed', { version: inst.version }) : t('ai.main.version', { version: pack.version })),
        pack.example && h('span', { class: 'ai-chip' }, t('ai.main.example')),
        fits(pack) && h('span', { class: 'ai-chip is-fit' }, t('ai.main.fits', { name: org.name }))),
      h('p', { class: 'small' }, pack.summary),
      !pack.soon && h('p', { class: 'muted small' }, t('ai.main.adds', { whatsIn: whatsIn(pack) })),
      pack.vocabularies?.length > 0 && !pack.soon && h('div', { class: 'ai-pack-vocab' }, h('span', { class: 'muted small' }, t('ai.main.speaks')),
        pack.vocabularies.map((v) => h('span', { class: 'ai-chip' }, VOCAB_NAMES[v] ?? v))),
      inst && h('p', { class: 'muted small' }, `${t('ai.main.signedOffByOn', { nameOf: nameOf(inst.signedBy), date: when(inst.at) })} `,
        Object.entries(st.per).map(([d, c]) => `${PACK_TARGETS[d]}: ${c}`).join(' · '),
        st.changed ? ` ${t('ai.auto.main.changedByYou', { x: n(st.changed, 'record') })}` : ''),
      pack.sources?.length > 0 && h('p', { class: 'muted small' }, t('ai.main.builtOn'), pack.sources.map((s, i) => [i ? ', ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.label)]), '. ', pack.licence, '.'),
      !pack.soon && h('div', { class: 'ai-actions' },
        !allowed ? h('span', { class: 'muted small' }, t('ai.main.sectorPacksComeWithThe'))
          : !leading() || !canEdit ? h('span', { class: 'muted small' }, t('ai.main.yourOrganisationsAdminOrAn'))
            : [
              (!inst || newer) && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => install(pack) }, icon('download', 14), inst ? t('ai.main.updateTo2', { version: pack.version }) : t('ai.main.install')),
              inst && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => remove(pack) }, t('ai.main.takeItOut')),
            ]));
  };
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.main.sectorProfiles')),
      h('p', {}, t('ai.main.aProfileSetsUpAi')),
      h('p', { class: 'ai-soon' }, icon('info', 14), t('ai.main.profilesAreExamplePacksA'))),
    missing.length > 0 && h('p', { class: 'muted small ai-off' }, t('ai.main.notSwitchedOnForYou', { list: missing.join(', ') })),
    h('div', { class: 'ai-packs' }, [...LOCAL_PACKS].sort((a, b) => Number(fits(b)) - Number(fits(a)) || Number(!!a.soon) - Number(!!b.soon)).map(card)));
}

/* ------------------------------------------------------------ practice */
const sectorOk = (x) => x.sector === 'any' || x.sector === org.aiProfile || !org.aiProfile;
const gym = { id: '', text: '' };
const slip = { id: '', picked: /** @type {Set<number>} */ (new Set()), checked: false };
function Practice() {
  const scenarios = GYM.filter(sectorOk);
  const rounds = SLIPS.filter(sectorOk);
  gym.id ||= (scenarios.find((x) => x.sector === org.aiProfile) ?? scenarios[0]).id;
  slip.id ||= (rounds.find((x) => x.sector === org.aiProfile) ?? rounds[0]).id;
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.main.practice')),
      h('p', {}, t('ai.main.aShortSelfCheckThat'))),
    PathBox(),
    h('div', { class: 'ai-practice' }, GymBox(scenarios), SlipBox(rounds)));
}
/* -------------------------------------------------------- literacy path */
const pathState = { role: /** @type {string | null} */ (null), answers: /** @type {Record<string, string> | null} */ (null) };
const teachOn = () => plugins.has('teach') && plugins.has('learn');
function PathBox() {
  doc.selfCheck ??= {};
  const mine = (me?.id && doc.selfCheck[me.id]) || {};
  pathState.role ??= mine.role ?? (leading() ? 'ai-lead' : me?.roleId === 'board' ? 'board' : 'staff');
  pathState.answers ??= { ...(mine.answers ?? {}) };
  const p = pathFor(pathState.role, pathState.answers);
  const teach = teachOn() ? loadTeach() : null;
  const learn = teachOn() ? loadLearn() : null;
  const there = !!teach && (teach.packs ?? []).includes(LITERACY_PACK);
  const box = h('section', { class: 'panel ai-path', 'aria-labelledby': 'ai-path-h' });
  const keep = () => {
    if (me?.id && canEdit) { doc.selfCheck[me.id] = { role: pathState.role, answers: { ...pathState.answers }, at: new Date().toISOString() }; saveDoc('ai', doc); }
    box.replaceWith(PathBox());
  };
  const statements = SELF_CHECK.filter((st) => p.role.needs.includes(st.cmp));
  const answered = statements.filter((st) => pathState.answers?.[st.id]).length;
  const courseRow = (c) => {
    const crt = teach?.cartridges?.[c.id];
    const e = learn?.people?.[me?.id ?? '']?.enrolments?.[c.id];
    const href = crt && linkTo('learn', e ? `#play/${c.id}` : '#catalogue');
    return h('li', { class: 'ai-path-course' }, icon('graduation', 16),
      h('span', {}, h('b', {}, c.title), h('small', { class: 'muted' }, t('ai.main.fillsEndsInABadge', { list: c.fills.join(', ') }))),
      href ? h('a', { class: 'btn btn-xs', href }, e ? t('ai.main.carryOn') : t('ai.main.openInLearn')) : h('span', { class: 'ai-chip' }, t('ai.main.notInTeachYet')));
  };
  const addCourses = () => {
    const policy = loadDoc('plugin/ai-policy');
    const rules = Object.values(policy?.collections?.rules ?? {});
    saveDoc('teach', withAiLiteracy(loadTeach(), org, { rules, by: me?.id ?? null }));
    toast(there ? t('ai.main.ourAiRulesCourseIs') : t('ai.main.theAiLiteracyCoursesAre'));
    box.replaceWith(PathBox());
  };
  box.append(
    h('h2', { class: 'ai-h2', id: 'ai-path-h' }, icon('seal', 16), t('ai.main.yourAiLiteracyPath')),
    h('p', { class: 'muted small' }, t('ai.main.sayHowSureYouFeel')),
    h('label', { class: 'ai-field ai-path-role' }, h('span', {}, t('ai.main.imAnsweringAs')),
      h('select', { class: 'select select-sm', name: 'ai-path-role', onchange: (ev) => { pathState.role = ev.target.value; keep(); } },
        ROLES.map((r) => h('option', { value: r.id, selected: r.id === p.role.id }, r.label)))),
    h('ol', { class: 'ai-path-check' }, statements.map((st) => h('li', {},
      h('span', { id: `ai-st-${st.id}` }, st.text),
      h('span', { class: 'ai-seg', role: 'group', 'aria-labelledby': `ai-st-${st.id}` }, ANSWERS.map((a) => h('button', {
        type: 'button', class: `ai-seg-btn${pathState.answers?.[st.id] === a.id ? ' is-on' : ''}`, 'aria-pressed': String(pathState.answers?.[st.id] === a.id),
        onclick: () => { pathState.answers = { ...pathState.answers, [st.id]: a.id }; keep(); },
      }, a.label)))))),
    h('div', { class: 'ai-path-out', 'aria-live': 'polite' },
      answered < statements.length && h('p', { class: 'small muted' }, t('ai.main.ofAnsweredAnythingLeftBlank', { answered, n: statements.length })),
      p.ready ? h('p', {}, h('b', {}, t('ai.main.youreSetForYourRole')), t('ai.main.theCoursesAreStillThere'))
        : h('div', {}, h('p', {}, h('b', {}, `${t('ai.main.toFill', { num: n(p.gaps.length, 'gap') })} `), p.gaps.join(', '), '.'),
          h('ul', { class: 'ai-path-courses' }, p.courses.map(courseRow))),
      teachOn() && isAdmin() && canWriteDoc('teach') && h('p', { class: 'ai-path-admin' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: addCourses }, icon(there ? 'refresh' : 'plus', 14), there ? t('ai.main.refreshOurAiRulesFrom') : t('ai.main.addTheAiLiteracyCourses')),
        h('small', { class: 'muted' }, there ? t('ai.main.theOtherThreeCoursesStay') : t('ai.main.fourShortCoursesOfferedTo'))),
      !teachOn() && h('p', { class: 'muted small' }, t('ai.main.switchOnTeachAndLearn'))));
  return box;
}
function GymBox(scenarios) {
  const sc = scenarios.find((x) => x.id === gym.id) ?? scenarios[0];
  const policy = policyRules(loadDoc('plugin/ai-policy'));
  const scores = h('div', { class: 'ai-gym-scores', 'aria-live': 'polite' });
  const coach = h('ul', { class: 'ai-gym-coach' });
  const draw = () => {
    const r = gymScore(sc, gym.text, { policy, staffNames });
    const bar = (label, v) => h('div', { class: 'ai-gym-score' }, h('span', {}, label), h('span', { class: 'ai-health-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${v}%` })), h('b', {}, String(v)));
    scores.replaceChildren(h('div', { class: 'ai-gym-total' }, h('strong', {}, String(r.total)), h('span', {}, r.blocked ? t('ai.main.stoppedFixTheRedItem') : r.total >= 85 ? t('ai.main.strongPrompt') : r.total >= 60 ? t('ai.main.gettingThere') : t('ai.main.keepGoing'))),
      bar(t('ai.main.clarity'), r.clarity), bar(t('ai.main.care'), r.care), bar(t('ai.main.grounding'), r.grounding));
    coach.replaceChildren(...(r.coach.length ? r.coach.slice(0, 5).map((c) => h('li', {}, c.tip)) : [h('li', { class: 'is-done' }, t('ai.main.nothingToAddTryIt'))]));
  };
  const area = h('textarea', { class: 'textarea ai-text', rows: 7, name: 'ai-gym', 'aria-label': t('ai.main.yourPracticePrompt'), placeholder: t('ai.main.writeYourPromptHere'), oninput: (e) => { gym.text = e.target.value; draw(); } }, gym.text);
  draw();
  return h('section', { class: 'ai-gym' },
    h('h2', { class: 'ai-h2' }, t('ai.main.promptGym')),
    h('div', { class: 'ai-gym-pick', role: 'group', 'aria-label': t('ai.main.scenario') }, scenarios.map((x) => h('button', { type: 'button', class: `ai-chip ai-chipbtn${x.id === sc.id ? ' is-on' : ''}`, 'aria-pressed': String(x.id === sc.id), onclick: () => { gym.id = x.id; gym.text = ''; render(); } }, x.title))),
    h('p', { class: 'small' }, h('b', {}, t('ai.main.yourTask')), sc.task),
    sc.notes && h('p', { class: 'ai-gym-notes small' }, h('b', {}, t('ai.main.notesYouCanUse')), sc.notes),
    area, scores, coach);
}
function SlipBox(rounds) {
  const round = rounds.find((x) => x.id === slip.id) ?? rounds[0];
  const res = slip.checked ? scoreSlips(round, [...slip.picked]) : null;
  const pick = (i) => { if (slip.checked) return; if (slip.picked.has(i)) slip.picked.delete(i); else slip.picked.add(i); render(); };
  const choose = (id) => { slip.id = id; slip.picked = new Set(); slip.checked = false; render(); };
  return h('section', { class: 'ai-slip' },
    h('h2', { class: 'ai-h2' }, t('ai.main.spotTheSlip')),
    h('div', { class: 'ai-gym-pick', role: 'group', 'aria-label': t('ai.main.round') }, rounds.map((x) => h('button', { type: 'button', class: `ai-chip ai-chipbtn${x.id === round.id ? ' is-on' : ''}`, 'aria-pressed': String(x.id === round.id), onclick: () => choose(x.id) }, x.title))),
    h('p', { class: 'small' }, h('b', {}, t('ai.main.someoneAsked')), round.ask),
    h('p', { class: 'muted small' }, t('ai.main.aisAnswerHasInIt', { n: n(round.answer.filter((x) => x.slip).length, 'slip') })),
    h('ol', { class: 'ai-slip-lines' }, round.answer.map((x, i) => {
      const state = !res ? (slip.picked.has(i) ? 'is-picked' : '') : x.slip ? (slip.picked.has(i) ? 'is-found' : 'is-missed') : slip.picked.has(i) ? 'is-doubted' : '';
      return h('li', {}, h('button', { type: 'button', class: `ai-slip-line ${state}`, 'aria-pressed': String(slip.picked.has(i)), onclick: () => pick(i) },
        h('span', {}, x.t),
        res && x.slip && h('small', { class: 'ai-slip-why' }, h('b', {}, `${SLIP_KINDS[x.slip.kind].label}. `), x.slip.why),
        res && !x.slip && slip.picked.has(i) && h('small', { class: 'ai-slip-why' }, t('ai.main.thisOneWasFine'))));
    })),
    h('div', { class: 'ai-actions' },
      !res ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !slip.picked.size, onclick: () => { slip.checked = true; render(); } }, icon('check', 14), t('ai.main.checkMyPicks'))
        : [h('b', { class: 'ai-slip-score' }, `${t('ai.tpl.found', { n: res.found.length, of: res.total })}${res.doubted.length ? `, ${t('ai.tpl.doubted', { n: res.doubted.length })}` : ''}`),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => choose(rounds[(rounds.indexOf(round) + 1) % rounds.length].id) }, t('ai.main.nextRound'))]),
    res && h('ul', { class: 'ai-gym-coach' }, [...new Set([...res.found, ...res.missed].map((x) => x.slip.kind))].map((k) => h('li', {}, h('b', {}, `${SLIP_KINDS[k].label}: `), SLIP_KINDS[k].tip))));
}

/* ------------------------------------------------------------ why did it say that? */
async function openWhy(r) {
  const body = h('div', { class: 'ai-why' }, h('p', { class: 'muted small' }, t('ai.main.readingTheAnswer')));
  Drawer({ title: t('ai.main.whyDidItSayThat'), sub: r.purpose || t('ai.main.whatShapedThisAnswer'), body });
  const { SECTOR_PROFILES, CATALOGUE, indexPack, tagAll } = await import('./ontology.js');
  const profile = SECTOR_PROFILES[org.aiProfile] ?? null;
  const ids = profile?.packs ?? ['dpv-pd'];
  const packs = (await Promise.all(ids.map(async (id) => { const e = CATALOGUE.find((c) => c.id === id); return e?.load ? indexPack(await e.load()) : null; }))).filter(Boolean);
  const w = whyOf({ request: r, promptTags: tagAll(r.text ?? '', packs), answerTags: tagAll(r.reply ?? '', packs), profile });
  const sec = (title, kids) => h('section', {}, h('h3', {}, title), kids);
  body.replaceChildren(
    w.mocked && h('p', { class: 'ai-soon small' }, icon('info', 13), t('ai.main.thisAnswerCameFromThe')),
    sec(t('ai.main.whatWentIn'), [h('pre', { class: 'ai-reply' }, w.wentIn), h('p', { class: 'small' }, w.removed.length ? t('ai.main.takenOutFirst', { what: w.removed.join(', ').toLowerCase() }) : t('ai.main.nothingPersonalNeededTakingOut'))]),
    sec(t('ai.main.rulesThatTouchedIt'), w.rules.length ? h('ul', {}, w.rules.map((x) => h('li', { class: `lv-${x.level}` }, x.title))) : h('p', { class: 'small' }, t('ai.main.noneTheChecksAndYour'))),
    sec(t('ai.main.yourWordsItLandedOn'), w.landed.length ? h('div', { class: 'ai-pack-vocab' }, w.landed.map((x) => h('span', { class: 'ai-chip', title: x.path.join(' › ') }, x.label))) : h('p', { class: 'small muted' }, profile ? t('ai.main.noneOfYourVocabularysWords') : t('ai.main.installASectorProfileTo'))),
    w.brought.length > 0 && sec(t('ai.main.whatTheAnswerBroughtIn'), [h('p', { class: 'small' }, t('ai.main.wordsTheAnswerUsedThat')), h('div', { class: 'ai-pack-vocab' }, w.brought.map((x) => h('span', { class: 'ai-chip' }, x.label)))]),
    sec(t('ai.main.whatToCheckBeforeYou'), w.check.length ? h('ul', { class: 'ai-why-check' }, w.check.map((x) => h('li', {}, h('q', {}, x.line), h('small', { class: 'muted' }, ` ${x.why}`)))) : h('p', { class: 'small' }, t('ai.main.nothingStoodOutButA'))));
}

/* ------------------------------------------------------------ rule cards */
const LEVEL_WORD = { block: t('ai.askUi.notSent'), stop: t('ai.main.stoppedOrHeld'), care: t('ai.main.care'), go: t('ai.main.goAhead') };
const LEVEL_CLASS = { block: 'stop', stop: 'stop', care: 'care', go: 'ok' };
/**
 * AI leads: chips for who is named, and (for the admin) a search to add
 * someone. The menu sits over the page, so nothing below moves as you type.
 */
function LeadsPicker(people, editable) {
  const leads = doc.settings.leads;
  const setLeads = (ids) => { doc.settings.leads = ids; save(t('ai.main.saved')); render(); };
  const chip = (id) => {
    const s = org.staff?.[id];
    return h('span', { class: 'ai-leadchip' }, Avatar(s ?? { name: nameOf(id) }, 22),
      h('span', { class: 'ai-leadchip-text' }, h('b', {}, nameOf(id)), s?.title && h('small', { class: 'muted' }, s.title)),
      editable && h('button', { type: 'button', class: 'ai-leadchip-x', 'aria-label': t('ai.main.removeAsAnAiLead', { nameOf: nameOf(id) }), onclick: () => setLeads(leads.filter((x) => x !== id)) }, '×'));
  };
  const chips = h('div', { class: 'ai-leadchips' }, leads.length ? leads.map(chip) : h('span', { class: 'muted small' }, t('ai.main.noneNamedYetTheAdmin')));
  if (!editable) return chips;
  const listId = 'ai-lead-options';
  const menu = h('ul', { class: 'ai-leadmenu', id: listId, role: 'listbox', hidden: true });
  let options = []; let active = -1;
  const input = h('input', { type: 'search', class: 'input input-sm ai-leadsearch', placeholder: t('ai.main.addAnAiLeadType'), autocomplete: 'off',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': listId, 'aria-autocomplete': 'list', 'aria-label': t('ai.main.addAnAiLead') });
  const pick = (s) => { if (s) setLeads([...leads, s.id]); };
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    options = people.filter((s) => !leads.includes(s.id) && (!q || `${s.name} ${s.title ?? ''} ${s.email ?? ''}`.toLowerCase().includes(q))).slice(0, 8);
    active = Math.min(active, options.length - 1);
    menu.replaceChildren(...(options.length ? options.map((s, i) => h('li', { id: `${listId}-${i}`, role: 'option', class: `ai-leadopt${i === active ? ' is-active' : ''}`, 'aria-selected': String(i === active),
      onmousedown: (e) => { e.preventDefault(); pick(s); } }, Avatar(s, 22), h('span', {}, h('b', {}, s.name), s.title && h('small', { class: 'muted' }, ` · ${s.title}`))))
      : [h('li', { class: 'ai-leadopt muted', role: 'presentation' }, q ? t('ai.main.nobodyMatchesThat') : t('ai.main.everyoneIsAlreadyALead'))]));
    if (active >= 0) input.setAttribute('aria-activedescendant', `${listId}-${active}`); else input.removeAttribute('aria-activedescendant');
  };
  const show = (on) => { menu.hidden = !on; input.setAttribute('aria-expanded', String(on)); if (on) paint(); };
  input.addEventListener('focus', () => show(true));
  input.addEventListener('blur', () => show(false));
  input.addEventListener('input', () => { active = 0; show(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (menu.hidden) show(true); active = Math.min(active + 1, options.length - 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(options[Math.max(active, 0)]); }
    else if (e.key === 'Escape') { input.value = ''; show(false); }
  });
  return h('div', {}, chips, h('div', { class: 'ai-leadpick' }, input, menu),
    h('small', { class: 'muted' }, t('ai.main.of', { num: n(leads.length, 'lead'), num2: n(people.length, 'person', 'people') })));
}

function Rules() {
  doc.cards ??= {}; doc.flags ??= {}; doc.settings.leads ??= [];
  const today = new Date().toISOString().slice(0, 10);
  const policy = loadDoc('plugin/ai-policy');
  const cards = cardsOf({ policy, ai: doc, today });
  const lead = leading() && canEdit;
  const people = Object.values(org.staff ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  const flags = Object.values(doc.flags).sort((a, b) => b.at.localeCompare(a.at));
  const open = flags.filter((f) => f.status !== 'done');
  const misses = Object.values(doc.nearMisses ?? {}).filter((x) => x.status !== 'done').sort((a, b) => b.at.localeCompare(a.at));
  const due = cards.filter((c) => c.due);
  const month = today.slice(0, 7);
  const digest = digestOf({ policy, ai: doc, requests: (proxy.list ?? []).filter((r) => String(r.at).startsWith(month)), month, today });
  const leadsBox = h('div', { class: 'ai-leads' },
    h('b', {}, t('ai.main.aiLeads')),
    h('p', { class: 'muted small' }, t('ai.main.aiLeadsSignOffProfiles')),
    LeadsPicker(people, isAdmin() && canEdit));
  const cardEl = (c) => h('button', { type: 'button', class: `ai-rule lv-${LEVEL_CLASS[c.level]}`, onclick: () => openCard(c, policy) },
    h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'ai-rule-main' },
      h('b', {}, c.title),
      h('span', { class: 'small' }, c.sentence),
      h('small', { class: 'muted' }, `${LEVEL_WORD[c.level]} · ${c.owner ? t('ai.tpl.lookedAfterBy', { who: nameOf(c.owner) }) : t('ai.tpl.nobodyLooksAfter')} · ${t('ai.tpl.reviewBy', { date: c.reviewBy })}`)),
    h('span', { class: 'ai-rule-tags' },
      c.pack && h('span', { class: 'ai-chip' }, t('ai.main.from', { pack: c.pack })),
      c.due && h('span', { class: 'ai-chip is-due' }, t('ai.main.reviewDue')),
      c.open > 0 && h('span', { class: 'ai-chip is-flag' }, `${n(c.open, 'flag')}`),
      c.missesOpen > 0 && h('span', { class: 'ai-chip is-flag' }, `${n(c.missesOpen, 'near miss', 'near misses')}`)));
  const policyCards = cards.filter((c) => c.kind === 'policy');
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.main.ruleCards')),
      h('p', {}, t('ai.main.everyRuleThatCanStop')),
      canEdit && h('p', {}, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => reportNearMiss() }, icon('flag', 14), t('ai.main.reportANearMiss')), h('small', { class: 'muted' }, t('ai.main.somethingNearlyWentWrongWith')))),
    h('div', { class: 'ai-stats' }, Stat(cards.length, 'rules'), Stat(open.length, t('ai.auto.main.openFlags')), Stat(misses.length, t('ai.auto.main.nearMissesToLookAt')), Stat(due.length, t('ai.auto.main.reviewsDue')), Stat(policyCards.filter((c) => c.level !== 'go' && !c.owner).length, t('ai.auto.main.policyRulesWithNoOwner'))),
    leadsBox,
    Clashes(policy, cards),
    misses.length > 0 && (lead || misses.some((x) => x.by === me?.id)) && h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.nearMissesToLookAt')),
      h('ul', { class: 'ai-log' }, misses.filter((x) => lead || x.by === me?.id).map((x) => h('li', { class: 'ai-row' }, h('button', { type: 'button', onclick: () => openNearMiss(x) },
        icon('warn', 14), h('span', { class: 'ai-row-text' }, h('b', {}, x.what.slice(0, 90) || t('ai.main.aNearMiss')), h('small', {}, `${nameOf(x.by)} · ${when(x.at)} · ${CAUGHT.find((c) => c.id === x.caught)?.label ?? ''}`))))))),
    open.length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.flagsToLookAt')),
      h('ul', { class: 'ai-log' }, open.map((f) => h('li', { class: 'ai-row' }, h('button', { type: 'button', onclick: () => openFlag(f) },
        icon('flag', 14), h('span', { class: 'ai-row-text' }, h('b', {}, f.title), h('small', {}, `${nameOf(f.by)} · ${when(f.at)}${f.note ? ` · “${f.note.slice(0, 80)}”` : ''}`))))))),
    h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.yourAiPolicy')),
      policyCards.length ? h('div', { class: 'ai-rules' }, policyCards.map(cardEl)) : h('p', { class: 'muted' }, t('ai.main.noUseRulesYetInstall'))),
    h('section', {}, h('h2', { class: 'ai-h2' }, t('ai.main.dashisOwnChecks')), h('p', { class: 'muted small' }, t('ai.main.theseRunOnEveryPrompt')),
      h('div', { class: 'ai-rules' }, cards.filter((c) => c.kind === 'check').map(cardEl))),
    h('section', { class: 'panel ai-digest' }, h('h2', { class: 'ai-h2' }, icon('mail', 15), t('ai.main.theMonthlyDigestSoFar')),
      h('p', { class: 'muted small' }, t('ai.main.onTheFirstOfEach')),
      h('ul', {}, digestLines(digest, { org: org.name }).map((l) => h('li', { class: 'small' }, l)))),
    !lead && h('p', { class: 'muted small' }, t('ai.main.onlyTheAdminAndAi')));
}
/* Rules that work against each other (final AI stage 3): two rules one word sends different ways, and rules that can never fire. */
const CLASH_WORD = { clash: t('ai.main.cantBothHold'), overlap: t('ai.main.oneHidesTheOther'), silent: t('ai.main.neverFires') };
function Clashes(policy, cards) {
  const found = contradictions(compileRules(policy));
  if (!found.length) return null;
  const cardOf = (id) => cards.find((c) => c.ruleId === id);
  const open = (id) => { const c = cardOf(id); if (c) openCard(c, policy); };
  return h('section', { class: 'ai-clashes' }, h('h2', { class: 'ai-h2' }, t('ai.main.rulesThatWorkAgainstEach', { n: found.length })),
    h('p', { class: 'muted small' }, t('ai.main.dashiReadsYourPolicyRules')),
    h('ul', { class: 'ai-log' }, found.map((x) => h('li', { class: `ai-row ai-clash is-${x.kind}` },
      h('div', { class: 'ai-row-text' },
        h('b', {}, CLASH_WORD[x.kind]),
        h('small', {}, x.why),
        h('span', { class: 'ai-clash-open' },
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => open(x.a.id) }, x.a.title),
          x.b && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => open(x.b.id) }, x.b.title)))))));
}

function openCard(c, policy) {
  const lead = leading() && canEdit;
  const people = Object.values(org.staff ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  const owner = h('select', { class: 'select select-sm', name: 'ai-card-owner', disabled: !lead }, h('option', { value: '' }, t('ai.main.nobodyYet')), people.map((s) => h('option', { value: s.id, selected: s.id === c.owner }, s.name)));
  const reviewBy = h('input', { class: 'input input-sm', type: 'date', name: 'ai-card-review', value: c.reviewBy, disabled: !lead });
  const sentence = h('textarea', { class: 'textarea', rows: 3, name: 'ai-card-sentence', disabled: !lead }, c.sentence);
  const mine = Object.values(doc.flags ?? {}).filter((f) => f.ruleId === c.ruleId).sort((a, b) => b.at.localeCompare(a.at));
  const misses = Object.values(doc.nearMisses ?? {}).filter((x) => x.ruleId === c.ruleId).sort((a, b) => b.at.localeCompare(a.at));
  const rule = c.kind === 'policy' ? policy?.collections?.rules?.[c.ruleId] : null;
  const d = Drawer({
    title: c.title, sub: `${LEVEL_WORD[c.level]}${c.pack ? ` ${t('ai.auto.main.fromTheProfile', { pack: c.pack })}` : c.kind === 'check' ? ` ${t('ai.auto.main.oneOfDashisOwnChecks')}` : ` ${t('ai.auto.main.yourOwnRule')}`}`,
    body: h('div', { class: 'ai-entry' },
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.inOnePlainSentence')), sentence),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.whoLooksAfterIt')), owner),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.reviewBy')), reviewBy),
      rule && h('details', { class: 'ai-logic' }, h('summary', {}, t('ai.main.asLogic')),
        h('p', { class: 'muted small' }, t('ai.main.howPipesRuleCheckReads')),
        h('pre', {}, ruleText(compileRules(policy).find((r) => r.id === c.ruleId) ?? { level: 'go', words: [] }))),
      rule && h('p', { class: 'muted small' }, t('ai.main.theRuleItselfItsLight'), linkTo('ai-policy') ? h('a', { href: linkTo('ai-policy') }, t('ai.main.aiPolicyStudio')) : t('ai.main.aiPolicyStudio'), '.'),
      h('h3', { class: 'ai-h2' }, mine.length ? t('ai.main.flags', { n: mine.length }) : t('ai.main.noFlagsYet')),
      mine.length > 0 && h('ul', { class: 'ai-flags' }, mine.map((f) => h('li', {}, h('b', {}, `${nameOf(f.by)} · ${when(f.at)}`), f.status === 'done' && h('span', { class: 'ai-chip' }, t('ai.main.done')),
        f.note && h('p', { class: 'small' }, f.note), f.prompt && h('pre', {}, f.prompt), f.reply && h('p', { class: 'small' }, h('i', {}, t('ai.main.reply', { reply: f.reply }))),
        lead && f.status !== 'done' && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { d.close(); openFlag(f); } }, t('ai.main.answer'))))),
      misses.length > 0 && h('h3', { class: 'ai-h2' }, t('ai.main.nearMisses', { n: misses.length })),
      misses.length > 0 && h('ul', { class: 'ai-flags' }, misses.map((x) => h('li', {}, h('b', {}, `${nameOf(x.by)} · ${when(x.at)}`), x.status === 'done' && h('span', { class: 'ai-chip' }, t('ai.main.lookedAt')),
        h('p', { class: 'small' }, x.what), x.reply && h('p', { class: 'small' }, h('i', {}, t('ai.main.reply', { reply: x.reply }))),
        lead && x.status !== 'done' && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { d.close(); openNearMiss(x); } }, t('ai.main.answer'))))),
      canEdit && h('p', {}, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => { d.close(); reportNearMiss(c.ruleId); } }, icon('flag', 13), t('ai.main.reportANearMissOn')))),
    actions: lead ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      doc.cards[c.ruleId] = { owner: owner.value || null, reviewBy: reviewBy.value || null, sentence: sentence.value.trim() && sentence.value.trim() !== c.sentence ? sentence.value.trim() : (doc.cards[c.ruleId]?.sentence ?? null) };
      save(t('ai.main.saved')); d.close(); render();
    } }, icon('check', 14), t('ai.main.saveTheCard'))] : [],
  });
}
function openFlag(f) {
  const lead = leading() && canEdit;
  const reply = h('textarea', { class: 'textarea', rows: 3, name: 'ai-flag-reply', placeholder: t('ai.main.whatYouChangedOrWhy') }, f.reply ?? '');
  const d = Drawer({
    title: f.title, sub: t('ai.main.flaggedBy', { nameOf: nameOf(f.by), date: when(f.at) }),
    body: h('div', { class: 'ai-entry' },
      f.note ? h('p', {}, f.note) : h('p', { class: 'muted' }, t('ai.main.noNote')),
      f.prompt ? h('pre', {}, f.prompt) : h('p', { class: 'muted small' }, t('ai.main.theyDidntShareThePrompt')),
      lead && h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.yourReply')), reply)),
    actions: lead ? [
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { d.close(); openCard(cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc }).find((c) => c.ruleId === f.ruleId) ?? { ruleId: f.ruleId, title: f.title, sentence: '', level: 'stop', kind: 'check', reviewBy: '' }, loadDoc('plugin/ai-policy')); } }, t('ai.main.openTheRule')),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
        Object.assign(doc.flags[f.id], { status: 'done', reply: reply.value.trim(), doneBy: me?.id ?? null, doneAt: new Date().toISOString() });
        save(t('ai.main.done')); d.close(); render();
      } }, icon('check', 14), t('ai.main.markItDone')),
    ] : [],
  });
}

/* ------------------------------------------------------------ near misses */
function reportNearMiss(ruleId = null) {
  doc.nearMisses ??= {};
  const cards = cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc });
  const what = h('textarea', { class: 'textarea', rows: 4, name: 'ai-miss-what', placeholder: t('ai.main.whatHappenedInAFew') });
  const rule = h('select', { class: 'select select-sm', name: 'ai-miss-rule' }, h('option', { value: '' }, t('ai.main.notSureOrNoRule')),
    cards.map((c) => h('option', { value: c.ruleId, selected: c.ruleId === ruleId }, c.title)));
  const caught = h('select', { class: 'select select-sm', name: 'ai-miss-caught' }, CAUGHT.map((c) => h('option', { value: c.id, selected: c.id === 'person' }, c.label)));
  const harm = h('select', { class: 'select select-sm', name: 'ai-miss-harm' }, HARM.map((x) => h('option', { value: x.id }, x.label)));
  const d = Drawer({
    title: t('ai.main.reportANearMiss'), sub: t('ai.main.somethingThatNearlyWentWrong'),
    body: h('div', { class: 'ai-entry' },
      h('p', { class: 'small' }, t('ai.main.nearMissesHelpTheRules')),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.whatHappened')), what),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.whichRuleItTouches')), rule),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.whoCaughtIt')), caught),
      h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.anyHarm')), harm)),
    actions: [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      if (!what.value.trim()) { what.focus(); return; }
      const id = uid('nm');
      doc.nearMisses[id] = newNearMiss({ id, by: me?.id ?? null, what: what.value, ruleId: rule.value || null, caught: caught.value, harm: harm.value });
      save(t('ai.main.thankYouItsWithThe')); d.close(); render();
    } }, icon('check', 14), t('ai.main.sendIt'))],
  });
}
function openNearMiss(x) {
  const lead = leading() && canEdit;
  const reply = h('textarea', { class: 'textarea', rows: 3, name: 'ai-miss-reply', placeholder: t('ai.main.whatChangedBecauseOfIt') }, x.reply ?? '');
  const rule = x.ruleId ? cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc }).find((c) => c.ruleId === x.ruleId) : null;
  const d = Drawer({
    title: t('ai.main.nearMiss'), sub: `${nameOf(x.by)} · ${when(x.at)}`,
    body: h('div', { class: 'ai-entry' },
      h('p', {}, x.what || t('ai.main.noDetails')),
      h('p', { class: 'small muted' }, `${CAUGHT.find((c) => c.id === x.caught)?.label ?? ''} · ${HARM.find((c) => c.id === x.harm)?.label ?? ''}${rule ? ` ${t('ai.auto.main.touches', { title: rule.title })}` : ''}`),
      x.reply && !lead && h('p', { class: 'small' }, h('i', {}, t('ai.main.reply', { reply: x.reply }))),
      lead && h('label', { class: 'ai-field' }, h('span', {}, t('ai.main.yourReply')), reply)),
    actions: lead && x.status !== 'done' ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      Object.assign(doc.nearMisses[x.id], { status: 'done', reply: reply.value.trim(), doneBy: me?.id ?? null, doneAt: new Date().toISOString() });
      save(t('ai.main.done')); d.close(); render();
    } }, icon('check', 14), t('ai.main.markItLookedAt'))] : [],
  });
}

/* --------------------------------------------------------- board briefing */
function Briefing() {
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const policy = loadDoc('plugin/ai-policy');
  const inputs = {
    org: org.name, month, register: loadDoc('plugin/ai-register'), cards: cardsOf({ policy, ai: doc, today }),
    digest: digestOf({ policy, ai: doc, requests: (proxy.list ?? []).filter((r) => String(r.at).startsWith(month)), month, today }),
    nearMisses: Object.values(doc.nearMisses ?? {}), literacy: teachOn() ? literacyOf(loadTeach(), loadLearn(), org) : null,
  };
  const page = h('article', { class: 'ai-brief', 'aria-labelledby': 'ai-brief-h' });
  const draw = (hh) => {
    const b = briefingOf({ ...inputs, health: hh });
    page.replaceChildren(
      h('header', { class: 'ai-brief-head' },
        h('div', {}, h('h2', { id: 'ai-brief-h' }, b.title), h('p', { class: 'muted small' }, t('ai.main.soFarCountsAndPlain', { monthName: monthName(month) }))),
        h('button', { type: 'button', class: 'btn btn-sm no-print', onclick: () => window.print() }, icon('download', 14), t('ai.main.printOrSaveAsPdf'))),
      h('div', { class: 'ai-brief-stats' }, b.headline.map((x) => h('div', { class: 'ai-brief-stat' }, h('strong', {}, x.value), h('span', {}, x.label)))),
      h('div', { class: 'ai-brief-grid' }, b.sections.map((sec) => h('section', { class: `ai-brief-sec${sec.empty ? ' is-empty' : ''}` },
        h('h3', {}, sec.title), h('ul', {}, sec.lines.map((l) => h('li', {}, l)))))),
      h('p', { class: 'muted small ai-brief-foot' }, t('ai.main.madeInDashiOnThe', { today })),
      BackMark(org));
  };
  draw(health);
  if (!health && plugins.has('rhizome')) loadHealth().then((hh) => { health = hh; draw(hh); }).catch(() => {});
  return h('div', {},
    h('div', { class: 'ai-intro no-print' }, h('p', {}, t('ai.main.onePageForTheBoard'))),
    page);
}

/* ------------------------------------------------------------------ keys */
let keyState = null;
/**
 * Keys and engine (alpha 0.10): which AI answers here, whose key it runs on, and the
 * org's own monthly spend cap. Claude is the default; Gemini and ChatGPT run only on
 * the org's own key, so their provider bills the org directly.
 */
function Keys() {
  const box = h('div', { class: 'ai-plan' }, h('p', { class: 'muted' }, t('ai.main.loading')));
  const draw = (st) => {
    keyState = st;
    const call = async (method, url, body, note = t('ai.main.saved')) => { try { draw({ ...st, ...(await askApi(method, url, body)) }); toast(note); } catch (e) { toast(e.message); } };
    const providers = st.providers ?? [];
    const prov = (id) => providers.find((p) => p.id === id);
    const cur = prov(st.provider);
    const modelLabel = cur?.models.find((m) => m.id === st.model)?.label ?? st.model;
    const status = !st.key.ok ? t('ai.main.noAiNow') : st.key.why ? t('ai.main.mockAnswersForNow') : t('ai.engine.answering');
    return box.replaceChildren(
      h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.engine.whichAiAnswersHere')),
        h('p', {}, t('ai.engine.intro'))),
      h('div', { class: 'ai-keys' },
        h('div', { class: 'ai-key' }, icon('sparkle', 20),
          h('div', {}, h('b', {}, String(modelLabel).startsWith(cur?.name ?? 'Claude') ? modelLabel : `${cur?.label ?? 'Claude'} · ${modelLabel}`), h('small', {}, `${st.label}. ${KEY_MODES.find((m) => m.id === st.mode)?.about ?? ''}`)),
          h('span', { class: `badge ${st.key.ok && !st.key.why ? 'badge-success' : 'badge-ghost'} badge-soft` }, status)),
        (st.key.why || !st.key.ok) && h('p', { class: 'muted small' }, st.key.why),
        st.hasKey && h('p', { class: 'muted small' }, t('ai.main.aKeyEndingIsIn', { hint: st.hint }))),
      Usage(st.usage),
      st.mayAddOwn ? EngineForm(st, prov, call) : st.mayAskOwn ? KeyRequest(st, providers, () => askApi('GET', '/api/ai/settings').then(draw)) : h('p', { class: 'muted small' }, st.eligible ? t('ai.engine.askDashiToAllowOwn') : t('ai.engine.organizationAndUp')),
      st.mayAddOwn && st.mode === 'own' && CapForm(st, call),
      h('p', { class: 'muted small' }, t('ai.engine.questions')));
  };
  if (keyState) draw(keyState);
  askApi('GET', '/api/ai/settings').then(draw, (e) => box.replaceChildren(h('p', { class: 'ai-err' }, e.message)));
  return box;
}

/**
 * Ask Dashi to turn on your own keys (d, 2026-12-02): an org admin's first step towards their own
 * key or another engine is a support ticket of its own kind. The platform admin turns it on from
 * the ticket, and the answer comes back in Help › Support.
 */
function KeyRequest(st, providers, reload) {
  if (st.keyRequest) {
    return h('section', { class: 'panel ai-keyreq' }, h('h3', {}, t('ai.keyReq.waitingTitle')),
      h('p', { class: 'muted small' }, t('ai.keyReq.waiting', { n: String(st.keyRequest.n) })),
      h('a', { class: 'btn btn-sm btn-ghost', href: `/help.html#support/${encodeURIComponent(st.keyRequest.id)}` }, icon('ticket', 14), t('ai.keyReq.open')));
  }
  const engine = h('select', { class: 'select select-sm', name: 'ai-keyreq-engine', 'aria-label': t('ai.keyReq.which') },
    providers.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: 'any' }, t('ai.keyReq.notSure')));
  const why = h('textarea', { class: 'textarea textarea-sm', rows: 3, name: 'ai-keyreq-why', placeholder: t('ai.keyReq.whyPlaceholder') });
  const send = async () => {
    const name = providers.find((p) => p.id === engine.value)?.name ?? t('ai.keyReq.notSure');
    try {
      await askApi('POST', '/api/tickets', { kind: 'ai-keys', title: t('ai.keyReq.ticketTitle', { name }), body: [t('ai.keyReq.ticketBody', { name }), why.value.trim()].filter(Boolean).join('\n\n'), context: { aiEngine: engine.value } });
      toast(t('ai.keyReq.sent'));
      reload();
    } catch (e) { toast(e.message); }
  };
  return h('section', { class: 'panel ai-keyreq' }, h('h3', {}, t('ai.keyReq.title')),
    h('p', { class: 'muted small' }, t('ai.keyReq.intro')),
    h('label', { class: 'ai-field' }, h('span', {}, t('ai.keyReq.which')), engine),
    h('label', { class: 'ai-field' }, h('span', {}, t('ai.keyReq.why')), why),
    h('div', { class: 'ai-actions' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: send }, icon('ticket', 14), t('ai.keyReq.send'))));
}

/** Pick the engine, its model, and the keys for each provider. */
function EngineForm(st, prov, call) {
  let pick = st.provider;
  const body = h('div', { class: 'ai-engine-body' });
  const choices = h('div', { class: 'ai-engines', role: 'radiogroup', 'aria-label': t('ai.engine.engine') });
  const choice = (p) => h('label', { class: `ai-engine${p.id === pick ? ' is-on' : ''}` },
    h('input', { type: 'radio', name: 'ai-engine', value: p.id, checked: p.id === pick, onchange: () => { pick = p.id; paint(); } }),
    h('span', { class: 'ai-engine-name' }, p.label),
    h('small', {}, p.id === 'anthropic' ? t('ai.engine.claudeAbout') : st.keys?.[p.id] ? t('ai.engine.keyEnding', { hint: st.keys[p.id].hint }) : t('ai.engine.needsYourKey')));
  function paint() {
    choices.replaceChildren(...st.providers.map(choice));
    const p = prov(pick);
    const has = st.keys?.[pick];
    const model = h('select', { class: 'select select-sm', 'aria-label': t('ai.engine.model') },
      p.models.map((m) => h('option', { value: m.id, selected: m.id === (pick === st.provider ? st.model : p.defaultModel) }, m.label)));
    const key = h('input', { class: 'input input-sm', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: `${p.keyHint}…`, name: `ai-key-${p.id}`, 'aria-label': t('ai.engine.yourKeyFor', { name: p.name }) });
    const terms = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: pick === st.provider && !!st.termsAt });
    const isClaude = pick === 'anthropic';
    body.replaceChildren(
      h('div', { class: 'ai-actions' }, h('label', { class: 'ai-field' }, h('span', {}, t('ai.engine.model')), model)),
      h('div', { class: 'ai-field' },
        h('span', {}, has ? t('ai.engine.replaceKey', { name: p.name, hint: has.hint }) : isClaude ? t('ai.engine.ownClaudeKeyOptional') : t('ai.engine.yourKeyFor', { name: p.name })),
        h('div', { class: 'ai-actions' }, key,
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { if (key.value.trim()) call('PUT', '/api/ai/key', { provider: pick, key: key.value.trim() }); } }, icon('key', 14), t('ai.main.saveTheKey')),
          has && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: async () => {
            if (await uiConfirm(t('ai.engine.removeKeyConfirm', { name: p.name }), { ok: t('ai.engine.remove') })) call('DELETE', `/api/ai/key?provider=${pick}`);
          } }, t('ai.engine.removeKey'))),
        h('small', { class: 'muted' }, isClaude ? t('ai.main.fromYourAnthropicConsoleSet') : t('ai.engine.keyWhere', { name: p.name }), ' ', h('a', { href: p.console, target: '_blank', rel: 'noopener' }, t('ai.engine.spendLimits')), ' · ', h('a', { href: p.pricing, target: '_blank', rel: 'noopener' }, t('ai.engine.prices')))),
      !isClaude && h('label', { class: 'cr-check ai-terms' }, terms, h('span', {}, t('ai.engine.acceptTerms', { name: p.name }), ' ', h('a', { href: p.terms, target: '_blank', rel: 'noopener' }, t('ai.engine.theirTerms')))),
      !isClaude && h('p', { class: 'muted small' }, t('ai.engine.noFallback', { name: p.name })),
      h('div', { class: 'ai-actions' },
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !isClaude && !has, onclick: () => call('PUT', '/api/ai/engine', { provider: pick, model: model.value, acceptTerms: isClaude || terms.checked }, t('ai.engine.engineSaved')) },
          icon('check', 14), isClaude ? t('ai.engine.useClaude') : t('ai.engine.switchTo', { name: p.name })),
        st.provider === 'anthropic' && st.mode === 'own' && isClaude && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => call('DELETE', '/api/ai/key?provider=anthropic') }, t('ai.main.goBackToDashisKey'))));
  }
  paint();
  return h('section', { class: 'panel ai-engine-form' }, h('h3', {}, t('ai.engine.engine')), choices, body);
}

/** The org's own monthly spend cap, in US dollars: Dashi stops at it and warns from 80%. */
function CapForm(st, call) {
  const cap = h('input', { class: 'input input-sm', type: 'number', min: '0', step: '1', inputmode: 'decimal', value: st.capUsd ?? '', placeholder: t('ai.engine.noCap'), 'aria-label': t('ai.engine.capLabel') });
  return h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); call('PUT', '/api/ai/cap', { capUsd: cap.value === '' ? null : Number(cap.value) }); } },
    h('h3', {}, t('ai.engine.capTitle')),
    h('p', { class: 'muted small' }, t('ai.engine.capAbout')),
    h('div', { class: 'ai-actions' }, h('span', { class: 'ai-cap-unit' }, t('ai.engine.usd')), cap, h('button', { type: 'submit', class: 'btn btn-sm' }, t('ai.engine.saveCap'))));
}
/* --------------------------------------------------------------- compare */
/**
 * Compare (alpha 0.10, the final AI tool): one prompt, checked once by the proxy, then sent to every
 * engine the org has a key for, answers side by side. Where they agree is steadier; a line only one
 * engine says is where to check first. Each answer is its own request, with its own cost.
 */
const cmp = { prompt: '', purpose: '', result: null, busy: false, terms: false };
function Compare() {
  const box = h('div', { class: 'ai-plan ai-cmp' }, h('p', { class: 'muted' }, t('ai.main.loading')));
  let plan = null;
  const draw = () => {
    const ready = plan.lanes.filter((l) => l.ready);
    const others = ready.some((l) => l.provider !== 'anthropic');
    const est = ready.reduce((sum, l) => sum + l.estimate, 0);
    const terms = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: cmp.terms, onchange: (e) => { cmp.terms = e.target.checked; } });
    const area = h('textarea', { class: 'textarea ai-text', rows: 6, name: 'ai-compare-prompt', placeholder: t('ai.compare.placeholder'), oninput: (e) => { cmp.prompt = e.target.value; } }, cmp.prompt);
    const purpose = h('input', { class: 'input input-sm', name: 'ai-compare-purpose', placeholder: t('ai.compare.purpose'), value: cmp.purpose, oninput: (e) => { cmp.purpose = e.target.value; } });
    const run = async () => {
      if (!cmp.prompt.trim()) { toast(t('ai.askUi.writeSomethingFirst')); return; }
      if (others && !terms.checked) { toast(t('ai.compare.tickTerms')); return; }
      cmp.busy = true; draw();
      try { cmp.result = await askApi('POST', '/api/ai/compare', { prompt: cmp.prompt.trim(), purpose: cmp.purpose.trim(), acceptTerms: terms.checked }); } catch (e) { toast(e.message); }
      cmp.busy = false; draw();
    };
    box.replaceChildren(
      h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.compare.title')), h('p', {}, t('ai.compare.intro'))),
      h('div', { class: 'ai-cmp-lanes' }, plan.lanes.map((l) => h('div', { class: `ai-cmp-lane${l.ready ? '' : ' is-off'}${l.current ? ' is-current' : ''}` },
        h('b', {}, l.name), h('span', {}, l.modelLabel),
        h('small', { class: 'muted' }, l.ready ? (l.source === 'platform' ? t('ai.compare.onDashisKey') : l.source === 'turnkey' ? t('ai.proxy.turnkey') : t('ai.compare.onYourKey')) : l.why)))),
      plan.runsLeft != null && h('p', { class: 'muted small' }, t('ai.compare.runsLeft', { left: String(plan.runsLeft), limit: String(plan.runLimit) })),
      h('section', { class: 'panel' },
        area,
        h('div', { class: 'ai-actions' }, purpose),
        others && h('label', { class: 'cr-check ai-terms' }, terms, h('span', {}, t('ai.compare.terms'))),
        h('div', { class: 'ai-actions' },
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: cmp.busy || ready.length < 2, onclick: run }, icon('swap', 14),
            cmp.busy ? t('ai.compare.asking') : t('ai.compare.run', { n: String(ready.length), cost: usdSmall(est) })),
          ready.length < 2 && h('a', { class: 'btn btn-sm btn-ghost', href: '#keys' }, icon('key', 14), t('ai.compare.addKey'))),
        h('p', { class: 'muted small' }, t('ai.compare.costNote'))),
      cmp.result && CompareResult(cmp.result));
  };
  askApi('GET', '/api/ai/compare').then((p) => { plan = p; draw(); }, (e) => box.replaceChildren(h('p', { class: 'ai-err' }, e.message)));
  return box;
}
function CompareResult(r) {
  if (r.held) {
    const q = r.requests[0];
    return h('section', { class: 'panel' }, h('h3', {}, q.status === 'held' ? t('ai.askUi.waitingForReview') : t('ai.askUi.notSent')),
      h('p', {}, q.status === 'held' ? t('ai.compare.heldNote') : (q.findings?.find((f) => f.level === 'block')?.note ?? t('ai.askUi.theChecksStoppedThis'))));
  }
  const answered = r.requests.filter((q) => q.status === 'answered');
  const texts = r.requests.map((q) => (q.status === 'answered' ? q.reply ?? '' : ''));
  const ag = answered.length >= 2 ? agreement(answered.map((q) => q.reply ?? '')) : null;
  const only = linesOnlyIn(texts);
  const nameOf = (q) => ({ anthropic: 'Claude', openai: 'ChatGPT', google: 'Gemini' })[q.provider] ?? q.engine;
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(t('ai.compare.copied')); } catch { toast(t('ai.compare.couldntCopy')); } };
  return h('section', { class: 'ai-cmp-result', 'aria-live': 'polite' },
    ag && h('div', { class: `ai-cmp-agree lv-${ag.low ? 'care' : 'ok'}` },
      h('strong', {}, `${Math.round(ag.score * 100)}%`), h('span', {}, ag.low ? t('ai.compare.agreeLow') : t('ai.compare.agreeOk'))),
    h('div', { class: 'ai-cmp-cols' }, r.requests.map((q, i) => h('article', { class: 'ai-cmp-col' },
      h('header', {}, h('b', {}, nameOf(q)), h('span', { class: 'muted small' }, q.engine ?? ''),
        q.status === 'answered' && h('span', { class: 'ai-use-num small muted' }, `${(q.usage.inTok + q.usage.outTok).toLocaleString(locale())} ${t('ai.compare.tok')} · ${usdSmall(q.cost)}`)),
      q.status === 'answered'
        ? h('div', { class: 'ai-cmp-text' }, q.reply ?? '')
        : h('p', { class: 'ai-err small' }, q.note ?? t('ai.proxy.theAiCouldntAnswer')),
      only[i]?.length > 0 && h('div', { class: 'ai-cmp-only' }, h('span', { class: 'small' }, t('ai.compare.onlyThisOne', { name: nameOf(q) })),
        h('ul', { class: 'small' }, only[i].slice(0, 4).map((l) => h('li', {}, l)))),
      q.status === 'answered' && h('div', { class: 'ai-actions' }, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => copy(q.reply ?? '') }, t('ai.compare.copy')))))),
    h('p', { class: 'muted small' }, t('ai.askUi.readItCheckEveryName')));
}

/* ----------------------------------------------------------------- usage */
/**
 * Usage (alpha 0.10): this month's AI spend for the people who look after AI here. Read like a
 * meter: what's been spent, where the month lands at this pace, and against what limit. Then
 * where it goes, what it would cost on the other engines, and today's rate. Counts and money
 * only; never what anyone wrote.
 */
const usd = (v, digits = 2) => fmt.money(v ?? 0, 'USD', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const usdSmall = (v) => usd(v, (v ?? 0) > 0 && v < 0.1 ? 4 : 2);
function UsageTab() {
  const box = h('div', { class: 'ai-plan ai-use' }, h('p', { class: 'muted' }, t('ai.main.loading')));
  Promise.all([askApi('GET', '/api/ai/usage'), askApi('GET', '/api/ai/rates').catch(() => null)])
    .then(([u, r]) => box.replaceChildren(...UsageView(u, r)), (e) => box.replaceChildren(h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.usage.title'))), h('p', { class: 'ai-err' }, e.message)));
  return box;
}
function UsageView(d, rates) {
  const u = d.usage;
  const limit = u.spendCapped ? { kind: 'cap', usd: u.capUsd, pct: u.capPct, level: u.capLevel } : u.capped && u.allowance ? { kind: 'allowance', pct: u.pct, level: u.level } : null;
  const lv = (l) => (l === 'stop' ? 'stop' : l === 'warn' ? 'care' : 'ok');
  const payer = { dashi: t('ai.usage.payerDashi'), 'dashi-billed': t('ai.usage.payerTurnkey'), org: t('ai.usage.payerOrg', { company: d.engine.company }) }[d.engine.payer] ?? t('ai.main.noAiNow');
  const plugName = (id) => TABS.find((x) => x.id === id && x.group === 'weave')?.label ?? PLUGINS.find((p) => p.id === id)?.name ?? id;
  const plugTone = (id) => PLUGINS.find((p) => p.id === id)?.tone ?? PLUGINS.find((p) => p.id === 'ai')?.tone ?? 'var(--color-primary)';
  const maxPlugin = Math.max(...d.byPlugin.map((p) => p.cost || 0), 1e-9);
  const csv = () => {
    const rows = [['day', 'prompts', 'tokens', 'cost_usd'], ...d.daily.map((x) => [x.day, x.n, x.tok, (x.cost ?? 0).toFixed(6)])];
    const a = h('a', { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })), download: `dashi-ai-usage-${d.month}.csv` });
    document.body.append(a); a.click(); a.remove();
  };
  const rate = rates?.rates?.[d.engine.model];
  return [
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.usage.title')), h('p', {}, t('ai.usage.intro'))),
    // The meter: the one number this page is for.
    h('section', { class: 'ai-use-meter' },
      h('div', { class: 'ai-use-hero' },
        h('span', { class: 'ai-use-label' }, t('ai.usage.spentThisMonth', { month: monthName(d.month) })),
        h('strong', { class: 'ai-use-figure' }, usd(u.cost)),
        h('span', { class: 'ai-use-pace' }, d.dayNo < d.days ? t('ai.usage.onPace', { amount: usd(d.projected), day: String(d.days) }) : t('ai.usage.monthEnds'))),
      h('div', { class: 'ai-use-engine' },
        h('b', {}, d.engine.label), h('span', {}, d.engine.modeLabel), h('span', { class: 'muted' }, payer)),
      limit && h('div', { class: 'ai-use-limit' },
        h('div', { class: `ai-meter lv-${lv(limit.level)}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(limit.pct), 'aria-label': limit.kind === 'cap' ? t('ai.engine.capUsed') : t('ai.main.aiAllowanceUsed') }, h('span', { style: `width:${limit.pct}%` })),
        h('span', { class: 'small' }, limit.kind === 'cap' ? t('ai.usage.ofCap', { pct: String(limit.pct), cap: usd(limit.usd) }) : t('ai.usage.ofAllowance', { pct: String(limit.pct), tok: (u.allowance ?? 0).toLocaleString(locale()) }))),
      u.why && h('p', { class: u.level === 'stop' ? 'ai-err' : 'ai-warn small' }, u.why),
      MonthStrip(d)),
    // The ledger line: tokens and prompts, quieter than the money.
    h('dl', { class: 'ai-use-ledger' },
      h('div', {}, h('dt', {}, t('ai.usage.tokensIn')), h('dd', {}, u.inTok.toLocaleString(locale()))),
      h('div', {}, h('dt', {}, t('ai.usage.tokensOut')), h('dd', {}, u.outTok.toLocaleString(locale()))),
      h('div', {}, h('dt', {}, t('ai.usage.answered')), h('dd', {}, String(d.status.answered ?? 0))),
      h('div', {}, h('dt', {}, t('ai.usage.heldOrBlocked')), h('dd', {}, String((d.status.held ?? 0) + (d.status.blocked ?? 0) + (d.status.declined ?? 0)))),
      h('div', {}, h('dt', {}, t('ai.usage.failed')), h('dd', {}, String(d.status.failed ?? 0)))),
    h('div', { class: 'ai-use-cols' },
      h('section', { class: 'panel' }, h('h3', {}, t('ai.usage.whereItGoes')),
        d.byPlugin.length ? h('ul', { class: 'ai-use-bars' }, d.byPlugin.map((p) => h('li', {},
          h('span', { class: 'ai-use-bar-name' }, plugName(p.plugin)),
          h('span', { class: 'ai-use-bar' }, h('span', { style: `width:${Math.max(2, Math.round(((p.cost || 0) / maxPlugin) * 100))}%;--tone:${plugTone(p.plugin)}` })),
          h('span', { class: 'ai-use-num' }, usdSmall(p.cost)), h('span', { class: 'ai-use-num muted' }, n(p.n, 'prompt'))))) : h('p', { class: 'muted small' }, t('ai.usage.nothingYet')),
        d.byTask.length > 0 && h('details', { class: 'ai-use-tasks' }, h('summary', {}, t('ai.usage.byTask')),
          h('ul', {}, d.byTask.map((x) => h('li', {}, h('span', {}, `${plugName(x.plugin)} · ${x.task}`), h('span', { class: 'ai-use-num' }, usdSmall(x.cost))))))),
      h('section', { class: 'panel' }, h('h3', {}, t('ai.usage.onOtherEngines')),
        h('p', { class: 'muted small' }, t('ai.usage.onOtherEnginesAbout')),
        h('table', { class: 'table table-sm ai-use-table' },
          h('tbody', {}, d.elsewhere.map((e) => h('tr', { class: e.current ? 'is-current' : '' },
            h('td', {}, h('b', {}, e.name), h('div', { class: 'muted small' }, e.label)),
            h('td', { class: 'ai-use-num' }, usdSmall(e.cost)),
            h('td', { class: 'small muted' }, e.current ? t('ai.usage.yours') : ''))))))),
    h('div', { class: 'ai-use-cols' },
    d.byPerson && d.byPerson.length > 0 && h('section', { class: 'panel' }, h('h3', {}, t('ai.usage.byPerson')),
      h('p', { class: 'muted small' }, t('ai.usage.byPersonAbout')),
      h('ul', { class: 'ai-use-people' }, d.byPerson.map((x) => h('li', {}, h('span', {}, x.name || t('ai.usage.someone')), h('span', { class: 'ai-use-num muted' }, n(x.n, 'prompt')), h('span', { class: 'ai-use-num' }, usdSmall(x.cost)))))),
    h('section', { class: 'panel ai-use-rate' }, h('h3', {}, t('ai.usage.todaysRate')),
      rate ? h('p', {}, t('ai.usage.rateLine', { model: rate.label, in: usdSmall(rate.in), out: usdSmall(rate.out) })) : h('p', { class: 'muted small' }, t('ai.usage.noRate')),
      rates && h('p', { class: 'muted small' },
        rate?.source === 'hand' ? t('ai.usage.rateHand', { day: rate.day ?? '' }) : rate?.source === 'checked' ? t('ai.usage.rateChecked', { day: rate.day ?? '' }) : t('ai.usage.rateSeed'), ' ',
        h('a', { href: rates.source.url, target: '_blank', rel: 'noopener' }, rates.source.name), ' · ',
        h('a', { href: rates.providers.find((p) => p.id === d.engine.provider)?.pricing ?? '#', target: '_blank', rel: 'noopener' }, t('ai.usage.officialPrices', { name: d.engine.name }))),
      rates?.usdCad && h('p', { class: 'muted small' }, t('ai.usage.inCad', { amount: fmt.money(u.cost * rates.usdCad, 'CAD'), rate: rates.usdCad.toFixed(4) })),
      rates?.changes?.length > 0 && h('ul', { class: 'small' }, rates.changes.slice(0, 5).map((c) => h('li', {}, t('ai.usage.rateChanged', { day: c.day, model: c.label, from: usdSmall(c.from.out), to: usdSmall(c.to.out) })))))),
    h('div', { class: 'ai-actions' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: csv }, icon('download', 14), t('ai.usage.downloadCsv')),
      h('a', { class: 'btn btn-sm btn-ghost', href: '#keys' }, icon('key', 14), t('ai.main.keys'))),
    h('p', { class: 'muted small' }, t('ai.usage.footnote')),
  ];
}
/** The month as a strip of days: a bar per day for its spend, today ringed, days ahead left faint. */
function MonthStrip(d) {
  const byDay = Object.fromEntries(d.daily.map((x) => [Number(x.day.slice(8, 10)), x]));
  const max = Math.max(...d.daily.map((x) => x.cost || 0), 1e-9);
  const width = 640, G = 4, H = 44, W = (width - G * (d.days - 1)) / d.days;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${H + 14}`);
  svg.setAttribute('class', 'ai-use-strip');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('ai.usage.stripLabel', { n: String(d.daily.length) }));
  for (let day = 1; day <= d.days; day++) {
    const x = (day - 1) * (W + G), row = byDay[day];
    const hgt = row ? Math.max(3, Math.round(((row.cost || 0) / max) * H)) : 1.5;
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', String(x)); r.setAttribute('y', String(H - hgt)); r.setAttribute('width', String(W)); r.setAttribute('height', String(hgt)); r.setAttribute('rx', '1.5');
    r.setAttribute('class', day > d.dayNo ? 'is-ahead' : row ? 'is-spent' : 'is-quiet');
    if (row) { const tt = document.createElementNS(ns, 'title'); tt.textContent = `${row.day}: ${usdSmall(row.cost)} · ${n(row.n, 'prompt')}`; r.append(tt); }
    svg.append(r);
    if (day === d.dayNo) {
      const m = document.createElementNS(ns, 'rect');
      m.setAttribute('x', String(x - 1.5)); m.setAttribute('y', String(H + 4)); m.setAttribute('width', String(W + 3)); m.setAttribute('height', '3'); m.setAttribute('rx', '1.5'); m.setAttribute('class', 'is-today');
      svg.append(m);
    }
  }
  return h('figure', { class: 'ai-use-strip-wrap' }, svg,
    h('figcaption', { class: 'muted small' }, h('span', {}, '1'), h('span', {}, String(d.days))));
}

/** This month's AI use, against the plan's allowance where one applies. */
function Usage(u) {
  if (!u) return null;
  const tok = u.used ?? u.inTok + u.outTok;
  return h('section', { class: 'panel ai-usage' },
    h('h3', {}, t('ai.main.thisMonth')),
    h('p', {}, h('strong', {}, String(u.prompts)), t('ai.main.promptsAnswered'), h('strong', {}, tok.toLocaleString(locale())), t('ai.main.tokens'), u.capped && u.allowance ? ` ${t('ai.auto.main.of', { toLocaleString: u.allowance.toLocaleString(locale()) })}` : ''),
    u.capped && u.allowance > 0 && h('div', { class: `ai-meter lv-${u.level === 'stop' ? 'stop' : u.level === 'warn' ? 'care' : 'ok'}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(u.pct), 'aria-label': t('ai.main.aiAllowanceUsed') }, h('span', { style: `width:${u.pct}%` })),
    u.why && h('p', { class: u.level === 'stop' ? 'ai-err' : 'ai-warn small' }, u.why),
    u.spendCapped && h('div', { class: `ai-meter lv-${u.capLevel === 'stop' ? 'stop' : u.capLevel === 'warn' ? 'care' : 'ok'}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(u.capPct), 'aria-label': t('ai.engine.capUsed') }, h('span', { style: `width:${u.capPct}%` })),
    h('p', { class: 'muted small' }, t('ai.engine.spendSoFar', { cost: (u.cost ?? 0).toFixed(2) }), u.spendCapped ? ` ${t('ai.engine.ofCap', { cap: u.capUsd.toFixed(2) })}` : ''),
    !u.capped && !u.spendCapped && h('p', { class: 'muted small' }, t('ai.engine.notCappedByDashi')));
}
async function askApi(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? t('ai.main.theServerSaid', { status: res.status }));
  return out;
}

/* ----------------------------------------------------------------- proxy */
function Proxy() {
  const step = (ic, title, text, state) => h('li', { class: `ai-step st-${state}` }, h('span', { class: 'ai-step-ic' }, icon(ic, 18)), h('div', {}, h('b', {}, title), h('p', {}, text)), h('span', { class: 'ai-step-state' }, state === 'now' ? t('ai.main.worksNow') : t('ai.main.planned')));
  return h('div', { class: 'ai-plan' },
    h('div', { class: 'ai-intro' }, h('h2', {}, t('ai.main.claudeThroughDashi')),
      h('p', {}, t('ai.main.theAimYourOrganisationTalks'))),
    h('ol', { class: 'ai-flow' },
      step('pencil', t('ai.main.someoneWritesAPrompt'), t('ai.main.inAiOrFromA'), 'now'),
      step('checklist', t('ai.main.checkedInTheBrowser'), t('ai.main.theAiLiteracyChecksPersonal'), 'now'),
      step('history', t('ai.main.recorded'), t('ai.main.theSaferCopyGoesIn'), 'now'),
      step('handshake', t('ai.main.aPersonLooksIfIt'), t('ai.main.flaggedPromptsWaitInReview'), 'now'),
      step('shield', t('ai.main.checkedAgainOnTheServer'), t('ai.main.theSameChecksPlusHeld'), 'now'),
      step('sparkle', t('ai.main.sentToClaude'), t('ai.main.onlyTheSaferCopyInside'), 'planned'),
      step('chats', t('ai.main.theAnswerComesBack'), t('ai.main.shownHereAndLoggedWith'), 'now')),
    h('section', { class: 'panel' }, h('h3', {}, t('ai.main.notYet')),
      h('p', { class: 'muted small' }, t('ai.main.noCallsLeaveDashiAnd'), String(doc.settings.keepDays ?? KEEP_DAYS_DEFAULT), t('ai.main.days'))));
}

window.addEventListener('hashchange', render);
render();
