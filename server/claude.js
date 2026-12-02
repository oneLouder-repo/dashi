/**
 * The real Claude engine behind the proxy (server/ai.js). It only ever sees
 * the safer copy of a prompt, after the checks, and only when the org's key
 * resolves. Same shape as ENGINES.mock in src/ai/proxy.js:
 * reply(prompt, { task, purpose }) → { text, model, inTok, outTok }.
 *
 * Tests and local runs without a key keep the mock: set AI_ENGINE=mock to
 * force it; NODE_ENV=test and node --test always use it.
 */
import { CLAUDE_MODEL, PRICES } from '../src/ai/proxy.js';
import { SYSTEM, framed } from './engines/system.js';
import { providerOf } from '../src/ai/providers.js';

export { SYSTEM };

// The SDK loads when the first real call is made, never at start-up: a server missing it still boots,
// and each call fails with a plain reason instead.
let sdk = null;
async function anthropic() {
  if (!sdk) {
    try { sdk = (await import('@anthropic-ai/sdk')).default; } catch { const err = new Error('The Claude SDK isn’t installed on this server'); err.name = 'SdkMissing'; throw err; }
  }
  return sdk;
}

/** May the real engine run here at all? */
export const realEngineAllowed = () => process.env.NODE_ENV !== 'test' && !process.env.NODE_TEST_CONTEXT && process.env.AI_ENGINE !== 'mock';

/** @param {string} apiKey @param {string} [model] */
export function claudeEngine(apiKey, model = CLAUDE_MODEL) {
  let client = null;
  return {
    id: 'claude', provider: 'anthropic',
    label: PRICES[model]?.label ?? 'Claude',
    mocked: false,
    /** @param {string} prompt @param {{ task?: string, purpose?: string }} [opts] */
    async reply(prompt, { task = 'ask', purpose = '' } = {}) {
      if (!client) { const Anthropic = await anthropic(); client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 2 }); }
      const r = await client.messages.create({
        model,
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{ role: 'user', content: framed(prompt, { task, purpose }) }],
      });
      const text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return { text: text || (r.stop_reason === 'refusal' ? 'Claude declined to answer this one.' : ''), model: r.model, inTok: r.usage?.input_tokens ?? 0, outTok: r.usage?.output_tokens ?? 0 };
    },
  };
}

/**
 * A plain-words reason for a failed call, never the key or the raw error body.
 * @param {any} err @param {string} [provider] which provider failed (Claude unless named)
 */
export function whyFailed(err, provider = 'anthropic') {
  const name = providerOf(provider).name;
  const where = provider === 'anthropic' ? 'Platform admin › AI and keys' : 'AI › Settings';
  const console = provider === 'anthropic' ? 'the Anthropic Console' : provider === 'openai' ? 'the OpenAI dashboard' : 'Google AI Studio';
  if (err?.name === 'SdkMissing') return 'Dashi’s server is missing the Claude library. Redeploy with its dependencies installed (npm ci).';
  const status = err?.status ?? 0;
  const msg = String(err?.message ?? '');
  if (status === 401 || (provider === 'google' && status === 400 && /api key/i.test(msg))) return `${name} refused the key. Check it in ${where}.`;
  if (status === 403) return 'The key isn’t allowed to use this model, or its workspace is restricted.';
  if (status === 404) return `${name} doesn’t offer that model to this key. Pick another model in AI › Settings.`;
  if (status === 429 && /quota|billing|credit/i.test(msg) && provider !== 'anthropic') return `The ${name} account is out of credit or over its quota.`;
  if (status === 429) return `${name}’s rate limit or the workspace’s spend limit was reached. Try again in a minute, or raise the limit in ${console}.`;
  if (status === 400 && /credit/i.test(msg)) return `The ${provider === 'anthropic' ? 'Anthropic' : name} account is out of credit.`;
  if (status >= 500 || status === 529) return `${name} is busy or unavailable right now. Try again shortly.`;
  if (err?.name === 'APIConnectionTimeoutError' || /timed? ?out/i.test(msg)) return `${name} took too long to answer.`;
  if (err?.name === 'APIConnectionError') return `Dashi couldn’t reach ${name} (network).`;
  return `${name} couldn’t answer this time.`;
}
