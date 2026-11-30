import { checkText, LEVELS as RULE_LEVELS } from './rulecheck.js';
import { agreement } from './agree.js';
import { deckAsks, checkDeck, parseDims, cellKey, cellAsk, coverage, roleAsk, checkRole, ROLES, LADDER, DECK_DEFAULTS } from './muse.js';
import { graphSlice } from './graphSlice.js';
import { tagAll, sectorGuard, scopeCheck, SECTOR_PROFILES } from './ontology.js';

/**
 * Pipes (NS AI Lab, testing and dev, d 2026-11-29): a free-form patcher for
 * human language, a little like Max/MSP. Blocks sit on a canvas and pipes
 * join them. A prompt flows through the pipes, block by block (ontologies,
 * semantic filters, frames, your facts), into Claude, and the answer flows
 * on through the answer-side blocks (scope check, verifier, ontology drift)
 * to an Answer block where a person reads it. A looser, word-first cousin of
 * the Rhizome rack.
 *
 * This file is the model and the run, pure apart from what `env` lends it,
 * so the tests can drive it. The canvas is src/ai/pipesUi.js.
 *
 *   patch   { blocks: [{ id, type, x, y, params }], pipes: [{ from, to }] }
 *   packet  what flows along a pipe:
 *     { text, concepts: [{ pack, short, id, label, path, hits, via? }], context: [line], frames: [line],
 *       notes: [{ block, level: 'ok' | 'mask' | 'stop' | 'note', msg }], stopped, prompt, answer, flags: [{ line, why }] }
 */

/** The ontologies a block can plug in, by their catalogue id (src/ai/ontology.js). */
export const PIPE_PACKS = [
  { id: 'dpv-pd', label: 'W3C DPV personal data' },
  { id: 'law-practice', label: 'Law office words (Example)' },
  { id: 'sali-lmss', label: 'SALI LMSS legal concepts' },
  { id: 'clinic-practice', label: 'Clinic words (Example)' },
  { id: 'hl7-fhir-r4', label: 'HL7 FHIR R4 resources' },
  { id: 'school-practice', label: 'School words (Example)' },
  { id: 'small-business', label: 'Small business words (Example)' },
  { id: 'fibo-slice', label: 'FIBO finance and business terms' },
  { id: 'nonprofit-practice', label: 'Non-profit words (Example)' },
  { id: 'municipal-practice', label: 'Municipal words (Example)' },
  { id: 'case-badges', label: 'CASE and Open Badges' },
];

/** Every kind of block. `ins`/`outs` are how many pipes can come in and go out (Infinity for many). */
export const BLOCKS = {
  prompt: { label: 'Prompt', group: 'Start', ins: 0, outs: Infinity, params: { text: '' }, blurb: 'What a person asks, in their own words. Every pipe starts here.' },
  note: { label: 'Note', group: 'Start', ins: 0, outs: 0, params: { text: '' }, blurb: 'A sticky note for the canvas. Nothing flows through it.' },
  ontology: { label: 'Ontology', group: 'Meaning', ins: Infinity, outs: Infinity, params: { packs: ['dpv-pd'] }, blurb: 'Finds the concepts the text touches. After Claude, it reads the answer instead and shows what the answer brought in.' },
  expand: { label: 'Concept ladder', group: 'Meaning', ins: Infinity, outs: Infinity, params: { up: 2, alt: true }, blurb: 'Semantic query expansion: for each concept in play, its broader terms and other names from the ontology, so Claude sees where a word sits and what else it is called.' },
  triples: { label: 'Triples', group: 'Meaning', ins: Infinity, outs: Infinity, params: { max: 24 }, blurb: 'Knowledge-graph prompting: the concepts and how they relate, written as subject | relation | object lines that Claude can read like a small graph.' },
  facts: { label: 'Your facts', group: 'Meaning', ins: Infinity, outs: Infinity, params: { narrator: true, verifier: true }, blurb: 'The rack’s Translator finds what in your organisation’s facts speaks to the text. Those findings travel on with the prompt.' },
  slice: { label: 'Graph slice', group: 'Meaning', ins: Infinity, outs: Infinity, params: { max: 30 }, blurb: 'Only the part of your organisation’s graph the prompt is about: the things it names, and what sits closest to them through many ties (a personalised PageRank). Fewer tokens, less said that wasn’t asked. Held knowledge and restricted things are taken out first, so they can’t be sent or reached through.' },
  guard: { label: 'Sector guard', group: 'Filters', ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: 'A sector profile’s guard: masks numbers that identify people, and stops privileged or record-like material before it leaves.' },
  rules: { label: 'Rule check', group: 'Filters', ins: Infinity, outs: Infinity, params: {}, blurb: 'Your AI policy’s rules, run as small logic rules: a Red rule stops the pipe, an Amber one says a person will review it, a Green one adds its care. Words match by meaning too, through the concepts an ontology found. After Claude, it flags what the answer brings in.' },
  words: { label: 'Word filter', group: 'Filters', ins: Infinity, outs: Infinity, params: { words: '', mode: 'mask' }, blurb: 'Your own words or names: each one is masked, or the pipe stops when one turns up.' },
  frame: { label: 'Frame', group: 'Shape', ins: Infinity, outs: Infinity, params: { text: 'Answer in plain words, in short lines.' }, blurb: 'Adds an instruction for Claude: who it’s for, how long, what to avoid.' },
  ground: { label: 'Ground in concepts', group: 'Shape', ins: Infinity, outs: Infinity, params: { max: 12 }, blurb: 'Tells Claude which concepts are in play, so the answer stays in your vocabulary and says when it steps outside.' },
  deck: { label: 'Constraint deck', group: 'Muse', ins: Infinity, outs: Infinity, params: { ...DECK_DEFAULTS }, blurb: 'Formal limits, after the Oulipo writers: no jargon, under so many words, one metaphor from the sea. Each card tells Claude what to keep to, and when the answer comes back a small check says which cards were kept.' },
  box: { label: 'Possibility box', group: 'Muse', ins: Infinity, outs: Infinity, params: { dims: 'Audience: parents, teens, elders, newcomers\nChannel: poster, podcast, workshop\nTone: warm, playful, urgent', pick: {}, explored: [] }, blurb: 'Zwicky’s morphological box: a few dimensions with options for each, and every combination of them. Pick a cell and Claude fills it; the box counts which cells you have explored, and Next picks one in a part you haven’t tried.' },
  role: { label: 'Role card', group: 'Muse', ins: Infinity, outs: Infinity, params: { role: 'muse', level: 2 }, blurb: 'Claude plays a named role (Muse, Critic, Librarian, Scribe, Devil’s advocate), each with a job and limits, at one of five levels: from asking questions only to a finished version. Even level 5 doesn’t act on its own: a person reads it first. The answer is checked for staying on its level.' },
  agree: { label: 'Agreement', group: 'Claude', ins: Infinity, outs: Infinity, params: { n: 3 }, blurb: 'Asks Claude the same thing a few times and sees how far the answers agree. The steadiest answer goes on; a line only one answer says is flagged, and low agreement means a person should look. Costs about n times the tokens of one ask, counted in your allowance.' },
  claude: { label: 'Claude', group: 'Claude', ins: Infinity, outs: Infinity, params: {}, blurb: 'The prompt that reaches here goes to Claude through Dashi’s proxy: checked, recorded, held for review when it needs it. Press Ask to send it.' },
  scope: { label: 'Scope check', group: 'Answer', ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: 'Reads the answer line by line and flags what a professional should look at: advice, doses, diagnoses, citations.' },
  cover: { label: 'Must cover', group: 'Answer', ins: Infinity, outs: Infinity, params: { terms: '', fromConcepts: true }, blurb: 'An ontology-constrained check, like a SHACL shape: the answer must use these terms (and, if ticked, the concepts the prompt raised). Anything missing is flagged.' },
  cove: { label: 'Self-check', group: 'Answer', ins: Infinity, outs: Infinity, params: { max: 6 }, blurb: 'Chain-of-verification: picks the claims in an answer (figures, dates, citations, names) and turns them into short, separate questions. Pipe it into a second Claude to check them one by one.' },
  plain: { label: 'Plain words', group: 'Answer', ins: Infinity, outs: Infinity, params: { grade: 8 }, blurb: 'Readability for the people who will read it: a reading grade (Flesch-Kincaid), sentences that run long, and ontology terms used without a plain explanation.' },
  verify: { label: 'Verifier', group: 'Answer', ins: Infinity, outs: Infinity, params: {}, blurb: 'Checks the names and ties in the answer against your facts. A line that names something not in your facts is flagged.' },
  monitor: { label: 'Scope', group: 'Watch', ins: Infinity, outs: Infinity, params: { show: 'auto' }, blurb: 'A plain scope, like a print box: shows the words flowing through it, right here on the canvas, and passes them on unchanged. Auto shows the answer once there is one, else the text.' },
  answer: { label: 'Answer', group: 'Answer', ins: Infinity, outs: 0, params: {}, blurb: 'Where a person reads the answer, with every flag from the blocks before it.' },
};
export const GROUPS = ['Start', 'Meaning', 'Filters', 'Shape', 'Muse', 'Claude', 'Answer', 'Watch'];

