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
import { SLIPS, SLIP_KINDS, scoreSlips, GYM, gymScore, whyOf } from './gym.js';
import { locale } from '../i18n/index.js';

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
const nameOf = (id) => org.staff?.[id]?.name ?? 'Someone';

/*
 * Two sub-tools under one AI plugin (d, 2026-11-30): weaveAI, where people make
 * things with AI (Pipes, the NS tools, the ontology bench, practice), and
 * temperAI, where the organisation looks after how AI is used (checks, log,
 * review, profiles, rule cards, briefing, keys). Making and guarding are the
 * same job from two sides: the rules kept in temperAI are what weaveAI runs on.
 */
const GROUPS = [
  { id: 'weave', label: 'weaveAI', sub: 'Make with AI: shape what goes in and what comes out' },
  { id: 'temper', label: 'temperAI', sub: 'Look after how your organisation uses AI' },
];
const TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'pipes', label: 'Pipes', icon: 'flow', group: 'weave' },
  { id: 'muse', label: 'Muse', icon: 'spark', group: 'weave' },
  { id: 'weaves', label: 'Weaves', icon: 'seal', group: 'weave' },
  { id: 'ns', label: 'NS tools', icon: 'sparkle', group: 'weave' },
  { id: 'bench', label: 'Ontology bench', icon: 'books', group: 'weave' },
  { id: 'practice', label: 'Practice', icon: 'sec-learn', group: 'weave' },
  { id: 'check', label: 'Check a prompt', icon: 'checklist', group: 'temper' },
  { id: 'log', label: 'Prompt log', icon: 'history', group: 'temper' },
  { id: 'review', label: 'Review', icon: 'handshake', group: 'temper' },
  { id: 'profiles', label: 'Profiles', icon: 'package', group: 'temper' },
  { id: 'rules', label: 'Rule cards', icon: 'scales', group: 'temper' },
  { id: 'briefing', label: 'Board briefing', icon: 'doc', group: 'temper' },
  { id: 'tools', label: 'AI tools', icon: 'plug', group: 'temper', more: true },
  { id: 'keys', label: 'Keys', icon: 'key', group: 'temper', more: true },
  { id: 'proxy', label: 'Claude proxy', icon: 'flow', group: 'temper', more: true },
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
const n = (count, word, plural = `${word}s`) => `${count} ${count === 1 ? word : plural}`;
const when = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function render() {
  const view = TABS.some((t) => t.id === route()) ? route() : 'home';
  drawSide(view);
  setCrumbs([]);
  if (proxy.list === null && !proxy.loading) loadProxy();
  const pages = { home: Home, check: Check, log: Log, review: Review, tools: Tools, profiles: Profiles, rules: Rules, practice: Practice, briefing: Briefing, keys: Keys, proxy: Proxy, pipes: Lab, muse: Lab, weaves: Weaves, ns: Lab, bench: Lab };
  const group = TABS.find((t) => t.id === view)?.group;
  const g = GROUPS.find((x) => x.id === group);
  // The header's tabs: the open sub-tool's own, or (on Home) the two sub-tools.
  const tabs = g ? [TABS[0], ...TABS.filter((t) => t.group === group)]
    : [TABS[0], { id: 'weave', label: 'weaveAI', icon: 'flow', href: '#pipes' }, { id: 'temper', label: 'temperAI', icon: 'shield', href: '#check' }];
  main.classList.toggle('ai-on-lab', view in LAB_TAB);
  main.replaceChildren(h('div', { class: 'ai-page' }, PluginHeader('ai', { title: g ? `AI · ${g.label}` : undefined, tabs, current: view }), (Object.hasOwn(pages, view) ? pages[view] : Home)(view)));
  if (view in LAB_TAB) lab?.setTab(LAB_TAB[view]);
}

function drawSide(view) {
  const subs = { home: 'AI as a collaborator, people in charge', check: 'Look it over before it goes anywhere', log: n(Object.keys(doc.log).length + (proxy.list?.length ?? 0), 'prompt'), review: waiting().length + proxyHeld().length ? `${n(waiting().length + proxyHeld().length, 'prompt')} waiting` : 'Nothing waiting', tools: n(tools().length, 'tool'), profiles: Object.keys(doc.profiles ?? {}).length ? `${PACKS.filter((p) => doc.profiles?.[p.id]).map((p) => p.name).join(', ') || 'A pack'} installed` : 'Packs for your sector', rules: openFlags() ? `${n(openFlags(), 'flag')} to look at` : 'Who looks after each rule', practice: 'Your learning path, Prompt Gym, Spot the Slip', pipes: 'Blocks and pipes that carry a prompt through', muse: 'Constraints, possibilities and roles for creative work', weaves: Object.keys(doc.weaves ?? {}).length ? `${n(Object.values(doc.weaves).filter(isSigned).length, 'weave')} signed off` : 'Saved pipes that travel', ns: 'The neuro-symbolic tools on your facts', bench: 'Ontologies, sector guards, scope checks', briefing: 'One page for the board', keys: keyState ? keyState.label : 'Platform, turnkey or your own', proxy: 'Mocked until a key is added' };
  const item = (t) => ({ label: t.label, sub: subs[t.id], icon: t.icon, href: `#${t.id}`, on: view === t.id, badge: t.id === 'review' && waiting().length + proxyHeld().length ? String(waiting().length + proxyHeld().length) : t.id === 'rules' && openFlags() && leading() ? String(openFlags()) : null });
  side = swapSide(side, SideNav({ label: 'AI', sections: [
    { title: 'AI · experimental', items: [item(TABS[0])] },
    ...GROUPS.map((g) => ({ title: g.label, items: TABS.filter((t) => t.group === g.id).map(item) })),
    tools().length > 0 && { title: 'AI tools', items: tools().map((p) => ({ label: p.name, sub: p.short, icon: p.icon ?? 'plug', href: linkTo(p.id) })) },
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
  if (sections && (route() === 'pipes' || route() === 'muse')) side = swapSide(side, SideNav({ label: 'weaveAI', sections: [{ title: 'AI', items: [{ label: 'AI home', sub: 'weaveAI and temperAI', icon: 'home', href: '#home' }] }, ...sections] }));
}

/* ------------------------------------------------------------------ weaves */
/** Pipes and Muse save weaves here, and list them in their side nav. */
const weaveHooks = {
  async save(patch) {
    if (!canEdit) { toast('You can look, but not save weaves here.'); return; }
    if (!patch.blocks.some((b) => b.type === 'prompt')) { toast('A weave starts from a Prompt block: add one first.'); return; }
    const v = await uiForm({ title: 'Save as a weave', message: 'A weave is a copy of this pipe that can travel: into a Teach block, the command box or the rack. An AI lead signs it off before it is used anywhere.',
      fields: [{ name: 'name', label: 'Name', required: true, placeholder: 'Plain-words check' }, { name: 'purpose', label: 'What it is for', type: 'textarea', placeholder: 'Turns a draft into plain words for families, and flags jargon.' }], ok: 'Save weave' });
    if (!v) return;
    doc.weaves ??= {};
    const same = Object.values(doc.weaves).find((w) => w.name.toLowerCase() === String(v.name).trim().toLowerCase());
    const w = same ? { ...updateWeave(same, patch), purpose: String(v.purpose ?? '').trim() || same.purpose } : makeWeave(patch, { id: uid('wv'), name: v.name, purpose: v.purpose, by: me?.id ?? null });
    doc.weaves[w.id] = w;
    save(same ? `Saved a new version of “${w.name}”. ${isSigned(w) ? '' : 'It needs signing off again.'}` : `Saved “${w.name}”. An AI lead signs it off in AI › Weaves.`);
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
        h('span', { class: `ai-weave-state ${ok ? 'ok' : 'wait'}` }, ok ? `Signed off by ${who(w.signedBy)}` : w.signedBy ? 'Changed since sign-off' : 'Waiting for sign-off')),
      w.purpose && h('p', {}, w.purpose),
      h('p', { class: 'muted small' }, `${f.blocks.join(' → ')}. Each run asks Claude ${f.asks === 1 ? 'once' : `${f.asks} times`}, through Dashi’s proxy.`),
      h('div', { class: 'ai-weave-uses' },
        h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!w.helper, disabled: !canEdit, onchange: (e) => set(w, { helper: e.target.checked }, e.target.checked ? 'Offered in the command box (once signed off).' : 'Not in the command box.') }), ' In the command box: type “', w.name, ': your words”'),
        h('label', {}, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: !!w.rack, disabled: !canEdit, onchange: (e) => set(w, { rack: e.target.checked }, e.target.checked ? 'Offered as a rack module in Rhizome (once signed off).' : 'Not in the rack.') }), ' As a module in Rhizome’s rack'),
        h('p', { class: 'muted small' }, icon('sec-learn', 12), ' In Teach: pick it in a Weave block. The block keeps a copy of the signed version, and asks the author to confirm learners’ words go to Claude.')),
      h('footer', { class: 'ai-weave-foot' },
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { location.hash = '#pipes'; const open = () => (lab ? lab.openPatch('pipes', w.patch, `Opened “${w.name}”.`) : setTimeout(open, 150)); setTimeout(open, 0); } }, icon('flow', 12), 'Open on the canvas'),
        leading() && canEdit && !ok && h('button', { type: 'button', class: 'btn btn-xs btn-primary', onclick: async () => {
          if (!(await uiConfirm(`Sign off “${w.name}”? It can then be used in Teach, the command box and the rack. Each run sends text to Claude through Dashi’s proxy, and ${f.asks === 1 ? 'asks once' : `asks ${f.asks} times`}.`, { title: 'Sign off a weave', ok: 'Sign off' }))) return;
          set(signOff(w, me?.id ?? 'admin'), {}, `Signed off “${w.name}”.`);
        } }, icon('seal', 12), 'Sign off'),
        leading() && canEdit && ok && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => set(w, { signedBy: null, signedAt: null, signedHash: null }, `Sign-off taken back from “${w.name}”. Teach blocks with a copy stop running it.`) }, 'Take back sign-off'),
        !leading() && !ok && h('span', { class: 'muted small' }, 'An AI lead or the admin signs weaves off.'),
        canEdit && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: async () => { if (await uiConfirm(`Delete the weave “${w.name}”? Teach blocks keep their own copy.`, { danger: 'Delete' })) { delete doc.weaves[w.id]; save('Weave deleted.'); render(); } } }, icon('trash', 12), 'Delete')));
  };
  return h('div', {},
    h('p', { class: 'muted ai-lead' }, 'A weave is a saved pipe that can travel to other parts of Dashi. Save one from Pipes or Muse (Tools › Save as a weave); an AI lead signs it off before it is used.'),
    all.length ? h('div', { class: 'ai-weaves' }, all.map(card)) : h('div', { class: 'card empty-card' }, h('p', {}, 'No weaves yet. Build a pipe in Pipes or Muse, then choose Save as a weave.')));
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
      if (w) lab.openPatch('pipes', withInput(w, q ?? ''), `Opened the weave “${w.name}” with your words. Press Play to send them through.`);
      else if (q) lab.setQuestion(q);
      if (route() in LAB_TAB) lab.setTab(LAB_TAB[route()]);
    });
  }
  return h('div', {},
    view !== 'pipes' && view !== 'muse' && h('p', { class: 'ai-lab-note muted small' }, icon('info', 13), ' Testing and dev. ', view === 'ns' ? 'A question runs through the neuro-symbolic tools on your facts, then through Claude.' : 'Ontologies plug in here, and a sector profile guards the prompt and checks the answer.'),
    labHost);
}

