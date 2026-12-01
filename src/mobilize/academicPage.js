import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { EmptyState } from '../ui/EmptyState.js';
import { uiConfirm } from '../ui/dialog.js';
import { SHARES, stageById, addUptake, mid } from './model.js';
import {
  CALL_KINDS, callKindById, CALL_STATUS, callStatusById, CREDIT, migrateCall, migrateAuthor,
  wordCount, countdown, callsInOrder, callObjects, abstractStarter, submissionCheck, creditStatement,
} from './academic.js';
import { t } from '../i18n/index.js';

/**
 * Mobilize stage 5 pages: the academic stream (academic.js).
 *
 *   #academic        every call: open ones by deadline, then the rest
 *   #call/<id>       one call: dates, the abstract with its word count, CRediT authorship, and what stands
 *                    between it and sending it
 *
 * ctx is main.js's stage 2 context, plus { sourceTitle, staffName } for the abstract starter.
 */

const whenChip = (w) => h('span', { class: `mb-chip mb-when mb-when-${w.tone ?? 'none'}`, title: w.days == null ? null : t('mobilize.auto.academicPage.days', { days: w.days }) }, icon('clock', 12), w.label);
const statusChip = (c) => h('span', { class: `mb-chip mb-call-${c.status}` }, callStatusById[c.status].label);
const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast(t('mobilize.auto.academicPage.copied', { what })), () => toast(t('mobilize.academicPage.couldntCopy')));

/* ================================================================ the list */

export function AcademicPage(ctx) {
  const { open, closed, missed } = callsInOrder(ctx.doc, ctx.today);
  const addBtn = ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => editCall(ctx, null) }, icon('plus', 13), t('mobilize.academicPage.newCall'));
  const all = [...open, ...closed];
  if (!all.length) return ctx.page('academic', EmptyState({ icon: 'graduation', title: t('mobilize.academicPage.noCallsYet'), text: t('mobilize.academicPage.aCallIsAPlace'), actions: [addBtn] }));
  const next = open.find((r) => r.when.tone && r.when.tone !== 'late');
  const sent = closed.filter((r) => ['submitted', 'accepted', 'presented'].includes(r.call.status));
  return ctx.page('academic',
    h('section', { class: 'mb-tiles' },
      tile(String(open.length), t('mobilize.academicPage.openCalls'), t('mobilize.auto.academicPage.watchingOrDrafting')),
      tile(next ? next.when.label : '–', t('mobilize.auto.academicPage.nextDeadline'), next ? next.call.title : t('mobilize.auto.academicPage.nothingComingUp')),
      tile(String(sent.length), t('mobilize.auto.academicPage.sent'), t('mobilize.auto.academicPage.acceptedOrOut', { length: closed.filter((r) => ['accepted', 'presented'].includes(r.call.status)).length })),
      tile(String(missed.length), t('mobilize.auto.academicPage.deadlinePassed'), missed.length ? t('mobilize.auto.academicPage.stillOpenHereSendOr') : t('mobilize.auto.academicPage.noneMissed'), missed.length > 0)),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, t('mobilize.academicPage.openCalls')), h('p', { class: 'mb-note' }, t('mobilize.academicPage.soonestFirstAcademicWorkRuns'))), addBtn),
      open.length ? h('ul', { class: 'mb-calls' }, open.map((r) => CallRow(ctx, r))) : h('p', { class: 'mb-note' }, t('mobilize.academicPage.nothingOpenAddACall'))),
    closed.length > 0 && h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('h3', {}, t('mobilize.academicPage.sentAndClosed'))),
      h('ul', { class: 'mb-calls' }, closed.map((r) => CallRow(ctx, r)))));
}

function tile(value, label, sub, warn = false) {
  return h('div', { class: `mb-tile ${warn ? 'warn' : ''}` }, h('span', { class: 'mb-tile-n' }, value), h('strong', {}, label), sub && h('span', { class: 'mb-note' }, sub));
}

