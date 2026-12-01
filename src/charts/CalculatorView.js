import { h } from '../ui/dom.js';
import { measureIndex } from '../platform/strategy.js';
import { calculatorRates } from '../platform/dashboards.js';
import { monthLabel } from '../strategy/dates.js';
import { t, locale } from '../i18n/index.js';

/**
 * An impact calculator: a slider for a gift, and what that gift means in
 * the org's own outcomes, worked out from its program data. Used in the
 * Workbench preview and on public sites.
 */
const dollars = (v) => `$${Math.round(v).toLocaleString(locale())}`;
const count = (n) => n.toLocaleString(locale(), { maximumFractionDigits: n < 10 ? 1 : 0 });

export function CalculatorView(calc, docs, { amount } = {}) {
  const rates = calculatorRates(calc, measureIndex(docs.strategy), docs.data).filter((r) => r.costOfOne);
  const amounts = (calc.amounts ?? []).filter((a) => a > 0).sort((a, b) => a - b);
  const max = Math.max(100, ...amounts.map((a) => a * 2));
  const step = max > 2000 ? 25 : 5;
  let gift = amount ?? amounts[1] ?? amounts[0] ?? 50;
  const result = h('div', { class: 'calc-result', 'aria-live': 'polite' });
  const slider = h('input', { type: 'range', class: 'range range-primary calc-range', min: step, max, step, value: gift, 'aria-label': t('dashboards.auto.calculatorView.giftAmountInDollars'),
    oninput: (e) => set(+e.target.value) });
  const money = h('input', { type: 'number', class: 'input calc-money', min: 1, step: 1, value: gift, 'aria-label': t('dashboards.auto.calculatorView.giftAmountInDollars'), name: `${calc.id}-amount`,
    onchange: (e) => set(Math.max(1, +e.target.value || 1)) });
  const presets = h('div', { class: 'calc-presets', role: 'group', 'aria-label': t('dashboards.auto.calculatorView.suggestedAmounts') },
    amounts.map((a) => h('button', { type: 'button', class: 'btn btn-sm', 'data-amount': a, onclick: () => set(a) }, dollars(a))));

  function set(v) {
    gift = v;
    slider.value = Math.min(max, v);
    if (+money.value !== v) money.value = v;
    for (const b of presets.children) b.classList.toggle('btn-primary', +b.dataset.amount === v);
    const [first, ...rest] = rates;
    const line = (r) => {
      const n = gift / r.costOfOne;
      return n >= 1 ? [h('strong', {}, count(n)), ` ${r.label}`] : [t('dashboards.auto.calculatorView.aShareOfTheCost', { label: r.label, dollars: dollars(r.costOfOne) })];
    };
    result.replaceChildren(
      !first ? h('p', { class: 'muted' }, t('dashboards.auto.calculatorView.addAnOutcomeWithProgram'))
        : h('p', { class: 'calc-sentence' }, `${t('dashboards.auto.calculatorView.aGiftOfMeans', { dollars: dollars(gift) })} `, ...line(first), rest.length ? '' : '.'),
      rest.length ? h('ul', { class: 'calc-more' }, rest.map((r, i) => h('li', {}, `${t('dashboards.auto.calculatorView.or')} `, ...line(r), i === rest.length - 1 ? '.' : ''))) : '');
  }
  set(gift);

  const latest = rates.map((r) => docs.data.series[r.measureId]?.points.at(-1)?.date).filter(Boolean).sort().at(-1);
  return h('section', { class: 'calculator', 'aria-label': calc.title },
    h('header', {}, h('h2', {}, calc.title), calc.intro && h('p', {}, calc.intro)),
    h('div', { class: 'calc-controls' },
      h('label', { class: 'calc-amount' }, h('span', {}, '$'), money),
      slider),
    presets,
    result,
    rates.length > 0 && h('p', { class: 'calc-basis' },
      `${t('dashboards.auto.calculatorView.workedOutFrom')} `, rates.map((r, i) => [i ? '; ' : '', t('dashboards.auto.calculatorView.aYearAndAYear', { dollars: dollars(r.budget), toLocaleString: Math.round(r.perYear).toLocaleString(locale()), toLowerCase: r.measure.name.toLowerCase() })]),
      latest ? t('dashboards.auto.calculatorView.withProgramDataTo', { monthLabel: monthLabel(latest) }) : '.'));
}
