import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { readability, applySwaps } from '../platform/plainWords.js';
import { AskClaude } from '../ai/askUi.js';
import { LESSONS, STOP_THINK_CHECK, SIX_QUESTIONS, TRACE, CREDIT, lessonsOf, lessonText, migrateCritical, suggestFor } from '../platform/criticalMedia.js';
import { t, locale } from '../i18n/index.js';

/**
 * Tool views for the plugins released in alpha.5. Each draws the plugin's
 * own page on plugin.html, above the records its data model keeps (which
 * stay editable as tables underneath). A view gets:
 *
 *   ctx { id, org, me, canEdit, doc(name), save(name), records(coll), put(coll, rec), remove(coll, id), edit(coll, rec?), render() }
 *
 * where records/put/remove/edit work on the plugin's first document.
 */
export const TOOL_VIEWS = {
  'plain-words': PlainWords,
  'ai-policy': AiPolicy,
  'ai-register': AiRegister,
  'prompt-commons': PromptCommons,
  'critical-media': CriticalMedia,
};

const copy = async (text, what = t('tools.auto.index.copied')) => { try { await navigator.clipboard.writeText(text); toast(what); } catch { toast(t('tools.auto.index.couldntCopySelectTheText')); } };
const tabsOf = (state, key, list, render) => h('div', { role: 'tablist', class: 'tabs tabs-border pv-tabs' }, list.map(([id, label, ic]) =>
  h('button', { role: 'tab', type: 'button', class: `tab${state[key] === id ? ' tab-active' : ''}`, 'aria-selected': String(state[key] === id), onclick: () => { state[key] = id; render(); } }, ic && icon(ic, 15), label)));

/* ------------------------------------------------------------------ Plain Words */
const pw = { text: '', title: '' };
function PlainWords(ctx) {
  const out = h('div', { class: 'pw-out' });
  const area = h('textarea', { class: 'textarea pw-text', rows: 10, name: 'pw-text', placeholder: t('tools.auto.index.pasteAParagraphAPage'), oninput: (e) => { pw.text = e.target.value; draw(); } }, pw.text);
  function draw() {
    const tx = pw.text.trim();
    if (!tx) { out.replaceChildren(h('p', { class: 'muted' }, t('tools.auto.index.theReadingLevelLongSentences'))); return; }
    const r = readability(tx);
    const pct = Math.max(4, Math.min(100, 100 - (r.grade / 16) * 100));
    out.replaceChildren(
      h('div', { class: `pw-score lv-${r.verdict.level}` },
        h('div', { class: 'pw-grade' }, h('strong', {}, String(r.grade)), h('span', {}, t('tools.auto.index.readingGrade'))),
        h('div', {}, h('b', {}, r.verdict.label), h('p', { class: 'muted small' }, r.verdict.note),
          h('div', { class: 'pw-meter', title: t('tools.auto.index.readingEaseOf100', { ease: r.ease }) }, h('i', { style: `width:${pct}%` })))),
      h('ul', { class: 'pw-facts' },
        h('li', {}, h('strong', {}, String(r.words)), ` ${t('tools.auto.index.words')}`),
        h('li', {}, h('strong', {}, String(r.sentences)), ` ${t('tools.auto.index.sentences')}`),
        h('li', {}, h('strong', {}, String(r.avgSentence)), ` ${t('tools.auto.index.wordsASentence')}`),
        h('li', {}, h('strong', {}, String(r.ease)), ` ${t('tools.auto.index.readingEase')}`)),
      r.longSentences.length > 0 && h('section', {}, h('h3', {}, t('tools.auto.index.longSentences', { length: r.longSentences.length })), h('p', { class: 'muted small' }, t('tools.auto.index.moreThan25WordsTry')),
        h('ol', { class: 'pw-long' }, r.longSentences.slice(0, 6).map((s) => h('li', {}, s)))),
      r.swaps.length > 0 && h('section', {}, h('h3', {}, t('tools.auto.index.plainerWords')),
        h('ul', { class: 'pw-swaps' }, r.swaps.map((x) => h('li', {}, h('s', {}, x.from), ' → ', h('b', {}, x.to)))),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { pw.text = applySwaps(pw.text); area.value = pw.text; draw(); } }, icon('magic', 13), t('tools.auto.index.swapThemIn'))),
      r.hardWords.length > 0 && h('section', {}, h('h3', {}, t('tools.auto.index.longWords')), h('p', { class: 'pw-hard' }, r.hardWords.slice(0, 18).join(' · '))),
      ctx.ai && r.grade > 8 && h('section', {}, h('h3', {}, t('tools.auto.index.aPlainerVersion')),
        AskClaude({ plugin: 'plainwords', task: 'rewrite', label: t('tools.auto.index.askClaudeForAPlainer'), purpose: () => pw.title.trim() || 'Plain Words rewrite',
          prompt: () => `Rewrite this in plain language for a general reader, at about a grade 7 reading level. Keep every fact and name the same, use short sentences, and don't add anything new.\n\n${pw.text.trim()}`,
          onAnswer: (tx) => { pw.text = tx; area.value = tx; draw(); } })),
      ctx.canEdit && h('div', { class: 'pw-save' },
        h('input', { class: 'input input-sm', name: 'pw-title', placeholder: t('tools.auto.index.whatIsItEG'), value: pw.title, oninput: (e) => { pw.title = e.target.value; } }),
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => {
          ctx.put('checks', { title: pw.title.trim() || tx.slice(0, 40), before: tx, grade: r.grade, status: r.grade <= 8 ? 'Rewritten' : 'To do' });
          toast(t('tools.auto.index.savedToYourChecks'));
        } }, t('tools.auto.index.saveThisCheck'))));
  }
  draw();
  const checks = ctx.records('checks');
  return h('div', { class: 'pv' },
    h('section', { class: 'panel pw-tool' },
      h('div', { class: 'pw-cols' }, h('div', {}, h('h2', {}, t('tools.auto.index.checkHowEasyItIs')), area), out)),
    checks.length > 0 && h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.recentChecks')),
      h('ul', { class: 'pv-list' }, checks.slice(0, 6).map((c) => h('li', {},
        h('span', { class: `pw-pill lv-${readability(c.before ?? '').verdict.level}` }, t('tools.auto.index.grade', { x: c.grade ?? '?' })),
        h('button', { type: 'button', class: 'link-button', onclick: () => { pw.text = c.before ?? ''; pw.title = c.title ?? ''; ctx.render(); } }, c.title),
        h('span', { class: 'muted small' }, c.status ?? ''))))));
}

