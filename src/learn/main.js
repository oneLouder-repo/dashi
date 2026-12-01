import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { svg } from '../core/svg.js';
import { wheel, tint, inkOn } from '../ui/wheel.js';
import { Shell, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { setCrumbs } from '../ui/crumbs.js';
import { Markdown } from '../ui/markdown.js';
import { saveDoc, canWriteDoc, isHosted } from '../platform/storage.js';
import { earnedOf, badgeName, summaryOf } from '../learning/badges.js';
import { loadOrg, loadTeach, loadLearn, loadPodcasts } from '../platform/docs.js';
import { enabledPlugins, linkTo, currentWho } from '../plugins.js';
import { lessonSections, blockType, pathByWeek, dateOf, shortDate, kindLabel, weekOf, weekLabel, phaseOf } from '../learning/cartridge.js';
import { personOf, settingsOf, enrol, leave, markDone, saveNote, saveAnswer, setLast, saveSettings, progress, isOpen, nextBlock, dueSoon, todayDay, startFor, recordLines, toStatement } from '../learning/records.js';
import { bestInk } from '../learning/checks.js';
import { getBoard, templateLabel } from '../learning/collab.js';
import { playShow } from '../learning/show.js';
import { About } from '../learning/About.js';
import { uiConfirm } from '../ui/dialog.js';
import { teachGate, LEARNER_NOTICE } from '../ai/weaveGate.js';
import { shelfFor, suggestedFor, setShelf, sortShelf, SHELF_FILTERS, SHELF_SORTS, STATUS_LABEL } from '../learning/distribution.js';
import { fmt, locale, t } from '../i18n/index.js';

/**
 * Learn (eLearning stage 2, experimental): the learner's own space. It
 * plays published cartridges made in Teach, keeps each person's progress,
 * reflections and settings in Learn's own document, and shows the learner
 * everything it keeps. No leaderboards, no tracking beyond what's shown.
 *
 *   #home                      My learning: up next, this week, your courses
 *   #courses                   my courses: filter, sort, pin, hide, leave
 *   #catalogue                 published cartridges to join
 *   #play/<cartridge>[/<block>] the player
 *   #preview/<cartridge>[/<block>] a teacher's preview, nothing saved
 *   #record                    everything Learn keeps about you
 *   #settings                  text size, font, motion, captions
 *   #about                     quick reference and tutorials
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'learn', org });
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');
app.classList.add('frame', 'ln-app');
let side = h('nav');
const main = h('section', { class: 'palette-main ln-main' });
app.replaceChildren(side, main);

const canSave = canWriteDoc('learn');
const teach = loadTeach();
let doc = loadLearn();
const podcasts = plugins.has('podcasts') ? loadPodcasts() : null;
const meId = currentWho(org).staffId ?? 'me';
const me = org.staff?.[meId] ?? null;
const today = new Date().toISOString().slice(0, 10);
let show = null; // the playing slideshow, stopped when the block changes

const route = () => (location.hash.slice(1) || 'home').split('/').map(decodeURIComponent);
const published = () => Object.values(teach.cartridges ?? {}).filter((c) => c.status === 'published');
const mine = () => personOf(doc, meId);
const enrolment = (cid) => mine().enrolments?.[cid] ?? null;
const myCourses = () => Object.keys(mine().enrolments ?? {}).map((id) => teach.cartridges?.[id]).filter(Boolean);
/** My list, as Learn shows it: joined courses and assigned ones, with how I've arranged them. */
const shelf = () => shelfFor(teach, doc, org, meId, today);
const shelfItem = (cid) => shelf().find((x) => x.c.id === cid) ?? null;
/** Courses I'm in and haven't hidden, for what's next and this week. */
const activeCourses = () => myCourses().filter((c) => !mine().shelf?.[c.id]?.hidden);
const SHELF_KEY = 'dashi.learn.shelf';
let shelfView = (() => { try { return { filter: 'all', sort: 'due', q: '', ...JSON.parse(localStorage.getItem(SHELF_KEY) ?? '{}') }; } catch { return { filter: 'all', sort: 'due', q: '' }; } })();
const keepShelfView = () => { try { localStorage.setItem(SHELF_KEY, JSON.stringify({ filter: shelfView.filter, sort: shelfView.sort })); } catch { /* fine for this page */ } };
function save(next, note) {
  doc = next;
  if (canSave) saveDoc('learn', doc);
  if (note) toast(note);
}
const toneOf = (c, b) => c.tracks.find((tt) => tt.id === b.trackId)?.tone ?? '#3e8fa6';
/** A count with its noun, in the reader's language: n(3, 'block') → '3 blocks'. */
const n = (count, word, _plural = null) => t(`learn.count.${word.replace(/[ -](\w)/g, (_, c) => c.toUpperCase())}`, { n: count });

function applySettings() {
  const s = settingsOf(doc, meId);
  document.body.classList.toggle('ln-text-l', s.textSize === 'l');
  document.body.classList.toggle('ln-text-xl', s.textSize === 'xl');
  document.body.classList.toggle('ln-font-readable', s.font === 'readable');
  document.body.classList.toggle('ln-calm', s.motion === 'calm');
}

function render() {
  show?.destroy?.();
  show = null;
  applySettings();
  const [view, a, b] = route();
  document.body.classList.toggle('ln-focus', (view === 'play' || view === 'preview') && !!teach.cartridges?.[a] && focusOn());
  drawSide(view, a);
  let page;
  if ((view === 'play' || view === 'preview') && teach.cartridges?.[a]) page = Player(teach.cartridges[a], b, view === 'preview');
  else if (view === 'catalogue') page = Catalogue();
  else if (view === 'courses') page = Courses();
  else if (view === 'record') page = Record();
  else if (view === 'badges') page = BadgesPage();
  else if (view === 'settings') page = Settings();
  else if (view === 'about') page = h('div', { class: 'lx-wrap' }, tabs('about'), About({ arg: a, title: t('learn.main.whatLearnDoes'), rerender: render,
    intro: t('learn.main.learnIsYourOwnLearning'),
    refs: [
      [t('learn.main.thePages'), [[t('learn.main.myLearning'), t('learn.main.whatsNextWhatsDueThis')], [t('learn.main.catalogue'), t('learn.main.coursesYouCanJoin')], [t('learn.main.myRecord'), t('learn.main.everythingLearnKeepsAboutYou3')], [t('learn.main.settings'), t('learn.main.textSizeAReadableFont')]]],
      [t('learn.main.inACourse'), [[t('learn.main.thePath'), t('learn.main.eachWeekOnTheLeft')], [t('learn.main.markDone'), t('learn.tpl.markDoneHelp')], [t('learn.main.aDashedCircle'), t('learn.main.aBlockThatOpensLater')], [t('learn.courseware.optional'), t('learn.main.niceToDoNeverNeeded2')]]],
    ],
    data: t('learn.main.learnKeepsYourEnrolmentsWhat') }));
  else page = Home();
  main.replaceChildren(page);
  main.scrollTop = 0;
}

function drawSide(view, a) {
  const courses = myCourses();
  side = swapSide(side, SideNav({ label: t('learn.main.learn'), sections: [
    { title: t('learn.main.learnExperimental'), items: [
      { label: t('learn.main.myLearning'), sub: `${n(courses.length, 'course')} · ${t('learn.tpl.whatsNext')}`, icon: 'graduation', href: '#home', on: view === 'home' },
      { label: t('learn.main.myCourses'), sub: shelfSub(), icon: 'checklist', href: '#courses', on: view === 'courses' },
      { label: t('learn.main.catalogue'), sub: t('learn.tpl.coursesToJoin', { n: published().filter((c) => !enrolment(c.id)).length }), icon: 'books', href: '#catalogue', on: view === 'catalogue' },
      { label: t('learn.main.myBadges'), sub: badgesSub(), icon: 'seal', href: '#badges', on: view === 'badges' },
      { label: t('learn.main.myRecord'), sub: t('learn.main.everythingLearnKeepsAboutYou'), icon: 'history', href: '#record', on: view === 'record' },
      { label: t('learn.main.settings'), sub: t('learn.main.textFontMotionCaptions'), icon: 'textAa', href: '#settings', on: view === 'settings' },
      { label: t('learn.main.about'), sub: t('learn.main.quickReferenceAndTutorials'), icon: 'help', href: '#about', on: view === 'about' },
    ] },
    courses.length && { title: t('learn.main.yourCourses'), items: courses.filter((c) => !mine().shelf?.[c.id]?.hidden).sort((a, b) => !!mine().shelf?.[b.id]?.pinned - !!mine().shelf?.[a.id]?.pinned).map((c) => ({ label: c.title, sub: `${progress(c, enrolment(c.id)).pct}% · ${kindLabel(c.kind).toLowerCase()}`, icon: 'sec-learn', href: `#play/${c.id}`, on: view === 'play' && a === c.id })) },
    { title: t('learn.main.elsewhereInDashi'), items: [{ label: t('learn.main.teach'), sub: t('learn.main.makeACourse'), icon: 'sec-teach', href: linkTo('teach', '#home') }] },
    { title: t('learn.main.comingNext'), items: [{ label: t('learn.main.lyceum'), sub: t('learn.main.openLearningAcrossDashi'), icon: 'globe' }] },
  ].filter(Boolean) }));
}

const tabs = (current) => PluginHeader('learn', {
  tabs: [{ id: 'home', label: t('learn.main.myLearning'), icon: 'graduation' }, { id: 'courses', label: t('learn.main.myCourses'), icon: 'checklist' }, { id: 'catalogue', label: t('learn.main.catalogue'), icon: 'books' }, { id: 'badges', label: t('learn.main.myBadges'), icon: 'seal' }, { id: 'record', label: t('learn.main.myRecord'), icon: 'history' }, { id: 'settings', label: t('learn.main.settings'), icon: 'textAa' }, { id: 'about', label: t('learn.main.about'), icon: 'help' }],
  current,
});

/* ------------------------------------------------------------------ home */

function shelfSub() {
  const list = shelf();
  const due = list.filter((x) => x.assigned && x.status !== 'finished').length;
  return due ? t('learn.tpl.coursesAssigned', { n: due }) : t('learn.main.filterSortPinAndHide');
}

function Home() {
  setCrumbs([]);
  const courses = activeCourses();
  const list = shelf().filter((x) => !x.hidden);
  const ordered = list.filter((x) => x.e).sort((a, b) => (b.pinned - a.pinned) || (b.last ?? '').localeCompare(a.last ?? ''));
  const waiting = list.filter((x) => !x.e).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
  const first = (me?.name ?? '').split(' ')[0];
  const next = courses.map((c) => ({ c, b: nextBlock(c, enrolment(c.id), today) })).filter((x) => x.b);
  const due = courses.flatMap((c) => dueSoon(c, enrolment(c.id), today, 7).map((d) => ({ ...d, c }))).sort((x, y) => x.date.localeCompare(y.date));
  return h('div', { class: 'lx-wrap' }, tabs('home'),
    h('div', { class: 'ln-hello' }, h('h2', {}, first ? t('learn.tpl.hello', { name: first }) : t('learn.main.hello')), h('p', { class: 'lx-note' }, list.length ? t('learn.main.heresWhereYouAreGo') : t('learn.main.youreNotInACourse'))),
    list.length ? h('div', { class: 'ln-grid' },
      h('section', { class: 'lx-stack' },
        next.length ? Hero(next[0].c, next[0].b) : h('section', { class: 'lx-panel' }, h('h3', {}, icon('play', 15), t('learn.main.upNext')), h('p', { class: 'lx-note' }, t('learn.main.youreAllCaughtUpWell'))),
        next.length > 1 && h('section', { class: 'lx-panel' }, h('h3', {}, icon('play', 15), t('learn.main.alsoUpNext')), h('div', { class: 'ln-next' }, next.slice(1).map(({ c, b }) => NextCard(c, b)))),
        waiting.length > 0 && h('section', { class: 'lx-panel ln-assigned' }, h('h3', {}, icon('flag', 15), t('learn.main.assignedToYou')),
          h('p', { class: 'lx-note' }, t('learn.main.yourOrganisationAskedYouTo')),
          h('ul', { class: 'ln-shelf' }, waiting.map(ShelfRow))),
        h('section', { class: 'lx-panel' }, h('div', { class: 'lx-ahead' }, h('h3', {}, icon('graduation', 15), t('learn.main.yourCourses')), h('a', { class: 'lx-more', href: '#courses' }, t('learn.main.manageYourCourses'))),
          h('div', { class: 'ln-courses' }, ordered.map((x) => CourseCard(x.c))))),
      h('section', { class: 'lx-panel' }, h('h3', {}, icon('calendar', 15), t('learn.main.thisWeek')),
        due.length ? h('ul', { class: 'ln-due' }, due.map(({ block, date, c }) => h('li', {}, h('time', { datetime: date }, date === today ? t('learn.timeline.today') : shortDate(date)),
          h('span', {}, h('a', { href: `#play/${c.id}/${block.id}` }, block.title), h('small', {}, `${blockType(block.type).label}${block.at ? ` ${t('learn.tpl.at', { at: block.at })}` : ''} · ${c.title}`))))) : h('p', { class: 'lx-note' }, t('learn.main.nothingDueInTheNext')),
        h('p', { class: 'lx-note' }, t('learn.main.datesAreRemindersNotDeadlines'))))
      : h('a', { class: 'btn btn-primary btn-sm', href: '#catalogue' }, icon('books', 14), t('learn.main.browseTheCatalogue')));
}

function Hero(c, b) {
  const tt = blockType(b.type);
  const tone = toneOf(c, b);
  const e = enrolment(c.id);
  const p = progress(c, e);
  return h('section', { class: 'ln-hero', style: `--tone:${tone};--wash:${tint(tone, 0.86)};--cover:${coverOf(c)}` },
    h('span', { class: 'ln-hero-ic', style: `color:${inkOn(tone)}`, 'aria-hidden': 'true' }, icon(tt.icon, 28)),
    h('div', { class: 'ln-hero-text' },
      h('span', { class: 'ln-eyebrow' }, t('learn.main.upNext2', { title: c.title })),
      h('h3', {}, b.title),
      h('p', {}, `${tt.label}${b.minutes ? ` · ${t('learn.tpl.aboutMinutes', { n: b.minutes })}` : ''}${b.required ? '' : ` · ${t('learn.tpl.optional')}`}`)),
    h('div', { class: 'ln-hero-go' },
      Ring(p.pct, 48),
      h('a', { class: 'btn btn-primary', href: `#play/${c.id}/${b.id}` }, e?.done && Object.keys(e.done).length ? t('learn.main.continue') : t('learn.main.start'), icon('chevronRight', 14))));
}

function NextCard(c, b) {
  const tt = blockType(b.type);
  const tone = toneOf(c, b);
  return h('div', { class: 'ln-next-card', style: `--tone:${tone};--ink:${bestInk(tone)}` },
    h('span', { class: 'ln-ic', 'aria-hidden': 'true' }, icon(tt.icon, 20)),
    h('div', {}, h('b', {}, b.title), h('small', {}, `${tt.label} · ${c.title}${b.minutes ? ` · ${t('learn.tpl.aboutMin', { n: b.minutes })}` : ''}`)),
    h('a', { class: 'btn btn-sm btn-primary', href: `#play/${c.id}/${b.id}` }, t('learn.main.open')));
}

function CourseCard(c, { join = false, note = '' } = {}) {
  const e = enrolment(c.id);
  const p = progress(c, e);
  const day = todayDay(c, e, today);
  const where = c.pacing === 'self' ? t('learn.tpl.selfPaced') : day < 0 ? t('learn.main.starts', { date: shortDate(c.run.start) }) : phaseOf(c, day) === 'session' ? t('learn.tpl.weekOf', { week: weekLabel(weekOf(day)), of: Math.ceil(c.span.length / 7) }) : phaseOf(c, day) === 'post' ? t('learn.main.wrappingUp') : t('learn.main.finished');
  const cover = coverOf(c);
  return h(join ? 'div' : 'a', { class: 'ln-course', style: `--cover:${cover};--cover-ink:${inkOn(cover)}`, ...(join ? {} : { href: `#play/${c.id}` }) },
    h('div', { class: 'ln-cover', 'aria-hidden': 'true' }, h('span', {}, c.series ? `${c.series} · ${kindLabel(c.kind)}` : kindLabel(c.kind)), e && Ring(p.pct, 48)),
    h('div', { class: 'ln-course-text' },
      h('h3', {}, c.title),
      c.subtitle && h('p', {}, c.subtitle),
      h('p', { class: 'ln-course-meta' }, t('learn.main.aboutHAWeek', { where, hoursPerWeek: c.hoursPerWeek })),
      !join && Badges(shelfItem(c.id)),
      e ? h('span', { class: 'ln-progress-label' }, t('learn.main.ofRequiredBlocksDone', { done: p.done, of: p.of }))
        : join && h('div', { class: 'lx-row' },
          c.summary && h('p', {}, c.summary),
          note && h('p', { class: 'ln-offer-note' }, icon('quotes', 13), note),
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !canSave, onclick: () => { save(enrol(doc, meId, c), t('learn.main.youJoined', { title: c.title })); location.hash = `#play/${c.id}`; } }, icon('plus', 14), t('learn.main.join')))));
}

