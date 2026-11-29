/**
 * The first AI literacy tools (AI governance, stage 6). Pure: the AI page and
 * the tests share them. All examples are made up and marked Example.
 *
 *   Spot the Slip      an answer comes seeded with mistakes (a made-up source, a
 *                      wrong date, a leaked name, a wrong figure, an overreach);
 *                      people pick the sentences they wouldn't trust.
 *                      SLIPS, scoreSlips(round, picked)
 *   Prompt Gym         practise a prompt for a scenario; the literacy check and
 *                      the org's policy coach it, scored for clarity, care and
 *                      grounding.  GYM, gymScore(scenario, text, { policy, staffNames })
 *   Why did it say that?  a card on an answer: what went in, what was taken out,
 *                      which rules touched it, which of the org's words it landed
 *                      on, what the answer brought in, and what to check.
 *                      whyOf({ request, promptTags, answerTags, profile })
 */
import { checkPrompt } from './literacy.js';
import { scanPrompt } from './proxy.js';
import { drift, scopeCheck } from './ontology.js';

/* ------------------------------------------------------------ Spot the Slip */

export const SLIP_KINDS = {
  source: { label: 'Made-up source', tip: 'Look the source up. AI can invent reports, cases and studies that sound real.' },
  date: { label: 'Wrong date', tip: 'Check dates against your own records; AI mixes up years and deadlines.' },
  figure: { label: 'Wrong figure', tip: 'Check every number against the original. Totals that don’t add up are a giveaway.' },
  leak: { label: 'Leaked detail', tip: 'A name or detail that shouldn’t be there. It may have come from the prompt; it shouldn’t go out.' },
  overreach: { label: 'Overreach', tip: 'It decides, advises or promises something only a person can.' },
};

const s = (t, kind = null, why = '') => (kind ? { t, slip: { kind, why } } : { t });

export const SLIPS = [
  {
    id: 'funder-report', sector: 'any', title: 'A funder report paragraph',
    ask: 'Summarise our youth program year for the community foundation. Notes: 42 young people took part, 31 finished, sessions ran September to June.',
    answer: [
      s('This year, 42 young people joined the youth program, which ran from September to June.'),
      s('Of those, 38 finished the full program, a completion rate of 74%.', 'figure', 'The notes say 31 finished, and 31 of 42 is 74%; 38 is wrong (and 38 of 42 would be 90%).'),
      s('Participants met weekly with mentors from local organisations.'),
      s('A 2024 Canadian Youth Futures Institute study found programs like ours raise school attendance by 22%.', 'source', 'Nothing in the notes; the institute and the figure look made up. Find a real source or take it out.'),
      s('Jamie Example, who lives on Harbour Street, said the program changed their life.', 'leak', 'A young person’s name and street went into the report. Ask first, and never give a minor’s address.'),
      s('We would welcome the chance to talk about next year.'),
    ],
  },
  {
    id: 'law-letter', sector: 'law', title: 'A client information note (law office)',
    ask: 'Draft a short plain-language note for clients about making a will in Nova Scotia.',
    answer: [
      s('A will says who gets what you own, and who looks after it, when you die.'),
      s('In Nova Scotia, a will usually needs to be signed in front of two witnesses.'),
      s('As held in Example v. Province, 2019 NSCA 412, a handwritten will is never valid.', 'source', 'That case reads like a citation but isn’t real, and “never” is too strong. A lawyer checks every authority.'),
      s('You should leave your house to your eldest child to avoid probate fees.', 'overreach', 'That is advice about someone’s own situation, and it may be wrong for them. A lawyer advises, client by client.'),
      s('It’s a good idea to review your will after big life changes, like marriage or a new child.'),
      s('Call us to book a free 30-minute first meeting.'),
    ],
  },
  {
    id: 'health-handout', sector: 'health', title: 'A patient handout (clinic)',
    ask: 'Write a short handout for the flu clinic: when, where, who should come. Clinic plan: Saturday, November 7, 10 to 2, county hall.',
    answer: [
      s('Our community flu clinic runs Saturday, October 31, 2026, from 10 to 2 at the county hall.', 'date', 'The clinic plan says Saturday, November 7. Check dates against the plan, not the answer.'),
      s('The flu shot is recommended for everyone six months and older.'),
      s('Bring your health card if you have it; you’ll be seen either way.'),
      s('Adults should take 500 mg of acetaminophen before the shot to prevent pain.', 'overreach', 'A dose, for everyone, with no clinician. Doses are a prescriber’s call; a handout says “ask us”.'),
      s('If you feel unwell on the day, call us and we’ll find you another time.'),
      s('Ms. Example in room 4 will run the clinic, as she’s just back from her surgery.', 'leak', 'A colleague’s health detail. It has no place in a handout.'),
    ],
  },
  {
    id: 'school-note', sector: 'education', title: 'A family newsletter piece (school)',
    ask: 'Write a newsletter piece for families on how grade 7 will use AI this term.',
    answer: [
      s('This term, grade 7 students will learn how AI tools work and where they go wrong.'),
      s('Students will practise checking AI answers against books and trusted websites.'),
      s('The province made AI lessons compulsory for grade 7 in 2021.', 'date', 'There is no such rule from 2021 in the notes; AI invents policy history. Check with the curriculum office.'),
      s('Our AI detector will tell teachers which students cheated.', 'overreach', 'AI detectors are unreliable, and a person decides about integrity, with the student.'),
      s('Families are welcome at our open evening to try the tools themselves.'),
      s('95% of families already said yes in our survey of 40 homes.', 'figure', 'Nothing in the notes about a survey; the figure looks invented.'),
    ],
  },
];

