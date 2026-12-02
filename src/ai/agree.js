/**
 * Agreement (final AI stage 5, d 2026-11-30): ask Claude the same thing a few
 * times and see how far the answers agree. Self-consistency, in plain words:
 * when the answers say much the same, the answer is steadier; when they
 * differ, Claude is unsure, and a person should look before anyone relies on
 * it.
 *
 * Answers are compared by the words that carry meaning (short and very
 * common words left out). The steadiest answer, the one closest to all the
 * others, goes on. Each of its lines is checked against the other answers;
 * a line no other answer backs up is marked, since it is the likeliest to be
 * made up.
 *
 *   agreement(texts, { low }) → { score: 0..1, low: boolean, pick: index, lines: [{ line, backed: n, of: n }] }
 * Pure. Costs: n asks use about n times the tokens of one, counted in the plan's allowance.
 */

const STOP = new Set('a an and are as at be but by can could do does for from had has have he her his i if in into is it its may might more most not of on or our she should so than that the their them then there these they this those to was we were what when which who will with would you your about also just only very much many some such each other any all one two three'.split(' '));

/** The words that carry meaning, as a set. */
export function contentWords(text) {
  return new Set((String(text ?? '').toLowerCase().match(/[a-z0-9’']+/g) ?? []).map((w) => w.replace(/[’']s$/, '')).filter((w) => w.length > 2 && !STOP.has(w)));
}

/** How alike two sets of words are (Jaccard): 0 nothing shared, 1 the same. */
export function alike(a, b) {
  if (!a.size && !b.size) return 1;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

const linesOf = (t) => String(t ?? '').split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);

export function agreement(texts, { low = 0.45 } = {}) {
  const xs = texts.map((t) => String(t ?? '')).filter((t) => t.trim());
  if (xs.length < 2) return { score: xs.length ? 1 : 0, low: false, pick: 0, lines: linesOf(xs[0]).map((line) => ({ line, backed: 0, of: 0 })) };
  const sets = xs.map(contentWords);
  const pair = sets.map((a, i) => sets.map((b, j) => (i === j ? 1 : alike(a, b))));
  const mean = (i) => pair[i].reduce((s, v, j) => (j === i ? s : s + v), 0) / (xs.length - 1);
  const means = xs.map((_, i) => mean(i));
  const pick = means.indexOf(Math.max(...means));
  // Pairwise alike-ness is strict for long answers, so the score leans on how much of each line the others share.
  const lines = linesOf(xs[pick]).map((line) => {
    const w = contentWords(line);
    const backed = sets.filter((s, j) => j !== pick && w.size && [...w].filter((x) => s.has(x)).length / w.size >= 0.5).length;
    return { line, backed, of: xs.length - 1 };
  });
  const lineScore = lines.length ? lines.reduce((s, l) => s + l.backed / l.of, 0) / lines.length : 0;
  const score = Math.round(((means.reduce((a, b) => a + b, 0) / means.length) * 0.4 + lineScore * 0.6) * 100) / 100;
  return { score, low: score < low, pick, lines };
}

/**
 * Compare (alpha 0.10): for answers from different engines, the lines in each that no other answer
 * backs up. "Only one engine said this" is where to check first.
 * @param {string[]} texts @returns {string[][]} one list per answer, in order
 */
export function linesOnlyIn(texts) {
  const sets = texts.map(contentWords);
  return texts.map((tx, i) => linesOf(tx).filter((line) => {
    const w = contentWords(line);
    if (w.size < 3) return false;
    return !sets.some((s, j) => j !== i && String(texts[j] ?? '').trim() && [...w].filter((x) => s.has(x)).length / w.size >= 0.5);
  }));
}