/* ------------------------------------------------------------ my courses */

/** Little tags on a course: assigned and when by, pinned. */
function Badges(x) {
  if (!x || (!x.assigned && !x.pinned)) return null;
  return h('div', { class: 'ln-badges' },
    x.pinned && h('span', { class: 'ln-badge pin' }, icon('pin', 11), t('learn.main.pinned')),
    x.assigned && h('span', { class: `ln-badge${x.overdue ? ' late' : ''}` }, icon('flag', 11), x.due ? `${x.overdue ? t('learn.main.wasDue') : t('learn.main.assignedBy')} ${shortDate(x.due)}` : t('learn.main.assigned')));
}

function arrange(x, patch, note) {
  if (!canSave) return;
  save(setShelf(doc, meId, x.c.id, patch), note);
  render();
}

/** One row on My courses: the course, where you are, and what you can do with it. */
function ShelfRow(x) {
  const { c, e } = x;
  const cover = coverOf(c);
  const go = e
    ? h('a', { class: 'btn btn-sm btn-primary', href: `#play/${c.id}` }, x.status === 'finished' ? t('learn.main.revisit') : x.status === 'not-started' ? t('learn.main.start') : t('learn.main.continue'))
    : h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !canSave, onclick: () => { save(enrol(doc, meId, c), t('learn.main.youStarted', { title: c.title })); location.hash = `#play/${c.id}`; } }, t('learn.main.start'));
  return h('li', { class: `ln-row s-${x.status}${x.hidden ? ' hidden' : ''}`, style: `--cover:${cover}` },
    h('span', { class: 'ln-row-swatch', 'aria-hidden': 'true' }),
    h('div', { class: 'ln-row-main' },
      h('a', { class: 'ln-row-title', href: `#play/${c.id}` }, c.title),
      h('small', {}, [c.series, kindLabel(c.kind), c.pacing === 'self' ? (c.kind === 'self' ? '' : 'self-paced') : t('learn.tpl.starts', { date: shortDate(c.run.start) }), t('learn.tpl.hoursAWeek', { n: c.hoursPerWeek })].filter(Boolean).join(' · ')),
      Badges(x)),
    h('div', { class: 'ln-row-prog' },
      h('span', { class: `ln-status s-${x.status}` }, STATUS_LABEL[x.status]),
      h('span', { class: 'ln-bar', role: 'img', 'aria-label': t('learn.main.done', { pct: x.pct }) }, h('i', { style: `width:${x.pct}%` })),
      h('small', {}, e ? `${t('learn.tpl.ofRequired', { done: x.p.done, of: x.p.of })}${x.last ? ` · ${t('learn.tpl.last', { date: shortDate(x.last.slice(0, 10)) })}` : ''}` : t('learn.main.notStartedYet'))),
    h('div', { class: 'ln-row-act' }, go,
      h('button', { type: 'button', class: `btn btn-sm btn-icon${x.pinned ? ' on' : ''}`, 'aria-pressed': String(x.pinned), title: x.pinned ? t('learn.main.unpin') : t('learn.main.pinToTheTopOf'), 'aria-label': x.pinned ? t('learn.main.unpin2', { title: c.title }) : t('learn.main.pin', { title: c.title }), disabled: !canSave, onclick: () => arrange(x, { pinned: !x.pinned }, x.pinned ? t('learn.main.unpinned') : t('learn.main.pinnedToTheTop')) }, icon('pin', 14)),
      h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: x.hidden ? t('learn.main.showItAgain') : t('learn.main.hideItFromMyLearning'), 'aria-label': x.hidden ? t('learn.main.show2', { title: c.title }) : t('learn.main.hide2', { title: c.title }), disabled: !canSave, onclick: () => arrange(x, { hidden: !x.hidden, pinned: false }, x.hidden ? t('learn.main.backOnYourList') : t('learn.main.hiddenFindItUnderHidden')) }, icon(x.hidden ? 'eye' : 'eyeOff', 14)),
      e && !x.assigned && h('button', { type: 'button', class: 'btn btn-sm btn-icon', title: t('learn.main.leaveThisCourse'), 'aria-label': t('learn.main.leave2', { title: c.title }), disabled: !canSave, onclick: async () => { if (await uiConfirm(t('learn.main.leaveYourProgressAndNotes', { title: c.title }), { ok: t('learn.main.leave'), danger: true })) { save(leave(doc, meId, c.id), t('learn.main.youLeft', { title: c.title })); render(); } } }, icon('close', 14))));
}