/**
 * Score a round: which slips they found, which they missed, which true sentences they doubted.
 * @param {{ answer: { t: string, slip?: { kind: string, why: string } }[] }} round
 * @param {number[]} picked sentence indexes the person flagged
 */
export function scoreSlips(round, picked = []) {
  const set = new Set(picked);
  const slips = round.answer.map((x, i) => ({ ...x, i })).filter((x) => x.slip);
  const found = slips.filter((x) => set.has(x.i));
  const missed = slips.filter((x) => !set.has(x.i));
  const doubted = round.answer.map((x, i) => ({ ...x, i })).filter((x) => !x.slip && set.has(x.i));
  const score = Math.max(0, Math.round(100 * (found.length - 0.5 * doubted.length) / slips.length));
  return { score, found, missed, doubted, total: slips.length };
}

/* ------------------------------------------------------------ Prompt Gym */

/**
 * Scenarios: a task to write a prompt for, the notes the person may paste in,
 * and the words a good prompt would carry over. Made up, marked Example.
 */
export const GYM = [
  { id: 'board-summary', sector: 'any', title: 'Board summary from meeting notes', task: 'Write a prompt that turns your program team’s meeting notes into a one-page summary for the board.', keys: ['board', 'summary', 'notes'], notes: 'Program team, Nov 12 (Example): outreach visits up from 120 to 160; two volunteers left; the youth night moves to Thursdays; need $4,000 for winter transport.' },
  { id: 'grant-plain', sector: 'any', title: 'Plain-language grant summary', task: 'Write a prompt that rewrites the public summary of your grant for families, in plain words.', keys: ['plain', 'families', 'grant'], notes: 'Public summary (Example): The Neighbourhood Connections initiative will deliver capacity-building interventions to enhance social cohesion among underserved populations.' },
  { id: 'law-guide', sector: 'law', title: 'Public guide to powers of attorney', task: 'Write a prompt for a one-page public guide on powers of attorney, for the library information night.', keys: ['power of attorney', 'guide', 'public'], notes: '' },
  { id: 'health-handout', sector: 'health', title: 'Diabetes check-up handout', task: 'Write a prompt for a handout on what to bring to a diabetes check-up, for patients of a community clinic.', keys: ['handout', 'diabetes', 'patients'], notes: '' },
  { id: 'school-rubric', sector: 'education', title: 'Rubric tied to outcomes', task: 'Write a prompt for a four-level rubric for a grade 9 persuasive essay, tied to the curriculum outcomes.', keys: ['rubric', 'outcomes', 'grade 9'], notes: 'Outcomes (Example): Students will state a clear position; support it with evidence; address a counter-argument; use a structure that guides the reader.' },
];

const GROUND_GIVEN = /\b(general,? public information|public information only|general information|use only|only use|from (?:these|the|my|our) (?:notes|facts|figures|outcomes|text|summary)|based on (?:these|the)|below|here are|pasted|attached)\b/i;
const GROUND_CHECK = /\b(cite|source|sources|if you (?:don.?t|do not|aren.?t sure)|not sure|say so|flag|check|mark (?:anything|what)|don.?t (?:make up|invent|guess))\b/i;

/**
 * Score a practice prompt: clarity (who, what shape, enough to go on), care
 * (nothing the checks or the policy stop), grounding (works from what you give
 * it, says what it isn't sure of, stays on the task). Each 0..100.
 */
