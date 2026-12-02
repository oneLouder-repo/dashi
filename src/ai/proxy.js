import { checkPrompt } from './literacy.js';
import { t } from '../i18n/index.js';
import { SEED_PRICES, providerOf } from './providers.js';

/**
 * The Claude proxy (alpha 0.7): the pure parts, shared by the server
 * (server/ai.js) and the AI page. Every prompt that goes to an AI through
 * Dashi passes here first, on the server, so no page can skip it:
 *
 *   scanPrompt(text, { staffNames, held })
 *     → the literacy check (literacy.js) plus a scan for held community
 *       knowledge (Mobilize objects shared on their holders' terms)
 *   decide(scan, review) → 'send' | 'hold' | 'block'
 *   ENGINES.mock           a deterministic stand-in for Claude, always labelled
 *
 * What goes to the engine is always the safer copy: emails, phone numbers,
 * ID numbers, postal codes and colleagues' names are taken out first.
 *
 * Review settings (the AI plugin's `ai` doc, settings.review):
 *   'stop'  hold prompts the checks stop (the default)
 *   'care'  hold prompts that need care, too
 *   'all'   hold every prompt for a person
 * Held knowledge is never sent, whatever the setting: only its holders can say yes.
 */

export const REVIEW_DEFAULT = 'stop';
export const KEEP_DAYS_DEFAULT = 90;
export const MAX_PROMPT = 20_000;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Held knowledge objects from a Mobilize doc: [{ id, title, holders }]. */
export function heldOf(mobilize) {
  return Object.values(mobilize?.objects ?? {})
    .filter((o) => o && (o.consent?.share === 'held' || o.consent?.ocap) && String(o.title ?? '').trim().length > 3)
    .map((o) => ({ id: o.id, title: String(o.title).trim(), holders: o.consent?.holders ?? '' }));
}

/** The literacy check, plus held knowledge named in the prompt. */
/**
 * The org's AI policy as rules the proxy enforces (alpha 0.7, stage 5). Each
 * use rule in AI Policy Studio that lists "words that flag it" becomes a rule:
 * red uses are stopped, amber uses are held for a person. Rules are plain data,
 * so a sector profile can add its own later.
 * @returns {{ id: string, level: 'block' | 'stop', useCase: string, safeguards: string, words: string[] }[]}
 */
export function policyRules(doc) {
  return Object.values(doc?.collections?.rules ?? {}).flatMap((r) => {
    const light = String(r?.light ?? '');
    const level = light.startsWith('Red') ? 'block' : light.startsWith('Amber') ? 'stop' : null;
    const words = (Array.isArray(r?.words) ? r.words : String(r?.words ?? '').split(','))
      .map((w) => String(w).trim()).filter((w) => w.length > 1).slice(0, 40);
    return level && words.length ? [{ id: String(r.id ?? ''), level, useCase: String(r.useCase ?? t('ai.proxy.aUseInYourAi')), safeguards: String(r.safeguards ?? ''), words }] : [];
  });
}

/** Which policy rules a prompt (and its purpose) touches. Words match whole, across spaces and line breaks. */
export function policyHits(text, rules = []) {
  const tt = String(text ?? '');
  return rules.map((r) => ({ ...r, hits: r.words.filter((w) => new RegExp(`(?<![\\w])${w.split(/\s+/).map(escape).join('\\s+')}(?![\\w])`, 'i').test(tt)) }))
    .filter((r) => r.hits.length);
}

export function scanPrompt(text, { staffNames = [], held = [], policy = [], purpose = '' } = {}) {
  const r = checkPrompt(text, { staffNames });
  const tt = String(text ?? '');
  // Red (block) rules first, the widest match first; a rule at the same level whose words are all
  // covered by one already shown (an org's own rule beside a profile's, say) adds nothing, so it is left out.
  const shown = [];
  for (const p of policyHits(`${purpose}\n${tt}`, policy).sort((a, b) => Number(b.level === 'block') - Number(a.level === 'block') || b.hits.length - a.hits.length)) {
    if (!shown.some((k) => k.level === p.level && p.hits.every((w) => k.hits.includes(w)))) shown.push(p);
  }
  // unshift puts the last one first, so walk them backwards.
  for (const p of shown.reverse()) {
    const safe = p.safeguards.trim().replace(/\.$/, '');
    r.findings.unshift({
      id: `policy-${p.id}`, level: p.level, title: t('ai.proxy.yourAiPolicy', { useCase: p.useCase }),
      note: p.level === 'block'
        ? `Your organisation’s AI policy says this use is not for AI here${safe ? ` (${safe})` : ''}, so Dashi won’t send it.`
        : `Your organisation’s AI policy says this use needs care${safe ? `: ${safe}` : ''}. A person who looks after AI here reviews it first.`,
      hits: p.hits.slice(0, 4),
    });
    r.level = 'stop';
  }
  const named = held.filter((k) => new RegExp(`\\b${escape(k.title)}\\b`, 'i').test(tt));
  if (named.length) {
    r.findings.unshift({
      id: 'held', level: 'block', title: t('ai.proxy.knowledgeHeldByItsHolders'),
      note: t('ai.proxy.thisNamesCommunityKnowledgeShared'),
      hits: named.map((k) => k.title).slice(0, 4),
    });
    r.level = 'stop';
  }
  return r;
}