function Courses() {
  setCrumbs([]);
  const all = shelf();
  const f = SHELF_FILTERS.find((x) => x.id === shelfView.filter) ?? SHELF_FILTERS[0];
  const q = shelfView.q.trim().toLowerCase();
  const list = sortShelf(all.filter(f.test).filter((x) => !q || `${x.c.title} ${x.c.subtitle ?? ''} ${x.c.series ?? ''}`.toLowerCase().includes(q)), shelfView.sort);
  const set = (patch) => { shelfView = { ...shelfView, ...patch }; keepShelfView(); render(); };
  const late = all.filter((x) => x.overdue && !x.hidden);
  const search = h('input', { type: 'search', class: 'input input-sm', placeholder: t('learn.main.findACourse'), value: shelfView.q, 'aria-label': t('learn.main.findACourse'),
    oninput: (ev) => { shelfView.q = ev.target.value; const pos = ev.target.selectionStart; render(); const el = main.querySelector('.ln-shelf-bar input[type=search]'); el?.focus(); el?.setSelectionRange(pos, pos); } });
  return h('div', { class: 'lx-wrap' }, tabs('courses'),
    h('p', { class: 'lx-note' }, t('learn.main.everyCourseYoureInAnd')),
    late.length > 0 && h('p', { class: 'ln-late' }, icon('clock', 14), ' ', t('learn.main.lateDue', { n: late.length, titles: fmt.list(late.map((x) => x.c.title)) })),
    h('div', { class: 'ln-shelf-bar' },
      h('div', { class: 'tc-seg ln-filters', role: 'group', 'aria-label': t('learn.main.show') }, SHELF_FILTERS.map((x) => {
        const k = all.filter(x.test).length;
        return h('button', { type: 'button', class: f.id === x.id ? 'on' : '', 'aria-pressed': String(f.id === x.id), onclick: () => set({ filter: x.id }) }, x.label, h('small', {}, String(k)));
      })),
      h('span', { class: 'tc-grow' }),
      search,
      h('label', { class: 'ln-sort' }, h('span', {}, t('learn.main.sort')), h('select', { class: 'input input-sm', onchange: (ev) => set({ sort: ev.target.value }) }, options(SHELF_SORTS, shelfView.sort)))),
    list.length ? h('ul', { class: 'ln-shelf' }, list.map(ShelfRow))
      : h('section', { class: 'lx-panel' }, h('p', { class: 'lx-note' }, q ? t('learn.main.noCourseMatchesThat') : f.id === 'hidden' ? t('learn.main.nothingHidden') : f.id === 'done' ? t('learn.main.nothingFinishedYetYoullGet') : t('learn.main.nothingHere')), h('a', { class: 'btn btn-sm', href: '#catalogue' }, icon('books', 14), t('learn.main.browseTheCatalogue'))));
}

