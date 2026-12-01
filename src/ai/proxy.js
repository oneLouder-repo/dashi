import { checkPrompt } from './literacy.js';
import { t } from '../i18n/index.js';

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
    return level && words.length ? [{ id: String(r.id ?? ''), level, useCase: String(r.useCase ?? 'A use in your AI policy'), safeguards: String(r.safeguards ?? ''), words }] : [];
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
      id: `policy-${p.id}`, level: p.level, title: `Your AI policy: ${p.useCase}`,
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
 * Claude's prices in US dollars per million tokens (Anthropic's list prices,
 * checked 2026-11-29). The proxy will use CLAUDE_MODEL once it calls Claude.
 */
export const CLAUDE_MODEL = 'claude-opus-5-5';
export const PRICES = {
  'claude-opus-5-5': { label: t('ai.proxy.claudeOpus55'), in: 4, out: 20 },
  'claude-sonnet-5-5': { label: t('ai.proxy.claudeSonnet55'), in: 2, out: 10 },
  'claude-haiku-5-5': { label: t('ai.proxy.claudeHaiku55'), in: 0.1, out: 0.5 },
};
/** What tokens would cost on a model, in US dollars. */
export function costOf(inTok, outTok, model = CLAUDE_MODEL) {
  const p = PRICES[model] ?? PRICES[CLAUDE_MODEL];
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
  if (!allowance) return { capped: true, used, allowance, pct: 100, level: 'stop', why: 'Your plan doesn’t include AI on Dashi’s key. An upgrade, or a turnkey key, switches it on.' };
  const pct = Math.min(100, Math.round((used / allowance) * 100));
  if (used >= allowance) return { capped: true, used, allowance, pct, level: 'stop', why: 'This month’s AI allowance is used up. It starts again on the 1st, or ask about more.' };
  return { capped: true, used, allowance, pct, level: pct >= 80 ? 'warn' : 'ok', why: pct >= 80 ? `${pct}% of this month’s AI allowance is used.` : '' };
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

/**
 * The engines the proxy can use. Only the mock is here in stage 1; Claude
 * joins when a key is added (stage 2). Each takes the safer copy and gives
 * { text, model, inTok, outTok }.
 */
export const ENGINES = {
  mock: {
    id: 'mock',
    label: t('ai.askUi.claudeMocked'),
    mocked: true,
    /** @param {string} prompt @param {{ task?: string, purpose?: string }} [opts] */
    async reply(prompt, { task = 'ask', purpose = '' } = {}) {
      const words = (String(prompt).match(/\S+/g) ?? []).length;
      const shape = SHAPES.find(([re]) => re.test(prompt))?.[1] ?? 'a few paragraphs';
      const text = [
        'Mocked reply: no AI was called, and nothing left Dashi.',
        `A real answer would come back here as ${shape}${purpose ? `, for “${purpose.slice(0, 80)}”` : ''}, written from your ${words}-word prompt${task !== 'ask' ? ` (${task})` : ''}.`,
        'Whatever comes back, a person reads it, checks every figure and name, and decides what to use.',
      ].join('\n\n');
      return { text, model: 'mock', inTok: tokensOf(prompt), outTok: tokensOf(text) };
    },
  },
};

/**
 * Which engine an org's prompts go to: the mock, unless the server hands a
 * real engine in (server/claude.js, once a key resolves).
 */
export const engineFor = (real = null) => real ?? ENGINES.mock;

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
  { id: 'platform', label: t('ai.proxy.platformKey'), about: 'Dashi’s shared key, inside the plan’s AI allowance.' },
  { id: 'turnkey', label: t('ai.proxy.turnkey'), about: 'A Claude workspace and key Dashi runs for this client alone, billed on to them.' },
  { id: 'own', label: t('ai.proxy.theirOwnKey'), about: 'The client’s own Claude key, on their own bill.' },
  { id: 'off', label: t('ai.proxy.aiOff'), about: 'No prompts go to any AI for this organisation.' },
];
export const keyModeLabel = (id) => KEY_MODES.find((m) => m.id === id)?.label ?? 'Platform key';
/** Plans whose clients can have a turnkey or their own key. */
export const OWN_KEY_PLANS = ['network', 'custom'];
export const mayHaveOwnKey = (planId) => OWN_KEY_PLANS.includes(planId);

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
  if (mode === 'off') return { ok: false, source: null, why: 'AI is switched off for this organisation.' };
  if (mode === 'turnkey' || mode === 'own') {
    // Without its key yet, the org still gets the mock: nothing would go to Claude anyway.
    return { ok: true, source: mode, why: orgKey ? '' : 'No key added yet, so the mock answers.' };
  }
  if (!platformOn) return { ok: false, source: null, why: 'AI is paused across Dashi for now.' };
  return { ok: true, source: 'platform', why: platformKey ? '' : 'No platform key yet, so the mock answers.' };
}

/** How a request's status reads. */
export const STATUS_LABELS = {
  answered: 'Answered', held: 'Waiting for review', declined: 'Declined', blocked: 'Not sent', failed: 'Claude couldn’t answer',
};