export const emptyPacket = () => ({ text: '', concepts: [], context: [], frames: [], notes: [], stopped: false, prompt: '', answer: null, flags: [], keep: [] });

/* ------------------------------------------------------------ editing */

let seq = 0;
const newId = (patch, type) => {
  let id;
  do id = `${type}-${(++seq).toString(36)}`; while (patch.blocks.some((b) => b.id === id));
  return id;
};

export const blankPipes = () => ({ blocks: [], pipes: [] });

/** Add a block of a kind at x, y. → the block. */
export function addBlock(patch, type, x = 40, y = 40, params = {}) {
  const def = BLOCKS[type];
  if (!def) throw new Error(`No block called ${type}`);
  const b = { id: newId(patch, type), type, x, y, params: { ...structuredClone(def.params), ...params } };
  patch.blocks.push(b);
  return b;
}

export function removeBlock(patch, id) {
  patch.blocks = patch.blocks.filter((b) => b.id !== id);
  patch.pipes = patch.pipes.filter((p) => p.from !== id && p.to !== id);
}

/** Does a pipe from → to make a loop? */
function loops(patch, from, to) {
  const seen = new Set();
  const walk = (id) => {
    if (id === from) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return patch.pipes.filter((p) => p.from === id).some((p) => walk(p.to));
  };
  return walk(to);
}

/** Why a pipe can't go from → to, or '' when it can. */
export function cantPipe(patch, from, to) {
  const a = patch.blocks.find((b) => b.id === from), z = patch.blocks.find((b) => b.id === to);
  if (!a || !z) return 'That block isn’t here.';
  if (from === to) return 'A block can’t pipe into itself.';
  if (BLOCKS[a.type].outs === 0) return `${BLOCKS[a.type].label} has nothing to send.`;
  if (BLOCKS[z.type].ins === 0) return `${BLOCKS[z.type].label} doesn’t take anything in.`;
  if (patch.pipes.some((p) => p.from === from && p.to === to)) return 'Those two are already joined.';
  if (loops(patch, from, to)) return 'That would make a loop.';
  return '';
}

/** Join two blocks. → true, or a sentence saying why not. */
export function pipe(patch, from, to) {
  const why = cantPipe(patch, from, to);
  if (why) return why;
  patch.pipes.push({ from, to });
  return true;
}

export function unpipe(patch, from, to) {
  patch.pipes = patch.pipes.filter((p) => !(p.from === from && p.to === to));
}

/** Every block a block feeds, near or far (or, with `up`, every block that feeds it). */
export function reach(patch, id, { up = false } = {}) {
  const seen = new Set();
  const walk = (x) => { for (const p of patch.pipes) { const [from, to] = up ? [p.to, p.from] : [p.from, p.to]; if (from === x && !seen.has(to)) { seen.add(to); walk(to); } } };
  walk(id);
  return seen;
}

/** Blocks in the order things flow: every block after everything that feeds it. */
export function flowOrder(patch) {
  const order = [], state = new Map();
  const visit = (id) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) return; // a loop: cantPipe keeps these out, so just don't recurse forever
    state.set(id, 1);
    for (const p of patch.pipes) if (p.to === id) visit(p.from);
    state.set(id, 2);
    order.push(id);
  };
  for (const b of patch.blocks) visit(b.id);
  return order;
}

/* ------------------------------------------------------------ typed ports (Pipes v3) */

/*
 * Two kinds of thing flow along a pipe: the prompt (on its way to Claude) and
 * Claude's answer (on its way to a person). Most blocks take either. The
 * answer checks only make sense once there is an answer, and Claude itself
 * takes whatever reaches it as its prompt (a second Claude can check the
 * first). Nothing is refused for this: a pipe that can't do anything yet is
 * drawn as a warning, with a sentence saying why, so people can build in any
 * order.
 */
const ASKS = new Set(['claude', 'agree']);
const ANSWER_READERS = new Set(['scope', 'cover', 'cove', 'plain', 'verify', 'answer']);
/** What a block reads: 'answer' (Claude's answer), 'prompt' (Claude: what it is asked) or 'any'. */
export const readsOf = (type) => (ANSWER_READERS.has(type) ? 'answer' : ASKS.has(type) ? 'prompt' : 'any');

/** What flows out of a block: 'answer' once a Claude block is at or above it, else 'prompt'. */
export function carries(patch, id) {
  const typeOf = (x) => patch.blocks.find((b) => b.id === x)?.type;
  if (ASKS.has(typeOf(id))) return 'answer';
  for (const x of reach(patch, id, { up: true })) if (ASKS.has(typeOf(x))) return 'answer';
  return 'prompt';
}

/** What happens to what arrives at each kind of block, in a sentence. */
const DOES = {
  ontology: 'Its words are looked up in the ontologies you ticked, and the concepts found travel on.',
  expand: 'Each concept gains its broader terms and other names, so Claude sees where a word sits.',
  triples: 'The concepts are written out as subject | relation | object lines, like a small graph.',
  facts: 'What in your own facts speaks to it is found and travels on, with what each line rests on.',
  slice: 'The part of your graph it is about is found, with held and restricted things left out, and travels on as facts and ties.',
  guard: 'The sector guard masks numbers that identify people, and stops record-like material.',
  words: 'Your own words or names are masked, or the pipe stops when one turns up.',
  rules: 'Your AI policy’s rules run on it: Red stops it, Amber means a person will review it, Green adds its care.',
  frame: 'An instruction for Claude is added: who it is for, how long, what to avoid.',
  ground: 'Claude is told which concepts are in play, so it stays in your vocabulary.',
  claude: 'All of it becomes one prompt, sent to Claude through Dashi’s proxy when you press Ask.',
  deck: 'Each card adds a limit for Claude; once there is an answer, the cards are checked against it.',
  box: 'The cell you picked becomes an instruction: work inside this combination.',
  role: 'Claude is given a role and a level on the autonomy ladder; the answer is checked for staying on it.',
  agree: 'All of it becomes one prompt, asked a few times; the steadiest answer goes on, with lines only one answer says flagged.',
  scope: 'The answer is read line by line for advice, doses, diagnoses and citations.',
  cover: 'The answer is checked for the terms it must use; anything missing is flagged.',
  cove: 'The answer’s claims become short questions, ready for a second Claude to check.',
  plain: 'The answer gets a reading grade, and long sentences and unexplained terms are noted.',
  verify: 'Names and ties in the answer are checked against your facts.',
  monitor: 'It is shown on the canvas and passed on unchanged.',
  answer: 'A person reads the answer here, with every flag from the blocks before it.',
};