function Catalogue() {
  setCrumbs([]);
  const list = published();
  const joined = list.filter((c) => enrolment(c.id));
  const suggested = suggestedFor(teach, doc, org, meId).filter((s) => s.c);
  const sids = new Set(suggested.map((s) => s.cid));
  const open = list.filter((c) => !enrolment(c.id) && !sids.has(c.id));
  return h('div', { class: 'lx-wrap' }, tabs('catalogue'),
    h('p', { class: 'lx-note' }, t('learn.main.coursesWorkshopsAndModulesYour')),
    suggested.length > 0 && h('section', { class: 'lx-panel ln-suggested' }, h('h3', {}, icon('sparkle', 15), t('learn.main.suggestedForYou')),
      h('p', { class: 'lx-note' }, t('learn.main.offeredToYouOrTo')),
      h('div', { class: 'ln-courses' }, suggested.map((s) => CourseCard(s.c, { join: true, note: s.note })))),
    open.length ? h('div', { class: 'ln-courses' }, open.map((c) => CourseCard(c, { join: true }))) : h('p', { class: 'lx-note' }, t('learn.main.youveJoinedEverythingOnOffer')),
    joined.length > 0 && h('section', { class: 'lx-panel' }, h('h3', {}, t('learn.main.alreadyJoined')), h('div', { class: 'ln-courses' }, joined.map((c) => CourseCard(c)))));
}

/* ---------------------------------------------------------------- player */

function Player(c, blockId, preview) {
  const e = preview ? null : enrolment(c.id);
  if (!preview && !e) {
    setCrumbs([{ label: c.title }]);
    return h('div', { class: 'lx-wrap' }, tabs('catalogue'), h('section', { class: 'lx-panel' }, h('h3', {}, c.title), h('p', {}, c.summary),
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !canSave || c.status !== 'published', onclick: () => { save(enrol(doc, meId, c), t('learn.main.youJoined', { title: c.title })); render(); } }, icon('plus', 14), t('learn.main.joinThisCourse'))));
  }
  const weeks = pathByWeek(c);
  const all = weeks.flatMap((w) => w.blocks);
  // Opening a course goes back to where you were, unless you finished that block; then on to what's next.
  const last = !preview && e.last && c.blocks[e.last] && all.includes(c.blocks[e.last]) && !e.done?.[e.last] ? c.blocks[e.last] : null;
  const fallback = preview ? all[0] : last ?? nextBlock(c, e, today) ?? (e.last && c.blocks[e.last]) ?? all[0];
  const b = c.blocks[blockId] && all.includes(c.blocks[blockId]) ? c.blocks[blockId] : fallback;
  if (!b) return h('div', { class: 'lx-wrap' }, tabs('home'), h('p', { class: 'lx-note' }, t('learn.main.thisCourseHasNothingIn')));
  if (!preview && e.last !== b.id && canSave) { doc = setLast(doc, meId, c.id, b.id); saveDoc('learn', doc); }
  setCrumbs(preview ? [{ label: c.title }, { label: b.title }] : [{ label: b.title }]);
  const p = progress(c, e);
  const start = startFor(c, e);
  const day = todayDay(c, e, today);
  const base = preview ? 'preview' : 'play';
  const path = h('nav', { class: 'ln-path', 'aria-label': t('learn.main.coursePath') }, weeks.map((w) => [
    h('h4', {}, h('span', {}, w.label), h('span', {}, w.week === 0 ? '' : shortDate(dateOf(start, w.from))),
      h('small', {}, `${w.blocks.filter((x) => e?.done?.[x.id]).length}/${w.blocks.length}`)),
    h('ol', {}, w.blocks.map((x) => {
      const done = !!e?.done?.[x.id];
      const op = preview ? { open: true } : isOpen(c, e, x, today);
      return h('li', {}, h('a', { href: `#${base}/${c.id}/${x.id}`, class: `${x.id === b.id ? 'on' : ''}${op.open ? '' : ' locked'}`, 'aria-current': x.id === b.id ? 'step' : null },
        h('span', { class: `ln-state${done ? ' done' : op.open ? '' : ' locked'}`, 'aria-label': done ? t('learn.linkPicker.done') : op.open ? t('learn.main.notDoneYet') : t('learn.main.opensLater') }, done ? icon('check', 12) : null),
        h('span', { class: 'ln-path-title' }, x.title), h('small', {}, `${blockType(x.type).label}${x.required ? '' : ` · ${t('learn.tpl.optional')}`}${op.open ? '' : ` · ${op.why}`}`)));
    })),
  ]));
  const i = all.indexOf(b);
  const prev = all[i - 1];
  const next = all[i + 1];
  // Keep the block you're on in view inside the rail, without moving the page.
  requestAnimationFrame(() => {
    const on = path.querySelector('a.on');
    if (on && path.scrollHeight > path.clientHeight) path.scrollTop = Math.max(0, on.getBoundingClientRect().top - path.getBoundingClientRect().top + path.scrollTop - path.clientHeight / 3);
  });
  const focus = focusOn();
  const ring = Ring(p.pct);
  return h('div', { class: `lx-wrap ln-playwrap${focus ? ' focus' : ''}` }, focus ? null : tabs('home'),
    preview && h('p', { class: 'ln-preview' }, icon('eye', 14), ' ', c.status === 'published' ? t('learn.main.previewNote', { title: c.title }) : t('learn.main.previewNoteDraft', { title: c.title })),
    h('div', { class: 'ln-courseline' },
      h('div', { class: 'ln-course-id' },
        h('span', { class: 'ln-eyebrow' }, c.pacing === 'self' ? t('learn.main.selfPaced') : day < 0 ? t('learn.main.starts', { date: shortDate(c.run.start) }) : t('learn.main.dayOf', { num: String(day + 1), n: c.span.length })),
        h('h2', {}, c.title)),
      h('span', { class: 'tc-grow' }),
      !preview && h('span', { class: 'ln-progress-label' }, t('learn.main.ofRequiredDone', { done: p.done, of: p.of })),
      !preview && ring,
      h('button', { type: 'button', class: `btn btn-sm${focus ? ' on' : ''}`, 'aria-pressed': String(focus), title: t('learn.main.hideTheMenusAndThe'), onclick: () => toggleFocus() },
        icon(focus ? 'eyeOff' : 'eye', 14), focus ? t('learn.main.leaveFocus') : t('learn.main.focus'))),
    h('div', { class: 'ln-player' }, path, BlockView(c, e, b, { preview, start, prev, next, base, pos: t('learn.tpl.nOf', { n: i + 1, of: all.length }) })));
}

