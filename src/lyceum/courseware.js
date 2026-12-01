import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { Block } from './cwBlock.js';
import { licenceById, subjectById, levelLabel, outline, factsOf, attribution } from '../learning/lyceum.js';
import { t } from '../i18n/index.js';

/**
 * Open courseware (the Lyceum, alpha 0.5): courseware.html?id=<cart> on any
 * Dashi address. No sign-in: a shared cart, read in full, week by week, with
 * its licence and credit. Quizzes show their questions and answers to check
 * yourself; nothing is recorded about the reader.
 *
 * Open badges (alpha 0.8, stage 6): when a cart was shared with its badge on, a reader signed in to
 * Dashi (from any organisation, or none) can mark the parts that count and claim a signed badge.
 * Readers who aren't signed in still read everything; only the marks need an account.
 */
const app = document.querySelector('#app');
const id = new URLSearchParams(location.search).get('id') ?? '';
const frame = (...kids) => app.replaceChildren(h('div', { class: 'cw' }, h('header', { class: 'cw-top' }, Wordmark(20), h('span', { class: 'cw-top-label' }, t('learn.courseware.lyceumOpenCourseware'))), ...kids));

const api = async (method, path, body) => {
  const res = await fetch(path, { method, headers: { 'x-toolbox': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? t('learn.main.somethingWentWrong')), { status: res.status });
  return out;
};

/** The badge card and the marks, for a cart with an open badge. → { card, mark(block) } */
async function badgeTrack(c) {
  const base = `/api/lyceum/carts/${encodeURIComponent(c.id)}`;
  let p = null;
  // Ask who's reading first, so a reader who isn't signed in doesn't trip a 401.
  const who = await fetch('/api/session').then((r) => r.json()).catch(() => null);
  if (who?.user) { try { p = await api('GET', `${base}/progress`); } catch (err) { p = err.status === 401 ? null : { error: err.message }; } }
  const head = h('div', { class: 'cw-badge-head' }, h('span', { class: 'cw-badge-ic', 'aria-hidden': 'true' }, icon('star', 18)),
    h('div', {}, h('h2', {}, c.badge.name), h('small', {}, c.org?.name ? t('learn.courseware.signedBadgeFrom', { org: c.org.name }) : t('learn.courseware.signedBadgeFromSharer'))));
  if (!p) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return { card: h('section', { class: 'cw-badge' }, head,
      h('p', {}, t('learn.courseware.finishThePartsThatCount', { parts: c.badge.parts })),
      h('a', { class: 'btn btn-sm', href: `/login.html?next=${next}` }, t('learn.courseware.signInToEarnIt'))), mark: () => null };
  }
  if (p.error) return { card: h('section', { class: 'cw-badge' }, head, h('p', {}, p.error)), mark: () => null };
  const done = new Set(p.done);
  const counted = new Set(p.counted);
  let badge = p.badge;
  const tally = h('b', {});
  const bar = h('i', {});
  const status = h('p', { class: 'lti-status', role: 'status' });
  const action = h('div', { class: 'cw-badge-action' });
  const paint = () => {
    const n = p.counted.filter((x) => done.has(x)).length;
    tally.textContent = t('learn.tpl.nOf', { n, of: p.counted.length });
    bar.style.setProperty('--w', `${p.counted.length ? (n / p.counted.length) * 100 : 0}%`);
    const ready = n === p.counted.length;
    action.replaceChildren(badge
      ? h('a', { class: 'btn btn-sm btn-primary', href: `/badge.html?id=${encodeURIComponent(badge.id)}` }, icon('star', 14), t('learn.courseware.seeYourBadge'))
      : h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !ready, onclick: claim }, icon('star', 14), t('learn.courseware.claimYourBadge')),
    badge || ready ? null : h('small', { class: 'cw-note' }, t('learn.courseware.itOpensWhenEveryPart')));
  };
  async function claim() {
    status.textContent = t('learn.courseware.signingYourBadge');
    try { badge = await api('POST', `${base}/badge`); status.textContent = t('learn.courseware.yourBadgeIsSignedDownload'); paint(); } catch (err) { status.textContent = err.message; }
  }
  const mark = (b) => {
    if (!counted.has(b.id)) return h('span', { class: 'lti-optional' }, t('learn.courseware.optional'));
    const btn = h('button', { type: 'button', class: 'btn btn-sm lti-done', 'aria-pressed': String(done.has(b.id)) },
      h('span', { class: 'lti-done-box', 'aria-hidden': 'true' }, icon('check', 13)), t('learn.linkPicker.done'));
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const r = await api('POST', `${base}/done`, { blockId: b.id, done: !done.has(b.id) });
        done.clear(); for (const x of r.done) done.add(x);
        btn.setAttribute('aria-pressed', String(done.has(b.id)));
        paint();
      } catch (err) { status.textContent = err.message; } finally { btn.disabled = false; }
    };
    return btn;
  };
  paint();
  return { mark, card: h('section', { class: 'cw-badge' }, head,
    h('div', { class: 'lti-progress' }, h('span', {}, tally, t('learn.courseware.partsDone')), h('span', { class: 'lti-bar', 'aria-hidden': 'true' }, bar),
      h('small', {}, t('learn.courseware.markEachPartWhenYouve'))),
    action, status) };
}

async function start() {
  let c;
  try {
    const res = await fetch(`/api/lyceum/carts/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? t('learn.main.thatCartIsntOnThe'));
    c = await res.json();
  } catch (err) { return frame(h('section', { class: 'cw-card' }, h('h1', {}, t('learn.courseware.thisCoursewareIsntHere')), h('p', {}, t('learn.courseware.itMayHaveBeenTaken', { message: err.message })))); }
  document.title = t('learn.tpl.openCourseware', { title: c.title });
  const lic = licenceById[c.licence];
  const weeks = outline(c.snapshot);
  const track = c.badge ? await badgeTrack(c) : null;
  frame(
    h('section', { class: 'cw-hero' },
      h('p', { class: 'cw-kicker' }, c.subjects.map((s) => subjectById[s]?.label).filter(Boolean).join(' · ')),
      h('h1', {}, c.title),
      c.subtitle && h('p', { class: 'cw-sub' }, c.subtitle),
      h('p', { class: 'cw-meta' }, `${c.org?.name ?? ''} · ${factsOf(c)} · ${levelLabel(c.level)}`),
      h('p', { class: 'cw-summary' }, c.summary),
      c.competencies?.length ? h('p', { class: 'cw-meta' }, h('strong', {}, t('learn.courseware.youllPractise')), c.competencies.join(', ')) : null),
    track?.card,
    h('nav', { class: 'cw-toc', 'aria-label': t('learn.main.weeks') }, weeks.map((w) => h('a', { href: `#w${w.week}` }, w.label))),
    weeks.map((w) => h('section', { class: 'cw-week', id: `w${w.week}` }, h('h2', {}, w.label), w.blocks.map((b) => Block(b, track?.mark(b) ?? null)))),
    h('footer', { class: 'cw-foot' },
      h('p', {}, attribution(c), ' ', lic ? h('a', { href: lic.url, rel: 'license noopener', target: '_blank' }, t('learn.courseware.about', { label: lic.label })) : null),
      h('p', { class: 'cw-note' }, t('learn.courseware.readItUseItAnd'))));
}
start();