/**
 * A pipe, in plain words: what it carries, what happens at the far end, and a
 * warning when the far end can't use it yet. `packet` is what the run sent
 * along it (runPipes' out[from]), if it has run.
 *   → { kind: 'prompt' | 'answer', stopped, warn, does, counts: [[n, word]] }
 */
export function wireInfo(patch, from, to, packet = null) {
  const a = patch.blocks.find((b) => b.id === from), z = patch.blocks.find((b) => b.id === to);
  const kind = carries(patch, from);
  const za = z ? BLOCKS[z.type].label : 'that block';
  const warn = z && readsOf(z.type) === 'answer' && kind === 'prompt'
    ? `${za} reads Claude’s answer, and no Claude block feeds this pipe yet. Put a Claude block before it.`
    : '';
  const p = packet ?? emptyPacket();
  const words = (p.text ?? '').trim() ? p.text.trim().split(/\s+/).length : 0;
  const lines = p.answer != null ? String(p.answer).split(/\n+/).filter((l) => l.trim()).length : 0;
  const counts = [[words, 'word'], [p.concepts?.length ?? 0, 'concept'], [p.context?.length ?? 0, 'fact'], [p.frames?.length ?? 0, 'instruction'], [p.notes?.length ?? 0, 'note'], [lines, 'answer line'], [p.flags?.length ?? 0, 'flag']].filter(([n]) => n > 0);
  return { from: a ? BLOCKS[a.type].label : '', to: za, kind, stopped: !!p.stopped, warn, does: (z && DOES[z.type]) || '', counts };
}

/** Put a new block of a kind in the middle of a pipe. → the block, or a sentence saying why not. */
export function insertBetween(patch, from, to, type) {
  const a = patch.blocks.find((b) => b.id === from), z = patch.blocks.find((b) => b.id === to);
  if (!a || !z || !patch.pipes.some((p) => p.from === from && p.to === to)) return 'That pipe isn’t here.';
  const def = BLOCKS[type];
  if (!def) return `No block called ${type}.`;
  if (def.ins === 0 || def.outs === 0) return `${def.label} can’t sit in the middle of a pipe.`;
  const b = addBlock(patch, type, Math.round((a.x + z.x) / 2), Math.round((a.y + z.y) / 2) + 60);
  unpipe(patch, from, to);
  patch.pipes.push({ from, to: b.id }, { from: b.id, to });
  return b;
}

/** The box around every block: { x, y, w, h } (heights are a guess; the canvas knows the real ones). */
/** @param {{ blocks: any[] }} patch @param {number} [w] @param {(b: any) => number} [hOf] */
export function boundsOf(patch, w = 204, hOf = (_b) => 160) {
  if (!patch.blocks.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = patch.blocks.map((b) => b.x), ys = patch.blocks.map((b) => b.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...patch.blocks.map((b) => b.x + w)) - x, h: Math.max(...patch.blocks.map((b) => b.y + hOf(b))) - y };
}

/* ------------------------------------------------------------ the starters */

/** Starter patches: plain, law office, health clinic. Each one a straight pipe, ready to change. */
export function starter(kind = 'plain', text = '') {
  const p = blankPipes();
  const row = (types, params = {}) => {
    let prev = null;
    types.forEach((t, i) => {
      const b = addBlock(p, t, 30 + (i % 3) * 260, 30 + Math.floor(i / 3) * 250, params[t] ?? {});
      if (prev) pipe(p, prev.id, b.id);
      prev = b;
    });
  };
  const profile = SECTOR_PROFILES[kind];
  const q = text || profile?.examples?.[0] || 'What should our board know about how our programs reach families this year?';
  if (kind === 'law' || kind === 'health' || kind === 'education') {
    row(['prompt', 'ontology', 'guard', 'ground', 'frame', 'claude', 'scope', 'answer'], {
      prompt: { text: q }, ontology: { packs: profile.packs }, guard: { profile: kind }, scope: { profile: kind },
      frame: { text: `Write for ${{ law: 'a lawyer', health: 'a clinician', education: 'a teacher' }[kind]} who reviews it before anyone relies on it.` },
    });
  } else {
    row(['prompt', 'facts', 'frame', 'claude', 'verify', 'answer'], { prompt: { text: q } });
  }
  return p;
}

/* ------------------------------------------------------------ scenarios to learn from */

/** Where scenarios and Tidy put blocks: clear of the block tray on the left. */
export const X0 = 168, CELL_X = 226, CELL_Y = 240;

/**
 * Scenarios (d, 2026-11-29): whole patches to load and learn from, each laid
 * out as blocks with Note blocks that say what each stretch of pipe does and
 * why. All examples: made-up people, nothing here is legal or medical advice.
 *   { id, title, sector, who, learn, blocks: [{ k, t, at: [col, row], params }], pipes: [[k, k]] }
 */