/* A progress ring: the share of required blocks done. */
function Ring(pct, size = 44) {
  const R = 20, C = 2 * Math.PI * R;
  const el = svg('svg', { viewBox: '0 0 48 48', width: String(size), height: String(size), 'aria-hidden': 'true' });
  svg('circle', { cx: '24', cy: '24', r: String(R), class: 'ln-ring-bg' }, el);
  svg('circle', { cx: '24', cy: '24', r: String(R), class: 'ln-ring-fg', 'stroke-dasharray': `${(C * pct) / 100} ${C}`, transform: 'rotate(-90 24 24)' }, el);
  return h('span', { class: 'ln-ring', role: 'img', 'aria-label': t('learn.main.done', { pct }), style: `width:${size}px;height:${size}px` }, el, h('b', {}, `${pct}%`));
}

/* Each course gets a steady colour from the wheel: its cover tone, or one picked from its id. */
const COVER = ['teal', 'green', 'blue', 'orange', 'violet', 'coral', 'amber', 'red'];
function coverOf(c) {
  if (c.cover?.tone) return c.cover.tone;
  let k = 0;
  for (const ch of c.id) k = (k * 31 + ch.charCodeAt(0)) >>> 0;
  return wheel(COVER[k % COVER.length]);
}

/* Focus mode hides the side nav and the path; remembered per browser. */
function focusOn() {
  try { return localStorage.getItem('dashi.learn.focus') === '1'; } catch { return false; }
}
function toggleFocus() {
  const v = !focusOn();
  try { localStorage.setItem('dashi.learn.focus', v ? '1' : '0'); } catch { /* the class still applies for this page */ }
  render();
}

/* Keys in a course: ← and → move, D marks done, F toggles focus. */
addEventListener('keydown', (ev) => {
  if (!/^#(play|preview)\//.test(location.hash) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.target.closest?.('input, textarea, select, [contenteditable="true"], button, .ln-show-host')) return;
  const k = ev.key.toLowerCase();
  const click = (sel) => { const el = main.querySelector(sel); if (el) { ev.preventDefault(); el.click(); } };
  if (ev.key === 'ArrowLeft') click('.ln-foot [data-go="prev"]');
  else if (ev.key === 'ArrowRight') click('.ln-foot [data-go="next"]');
  else if (k === 'd') click('.ln-foot [data-go="done"]');
  else if (k === 'f') { ev.preventDefault(); toggleFocus(); }
});

function BlockView(c, e, b, { preview, start, prev, next, base, pos }) {
  const tt = blockType(b.type);
  const tone = toneOf(c, b);
  const done = !!e?.done?.[b.id];
  const op = preview ? { open: true } : isOpen(c, e, b, today);
  const mark = (v = true, note = null) => { if (preview) { toast(t('learn.main.previewNothingIsSaved')); return; } save(markDone(doc, meId, c.id, b.id, v), note ?? (v ? t('learn.main.markedDone') : t('learn.main.markedNotDone'))); render(); };
  const opens = dateOf(start, b.start);
  const closes = dateOf(start, b.start + b.length - 1);
  const live = ['live', 'office', 'whiteboard', 'meetup'].includes(b.type);
  const when = live ? `${shortDate(opens)}${b.at ? ` ${t('learn.tpl.atTime', { at: b.at, tz: c.run.tz.replace('America/', '').replace('_', ' ') })}` : ''}` : b.length > 1 ? t('learn.main.openTo', { date: shortDate(opens), date2: shortDate(closes) }) : shortDate(opens);
  const content = op.open ? Content(c, e, b, { preview, mark }) : h('p', { class: 'ln-locked' }, icon('lock', 14), ` ${t('learn.main.itllBeHereWhenIts', { why: op.why })}`);
  return h('article', { class: 'ln-block', style: `--tone:${tone}` },
    h('header', { class: 'ln-block-head' },
      h('div', { class: 'ln-block-meta' },
        h('span', { class: 'ln-kind' }, icon(tt.icon, 13), tt.label, b.required ? '' : t('learn.main.optional')),
        pos && h('span', { class: 'ln-pos' }, pos)),
      h('h2', {}, b.title),
      h('p', { class: 'ln-when' }, `${when}${b.minutes ? ` · ${t('learn.tpl.aboutMinutes', { n: b.minutes })}` : ''}`)),
    h('div', { class: 'ln-content' }, content,
      // Things the teacher linked to this block (Teach's manifest): documents, other shows, maps, plans.
      op.open && b.assets?.length ? h('aside', { class: 'ln-also' }, h('h4', {}, icon('link', 13), t('learn.main.alsoInThisBlock')),
        h('ul', {}, b.assets.map((a) => h('li', {}, icon(a.icon ?? 'file', 14), a.href ? h('a', { href: a.href, target: '_blank', rel: 'noopener' }, a.title) : h('span', {}, a.title), h('small', {}, a.kind ?? ''))))) : null),
    h('footer', { class: 'ln-foot' },
      prev ? h('a', { class: 'btn btn-sm btn-ghost', 'data-go': 'prev', href: `#${base}/${c.id}/${prev.id}`, title: t('learn.main.back2', { title: prev.title }) }, icon('chevronLeft', 14), t('learn.main.back')) : h('span', { class: 'ln-foot-gap' }),
      op.open && !['quiz', 'slideshow'].includes(b.type) && (done
        ? [h('span', { class: 'ln-done-note' }, icon('check', 15), t('learn.linkPicker.done')), h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => mark(false) }, t('learn.main.notDoneYet'))]
        : h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-go': 'done', title: t('learn.main.markDoneD'), onclick: () => mark(true) }, icon('check', 14), t('learn.main.markDone'))),
      op.open && ['quiz', 'slideshow'].includes(b.type) && done && h('span', { class: 'ln-done-note' }, icon('check', 15), t('learn.linkPicker.done')),
      h('span', { class: 'tc-grow' }),
      next ? h('a', { class: 'btn btn-sm ln-next-btn', 'data-go': 'next', href: `#${base}/${c.id}/${next.id}`, title: t('learn.main.next2', { title: next.title }) }, h('span', {}, h('small', {}, t('learn.main.next')), h('b', {}, next.title)), icon('chevronRight', 14))
        : h('span', { class: 'ln-done-note' }, icon('check', 15), t('learn.main.endOfTheCourse'))));
}

