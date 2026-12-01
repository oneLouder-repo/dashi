import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { t } from '../i18n/index.js';

/**
 * A small note pinned to the top of the board while a comparison or a
 * what-if is showing, with a key and a Stop button. One at a time: showing
 * another replaces it (and stops the first).
 *
 *   const stop = boardNote({ text, key: [['added', 'New']], onStop })
 */
let current = null;
export function boardNote({ text, key = [], onStop }) {
  current?.stop();
  const host = document.querySelector('main');
  const el = h('div', { class: 'board-note', role: 'status' },
    h('span', { class: 'board-note-text' }, text),
    key.length > 0 && h('span', { class: 'board-note-key' }, key.map(([mark, label]) => h('span', { class: `mark-key ${mark}` }, label))),
    h('button', { type: 'button', class: 'btn btn-xs', onclick: () => stop() }, icon('close', 12), t('mapper.boardNote.stop')));
  host.append(el);
  const onKey = (e) => { if (e.key === 'Escape') stop(); };
  document.addEventListener('keydown', onKey);
  let done = false;
  function stop() {
    if (done) return;
    done = true;
    el.remove();
    document.removeEventListener('keydown', onKey);
    if (current?.stop === stop) current = null;
    onStop?.();
  }
  current = { stop };
  return stop;
}
export const stopBoardNote = () => current?.stop();