export const SCENARIOS = [
  {
    id: 'law-newsletter', sector: 'law', title: 'Law comms: a plain-language client piece',
    who: 'A communications lead at a small law office', learn: 'Meaning first, a guard before anything leaves, then checks on the way back.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · Meaning first. The Ontology block finds the legal concepts in everyday words: "power of attorney" lands on the office\'s words, which crosswalk to SALI LMSS terms. The Concept ladder adds where each term sits, and Ground tells Claude to stay in that vocabulary.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Write a short newsletter piece for our clients on what a power of attorney is, and when to update one.' } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['law-practice', 'sali-lmss', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'law' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · Shape the ask. Frames are instructions anyone can read and change: audience, length, what not to do. Everything you see in the prompt Claude gets is on this canvas, nothing hidden.' } },
      { k: 'x', t: 'expand', at: [1, 1] },
      { k: 'gr', t: 'ground', at: [2, 1] },
      { k: 'f', t: 'frame', at: [3, 1], params: { text: 'For clients, not lawyers: plain words, short paragraphs, about 250 words. Explain terms the first time. Don\'t give advice to a particular person.' } },
      { k: 'n3', t: 'note', at: [0, 2], params: { text: '3 · On the way back. Must cover checks the answer used the concepts the prompt raised (an ontology "shape"). Plain words gives a reading grade. The scope check flags anything that reads like legal advice. A person reads it all in Answer.' } },
      { k: 'c', t: 'claude', at: [1, 2] },
      { k: 'mc', t: 'cover', at: [2, 2] },
      { k: 'pw', t: 'plain', at: [3, 2], params: { grade: 8 } },
      { k: 's', t: 'scope', at: [2, 3], params: { profile: 'law' } },
      { k: 'a', t: 'answer', at: [3, 3] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'x'], ['x', 'gr'], ['gr', 'f'], ['f', 'c'], ['c', 'mc'], ['mc', 'pw'], ['pw', 's'], ['s', 'a']],
  },
  {
    id: 'law-privilege', sector: 'law', title: 'Law: privileged material stops the pipe',
    who: 'Anyone at a law office', learn: 'A symbolic guard holds back what a person must decide on, before Claude sees it.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: 'Watch the pipes turn red and dashed after the Sector guard: the prompt mentions a privileged meeting, so nothing goes to Claude until a person rewrites it. The Word filter also masks the client\'s name. Try taking out "privileged" and "without prejudice" and see the pipe open.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.law.examples[2] } },
      { k: 'w', t: 'words', at: [2, 0], params: { words: 'Jordan Example', mode: 'mask' } },
      { k: 'o', t: 'ontology', at: [3, 0], params: { packs: ['law-practice', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [1, 1], params: { profile: 'law' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'w'], ['w', 'o'], ['o', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'health-brief', sector: 'health', title: 'Health AI strategy: a board brief grounded in FHIR',
    who: 'An AI strategist at a community health clinic', learn: 'Knowledge-graph prompting: give Claude the concepts and how they relate, then hold the answer to them.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · The prompt names records in plain words ("referral letters", "lab results"). The clinic\'s words crosswalk them to HL7 FHIR resources, and W3C DPV marks which are personal health data.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Draft a one-page brief for our board on using AI to summarise referral letters and lab results: which records it would touch, the risks, and the safeguards we would need.' } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'health' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · Triples write the concepts as a small graph (subject | relation | object), the way knowledge-graph prompting does (KG-RAG). Claude is asked to keep to those relations and say when it needs one that isn\'t there.' } },
      { k: 't', t: 'triples', at: [1, 1] },
      { k: 'f', t: 'frame', at: [2, 1], params: { text: 'For a non-profit board: one page, headings for records, risks and safeguards. Name who decides (privacy officer, clinical lead). No advice about any patient.' } },
      { k: 'c', t: 'claude', at: [3, 1] },
      { k: 'n3', t: 'note', at: [0, 2], params: { text: '3 · Must cover holds the answer to the concepts and to two words the board will look for. The health scope check flags doses or diagnoses, which a brief like this shouldn\'t have.' } },
      { k: 'mc', t: 'cover', at: [1, 2], params: { terms: 'consent, privacy officer' } },
      { k: 's', t: 'scope', at: [2, 2], params: { profile: 'health' } },
      { k: 'a', t: 'answer', at: [3, 2] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 't'], ['t', 'f'], ['f', 'c'], ['c', 'mc'], ['mc', 's'], ['s', 'a']],
  },
  {
    id: 'health-patient', sector: 'health', title: 'Health: a patient\'s details are masked, then stopped',
    who: 'Anyone at a clinic', learn: 'Masking (numbers) and stopping (a named patient with a condition) are different rules with different reasons.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: 'The guard masks the health card number, then stops the pipe because a named patient sits beside a condition and a medicine: that reads like a health record. Pick the guard block to read each rule\'s reason in plain words.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.health.examples[2] } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'health' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'education-rubric', sector: 'education', title: 'Education: a rubric grounded in CASE outcomes',
    who: 'A teacher or a learning technology lead', learn: 'Ground a draft in the outcomes it should serve, then check the answer doesn\'t grade anyone or call anyone a cheat.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · The prompt says "rubric" and "curriculum outcomes" in plain words. School words crosswalk them to CASE (how outcomes are written and linked) and Open Badges (how what someone learned is shown).' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.education.examples[1] } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['school-practice', 'case-badges', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'education' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · The frame asks for four levels tied to outcomes, in words a student can read. The education scope check flags lines that grade a person, label a learner or say someone cheated: a teacher decides those.' } },
      { k: 'f', t: 'frame', at: [1, 1], params: { text: 'Four levels, each tied to an outcome, written so a grade 9 student can follow it. No marks for any real student.' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 's', t: 'scope', at: [3, 1], params: { profile: 'education' } },
      { k: 'a', t: 'answer', at: [3, 2] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'f'], ['f', 'c'], ['c', 's'], ['s', 'a']],
  },
  {
    id: 'education-student', sector: 'education', title: 'Education: a student\'s record stays in the record',
    who: 'Anyone at a school', learn: 'Masking a student number is not enough: a program plan or a suspension about a learner (often a minor) stops the pipe.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: 'The guard masks the student number, then stops the pipe: the prompt names a learner\'s program plan and a suspension. A person writes that letter, from the student record. Pick the guard block to read each reason.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.education.examples[2] } },
      { k: 'w', t: 'words', at: [2, 0], params: { words: 'Sam Example', mode: 'mask' } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'education' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'w'], ['w', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'cove', sector: 'any', title: 'Chain-of-verification: a second Claude checks the first',
    who: 'Anyone who relies on figures, dates or citations', learn: 'Claims in an answer become separate questions; a second call answers each on its own (Dhuliawala et al., 2023).',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: 'Ask the first Claude. Self-check then picks the claims in its answer (numbers, dates, citations, names) and turns each into its own question. Ask the second Claude: answering them one at a time catches mistakes the first answer hid. Compare the two Answer blocks.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.law.examples[1] } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['law-practice', 'sali-lmss'] } },
      { k: 'gr', t: 'ground', at: [3, 0] },
      { k: 'c1', t: 'claude', at: [1, 1] },
      { k: 'a1', t: 'answer', at: [2, 1] },
      { k: 'cv', t: 'cove', at: [1, 2] },
      { k: 'c2', t: 'claude', at: [2, 2] },
      { k: 'a2', t: 'answer', at: [3, 2] },
    ],
    pipes: [['q', 'o'], ['o', 'gr'], ['gr', 'c1'], ['c1', 'a1'], ['c1', 'cv'], ['cv', 'c2'], ['c2', 'a2']],
  },
  {
    id: 'facts-loop', sector: 'any', title: 'Your facts in, Claude out, checked against your facts',
    who: 'Any organisation with Rhizome on', learn: 'Symbolic to neural and back: findings from your own data go in, and the Verifier checks every name that comes out.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: 'Your facts runs the rack\'s Translator on your organisation\'s own data (what this person can see) and sends the findings on, numbered. Claude is asked to cite them. The Verifier then flags any line naming something that isn\'t in your facts.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'What should our board know about how our programs reach families this year?' } },
      { k: 'fx', t: 'facts', at: [2, 0] },
      { k: 'f', t: 'frame', at: [3, 0], params: { text: 'For the board: five short lines, each citing the numbered finding it rests on. Say what the findings can\'t show.' } },
      { k: 'c', t: 'claude', at: [1, 1] },
      { k: 'v', t: 'verify', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'fx'], ['fx', 'f'], ['f', 'c'], ['c', 'v'], ['v', 'a']],
  },
  /* Muse (stage 6): creative scenarios. set: 'muse' puts them on the Muse tab, not on Pipes. */
  {
    id: 'muse-oulipo', set: 'muse', sector: 'muse', title: 'Constraint deck: a volunteer call-out',
    who: 'A volunteer coordinator', learn: 'Limits spark ideas in people; checks make Claude keep them.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · Pick the limits. The Oulipo writers wrote under strict rules because rules push past the first idea. Each card in the deck is one limit: no jargon, under 50 words, one metaphor from the sea, speak to "you". You can read every card, and change them.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Write a call-out for volunteers for our Saturday morning food bank shift.' } },
      { k: 'd', t: 'deck', at: [2, 0], params: { cards: ['plain', 'short', 'metaphor', 'you'], words: 50, theme: 'ocean' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · Checked on the way back. The cards travel with the prompt, and when Claude answers, each one is checked: words counted, jargon looked for, sea words found. A card Claude didn\'t keep is flagged in Answer, so you decide whether it matters.' } },
      { k: 'c', t: 'claude', at: [3, 0] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'd'], ['d', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-box', set: 'muse', sector: 'muse', title: 'Possibility box: many ways to tell one story',
    who: 'A comms lead at a youth charity', learn: 'A set product of options shows the ideas you haven’t tried yet.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · The box. Three dimensions (audience, channel, tone) with a few options each make 4 × 3 × 3 = 36 combinations. Pick one cell; Claude works inside it. Each answered cell is counted as explored, and Next picks a cell in a part of the box you haven\'t tried.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Ideas for telling people about our new youth mentoring program.' } },
      { k: 'b', t: 'box', at: [2, 0], params: { pick: { Audience: 'teens', Channel: 'podcast', Tone: 'playful' } } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · The Muse at level 2. The role card asks for suggestions, one per line, not a finished piece: the choosing stays with you. Lines that read like a draft are flagged.' } },
      { k: 'r', t: 'role', at: [3, 0], params: { role: 'muse', level: 2 } },
      { k: 'c', t: 'claude', at: [3, 1] },
      { k: 'a', t: 'answer', at: [4, 0] },
    ],
    pipes: [['q', 'b'], ['b', 'r'], ['r', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-critic', set: 'muse', sector: 'muse', title: 'Critic at level 1: questions, not rewrites',
    who: 'A board working on its mission statement', learn: 'The lowest rung of the ladder keeps the thinking with people.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · Level 1 of 5. Sometimes the best help is a good question. At level 1 the Critic may only ask, one question per line; it can\'t rewrite your words. Any line that isn\'t a question is flagged, so you can see when it oversteps.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Our draft mission: "We leverage community synergies to empower stakeholders across the region." What should we ask ourselves before we finalise it?' } },
      { k: 'r', t: 'role', at: [2, 0], params: { role: 'critic', level: 1 } },
      { k: 'c', t: 'claude', at: [1, 1] },
      { k: 'a', t: 'answer', at: [2, 1] },
    ],
    pipes: [['q', 'r'], ['r', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-devil', set: 'muse', sector: 'muse', title: 'Devil’s advocate, asked three times',
    who: 'A team deciding on a big change', learn: 'Points every answer makes are worth weighing; points only one makes need a closer look.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · Argue the other side. The Devil\'s advocate argues against the plan as well as it can, and says it is arguing a side. Level 2 keeps it to a list of points.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'We plan to move our weekly drop-in online to save money. Make the case against it.' } },
      { k: 'r', t: 'role', at: [2, 0], params: { role: 'devil', level: 2 } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: '2 · Asked three times. Agreement asks the same thing three times. Points all three answers make are the steady ones; a point only one makes is flagged. It costs about three times the tokens, from your allowance.' } },
      { k: 'g', t: 'agree', at: [1, 1], params: { n: 3 } },
      { k: 'a', t: 'answer', at: [2, 1] },
    ],
    pipes: [['q', 'r'], ['r', 'g'], ['g', 'a']],
  },
  {
    id: 'muse-lipogram', set: 'muse', sector: 'muse', title: 'Lipogram: newsletter titles without an “e”',
    who: 'Anyone naming a thing', learn: 'An odd rule forces odd, fresh words; a check shows where it slipped.',
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: '1 · Play. A lipogram leaves one letter out. Georges Perec wrote a whole novel without an "e". Here the deck asks for five lines, no numbers, and no "e" at all: the check names each word where the letter crept in.' } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: 'Suggest titles for our spring newsletter about the community garden.' } },
      { k: 'd', t: 'deck', at: [2, 0], params: { cards: ['lipogram', 'lines', 'numbers'], letter: 'e', lines: 5 } },
      { k: 'r', t: 'role', at: [3, 0], params: { role: 'muse', level: 2 } },
      { k: 'c', t: 'claude', at: [3, 1] },
      { k: 'a', t: 'answer', at: [4, 0] },
    ],
    pipes: [['q', 'd'], ['d', 'r'], ['r', 'c'], ['c', 'a']],
  },
];