/* ------------------------------------------------------------------ home */
function Home() {
  const log = Object.values(doc.log);
  return h('div', {},
    h('div', { class: 'ai-intro' },
      h('h2', {}, 'AI at ', org.name),
      h('p', {}, 'AI can be a collaborator in your change work: it drafts, summarises and suggests, and people decide. This is where that is kept honest. Prompts are checked before they go anywhere, logged without personal details, and anything risky waits for a person to look.'),
      h('p', { class: 'ai-soon' }, icon('info', 14), ' Experimental. Prompts go through Dashi’s Claude proxy, which answers with a labelled mock until a Claude key is added.')),
    h('div', { class: 'ai-stats' },
      Stat(log.length, 'prompts logged'), Stat(waiting().length, 'waiting for review'), Stat(log.filter((x) => x.level === 'stop').length, 'stopped by the checks'), Stat(tools().length, 'AI tools here')),
    h('div', { class: 'ai-cards' },
      Card('checklist', 'Check a prompt', 'AI literacy, as you type: personal data, risky uses and weak prompts, with a safe copy to use.', '#check'),
      Card('handshake', 'Human in the loop', 'Prompts the checks flag wait here for a person to read, note and clear.', '#review'),
      Card('history', 'Prompt log', 'What the org asks AI, without names, emails or numbers in it.', '#log'),
      Card('flow', 'Claude through Dashi', 'The plan: prompts recorded, checked and scanned on Dashi’s server before they go to Claude, and answers shown back here.', '#proxy')),
    GraphHealth(),
    tools().length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, 'AI tools'), ToolList()));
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
const GRADE_WORD = { good: 'In good shape', fair: 'Some weeding to do', poor: 'Needs attention' };
function GraphHealth() {
  const box = h('section', { class: 'ai-health', 'aria-live': 'polite' }, h('h2', { class: 'ai-h2' }, 'Graph health'),
    h('p', { class: 'muted small' }, 'The NS AI tools ground Claude in your own facts, so the facts need weeding like a garden. Checking…'));
  if (!plugins.has('rhizome')) {
    box.replaceChildren(h('h2', { class: 'ai-h2' }, 'Graph health'), h('p', { class: 'muted small' }, 'Switch on Rhizome to give the NS AI tools your facts; Dashi then checks them here.'));
    return box;
  }
  const draw = (hh) => box.replaceChildren(
    h('h2', { class: 'ai-h2' }, 'Graph health'),
    h('p', { class: 'muted small' }, 'The NS AI tools ground Claude in your own facts (maps, assets, plans and people, as you can see them), so the facts need weeding like a garden.'),
    h('div', { class: `ai-health-top is-${hh.grade}` },
      h('div', { class: 'ai-health-score' }, h('strong', {}, String(hh.score)), h('span', {}, 'out of 100')),
      h('div', {}, h('b', {}, GRADE_WORD[hh.grade]), h('p', { class: 'small muted' }, `${n(hh.entities, 'fact')} checked. ${hh.fixes.length ? 'Start with the first few fixes; leaks come first.' : 'Nothing to fix right now.'}`))),
    h('div', { class: 'ai-health-checks' }, hh.checks.map((c) => h('button', { type: 'button', class: 'ai-health-check', onclick: () => openHealth(c), disabled: !c.findings.length },
      h('span', { class: 'ai-health-label' }, h('b', {}, c.label), h('small', { class: 'muted' }, c.about)),
      h('span', { class: 'ai-health-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${c.score}%` })),
      h('span', { class: 'ai-health-n' }, c.findings.length ? n(c.findings.length, 'to fix', 'to fix') : 'All clear')))),
    hh.fixes.length > 0 && h('ol', { class: 'ai-health-fixes' }, hh.fixes.slice(0, 5).map((f) => h('li', {}, h('b', {}, f.name || 'Something'), ` · ${f.why} `, h('span', { class: 'muted' }, f.fix)))));
  if (health) draw(health);
  else loadHealth().then((hh) => { health = hh; draw(hh); }).catch(() => box.replaceChildren(h('h2', { class: 'ai-h2' }, 'Graph health'), h('p', { class: 'muted small' }, 'Couldn’t read the facts just now.')));
  return box;
}
function openHealth(c) {
  Drawer({
    title: c.label, sub: `${c.score} out of 100 · ${n(c.findings.length, 'thing', 'things')} to fix`,
    body: h('div', {}, h('p', { class: 'small' }, c.about),
      h('ul', { class: 'ai-health-list' }, c.findings.slice(0, 200).map((f) => h('li', {},
        h('b', {}, f.name || 'Something'), f.type && h('span', { class: 'ai-chip' }, f.type),
        h('p', { class: 'small' }, f.why), h('p', { class: 'small muted' }, f.fix)))),
      c.findings.length > 200 && h('p', { class: 'muted small' }, `And ${c.findings.length - 200} more.`)),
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
  const area = h('textarea', { class: 'textarea ai-text', rows: 9, name: 'ai-prompt', placeholder: 'Write or paste a prompt you mean to give an AI tool. It stays in your browser.', oninput: (e) => { draft.text = e.target.value; draw(); } }, draft.text);
  const purpose = h('input', { class: 'input input-sm', name: 'ai-purpose', placeholder: 'What is it for? (e.g. a first draft of the spring appeal)', value: draft.purpose, oninput: (e) => { draft.purpose = e.target.value; draw(); } });
  function draw() {
    const t = draft.text.trim();
    if (!t) { out.replaceChildren(h('p', { class: 'muted' }, 'The checks show here as you type: what to take out, what needs care, and how to get a better answer.')); return; }
    // The org's own policy rules (and any profile's) count here too, the same way the proxy reads them.
    const r = scanPrompt(t, { staffNames, policy: policyRules(loadDoc('plugin/ai-policy')), purpose: draft.purpose });
    const lv = LEVELS[r.level];
    out.replaceChildren(
      h('div', { class: `ai-verdict lv-${r.level}` }, h('b', {}, lv.label), h('span', {}, lv.note)),
      h('ul', { class: 'ai-findings' }, r.findings.map((f) => h('li', { class: `lv-${f.level}` },
        h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
        h('div', {}, h('b', {}, f.title), h('p', {}, f.note), f.hits && h('p', { class: 'ai-hits' }, f.hits.map((x) => h('code', {}, x))),
          canEdit && ['block', 'stop', 'care'].includes(f.level) && h('button', { type: 'button', class: 'btn btn-xs btn-ghost ai-flaglink', onclick: () => flagIt(f, r.redacted) }, icon('flag', 12), 'This was wrong'))))),
      r.redacted !== t && r.findings.some((f) => f.level === 'stop' || f.id === 'names') && h('div', { class: 'ai-safe' },
        h('h3', {}, 'A safer copy'),
        h('pre', {}, r.redacted),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { draft.text = r.redacted; area.value = r.redacted; draw(); } }, icon('magic', 13), 'Use the safer copy')),
      h('div', { class: 'ai-actions' },
        canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => logIt(r) }, icon('history', 14), r.level === 'ok' && doc.settings.review !== 'all' ? 'Log it' : 'Log it for review'),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: (e) => send(e.currentTarget) }, icon('sparkle', 14), 'Send through the proxy')),
      answer);
  }
  async function send(btn) {
    btn.disabled = true;
    answer.replaceChildren(h('p', { class: 'muted' }, 'Checking on the server…'));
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
    save(needs ? 'Logged, and waiting for a person to look' : 'Logged');
    draft.text = ''; draft.purpose = '';
    render();
  }
  draw();
  return h('div', { class: 'ai-check' },
    h('section', { class: 'panel' }, h('h2', {}, 'Check a prompt before it goes anywhere'), area, purpose,
      h('p', { class: 'muted small' }, 'Only the safer copy is logged: emails, phone numbers, ID numbers, postal codes and colleagues’ names come out first.'),
      h('p', { class: 'muted small ai-notice' }, icon('shield', 13), ' Sent prompts are checked again on Dashi’s server and kept for ', String(doc.settings.keepDays ?? KEEP_DAYS_DEFAULT), ' days. You and the people who review AI here can read them; Dashi’s platform admin can’t. The checks help, but they can miss things: you are still the one who decides what goes in.')),
    h('section', { class: 'panel' }, out),
    h('section', { class: 'panel ai-tipsbox' }, h('h2', {}, 'Good prompts, briefly'),
      h('ol', {},
        h('li', {}, h('b', {}, 'Say who it’s for'), ' and what they already know.'),
        h('li', {}, h('b', {}, 'Give it what it needs'), ': the facts, your notes, an example of the tone you want.'),
        h('li', {}, h('b', {}, 'Ask for a shape'), ': three bullets, 150 words, a table.'),
        h('li', {}, h('b', {}, 'Check what comes back'), ': every figure, name and source. It can sound sure and be wrong.'),
        h('li', {}, h('b', {}, 'Say so'), ' when AI helped make something people will read.'))));
}

