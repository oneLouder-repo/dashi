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

/**
 * Mobilize stage 5 pages: the academic stream (academic.js).
 *
 *   #academic        every call: open ones by deadline, then the rest
 *   #call/<id>       one call: dates, the abstract with its word count, CRediT authorship, and what stands
 *                    between it and sending it
 *
 * ctx is main.js's stage 2 context, plus { sourceTitle, staffName } for the abstract starter.
 */

const whenChip = (w) => h('span', { class: `mb-chip mb-when mb-when-${w.tone ?? 'none'}`, title: w.days == null ? null : `${w.days} days` }, icon('clock', 12), w.label);
const statusChip = (c) => h('span', { class: `mb-chip mb-call-${c.status}` }, callStatusById[c.status].label);
const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast(`${what} copied`), () => toast('Couldn’t copy'));

/* ================================================================ the list */

export function AcademicPage(ctx) {
  const { open, closed, missed } = callsInOrder(ctx.doc, ctx.today);
  const addBtn = ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => editCall(ctx, null) }, icon('plus', 13), 'New call');
  const all = [...open, ...closed];
  if (!all.length) return ctx.page('academic', EmptyState({ icon: 'graduation', title: 'No calls yet', text: 'A call is a place to send the work: a conference, a journal issue, a book, a symposium or a grant. Each one has a deadline, a word limit, an abstract and named authors. Its deadline shows as a yellow sign on Plan’s roadmap.', actions: [addBtn] }));
  const next = open.find((r) => r.when.tone && r.when.tone !== 'late');
  const sent = closed.filter((r) => ['submitted', 'accepted', 'presented'].includes(r.call.status));
  return ctx.page('academic',
    h('section', { class: 'mb-tiles' },
      tile(String(open.length), 'Open calls', 'Watching or drafting'),
      tile(next ? next.when.label : '–', 'Next deadline', next ? next.call.title : 'Nothing coming up'),
      tile(String(sent.length), 'Sent', `${closed.filter((r) => ['accepted', 'presented'].includes(r.call.status)).length} accepted or out`),
      tile(String(missed.length), 'Deadline passed', missed.length ? 'Still open here: send, or close it' : 'None missed', missed.length > 0)),
    h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('div', {}, h('h3', {}, 'Open calls'), h('p', { class: 'mb-note' }, 'Soonest first. Academic work runs on other people’s calendars, so the deadline leads.')), addBtn),
      open.length ? h('ul', { class: 'mb-calls' }, open.map((r) => CallRow(ctx, r))) : h('p', { class: 'mb-note' }, 'Nothing open. Add a call when one comes up.')),
    closed.length > 0 && h('section', { class: 'mb-panel' },
      h('header', { class: 'mb-panel-head' }, h('h3', {}, 'Sent and closed')),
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
      h('a', { href: `#call/${c.id}`, class: 'mb-call-title' }, icon(kind.icon, 14), c.title || 'Untitled call'),
      h('p', { class: 'mb-note' }, [kind.label, c.host, c.place, c.eventStart && `on ${ctx.when(c.eventStart)}`].filter(Boolean).join(' · ')),
      h('div', { class: 'mb-row mb-tight' },
        statusChip(c),
        c.limit && h('span', { class: `mb-chip ${chk.words > c.limit ? 'mb-over' : ''}` }, `${chk.words}/${c.limit} words`),
        h('span', { class: 'mb-chip' }, ctx.n(c.authors.length, 'author')),
        held.length > 0 && h('span', { class: 'mb-chip mb-share-held', title: SHARES.held.about }, icon('shield', 12), 'Held knowledge'))),
    callStatusById[c.status].open && h('span', { class: 'mb-meter', title: `${chk.done} of ${chk.checks.length} checks` }, chk.checks.map((x) => h('i', { class: x.ok ? 'on' : '' })), h('small', {}, `${chk.done}/${chk.checks.length}`)));
}

/* ================================================================ one call */

