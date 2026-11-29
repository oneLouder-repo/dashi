import { checkPrompt } from './literacy.js';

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
export function scanPrompt(text, { staffNames = [], held = [] } = {}) {
  const r = checkPrompt(text, { staffNames });
  const t = String(text ?? '');
  const named = held.filter((k) => new RegExp(`\\b${escape(k.title)}\\b`, 'i').test(t));
  if (named.length) {
    r.findings.unshift({
      id: 'held', level: 'block', title: 'Knowledge held by its holders',
      note: 'This names community knowledge shared on its holders’ terms (OCAP®). It goes to an AI only if they say so, so Dashi won’t send it.',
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
    label: 'Claude (mocked)',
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

/** Which engine an org's prompts go to. Until keys arrive, always the mock. */
export const engineFor = () => ENGINES.mock;

/** How a request's status reads. */
export const STATUS_LABELS = {
  answered: 'Answered', held: 'Waiting for review', declined: 'Declined', blocked: 'Not sent',
};