function CallRow(ctx, { call: c, when: w }) {
  const chk = submissionCheck(ctx.doc, c);
  const kind = callKindById[c.kind];
  const { held } = callObjects(ctx.doc, c);
  return h('li', { class: 'mb-call' },
    h('div', { class: 'mb-call-when' }, whenChip(w), c.deadline && h('small', { class: 'mb-note' }, ctx.when(c.deadline))),
    h('div', { class: 'mb-call-main' },
      h('a', { href: `#call/${c.id}`, class: 'mb-call-title' }, icon(kind.icon, 14), c.title || t('mobilize.academicPage.untitledCall')),
      h('p', { class: 'mb-note' }, [kind.label, c.host, c.place, c.eventStart && t('mobilize.auto.academicPage.on', { when: ctx.when(c.eventStart) })].filter(Boolean).join(' · ')),
      h('div', { class: 'mb-row mb-tight' },
        statusChip(c),
        c.limit && h('span', { class: `mb-chip ${chk.words > c.limit ? 'mb-over' : ''}` }, t('mobilize.academicPage.words', { words: chk.words, limit: c.limit })),
        h('span', { class: 'mb-chip' }, ctx.n(c.authors.length, 'author')),
        held.length > 0 && h('span', { class: 'mb-chip mb-share-held', title: SHARES.held.about }, icon('shield', 12), t('mobilize.academicPage.heldKnowledge')))),
    callStatusById[c.status].open && h('span', { class: 'mb-meter', title: t('mobilize.academicPage.ofChecks', { done: chk.done, n: chk.checks.length }) }, chk.checks.map((x) => h('i', { class: x.ok ? 'on' : '' })), h('small', {}, `${chk.done}/${chk.checks.length}`)));
}

/* ================================================================ one call */