export function CallPage(ctx, id) {
  const c = ctx.doc.calls?.[id];
  if (!c) return ctx.page('academic', EmptyState({ icon: 'graduation', title: 'This call isn’t here', text: 'It may have been removed.', actions: [h('a', { class: 'btn btn-sm', href: '#academic' }, 'All calls')] }));
  const put = (patch, note) => { ctx.doc.calls[c.id] = migrateCall({ ...c, ...patch }); ctx.save(note); };
  const kind = callKindById[c.kind];
  const w = countdown(c.deadline, ctx.today);
  const chk = submissionCheck(ctx.doc, c);
  const { objects, held } = callObjects(ctx.doc, c);
  const cs = creditStatement(c);
  const starterCtx = { sourceTitle: ctx.sourceTitle, staffName: ctx.staffName };

  // The abstract, with a live word count against the limit.
  const box = ctx.area(c.abstract, 9, { class: 'textarea textarea-sm w-full mb-abstract', readOnly: !ctx.canEdit, 'aria-label': 'Abstract' });
  const count = h('span', { class: 'mb-words', 'aria-live': 'polite' });
  const recount = () => { const n = wordCount(box.value); count.textContent = c.limit ? `${n} of ${c.limit} words` : `${n} words`; count.classList.toggle('over', !!c.limit && n > c.limit); };
  box.addEventListener('input', recount);
  recount();

  const status = ctx.pick(CALL_STATUS, c.status, { class: 'select select-xs', 'aria-label': 'Status', disabled: !ctx.canEdit, onchange: (e) => setStatus(ctx, c, e.target.value) });
  return ctx.page('academic',
    h('header', { class: 'mb-obj-head' },
      h('div', {},
        h('p', { class: 'mb-note' }, h('a', { href: '#academic' }, 'Academic stream'), ` · ${kind.label}`),
        h('h2', { class: 'mb-obj-title' }, c.title || 'Untitled call'),
        h('div', { class: 'mb-row mb-tight' }, whenChip(w), status, c.url && h('a', { class: 'btn btn-xs btn-ghost', href: c.url, target: '_blank', rel: 'noopener' }, icon('link', 12), 'The call'))),
      ctx.canEdit && h('div', { class: 'mb-row' },
        h('button', { class: 'btn btn-xs', onclick: () => editCall(ctx, c) }, icon('pencil', 12), 'Edit details'),
        chk.ready && callStatusById[c.status].open && h('button', { class: 'btn btn-xs btn-primary', onclick: () => setStatus(ctx, c, 'submitted') }, icon('check', 12), 'Mark as sent'))),
    h('div', { class: 'mb-call-grid' },
      h('div', { class: 'mb-stack' },
        ctx.Panel('Abstract', count,
          box,
          h('div', { class: 'mb-row' },
            ctx.canEdit && objects.length > 0 && h('button', { class: 'btn btn-xs', onclick: async () => {
              const fresh = abstractStarter(ctx.doc, c, starterCtx);
              if (box.value.trim() && !(await uiConfirm('Replace the abstract with a fresh start from the knowledge?', { ok: 'Replace' }))) return;
              box.value = fresh; recount();
            } }, icon('lightbulb', 12), 'Start from the knowledge'),
            h('button', { class: 'btn btn-xs btn-ghost', onclick: () => copy(box.value, 'Abstract') }, icon('copy', 12), 'Copy'),
            h('span', { class: 'spacer' }),
            ctx.canEdit && h('button', { class: 'btn btn-xs btn-primary', onclick: () => put({ abstract: box.value, status: c.status === 'watching' && box.value.trim() ? 'drafting' : c.status }, 'Abstract saved') }, 'Save abstract')),
          c.format && h('p', { class: 'mb-note' }, icon('info', 12), ` Format: ${c.format}`)),
        Authors(ctx, c, put, held.length > 0),
        ctx.Panel('Author line and CRediT statement', 'Paste into the submission form',
          cs.line ? h('div', { class: 'mb-credit' },
            h('p', {}, h('strong', {}, cs.line)),
            cs.affiliations.length > 0 && h('p', { class: 'mb-note' }, cs.affiliations.join('; ')),
            cs.corresponding && h('p', { class: 'mb-note' }, `* Corresponding author: ${cs.corresponding}`),
            h('p', {}, h('em', {}, 'Author contributions (CRediT): '), cs.statement),
            h('div', { class: 'mb-row' }, h('button', { class: 'btn btn-xs btn-ghost', onclick: () => copy(`${cs.line}\n\nAuthor contributions (CRediT): ${cs.statement}`, 'Statement') }, icon('copy', 12), 'Copy'))) : h('p', { class: 'mb-note' }, 'Add authors and it writes itself.'))),
      h('div', { class: 'mb-stack' },
        h('section', { class: `mb-panel ${chk.ready ? 'mb-ready' : ''}` },
          h('header', { class: 'mb-panel-head' }, h('h3', {}, 'Ready to send?'), h('span', { class: 'mb-meter' }, chk.checks.map((x) => h('i', { class: x.ok ? 'on' : '' })), h('small', {}, `${chk.done}/${chk.checks.length}`))),
          h('ul', { class: 'mb-checks' }, chk.checks.map((x) => h('li', { class: x.ok ? 'ok' : '' }, icon(x.ok ? 'check' : 'alert', 14), h('div', {}, x.label, !x.ok && x.hint && h('p', { class: 'mb-note' }, x.hint)))))),
        ctx.Panel('Dates', null,
          h('dl', { class: 'mb-dl' },
            dateRow(ctx, 'Closes', c.deadline, w),
            dateRow(ctx, 'Decision', c.decision),
            dateRow(ctx, kind.id === 'journal' || kind.id === 'book' ? 'Published' : 'Takes place', c.eventStart),
            c.place && h('div', {}, h('dt', {}, 'Where'), h('dd', {}, c.place)),
            c.host && h('div', {}, h('dt', {}, 'Run by'), h('dd', {}, c.host))),
          h('p', { class: 'mb-note' }, icon('mapTrifold', 12), ' The deadline shows as a yellow sign on Plan’s roadmap.')),
        ctx.Panel('Knowledge it draws on', null,
          objects.length ? h('ul', { class: 'mb-plain' }, objects.map((o) => h('li', {},
            h('a', { href: `#object/${o.id}` }, o.title),
            h('span', { class: 'mb-note' }, ` · ${stageById[o.stage].label}`),
            (o.consent.share === 'held' || o.consent.ocap) && h('span', { class: 'mb-chip mb-share-held' }, icon('shield', 12), o.consent.signedOff ? 'Holders signed off' : 'Needs the holders’ sign-off')))) : h('p', { class: 'mb-note' }, 'None linked yet.'),
          held.length > 0 && h('p', { class: 'mb-note' }, 'Knowledge held by a community is authored on its holders’ terms: they choose how they are named, and nothing goes out before they sign off.')),
        c.note && ctx.Panel('Notes', null, h('p', {}, c.note)))));
}