/** "This was wrong": for each finding that stopped or held a prompt, a way to tell the rule's owner. */
function FlagRow(findings, prompt) {
  const flaggable = findings.filter((f) => ['block', 'stop', 'care'].includes(f.level) && f.id !== 'short');
  if (!canEdit || !flaggable.length) return null;
  return h('div', { class: 'ai-flagrow' }, h('span', { class: 'muted small' }, 'Did a rule get this wrong?'),
    flaggable.map((f) => h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => flagIt(f, prompt) }, icon('flag', 12), f.title.replace(/^Your AI policy: /, ''))));
}
function flagIt(f, prompt) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-flag-note', placeholder: 'What did it get wrong? (e.g. “this is public information”)' });
  const share = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'ai-flag-share' });
  const d = Drawer({
    title: 'This rule got it wrong', sub: f.title,
    body: h('div', { class: 'ai-entry' },
      h('p', {}, 'Your note goes to the person who looks after this rule. They can change the rule or explain it.'),
      h('label', { class: 'ai-field' }, h('span', {}, 'Your note'), note),
      prompt && h('label', { class: 'check small' }, share, h('span', {}, ' Share the safer copy of my prompt with them (names, emails and numbers are already out)'))),
    actions: [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      const id = uid('fl');
      doc.flags ??= {};
      doc.flags[id] = newFlag({ id, by: me?.id ?? null, findingId: f.id, title: f.title, note: note.value, prompt: share.checked ? prompt : null });
      save('Sent to the rule’s owner'); d.close(); render();
    } }, icon('flag', 14), 'Send')],
  });
}

/** What the proxy did with a prompt. */
function Answer(r) {
  const head = {
    answered: [r.engine ?? 'Answered', 'A person reads this, checks every figure and name, and decides what to use.'],
    held: ['Waiting for review', 'The checks flagged this, so it waits for someone who looks after AI here. Nothing has been sent.'],
    blocked: ['Not sent', r.findings?.find((f) => f.level === 'block')?.note ?? 'The checks stopped this.'],
    declined: ['Declined', r.note ?? 'A reviewer decided not to send it.'],
  }[r.status] ?? [r.status, ''];
  return h('div', { class: `ai-answer st-${r.status}` },
    h('div', { class: 'ai-answer-head' }, h('b', {}, head[0]), r.engine?.includes('mocked') && h('span', { class: 'ai-chip' }, 'Mocked'), h('span', { class: 'muted small' }, head[1])),
    r.reply && h('pre', { class: 'ai-reply' }, r.reply),
    r.status === 'answered' && r.reply && h('button', { type: 'button', class: 'btn btn-xs btn-ghost ai-whylink', onclick: () => openWhy(r) }, icon('help', 13), 'Why did it say that?'),
    ['blocked', 'held'].includes(r.status) && FlagRow(r.findings ?? [], r.text),
    r.usage?.inTok > 0 && h('p', { class: 'muted small' }, `About ${r.usage.inTok + r.usage.outTok} tokens (${r.usage.inTok} in, ${r.usage.outTok} out), roughly US$${costOf(r.usage.inTok, r.usage.outTok).toFixed(4)} on Claude.`));
}
function ProxyRow(r) {
  return h('li', { class: `ai-row lv-${r.level}` },
    h('button', { type: 'button', onclick: () => openRequest(r) },
      h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ai-row-text' }, h('b', {}, r.purpose || r.text.slice(0, 80)), h('small', {}, `${r.by ?? 'Someone'} · ${when(r.at)} · ${r.plugin}`)),
      h('span', { class: `badge badge-sm ${r.status === 'held' ? 'badge-warning' : r.status === 'answered' ? 'badge-success' : 'badge-ghost'} badge-soft` }, STATUS_LABELS[r.status] ?? r.status)));
}
/** One proxy request in a drawer: the safer copy, the findings, the answer, and the review. */
function openRequest(r) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-proxy-note', placeholder: 'A note for the log (what you checked)' }, r.note ?? '');
  const decide = async (decision) => {
    try {
      const { request } = await reviewRequest(r.id, decision, note.value.trim());
      proxy.list = (proxy.list ?? []).map((x) => (x.id === request.id ? request : x));
      toast(decision === 'send' ? 'Sent' : 'Declined');
      d.close(); render();
    } catch (e) { toast(e.message); }
  };
  const d = Drawer({
    title: r.purpose || 'A prompt sent through the proxy', sub: `${r.by ?? 'Someone'} · ${when(r.at)} · ${STATUS_LABELS[r.status] ?? r.status}`,
    body: h('div', { class: 'ai-entry' },
      h('pre', {}, r.text),
      r.findings?.length > 0 && h('ul', { class: 'ai-findings' }, r.findings.map((f) => h('li', { class: `lv-${f.level === 'block' ? 'stop' : f.level}` }, h('span', { class: 'ai-dot', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, f.title), h('p', {}, f.note))))),
      Answer(r),
      r.reviewer && h('p', { class: 'small' }, `${r.status === 'declined' ? 'Declined' : 'Sent'} by ${r.reviewer}`, r.note ? `: ${r.note}` : ''),
      proxy.canReview && r.status === 'held' && h('label', { class: 'ai-field' }, h('span', {}, 'Review note'), note)),
    actions: [
      r.mine && h('button', { class: 'btn btn-sm btn-ghost', onclick: async () => {
        try { await askApi('DELETE', `/api/ai/requests/${encodeURIComponent(r.id)}`); proxy.list = (proxy.list ?? []).filter((x) => x.id !== r.id); toast('Deleted'); d.close(); render(); } catch (e) { toast(e.message); }
      } }, icon('trash', 14), 'Delete my prompt'),
      ...(proxy.canReview && r.status === 'held' ? [
        h('button', { class: 'btn btn-sm', onclick: () => decide('decline') }, 'Decline'),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => decide('send') }, icon('check', 14), 'Send it'),
      ] : []),
    ].filter(Boolean),
  });
}