/** Lay a scenario out as a fresh patch. */
export function loadScenario(id) {
  const sc = SCENARIOS.find((x) => x.id === id) ?? SCENARIOS[0];
  const p = blankPipes();
  const ids = {};
  for (const b of sc.blocks) ids[b.k] = addBlock(p, b.t, X0 + b.at[0] * CELL_X, 24 + b.at[1] * CELL_Y, b.params ?? {}).id;
  for (const [a, z] of sc.pipes) pipe(p, ids[a], ids[z]);
  p.scenario = sc.id;
  return p;
}

/** Tidy: line the blocks up by how far down the flow each one is, notes on the left. */
export function tidy(patch) {
  const depth = new Map();
  for (const id of flowOrder(patch)) {
    const ins = patch.pipes.filter((p) => p.to === id).map((p) => depth.get(p.from) ?? 0);
    depth.set(id, ins.length ? Math.max(...ins) + 1 : 0);
  }
  const notes = patch.blocks.filter((b) => b.type === 'note');
  notes.forEach((b, i) => { b.x = X0; b.y = 24 + i * CELL_Y; });
  const left = notes.length ? 1 : 0;
  const perCol = new Map();
  for (const b of patch.blocks.filter((x) => x.type !== 'note')) {
    const d = depth.get(b.id) ?? 0;
    const n = perCol.get(d) ?? 0;
    perCol.set(d, n + 1);
    b.x = X0 + (left + d) * CELL_X;
    b.y = 24 + n * CELL_Y;
  }
  return patch;
}

/* ------------------------------------------------------------ the run */

const uniqBy = (xs, key) => [...new Map(xs.map((x) => [key(x), x])).values()];

/**
 * Muse checks that wait for an answer: a card before Claude leaves what it
 * asked for in p.keep, and the next Claude (or Agreement) checks its answer
 * against it. A Muse block after Claude checks the answer itself.
 */
export function museChecks(k, answer) {
  if (k.type === 'deck') return checkDeck(k.params, answer).flatMap((c) => c.misses.map((m) => ({ line: m.line ?? '', why: `${c.label}: ${m.why}`, by: 'Constraint deck' })));
  if (k.type === 'role') return checkRole(k.params.role, k.params.level, answer).map((m) => ({ line: m.line ?? '', why: m.why, by: 'Role card' }));
  return [];
}
const applyKeeps = (p) => { for (const k of p.keep ?? []) p.flags.push(...museChecks(k, p.answer)); p.keep = []; };

/** After a Claude block answers, mark the cell each Possibility box above it asked for as explored. Mutates the patch. → the boxes changed. */
export function markExplored(patch, askId) {
  const changed = [];
  for (const id of reach(patch, askId, { up: true })) {
    const b = patch.blocks.find((x) => x.id === id);
    if (b?.type !== 'box') continue;
    const key = cellKey(parseDims(b.params.dims), b.params.pick);
    if (key && !(b.params.explored ?? []).includes(key)) { b.params.explored = [...(b.params.explored ?? []), key]; changed.push(b.id); }
  }
  return changed;
}

