import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Wordmark } from '../ui/Wordmark.js';
import { Markdown } from '../ui/markdown.js';
import { blockType } from '../learning/cartridge.js';
import { licenceById, subjectById, levelLabel, outline, factsOf, attribution } from '../learning/lyceum.js';

/**
 * Open courseware (the Lyceum, alpha 0.5): courseware.html?id=<cart> on any
 * Dashi address. No sign-in: a shared cart, read in full, week by week, with
 * its licence and credit. Quizzes show their questions and answers to check
 * yourself; nothing is recorded about the reader.
 */
const app = document.querySelector('#app');
const id = new URLSearchParams(location.search).get('id') ?? '';
const frame = (...kids) => app.replaceChildren(h('div', { class: 'cw' }, h('header', { class: 'cw-top' }, Wordmark(20), h('span', { class: 'cw-top-label' }, 'Lyceum · open courseware')), ...kids));

function Block(b) {
  const t = blockType(b.type);
  const parts = [];
  if (b.body) parts.push(Markdown(b.body));
  for (const s of b.settings?.sections ?? []) {
    if (s.kind === 'text' && s.text) parts.push(Markdown(s.text));
    else if (s.kind === 'image' && s.src) parts.push(h('img', { class: 'cw-img', src: s.src, alt: s.alt ?? '', loading: 'lazy' }));
    else if (s.kind === 'image' && s.alt) parts.push(h('p', { class: 'cw-note' }, `(A picture in the original: ${s.alt})`));
  }
  for (const q of b.settings?.questions ?? []) {
    parts.push(h('details', { class: 'cw-q' }, h('summary', {}, q.q),
      h('ol', { type: 'a' }, (q.options ?? []).map((o, i) => h('li', { class: i === q.answer ? 'is-answer' : '' }, o, i === q.answer ? h('span', { class: 'cw-tick' }, ' ✓ the answer') : null)))));
  }
  for (const c of b.settings?.cards ?? []) parts.push(h('details', { class: 'cw-q' }, h('summary', {}, c.front), h('p', {}, c.back)));
  if (b.needs) parts.push(h('p', { class: 'cw-note' }, 'This part used media from the sharing organisation’s own Dashi, which stays with them.'));
  return h('section', { class: 'cw-block' },
    h('header', {}, h('span', { class: 'cw-btype', 'aria-hidden': 'true' }, icon(t.icon, 15)), h('div', {}, h('h4', {}, b.title), h('small', {}, `${t.label}${b.minutes ? ` · about ${b.minutes} min` : ''}`))),
    parts.length ? h('div', { class: 'cw-body' }, parts) : h('p', { class: 'cw-note' }, t.blurb));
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
  frame(
    h('section', { class: 'cw-hero' },
      h('p', { class: 'cw-kicker' }, c.subjects.map((s) => subjectById[s]?.label).filter(Boolean).join(' · ')),
      h('h1', {}, c.title),
      c.subtitle && h('p', { class: 'cw-sub' }, c.subtitle),
      h('p', { class: 'cw-meta' }, `${c.org?.name ?? ''} · ${factsOf(c)} · ${levelLabel(c.level)}`),
      h('p', { class: 'cw-summary' }, c.summary),
      c.competencies?.length ? h('p', { class: 'cw-meta' }, h('strong', {}, 'You’ll practise: '), c.competencies.join(', ')) : null),
    h('nav', { class: 'cw-toc', 'aria-label': 'Weeks' }, weeks.map((w) => h('a', { href: `#w${w.week}` }, w.label))),
    weeks.map((w) => h('section', { class: 'cw-week', id: `w${w.week}` }, h('h2', {}, w.label), w.blocks.map(Block))),
    h('footer', { class: 'cw-foot' },
      h('p', {}, attribution(c), ' ', lic ? h('a', { href: lic.url, rel: 'license noopener', target: '_blank' }, `About ${lic.label}`) : null),
      h('p', { class: 'cw-note' }, 'Read it, use it and adapt it under its licence. Organisations on Dashi can copy it into Teach from the Lyceum.')));
}
start();
