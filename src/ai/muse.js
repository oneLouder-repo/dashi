import { t } from '../i18n/index.js';
/**
 * Muse (final AI stage 6, d 2026-11-30): structure for creative work with
 * Claude, the same way the guard blocks give structure to safety. Three
 * kinds of card, each one something people can read, change and own:
 *
 *   Constraint deck (after Oulipo): formal limits such as "no jargon" or
 *     "under 50 words". Each card is an instruction for Claude and a small
 *     symbolic check on what comes back, so a constraint that sparks people
 *     is also one Claude is held to.
 *   Possibility box (Zwicky's morphological analysis): dimensions and options
 *     for each. The box is their set product; people pick a cell, Claude fills
 *     it, and the box keeps count of which cells have been explored.
 *   Role card with an autonomy ladder: Claude plays a named role, at one of
 *     five levels, from asking questions only to a finished version. Level 5
 *     never acts on its own in Dashi: a person still reads it first.
 *
 * Pure: no DOM, no storage.
 */

const words = (tt) => String(tt ?? '').match(/[\p{L}\p{N}’'-]+/gu) ?? [];
const linesOf = (tt) => String(tt ?? '').split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
const has = (text, w) => new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(text);

/** Words that sound like a strategy deck. Kept short on purpose: the card is a nudge, not a style guide. */
export const JARGON = ['leverage', 'leveraging', 'synergy', 'synergies', 'stakeholder', 'stakeholders', 'utilize', 'utilise', 'paradigm', 'holistic', 'actionable', 'impactful', 'deliverables', 'robust', 'scalable', 'optimize', 'optimise', 'best practice', 'best practices', 'value-add', 'bandwidth', 'granular', 'mission-critical', 'capacity building', 'going forward', 'circle back', 'deep dive', 'empower', 'empowering', 'thought leadership'];

/** Where a metaphor can come from, with words that show one is there. */
export const THEMES = {
  ocean: ['ocean', 'sea', 'tide', 'tides', 'wave', 'waves', 'current', 'currents', 'harbour', 'harbor', 'shore', 'reef', 'anchor', 'sail', 'drift', 'depths', 'swell', 'lighthouse', 'island', 'kelp'],
  forest: ['forest', 'tree', 'trees', 'root', 'roots', 'canopy', 'branch', 'branches', 'seed', 'seeds', 'leaf', 'leaves', 'moss', 'grove', 'trail', 'clearing', 'mycelium', 'undergrowth'],
  kitchen: ['kitchen', 'recipe', 'simmer', 'stir', 'ingredient', 'ingredients', 'oven', 'pot', 'dough', 'knead', 'taste', 'season', 'stew', 'pantry', 'table', 'bake'],
  music: ['music', 'song', 'chord', 'chorus', 'rhythm', 'tempo', 'melody', 'harmony', 'beat', 'band', 'tune', 'verse', 'duet', 'orchestra', 'rehearse', 'note'],
  weather: ['weather', 'storm', 'rain', 'sun', 'cloud', 'clouds', 'wind', 'forecast', 'thaw', 'frost', 'fog', 'thunder', 'season', 'breeze', 'drought'],
  garden: ['garden', 'soil', 'plant', 'plants', 'bloom', 'grow', 'grows', 'weed', 'weeds', 'water', 'compost', 'bed', 'beds', 'sprout', 'harvest', 'prune'],
};

/**
 * The constraint cards. Each says what it asks of Claude, and checks the
 * answer: → null when kept, or { why, line? } for each place it wasn't.
 * prm is the deck block's params: { cards, words, mention, theme, lines, letter }.
 */
export const CARDS = {
  plain: { label: t('ai.muse.noJargon'), ask: () => 'Use no jargon: everyday words a neighbour would use.',
    check: (tt) => linesOf(tt).flatMap((line) => JARGON.filter((w) => has(line, w)).slice(0, 1).map((w) => ({ line, why: `Jargon: “${w}”` }))) },
  short: { label: t('ai.muse.underNWords'), ask: (p) => `Keep it under ${p.words} words in all.`,
    check: (tt, p) => { const n = words(tt).length; return n > p.words ? [{ why: `${n} words, over ${p.words}` }] : []; } },
  metaphor: { label: t('ai.muse.oneMetaphorFrom'), ask: (p) => `Use exactly one metaphor, taken from the world of ${p.theme}.`,
    check: (tt, p) => { const ws = THEMES[p.theme] ?? []; return ws.some((w) => has(tt, w)) ? [] : [{ why: `No ${p.theme} words: the metaphor seems missing` }]; } },
  mention: { label: t('ai.muse.mustMention'), ask: (p) => (p.mention ? `Mention ${p.mention} by name.` : ''),
    check: (tt, p) => (!p.mention || has(tt, p.mention) ? [] : [{ why: `Doesn’t mention ${p.mention}` }]) },
  lines: { label: t('ai.muse.exactlyNLines'), ask: (p) => `Answer in exactly ${p.lines} short lines, one idea each.`,
    check: (tt, p) => { const n = linesOf(tt).length; return n === p.lines ? [] : [{ why: `${n} lines, not ${p.lines}` }]; } },
  question: { label: t('ai.muse.endOnAQuestion'), ask: () => 'End on a question that invites the reader in.',
    check: (tt) => (linesOf(tt).at(-1)?.endsWith('?') ? [] : [{ why: 'Doesn’t end on a question' }]) },
  you: { label: t('ai.muse.speakToYou'), ask: () => 'Speak to the reader directly, as “you”.',
    check: (tt) => (/\byou(?:r|rs)?\b/i.test(tt) ? [] : [{ why: 'Never speaks to the reader as “you”' }]) },
  numbers: { label: t('ai.muse.noNumbers'), ask: () => 'Use no numbers or figures at all.',
    check: (tt) => linesOf(tt).filter((l) => /\d/.test(l)).map((line) => ({ line, why: 'Has a number' })) },
  lipogram: { label: t('ai.muse.lipogramNoLetter'), ask: (p) => `A lipogram: write without the letter “${p.letter}” anywhere.`,
    check: (tt, p) => linesOf(tt).flatMap((line) => { const w = words(line).find((x) => x.toLowerCase().includes(String(p.letter).toLowerCase())); return w ? [{ line, why: `Uses “${p.letter}” in “${w}”` }] : []; }) },
};

export const DECK_DEFAULTS = { cards: ['plain', 'short'], words: 60, mention: '', theme: 'ocean', lines: 3, letter: 'e' };
const deckPrm = (prm) => ({ ...DECK_DEFAULTS, ...prm, words: Math.max(5, Number(prm?.words) || DECK_DEFAULTS.words), lines: Math.max(1, Number(prm?.lines) || DECK_DEFAULTS.lines) });

/** The instructions the chosen cards add to the prompt. */
export function deckAsks(prm) {
  const p = deckPrm(prm);
  return p.cards.filter((id) => CARDS[id]).map((id) => CARDS[id].ask(p)).filter(Boolean);
}

/** Check an answer against the chosen cards. → [{ card, label, kept, misses: [{ why, line? }] }] */
export function checkDeck(prm, text) {
  const p = deckPrm(prm);
  return p.cards.filter((id) => CARDS[id] && CARDS[id].ask(p)).map((id) => {
    const misses = CARDS[id].check(text, p);
    return { card: id, label: CARDS[id].label, kept: !misses.length, misses };
  });
}

/* ------------------------------------------------------------ possibility box */

/** "Audience: parents, teens\nChannel: poster, podcast" → [{ name, options }]. Lines without options are left out. */
export function parseDims(text) {
  return String(text ?? '').split(/\n+/).map((l) => {
    const m = l.match(/^\s*([^:]+):\s*(.+)$/);
    if (!m) return null;
    const options = [...new Set(m[2].split(/[,;]/).map((o) => o.trim()).filter(Boolean))];
    return options.length ? { name: m[1].trim(), options } : null;
  }).filter(Boolean);
}

/** How many cells the box has: the product of its option counts. */
export const boxSize = (dims) => (dims.length ? dims.reduce((n, d) => n * d.options.length, 1) : 0);

/** A cell is one option per dimension. → its key, or '' when a dimension has no pick. */
export function cellKey(dims, pick = {}) {
  const xs = dims.map((d) => (d.options.includes(pick[d.name]) ? pick[d.name] : null));
  return xs.every(Boolean) ? xs.join(' | ') : '';
}

/** The instruction a cell adds. */
export function cellAsk(dims, pick) {
  return `Work inside this combination, and make the most of it: ${dims.map((d) => `${d.name} = ${pick[d.name]}`).join('; ')}.`;
}

/** How much of the box has been explored. → { total, explored, share, byDim: [{ name, options: [{ label, n }] }] } */
export function coverage(dims, explored = []) {
  const keys = new Set(explored.filter((k) => k.split(' | ').length === dims.length && k.split(' | ').every((x, i) => dims[i]?.options.includes(x))));
  const total = boxSize(dims);
  const byDim = dims.map((d, i) => ({ name: d.name, options: d.options.map((label) => ({ label, n: [...keys].filter((k) => k.split(' | ')[i] === label).length })) }));
  return { total, explored: keys.size, share: total ? keys.size / total : 0, byDim };
}

/**
 * The next cell to try: on each dimension the option explored least (the
 * first one on a tie), so a session spreads across the box. If that cell is
 * taken, the first unexplored cell in order. → pick, or null when all are done.
 */
export function nextCell(dims, explored = []) {
  if (!dims.length) return null;
  const done = new Set(explored);
  const cov = coverage(dims, explored);
  const pick = Object.fromEntries(cov.byDim.map((d) => [d.name, d.options.reduce((a, b) => (b.n < a.n ? b : a)).label]));
  if (!done.has(cellKey(dims, pick))) return pick;
  if (boxSize(dims) > 5000) return null;
  const walk = (i, acc) => {
    if (i === dims.length) return done.has(cellKey(dims, acc)) ? null : { ...acc };
    for (const o of dims[i].options) { const r = walk(i + 1, { ...acc, [dims[i].name]: o }); if (r) return r; }
    return null;
  };
  return walk(0, {});
}

/* ------------------------------------------------------------ role cards */

export const ROLES = {
  muse: { label: t('ai.main.muse'), job: 'You open up possibilities: unusual angles, images and what-ifs.', limits: 'You don’t judge or decide; choosing is for the people you work with.' },
  critic: { label: t('ai.muse.critic'), job: 'You find the weak points and say why, kindly and plainly.', limits: 'You name problems, not fixes, unless you are asked for fixes.' },
  librarian: { label: t('ai.muse.librarian'), job: 'You point to what is already known and where it comes from.', limits: 'You say when you don’t know, and you never make up a source.' },
  scribe: { label: t('ai.muse.scribe'), job: 'You write down what people said, in order, in plain words.', limits: 'You add nothing of your own.' },
  devil: { label: t('ai.muse.devilsAdvocate'), job: 'You argue the other side as well as it can be argued.', limits: 'You say you are arguing a side, not what you believe.' },
};

/** The autonomy ladder, like levels for self-driving: how much of the work Claude does. */
export const LADDER = [
  { n: 1, label: t('ai.muse.questionOnly'), ask: 'Only ask questions that help the person think, one per line. Don’t suggest answers and don’t write any of it.' },
  { n: 2, label: t('ai.muse.suggest'), ask: 'Offer a short list of suggestions, one per line. Don’t write the piece itself.' },
  { n: 3, label: t('ai.muse.draftAPart'), ask: 'Draft only the part asked for, a paragraph at most, and leave the rest to the person.' },
  { n: 4, label: t('ai.muse.draftAll'), ask: 'Draft the whole piece, for the person to edit.' },
  { n: 5, label: t('ai.muse.finishedVersion'), ask: 'Write a finished version, ready to hand on. A person will still read it before it goes anywhere.' },
];
const rung = (level) => LADDER[Math.min(5, Math.max(1, Number(level) || 2)) - 1];

/** The instruction a role card adds. */
export function roleAsk(role, level) {
  const r = ROLES[role] ?? ROLES.muse, l = rung(level);
  return `${r.job.replace(/^You /, `You are the ${r.label}. You `)} ${r.limits} Level ${l.n} of 5, ${l.label.toLowerCase()}: ${l.ask}`;
}

/** Did the answer stay on its rung of the ladder? → [{ why, line? }] */
export function checkRole(role, level, text) {
  const l = rung(level), ls = linesOf(text), out = [];
  if (l.n === 1) for (const line of ls) if (!line.endsWith('?')) out.push({ line, why: 'Level 1 asks questions only, and this isn’t one' });
  if (l.n === 2) for (const line of ls) if (words(line).length > 40) out.push({ line, why: 'Reads like a draft, not a suggestion' });
  if (l.n === 3 && words(text).length > 160) out.push({ why: `${words(text).length} words: more than a part` });
  if (role === 'devil' && !/\b(?:other side|argu|devil|for the sake|counter)/i.test(text)) out.push({ why: 'Doesn’t say it is arguing a side' });
  return out;
}