/* ------------------------------------------------------------------- log */
function Log() {
  const rows = Object.values(doc.log).sort((a, b) => b.at.localeCompare(a.at));
  const sent = proxy.list ?? [];
  const through = h('section', {}, h('h2', { class: 'ai-h2' }, 'Through the Claude proxy'),
    proxy.error ? h('p', { class: 'ai-err' }, proxy.error)
      : sent.length ? h('ul', { class: 'ai-log' }, sent.map(ProxyRow))
        : h('p', { class: 'muted' }, proxy.list === null ? 'Loading…' : 'Nothing sent yet. Prompts sent from Check a prompt, or from any plugin’s AI help, show here with their answers.'));
  if (!rows.length) return h('div', {}, through, h('h2', { class: 'ai-h2' }, 'Checked and logged'), h('div', { class: 'card empty-card' }, h('p', {}, 'Nothing logged yet. Prompts you check and log show here, without personal details.'), h('a', { class: 'btn btn-sm', href: '#check' }, 'Check a prompt')));
  return h('div', {}, through,
    h('h2', { class: 'ai-h2' }, 'Checked and logged'),
    h('p', { class: 'muted ai-lead' }, `${n(rows.length, 'prompt')} logged. Only safer copies are kept.`),
    h('ul', { class: 'ai-log' }, rows.map(Row)));
}
function Row(x) {
  return h('li', { class: `ai-row lv-${x.level}` },
    h('button', { type: 'button', onclick: () => openEntry(x) },
      h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ai-row-text' }, h('b', {}, x.purpose || x.text.slice(0, 80)), h('small', {}, `${nameOf(x.by)} · ${when(x.at)}`)),
      h('span', { class: `badge badge-sm ${x.status === 'review' ? 'badge-warning' : x.status === 'cleared' ? 'badge-success' : 'badge-ghost'} badge-soft` }, { review: 'Waiting for review', cleared: 'Cleared', logged: 'Logged', held: 'Held back' }[x.status] ?? x.status)));
}
/** One prompt in a drawer: its text, what the checks found, and the review. */
function openEntry(x) {
  const note = h('textarea', { class: 'textarea', rows: 3, name: 'ai-note', placeholder: 'A note for the log (what you checked, what you changed)' }, x.note ?? '');
  const decide = (status) => { x.status = status; x.reviewer = me?.id ?? null; x.note = note.value.trim(); x.reviewedAt = new Date().toISOString(); save(status === 'cleared' ? 'Cleared' : 'Held back'); d.close(); render(); };
  const d = Drawer({
    title: x.purpose || 'A logged prompt', sub: `${nameOf(x.by)} · ${when(x.at)} · ${LEVELS[x.level]?.label ?? ''}`,
    body: h('div', { class: 'ai-entry' },
      h('pre', {}, x.text),
      x.findings?.length > 0 && h('p', { class: 'muted small' }, 'The checks found: ', x.findings.join(', ')),
      x.reviewer && h('p', { class: 'small' }, `${x.status === 'cleared' ? 'Cleared' : 'Held back'} by ${nameOf(x.reviewer)}`, x.note ? `: ${x.note}` : ''),
      canEdit && x.status === 'review' && h('label', { class: 'ai-field' }, h('span', {}, 'Review note'), note)),
    actions: canEdit && x.status === 'review' ? [
      h('button', { class: 'btn btn-sm', onclick: () => decide('held') }, 'Hold it back'),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => decide('cleared') }, icon('check', 14), 'Clear it'),
    ] : [],
  });
}

/* ---------------------------------------------------------------- review */
function Review() {
  const list = waiting();
  const opts = [['stop', 'Only prompts the checks stop'], ['care', 'Prompts that need care or are stopped'], ['all', 'Every prompt']];
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, 'Human in the loop'),
      h('p', {}, 'AI helps; people decide. Prompts the checks flag wait here until someone reads them, adds a note, and clears or holds them back. Prompts sent through the Claude proxy wait here before they go, if the checks flag them.')),
    h('section', { class: 'panel ai-setting' }, h('h3', {}, 'What waits for a person'),
      h('div', { role: 'radiogroup', class: 'ai-radios' }, opts.map(([v, label]) => h('label', {},
        h('input', { type: 'radio', name: 'ai-review', value: v, checked: doc.settings.review === v, disabled: !canEdit, onchange: () => { doc.settings.review = v; save('Saved'); render(); } }), label)))),
    proxyHeld().length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, 'Held by the Claude proxy'),
      h('p', { class: 'muted small' }, proxy.canReview ? 'Nothing here has been sent. Read each one, then send it or decline it.' : 'Your prompts waiting for someone who looks after AI here.'),
      h('ul', { class: 'ai-log' }, proxyHeld().map(ProxyRow))),
    list.length ? h('section', {}, proxyHeld().length > 0 && h('h2', { class: 'ai-h2' }, 'Logged for review'), h('ul', { class: 'ai-log' }, list.map(Row)))
      : !proxyHeld().length && h('div', { class: 'card empty-card' }, h('p', {}, 'Nothing waiting. Flagged prompts show here.')));
}

