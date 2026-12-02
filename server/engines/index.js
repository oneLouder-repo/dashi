/**
 * Which real engine answers an org's prompts (alpha 0.10). Every engine has the
 * shape of ENGINES.mock in src/ai/proxy.js: reply(prompt, { task, purpose }) →
 * { text, model, inTok, outTok }. The proxy never knows which provider it talks to.
 *
 * There is no fallback from one provider to another: if an org's Gemini or
 * ChatGPT call fails, the prompt is not quietly sent to Claude instead.
 */
import { claudeEngine } from '../claude.js';
import { openaiEngine } from './openai.js';
import { geminiEngine } from './gemini.js';
import { modelFor } from '../../src/ai/providers.js';

/**
 * @param {{ provider?: string, model?: string | null, key: string, fetch?: typeof fetch }} s
 */
export function realEngine({ provider = 'anthropic', model = null, key, fetch }) {
  const m = modelFor(provider, model);
  if (provider === 'openai') return openaiEngine(key, m, { fetch });
  if (provider === 'google') return geminiEngine(key, m, { fetch });
  return claudeEngine(key, m);
}
