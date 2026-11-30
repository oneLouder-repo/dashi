import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { Block } from './cwBlock.js';
import { licenceById, subjectById, levelLabel, outline, factsOf, attribution } from '../learning/lyceum.js';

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
const frame = (...kids) => app.replaceChildren(h('div', { class: 'cw' }, h('header', { class: 'cw-top' }, Wordmark(20), h('span', { class: 'cw-top-label' }, 'Lyceum · open courseware')), ...kids));

const api = async (method, path, body) => {
  const res = await fetch(path, { method, headers: { 'x-toolbox': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? 'Something went wrong'), { status: res.status });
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
    h('div', {}, h('h2', {}, c.badge.name), h('small', {}, `A signed Open Badge, from ${c.org?.name ?? 'the organisation that shared it'}`)));
  if (!p) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return { card: h('section', { class: 'cw-badge' }, head,
      h('p', {}, `Finish the ${c.badge.parts} parts that count and you can claim this badge. Sign in to Dashi to keep your marks; reading needs no account.`),
      h('a', { class: 'btn btn-sm', href: `/login.html?next=${next}` }, 'Sign in to earn it')), mark: () => null };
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
    tally.textContent = `${n} of ${p.counted.length}`;
    bar.style.setProperty('--w', `${p.counted.length ? (n / p.counted.length) * 100 : 0}%`);
    const ready = n === p.counted.length;
    action.replaceChildren(badge
      ? h('a', { class: 'btn btn-sm btn-primary', href: `/badge.html?id=${encodeURIComponent(badge.id)}` }, icon('star', 14), 'See your badge')
      : h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !ready, onclick: claim }, icon('star', 14), 'Claim your badge'),
    badge || ready ? null : h('small', { class: 'cw-note' }, 'It opens when every part is marked done.'));
  };
  async function claim() {
    status.textContent = 'Signing your badge…';
    try { badge = await api('POST', `${base}/badge`); status.textContent = 'Your badge is signed. Download it for a wallet from its page.'; paint(); } catch (err) { status.textContent = err.message; }
  }
  const mark = (b) => {
    if (!counted.has(b.id)) return h('span', { class: 'lti-optional' }, 'Optional');
    const btn = h('button', { type: 'button', class: 'btn btn-sm lti-done', 'aria-pressed': String(done.has(b.id)) },
      h('span', { class: 'lti-done-box', 'aria-hidden': 'true' }, icon('check', 13)), 'Done');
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
    h('div', { class: 'lti-progress' }, h('span', {}, tally, ' parts done'), h('span', { class: 'lti-bar', 'aria-hidden': 'true' }, bar),
      h('small', {}, 'Mark each part when you’ve done it. Your marks are kept with your Dashi account.')),
    action, status) };
}

async function start() {
  let c;
  try {
    const res = await fetch(`/api/lyceum/carts/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'That cart isn’t on the shelf');
    c = await res.json();
  } catch (err) { return frame(h('section', { class: 'cw-card' }, h('h1', {}, 'This courseware isn’t here'), h('p', {}, `${err.message}. It may have been taken off the shelf.`))); }
  document.title = `${c.title} · open courseware`;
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
      c.competencies?.length ? h('p', { class: 'cw-meta' }, h('strong', {}, 'You’ll practise: '), c.competencies.join(', ')) : null),
    track?.card,
    h('nav', { class: 'cw-toc', 'aria-label': 'Weeks' }, weeks.map((w) => h('a', { href: `#w${w.week}` }, w.label))),
    weeks.map((w) => h('section', { class: 'cw-week', id: `w${w.week}` }, h('h2', {}, w.label), w.blocks.map((b) => Block(b, track?.mark(b) ?? null)))),
    h('footer', { class: 'cw-foot' },
      h('p', {}, attribution(c), ' ', lic ? h('a', { href: lic.url, rel: 'license noopener', target: '_blank' }, `About ${lic.label}`) : null),
      h('p', { class: 'cw-note' }, 'Read it, use it and adapt it under its licence. Organisations on Dashi can copy it into Teach from the Lyceum.')));
}
start();