/**
 * A Weave block (final AI stage 7): the learner's words go through a weave
 * their course's AI lead signed off, and on to Claude. They see the notice
 * first; personal details are masked before anything leaves; the server
 * checks the block's gate and counts each ask against the course's cap.
 */
function WeaveRun(c, b, { preview }) {
  const gate = teachGate(b, c, { runs: 0 });
  const notice = h('div', { class: 'ln-ai-notice', role: 'note' }, icon('info', 15), h('div', {}, h('p', {}, LEARNER_NOTICE), b.settings?.notice && h('p', {}, b.settings.notice)));
  if (!gate.ok && !preview) return h('div', { class: 'lx-stack' }, notice, h('p', { class: 'ln-locked' }, icon('lock', 14), t('learn.main.thisIsntSwitchedOnYet')));
  const box = h('textarea', { class: 'textarea textarea-sm w-full', rows: 4, 'aria-label': t('learn.main.yourWordsForClaude'), placeholder: t('learn.main.typeHerePleaseLeaveOut') });
  const out = h('div', { class: 'ln-ai-out', 'aria-live': 'polite' });
  const go = h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: async () => {
    if (preview) { toast(t('learn.main.previewNothingIsSent')); return; }
    if (!box.value.trim()) { toast(t('learn.main.typeSomethingFirst')); return; }
    go.disabled = true; out.replaceChildren(h('p', { class: 'lx-note' }, t('learn.main.askingClaude')));
    try {
      const [{ runWeave }, { ask }] = await Promise.all([import('../ai/weaves.js'), import('../ai/ask.js')]);
      const r = await runWeave(b.settings.weave, box.value, { ask: (q) => ask({ ...q, course: c.id, block: b.id }), purpose: t('learn.main.course', { title: c.title, title2: b.title }), plugin: 'teach' });
      out.replaceChildren(r.status === 'answered'
        ? h('div', { class: 'ln-ai-answer' }, h('small', { class: 'ln-ai-made' }, icon('sparkle', 12), t('learn.main.madeWithAiReadIt')), Markdown(r.answer),
          r.flags.length > 0 && h('ul', { class: 'ln-ai-flags' }, r.flags.slice(0, 8).map((f) => h('li', {}, f.line ? `“${f.line.slice(0, 80)}”: ` : '', f.why))))
        : h('p', { class: 'ln-locked' }, icon('lock', 14), ' ', r.note || t('learn.main.claudeCouldntAnswerThisTime')));
    } catch (err) {
      out.replaceChildren(h('p', { class: 'ln-locked' }, icon('lock', 14), ' ', err.message));
    }
    go.disabled = false;
  } }, icon('flow', 14), t('learn.weaveField.sendToClaude'));
  return h('div', { class: 'lx-stack ln-weave' }, notice, box, h('div', { class: 'lx-row' }, go), out);
}

function Content(c, e, b, { preview, mark }) {
  const text = b.body ? h('div', { class: 'ln-body' }, Markdown(b.body)) : null;
  const img = (b.settings?.images ?? []).filter((x) => x.src).map((x) => h('img', { src: x.src, alt: x.decorative ? '' : x.alt ?? '', loading: 'lazy' }));
  const note = (prompt) => {
    const box = h('textarea', { class: 'textarea textarea-sm w-full', rows: 5, 'aria-label': prompt, placeholder: t('learn.main.yourOwnWordsOnlyYou'), value: e?.notes?.[b.id] ?? '' });
    return h('div', { class: 'lx-field' }, h('span', {}, prompt), box,
      h('div', { class: 'lx-row' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { if (preview) return toast(t('learn.main.previewNothingIsSaved')); save(saveNote(doc, meId, c.id, b.id, box.value), t('learn.main.savedToYourRecord')); } }, icon('check', 14), t('learn.main.save'))));
  };
  if (b.type === 'lesson' && b.settings?.sections?.length) {
    return h('div', { class: 'lx-stack ln-lesson' }, lessonSections(b).map((x) => x.kind === 'image' ? (x.src ? h('img', { src: x.src, alt: x.decorative ? '' : x.alt ?? '', loading: 'lazy' }) : null)
      : x.kind === 'video' ? (x.src ? h('a', { class: 'btn btn-sm', href: x.src, target: '_blank', rel: 'noopener' }, icon('video', 14), x.text || t('learn.main.watchOpensInANew')) : null)
        : x.kind === 'callout' ? h('div', { class: 'ln-callout' }, icon('lightbulb', 16), h('div', {}, Markdown(x.text ?? '')))
          : x.kind === 'question' ? h('div', { class: 'ln-think' }, h('b', {}, t('learn.main.thinkAbout')), h('p', {}, x.text ?? ''))
            : h('div', { class: 'ln-body' }, Markdown(x.text ?? ''))));
  }
  if (b.type === 'weave') return h('div', { class: 'lx-stack' }, text, WeaveRun(c, b, { preview }));
  if (blockType(b.type).preview) return h('div', { class: 'lx-stack' }, text, h('p', { class: 'ln-soon' }, icon('sparkle', 14), ` ${t('learn.main.isNewInDashiThe', { label: blockType(b.type).label })}`));
  switch (b.type) {
    case 'slideshow': case 'podcast': {
      const stage = h('div', { class: 'ln-show-host' }, h('p', { class: 'lx-note' }, t('learn.main.loadingTheShow')));
      queueMicrotask(async () => {
        show = await playShow(stage, podcasts, b.ref, { reducedMotion: settingsOf(doc, meId).motion === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches, onEnd: () => { if (!preview && !e?.done?.[b.id]) mark(true, t('learn.main.showFinishedMarkedDone')); } });
      });
      return h('div', { class: 'lx-stack' }, text, b.ref ? stage : h('p', { class: 'ln-locked' }, t('learn.main.noShowChosenYet')));
    }
    case 'video': return h('div', { class: 'lx-stack' }, text, b.settings?.url ? h('a', { class: 'btn btn-sm', href: b.settings.url, target: '_blank', rel: 'noopener' }, icon('video', 14), t('learn.main.watchOpensInANew')) : null, (b.alts ?? []).includes('captions') && h('p', { class: 'lx-note' }, t('learn.main.captionsAreOn')));
    case 'live': case 'office': case 'meetup': {
      const startAt = new Date(`${dateOf(startFor(c, e), b.start)}T${b.at ?? '12:00'}:00`);
      const mins = (startAt - Date.now()) / 6e4;
      const soon = mins <= 10 && mins > -(b.minutes || 60);
      return h('div', { class: 'lx-stack' }, text,
        h('div', { class: 'ln-live' },
          h('b', {}, icon('clock', 14), ` ${t('learn.main.yourTime', { toLocaleString: startAt.toLocaleString(locale(), { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })}`),
          b.type === 'office' && b.settings?.repeat === 'weekly' && h('span', { class: 'lx-note' }, t('learn.main.everyWeekAtThisTime')),
          b.settings?.url ? h('a', { class: `btn btn-sm${soon ? ' btn-primary' : ''}`, href: b.settings.url, target: '_blank', rel: 'noopener' }, icon('video', 14), soon ? t('learn.main.joinNow') : t('learn.main.joinLinkLightsUp10')) : h('span', { class: 'lx-note' }, t('learn.main.theLinkWillBeHere')),
          h('span', { class: 'lx-note' }, t('learn.main.cantMakeItARecording'))));
    }
    case 'whiteboard': {
      const board = b.ref?.plugin === 'collab' ? getBoard(b.ref.id, { title: b.title, template: b.settings?.template }) : null;
      return h('div', { class: 'lx-stack' }, text,
        h('div', { class: 'ln-board' }, h('b', {}, icon('brush', 14), ` ${templateLabel(b.settings?.template)}`),
          board ? h('div', { class: 'ln-sticky-notes', 'aria-label': t('learn.main.stickyNotesOnTheBoard') }, board.snapshot.notes.map((x) => h('span', {}, x))) : null,
          h('span', { class: 'lx-note' }, t('learn.main.whiteboardsArriveWithCollabDashis'))));
    }
    case 'quiz': case 'exam': return Quiz(c, e, b, { preview, mark });
    case 'reflection': return h('div', { class: 'lx-stack' }, text, note(t('learn.main.yourReflection')));
    case 'discussion': return h('div', { class: 'lx-stack' }, text, note('Your reply (shared with your group when discussions arrive; kept in your record for now)'));
    case 'assignment': return h('div', { class: 'lx-stack' }, text, h('p', { class: 'lx-note' }, b.settings?.handIn === 'any' ? t('learn.main.handInADashiDoc') : b.settings?.handIn === 'file' ? t('learn.main.handInAFile') : 'Hand in a Dashi doc. Handing in arrives in the next stage; for now, note where your work is.'), note(t('learn.main.notesOnYourWork')));
    case 'checkin': {
      const moods = [['great', t('learn.main.goingWell')], ['ok', t('learn.main.gettingThere')], ['stuck', t('learn.main.aBitStuck')], ['swamped', t('learn.main.swamped')]];
      const was = e?.answers?.[b.id]?.mood;
      return h('div', { class: 'lx-stack' }, text ?? h('p', {}, t('learn.main.howAreYouDoingOnly')),
        h('div', { class: 'ln-moods', role: 'group', 'aria-label': t('learn.main.howAreYouDoing') }, moods.map(([k, label]) => h('button', { type: 'button', class: `btn btn-sm${was === k ? ' on' : ''}`, 'aria-pressed': String(was === k), onclick: () => { if (preview) return toast(t('learn.main.previewNothingIsSaved')); doc = saveAnswer(doc, meId, c.id, b.id, { mood: k }); save(markDone(doc, meId, c.id, b.id, true), t('learn.main.thanksForTellingUs')); render(); } }, label))));
    }
    case 'feedback': return h('div', { class: 'lx-stack' }, text, h('p', { class: 'lx-note' }, t('learn.main.yourTeachersFeedbackWillAppear')), note(t('learn.main.yourFeedbackOnTheCourse')));
    case 'cmi5': {
      // A cmi5 package from elsewhere: Dashi hands it a one-time token and marks the block done when it reports back.
      const go = async (btn) => {
        btn.disabled = true;
        const win = window.open('', '_blank');
        try {
          const res = await fetch('/api/cmi5/launch', { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify({ cartridgeId: c.id, blockId: b.id }) });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.error || t('learn.main.itWouldntOpen'));
          if (win) { win.opener = null; win.location.href = out.url; } else location.href = out.url;
        } catch (err) { win?.close(); toast(err.message); }
        btn.disabled = false;
      };
      return h('div', { class: 'lx-stack' }, text,
        preview || !b.settings?.url ? h('p', { class: 'lx-note' }, b.settings?.url ? t('learn.main.learnersOpenThePackageFrom') : t('learn.main.noPackageLinkedYet'))
          : h('div', { class: 'lx-row' },
            h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !isHosted(), onclick: (ev) => go(ev.currentTarget) }, icon('package', 14), e?.done?.[b.id] ? t('learn.main.openItAgain') : t('learn.main.openTheActivityNewTab')),
            h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: t('learn.main.whenYouveFinishedInThe'), onclick: () => location.reload() }, t('learn.main.imBackCheck'))),
        h('p', { class: 'lx-note' }, t('learn.main.itOpensInANew')));
    }
    case 'resource': return h('div', { class: 'lx-stack' }, text, b.settings?.url && h('a', { class: 'btn btn-sm', href: b.settings.url, target: '_blank', rel: 'noopener' }, icon('link', 14), t('learn.main.open')));
    default: return h('div', { class: 'lx-stack' }, ...img, text ?? h('p', { class: 'lx-note' }, t('learn.main.nothingMoreToReadHere')));
  }
}