/** What happens to a scanned prompt under the org's review setting. */
export function decide(scan, review = REVIEW_DEFAULT) {
  if (scan.findings.some((f) => f.level === 'block')) return 'block';
  if (review === 'all') return 'hold';
  if (scan.level === 'stop') return 'hold';
  if (review === 'care' && scan.level === 'care') return 'hold';
  return 'send';
}

/**
 * Prices in US dollars per million tokens. Claude's were checked by hand
 * 2026-11-29; Gemini's and ChatGPT's come from the seed list in providers.js
 * (alpha 0.10). The daily rates check replaces these once it has run.
 */
export const CLAUDE_MODEL = 'claude-opus-5-5';
export const PRICES = {
  ...SEED_PRICES,
  'claude-opus-5-5': { label: t('ai.proxy.claudeOpus55'), in: 4, out: 20, provider: 'anthropic' },
  'claude-sonnet-5-5': { label: t('ai.proxy.claudeSonnet55'), in: 2, out: 10, provider: 'anthropic' },
  'claude-haiku-5-5': { label: t('ai.proxy.claudeHaiku55'), in: 0.1, out: 0.5, provider: 'anthropic' },
};
/** What tokens would cost on a model, in US dollars. */
export function costOf(inTok, outTok, model = CLAUDE_MODEL, prices = PRICES) {
  const p = prices[model] ?? PRICES[model] ?? PRICES[CLAUDE_MODEL];
  return ((inTok || 0) * p.in + (outTok || 0) * p.out) / 1e6;
}

/**
 * This month's use against the plan's AI allowance (aiTokensK, thousands of
 * tokens). Only the platform key is capped by Dashi: a turnkey or own key has
 * its own spend limit in the Anthropic Console.
 *   level 'ok' | 'warn' (80% or more) | 'stop' (all used, or no allowance)
 * @param {{ used: number, allowanceK: number | null | undefined, source: string | null }} s
 */
export function allowanceOf({ used = 0, allowanceK, source }) {
  if (source !== 'platform' || allowanceK == null) return { capped: false, used, allowance: null, pct: null, level: 'ok', why: '' };
  const allowance = Math.max(0, allowanceK) * 1000;
  if (!allowance) return { capped: true, used, allowance, pct: 100, level: 'stop', why: t('ai.proxy.yourPlanDoesntIncludeAi') };
  const pct = Math.min(100, Math.round((used / allowance) * 100));
  if (used >= allowance) return { capped: true, used, allowance, pct, level: 'stop', why: t('ai.proxy.thisMonthsAiAllowanceIs') };
  return { capped: true, used, allowance, pct, level: pct >= 80 ? 'warn' : 'ok', why: pct >= 80 ? t('ai.proxy.ofThisMonthsAiAllowance', { pct }) : '' };
}

/**
 * The org's own monthly spend cap on its own key (alpha 0.10; d: enforced, optional).
 * Dashi stops prompts at the cap and warns from 80%, on top of any limit set at the provider.
 *   level 'ok' | 'warn' | 'stop'; capUsd null = no cap.
 * @param {{ cost: number, capUsd: number | null | undefined, source: string | null }} s
 */
export function spendCapOf({ cost = 0, capUsd, source }) {
  if (source !== 'own' || capUsd == null || !(capUsd >= 0)) return { spendCapped: false, capUsd: null, capPct: null, capLevel: 'ok', capWhy: '' };
  const capPct = capUsd > 0 ? Math.min(100, Math.round((cost / capUsd) * 100)) : 100;
  if (cost >= capUsd) return { spendCapped: true, capUsd, capPct, capLevel: 'stop', capWhy: t('ai.proxy.yourMonthlyAiSpendCap', { cap: capUsd.toFixed(2) }) };
  return { spendCapped: true, capUsd, capPct, capLevel: capPct >= 80 ? 'warn' : 'ok', capWhy: capPct >= 80 ? t('ai.proxy.ofYourMonthlyAiSpend', { pct: capPct, cap: capUsd.toFixed(2) }) : '' };
}

/** A rough count: four characters a token. */
export const tokensOf = (s) => Math.ceil(String(s ?? '').length / 4);

/** @type {[RegExp, string][]} */
const SHAPES = [
  [/\b(bullets?|list)\b/i, 'a short list'],
  [/\btable\b/i, 'a table'],
  [/\b(email|letter)\b/i, 'an email'],
  [/\b(summary|summari[sz]e)\b/i, 'a summary'],
  [/\boutline\b/i, 'an outline'],
];

