/**
 * The ChatGPT engine (alpha 0.10): OpenAI's Responses API, plain fetch.
 * Same shape as every engine: reply(prompt, { task, purpose }) → { text, model, inTok, outTok }.
 * Runs only on an org's own OpenAI key; it only ever sees the safer copy.
 */
import { providerOf } from '../../src/ai/providers.js';
import { postJson } from './http.js';
import { SYSTEM, framed } from './system.js';

export const OPENAI_URL = 'https://api.openai.com/v1/responses';

/** @param {string} apiKey @param {string} [model] @param {{ fetch?: typeof fetch, pause?: number }} [opts] */
export function openaiEngine(apiKey, model = providerOf('openai').defaultModel, opts = {}) {
  return {
    id: 'openai', provider: 'openai',
    label: providerOf('openai').models.find((m) => m.id === model)?.label ?? 'ChatGPT',
    mocked: false,
    /** @param {string} prompt @param {{ task?: string, purpose?: string }} [o] */
    async reply(prompt, { task = 'ask', purpose = '' } = {}) {
      const r = await postJson(OPENAI_URL, { authorization: `Bearer ${apiKey}` },
        { model, instructions: SYSTEM, input: framed(prompt, { task, purpose }), max_output_tokens: 4000, store: false }, opts);
      const parts = (r?.output ?? []).filter((o) => o?.type === 'message').flatMap((o) => o.content ?? []);
      const text = parts.filter((c) => c?.type === 'output_text').map((c) => c.text).join('\n').trim();
      const refused = parts.some((c) => c?.type === 'refusal');
      return { text: text || (refused ? 'ChatGPT declined to answer this one.' : ''), model: r?.model ?? model, inTok: r?.usage?.input_tokens ?? 0, outTok: r?.usage?.output_tokens ?? 0 };
    },
  };
}
