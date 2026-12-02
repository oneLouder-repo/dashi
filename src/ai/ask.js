import { t } from '../i18n/index.js';
/**
 * The browser's way to the Claude proxy (alpha 0.7). Every AI feature in
 * Dashi asks through here, so every prompt is checked, recorded and, where
 * the org says so, held for a person on the server (server/ai.js).
 *
 *   ask({ prompt, purpose?, task?, plugin? }) → { request, review }
 *     request.status: 'answered' (request.reply holds the answer), 'held' or 'blocked'
 *   requests(status?) → { requests, canReview, settings }
 *   review(id, 'send' | 'decline', note?) → { request }
 */

async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error(t('ai.ask.dashisServerCantBeReached'));
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? t('ai.main.theServerSaid', { status: res.status }));
  return out;
}

/** @param {{ prompt: string, purpose?: string, task?: string, plugin?: string, course?: string, block?: string, provider?: string, acceptTerms?: boolean }} q */
export const ask = (q) => call('POST', '/api/ai/ask', q);
/** Which engines this org can ask, and why any can't (alpha 0.10). */
export const lanes = () => call('GET', '/api/ai/compare');
/** @param {string} [status] */
export const requests = (status = '') => call('GET', `/api/ai/requests${status ? `?status=${encodeURIComponent(status)}` : ''}`);
/** @param {string} id @param {'send' | 'decline'} decision @param {string} [note] */
export const review = (id, decision, note = '') => call('POST', `/api/ai/requests/${encodeURIComponent(id)}/review`, { decision, note });