/** A deterministic stand-in for a provider, always labelled as mocked. */
export function mockEngine(provider = 'anthropic') {
  const p = providerOf(provider);
  return {
    id: 'mock',
    provider: p.id,
    label: p.id === 'anthropic' ? t('ai.askUi.claudeMocked') : t('ai.providers.mocked', { name: p.name }),
    mocked: true,
    /** @param {string} prompt @param {{ task?: string, purpose?: string }} [opts] */
    async reply(prompt, { task = 'ask', purpose = '' } = {}) {
      const words = (String(prompt).match(/\S+/g) ?? []).length;
      const shape = SHAPES.find(([re]) => re.test(prompt))?.[1] ?? 'a few paragraphs';
      const text = [
        t('ai.proxy.mockedReplyNoAiWas'),
        `A real answer would come back here as ${shape}${purpose ? `, for “${purpose.slice(0, 80)}”` : ''}, written from your ${words}-word prompt${task !== 'ask' ? ` (${task})` : ''}.`,
        t('ai.proxy.whateverComesBackAPerson'),
      ].join('\n\n');
      return { text, model: 'mock', inTok: tokensOf(prompt), outTok: tokensOf(text) };
    },
  };
}

/**
 * The engines the proxy can use without a key. Real engines come from the
 * server (server/engines/), once a key resolves. Each takes the safer copy
 * and gives { text, model, inTok, outTok }.
 */
export const ENGINES = { mock: mockEngine('anthropic') };

/**
 * Which engine an org's prompts go to: the mock, unless the server hands a
 * real engine in (server/engines/, once a key resolves). Without one, the
 * org's own provider gets its mock, so Gemini orgs see a Gemini stand-in.
 */
export const engineFor = (real = null, provider = 'anthropic') => real ?? (provider === 'anthropic' ? ENGINES.mock : mockEngine(provider));

/* ------------------------------------------------------------------ keys */

/**
 * Whose Claude key an org's prompts use (alpha 0.7, stage 2). The platform
 * admin sets the mode; the keys themselves stay sealed on the server.
 *   platform  Dashi's one shared key, inside the plan's AI allowance (the default)
 *   turnkey   a key Dashi buys and runs for this client alone, billed on to them
 *   own       the client's own key
 *   off       no AI for this org
 */
export const KEY_MODES = [
  { id: 'platform', label: t('ai.proxy.platformKey'), about: t('ai.proxy.dashisSharedKeyInsideThe') },
  { id: 'turnkey', label: t('ai.proxy.turnkey'), about: t('ai.proxy.aClaudeWorkspaceAndKey') },
  { id: 'own', label: t('ai.proxy.theirOwnKey'), about: t('ai.proxy.theClientsOwnKeyAnyProvider') },
  { id: 'off', label: t('ai.proxy.aiOff'), about: t('ai.proxy.noPromptsGoToAny') },
];
export const keyModeLabel = (id) => KEY_MODES.find((m) => m.id === id)?.label ?? t('ai.proxy.platformKey');
/**
 * Plans whose clients can bring their own key, and so switch engine to
 * Gemini or ChatGPT (d, 2026-12-02: Organization and up).
 */
export const OWN_KEY_PLANS = ['standard', 'network', 'custom'];
export const mayHaveOwnKey = (planId) => OWN_KEY_PLANS.includes(planId);
/** Plans whose clients can have a turnkey Claude key Dashi runs and bills on. */
export const TURNKEY_PLANS = ['network', 'custom'];
export const mayHaveTurnkey = (planId) => TURNKEY_PLANS.includes(planId);

/** Does this look like an Anthropic API key? (It is never shown again once saved.) */
export const keyLooksRight = (k) => /^sk-ant-[\w-]{20,300}$/.test(String(k ?? '').trim());
/** The last four characters, for "a key ending …1a2b". */
export const hintOf = (k) => String(k ?? '').trim().slice(-4);

/**
 * Which key a prompt would use, or why none can be used.
 * @param {{ platformOn?: boolean, platformKey?: boolean, mode?: string, orgKey?: boolean }} s
 * @returns {{ ok: boolean, source: 'platform' | 'turnkey' | 'own' | null, why: string }}
 */
export function resolveKey({ platformOn = true, platformKey = false, mode = 'platform', orgKey = false }) {
  if (mode === 'off') return { ok: false, source: null, why: t('ai.proxy.aiIsSwitchedOffFor') };
  if (mode === 'turnkey' || mode === 'own') {
    // Without its key yet, the org still gets the mock: nothing would go to Claude anyway.
    return { ok: true, source: mode, why: orgKey ? '' : t('ai.proxy.noKeyAddedYetSo') };
  }
  if (!platformOn) return { ok: false, source: null, why: t('ai.proxy.aiIsPausedAcrossDashi') };
  return { ok: true, source: 'platform', why: platformKey ? '' : t('ai.proxy.noPlatformKeyYetSo') };
}

/** How a request's status reads. */
export const STATUS_LABELS = {
  answered: t('ai.main.answered'), held: t('ai.askUi.waitingForReview'), declined: t('ai.main.declined'), blocked: t('ai.askUi.notSent'), failed: t('ai.proxy.theAiCouldntAnswer'),
};