export function CallPage(ctx, id) {
  const c = ctx.doc.calls?.[id];
  if (!c) return ctx.page('academic', EmptyState({ icon: 'graduation', title: t('mobilize.academicPage.thisCallIsntHere'), text: t('mobilize.academicPage.itMayHaveBeenRemoved'), actions: [h('a', { class: 'btn btn-sm', href: '#academic' }, t('mobilize.academicPage.allCalls'))] }));
  const put = (patch, note) => { ctx.doc.calls[c.id] = migrateCall({ ...c, ...patch }); ctx.save(note); };
  const kind = callKindById[c.kind];
  const w = countdown(c.deadline, ctx.today);
  const chk = submissionCheck(ctx.doc, c);
  const { objects, held } = callObjects(ctx.doc, c);
  const cs = creditStatement(c);
  const starterCtx = { sourceTitle: ctx.sourceTitle, staffName: ctx.staffName };

  // The abstract, with a live word count against the limit.
  const box = ctx.area(c.abstract, 9, { class: 'textarea textarea-sm w-full mb-abstract', readOnly: !ctx.canEdit, 'aria-label': t('mobilize.auto.academicPage.abstract') });
  const count = h('span', { class: 'mb-words', 'aria-live': 'polite' });
  const recount = () => { const n = wordCount(box.value); count.textContent = c.limit ? t('mobilize.auto.academicPage.ofWords', { x: n, limit: c.limit }) : t('mobilize.auto.academicPage.words', { x: n }); count.classList.toggle('over', !!c.limit && n > c.limit); };
  box.addEventListener('input', recount);
  recount();

  const status = ctx.pick(CALL_STATUS, c.status, { class: 'select select-xs', 'aria-label': t('mobilize.auto.academicPage.status'), disabled: !ctx.canEdit, onchange: (e) => setStatus(ctx, c, e.target.value) });
  return ctx.page('academic',
    h('header', { class: 'mb-obj-head' },
      h('div', {},
        h('p', { class: 'mb-note' }, h('a', { href: '#academic' }, t('mobilize.academicPage.academicStream')), ` · ${kind.label}`),
        h('h2', { class: 'mb-obj-title' }, c.title || t('mobilize.academicPage.untitledCall')),
        h('div', { class: 'mb-row mb-tight' }, whenChip(w), status, c.url && h('a', { class: 'btn btn-xs btn-ghost', href: c.url, target: '_blank', rel: 'noopener' }, icon('link', 12), t('mobilize.academicPage.theCall')))),
      ctx.canEdit && h('div', { class: 'mb-row' },
        h('button', { class: 'btn btn-xs', onclick: () => editCall(ctx, c) }, icon('pencil', 12), t('mobilize.academicPage.editDetails')),
        chk.ready && callStatusById[c.status].open && h('button', { class: 'btn btn-xs btn-primary', onclick: () => setStatus(ctx, c, 'submitted') }, icon('check', 12), t('mobilize.academicPage.markAsSent')))),
    h('div', { class: 'mb-call-grid' },
      h('div', { class: 'mb-stack' },
        ctx.Panel(t('mobilize.auto.academicPage.abstract'), count,
          box,
          h('div', { class: 'mb-row' },
            ctx.canEdit && objects.length > 0 && h('button', { class: 'btn btn-xs', onclick: async () => {
              const fresh = abstractStarter(ctx.doc, c, starterCtx);
              if (box.value.trim() && !(await uiConfirm(t('mobilize.academicPage.replaceTheAbstractWithA'), { ok: t('mobilize.academicPage.replace') }))) return;
              box.value = fresh; recount();
            } }, icon('lightbulb', 12), t('mobilize.academicPage.startFromTheKnowledge')),
            h('button', { class: 'btn btn-xs btn-ghost', onclick: () => copy(box.value, t('mobilize.auto.academicPage.abstract')) }, icon('copy', 12), t('mobilize.academicPage.copy')),
            h('span', { class: 'spacer' }),
            ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => put({ abstract: box.value, status: c.status === 'watching' && box.value.trim() ? 'drafting' : c.status }, 'Abstract saved') }, t('mobilize.academicPage.saveAbstract'))),
          c.format && h('p', { class: 'mb-note' }, icon('info', 12), ` ${t('mobilize.academicPage.format', { format: c.format })}`)),
        Authors(ctx, c, put, held.length > 0),
        ctx.Panel(t('mobilize.auto.academicPage.authorLineAndCreditStatement'), t('mobilize.auto.academicPage.pasteIntoTheSubmissionForm'),
          cs.line ? h('div', { class: 'mb-credit' },
            h('p', {}, h('strong', {}, cs.line)),
            cs.affiliations.length > 0 && h('p', { class: 'mb-note' }, cs.affiliations.join('; ')),
            cs.corresponding && h('p', { class: 'mb-note' }, t('mobilize.academicPage.correspondingAuthor', { corresponding: cs.corresponding })),
            h('p', {}, h('em', {}, t('mobilize.academicPage.authorContributionsCredit')), cs.statement),
            h('div', { class: 'mb-row' }, h('button', { class: 'btn btn-xs btn-ghost', onclick: () => copy(t('mobilize.auto.academicPage.authorContributionsCredit', { line: cs.line, statement: cs.statement }), t('mobilize.auto.academicPage.statement')) }, icon('copy', 12), t('mobilize.academicPage.copy')))) : h('p', { class: 'mb-note' }, t('mobilize.academicPage.addAuthorsAndItWrites')))),
      h('div', { class: 'mb-stack' },
        h('section', { class: `mb-panel ${chk.ready ? 'mb-ready' : ''}` },
          h('header', { class: 'mb-panel-head' }, h('h3', {}, t('mobilize.academicPage.readyToSend')), h('span', { class: 'mb-meter' }, chk.checks.map((x) => h('i', { class: x.ok ? 'on' : '' })), h('small', {}, `${chk.done}/${chk.checks.length}`))),
          h('ul', { class: 'mb-checks' }, chk.checks.map((x) => h('li', { class: x.ok ? 'ok' : '' }, icon(x.ok ? 'check' : 'alert', 14), h('div', {}, x.label, !x.ok && x.hint && h('p', { class: 'mb-note' }, x.hint)))))),
        ctx.Panel(t('mobilize.auto.academicPage.dates'), null,
          h('dl', { class: 'mb-dl' },
            dateRow(ctx, t('mobilize.auto.academicPage.closes'), c.deadline, w),
            dateRow(ctx, t('mobilize.model.decision'), c.decision),
            dateRow(ctx, kind.id === 'journal' || kind.id === 'book' ? t('mobilize.auto.academicPage.published') : t('mobilize.auto.academicPage.takesPlace'), c.eventStart),
            c.place && h('div', {}, h('dt', {}, t('mobilize.academicPage.where')), h('dd', {}, c.place)),
            c.host && h('div', {}, h('dt', {}, t('mobilize.academicPage.runBy')), h('dd', {}, c.host))),
          h('p', { class: 'mb-note' }, icon('mapTrifold', 12), t('mobilize.academicPage.theDeadlineShowsAsA'))),
        ctx.Panel(t('mobilize.auto.academicPage.knowledgeItDrawsOn'), null,
          objects.length ? h('ul', { class: 'mb-plain' }, objects.map((o) => h('li', {},
            h('a', { href: `#object/${o.id}` }, o.title),
            h('span', { class: 'mb-note' }, ` · ${stageById[o.stage].label}`),
            (o.consent.share === 'held' || o.consent.ocap) && h('span', { class: 'mb-chip mb-share-held' }, icon('shield', 12), o.consent.signedOff ? t('mobilize.academicPage.holdersSignedOff') : t('mobilize.academicPage.needsTheHoldersSignOff'))))) : h('p', { class: 'mb-note' }, t('mobilize.academicPage.noneLinkedYet')),
          held.length > 0 && h('p', { class: 'mb-note' }, t('mobilize.academicPage.knowledgeHeldByACommunity'))),
        c.note && ctx.Panel(t('mobilize.auto.academicPage.notes'), null, h('p', {}, c.note)))));
}