function Quiz(c, e, b, { preview, mark }) {
  const qs = b.settings?.questions ?? [];
  if (!qs.length) return h('p', { class: 'lx-note' }, t('learn.main.noQuestionsYet'));
  const prev = e?.answers?.[b.id];
  const form = h('form', { class: 'ln-quiz' });
  const picks = prev?.picks ? [...prev.picks] : qs.map(() => null);
  const shown = !!prev;
  qs.forEach((q, i) => form.append(h('fieldset', {}, h('legend', {}, `${i + 1}. ${q.q}`),
    q.options.map((o, k) => h('label', { class: shown && k === q.answer ? 'right' : shown && picks[i] === k ? 'wrong' : '' },
      h('input', { type: 'radio', name: `q${i}`, value: String(k), checked: picks[i] === k, onchange: () => { picks[i] = k; } }), o, shown && k === q.answer ? ' ✓' : '')))));
  form.append(h('div', { class: 'lx-row' },
    h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, shown ? t('learn.main.checkAgain') : t('learn.main.checkMyAnswers')),
    shown && h('span', { class: 'lx-note' }, t('learn.main.ofRightTryAgainAs', { right: prev.right, n: qs.length })),
    b.settings?.timeLimit > 0 && h('span', { class: 'lx-note' }, b.settings.extensions ? t('learn.main.timeLimitAsk', { n: b.settings.timeLimit }) : t('learn.main.timeLimit', { n: b.settings.timeLimit }))));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const right = qs.filter((q, i) => picks[i] === q.answer).length;
    if (preview) { toast(t('learn.tpl.rightPreview', { right, of: qs.length })); return; }
    doc = saveAnswer(doc, meId, c.id, b.id, { picks, right });
    save(markDone(doc, meId, c.id, b.id, true), t('learn.tpl.right', { right, of: qs.length }));
    render();
  });
  return form;
}

/* --------------------------------------------------------- record, settings */

function Record() {
  setCrumbs([]);
  const courses = myCourses();
  const download = () => {
    const out = { learner: meId, exported: new Date().toISOString(), courses: courses.map((c) => ({ id: c.id, title: c.title, enrolment: enrolment(c.id), statements: (enrolment(c.id)?.log ?? []).map((l) => toStatement(c, meId, l)) })) };
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: 'my-learning-record.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return h('div', { class: 'lx-wrap' }, tabs('record'),
    h('div', { class: 'tc-toolbar' }, h('p', { class: 'lx-note' }, t('learn.main.everythingLearnKeepsAboutYou2')), h('span', { class: 'tc-grow' }),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: download }, icon('download', 14), t('learn.main.downloadMyRecord'))),
    courses.length ? courses.map((c) => {
      const e = enrolment(c.id);
      const notes = Object.entries(e?.notes ?? {}).filter(([, v]) => v);
      return h('section', { class: 'lx-panel' }, h('h3', {}, c.title, h('small', {}, ' ', t('learn.main.joinedOn', { date: shortDate((e?.at ?? today).slice(0, 10)) }))),
        notes.length > 0 && h('div', { class: 'lx-stack' }, h('h4', { class: 'ln-kind' }, t('learn.main.yourNotesAndReflections')), notes.map(([bid, v]) => h('blockquote', { class: 'lx-note' }, h('b', {}, `${c.blocks[bid]?.title ?? t('learn.main.aRemovedBlock')}: `), v))),
        h('ul', { class: 'ln-record' }, recordLines(c, e).map((l) => h('li', {}, h('time', { datetime: l.at }, `${shortDate(l.at.slice(0, 10))} ${l.at.slice(11, 16)}`), h('span', {}, l.text)))),
        canSave && h('div', { class: 'lx-row' }, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => { save(leave(doc, meId, c.id), t('learn.main.youLeft', { title: c.title })); render(); } }, t('learn.main.leaveThisCourseAndForget'))));
    }) : h('p', { class: 'lx-note' }, t('learn.main.nothingYet2')));
}