function dateRow(ctx, label, date, w = null) {
  return h('div', {}, h('dt', {}, label), h('dd', {}, date ? ctx.when(date) : h('span', { class: 'mb-note' }, 'Not set'), w?.days != null && h('span', { class: 'mb-note' }, ` · ${w.label.toLowerCase()}`)));
}

/** Authors in order, each with what they did (CRediT), the corresponding author, and the knowledge holders. */
function Authors(ctx, c, put, heldHere) {
  const set = (authors, note) => put({ authors }, note);
  const move = (i, d) => { const a = [...c.authors]; [a[i], a[i + d]] = [a[i + d], a[i]]; set(a, 'Order changed'); };
  const patch = (i, p, note) => set(c.authors.map((a, k) => (k === i ? { ...a, ...p } : p.corresponding ? { ...a, corresponding: false } : a)), note);
  return ctx.Panel('Authors', 'In order, each with what they did (CRediT)',
    c.authors.length ? h('ol', { class: 'mb-authors' }, c.authors.map((a, i) => h('li', { class: 'mb-author' },
      h('div', { class: 'mb-author-head' },
        h('span', { class: 'mb-author-n' }, String(i + 1)),
        h('div', {}, h('strong', {}, a.name || 'Unnamed'), a.corresponding && ' *', a.holder && h('span', { class: 'mb-chip mb-share-held' }, icon('shield', 11), 'Knowledge holder'),
          a.affiliation && h('p', { class: 'mb-note' }, a.affiliation)),
        ctx.canEdit && h('div', { class: 'mb-row mb-tight' },
          i > 0 && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': `Move ${a.name} up`, onclick: () => move(i, -1) }, icon('chevronUp', 12)),
          i < c.authors.length - 1 && h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': `Move ${a.name} down`, onclick: () => move(i, 1) }, icon('chevronDown', 12)),
          h('button', { class: 'btn btn-ghost btn-xs btn-square', 'aria-label': `Edit ${a.name}`, onclick: () => editAuthor(ctx, c, a, put, heldHere) }, icon('pencil', 12)))),
      h('div', { class: 'mb-roles', role: 'group', 'aria-label': `What ${a.name} did` }, CREDIT.map((r) => {
        const on = a.roles.includes(r.id);
        if (!ctx.canEdit && !on) return null;
        return h('button', { type: 'button', class: `mb-role${on ? ' on' : ''}`, 'aria-pressed': String(on), disabled: !ctx.canEdit,
          onclick: () => patch(i, { roles: on ? a.roles.filter((x) => x !== r.id) : [...a.roles, r.id] }) }, r.label);
      })),
      ctx.canEdit && !a.corresponding && h('button', { class: 'btn btn-ghost btn-xs mb-corr', onclick: () => patch(i, { corresponding: true }, `${a.name} corresponds`) }, 'Make corresponding author')))) : h('p', { class: 'mb-note' }, 'No authors yet.'),
    ctx.canEdit && h('div', { class: 'mb-row' }, h('button', { class: 'btn btn-xs', onclick: () => editAuthor(ctx, c, null, put, heldHere) }, icon('plus', 12), 'Add an author')));
}