function dateRow(ctx, label, date, w = null) {
  return h('div', {}, h('dt', {}, label), h('dd', {}, date ? ctx.when(date) : h('span', { class: 'mb-note' }, t('mobilize.academicPage.notSet')), w?.days != null && h('span', { class: 'mb-note' }, ` · ${w.label.toLowerCase()}`)));
}

/** Authors in order, each with what they did (CRediT), the corresponding author, and the knowledge holders. */
function Authors(ctx, c, put, heldHere) {
  const set = (authors, note) => put({ authors }, note);
  const move = (i, d) => { const a = [...c.authors]; [a[i], a[i + d]] = [a[i + d], a[i]]; set(a, t('mobilize.auto.academicPage.orderChanged')); };
  const patch = (i, p, note) => set(c.authors.map((a, k) => (k === i ? { ...a, ...p } : p.corresponding ? { ...a, corresponding: false } : a)), note);
  return ctx.Panel(t('mobilize.auto.academicPage.authors'), t('mobilize.auto.academicPage.inOrderEachWithWhat'),
    c.authors.length ? h('ol', { class: 'mb-authors' }, c.authors.map((a, i) => h('li', { class: 'mb-author' },
      h('div', { class: 'mb-author-head' },
        h('span', { class: 'mb-author-n' }, String(i + 1)),
        h('div', {}, h('strong', {}, a.name || t('mobilize.academicPage.unnamed')), a.corresponding && ' *', a.holder && h('span', { class: 'mb-chip mb-share-held' }, icon('shield', 11), t('mobilize.academicPage.knowledgeHolder')),
          a.affiliation && h('p', { class: 'mb-note' }, a.affiliation)),
        ctx.canEdit && h('div', { class: 'mb-row mb-tight' },
          i > 0 && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.academicPage.moveUp', { name: a.name }), onclick: () => move(i, -1) }, icon('chevronUp', 12)),
          i < c.authors.length - 1 && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.academicPage.moveDown', { name: a.name }), onclick: () => move(i, 1) }, icon('chevronDown', 12)),
          h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('mobilize.academicPage.edit', { name: a.name }), onclick: () => editAuthor(ctx, c, a, put, heldHere) }, icon('pencil', 12)))),
      h('div', { class: 'mb-roles', role: 'group', 'aria-label': t('mobilize.academicPage.whatDid', { name: a.name }) }, CREDIT.map((r) => {
        const on = a.roles.includes(r.id);
        if (!ctx.canEdit && !on) return null;
        return h('button', { type: 'button', class: `mb-role${on ? ' on' : ''}`, 'aria-pressed': String(on), disabled: !ctx.canEdit,
          onclick: () => patch(i, { roles: on ? a.roles.filter((x) => x !== r.id) : [...a.roles, r.id] }) }, r.label);
      })),
      ctx.canEdit && !a.corresponding && h('button', { class: 'btn btn-ghost btn-xs mb-corr', onclick: () => patch(i, { corresponding: true }, t('mobilize.auto.academicPage.corresponds', { name: a.name })) }, t('mobilize.academicPage.makeCorrespondingAuthor'))))) : h('p', { class: 'mb-note' }, t('mobilize.academicPage.noAuthorsYet')),
    ctx.canEdit && h('div', { class: 'mb-row' }, h('button', { class: 'btn btn-xs', onclick: () => editAuthor(ctx, c, null, put, heldHere) }, icon('plus', 12), t('mobilize.academicPage.addAnAuthor'))));
}