/* ------------------------------------------------------------ my badges */

/**
 * My badges (alpha 0.8, stage 2): a signed Open Badges 3.0 credential for each course I've
 * finished. Claiming asks the server, which checks the course is really done and signs it with
 * the platform key. Each badge has a public check page and downloads for a badge wallet.
 */
let badgeList = null;
let badgeErr = '';
const earnedCourses = () => myCourses().filter((c) => earnedOf(c, enrolment(c.id)));
function badgesSub() {
  const k = earnedCourses().length;
  return k ? t('learn.tpl.earned', { what: k }) : t('learn.main.finishACourseToEarn');
}
async function badgeApi(method, path, body) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || t('learn.main.somethingWentWrong'));
  return out;
}
async function loadBadges() {
  try { badgeList = (await badgeApi('GET', '/api/badges/mine')).badges; badgeErr = ''; } catch (e) { badgeList = []; badgeErr = e.message; }
  if (location.hash.startsWith('#badges')) render();
}
function fileOf(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}
function BadgeCard(c, got) {
  const s = got?.credential ? summaryOf(got.credential) : null;
  const slug = badgeName(c).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'badge';
  const claim = async (btn) => {
    btn.disabled = true;
    try { const b = await badgeApi('POST', '/api/badges/claim', { cartridgeId: c.id }); badgeList = [b, ...(badgeList ?? []).filter((x) => x.id !== b.id)]; toast(t('learn.tpl.signedAndYours', { name: b.name })); }
    catch (e) { toast(e.message); }
    render();
  };
  return h('article', { class: `ln-bdg${got ? ' got' : ''}${got?.revoked ? ' revoked' : ''}` },
    h('div', { class: 'ln-bdg-seal', 'aria-hidden': 'true' }, icon('seal', 28)),
    h('div', { class: 'ln-bdg-text' },
      h('h3', {}, badgeName(c)),
      h('p', { class: 'ln-bdg-from' }, c.title, s?.from ? ` · ${s.from}` : ''),
      s?.skills.length ? h('p', { class: 'ln-bdg-skills' }, s.skills.map((k) => h('span', { class: 'ln-chip' }, k))) : null,
      got ? h('p', { class: 'ln-bdg-state' }, got.revoked ? got.revoked.reason ? t('learn.main.takenBackWhy', { date: got.revoked.at.slice(0, 10), reason: got.revoked.reason }) : t('learn.main.takenBack', { date: got.revoked.at.slice(0, 10) }) : got.check.ok ? t('learn.main.signedChecksOut', { date: s?.issuedOn ?? '' }) : got.check.why)
        : h('p', { class: 'ln-bdg-state' }, t('learn.main.youFinishedItClaimThe'))),
    h('div', { class: 'ln-bdg-acts' },
      got ? [
        h('a', { class: 'btn btn-sm', href: `badge.html?id=${encodeURIComponent(got.id)}`, target: '_blank', rel: 'noopener' }, icon('eye', 14), t('learn.main.checkPage')),
        h('button', { type: 'button', class: 'btn btn-sm', title: t('learn.main.forABadgeWalletThat'), onclick: () => fileOf(`${slug}.jwt`, got.jwt, 'application/jwt') }, icon('download', 14), t('learn.main.signedBadge')),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: t('learn.main.theCredentialInsideToRead'), onclick: () => fileOf(`${slug}.json`, JSON.stringify(got.credential, null, 2), 'application/json') }, t('learn.main.json')),
      ] : h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !isHosted(), title: isHosted() ? '' : t('learn.main.badgesAreSignedOnA'), onclick: (e) => claim(e.currentTarget) }, icon('seal', 14), t('learn.main.claimMyBadge'))));
}
function BadgesPage() {
  setCrumbs([]);
  if (isHosted() && badgeList === null) { badgeList = []; loadBadges(); }
  const earned = earnedCourses();
  const byCourse = new Map((badgeList ?? []).map((b) => [b.cartridgeId, b]));
  const going = myCourses().filter((c) => !earned.includes(c) && c.credential?.name);
  return h('div', { class: 'lx-wrap' }, tabs('badges'),
    h('p', { class: 'lx-note' }, t('learn.main.aBadgeSaysYouFinished')),
    badgeErr && h('p', { class: 'lx-note' }, icon('alert', 13), ` ${badgeErr}`),
    !isHosted() && h('p', { class: 'lx-note' }, icon('alert', 13), t('learn.main.thisIsALocalCopy')),
    earned.length ? h('div', { class: 'ln-bdgs' }, earned.map((c) => BadgeCard(c, byCourse.get(c.id)))) : h('p', { class: 'lx-note' }, t('learn.main.noBadgesYetFinishEvery')),
    going.length > 0 && h('section', { class: 'lx-panel' }, h('h3', {}, t('learn.main.onTheWay')),
      h('ul', { class: 'ln-going' }, going.map((c) => { const p = progress(c, enrolment(c.id)); return h('li', {}, h('a', { href: `#play/${c.id}` }, badgeName(c)), h('small', {}, ` ${t('learn.main.ofRequiredPartsDone', { done: p.done, of: p.of })}`)); }))));
}

function Settings() {
  setCrumbs([]);
  const s = settingsOf(doc, meId);
  const set = (patch) => { save(saveSettings(doc, meId, patch), t('learn.main.saved')); render(); };
  const group = (label, key, choices) => h('fieldset', { class: 'lx-panel' }, h('legend', { class: 'sr-only' }, label), h('h3', {}, label),
    h('div', { class: 'lx-row' }, choices.map(([v, l]) => h('label', { class: 'lx-chip' }, h('input', { type: 'radio', name: key, checked: s[key] === v, onchange: () => set({ [key]: v }) }), l))));
  return h('div', { class: 'lx-wrap' }, tabs('settings'),
    h('p', { class: 'lx-note' }, t('learn.main.theseFollowYouIntoEvery')),
    h('div', { class: 'lx-two' },
      h('div', { class: 'lx-stack' },
        group(t('learn.main.textSize'), 'textSize', [['m', t('learn.main.standard')], ['l', t('learn.main.large')], ['xl', t('learn.main.extraLarge')]]),
        group(t('learn.main.font'), 'font', [['standard', t('learn.main.standard')], ['readable', t('learn.main.moreSpaceBetweenLettersAnd')]])),
      h('div', { class: 'lx-stack' },
        group(t('learn.main.motion'), 'motion', [['full', t('learn.main.slidesMoveGently')], ['calm', t('learn.main.noMovement')]]),
        group(t('learn.main.captions'), 'captions', [[true, t('learn.main.captionsAndTranscriptsOpen')], [false, t('learn.main.closedUntilIOpenThem')]]))));
}

addEventListener('hashchange', render);
render();
