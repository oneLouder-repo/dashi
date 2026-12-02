/**
 * The Gemini engine (alpha 0.10): Google's Gemini API generateContent, plain fetch.
 * Same shape as every engine: reply(prompt, { task, purpose }) → { text, model, inTok, outTok }.
 * Runs only on an org's own Gemini key; it only ever sees the safer copy.
 * Thinking tokens are billed as output, so they count as output here too.
 */
import { providerOf } from '../../src/ai/providers.js';
import { postJson } from './http.js';
import { SYSTEM, framed } from './system.js';

export const geminiUrl = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

/** @param {string} apiKey @param {string} [model] @param {{ fetch?: typeof fetch, pause?: number }} [opts] */
export function geminiEngine(apiKey, model = providerOf('google').defaultModel, opts = {}) {
  return {
    id: 'gemini', provider: 'google',
    label: providerOf('google').models.find((m) => m.id === model)?.label ?? 'Gemini',
    mocked: false,
    /** @param {string} prompt @param {{ task?: string, purpose?: string }} [o] */
    async reply(prompt, { task = 'ask', purpose = '' } = {}) {
      const r = await postJson(geminiUrl(model), { 'x-goog-api-key': apiKey }, {
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: framed(prompt, { task, purpose }) }] }],
        generationConfig: { maxOutputTokens: 4000 },
      }, opts);
      const c = r?.candidates?.[0];
      const text = (c?.content?.parts ?? []).filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('\n').trim();
      const blocked = r?.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION'].includes(c?.finishReason);
      const u = r?.usageMetadata ?? {};
      return { text: text || (blocked ? 'Gemini declined to answer this one.' : ''), model: r?.modelVersion ?? model, inTok: u.promptTokenCount ?? 0, outTok: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
    },
  };
}
