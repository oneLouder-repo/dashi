import { t } from '../i18n/index.js';

/**
 * The AI providers an org's prompts can go to (alpha 0.10). Claude is the
 * default and the only one on Dashi's platform key; Gemini and ChatGPT run
 * only on the org's own key, so Google or OpenAI bills the org directly.
 *
 * Every provider sits behind the same proxy (src/ai/proxy.js): the checks run
 * first, and only the safer copy is sent, whichever provider it is.
 *
 * Seed prices are US dollars per million tokens, from LiteLLM's open price
 * list (github.com/BerriAI/litellm, model_prices_and_context_window.json),
 * read 2026-12-02. The daily rates check (server/rates.js) replaces them;
 * these only stand in until a fetch has worked.
 */
export const DEFAULT_PROVIDER = 'anthropic';

/**
 * @typedef {{ id: string, label: string, in: number, out: number }} Model
 * @typedef {{ id: string, name: string, company: string, label: string, keyPattern: RegExp, keyHint: string,
 *   defaultModel: string, models: Model[], console: string, pricing: string, terms: string }} Provider
 */

/** @type {Record<string, Provider>} */
export const PROVIDERS = {
  anthropic: {
    id: 'anthropic', name: 'Claude', company: 'Anthropic', label: t('ai.providers.claude'),
    keyPattern: /^sk-ant-[\w-]{20,300}$/, keyHint: 'sk-ant-',
    defaultModel: 'claude-opus-5-5',
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', in: 4, out: 20 },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', in: 2, out: 10 },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', in: 0.1, out: 0.5 },
    ],
    console: 'https://console.anthropic.com/settings/limits',
    pricing: 'https://docs.anthropic.com/en/docs/about-claude/pricing',
    terms: 'https://www.anthropic.com/legal/commercial-terms',
  },
  openai: {
    id: 'openai', name: 'ChatGPT', company: 'OpenAI', label: t('ai.providers.chatgpt'),
    keyPattern: /^sk-(?!ant-)[\w-]{20,300}$/, keyHint: 'sk-',
    defaultModel: 'gpt-6.2-sol',
    models: [
      { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', in: 8, out: 40 },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', in: 2, out: 10 },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', in: 0.1, out: 0.5 },
    ],
    console: 'https://platform.openai.com/settings/organization/limits',
    pricing: 'https://openai.com/api/pricing/',
    terms: 'https://openai.com/policies/services-agreement/',
  },
  google: {
    id: 'google', name: 'Gemini', company: 'Google', label: t('ai.providers.gemini'),
    keyPattern: /^AIza[\w-]{30,60}$/, keyHint: 'AIza',
    defaultModel: 'gemini-3.8-flash',
    models: [
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (preview)', in: 2, out: 12 },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', in: 0.75, out: 3.75 },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', in: 0.3, out: 2.5 },
    ],
    console: 'https://aistudio.google.com/usage',
    pricing: 'https://ai.google.dev/gemini-api/docs/pricing',
    terms: 'https://ai.google.dev/gemini-api/terms',
  },
};
export const PROVIDER_IDS = Object.keys(PROVIDERS);

/** A provider by id; anything unknown is Claude. */
export const providerOf = (id) => PROVIDERS[id] ?? PROVIDERS[DEFAULT_PROVIDER];
export const isProvider = (id) => Object.hasOwn(PROVIDERS, String(id ?? ''));

/** A model the provider offers, or the provider's default. */
export function modelFor(providerId, model) {
  const p = providerOf(providerId);
  return p.models.some((m) => m.id === model) ? model : p.defaultModel;
}

/** Which provider a model id belongs to (for pricing old requests), or null. */
export const providerOfModel = (model) => PROVIDER_IDS.find((id) => PROVIDERS[id].models.some((m) => m.id === model)) ?? null;

/** Does this look like a key for that provider? (It is never shown again once saved.) */
export const keyLooksRightFor = (providerId, k) => providerOf(providerId).keyPattern.test(String(k ?? '').trim());

/** Seed prices for every known model, keyed by model id: { label, in, out }. */
export const SEED_PRICES = Object.fromEntries(Object.values(PROVIDERS).flatMap((p) => p.models.map((m) => [m.id, { label: m.label, in: m.in, out: m.out, provider: p.id }])));

/**
 * Which key store an org's key for a provider lives under. Claude keeps the
 * bare org id, as it always has, so keys saved before alpha 0.10 still work.
 */
export const keyScope = (orgId, providerId = DEFAULT_PROVIDER) => (providerId === DEFAULT_PROVIDER ? orgId : `${orgId}:${providerId}`);

/**
 * May this org use this provider with this key mode? Dashi's platform key and
 * turnkey keys are Claude only; Gemini and ChatGPT need the org's own key.
 */
export const providerAllowed = (providerId, mode) => providerId === DEFAULT_PROVIDER || mode === 'own';