/* ----------------------------------------------------------------- tools */
function ToolList() {
  const list = tools();
  return h('div', { class: 'ai-cards' }, list.map((p) => h('a', { class: 'ai-card', href: linkTo(p.id) }, icon(p.icon ?? 'plug', 20), h('b', {}, p.name), h('span', {}, p.blurb ?? ''))));
}
function Tools() {
  const off = AI_TOOLS.map((id) => PLUGINS.find((p) => p.id === id)).filter((p) => p && !plugins.has(p.id));
  return h('div', {},
    h('p', { class: 'muted ai-lead' }, 'The AI tools live inside this plugin. Each keeps its own records and settings.'),
    tools().length ? ToolList() : h('div', { class: 'card empty-card' }, h('p', {}, 'No AI tools are switched on for you yet.')),
    off.length > 0 && h('p', { class: 'muted small ai-off' }, `Not switched on here: ${off.map((p) => p.name).join(', ')}. An admin can switch them on in `, linkTo('org', '#plugins') ? h('a', { href: linkTo('org', '#plugins') }, 'Organisation → Plugins') : 'Organisation → Plugins', '.'));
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
    const ok = await uiConfirm(`${installed ? 'Update to' : 'Install'} ${pack.name} ${pack.version}? It adds ${n(scoped.items.length, 'record')} to your AI tools, and you sign it off as ${me?.name ?? 'the admin'}. Anything you’ve changed from the pack stays as you left it.`, { title: installed ? 'Update the profile' : 'Install the profile', ok: installed ? 'Update' : 'Install and sign off' });
    if (!ok) return;
    const plan = installPlan(docs, scoped, { by: me?.id ?? null, signedBy: me?.id ?? null, installed });
    apply(plan);
    doc.profiles[pack.id] = plan.record;
    save(`${pack.name}: ${n(plan.added.length, 'record')} added${plan.updated.length ? `, ${plan.updated.length} updated` : ''}${plan.kept.length ? `, ${plan.kept.length} of yours kept` : ''}`);
    render();
  };
  const remove = async (pack) => {
    if (!(await uiConfirm(`Take ${pack.name} out? Its records leave your AI tools, except the ones you changed: those stay, as your own.`, { title: 'Take the profile out', ok: 'Take it out', danger: true }))) return;
    const plan = uninstallPlan(docs, doc.profiles[pack.id]);
    apply(plan);
    delete doc.profiles[pack.id];
    save(`${pack.name} taken out${plan.kept.length ? `; ${n(plan.kept.length, 'record')} you changed stayed` : ''}`);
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
        h('span', { class: 'ai-chip' }, pack.soon ? (pack.placeholder ? 'Placeholder' : 'Coming') : inst ? `Installed ${inst.version}` : `Version ${pack.version}`),
        pack.example && h('span', { class: 'ai-chip' }, 'Example'),
        fits(pack) && h('span', { class: 'ai-chip is-fit' }, `Fits ${org.name}`)),
      h('p', { class: 'small' }, pack.summary),
      !pack.soon && h('p', { class: 'muted small' }, `Adds ${whatsIn(pack)}.`),
      pack.vocabularies?.length > 0 && !pack.soon && h('div', { class: 'ai-pack-vocab' }, h('span', { class: 'muted small' }, 'Speaks'),
        pack.vocabularies.map((v) => h('span', { class: 'ai-chip' }, VOCAB_NAMES[v] ?? v))),
      inst && h('p', { class: 'muted small' }, `Signed off by ${nameOf(inst.signedBy)} on ${when(inst.at)}. `,
        Object.entries(st.per).map(([d, c]) => `${PACK_TARGETS[d]}: ${c}`).join(' · '),
        st.changed ? ` · ${n(st.changed, 'record')} changed by you` : ''),
      pack.sources?.length > 0 && h('p', { class: 'muted small' }, 'Built on ', pack.sources.map((s, i) => [i ? ', ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.label)]), '. ', pack.licence, '.'),
      !pack.soon && h('div', { class: 'ai-actions' },
        !allowed ? h('span', { class: 'muted small' }, 'Sector packs come with the Organization plan and up.')
          : !leading() || !canEdit ? h('span', { class: 'muted small' }, 'Your organisation’s admin or an AI lead installs profiles.')
            : [
              (!inst || newer) && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => install(pack) }, icon('download', 14), inst ? `Update to ${pack.version}` : 'Install'),
              inst && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => remove(pack) }, 'Take it out'),
            ]));
  };
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, 'Sector profiles'),
      h('p', {}, 'A profile sets up AI here for your kind of organisation: principles and use rules in AI Policy Studio (the Claude proxy enforces the red and amber ones), tools in the AI Use Register, and starter prompts in Prompt Commons. Everything it adds is yours to change; Dashi marks what you changed and never overwrites it.'),
      h('p', { class: 'ai-soon' }, icon('info', 14), ' Profiles are Example packs: a strong start to adapt, not legal or clinical compliance.')),
    missing.length > 0 && h('p', { class: 'muted small ai-off' }, `Not switched on for you, so a profile skips them: ${missing.join(', ')}.`),
    h('div', { class: 'ai-packs' }, [...PACKS].sort((a, b) => Number(fits(b)) - Number(fits(a)) || Number(!!a.soon) - Number(!!b.soon)).map(card)));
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
    h('div', { class: 'ai-intro' }, h('h2', {}, 'Practice'),
      h('p', {}, 'A short self-check that points you to the courses worth taking, and two ways to practise with examples from your kind of work. Nothing here is sent anywhere or logged.')),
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
      h('span', {}, h('b', {}, c.title), h('small', { class: 'muted' }, `Fills: ${c.fills.join(', ')} · ends in a badge`)),
      href ? h('a', { class: 'btn btn-xs', href }, e ? 'Carry on' : 'Open in Learn') : h('span', { class: 'ai-chip' }, 'Not in Teach yet'));
  };
  const addCourses = () => {
    const policy = loadDoc('plugin/ai-policy');
    const rules = Object.values(policy?.collections?.rules ?? {});
    saveDoc('teach', withAiLiteracy(loadTeach(), org, { rules, by: me?.id ?? null }));
    toast(there ? 'Our AI rules course is up to date with your rules' : 'The AI literacy courses are in Teach, offered to everyone');
    box.replaceWith(PathBox());
  };
  box.append(
    h('h2', { class: 'ai-h2', id: 'ai-path-h' }, icon('seal', 16), ' Your AI literacy path'),
    h('p', { class: 'muted small' }, 'Say how sure you feel about each of these. Your answers stay with you; the path shows the courses that fill the gaps, each ending in a badge.'),
    h('label', { class: 'ai-field ai-path-role' }, h('span', {}, 'I’m answering as'),
      h('select', { class: 'select select-sm', name: 'ai-path-role', onchange: (ev) => { pathState.role = ev.target.value; keep(); } },
        ROLES.map((r) => h('option', { value: r.id, selected: r.id === p.role.id }, r.label)))),
    h('ol', { class: 'ai-path-check' }, statements.map((st) => h('li', {},
      h('span', { id: `ai-st-${st.id}` }, st.text),
      h('span', { class: 'ai-seg', role: 'group', 'aria-labelledby': `ai-st-${st.id}` }, ANSWERS.map((a) => h('button', {
        type: 'button', class: `ai-seg-btn${pathState.answers?.[st.id] === a.id ? ' is-on' : ''}`, 'aria-pressed': String(pathState.answers?.[st.id] === a.id),
        onclick: () => { pathState.answers = { ...pathState.answers, [st.id]: a.id }; keep(); },
      }, a.label)))))),
    h('div', { class: 'ai-path-out', 'aria-live': 'polite' },
      answered < statements.length && h('p', { class: 'small muted' }, `${answered} of ${statements.length} answered. Anything left blank counts as a gap.`),
      p.ready ? h('p', {}, h('b', {}, 'You’re set for your role.'), ' The courses are still there if you’d like the badges.')
        : h('div', {}, h('p', {}, h('b', {}, `${n(p.gaps.length, 'gap')} to fill: `), p.gaps.join(', '), '.'),
          h('ul', { class: 'ai-path-courses' }, p.courses.map(courseRow))),
      teachOn() && isAdmin() && canWriteDoc('teach') && h('p', { class: 'ai-path-admin' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: addCourses }, icon(there ? 'refresh' : 'plus', 14), there ? 'Refresh “Our AI rules” from the rules' : 'Add the AI literacy courses to Teach'),
        h('small', { class: 'muted' }, there ? ' The other three courses stay as you’ve edited them.' : ' Four short courses, offered to everyone; the last is built from your own rules.')),
      !teachOn() && h('p', { class: 'muted small' }, 'Switch on Teach and Learn to take these courses here.')));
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
    scores.replaceChildren(h('div', { class: 'ai-gym-total' }, h('strong', {}, String(r.total)), h('span', {}, r.blocked ? 'Stopped: fix the red item first' : r.total >= 85 ? 'Strong prompt' : r.total >= 60 ? 'Getting there' : 'Keep going')),
      bar('Clarity', r.clarity), bar('Care', r.care), bar('Grounding', r.grounding));
    coach.replaceChildren(...(r.coach.length ? r.coach.slice(0, 5).map((c) => h('li', {}, c.tip)) : [h('li', { class: 'is-done' }, 'Nothing to add. Try it through Check a prompt, or pick another scenario.')]));
  };
  const area = h('textarea', { class: 'textarea ai-text', rows: 7, name: 'ai-gym', 'aria-label': 'Your practice prompt', placeholder: 'Write your prompt here…', oninput: (e) => { gym.text = e.target.value; draw(); } }, gym.text);
  draw();
  return h('section', { class: 'ai-gym' },
    h('h2', { class: 'ai-h2' }, 'Prompt Gym'),
    h('div', { class: 'ai-gym-pick', role: 'group', 'aria-label': 'Scenario' }, scenarios.map((x) => h('button', { type: 'button', class: `ai-chip ai-chipbtn${x.id === sc.id ? ' is-on' : ''}`, 'aria-pressed': String(x.id === sc.id), onclick: () => { gym.id = x.id; gym.text = ''; render(); } }, x.title))),
    h('p', { class: 'small' }, h('b', {}, 'Your task: '), sc.task),
    sc.notes && h('p', { class: 'ai-gym-notes small' }, h('b', {}, 'Notes you can use: '), sc.notes),
    area, scores, coach);
}
function SlipBox(rounds) {
  const round = rounds.find((x) => x.id === slip.id) ?? rounds[0];
  const res = slip.checked ? scoreSlips(round, [...slip.picked]) : null;
  const pick = (i) => { if (slip.checked) return; if (slip.picked.has(i)) slip.picked.delete(i); else slip.picked.add(i); render(); };
  const choose = (id) => { slip.id = id; slip.picked = new Set(); slip.checked = false; render(); };
  return h('section', { class: 'ai-slip' },
    h('h2', { class: 'ai-h2' }, 'Spot the Slip'),
    h('div', { class: 'ai-gym-pick', role: 'group', 'aria-label': 'Round' }, rounds.map((x) => h('button', { type: 'button', class: `ai-chip ai-chipbtn${x.id === round.id ? ' is-on' : ''}`, 'aria-pressed': String(x.id === round.id), onclick: () => choose(x.id) }, x.title))),
    h('p', { class: 'small' }, h('b', {}, 'Someone asked: '), round.ask),
    h('p', { class: 'muted small' }, `AI’s answer has ${n(round.answer.filter((x) => x.slip).length, 'slip')} in it. Pick the sentences you wouldn’t trust.`),
    h('ol', { class: 'ai-slip-lines' }, round.answer.map((x, i) => {
      const state = !res ? (slip.picked.has(i) ? 'is-picked' : '') : x.slip ? (slip.picked.has(i) ? 'is-found' : 'is-missed') : slip.picked.has(i) ? 'is-doubted' : '';
      return h('li', {}, h('button', { type: 'button', class: `ai-slip-line ${state}`, 'aria-pressed': String(slip.picked.has(i)), onclick: () => pick(i) },
        h('span', {}, x.t),
        res && x.slip && h('small', { class: 'ai-slip-why' }, h('b', {}, `${SLIP_KINDS[x.slip.kind].label}. `), x.slip.why),
        res && !x.slip && slip.picked.has(i) && h('small', { class: 'ai-slip-why' }, 'This one was fine.')));
    })),
    h('div', { class: 'ai-actions' },
      !res ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !slip.picked.size, onclick: () => { slip.checked = true; render(); } }, icon('check', 14), 'Check my picks')
        : [h('b', { class: 'ai-slip-score' }, `${res.found.length} of ${res.total} found${res.doubted.length ? `, ${res.doubted.length} doubted that were fine` : ''}`),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => choose(rounds[(rounds.indexOf(round) + 1) % rounds.length].id) }, 'Next round')]),
    res && h('ul', { class: 'ai-gym-coach' }, [...new Set([...res.found, ...res.missed].map((x) => x.slip.kind))].map((k) => h('li', {}, h('b', {}, `${SLIP_KINDS[k].label}: `), SLIP_KINDS[k].tip))));
}