/* ------------------------------------------------------------------ AI Policy Studio */
const LIGHTS = [['Green: go ahead', 'green', t('tools.auto.index.goAhead')], ['Amber: with care', 'amber', t('tools.auto.index.withCare')], ['Red: not here', 'red', t('tools.auto.index.notHere')]];
/** What a stored value shows as: the data keeps English option names; the page shows them in the reader's language. */
const SHOWN = {
  'Green: go ahead': t('tools.auto.index.greenGoAhead'), 'Amber: with care': t('tools.auto.index.amberWithCare'), 'Red: not here': t('tools.auto.index.redNotHere'),
  Low: t('tools.auto.index.low'), Medium: t('tools.auto.mapInfo.medium'), High: t('tools.auto.index.high'),
  Public: t('tools.auto.addToToolbox.public'), Internal: t('tools.auto.index.internal'), Personal: t('tools.auto.index.personal'), Restricted: t('tools.auto.index.restricted'),
  Summarise: t('tools.auto.index.summarise'), Draft: t('tools.auto.index.draft'), 'Plain language': t('tools.auto.index.plainLanguage'), Translate: t('tools.views.translate'), Brainstorm: t('tools.auto.index.brainstorm'), 'Analyse data': t('tools.auto.index.analyseData'), Other: t('tools.auto.index.other'),
  'Public data only': t('tools.auto.index.publicDataOnly'), 'Internal data': t('tools.auto.index.internalData'), 'No data: general use': t('tools.auto.index.noDataGeneralUse'),
};
const shown = (v) => SHOWN[v] ?? v;
const STARTER_PRINCIPLES = [
  [t('tools.auto.index.careFirst'), t('tools.auto.index.weUseAiWhereIt')],
  [t('tools.auto.index.consentAndPrivacy'), t('tools.auto.index.weNeverPutPersonalHealth')],
  [t('tools.auto.index.dataSovereignty'), t('tools.auto.index.dataHeldWithOrAbout')],
  [t('tools.auto.index.peopleDecide'), t('tools.auto.index.aPersonReadsChecksAnd')],
  [t('tools.auto.index.saySo'), t('tools.auto.index.weTellPeopleWhenAi')],
  [t('tools.auto.index.openToAll'), t('tools.auto.index.wePreferFreeAccessibleTools')],
];
const STARTER_RULES = [
  [t('tools.auto.index.draftingAFirstVersionOf'), 'Green: go ahead', t('tools.auto.index.publicInformationOnlyAPerson')],
  [t('tools.auto.index.plainLanguageRewritesOfOur'), 'Green: go ahead', t('tools.auto.index.checkTheMeaningStayedThe')],
  [t('tools.auto.index.summarisingALongPublicReport'), 'Green: go ahead', t('tools.auto.index.readThePartsYouQuote')],
  [t('tools.auto.index.summarisingNotesFromAMeeting'), 'Amber: with care', t('tools.auto.index.removeNamesFirstAndAsk'), ['meeting notes', 'minutes']],
  [t('tools.auto.index.analysingSurveyAnswers'), 'Amber: with care', t('tools.auto.index.onlyAnonymousAnswersCheckThemes'), ['survey answers', 'survey responses']],
  [t('tools.auto.index.anythingWithYouthParticipantsPersonal'), 'Red: not here', t('tools.auto.index.neverUseOurOwnSystems'), ['youth participant', 'youth participants', 'date of birth']],
  [t('tools.auto.index.decisionsAboutFundingHiringOr'), 'Red: not here', t('tools.auto.index.peopleDecideWithReasonsThey'), ['job applicant', 'job applicants', 'who gets funded', 'hiring decision']],
];
const words = (r) => (Array.isArray(r.words) ? r.words : String(r.words ?? '').split(',')).map((w) => String(w).trim()).filter(Boolean);
function AiPolicy(ctx) {
  const principles = ctx.records('principles');
  const rules = ctx.records('rules');
  const reviews = ctx.records('reviews').sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const next = reviews[0]?.next;
  const starter = (principles.length + rules.length) === 0 && ctx.canEdit && h('div', { class: 'pv-starter' },
    h('p', {}, t('tools.auto.index.startFromADraftWritten')),
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => {
      for (const [title, statement] of STARTER_PRINCIPLES) ctx.put('principles', { title, statement }, { quiet: true });
      for (const [useCase, light, safeguards, words] of STARTER_RULES) ctx.put('rules', { useCase, light, safeguards, ...(words ? { words } : {}) }, { quiet: true });
      ctx.render();
    } }, icon('sparkle', 14), t('tools.auto.index.addTheStarterPrinciplesAnd')));
  const policy = [
    t('tools.auto.index.howWeUseAi', { name: ctx.org.name }),
    '',
    t('tools.auto.index.whatWeHoldTo'),
    ...principles.map((p) => `- ${p.title}: ${p.statement ?? ''}`),
    '',
    t('tools.auto.index.goAhead'), ...rules.filter((r) => r.light?.startsWith('Green')).map((r) => `- ${r.useCase}${r.safeguards ? ` (${r.safeguards})` : ''}`),
    '',
    t('tools.auto.index.withCare'), ...rules.filter((r) => r.light?.startsWith('Amber')).map((r) => `- ${r.useCase}${r.safeguards ? ` (${r.safeguards})` : ''}`),
    '',
    t('tools.auto.index.notHere'), ...rules.filter((r) => r.light?.startsWith('Red')).map((r) => `- ${r.useCase}${r.safeguards ? ` (${r.safeguards})` : ''}`),
    '',
    next ? t('tools.auto.index.weWillLookAtThis', { next }) : t('tools.auto.index.weWillLookAtThis2'),
  ].join('\n');
  return h('div', { class: 'pv' },
    starter,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, t('tools.auto.index.whatWeHoldTo')), h('span', { class: 'spacer' }), ctx.canEdit && h('button', { class: 'btn btn-xs', onclick: () => ctx.edit('principles') }, icon('plus', 13), t('tools.auto.index.principle'))),
      principles.length ? h('div', { class: 'pv-cards' }, principles.map((p) => h('article', { class: 'pv-card' }, h('h3', {}, p.title), h('p', {}, p.statement), ctx.canEdit && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => ctx.edit('principles', p) }, icon('pencil', 12), t('tools.auto.index.edit')))))
        : h('p', { class: 'muted' }, t('tools.auto.index.noPrinciplesYet'))),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, t('tools.auto.index.whichUsesAreFine')), h('span', { class: 'spacer' }), ctx.canEdit && h('button', { class: 'btn btn-xs', onclick: () => ctx.edit('rules') }, icon('plus', 13), t('tools.auto.storyEditor.use'))),
      h('div', { class: 'ap-board' }, LIGHTS.map(([value, light, label]) => h('div', { class: `ap-col l-${light}` },
        h('header', {}, h('span', { class: `sw-wp-light l-${light}` }), h('strong', {}, label), h('span', { class: 'muted small' }, String(rules.filter((r) => r.light === value).length))),
        rules.filter((r) => r.light === value).map((r) => h('article', { class: 'ap-rule', onclick: () => ctx.canEdit && ctx.edit('rules', r) }, h('b', {}, r.useCase), r.safeguards && h('p', { class: 'muted small' }, r.safeguards),
          value !== LIGHTS[0][0] && words(r).length > 0 && h('p', { class: 'ap-words small', title: t('tools.auto.index.theClaudeProxyLooksFor') }, icon('eye', 11), ' ', words(r).join(' · ')))),
        ctx.canEdit && h('button', { class: 'board-add', onclick: () => ctx.edit('rules', { light: value }) }, icon('plus', 13), t('tools.auto.assetChooser.add')))))),
      ctx.ai && h('p', { class: 'muted small' }, t('tools.auto.index.giveAnAmberOrRed')),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, t('tools.auto.index.thePolicyInPlainWords')), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-xs', onclick: () => copy(policy, t('tools.auto.index.thePolicyIsCopied')) }, icon('copy', 13), t('tools.auto.index.copy')),
        ctx.canEdit && h('button', { class: 'btn btn-xs', onclick: () => ctx.edit('reviews', { date: new Date().toISOString().slice(0, 10) }) }, icon('calendar', 13), t('tools.auto.index.logAReview'))),
      h('pre', { class: 'ap-policy' }, policy),
      h('p', { class: 'muted small' }, t('tools.auto.index.readingGradeAimFor8', { grade: readability(policy).grade }))));
}

