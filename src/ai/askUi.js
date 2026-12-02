import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { ask } from './ask.js';
import { costOf } from './proxy.js';
import { enabledPlugins } from '../plugins.js';
import { session } from '../platform/storage.js';
import { t } from '../i18n/index.js';

/** Can this person ask through the proxy here? Signed in to a hosted org, with the AI plugin on for them. */
export const aiOn = (org) => !!session() && enabledPlugins(org).some((p) => p.id === 'ai');

/**
 * "Ask Claude" for any plugin (alpha 0.7, stage 4): one button and one answer
 * card, so every AI feature in Dashi goes through the same proxy (checked,
 * recorded, held for review, inside the allowance) and looks the same.
 *
 *   AskClaude({ prompt, purpose?, plugin, task?, label?, onAnswer? })
 *     prompt     the text to send, or a function that returns it when pressed
 *     onAnswer   (text) => void, for a plugin that wants to use the answer
 *
 * The answer is shown as text, never as HTML, and nothing happens with it
 * unless a person presses something. Until a key is added, a labelled mock answers.
 *
 * @param {{ prompt: string | (() => string), purpose?: string | (() => string), plugin: string, task?: string, label?: string, onAnswer?: ((text: string) => void) | null }} p
 */
export function AskClaude({ prompt, purpose = '', plugin, task = 'ask', label = t('ai.bench.askClaude'), onAnswer = null }) {
  const out = h('div', { class: 'ask-out', 'aria-live': 'polite' });
  const btn = h('button', { type: 'button', class: 'btn btn-xs ask-btn', onclick: go }, icon('sparkle', 12), label);
  async function go() {
    const text = String(typeof prompt === 'function' ? prompt() : prompt ?? '').trim();
    if (!text) { out.replaceChildren(h('p', { class: 'ask-note' }, t('ai.askUi.writeSomethingFirst'))); return; }
    btn.disabled = true;
    out.replaceChildren(h('p', { class: 'ask-note' }, t('ai.askUi.checkingOnDashisServer')));
    try {
      const { request: r, usage } = await ask({ prompt: text, purpose: typeof purpose === 'function' ? purpose() : purpose, plugin, task });
      out.replaceChildren(Card(r, usage));
    } catch (e) {
      out.replaceChildren(h('p', { class: 'ask-note ask-err' }, e.message));
    }
    btn.disabled = false;
  }
  function Card(r, usage) {
    if (r.status === 'held') return h('div', { class: 'ask-card st-held' }, h('b', {}, t('ai.askUi.waitingForReview')), h('p', {}, t('ai.askUi.theChecksFlaggedThisSo')));
    if (r.status === 'failed') return h('div', { class: 'ask-card st-blocked' }, h('b', {}, t('ai.proxy.theAiCouldntAnswer')), h('p', {}, r.note ?? t('ai.askUi.tryAgainInAMinute')));
    if (r.status === 'blocked') return h('div', { class: 'ask-card st-blocked' }, h('b', {}, t('ai.askUi.notSent')), h('p', {}, r.findings?.find((f) => f.level === 'block')?.note ?? t('ai.askUi.theChecksStoppedThis')));
    const mocked = String(r.engine ?? '').includes('mocked');
    return h('div', { class: 'ask-card st-answered' },
      h('div', { class: 'ask-head' }, h('b', {}, mocked ? (r.engine || t('ai.askUi.claudeMocked')) : t('ai.askUi.madeWithAi')), mocked && h('span', { class: 'ai-chip' }, t('ai.askUi.mocked')),
        r.usage?.inTok > 0 && h('small', {}, t('ai.askUi.tokensUs', { num: String(r.usage.inTok + r.usage.outTok), toFixed: costOf(r.usage.inTok, r.usage.outTok).toFixed(4) }))),
      h('pre', { class: 'ask-reply' }, r.reply ?? ''),
      onAnswer && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => onAnswer(r.reply ?? '') }, icon('check', 12), t('ai.askUi.useThis')),
      usage?.level === 'warn' && h('p', { class: 'ask-note' }, usage.why),
      h('p', { class: 'ask-note' }, t('ai.askUi.readItCheckEveryName')));
  }
  return h('div', { class: 'ask' }, btn, out);
}