/* ------------------------------------------------------------ why did it say that? */
async function openWhy(r) {
  const body = h('div', { class: 'ai-why' }, h('p', { class: 'muted small' }, 'Reading the answer…'));
  Drawer({ title: 'Why did it say that?', sub: r.purpose || 'What shaped this answer', body });
  const { SECTOR_PROFILES, CATALOGUE, indexPack, tagAll } = await import('./ontology.js');
  const profile = SECTOR_PROFILES[org.aiProfile] ?? null;
  const ids = profile?.packs ?? ['dpv-pd'];
  const packs = (await Promise.all(ids.map(async (id) => { const e = CATALOGUE.find((c) => c.id === id); return e?.load ? indexPack(await e.load()) : null; }))).filter(Boolean);
  const w = whyOf({ request: r, promptTags: tagAll(r.text ?? '', packs), answerTags: tagAll(r.reply ?? '', packs), profile });
  const sec = (title, kids) => h('section', {}, h('h3', {}, title), kids);
  body.replaceChildren(
    w.mocked && h('p', { class: 'ai-soon small' }, icon('info', 13), ' This answer came from the labelled mock, not Claude: the card shows what would shape a real one.'),
    sec('What went in', [h('pre', { class: 'ai-reply' }, w.wentIn), h('p', { class: 'small' }, w.removed.length ? `Taken out first: ${w.removed.join(', ').toLowerCase()}.` : 'Nothing personal needed taking out.')]),
    sec('Rules that touched it', w.rules.length ? h('ul', {}, w.rules.map((x) => h('li', { class: `lv-${x.level}` }, x.title))) : h('p', { class: 'small' }, 'None: the checks and your policy let it through as it was.')),
    sec('Your words it landed on', w.landed.length ? h('div', { class: 'ai-pack-vocab' }, w.landed.map((x) => h('span', { class: 'ai-chip', title: x.path.join(' › ') }, x.label))) : h('p', { class: 'small muted' }, profile ? 'None of your vocabulary’s words.' : 'Install a sector profile to see which of your field’s words a prompt lands on.')),
    w.brought.length > 0 && sec('What the answer brought in', [h('p', { class: 'small' }, 'Words the answer used that the prompt didn’t: worth a look, since this is where an answer can drift.'), h('div', { class: 'ai-pack-vocab' }, w.brought.map((x) => h('span', { class: 'ai-chip' }, x.label)))]),
    sec('What to check before you use it', w.check.length ? h('ul', { class: 'ai-why-check' }, w.check.map((x) => h('li', {}, h('q', {}, x.line), h('small', { class: 'muted' }, ` ${x.why}`)))) : h('p', { class: 'small' }, 'Nothing stood out, but a person still reads every line.')));
}

/* ------------------------------------------------------------ rule cards */
const LEVEL_WORD = { block: 'Not sent', stop: 'Stopped or held', care: 'Care', go: 'Go ahead' };
const LEVEL_CLASS = { block: 'stop', stop: 'stop', care: 'care', go: 'ok' };
/**
 * AI leads: chips for who is named, and (for the admin) a search to add
 * someone. The menu sits over the page, so nothing below moves as you type.
 */
