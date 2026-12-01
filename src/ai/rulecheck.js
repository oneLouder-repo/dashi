
import { t } from '../i18n/index.js';/**
 * Rule check (final AI stage 3, d 2026-11-30): the organisation's AI policy
 * rules, as small checkable rules in the Datalog style, run on a prompt or an
 * answer, and checked against each other.
 *
 * A policy rule (AI Policy Studio's `rules` collection) says what to do with
 * one kind of use, by its light (Red: don't send, Amber: hold for a person,
 * Green: fine, with care) and its flag words. Here each one becomes
 *
 *   hold(prompt) :- mentions(prompt, "donor") ; mentions(prompt, "gift").
 *
 * with `mentions` true when the word turns up in the text, or when a concept
 * an ontology found carries that word as its name or another name (so a rule
 * written as "personal data" also fires on a prompt the DPV tags as personal
 * data). Every rule keeps its plain sentence and its owner, so nothing here
 * is a machine rule without a person.
 *
 * Two rules clash when the same word would make one say "fine" and the other
 * "hold" or "don't send": they can't both hold, and someone should decide.
 * Pure: shared by Pipes, the Rule cards tab and the tests.
 */

export const LEVELS = { block: { word: t('ai.rulecheck.dontSend'), head: 'refuse', rank: 3 }, stop: { word: t('ai.rulecheck.holdForAPerson'), head: 'hold', rank: 2 }, go: { word: t('ai.rulecheck.fineWithCare'), head: 'allow', rank: 1 } };

const levelOf = (light) => (String(light ?? '').startsWith('Red') ? 'block' : String(light ?? '').startsWith('Amber') ? 'stop' : 'go');
const wordsOf = (w) => (Array.isArray(w) ? w : String(w ?? '').split(',')).map((x) => String(x).trim().toLowerCase()).filter((x) => x.length > 1).slice(0, 40);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A word's plain stem, so "donor" and "donors", "policy" and "policies" meet. */
export const stem = (w) => {
  const t = String(w).toLowerCase().trim().replace(/\s+/g, ' ');
  if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  return t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t;
};

/** The policy's rules, as rules this module can run. Green rules come too, so clashes can be found. */
export function compileRules(policy) {
  return Object.values(policy?.collections?.rules ?? {}).filter((r) => r && r.id).map((r) => ({
    id: String(r.id), title: String(r.useCase ?? t('ai.rulecards.aUseRule')), level: levelOf(r.light), words: wordsOf(r.words),
    safeguards: String(r.safeguards ?? '').trim(), owner: r.owner || null,
  }));
}

/** A rule written out in the Datalog style, for people who want to see the logic. */
export function ruleText(rule) {
  const head = `${LEVELS[rule.level].head}(prompt)`;
  if (!rule.words.length) return t('ai.rulecheck.noFlagWordsYetSo', { head });
  return `${head} :- ${rule.words.map((w) => `mentions(prompt, "${w}")`).join(' ; ')}.`;
}

/**
 * Which rules fire on a text. `concepts` are an ontology's tags ({ label, alt? }), so a rule's word can match by meaning too.
 *   → { fired: [{ id, title, level, word, via: 'word' | 'concept', concept? }], level: 'block' | 'stop' | 'go' | null }
 */
export function checkText(rules, text, { concepts = [] } = {}) {
  const t = String(text ?? '');
  const names = concepts.flatMap((c) => [c.label, ...(c.alt ?? [])].filter(Boolean).map((n) => ({ n: stem(n), label: c.label })));
  const fired = [];
  for (const r of rules) {
    for (const w of r.words) {
      const re = new RegExp(`(?<![\\w])${stem(w).split(/\s+/).map(escapeRe).join('\\s+')}(?:s|es)?(?![\\w])`, 'i');
      if (re.test(t)) { fired.push({ id: r.id, title: r.title, level: r.level, word: w, via: 'word' }); break; }
      const hit = names.find((x) => x.n === stem(w));
      if (hit) { fired.push({ id: r.id, title: r.title, level: r.level, word: w, via: 'concept', concept: hit.label }); break; }
    }
  }
  const level = fired.reduce((best, f) => (!best || LEVELS[f.level].rank > LEVELS[best].rank ? f.level : best), null);
  return { fired, level };
}

/**
 * Rules that work against each other.
 *   clash:   one word makes one rule say fine and another say hold or don't send. They can't both hold.
 *   overlap: one word is in a hold rule and a don't-send rule. The stricter one wins, which may not be what was meant.
 *   silent:  a hold or don't-send rule with no flag words, so it can never fire.
 * → [{ kind, a, b?, word?, why }]
 */
export function contradictions(rules) {
  const out = [];
  for (const r of rules) if (r.level !== 'go' && !r.words.length) out.push({ kind: 'silent', a: r, why: t('ai.rulecheck.hasNoFlagWordsSo', { title: r.title }) });
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      const a = rules[i], b = rules[j];
      if (a.level === b.level) continue;
      const shared = a.words.find((w) => b.words.some((v) => stem(v) === stem(w)));
      if (!shared) continue;
      const [lo, hi] = LEVELS[a.level].rank < LEVELS[b.level].rank ? [a, b] : [b, a];
      if (lo.level === 'go') out.push({ kind: 'clash', a: lo, b: hi, word: shared, why: `A prompt that mentions “${shared}” is fine under “${lo.title}” but ${hi.level === 'block' ? 'must not be sent' : 'must wait for a person'} under “${hi.title}”. Both can’t hold: decide which one is meant, or give them different words.` });
      else out.push({ kind: 'overlap', a: lo, b: hi, word: shared, why: t('ai.rulecheck.isAFlagWordFor', { shared, title: lo.title, title2: hi.title, title3: lo.title }) });
    }
  }
  const order = { clash: 0, overlap: 1, silent: 2 };
  return out.sort((x, y) => order[x.kind] - order[y.kind]);
}
