/**
 * The AI warning triangle (d 2026-11-30): shown on any Teach block, pack or course that is AI or has
 * AI in it, and on Lyceum carts. Learners' words in these blocks leave the course for Claude, so
 * authors and anyone copying a cart see it at a glance. See isAiBlock in cartridge.js.
 */
import { h } from '../ui/dom.js';
import { t } from '../i18n/index.js';

export const AI_MARK_TEXT = t('learn.aiMark.usesAiLearnersWordsGo');

/** A road-sign warning triangle: amber, a dark rim and a mark. (Dashi's 'warn' icon is a circle.) */
function triangle(size) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('width', String(size)); el.setAttribute('height', String(size));
  el.setAttribute('class', 'ai-mark-tri'); el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<path d="M12 2.6 22.4 20.6H1.6Z" fill="#f2b705" stroke="#1a1a1a" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5.4" stroke="#1a1a1a" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.4" fill="#1a1a1a"/>';
  return el;
}

/** @param {{ size?: number, label?: string | null, count?: number }} [o] */
export function AiMark({ size = 12, label = null, count = 0 } = {}) {
  const tip = count > 1 ? `${count} blocks use AI: learners’ words go to Claude, outside the course` : AI_MARK_TEXT;
  return h('span', { class: `ai-mark${label ? ' with-label' : ''}`, title: tip, role: 'img', 'aria-label': tip }, triangle(size), label && h('span', {}, label));
}