function LeadsPicker(people, editable) {
  const leads = doc.settings.leads;
  const setLeads = (ids) => { doc.settings.leads = ids; save('Saved'); render(); };
  const chip = (id) => {
    const s = org.staff?.[id];
    return h('span', { class: 'ai-leadchip' }, Avatar(s ?? { name: nameOf(id) }, 22),
      h('span', { class: 'ai-leadchip-text' }, h('b', {}, nameOf(id)), s?.title && h('small', { class: 'muted' }, s.title)),
      editable && h('button', { type: 'button', class: 'ai-leadchip-x', 'aria-label': `Remove ${nameOf(id)} as an AI lead`, onclick: () => setLeads(leads.filter((x) => x !== id)) }, '×'));
  };
  const chips = h('div', { class: 'ai-leadchips' }, leads.length ? leads.map(chip) : h('span', { class: 'muted small' }, 'None named yet; the admin looks after AI.'));
  if (!editable) return chips;
  const listId = 'ai-lead-options';
  const menu = h('ul', { class: 'ai-leadmenu', id: listId, role: 'listbox', hidden: true });
  let options = []; let active = -1;
  const input = h('input', { type: 'search', class: 'input input-sm ai-leadsearch', placeholder: 'Add an AI lead: type a name or role', autocomplete: 'off',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': listId, 'aria-autocomplete': 'list', 'aria-label': 'Add an AI lead' });
  const pick = (s) => { if (s) setLeads([...leads, s.id]); };
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    options = people.filter((s) => !leads.includes(s.id) && (!q || `${s.name} ${s.title ?? ''} ${s.email ?? ''}`.toLowerCase().includes(q))).slice(0, 8);
    active = Math.min(active, options.length - 1);
    menu.replaceChildren(...(options.length ? options.map((s, i) => h('li', { id: `${listId}-${i}`, role: 'option', class: `ai-leadopt${i === active ? ' is-active' : ''}`, 'aria-selected': String(i === active),
      onmousedown: (e) => { e.preventDefault(); pick(s); } }, Avatar(s, 22), h('span', {}, h('b', {}, s.name), s.title && h('small', { class: 'muted' }, ` · ${s.title}`))))
      : [h('li', { class: 'ai-leadopt muted', role: 'presentation' }, q ? 'Nobody matches that.' : 'Everyone is already a lead.')]));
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
    h('small', { class: 'muted' }, `${n(leads.length, 'lead')} of ${n(people.length, 'person', 'people')}`));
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
    h('b', {}, 'AI leads'),
    h('p', { class: 'muted small' }, 'AI leads sign off profiles, look after rules nobody else owns, and get the monthly digest. The admin can always do these too.'),
    LeadsPicker(people, isAdmin() && canEdit));
  const cardEl = (c) => h('button', { type: 'button', class: `ai-rule lv-${LEVEL_CLASS[c.level]}`, onclick: () => openCard(c, policy) },
    h('span', { class: 'ai-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'ai-rule-main' },
      h('b', {}, c.title),
      h('span', { class: 'small' }, c.sentence),
      h('small', { class: 'muted' }, `${LEVEL_WORD[c.level]} · ${c.owner ? `looked after by ${nameOf(c.owner)}` : 'nobody looks after this yet'} · review by ${c.reviewBy}`)),
    h('span', { class: 'ai-rule-tags' },
      c.pack && h('span', { class: 'ai-chip' }, `From ${c.pack}`),
      c.due && h('span', { class: 'ai-chip is-due' }, 'Review due'),
      c.open > 0 && h('span', { class: 'ai-chip is-flag' }, `${n(c.open, 'flag')}`),
      c.missesOpen > 0 && h('span', { class: 'ai-chip is-flag' }, `${n(c.missesOpen, 'near miss', 'near misses')}`)));
  const policyCards = cards.filter((c) => c.kind === 'policy');
  return h('div', {},
    h('div', { class: 'ai-intro' }, h('h2', {}, 'Rule cards'),
      h('p', {}, 'Every rule that can stop or hold a prompt, in one plain sentence, with the person who looks after it and when it is next reviewed. Anyone a rule stops can say it got it wrong; the note goes to the rule’s owner.'),
      canEdit && h('p', {}, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => reportNearMiss() }, icon('flag', 14), 'Report a near miss'), h('small', { class: 'muted' }, ' Something nearly went wrong with AI, or did? It helps the rules get better.'))),
    h('div', { class: 'ai-stats' }, Stat(cards.length, 'rules'), Stat(open.length, 'open flags'), Stat(misses.length, 'near misses to look at'), Stat(due.length, 'reviews due'), Stat(policyCards.filter((c) => c.level !== 'go' && !c.owner).length, 'policy rules with no owner')),
    leadsBox,
    Clashes(policy, cards),
    misses.length > 0 && (lead || misses.some((x) => x.by === me?.id)) && h('section', {}, h('h2', { class: 'ai-h2' }, 'Near misses to look at'),
      h('ul', { class: 'ai-log' }, misses.filter((x) => lead || x.by === me?.id).map((x) => h('li', { class: 'ai-row' }, h('button', { type: 'button', onclick: () => openNearMiss(x) },
        icon('warn', 14), h('span', { class: 'ai-row-text' }, h('b', {}, x.what.slice(0, 90) || 'A near miss'), h('small', {}, `${nameOf(x.by)} · ${when(x.at)} · ${CAUGHT.find((c) => c.id === x.caught)?.label ?? ''}`))))))),
    open.length > 0 && h('section', {}, h('h2', { class: 'ai-h2' }, 'Flags to look at'),
      h('ul', { class: 'ai-log' }, open.map((f) => h('li', { class: 'ai-row' }, h('button', { type: 'button', onclick: () => openFlag(f) },
        icon('flag', 14), h('span', { class: 'ai-row-text' }, h('b', {}, f.title), h('small', {}, `${nameOf(f.by)} · ${when(f.at)}${f.note ? ` · “${f.note.slice(0, 80)}”` : ''}`))))))),
    h('section', {}, h('h2', { class: 'ai-h2' }, 'Your AI policy'),
      policyCards.length ? h('div', { class: 'ai-rules' }, policyCards.map(cardEl)) : h('p', { class: 'muted' }, 'No use rules yet. Install a profile, or write rules in AI Policy Studio.')),
    h('section', {}, h('h2', { class: 'ai-h2' }, 'Dashi’s own checks'), h('p', { class: 'muted small' }, 'These run on every prompt. You can name who looks after each one and when you’ll look at it again; the check itself stays on.'),
      h('div', { class: 'ai-rules' }, cards.filter((c) => c.kind === 'check').map(cardEl))),
    h('section', { class: 'panel ai-digest' }, h('h2', { class: 'ai-h2' }, icon('mail', 15), ' The monthly digest, so far this month'),
      h('p', { class: 'muted small' }, 'On the first of each month the AI leads (or the admin) get this by email. Counts only: no prompt text leaves here.'),
      h('ul', {}, digestLines(digest, { org: org.name }).map((l) => h('li', { class: 'small' }, l)))),
    !lead && h('p', { class: 'muted small' }, 'Only the admin and AI leads change cards.'));
}
/* Rules that work against each other (final AI stage 3): two rules one word sends different ways, and rules that can never fire. */
const CLASH_WORD = { clash: 'Can’t both hold', overlap: 'One hides the other', silent: 'Never fires' };
function Clashes(policy, cards) {
  const found = contradictions(compileRules(policy));
  if (!found.length) return null;
  const cardOf = (id) => cards.find((c) => c.ruleId === id);
  const open = (id) => { const c = cardOf(id); if (c) openCard(c, policy); };
  return h('section', { class: 'ai-clashes' }, h('h2', { class: 'ai-h2' }, `Rules that work against each other (${found.length})`),
    h('p', { class: 'muted small' }, 'Dashi reads your policy rules as small logic rules and checks them against each other. Someone who looks after these rules should decide each one.'),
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
  const owner = h('select', { class: 'select select-sm', name: 'ai-card-owner', disabled: !lead }, h('option', { value: '' }, 'Nobody yet'), people.map((s) => h('option', { value: s.id, selected: s.id === c.owner }, s.name)));
  const reviewBy = h('input', { class: 'input input-sm', type: 'date', name: 'ai-card-review', value: c.reviewBy, disabled: !lead });
  const sentence = h('textarea', { class: 'textarea', rows: 3, name: 'ai-card-sentence', disabled: !lead }, c.sentence);
  const mine = Object.values(doc.flags ?? {}).filter((f) => f.ruleId === c.ruleId).sort((a, b) => b.at.localeCompare(a.at));
  const misses = Object.values(doc.nearMisses ?? {}).filter((x) => x.ruleId === c.ruleId).sort((a, b) => b.at.localeCompare(a.at));
  const rule = c.kind === 'policy' ? policy?.collections?.rules?.[c.ruleId] : null;
  const d = Drawer({
    title: c.title, sub: `${LEVEL_WORD[c.level]}${c.pack ? ` · from the ${c.pack} profile` : c.kind === 'check' ? ' · one of Dashi’s own checks' : ' · your own rule'}`,
    body: h('div', { class: 'ai-entry' },
      h('label', { class: 'ai-field' }, h('span', {}, 'In one plain sentence'), sentence),
      h('label', { class: 'ai-field' }, h('span', {}, 'Who looks after it'), owner),
      h('label', { class: 'ai-field' }, h('span', {}, 'Review by'), reviewBy),
      rule && h('details', { class: 'ai-logic' }, h('summary', {}, 'As logic'),
        h('p', { class: 'muted small' }, 'How Pipes’ Rule check reads this rule: it fires when the prompt mentions any of these words, or a concept an ontology found by that name.'),
        h('pre', {}, ruleText(compileRules(policy).find((r) => r.id === c.ruleId) ?? { level: 'go', words: [] }))),
      rule && h('p', { class: 'muted small' }, 'The rule itself (its light, safeguards and flag words) lives in ', linkTo('ai-policy') ? h('a', { href: linkTo('ai-policy') }, 'AI Policy Studio') : 'AI Policy Studio', '.'),
      h('h3', { class: 'ai-h2' }, mine.length ? `Flags (${mine.length})` : 'No flags yet'),
      mine.length > 0 && h('ul', { class: 'ai-flags' }, mine.map((f) => h('li', {}, h('b', {}, `${nameOf(f.by)} · ${when(f.at)}`), f.status === 'done' && h('span', { class: 'ai-chip' }, 'Done'),
        f.note && h('p', { class: 'small' }, f.note), f.prompt && h('pre', {}, f.prompt), f.reply && h('p', { class: 'small' }, h('i', {}, `Reply: ${f.reply}`)),
        lead && f.status !== 'done' && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { d.close(); openFlag(f); } }, 'Answer')))),
      misses.length > 0 && h('h3', { class: 'ai-h2' }, `Near misses (${misses.length})`),
      misses.length > 0 && h('ul', { class: 'ai-flags' }, misses.map((x) => h('li', {}, h('b', {}, `${nameOf(x.by)} · ${when(x.at)}`), x.status === 'done' && h('span', { class: 'ai-chip' }, 'Looked at'),
        h('p', { class: 'small' }, x.what), x.reply && h('p', { class: 'small' }, h('i', {}, `Reply: ${x.reply}`)),
        lead && x.status !== 'done' && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { d.close(); openNearMiss(x); } }, 'Answer')))),
      canEdit && h('p', {}, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => { d.close(); reportNearMiss(c.ruleId); } }, icon('flag', 13), 'Report a near miss on this rule'))),
    actions: lead ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      doc.cards[c.ruleId] = { owner: owner.value || null, reviewBy: reviewBy.value || null, sentence: sentence.value.trim() && sentence.value.trim() !== c.sentence ? sentence.value.trim() : (doc.cards[c.ruleId]?.sentence ?? null) };
      save('Saved'); d.close(); render();
    } }, icon('check', 14), 'Save the card')] : [],
  });
}
function openFlag(f) {
  const lead = leading() && canEdit;
  const reply = h('textarea', { class: 'textarea', rows: 3, name: 'ai-flag-reply', placeholder: 'What you changed, or why the rule stays' }, f.reply ?? '');
  const d = Drawer({
    title: f.title, sub: `Flagged by ${nameOf(f.by)} · ${when(f.at)}`,
    body: h('div', { class: 'ai-entry' },
      f.note ? h('p', {}, f.note) : h('p', { class: 'muted' }, 'No note.'),
      f.prompt ? h('pre', {}, f.prompt) : h('p', { class: 'muted small' }, 'They didn’t share the prompt.'),
      lead && h('label', { class: 'ai-field' }, h('span', {}, 'Your reply'), reply)),
    actions: lead ? [
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { d.close(); openCard(cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc }).find((c) => c.ruleId === f.ruleId) ?? { ruleId: f.ruleId, title: f.title, sentence: '', level: 'stop', kind: 'check', reviewBy: '' }, loadDoc('plugin/ai-policy')); } }, 'Open the rule'),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
        Object.assign(doc.flags[f.id], { status: 'done', reply: reply.value.trim(), doneBy: me?.id ?? null, doneAt: new Date().toISOString() });
        save('Done'); d.close(); render();
      } }, icon('check', 14), 'Mark it done'),
    ] : [],
  });
}

