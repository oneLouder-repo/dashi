import { h } from '../ui/dom.js';
import { frameworkOf, QUADRANTS } from '../platform/studio.js';

/**
 * The four corners of a plan's analysis with their counts, laid out as on
 * the board, each opening its list (SOAR's R opens Results).
 */
export function SoarMini(doc, planId, cards, results = 0, className = 'soar-mini') {
  const fw = frameworkOf(doc, planId);
  const toResults = (q) => q.id === 'r' && fw.results;
  return h('div', { class: className, title: fw.name }, QUADRANTS.map(({ id }) => fw.slots[id]).map((q) => h('a', { href: `#${planId}/${toResults(q) ? 'results' : q.id}`, style: `--q:${q.color}` },
    h('strong', {}, String(toResults(q) ? results || cards.filter((c) => c.quadrant === 'r').length : cards.filter((c) => c.quadrant === q.id).length)), q.label)));
}