function editAuthor(ctx, c, a, put, heldHere) {
  const x = a ?? migrateAuthor({ id: mid('au') });
  ctx.form([
    ['staffId', 'Someone on the team', ctx.pick([{ id: '', label: 'Someone outside the team' }, ...ctx.staffOptions().slice(1)], x.staffId ?? '')],
    ['name', 'Name, as it should appear', ctx.text(x.name, { placeholder: 'Leave empty to use the team member’s name' })],
    ['affiliation', 'Affiliation', ctx.text(x.affiliation, { placeholder: ctx.org.name })],
    ['holder', 'A holder of the knowledge this draws on', h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: x.holder }), heldHere ? 'Holders choose how they are named: a person, a nation, a community, or a collective name.' : null],
    ['corresponding', 'Corresponding author', h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: x.corresponding })],
  ], (v) => {
    const name = v('name') || ctx.staffName(v('staffId'));
    if (!name) { toast('Name the author'); return false; }
    const next = migrateAuthor({ ...x, name, staffId: v('staffId') || null, affiliation: v('affiliation'), holder: v('holder'), corresponding: v('corresponding') });
    const others = c.authors.filter((y) => y.id !== x.id).map((y) => (next.corresponding ? { ...y, corresponding: false } : y));
    const authors = a ? c.authors.map((y) => (y.id === x.id ? next : others.find((o) => o.id === y.id))) : [...others, next];
    put({ authors }, a ? 'Saved' : 'Author added');
  }, { title: a ? 'Edit author' : 'Add an author', sub: 'Pick their roles on the call’s page' });
  if (a && ctx.canEdit) {
    const drop = h('button', { class: 'btn btn-xs btn-ghost mb-danger', onclick: () => { /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog[open]'))?.close(); put({ authors: c.authors.filter((y) => y.id !== x.id) }, 'Removed'); } }, icon('trash', 13), 'Remove this author');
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
      let ob = addUptake(o, { kind: 'citation', text: `Accepted: ${c.title}${c.host ? ` (${c.host})` : ''}.` });
      if (!ob.outputs.some((x) => x.callId === c.id)) ob = { ...ob, outputs: [...ob.outputs, { id: mid('o'), kind, title: c.title, status: 'drafting', audienceIds: [], note: 'From the academic stream', due: c.eventStart ?? null, callId: c.id }] };
      ctx.doc.objects[o.id] = ob;
    }
    ctx.save('Accepted. Logged on the knowledge, with the talk or paper planned as an output');
    return;
  }
  ctx.save(`Now ${callStatusById[status].label.toLowerCase()}`);
}

function editCall(ctx, c) {
  const x = c ?? migrateCall({ id: mid('call') });
  const objs = h('div', { class: 'mb-picks' }, Object.values(ctx.doc.objects).filter((o) => o.stage !== 'retired').map((o) => h('label', { class: 'mb-pick' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', value: o.id, checked: x.objectIds.includes(o.id) }), o.title,
    (o.consent.share === 'held' || o.consent.ocap) && h('span', { class: 'mb-note' }, ' · held by its holders'))));
  const drawer = ctx.form([
    ['title', 'The call', ctx.text(x.title, { placeholder: 'A conference, a special issue, a book…' })],
    ['kind', 'Kind', ctx.pick(CALL_KINDS, x.kind)],
    ['host', 'Run by', ctx.text(x.host, { placeholder: 'The society, journal or press' })],
    ['url', 'Link to the call', ctx.text(x.url, { type: 'url', placeholder: 'https://' })],
    ['deadline', 'Closes', ctx.text(x.deadline, { type: 'date' }), 'Shows as a yellow sign on Plan’s roadmap.'],
    ['decision', 'Decision expected', ctx.text(x.decision, { type: 'date' })],
    ['eventStart', 'Takes place or is published', ctx.text(x.eventStart, { type: 'date' })],
    ['place', 'Where', ctx.text(x.place, { placeholder: 'A city, or online' })],
    ['limit', 'Word limit for the abstract', ctx.text(x.limit ?? '', { type: 'number', min: '1' })],
    ['format', 'Format', ctx.text(x.format, { placeholder: '20-minute paper, poster, 6,000-word chapter…' })],
    ['note', 'Notes', ctx.area(x.note, 2)],
    [null, 'Draws on these knowledge objects', objs],
  ], (v) => {
    if (!v('title')) { toast('Name the call'); return false; }
    if (v('url') && !/^https:\/\/\S+$/.test(v('url'))) { toast('The link should start with https://'); return false; }
    ctx.doc.calls ??= {};
    ctx.doc.calls[x.id] = migrateCall({ ...x, title: v('title'), kind: v('kind'), host: v('host'), url: v('url'), deadline: v('deadline') || null, decision: v('decision') || null, eventStart: v('eventStart') || null,
      place: v('place'), limit: v('limit') || null, format: v('format'), note: v('note'), objectIds: [...objs.querySelectorAll('input:checked')].map((i) => /** @type {HTMLInputElement} */ (i).value) });
    ctx.save(c ? 'Saved' : 'Call added');
    if (!c) location.hash = `#call/${x.id}`;
  }, { title: c ? 'Edit call' : 'New call', sub: 'Where the work could go, and when it closes', wide: true });
  if (c && ctx.canEdit) {
    const drop = h('button', { class: 'btn btn-xs btn-ghost mb-danger', onclick: () => { delete ctx.doc.calls[x.id]; drawer.close(); location.hash = '#academic'; ctx.save('Removed'); } }, icon('trash', 13), 'Remove this call');
    document.querySelector('dialog .mb-form')?.append(drop);
  }
}