/* ------------------------------------------------------------ near misses */
function reportNearMiss(ruleId = null) {
  doc.nearMisses ??= {};
  const cards = cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc });
  const what = h('textarea', { class: 'textarea', rows: 4, name: 'ai-miss-what', placeholder: 'What happened, in a few sentences. Leave out names and personal details.' });
  const rule = h('select', { class: 'select select-sm', name: 'ai-miss-rule' }, h('option', { value: '' }, 'Not sure, or no rule covers it'),
    cards.map((c) => h('option', { value: c.ruleId, selected: c.ruleId === ruleId }, c.title)));
  const caught = h('select', { class: 'select select-sm', name: 'ai-miss-caught' }, CAUGHT.map((c) => h('option', { value: c.id, selected: c.id === 'person' }, c.label)));
  const harm = h('select', { class: 'select select-sm', name: 'ai-miss-harm' }, HARM.map((x) => h('option', { value: x.id }, x.label)));
  const d = Drawer({
    title: 'Report a near miss', sub: 'Something that nearly went wrong with AI, or did',
    body: h('div', { class: 'ai-entry' },
      h('p', { class: 'small' }, 'Near misses help the rules get better. It goes to whoever looks after the rule, or to the AI leads. No prompt text is kept, and nobody is in trouble for reporting.'),
      h('label', { class: 'ai-field' }, h('span', {}, 'What happened'), what),
      h('label', { class: 'ai-field' }, h('span', {}, 'Which rule it touches'), rule),
      h('label', { class: 'ai-field' }, h('span', {}, 'Who caught it'), caught),
      h('label', { class: 'ai-field' }, h('span', {}, 'Any harm'), harm)),
    actions: [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      if (!what.value.trim()) { what.focus(); return; }
      const id = uid('nm');
      doc.nearMisses[id] = newNearMiss({ id, by: me?.id ?? null, what: what.value, ruleId: rule.value || null, caught: caught.value, harm: harm.value });
      save('Thank you. It’s with the person who looks after the rule.'); d.close(); render();
    } }, icon('check', 14), 'Send it')],
  });
}
function openNearMiss(x) {
  const lead = leading() && canEdit;
  const reply = h('textarea', { class: 'textarea', rows: 3, name: 'ai-miss-reply', placeholder: 'What changed because of it' }, x.reply ?? '');
  const rule = x.ruleId ? cardsOf({ policy: loadDoc('plugin/ai-policy'), ai: doc }).find((c) => c.ruleId === x.ruleId) : null;
  const d = Drawer({
    title: 'Near miss', sub: `${nameOf(x.by)} · ${when(x.at)}`,
    body: h('div', { class: 'ai-entry' },
      h('p', {}, x.what || 'No details.'),
      h('p', { class: 'small muted' }, `${CAUGHT.find((c) => c.id === x.caught)?.label ?? ''} · ${HARM.find((c) => c.id === x.harm)?.label ?? ''}${rule ? ` · touches “${rule.title}”` : ''}`),
      x.reply && !lead && h('p', { class: 'small' }, h('i', {}, `Reply: ${x.reply}`)),
      lead && h('label', { class: 'ai-field' }, h('span', {}, 'Your reply'), reply)),
    actions: lead && x.status !== 'done' ? [h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      Object.assign(doc.nearMisses[x.id], { status: 'done', reply: reply.value.trim(), doneBy: me?.id ?? null, doneAt: new Date().toISOString() });
      save('Done'); d.close(); render();
    } }, icon('check', 14), 'Mark it looked at')] : [],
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
        h('div', {}, h('h2', { id: 'ai-brief-h' }, b.title), h('p', { class: 'muted small' }, `${monthName(month)} so far · counts and plain sentences, no prompts and no names`)),
        h('button', { type: 'button', class: 'btn btn-sm no-print', onclick: () => window.print() }, icon('download', 14), 'Print or save as PDF')),
      h('div', { class: 'ai-brief-stats' }, b.headline.map((x) => h('div', { class: 'ai-brief-stat' }, h('strong', {}, x.value), h('span', {}, x.label)))),
      h('div', { class: 'ai-brief-grid' }, b.sections.map((sec) => h('section', { class: `ai-brief-sec${sec.empty ? ' is-empty' : ''}` },
        h('h3', {}, sec.title), h('ul', {}, sec.lines.map((l) => h('li', {}, l)))))),
      h('p', { class: 'muted small ai-brief-foot' }, `Made in Dashi on ${today}. The figures come from the AI Use Register, the rule cards, Dashi’s checks, near-miss reports, Teach and Learn, and graph health.`),
      BackMark(org));
  };
  draw(health);
  if (!health && plugins.has('rhizome')) loadHealth().then((hh) => { health = hh; draw(hh); }).catch(() => {});
  return h('div', {},
    h('div', { class: 'ai-intro no-print' }, h('p', {}, 'One page for the board: what AI is in use, the rules, what happened this month, near misses, AI literacy and the health of the facts AI is grounded in.')),
    page);
}

/* ------------------------------------------------------------------ keys */
let keyState = null;
function Keys() {
  const box = h('div', { class: 'ai-plan' }, h('p', { class: 'muted' }, 'Loading…'));
  const draw = (st) => {
    keyState = st;
    const key = h('input', { class: 'input input-sm', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', name: 'ai-own-key', 'aria-label': 'Your Claude key' });
    const put = async (method, body) => { try { draw(await askApi(method, '/api/ai/key', body)); toast('Saved'); } catch (e) { toast(e.message); } };
    box.replaceChildren(
      h('div', { class: 'ai-intro' }, h('h2', {}, 'Whose Claude key'),
        h('p', {}, 'A key is a password for an AI service. Yours lives sealed on Dashi’s server, never in a page or a document, and nobody can read it back, not even here.')),
      h('div', { class: 'ai-keys' },
        h('div', { class: 'ai-key' }, icon('sparkle', 20),
          h('div', {}, h('b', {}, st.label), h('small', {}, KEY_MODES.find((m) => m.id === st.mode)?.about ?? '')),
          h('span', { class: `badge ${st.key.ok ? 'badge-success' : 'badge-ghost'} badge-soft` }, !st.key.ok ? 'No AI now' : 'Mock answers for now')),
        (st.key.why || !st.key.ok) && h('p', { class: 'muted small' }, st.key.why),
        st.hasKey && h('p', { class: 'muted small' }, `A key ending …${st.hint} is in place.`)),
      Usage(st.usage),
      st.mayAddOwn && h('form', { class: 'panel', onsubmit: (e) => { e.preventDefault(); if (key.value.trim()) put('PUT', { key: key.value.trim() }); } },
        h('h3', {}, st.mode === 'own' ? 'Replace your own key' : 'Use your own Claude key'),
        h('p', { class: 'muted small' }, 'From your Anthropic Console. Set a monthly spend limit there too. Prompts then go on your own bill.'),
        h('div', { class: 'ai-actions' }, key, h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('key', 14), 'Save the key'),
          st.mode === 'own' && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => put('DELETE') }, 'Go back to Dashi’s key'))),
      h('p', { class: 'muted small' }, 'Questions about your key or allowance go to Dashi’s support. In this alpha a labelled mock answers every prompt; Claude itself is switched on later.'));
  };
  if (keyState) draw(keyState);
  askApi('GET', '/api/ai/settings').then(draw, (e) => box.replaceChildren(h('p', { class: 'ai-err' }, e.message)));
  return box;
}
/** This month's AI use, against the plan's allowance where one applies. */
function Usage(u) {
  if (!u) return null;
  const tok = u.used ?? u.inTok + u.outTok;
  return h('section', { class: 'panel ai-usage' },
    h('h3', {}, 'This month'),
    h('p', {}, h('strong', {}, String(u.prompts)), ' prompts answered · ', h('strong', {}, tok.toLocaleString(locale())), ' tokens', u.capped && u.allowance ? ` of ${u.allowance.toLocaleString(locale())}` : ''),
    u.capped && u.allowance > 0 && h('div', { class: `ai-meter lv-${u.level === 'stop' ? 'stop' : u.level === 'warn' ? 'care' : 'ok'}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(u.pct), 'aria-label': 'AI allowance used' }, h('span', { style: `width:${u.pct}%` })),
    u.why && h('p', { class: u.level === 'stop' ? 'ai-err' : 'ai-warn small' }, u.why),
    !u.capped && h('p', { class: 'muted small' }, 'Your own or turnkey key has its own spend limit at Anthropic, so Dashi doesn’t cap it.'));
}
async function askApi(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? `The server said ${res.status}`);
  return out;
}

/* ----------------------------------------------------------------- proxy */
function Proxy() {
  const step = (ic, title, text, state) => h('li', { class: `ai-step st-${state}` }, h('span', { class: 'ai-step-ic' }, icon(ic, 18)), h('div', {}, h('b', {}, title), h('p', {}, text)), h('span', { class: 'ai-step-state' }, state === 'now' ? 'Works now' : 'Planned'));
  return h('div', { class: 'ai-plan' },
    h('div', { class: 'ai-intro' }, h('h2', {}, 'Claude through Dashi'),
      h('p', {}, 'The aim: your organisation talks to Claude through Dashi, not around it. Dashi sits in between as a layer you control. Each prompt is recorded, checked and scanned before it goes; the answer comes back and is shown here. Until a Claude key is added, a mock engine answers, and says so.')),
    h('ol', { class: 'ai-flow' },
      step('pencil', 'Someone writes a prompt', 'In AI, or from a plugin that offers help (Rhizome’s Claude engine, a draft in Web).', 'now'),
      step('checklist', 'Checked in the browser', 'The AI literacy checks: personal data out, risky uses flagged, tips for a better prompt.', 'now'),
      step('history', 'Recorded', 'The safer copy goes in the prompt log, with who asked and what for.', 'now'),
      step('handshake', 'A person looks, if it needs one', 'Flagged prompts wait in Review until someone clears them.', 'now'),
      step('shield', 'Checked again on the server', 'The same checks, plus held community knowledge (OCAP®), which is never sent. No page can skip them.', 'now'),
      step('sparkle', 'Sent to Claude', 'Only the safer copy, inside the plan’s AI allowance. A labelled mock answers until a key is added.', 'planned'),
      step('chats', 'The answer comes back', 'Shown here and logged with the prompt, marked as made with AI, for a person to read and own.', 'now')),
    h('section', { class: 'panel' }, h('h3', {}, 'Not yet'),
      h('p', { class: 'muted small' }, 'No calls leave Dashi, and no key is stored. Requests are kept for ', String(doc.settings.keepDays ?? KEEP_DAYS_DEFAULT), ' days.')));
}

window.addEventListener('hashchange', render);
render();