function editAuthor(ctx, c, a, put, heldHere) {
  const x = a ?? migrateAuthor({ id: mid('au') });
  ctx.form([
    ['staffId', t('mobilize.auto.academicPage.someoneOnTheTeam'), ctx.pick([{ id: '', label: t('mobilize.academicPage.someoneOutsideTheTeam') }, ...ctx.staffOptions().slice(1)], x.staffId ?? '')],
    ['name', t('mobilize.auto.academicPage.nameAsItShouldAppear'), ctx.text(x.name, { placeholder: t('mobilize.academicPage.leaveEmptyToUseThe') })],
    ['affiliation', t('mobilize.auto.academicPage.affiliation'), ctx.text(x.affiliation, { placeholder: ctx.org.name })],
    ['holder', t('mobilize.auto.academicPage.aHolderOfTheKnowledge'), h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: x.holder }), heldHere ? t('mobilize.auto.academicPage.holdersChooseHowTheyAre') : null],
    ['corresponding', t('mobilize.auto.academicPage.correspondingAuthor'), h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: x.corresponding })],
  ], (v) => {
    const name = v('name') || ctx.staffName(v('staffId'));
    if (!name) { toast(t('mobilize.academicPage.nameTheAuthor')); return false; }
    const next = migrateAuthor({ ...x, name, staffId: v('staffId') || null, affiliation: v('affiliation'), holder: v('holder'), corresponding: v('corresponding') });
    const others = c.authors.filter((y) => y.id !== x.id).map((y) => (next.corresponding ? { ...y, corresponding: false } : y));
    const authors = a ? c.authors.map((y) => (y.id === x.id ? next : others.find((o) => o.id === y.id))) : [...others, next];
    put({ authors }, a ? 'Saved' : 'Author added');
  }, { title: a ? t('mobilize.academicPage.editAuthor') : t('mobilize.academicPage.addAnAuthor'), sub: t('mobilize.academicPage.pickTheirRolesOnThe') });
  if (a && ctx.canEdit) {
    const drop = h('button', { class: 'btn btn-xs btn-ghost mb-danger', onclick: () => { /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog[open]'))?.close(); put({ authors: c.authors.filter((y) => y.id !== x.id) }, 'Removed'); } }, icon('trash', 13), t('mobilize.academicPage.removeThisAuthor'));
    document.querySelector('dialog .mb-form')?.append(drop);
  }
}

/**
 * A new status. Accepted counts as something coming back (a pickup, in the
 * object's listening), and offers the talk or paper as a planned output.
 */
function setStatus(ctx, c, status) {
  const next = { ...c, status, submittedAt: status === 'submitted' ? c.submittedAt ?? ctx.today : c.submittedAt ?? null };
  ctx.doc.calls[c.id] = migrateCall(next);
  if (status === 'accepted' && c.status !== 'accepted') {
    const kind = c.kind === 'conference' || c.kind === 'symposium' ? 'talk' : 'paper';
    for (const o of callObjects(ctx.doc, c).objects) {
      let ob = addUptake(o, { kind: 'citation', text: t('mobilize.auto.academicPage.accepted', { title: c.title, x: c.host ? ` (${c.host})` : '' }) });
      if (!ob.outputs.some((x) => x.callId === c.id)) ob = { ...ob, outputs: [...ob.outputs, { id: mid('o'), kind, title: c.title, status: 'drafting', audienceIds: [], note: t('mobilize.academicPage.fromTheAcademicStream'), due: c.eventStart ?? null, callId: c.id }] };
      ctx.doc.objects[o.id] = ob;
    }
    ctx.save(t('mobilize.auto.academicPage.acceptedLoggedOnTheKnowledge'));
    return;
  }
  ctx.save(t('mobilize.auto.academicPage.now', { toLowerCase: callStatusById[status].label.toLowerCase() }));
}

function editCall(ctx, c) {
  const x = c ?? migrateCall({ id: mid('call') });
  const objs = h('div', { class: 'mb-picks' }, Object.values(ctx.doc.objects).filter((o) => o.stage !== 'retired').map((o) => h('label', { class: 'mb-pick' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', value: o.id, checked: x.objectIds.includes(o.id) }), o.title,
    (o.consent.share === 'held' || o.consent.ocap) && h('span', { class: 'mb-note' }, t('mobilize.academicPage.heldByItsHolders')))));
  const drawer = ctx.form([
    ['title', t('mobilize.academicPage.theCall'), ctx.text(x.title, { placeholder: t('mobilize.academicPage.aConferenceASpecialIssue') })],
    ['kind', t('mobilize.auto.academicPage.kind'), ctx.pick(CALL_KINDS, x.kind)],
    ['host', t('mobilize.academicPage.runBy'), ctx.text(x.host, { placeholder: t('mobilize.academicPage.theSocietyJournalOrPress') })],
    ['url', t('mobilize.auto.academicPage.linkToTheCall'), ctx.text(x.url, { type: 'url', placeholder: 'https://' })],
    ['deadline', t('mobilize.auto.academicPage.closes'), ctx.text(x.deadline, { type: 'date' }), t('mobilize.auto.academicPage.showsAsAYellowSign')],
    ['decision', t('mobilize.auto.academicPage.decisionExpected'), ctx.text(x.decision, { type: 'date' })],
    ['eventStart', t('mobilize.auto.academicPage.takesPlaceOrIsPublished'), ctx.text(x.eventStart, { type: 'date' })],
    ['place', t('mobilize.academicPage.where'), ctx.text(x.place, { placeholder: t('mobilize.academicPage.aCityOrOnline') })],
    ['limit', t('mobilize.auto.academicPage.wordLimitForTheAbstract'), ctx.text(x.limit ?? '', { type: 'number', min: '1' })],
    ['format', t('mobilize.auto.academicPage.format'), ctx.text(x.format, { placeholder: t('mobilize.academicPage.n20MinutePaperPoster6') })],
    ['note', t('mobilize.auto.academicPage.notes'), ctx.area(x.note, 2)],
    [null, t('mobilize.auto.academicPage.drawsOnTheseKnowledgeObjects'), objs],
  ], (v) => {
    if (!v('title')) { toast(t('mobilize.academicPage.nameTheCall')); return false; }
    if (v('url') && !/^https:\/\/\S+$/.test(v('url'))) { toast(t('mobilize.academicPage.theLinkShouldStartWith')); return false; }
    ctx.doc.calls ??= {};
    ctx.doc.calls[x.id] = migrateCall({ ...x, title: v('title'), kind: v('kind'), host: v('host'), url: v('url'), deadline: v('deadline') || null, decision: v('decision') || null, eventStart: v('eventStart') || null,
      place: v('place'), limit: v('limit') || null, format: v('format'), note: v('note'), objectIds: [...objs.querySelectorAll('input:checked')].map((i) => /** @type {HTMLInputElement} */ (i).value) });
    ctx.save(c ? t('mobilize.auto.academicPage.saved') : t('mobilize.auto.academicPage.callAdded'));
    if (!c) location.hash = `#call/${x.id}`;
  }, { title: c ? t('mobilize.academicPage.editCall') : t('mobilize.academicPage.newCall'), sub: t('mobilize.academicPage.whereTheWorkCouldGo'), wide: true });
  if (c && ctx.canEdit) {
    const drop = h('button', { class: 'btn btn-xs btn-ghost mb-danger', onclick: () => { delete ctx.doc.calls[x.id]; drawer.close(); location.hash = '#academic'; ctx.save(t('mobilize.auto.academicPage.removed')); } }, icon('trash', 13), t('mobilize.academicPage.removeThisCall'));
    document.querySelector('dialog .mb-form')?.append(drop);
  }
}