const merge = (packets) => {
  if (packets.length === 0) return emptyPacket();
  if (packets.length === 1) return structuredClone(packets[0]);
  const out = emptyPacket();
  const uniq = (xs, key) => [...new Map(xs.map((x) => [key(x), x])).values()];
  out.text = packets.map((p) => p.text).filter(Boolean).join('\n\n');
  out.concepts = uniq(packets.flatMap((p) => p.concepts), (c) => `${c.pack}:${c.id}`);
  out.context = [...new Set(packets.flatMap((p) => p.context))];
  out.frames = [...new Set(packets.flatMap((p) => p.frames))];
  out.notes = packets.flatMap((p) => p.notes);
  out.stopped = packets.some((p) => p.stopped);
  out.prompt = packets.map((p) => p.prompt).filter(Boolean).join('\n\n');
  out.answer = packets.map((p) => p.answer).find((a) => a != null) ?? null;
  out.flags = packets.flatMap((p) => p.flags);
  out.keep = uniqBy(packets.flatMap((p) => p.keep ?? []), (k) => JSON.stringify(k));
  return structuredClone(out);
};

/** Concepts in the packet, shaped the way the ontology helpers expect: [{ pack: { id }, tags }]. */
const grouped = (concepts) => {
  const by = new Map();
  for (const c of concepts) by.set(c.pack, [...(by.get(c.pack) ?? []), c]);
  return [...by].map(([id, tags]) => ({ pack: { id }, tags }));
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The prompt Claude gets from a packet: the text, what your facts say, then the frames. */
export function composePrompt(p) {
  return [
    p.text.trim(),
    p.context.length ? `What the organisation's own facts say (numbered so you can cite them):\n${p.context.map((l, i) => `${i + 1}. ${l}`).join('\n')}` : '',
    ...p.frames,
  ].filter(Boolean).join('\n\n');
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Run the patch. `env` lends what the run can't do alone:
 *   packOf(id)       → an indexed ontology pack (async), or null
 *   facts(text, p)   → [finding lines] from your facts, or null when there are none (async)
 *   verify(lines)    → [{ ok, problems }] against your facts, or null
 *   answers          { [claude block id]: { prompt, text, status, note } }, what Claude said last time
 * → { out: { id: packet }, summary: { id: { text, level } } }
 */
export async function runPipes(patch, env = {}) {
  const out = {}, summary = {};
  const byId = new Map(patch.blocks.map((b) => [b.id, b]));
  for (const id of flowOrder(patch)) {
    const b = byId.get(id);
    const def = BLOCKS[b.type];
    const prm = b.params ?? {};
    const p = merge(patch.pipes.filter((x) => x.to === id && out[x.from]).map((x) => out[x.from]));
    const say = (text, level = 'ok') => { summary[id] = { text, level }; };
    const note = (level, msg) => p.notes.push({ block: def.label, level, msg });
    try {
      switch (b.type) {
        case 'note': say(''); break;
        case 'prompt':
          p.text = String(prm.text ?? '');
          say(p.text.trim() ? plural(p.text.trim().split(/\s+/).length, 'word') : 'Empty: type a prompt', p.text.trim() ? 'ok' : 'note');
          break;
        case 'ontology': {
          const packs = (await Promise.all((prm.packs ?? []).map((pid) => env.packOf?.(pid)))).filter(Boolean);
          if (!packs.length) { say('No ontology plugged in', 'note'); break; }
          const onAnswer = p.answer != null;
          const tagged = tagAll(onAnswer ? p.answer : p.text, packs).flatMap(({ pack, tags }) => tags.map((t) => { const c = pack.byId?.get(t.id); return { pack: pack.id, short: pack.short ?? pack.name, id: t.id, label: t.label, path: t.path, hits: t.hits, via: t.via, alt: (c?.alt ?? []).slice(0, 4), def: c?.def ?? '' }; }));
          if (onAnswer) {
            const before = new Set(p.concepts.map((c) => `${c.pack}:${c.id}`));
            const added = tagged.filter((c) => !before.has(`${c.pack}:${c.id}`));
            p.answerConcepts = tagged;
            if (added.length) note('note', `The answer brought in ${plural(added.length, 'concept')} the prompt didn’t: ${added.slice(0, 6).map((c) => c.label).join(', ')}.`);
            say(`Answer: ${plural(tagged.length, 'concept')}, ${added.length} new`, added.length ? 'note' : 'ok');
          } else {
            const seen = new Set(p.concepts.map((c) => `${c.pack}:${c.id}`));
            p.concepts.push(...tagged.filter((c) => !seen.has(`${c.pack}:${c.id}`)));
            say(plural(tagged.length, 'concept'));
          }
          break;
        }
        case 'guard': {
          const profile = SECTOR_PROFILES[prm.profile];
          if (!profile) { say('Pick a sector profile', 'note'); break; }
          const onAnswer = p.answer != null;
          const g = sectorGuard(onAnswer ? p.answer : p.text, profile, grouped(p.concepts));
          if (onAnswer) p.answer = g.safer; else p.text = g.safer;
          for (const hit of g.hits) note(hit.level, `${hit.why}${hit.level === 'mask' ? ` (${plural(Number(hit.found) || 1, 'masked')})` : ''}`);
          if (g.stopped) p.stopped = true;
          const masked = g.hits.filter((x) => x.level === 'mask').length;
          say(g.stopped ? 'Stopped: a person decides first' : masked ? `${plural(masked, 'mask')} applied` : g.hits.length ? 'A note to read' : 'Nothing to hold back', g.stopped ? 'stop' : masked ? 'mask' : g.hits.length ? 'note' : 'ok');
          break;
        }
        case 'rules': {
          const rules = env.rules ?? [];
          if (!rules.length) { say('No AI policy rules yet', 'note'); break; }
          const onAnswer = p.answer != null;
          const r = checkText(rules, onAnswer ? p.answer : p.text, { concepts: onAnswer ? (p.answerConcepts ?? p.concepts) : p.concepts });
          if (!r.fired.length) { say(`${plural(rules.length, 'rule')} checked, none fired`); break; }
          const why = (f) => `“${f.title}” (${f.via === 'concept' ? `by meaning: ${f.concept}` : `“${f.word}”`})`;
          const by = (lv) => r.fired.filter((f) => f.level === lv);
          if (onAnswer) {
            for (const f of r.fired.filter((x) => x.level !== 'go')) p.flags.push({ line: '', why: `${RULE_LEVELS[f.level].word}: ${why(f)}`, by: 'Rule check' });
            const n = r.fired.filter((x) => x.level !== 'go').length;
            say(n ? `${plural(n, 'rule')} the answer runs into` : 'Only Green rules fired', n ? 'note' : 'ok');
            break;
          }
          if (by('block').length) { p.stopped = true; note('stop', `Your AI policy says don’t send this: ${by('block').map(why).join('; ')}.`); }
          if (by('stop').length) note('note', `Dashi’s proxy will hold this for a person to review: ${by('stop').map(why).join('; ')}.`);
          for (const f of by('go')) { const rule = rules.find((x) => x.id === f.id); note('note', `Fine, with care: ${why(f)}${rule?.safeguards ? `. ${rule.safeguards}` : ''}.`); }
          say(r.level === 'block' ? 'Stopped by your rules' : r.level === 'stop' ? 'A person will review it' : `${plural(by('go').length, 'Green rule')} fired`, r.level === 'block' ? 'stop' : r.level === 'stop' ? 'note' : 'ok');
          break;
        }
        case 'words': {
          const words = String(prm.words ?? '').split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
          if (!words.length) { say('No words yet', 'note'); break; }
          const key = p.answer != null ? 'answer' : 'text';
          const found = words.filter((w) => new RegExp(`(?<![\\w])${escapeRe(w)}(?![\\w])`, 'i').test(p[key]));
          if (!found.length) { say('None of the words turned up'); break; }
          if (prm.mode === 'stop') { p.stopped = true; note('stop', `Stopped on: ${found.join(', ')}.`); say(`Stopped on ${plural(found.length, 'word')}`, 'stop'); break; }
          for (const w of found) p[key] = p[key].replace(new RegExp(`(?<![\\w])${escapeRe(w)}(?![\\w])`, 'gi'), '[removed]');
          note('mask', `Masked: ${found.join(', ')}.`);
          say(`${plural(found.length, 'word')} masked`, 'mask');
          break;
        }
        case 'frame': {
          const t = String(prm.text ?? '').trim();
          if (t) p.frames.push(t);
          say(t ? 'Adds an instruction' : 'No instruction yet', t ? 'ok' : 'note');
          break;
        }
        case 'ground': {
          const max = Number(prm.max) || 12;
          const by = grouped(p.concepts);
          if (!by.length) { say('No concepts reach here: put an Ontology before it', 'note'); break; }
          const lines = by.map(({ pack, tags }) => `- ${tags[0].short}: ${tags.slice(0, max).map((t) => t.label).join('; ')}`);
          p.frames.push(`Concepts in play (from the organisation's ontologies):\n${lines.join('\n')}\nUse these terms where they fit, and say when something falls outside them.`);
          say(`Names ${plural(Math.min(p.concepts.length, max * by.length), 'concept')}`);
          break;
        }
        case 'expand': {
          if (!p.concepts.length) { say('No concepts reach here: put an Ontology before it', 'note'); break; }
          const up = Math.max(1, Number(prm.up) || 2);
          const lines = p.concepts.slice(0, 16).map((c) => {
            const broader = (c.path ?? []).slice(0, -1).slice(-up).reverse();
            const parts = [broader.length ? `a kind of ${broader.join(' › ')}` : '', prm.alt && c.alt?.length ? `also called ${c.alt.join(', ')}` : ''].filter(Boolean);
            return parts.length ? `- ${c.label} (${c.short}): ${parts.join('; ')}` : null;
          }).filter(Boolean);
          if (!lines.length) { say('Nothing broader or other names to add', 'note'); break; }
          p.frames.push(`Where these words sit in the organisation's ontologies:\n${lines.join('\n')}`);
          say(`Ladders for ${plural(lines.length, 'concept')}`);
          break;
        }
        case 'triples': {
          if (!p.concepts.length) { say('No concepts reach here: put an Ontology before it', 'note'); break; }
          const max = Math.max(4, Number(prm.max) || 24);
          const rows = [];
          for (const c of p.concepts) {
            rows.push(`prompt | mentions | ${c.label}`);
            const path = c.path ?? [];
            if (path.length > 1) rows.push(`${c.label} | is a kind of | ${path[path.length - 2]}`);
            if (c.via) rows.push(`${c.label} | is the standard term for | ${c.hits?.[0] ?? c.label} (via ${c.via})`);
          }
          const uniq = [...new Set(rows)].slice(0, max);
          p.frames.push(`A small knowledge graph of the prompt (subject | relation | object):\n${uniq.join('\n')}\nKeep to these relations; say so if the answer needs one that isn't here.`);
          say(plural(uniq.length, 'triple'));
          break;
        }
        case 'slice': {
          const g = await env.graph?.();
          if (!g?.facts) { say('No graph here (Rhizome is off)', 'note'); break; }
          const r = graphSlice(g.facts, p.text, { max: prm.max ?? 30, held: g.held ?? [], concepts: p.concepts });
          if (r.hidden) note('note', `${plural(r.hidden, 'thing')} kept out: held knowledge or restricted, never sent.`);
          if (!r.seeds.length) { say('The prompt names nothing in your graph', 'note'); break; }
          p.context.push(...r.lines);
          say(`${r.nodes.length} of ${r.total} things, ${plural(r.ties.length, 'tie')}`);
          break;
        }
        case 'facts': {
          if (!env.facts) { say('No facts here (Rhizome is off)', 'note'); break; }
          const lines = await env.facts(p.text, prm);
          if (lines == null) { say('No facts here (Rhizome is off)', 'note'); break; }
          p.context.push(...lines);
          say(lines.length ? plural(lines.length, 'finding') : 'Nothing in your facts', lines.length ? 'ok' : 'note');
          break;
        }
        case 'claude': {
          p.prompt = composePrompt(p);
          const last = env.answers?.[id];
          if (p.stopped) { p.answer = null; say('Won’t send: a block stopped the pipe', 'stop'); break; }
          if (!p.text.trim()) { say('Nothing to send yet', 'note'); break; }
          if (!last) { say('Ready: press Ask', 'note'); break; }
          if (last.status !== 'answered') { say(last.note ?? 'Not answered', 'stop'); break; }
          p.answer = last.text;
          p.flags = [];
          applyKeeps(p);
          say(last.prompt === p.prompt ? 'Answered' : 'Answered, but the prompt has changed since', last.prompt === p.prompt ? 'ok' : 'note');
          break;
        }
        case 'deck': {
          if (p.answer != null) {
            const r = checkDeck(prm, p.answer);
            for (const f of museChecks({ type: 'deck', params: prm }, p.answer)) p.flags.push(f);
            const kept = r.filter((c) => c.kept).length;
            say(r.length ? `Kept ${kept} of ${plural(r.length, 'card')}` : 'No cards picked', !r.length ? 'note' : kept === r.length ? 'ok' : 'mask');
            break;
          }
          const asks = deckAsks(prm);
          if (!asks.length) { say('Pick a card or two', 'note'); break; }
          p.frames.push(`Constraints to keep to:\n${asks.map((a) => `- ${a}`).join('\n')}`);
          p.keep.push({ type: 'deck', params: structuredClone(prm) });
          say(`${plural(asks.length, 'card')} for Claude to keep`);
          break;
        }
        case 'box': {
          const dims = parseDims(prm.dims);
          const cov = coverage(dims, prm.explored ?? []);
          if (!dims.length) { say('Add a dimension: Name: option, option', 'note'); break; }
          const key = cellKey(dims, prm.pick);
          if (p.answer != null) { say(`${cov.explored} of ${cov.total} cells explored`); break; }
          if (!key) { say(`Pick one option on each line (${cov.total} cells)`, 'note'); break; }
          p.frames.push(cellAsk(dims, prm.pick));
          say(`${key} · ${cov.explored} of ${cov.total} explored`);
          break;
        }
        case 'role': {
          const r = ROLES[prm.role] ?? ROLES.muse;
          const l = LADDER[Math.min(5, Math.max(1, Number(prm.level) || 2)) - 1];
          if (p.answer != null) {
            const fs = museChecks({ type: 'role', params: prm }, p.answer);
            p.flags.push(...fs);
            say(fs.length ? `${plural(fs.length, 'line')} off level ${l.n}` : `${r.label} stayed on level ${l.n}`, fs.length ? 'mask' : 'ok');
            break;
          }
          p.frames.push(roleAsk(prm.role, prm.level));
          p.keep.push({ type: 'role', params: structuredClone(prm) });
          say(`${r.label} · level ${l.n}, ${l.label.toLowerCase()}`);
          break;
        }
        case 'agree': {
          p.prompt = composePrompt(p);
          const last = env.answers?.[id];
          const n = Math.min(5, Math.max(2, Number(prm.n) || 3));
          if (p.stopped) { p.answer = null; say('Won’t send: a block stopped the pipe', 'stop'); break; }
          if (!p.text.trim()) { say('Nothing to send yet', 'note'); break; }
          if (!last) { say(`Ready: press Ask ${n} times`, 'note'); break; }
          if (last.status !== 'answered' || !last.texts?.length) { say(last.note ?? 'Not answered', 'stop'); break; }
          const a = agreement(last.texts);
          p.answer = last.texts[a.pick];
          p.flags = [];
          p.agreement = a;
          applyKeeps(p);
          note('note', `${last.texts.length} answers agree ${Math.round(a.score * 100)}%; the steadiest went on.`);
          if (a.low) p.flags.push({ line: '', why: 'Low agreement: the answers differ, so a person should look before anyone relies on it', by: 'Agreement' });
          for (const l of a.lines) if (l.of && !l.backed) p.flags.push({ line: l.line, why: `Only one of ${l.of + 1} answers says this`, by: 'Agreement' });
          const changed = last.prompt !== p.prompt;
          say(`${Math.round(a.score * 100)}% agree${a.low ? ': a person should look' : ''}${changed ? ', but the prompt has changed since' : ''}`, a.low ? 'mask' : changed ? 'note' : 'ok');
          break;
        }
        case 'scope': {
          const profile = SECTOR_PROFILES[prm.profile];
          if (!profile) { say('Pick a sector profile', 'note'); break; }
          if (p.answer == null) { say('Waits for an answer', 'note'); break; }
          const flagged = scopeCheck(p.answer, profile).filter((l) => l.flags.length);
          for (const l of flagged) for (const f of l.flags) p.flags.push({ line: l.line, why: f.why, by: 'Scope check' });
          say(flagged.length ? `${plural(flagged.length, 'line')} to look at` : 'Nothing out of scope', flagged.length ? 'mask' : 'ok');
          break;
        }
        case 'cover': {
          if (p.answer == null) { say('Waits for an answer', 'note'); break; }
          const want = [...String(prm.terms ?? '').split(/[,\n]/).map((t) => ({ label: t.trim(), alt: [] })).filter((t) => t.label), ...(prm.fromConcepts ? p.concepts : [])];
          if (!want.length) { say('No terms to cover', 'note'); break; }
          const low = p.answer.toLowerCase();
          const seen = new Set();
          const missing = want.filter((t) => { const k = t.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return ![t.label, ...(t.alt ?? [])].some((w) => low.includes(String(w).toLowerCase())); });
          for (const m of missing) p.flags.push({ line: '', why: `Doesn’t cover “${m.label}”`, by: 'Must cover' });
          say(missing.length ? `${plural(missing.length, 'term')} missing of ${seen.size}` : `Covers all ${seen.size}`, missing.length ? 'mask' : 'ok');
          break;
        }
        case 'cove': {
          if (p.answer == null) { say('Waits for an answer', 'note'); break; }
          const labels = p.concepts.map((c) => c.label.toLowerCase());
          const claims = p.answer.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((l) => l.length > 12)
            .filter((l) => /\d/.test(l) || /\b(?:v\.|vs\.?|s\.\s?\d|Act|Regulation|Code)\b/.test(l) || /\b[A-Z][a-z]+\s+[A-Z][a-z]+/.test(l) || labels.some((x) => l.toLowerCase().includes(x)))
            .slice(0, Math.max(1, Number(prm.max) || 6));
          if (!claims.length) { say('No checkable claims found', 'note'); break; }
          p.checking = p.answer;
          p.text = `Check each statement on its own, without relying on the others. For each, answer true, false or not sure, with one line on why. Say "not sure" rather than guess.\n${claims.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;
          p.frames = [];
          p.context = [];
          p.answer = null;
          p.flags = [];
          note('note', `${plural(claims.length, 'claim')} turned into questions for a second look.`);
          say(`${plural(claims.length, 'question')}: pipe into a Claude`);
          break;
        }
        case 'plain': {
          if (p.answer == null) { say('Waits for an answer', 'note'); break; }
          const sentences = p.answer.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => /\w/.test(x));
          const words = p.answer.match(/[A-Za-z’']+/g) ?? [];
          const syl = (w) => Math.max(1, (w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g) ?? []).length);
          const grade = words.length ? Math.max(0, 0.39 * (words.length / Math.max(1, sentences.length)) + 11.8 * (words.reduce((a, w) => a + syl(w), 0) / words.length) - 15.59) : 0;
          const aim = Number(prm.grade) || 8;
          for (const sn of sentences) if ((sn.match(/[A-Za-z’']+/g) ?? []).length > 25) p.flags.push({ line: sn.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''), why: 'Long sentence: try two', by: 'Plain words' });
          const jargon = p.concepts.filter((c) => !['law-practice', 'clinic-practice', 'school-practice'].includes(c.pack) && c.label.split(/\s+/).length > 1 && p.answer.toLowerCase().includes(c.label.toLowerCase()));
          for (const j of jargon.slice(0, 4)) p.flags.push({ line: '', why: `Uses the standard term “${j.label}”: explain it in plain words`, by: 'Plain words' });
          p.grade = Math.round(grade * 10) / 10;
          say(`Reading grade ${p.grade} (aim ${aim})`, p.grade > aim ? 'mask' : 'ok');
          break;
        }
        case 'verify': {
          if (p.answer == null) { say('Waits for an answer', 'note'); break; }
          const lines = p.answer.split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 30);
          const res = env.verify?.(lines);
          if (!res) { say('No facts to check against', 'note'); break; }
          let n = 0;
          res.forEach((r, i) => { if (!r.ok) { n++; p.flags.push({ line: lines[i], why: r.problems.join('; ') || 'Not in your facts', by: 'Verifier' }); } });
          say(n ? `${plural(n, 'line')} not in your facts` : 'Every name checks out', n ? 'mask' : 'ok');
          break;
        }
        case 'monitor': {
          const show = prm.show ?? 'auto';
          const what = show === 'prompt' ? composePrompt(p) : show === 'answer' || (show === 'auto' && p.answer != null) ? p.answer ?? '' : p.text;
          p.scoped = what;
          say(what ? `${plural(what.trim().split(/\s+/).filter(Boolean).length, 'word')}${p.stopped ? ' · stopped' : ''}` : 'Nothing flowing yet', what ? (p.stopped ? 'stop' : 'ok') : 'note');
          break;
        }
        case 'answer':
          say(p.answer == null ? (p.stopped ? 'Stopped before Claude' : 'No answer yet') : `${plural(p.answer.split(/\n+/).filter((l) => l.trim()).length, 'line')} · ${plural(p.flags.length, 'flag')}`, p.answer == null ? 'note' : p.flags.length ? 'mask' : 'ok');
          break;
        default: say('Unknown block', 'note');
      }
    } catch (err) {
      say(`Couldn’t run: ${err.message}`, 'stop');
    }
    out[id] = p;
  }
  return { out, summary };
}
