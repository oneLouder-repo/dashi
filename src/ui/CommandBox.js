import { h } from './dom.js';
import { icon } from './icons.js';
import { answer, examplesFor } from '../platform/intents.js';
import { t, locale } from '../i18n/index.js';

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
const fmt = (n) => (n == null ? '–' : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)}k` : Number(n).toLocaleString(locale(), { maximumFractionDigits: 1 }));

function Row(it) {
  return h('li', { class: it.late ? 'late' : '' },
    h('a', { class: 'cb-row', href: it.href ?? '#', ...(it.run ? { 'data-run': it.run } : {}) },
      h('span', { class: 'cb-ico', 'aria-hidden': 'true' }, icon(it.icon ?? 'link', 15)),
      h('span', { class: 'cb-text' }, h('strong', {}, it.label), it.sub ? h('small', {}, it.sub) : null)));
}

/** A thing and its ties, drawn as a ring around it. Each dot is a link. */
function Ego(card) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 600, H = 270, cx = W / 2, cy = H / 2, r = 100;
  const el = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); n.append(...kids); return n; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cb-ego', role: 'group', 'aria-label': `${card.center.label} and ${card.ring.length} ties` });
  const n = card.ring.length;
  card.ring.forEach((it, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * r * 1.55, y = cy + Math.sin(a) * r;
    svg.append(el('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'cb-ego-tie' }));
    const right = Math.cos(a) >= -0.01;
    const label = it.label.length > 18 ? `${it.label.slice(0, 17)}…` : it.label;
    const t = el('text', { x: x + (right ? 8 : -8), y: y + 4, 'text-anchor': Math.abs(Math.cos(a)) < 0.2 ? 'middle' : right ? 'start' : 'end', class: 'cb-ego-label' }, label);
    if (Math.abs(Math.cos(a)) < 0.2) t.setAttribute('y', String(y + (Math.sin(a) < 0 ? -9 : 16)));
    const link = el('a', { href: it.href }, el('title', {}, `${it.label} · ${it.sub}`), el('circle', { cx: x, cy: y, r: 5, class: 'cb-ego-dot' }), t);
    svg.append(link);
  });
  svg.append(el('a', { href: card.center.href }, el('circle', { cx, cy, r: 9, class: 'cb-ego-hub' }), el('text', { x: cx, y: cy + 26, 'text-anchor': 'middle', class: 'cb-ego-name' }, card.center.label)));
  return svg;
}

/** One answer card, drawn from plain data (see src/platform/intents.js). */
export function AnswerCard(card) {
  const head = h('div', { class: 'cb-card-head' }, h('h3', {}, card.title), card.more ? h('a', { href: card.more.href }, card.more.label) : card.href ? h('a', { href: card.href }, t('tools.auto.commandBox.open')) : null);
  let body;
  switch (card.type) {
    case 'list': body = h('ul', { class: `cb-list${card.action ? ' cb-actions' : ''}` }, card.items.map(Row)); break;
    case 'stats': body = h('div', { class: 'cb-stats' }, card.stats.map((s) => h('div', {}, h('b', {}, fmt(s.n)), h('span', {}, s.label)))); break;
    case 'measures': body = h('ul', { class: 'cb-measures' }, card.items.map((m) => h('li', {},
      h('a', { class: 'cb-row', href: m.href }, h('span', { class: 'cb-text' }, h('strong', {}, m.label), h('small', {}, [m.sub, m.date ? t('tools.auto.commandBox.asOf', { slice: m.date.slice(0, 7) }) : t('tools.auto.commandBox.noDataYet')].filter(Boolean).join(' · '))),
        h('span', { class: 'cb-val' }, h('b', {}, m.value == null ? '–' : `${fmt(m.value)}${m.unit === '%' ? '%' : ''}`),
          m.ofTarget != null ? h('span', { class: 'cb-meter', role: 'img', 'aria-label': t('tools.auto.commandBox.ofTarget', { ofTarget: m.ofTarget }) }, h('span', { style: `width:${Math.min(100, m.ofTarget)}%` })) : null,
          h('small', {}, [m.ofTarget != null ? t('tools.auto.commandBox.ofTarget', { ofTarget: m.ofTarget }) : null, m.change != null ? t('tools.auto.commandBox.onAYearAgo', { x: m.change > 0 ? '+' : '', change: m.change }) : null].filter(Boolean).join(' · ')))))));
      break;
    case 'path': body = h('ol', { class: 'cb-path' }, card.steps.map((st, i) => h('li', {},
      i ? h('span', { class: 'cb-path-rel', 'aria-hidden': st.rel ? null : 'true' }, st.rel || '·') : null,
      h('a', { class: 'cb-path-step', href: st.href }, icon(st.icon ?? 'link', 14), h('span', {}, h('strong', {}, st.label), h('small', {}, st.sub)))))); break;
    case 'ego': body = Ego(card); break;
    case 'table': body = h('div', { class: 'cb-table-wrap' }, h('table', { class: 'cb-table' },
      h('thead', {}, h('tr', {}, card.cols.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, card.rows.map((r) => h('tr', {}, r.cells.map((v, i) => h('td', { class: typeof v === 'number' ? 'num' : '' }, i === 0 && r.href ? h('a', { href: r.href }, String(v)) : String(v))))))));
      break;
    case 'node': body = card.node; break;
    default: body = [h('p', { class: `cb-say${card.tone === 'error' ? ' cb-error' : ''}` }, card.text), card.code ? h('code', { class: 'cb-code' }, card.code) : null];
  }
  return h('section', { class: `cb-card cb-is-${card.type}${card.wide ? ' cb-wide' : ''}` }, head, body, card.note ? h('p', { class: 'cb-note' }, card.note) : null);
}

export function CommandBox({ ctx, empty = () => null, orgId = 'org', extra = [], examples = [], placeholder = t('tools.auto.commandBox.askDashiOrTypeA') }) {
  const KEY = `dashi.cmd.${orgId}`;
  const recall = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]').slice(0, 5); } catch { return []; } };
  const remember = (q) => { try { localStorage.setItem(KEY, JSON.stringify([q, ...recall().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 5))); } catch { /* private window: no recents */ } };

  const input = h('input', { type: 'text', class: 'cb-input', placeholder, 'aria-label': t('tools.auto.commandBox.askDashiAQuestionOr'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go', 'aria-describedby': 'cb-hint' });
  const clear = h('button', { type: 'button', class: 'cb-clear', 'aria-label': t('tools.auto.commandBox.clear'), hidden: true, onclick: () => { input.value = ''; show(); input.focus(); } }, icon('close', 15));
  const status = h('p', { class: 'cb-status', 'aria-live': 'polite' });
  const chips = h('div', { class: 'cb-chips' });
  const out = h('div', { class: 'cb-out' });
  const wrap = h('section', { class: 'cb', 'aria-label': t('tools.auto.commandBox.askDashi') },
    h('div', { class: 'cb-field' }, h('span', { class: 'cb-lead', 'aria-hidden': 'true' }, icon('search', 18)), input, clear, h('kbd', { class: 'cb-kbd', 'aria-hidden': 'true' }, '/')),
    h('p', { class: 'cb-hint sr-only', id: 'cb-hint' }, t('tools.auto.commandBox.answersShowBelowAsYou')),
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
    input.classList.toggle('is-cmd', q.startsWith('>'));
    if (!q) { last = ''; status.textContent = ''; out.replaceChildren(...[empty()].flat().filter(Boolean)); wrap.classList.remove('answering'); drawChips(); return; }
    c ??= await ctx();
    const a = answer(q, c, { extra });
    last = q;
    wrap.classList.add('answering');
    const label = a.intent?.label ?? t('tools.auto.commandBox.search');
    status.replaceChildren(h('span', { class: 'cb-intent' }, icon(a.intent?.icon ?? 'search', 13), label), a.cards.length ? '' : ` ${t('tools.auto.commandBox.nothingToShow')}`);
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
  out.addEventListener('click', (e) => {
    const a = /** @type {any} */ (e.target).closest?.('a[href]');
    if (!a) return;
    // A row that is a command (a Lab patch) runs here instead of leaving the page; Ctrl/⌘-click still opens it.
    if (a.dataset.run && !e.metaKey && !e.ctrlKey) { e.preventDefault(); input.value = a.dataset.run; show(true); input.focus(); return; }
    if (last) remember(last);
  });
  document.addEventListener('keydown', (e) => {
    const t = /** @type {any} */ (e.target);
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !t.closest?.('input, textarea, select, [contenteditable="true"]')) { e.preventDefault(); input.focus(); }
  });
  show();
  return wrap;
}
