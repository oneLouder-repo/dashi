/**
 * Reading what a cable carries in full (d, 2026-11-27: "a way to fully view
 * the answers"): every finding with its score, the things it names and the
 * trail that got it there, or every row with its type and checks. Used by the
 * Scope's Read button and the Teleprinter's tear-off, both in a tray.
 *
 *   Readout(signal, { typeLabel })  → element, with a search box and Copy as text
 *   readoutText(signal)             → the same, as plain text
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { trailOf } from './rack.js';
import { t } from '../i18n/index.js';

/** One entry per line of the readout: { score, text, names, trail, type }. */
export function readoutLines(signal, { typeLabel = (tt) => tt } = {}) {
  if (!signal) return [];
  if (signal.kind === 'findings') return signal.findings.map((f) => ({ score: f.score, text: f.text, names: (f.rows ?? []).map((r) => r.name), trail: f.trail ?? [] }));
  return signal.rows.map((r) => ({ score: r._w?.score ?? null, text: r.name, type: r.type ? typeLabel(r.type, 1) : null, names: [], trail: trailOf(r) }));
}

export function readoutText(signal, opts) {
  return readoutLines(signal, opts).map((l, i) => [
    `${i + 1}. ${l.score != null ? `[${l.score.toFixed(2)}] ` : ''}${l.text}${l.type ? ` (${l.type})` : ''}`,
    l.names.length > 1 ? `   ${t('rhizome.auto.readout.about', { join: l.names.join(', ') })}` : null,
    ...l.trail.map((tt) => `   ${stepWord(tt)}: ${tt.text}`),
  ].filter(Boolean).join('\n')).join('\n\n');
}

export function Readout(signal, { typeLabel, toast = null } = {}) {
  const lines = readoutLines(signal, { typeLabel });
  let q = '';
  const list = h('ol', { class: 'rk-readout-list' });
  const count = h('span', { class: 'muted small' });
  const draw = () => {
    const shown = lines.filter((l) => !q || `${l.text} ${l.names.join(' ')} ${l.type ?? ''}`.toLowerCase().includes(q));
    count.textContent = t('rhizome.auto.readout.of', { length: shown.length, length2: lines.length, x: signal?.kind === 'findings' ? 'findings' : 'rows' });
    list.replaceChildren(...(shown.length ? shown.map((l) => h('li', {},
      h('div', { class: 'rk-readout-head' }, l.score != null && h('b', { class: 'rk-readout-score' }, l.score.toFixed(2)), h('p', {}, l.text), l.type && h('small', { class: 'muted' }, l.type)),
      l.names.length > 1 && h('p', { class: 'rk-readout-names' }, h('span', { class: 'muted' }, t('rhizome.outputView.about')), l.names.join(', ')),
      l.trail.length > 0 && h('ul', { class: 'rk-readout-trail' }, l.trail.map((tt) => h('li', { class: tt.kind === 'weigh' || tt.kind === 'cite' || tt.kind === 'meaning' ? 'weigh' : tt.ok ? 'ok' : 'no' }, h('span', {}, stepWord(tt)), tt.text))))) : [h('p', { class: 'empty' }, lines.length ? t('rhizome.labView.nothingMatches') : t('rhizome.readout.nothingIsFlowingIn'))]));
  };
  draw();
  return h('div', { class: 'rk-readout' },
    h('div', { class: 'rk-readout-tools' },
      h('label', { class: 'input input-sm rk-readout-find' }, icon('search', 14), h('input', { type: 'search', placeholder: t('rhizome.readout.findInTheReadout'), oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } })),
      count,
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: async () => { try { await navigator.clipboard.writeText(readoutText(signal, { typeLabel })); toast?.(t('rhizome.readout.copiedAsText')); } catch { toast?.(t('rhizome.readout.thisBrowserWouldntCopyIt')); } } }, icon('copy', 14), t('rhizome.outputView.copyAsText'))),
    list);
}

/** The word for one step of a trail: a filter passed or failed, a weighing, a citation, a meaning match. */
export function stepWord(tt) {
  if (tt.kind === 'weigh') return t('rhizome.auto.readout.weighed');
  if (tt.kind === 'cite') return tt.ok ? t('rhizome.auto.readout.cites') : t('rhizome.auto.readout.uncited');
  if (tt.kind === 'meaning') return t('rhizome.visualiser.meaning');
  return tt.ok ? t('rhizome.auto.readout.passed') : t('rhizome.auto.readout.failed');
}