/* ------------------------------------------------------------------ AI Use Register */
function AiRegister(ctx) {
  const tools = ctx.records('tools');
  const uses = ctx.records('uses');
  const cost = tools.reduce((n, tx) => n + (Number(tx.cost) || 0), 0);
  const risks = ['Low', 'Medium', 'High'];
  const kinds = ['Public', 'Internal', 'Personal', 'Restricted'];
  const cell = (k, r) => uses.filter((u) => u.data === k && u.risk === r).length;
  const worry = uses.filter((u) => u.risk === 'High' || u.data === 'Personal' || u.data === 'Restricted');
  const summary = t('tools.views.aiSummary', { n: tools.length, approved: tools.filter((x) => x.status === 'Approved').length, cost: cost.toLocaleString(locale(), { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }), uses: uses.length, worry: worry.length });
  return h('div', { class: 'pv' },
    h('section', { class: 'panel ar-top' },
      h('div', {}, h('h2', {}, t('tools.auto.intents.atAGlance')), h('p', { class: 'ar-summary' }, summary)),
      h('div', { class: 'ar-actions' },
        ctx.canEdit && h('button', { class: 'btn btn-sm btn-primary', onclick: () => ctx.edit('uses', { date: new Date().toISOString().slice(0, 10), person: ctx.me?.id ?? '' }) }, icon('plus', 14), t('tools.auto.index.logAUse')),
        ctx.canEdit && h('button', { class: 'btn btn-sm', onclick: () => ctx.edit('tools') }, icon('plus', 14), t('tools.auto.index.addATool')),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => copy(t('tools.auto.index.aiUseAtToolsNeeds', { name: ctx.org.name, summary, join: tools.map((tl) => `- ${tl.name}${tl.status ? ` (${tl.status})` : ''}${tl.dataHome ? t('tools.auto.index.dataGoesTo', { dataHome: tl.dataHome }) : ''}`).join('\n'), x: worry.map((u) => t('tools.auto.index.dataRisk', { tool: u.tool, x: u.purpose ?? '', x2: u.data ? shown(u.data) : '?', x3: u.risk ? shown(u.risk) : '?' })).join('\n') || t('tools.views.dashNothing') }), t('tools.auto.index.theBoardSummaryIsCopied')) }, icon('copy', 14), t('tools.auto.index.boardSummary')))),
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.riskByKindOfData')),
      h('p', { class: 'muted small' }, t('tools.views.eachSquare')),
      h('div', { class: 'ar-grid', style: `--cols:${risks.length}` },
        h('span', {}), risks.map((r) => h('b', { class: 'ar-head' }, t('tools.auto.index.risk', { r: shown(r) }))),
        kinds.flatMap((k, i) => [h('b', { class: 'ar-row' }, shown(k)), ...risks.map((r, j) => { const n = cell(k, r); return h('span', { class: `ar-cell s${Math.min(4, i + j)}${n ? '' : ' empty'}` }, n ? String(n) : '·'); })]))),
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.toolsInUse')),
      tools.length ? h('div', { class: 'pv-cards' }, tools.map((tx) => h('article', { class: 'pv-card' },
        h('h3', {}, tx.name, tx.status && h('span', { class: `badge badge-sm ${tx.status === 'Approved' ? 'badge-success' : tx.status === 'Trial' ? 'badge-warning' : 'badge-error'} badge-soft` }, tx.status)),
        h('p', { class: 'muted small' }, [tx.vendor, tx.free ? t('tools.auto.index.free') : tx.cost ? `$${tx.cost}/month` : null, tx.dataHome && t('tools.auto.index.data', { dataHome: tx.dataHome })].filter(Boolean).join(' · ')),
        h('p', { class: 'small' }, t('tools.auto.index.usesLogged', { length: uses.filter((u) => u.tool === tx.name).length })),
        ctx.canEdit && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => ctx.edit('tools', tx) }, icon('pencil', 12), t('tools.auto.index.edit')))))
        : h('p', { class: 'muted' }, t('tools.auto.index.noToolsYetAddThe'))));
}

