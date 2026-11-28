import { h } from './dom.js';
import { icon } from './icons.js';
import { answer, examplesFor } from '../platform/intents.js';

/**
 * The Home command box. Ask in plain words ("what needs me", "who funds
 * us", "how are we doing on reach"), or type a name to find it. Answers
 * show under the box as cards; with nothing typed, the box shows its empty
 * state (on Home, What needs you).
 *
 *   CommandBox({ ctx: () => Promise<ctx>, empty: () => Node, orgId, extra, examples })
 *
 * Keys: Enter answers now (and again opens the first link), ↓ and ↑ move
 * through the answer's links, Esc clears. "/" focuses the box from anywhere
 * on the page. The last few questions are kept in this browser only.
 */
const fmt = (n) => (n == null ? '–' : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)}k` : Number(n).toLocaleString('en-CA', { maximumFractionDigits: 1 }));

function Row(it) {
  return h('li', { class: it.late ? 'late' : '' },
    h('a', { class: 'cb-row', href: it.href ?? '#', ...(it.run ? { 'data-run': it.run } : {}) },
      h('span', { class: 'cb-ico', 'aria-hidden': 'true' }, icon(it.icon ?? 'link', 15)),
      h('span', { class: 'cb-text' }, h('strong', {}, it.label), it.sub ? h('small', {}, it.sub) : null)));
}

/** One answer card, drawn from plain data (see src/platform/intents.js). */
export function AnswerCard(card) {
  const head = h('div', { class: 'cb-card-head' }, h('h3', {}, card.title), card.more ? h('a', { href: card.more.href }, card.more.label) : card.href ? h('a', { href: card.href }, 'Open →') : null);
  let body;
  switch (card.type) {
    case 'list': body = h('ul', { class: `cb-list${card.action ? ' cb-actions' : ''}` }, card.items.map(Row)); break;
    case 'stats': body = h('div', { class: 'cb-stats' }, card.stats.map((s) => h('div', {}, h('b', {}, fmt(s.n)), h('span', {}, s.label)))); break;
    case 'measures': body = h('ul', { class: 'cb-measures' }, card.items.map((m) => h('li', {},
      h('a', { class: 'cb-row', href: m.href }, h('span', { class: 'cb-text' }, h('strong', {}, m.label), h('small', {}, [m.sub, m.date ? `as of ${m.date.slice(0, 7)}` : 'no data yet'].filter(Boolean).join(' · '))),
        h('span', { class: 'cb-val' }, h('b', {}, m.value == null ? '–' : `${fmt(m.value)}${m.unit === '%' ? '%' : ''}`),
          m.ofTarget != null ? h('span', { class: 'cb-meter', role: 'img', 'aria-label': `${m.ofTarget}% of target` }, h('span', { style: `width:${Math.min(100, m.ofTarget)}%` })) : null,
          h('small', {}, [m.ofTarget != null ? `${m.ofTarget}% of target` : null, m.change != null ? `${m.change > 0 ? '+' : ''}${m.change}% on a year ago` : null].filter(Boolean).join(' · ')))))));
      break;
    case 'node': body = card.node; break;
    default: body = h('p', { class: 'cb-say' }, card.text);
  }
  return h('section', { class: `cb-card cb-is-${card.type}${card.wide ? ' cb-wide' : ''}` }, head, body, card.note ? h('p', { class: 'cb-note' }, card.note) : null);
}

export function CommandBox({ ctx, empty = () => null, orgId = 'org', extra = [], examples = [], placeholder = 'Ask Dashi, or type a name' }) {
  const KEY = `dashi.cmd.${orgId}`;
  const recall = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]').slice(0, 5); } catch { return []; } };
  const remember = (q) => { try { localStorage.setItem(KEY, JSON.stringify([q, ...recall().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 5))); } catch { /* private window: no recents */ } };

  const input = h('input', { type: 'text', class: 'cb-input', placeholder, 'aria-label': 'Ask Dashi a question, or type a name to find it', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go', 'aria-describedby': 'cb-hint' });
  const clear = h('button', { type: 'button', class: 'cb-clear', 'aria-label': 'Clear', hidden: true, onclick: () => { input.value = ''; show(); input.focus(); } }, icon('close', 15));
  const status = h('p', { class: 'cb-status', 'aria-live': 'polite' });
  const chips = h('div', { class: 'cb-chips' });
  const out = h('div', { class: 'cb-out' });
  const wrap = h('section', { class: 'cb', 'aria-label': 'Ask Dashi' },
    h('div', { class: 'cb-field' }, h('span', { class: 'cb-lead', 'aria-hidden': 'true' }, icon('search', 18)), input, clear, h('kbd', { class: 'cb-kbd', 'aria-hidden': 'true' }, '/')),
    h('p', { class: 'cb-hint sr-only', id: 'cb-hint' }, 'Answers show below as you type. Press Enter to open the first one, arrow keys to move through them, Escape to clear.'),
    chips, status, out);

  let c = null;
  let last = '';
  /** @type {any} */
  let timer = 0;
  const has = (id) => !c || (c.plugins ?? []).some((p) => (typeof p === 'string' ? p : p.id) === id);
  function drawChips() {
    const rec = recall();
    const ex = examplesFor(has, examples).filter((e) => !rec.some((r) => r.toLowerCase() === e.q.toLowerCase())).slice(0, 6 - Math.min(rec.length, 3));
    const chip = (q, recent) => h('button', { type: 'button', class: `cb-chip${recent ? ' recent' : ''}`, onclick: () => { input.value = q; show(true); input.focus(); } }, recent ? icon('clock', 13) : null, q);
    chips.replaceChildren(...rec.slice(0, 3).map((q) => chip(q, true)), ...ex.map((e) => chip(e.q, false)));
  }
  async function show(commit = false) {
    const q = input.value.trim();
    clear.hidden = !q;
    if (!q) { last = ''; status.textContent = ''; out.replaceChildren(...[empty()].flat().filter(Boolean)); wrap.classList.remove('answering'); drawChips(); return; }
    c ??= await ctx();
    const a = answer(q, c, { extra });
    last = q;
    wrap.classList.add('answering');
    const label = a.intent?.label ?? 'Search';
    status.replaceChildren(h('span', { class: 'cb-intent' }, icon(a.intent?.icon ?? 'search', 13), label), a.cards.length ? '' : ' · nothing to show');
    out.replaceChildren(h('div', { class: 'cb-cards' }, a.cards.map(AnswerCard)));
    if (commit) { remember(q); drawChips(); }
  }
  const links = () => [...out.querySelectorAll('a[href]')];
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => show(false), 180); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      if (q === last && links()[0]) { remember(q); links()[0].click(); return; }
      clearTimeout(timer); show(true);
    } else if (e.key === 'ArrowDown') { const l = links(); if (l.length) { e.preventDefault(); l[0].focus(); } }
    else if (e.key === 'Escape') { input.value = ''; show(); }
  });
  out.addEventListener('keydown', (e) => {
    const l = links();
    const i = l.indexOf(/** @type {any} */ (document.activeElement));
    if (i < 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); l[Math.min(l.length - 1, i + 1)].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (i === 0 ? input : l[i - 1]).focus(); }
    else if (e.key === 'Escape') { input.focus(); }
  });
  out.addEventListener('click', (e) => { if (last && /** @type {any} */ (e.target).closest?.('a[href]')) remember(last); });
  document.addEventListener('keydown', (e) => {
    const t = /** @type {any} */ (e.target);
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !t.closest?.('input, textarea, select, [contenteditable="true"]')) { e.preventDefault(); input.focus(); }
  });
  show();
  return wrap;
}
