import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Markdown } from '../ui/markdown.js';
import { blockType } from '../learning/cartridge.js';
import { t } from '../i18n/index.js';

/**
 * One block of travelling courseware (snapshotOf in src/learning/lyceum.js), read-only: the Lyceum's
 * open courseware and the LTI page show blocks this way. `extra` goes in the block's header;
 * `needsNote` says what happens to parts that use media kept in Dashi.
 */
export function Block(b, extra = null, { needsNote = 'This part used media from the sharing organisation’s own Dashi, which stays with them.' } = {}) {
  const tt = blockType(b.type);
  const parts = [];
  if (b.body) parts.push(Markdown(b.body));
  for (const s of b.settings?.sections ?? []) {
    if (s.kind === 'text' && s.text) parts.push(Markdown(s.text));
    else if (s.kind === 'image' && s.src) parts.push(h('img', { class: 'cw-img', src: s.src, alt: s.alt ?? '', loading: 'lazy' }));
    else if (s.kind === 'image' && s.alt) parts.push(h('p', { class: 'cw-note' }, t('learn.cwBlock.aPictureInTheOriginal', { alt: s.alt })));
  }
  for (const q of b.settings?.questions ?? []) {
    parts.push(h('details', { class: 'cw-q' }, h('summary', {}, q.q),
      h('ol', { type: 'a' }, (q.options ?? []).map((o, i) => h('li', { class: i === q.answer ? 'is-answer' : '' }, o, i === q.answer ? h('span', { class: 'cw-tick' }, t('learn.cwBlock.theAnswer')) : null)))));
  }
  for (const c of b.settings?.cards ?? []) parts.push(h('details', { class: 'cw-q' }, h('summary', {}, c.front), h('p', {}, c.back)));
  if (b.needs && needsNote) parts.push(h('p', { class: 'cw-note' }, needsNote));
  return h('section', { class: 'cw-block' },
    h('header', {}, h('span', { class: 'cw-btype', 'aria-hidden': 'true' }, icon(tt.icon, 15)), h('div', {}, h('h4', {}, b.title), h('small', {}, `${tt.label}${b.minutes ? ` · about ${b.minutes} min` : ''}`)), extra),
    parts.length ? h('div', { class: 'cw-body' }, parts) : h('p', { class: 'cw-note' }, tt.blurb));
}