/* ------------------------------------------------------------------ Prompt Commons */
const STARTER_PROMPTS = [
  [t('tools.auto.index.plainLanguageRewrite'), 'Plain language', t('tools.auto.index.rewriteTheTextBelowFor'), 'Public data only'],
  [t('tools.auto.index.meetingNotesToActions'), 'Summarise', t('tools.auto.index.fromTheseNotesListThe'), 'Internal data'],
  [t('tools.auto.index.altTextForAPicture'), 'Draft', t('tools.auto.index.writeAltTextForThis'), 'Public data only'],
  [t('tools.auto.index.themesInSurveyAnswers'), 'Analyse data', t('tools.auto.index.hereAreAnonymousAnswersTo'), 'Internal data'],
  [t('tools.auto.index.grantOutcomeFirstDraft'), 'Draft', t('tools.auto.index.draftA150WordOutcome'), 'Internal data'],
  [t('tools.auto.index.questionsToAskAPartner'), 'Brainstorm', t('tools.auto.index.suggestTenOpenQuestionsFor'), 'No data: general use'],
];
const pc = { task: 'all' };
function PromptCommons(ctx) {
  const prompts = ctx.records('prompts');
  const tasks = ['all', ...new Set(prompts.map((p) => p.task).filter(Boolean))];
  const shown = prompts.filter((p) => pc.task === 'all' || p.task === pc.task);
  return h('div', { class: 'pv' },
    prompts.length === 0 && ctx.canEdit && h('div', { class: 'pv-starter' }, h('p', {}, t('tools.auto.index.beginWithSixRecipesThat')),
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => { for (const [title, task, prompt, dataOk] of STARTER_PROMPTS) ctx.put('prompts', { title, task, prompt, dataOk, tested: false, tried: [] }, { quiet: true }); ctx.render(); } }, icon('sparkle', 14), t('tools.auto.index.addTheStarterRecipes'))),
    h('div', { class: 'pc-bar' },
      h('div', { class: 'pd-chips' }, tasks.map((tx) => h('button', { type: 'button', class: `pd-chip${pc.task === tx ? ' on' : ''}`, onclick: () => { pc.task = tx; ctx.render(); } }, tx === 'all' ? t('tools.auto.photoRow.all') : shown(tx)))),
      h('span', { class: 'spacer' }),
      ctx.canEdit && h('button', { class: 'btn btn-sm btn-primary', onclick: () => ctx.edit('prompts') }, icon('plus', 14), t('tools.auto.index.newRecipe'))),
    h('div', { class: 'pc-grid' }, shown.map((p) => {
      const tried = p.tried ?? [];
      const mine = ctx.me && tried.includes(ctx.me.id);
      return h('article', { class: 'pc-card' },
        h('header', {}, h('span', { class: 'badge badge-sm badge-ghost' }, shown(p.task ?? 'Other')), h('h3', {}, p.title)),
        h('pre', { class: 'pc-prompt' }, p.prompt),
        h('p', { class: 'muted small' }, icon('shield', 12), ` ${t('tools.auto.index.fineWith', { x: p.dataOk ? shown(p.dataOk) : t('tools.auto.index.checkTheAiPolicy') })}`, p.tool ? ` ${t('tools.auto.index.testedIn', { tool: p.tool })}` : ''),
        h('footer', {},
          h('button', { class: 'btn btn-xs btn-primary', onclick: () => copy(p.prompt, t('tools.auto.index.recipeCopied')) }, icon('copy', 12), t('tools.auto.index.copy')),
          h('button', { class: `btn btn-xs ${mine ? 'btn-active' : 'btn-ghost'}`, disabled: !ctx.me, title: t('tools.auto.index.itWorkedForMe'), onclick: () => ctx.put('prompts', { ...p, tried: mine ? tried.filter((x) => x !== ctx.me.id) : [...tried, ctx.me.id] }) }, icon('check', 12), t('tools.auto.index.workedForMe', { x: tried.length ? ` · ${tried.length}` : '' })),
          h('span', { class: 'spacer' }),
          ctx.canEdit && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => ctx.edit('prompts', p) }, icon('pencil', 12))),
        ctx.ai && AskClaude({ prompt: p.prompt, purpose: p.title, plugin: 'promptcommons', task: 'recipe', label: t('tools.auto.index.tryItWithClaude') }));
    })));
}