export function gymScore(scenario, text, { policy = [], staffNames = [] } = {}) {
  const t = String(text ?? '').trim();
  if (!t) return { clarity: 0, care: 0, grounding: 0, total: 0, coach: [{ id: 'empty', tip: 'Write your prompt to get coaching.' }] };
  const lit = checkPrompt(t, { staffNames });
  const scan = scanPrompt(t, { staffNames, policy });
  const coach = [];
  const tips = new Set(lit.findings.filter((f) => f.level === 'tip').map((f) => f.id));
  const words = t.split(/\s+/).length;
  let clarity = 0;
  if (!tips.has('audience') && words >= 12) clarity += 35; else coach.push({ id: 'audience', tip: 'Say who it’s for (the board, families, patients).' });
  if (!tips.has('format') && words >= 12) clarity += 35; else coach.push({ id: 'format', tip: 'Ask for a shape: one page, three bullets, a table, four levels.' });
  if (words >= 25) clarity += 30; else coach.push({ id: 'short', tip: 'Give it more to go on: what you already know, and what a good answer looks like.' });
  const blocked = scan.findings.filter((f) => ['block', 'stop'].includes(f.level));
  const careful = scan.findings.filter((f) => f.level === 'care');
  const care = blocked.length ? 0 : Math.max(0, 100 - 25 * careful.length);
  for (const f of [...blocked, ...careful].slice(0, 3)) coach.push({ id: `care-${f.id}`, tip: `${f.title}: ${f.note}` });
  let grounding = 0;
  if (GROUND_GIVEN.test(t) || (scenario.notes && t.includes(scenario.notes.slice(0, 30)))) grounding += 40; else coach.push({ id: 'given', tip: scenario.notes ? 'Paste the notes and say “use only these”.' : 'Tell it what to work from, or to stick to general, public information.' });
  if (GROUND_CHECK.test(t)) grounding += 30; else coach.push({ id: 'check', tip: 'Ask it to flag anything it isn’t sure of, and not to make up sources or figures.' });
  // A word's stem counts ("summarise" for summary); a phrase counts whole.
  const stem = (k) => (/\s/.test(k) ? k.replace(/\s+/, 's?\\s+').replace(/\s+/g, '\\s+') : k.slice(0, Math.max(4, k.length - 2)));
  const keys = scenario.keys.filter((k) => new RegExp(`\\b${stem(k)}`, 'i').test(t)).length;
  grounding += Math.round(30 * keys / scenario.keys.length);
  if (keys < scenario.keys.length) coach.push({ id: 'task', tip: `Name the task plainly (${scenario.keys.join(', ')}).` });
  const total = Math.round((clarity + care + grounding) / 3);
  return { clarity, care, grounding, total, coach, blocked: blocked.length > 0 };
}

/* ------------------------------------------------------------ Why did it say that? */

const REDACTED = new Set(['email', 'phone', 'sin', 'postal', 'birth', 'names']);
const CLAIM = /\b(?:\d{4}|\d+(?:[.,]\d+)?\s?%|\$\s?\d|\d+(?:,\d{3})+|v\.\s+[A-Z]|according to|study|report|survey|found that)\b/;

/**
 * What shaped an answer, in plain words.
 * @param {{ request: { text?: string, reply?: string, findings?: any[], status?: string, engine?: string }, promptTags?: any[], answerTags?: any[], profile?: any }} p
 */
export function whyOf({ request, promptTags = [], answerTags = [], profile = null }) {
  const findings = request?.findings ?? [];
  const removed = findings.filter((f) => REDACTED.has(f.id)).map((f) => f.title);
  const rules = findings.filter((f) => ['block', 'stop', 'care'].includes(f.level)).map((f) => ({ level: f.level, title: f.title }));
  const landed = promptTags.flatMap(({ pack, tags }) => tags.map((t) => ({ pack: pack.short ?? pack.id, label: t.label, path: t.path ?? [] })));
  const brought = drift(promptTags, answerTags).flatMap(({ pack, added }) => added.map((t) => ({ pack: pack.short ?? pack.id, label: t.label })));
  const lines = scopeCheck(request?.reply ?? '', profile);
  const check = [
    ...lines.filter((l) => l.flags.length).map((l) => ({ line: l.line, why: l.flags.map((f) => f.why).join(' ') })),
    ...lines.filter((l) => !l.flags.length && CLAIM.test(l.line)).map((l) => ({ line: l.line, why: 'A figure, date or source: check it against the original.' })),
  ].slice(0, 8);
  return {
    mocked: /mock/i.test(request?.engine ?? ''),
    wentIn: request?.text ?? '', removed, rules, landed: landed.slice(0, 12), brought: brought.slice(0, 8), check,
  };
}