/* ------------------------------------------------------------------ Critique */
const cm = { tab: 'lessons', open: null };
function CriticalMedia(ctx) {
  const doc = migrateCritical(ctx.doc('plugin/critical-media'));
  const set = (patch) => { doc.settings = { ...doc.settings, ...patch }; ctx.save('plugin/critical-media'); ctx.render(); };
  const lessons = lessonsOf(doc);
  const sessions = ctx.records('sessions');
  const publicSites = Object.values(ctx.org.sites ?? {}).filter((s) => s.visibility === 'public');
  const lesson = cm.open && (lessons.find((l) => l.id === cm.open));
  const ran = (l) => sessions.filter((s) => s.lesson === l.title).length;

  const LessonCard = (l) => h('button', { type: 'button', class: 'cm-lesson', onclick: () => { cm.open = l.id; ctx.render(); } },
    h('span', { class: 'cm-n' }, String(l.n).padStart(2, '0')),
    h('strong', {}, l.title),
    h('span', { class: 'muted small' }, t('tools.auto.index.min', { x: l.minutes ?? 60, x2: l.builds ? ` ${t('tools.auto.index.after2', { x: l.builds.split(':')[0] })}` : '', x3: l.own ? ` ${t('tools.auto.index.ours')}` : '' })),
    h('span', { class: 'cm-take' }, l.takeAway),
    ran(l) > 0 && h('span', { class: 'badge badge-sm badge-soft badge-success' }, t('tools.auto.index.run', { ran: ran(l) })));

  const LessonPage = (l) => h('article', { class: 'panel cm-page' },
    h('div', { class: 'panel-head' },
      h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { cm.open = null; ctx.render(); } }, icon('chevronLeft', 13), t('tools.auto.index.allLessons')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-xs', onclick: () => copy(lessonText(l), t('tools.auto.index.lessonCopied')) }, icon('copy', 13), t('tools.auto.index.copy')),
      h('button', { class: 'btn btn-xs', onclick: () => print() }, icon('download', 13), t('tools.auto.index.print')),
      ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => ctx.edit('sessions', { lesson: l.title, date: new Date().toISOString().slice(0, 10), facilitator: ctx.me?.id ?? '' }) }, icon('plus', 13), t('tools.auto.index.logASession'))),
    h('p', { class: 'cm-kicker' }, t('tools.auto.index.lessonMinutes', { x: l.n, x2: l.minutes ?? 60 })),
    h('h2', { class: 'cm-title' }, l.title),
    l.builds && h('p', { class: 'muted small' }, `${t('tools.auto.index.buildsOn')} `, h('a', { href: CREDIT.url, target: '_blank', rel: 'noopener' }, t('tools.auto.index.nalasFactsMatter')), `, ${l.builds}.`),
    h('div', { class: 'cm-grid' },
      h('section', {}, h('h3', {}, t('tools.auto.index.aims')), h('ul', {}, (l.aims ?? []).map((a) => h('li', {}, a)))),
      h('section', {}, h('h3', {}, t('tools.auto.index.warmUp')), h('p', {}, l.warmUp)),
      h('section', { class: 'wide' }, h('h3', {}, t('tools.auto.index.activity')), h('p', {}, l.activity)),
      h('section', {}, h('h3', {}, t('tools.auto.index.talkAboutIt')), h('ul', {}, (l.talk ?? []).map((q) => h('li', {}, q)))),
      h('section', { class: 'cm-takeaway' }, h('h3', {}, t('tools.auto.index.takeAway')), h('p', {}, l.takeAway)),
      l.stem && h('section', { class: 'wide cm-stem' }, h('h3', {}, icon('lightbulb', 15), t('tools.auto.index.withStemLearners')), h('p', {}, l.stem))));

  const Toolkit = () => h('div', { class: 'cm-kit' },
    h('section', { class: 'panel cm-stc' }, h('h2', {}, t('tools.auto.index.stopThinkCheck')), h('div', { class: 'cm-stc-row' }, STOP_THINK_CHECK.map((s, i) => h('div', { class: `cm-stc-step s${i}` }, h('strong', {}, s.label), h('p', {}, s.text)))),
      h('p', { class: 'muted small' }, `${t('tools.auto.index.from')} `, h('a', { href: CREDIT.also.url, target: '_blank', rel: 'noopener' }, CREDIT.also.title), `${t('tools.auto.index.by')} `, CREDIT.also.by, '.')),
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.sixQuestions')), h('div', { class: 'cm-six' }, SIX_QUESTIONS.map((q) => h('div', {}, h('b', {}, q.q), h('p', {}, q.text))))),
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.traceAClaim')), h('ol', { class: 'cm-trace' }, TRACE.map((tx) => h('li', {}, h('b', {}, tx.label), ' ', tx.text)))));

  const sample = suggestFor(t('tools.auto.index.programsNowReach46Girls'), lessons);
  const OnSites = () => h('div', { class: 'cm-sites' },
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.onOurPublicSites')),
      h('p', { class: 'muted' }, t('tools.auto.index.shortPromptsThatHelpVisitors')),
      h('label', { class: 'pd-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: doc.settings.onArticles, disabled: !ctx.canEdit, onchange: (e) => set({ onArticles: e.target.checked }) }), t('tools.auto.index.besideNewsArticlesReadIt')),
      h('label', { class: 'pd-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: doc.settings.onDashboards, disabled: !ctx.canEdit, onchange: (e) => set({ onDashboards: e.target.checked }) }), t('tools.auto.index.underDashboardsHowToRead')),
      h('label', { class: 'pd-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: doc.settings.corner, disabled: !ctx.canEdit, onchange: (e) => set({ corner: e.target.checked }) }), t('tools.auto.index.aMediaSmartPageIn')),
      publicSites.length > 1 && h('div', { class: 'cm-sitepick' }, h('span', { class: 'muted small' }, t('tools.auto.index.on')),
        publicSites.map((s) => h('label', { class: 'pd-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', disabled: !ctx.canEdit, checked: !doc.settings.siteIds.length || doc.settings.siteIds.includes(s.id),
          onchange: (e) => { const all = doc.settings.siteIds.length ? doc.settings.siteIds : publicSites.map((x) => x.id); set({ siteIds: e.target.checked ? [...new Set([...all, s.id])] : all.filter((x) => x !== s.id) }); } }), s.name))),
      publicSites[0] && h('a', { class: 'btn btn-sm', href: `site.html?site=${publicSites[0].id}`, target: '_blank' }, icon('globe', 14), t('tools.auto.index.seeItOnTheSite'))),
    h('section', { class: 'panel' }, h('h2', {}, t('tools.auto.index.whatVisitorsSee')),
      h('aside', { class: 'cm-prompt-preview' }, h('strong', {}, icon('news', 15), t('tools.auto.index.readItLikeAFact')),
        h('p', {}, STOP_THINK_CHECK.map((s) => s.label).join(' · ')),
        sample && h('p', { class: 'small' }, `${t('tools.auto.index.tryTheLesson')} `, h('u', {}, sample.title))),
      h('h3', { class: 'small' }, t('tools.auto.index.lessonsShown')),
      h('ul', { class: 'cm-hide' }, LESSONS.map((l) => h('li', {}, h('label', { class: 'pd-check' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', disabled: !ctx.canEdit, checked: !doc.settings.hidden[l.id], onchange: (e) => { const hidden = { ...doc.settings.hidden }; if (e.target.checked) delete hidden[l.id]; else hidden[l.id] = true; set({ hidden }); } }), l.title))))));

  return h('div', { class: 'pv' },
    h('div', { class: 'cm-credit' }, icon('book', 16), h('span', {}, `${t('tools.auto.index.after')} `, h('a', { href: CREDIT.url, target: '_blank', rel: 'noopener' }, CREDIT.title), `${t('tools.auto.index.by')} `, CREDIT.by, '. ', CREDIT.note)),
    tabsOf(cm, 'tab', [['lessons', t('tools.auto.index.lessons'), 'graduation'], ['kit', t('tools.auto.index.toolkitCards'), 'checklist'], ['sites', t('tools.auto.index.onOurSites'), 'globe'], ['sessions', t('tools.auto.index.sessions', { length: sessions.length }), 'history']], () => { cm.open = null; ctx.render(); }),
    cm.tab === 'lessons' && (lesson ? LessonPage(lesson) : h('div', { class: 'cm-lessons' }, lessons.map(LessonCard),
      ctx.canEdit && h('button', { type: 'button', class: 'cm-lesson add', onclick: () => ctx.edit('lessons', { minutes: 60 }) }, icon('plus', 20), h('strong', {}, t('tools.auto.index.writeOurOwnLesson'))))),
    cm.tab === 'kit' && Toolkit(),
    cm.tab === 'sites' && OnSites(),
    cm.tab === 'sessions' && h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, t('tools.auto.index.sessionsWeRan')), h('span', { class: 'spacer' }), ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => ctx.edit('sessions', { date: new Date().toISOString().slice(0, 10) }) }, icon('plus', 13), t('tools.auto.index.logASession'))),
      sessions.length ? h('ul', { class: 'pv-list' }, sessions.map((s) => h('li', {}, h('b', {}, s.lesson), h('span', { class: 'muted small' }, [s.date, s.group, s.people && t('tools.auto.index.people', { people: s.people })].filter(Boolean).join(' · ')), s.notes && h('span', { class: 'small' }, s.notes))))
        : h('p', { class: 'muted' }, t('tools.auto.index.nothingLoggedYetLogA'))));
}
