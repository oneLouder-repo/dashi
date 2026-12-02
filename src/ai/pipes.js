import { checkText, LEVELS as RULE_LEVELS } from './rulecheck.js';
import { agreement, linesOnlyIn } from './agree.js';
import { PROVIDERS } from './providers.js';
import { deckAsks, checkDeck, parseDims, cellKey, cellAsk, coverage, roleAsk, checkRole, ROLES, LADDER, DECK_DEFAULTS } from './muse.js';
import { graphSlice } from './graphSlice.js';
import { tagAll, sectorGuard, scopeCheck, SECTOR_PROFILES } from './ontology.js';
import { t } from '../i18n/index.js';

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
  { id: 'dpv-pd', label: t('ai.pipes.w3cDpvPersonalData') },
  { id: 'law-practice', label: t('ai.pipes.lawOfficeWordsExample') },
  { id: 'sali-lmss', label: t('ai.pipes.saliLmssLegalConcepts') },
  { id: 'clinic-practice', label: t('ai.pipes.clinicWordsExample') },
  { id: 'hl7-fhir-r4', label: t('ai.pipes.hl7FhirR4Resources') },
  { id: 'school-practice', label: t('ai.pipes.schoolWordsExample') },
  { id: 'small-business', label: t('ai.pipes.smallBusinessWordsExample') },
  { id: 'fibo-slice', label: t('ai.pipes.fiboFinanceAndBusinessTerms') },
  { id: 'nonprofit-practice', label: t('ai.pipes.nonProfitWordsExample') },
  { id: 'municipal-practice', label: t('ai.pipes.municipalWordsExample') },
  { id: 'case-badges', label: t('ai.pipes.caseAndOpenBadges') },
];

/** Every kind of block. `ins`/`outs` are how many pipes can come in and go out (Infinity for many). */
export const BLOCKS = {
  prompt: { label: t('ai.pipes.prompt'), group: t('ai.pipes.start'), ins: 0, outs: Infinity, params: { text: '' }, blurb: t('ai.pipes.whatAPersonAsksIn') },
  note: { label: t('ai.pipes.note'), group: t('ai.pipes.start'), ins: 0, outs: 0, params: { text: '' }, blurb: t('ai.pipes.aStickyNoteForThe') },
  ontology: { label: t('ai.pipes.ontology'), group: t('ai.pipes.meaning'), ins: Infinity, outs: Infinity, params: { packs: ['dpv-pd'] }, blurb: t('ai.pipes.findsTheConceptsTheText') },
  expand: { label: t('ai.pipes.conceptLadder'), group: t('ai.pipes.meaning'), ins: Infinity, outs: Infinity, params: { up: 2, alt: true }, blurb: t('ai.pipes.semanticQueryExpansionForEach') },
  triples: { label: t('ai.pipes.triples'), group: t('ai.pipes.meaning'), ins: Infinity, outs: Infinity, params: { max: 24 }, blurb: t('ai.pipes.knowledgeGraphPromptingTheConcepts') },
  facts: { label: t('ai.pipes.yourFacts'), group: t('ai.pipes.meaning'), ins: Infinity, outs: Infinity, params: { narrator: true, verifier: true }, blurb: t('ai.pipes.theRacksTranslatorFindsWhat') },
  slice: { label: t('ai.pipes.graphSlice'), group: t('ai.pipes.meaning'), ins: Infinity, outs: Infinity, params: { max: 30 }, blurb: t('ai.pipes.onlyThePartOfYour') },
  guard: { label: t('ai.pipes.sectorGuard'), group: t('ai.pipes.filters'), ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: t('ai.pipes.aSectorProfilesGuardMasks') },
  rules: { label: t('ai.pipes.ruleCheck'), group: t('ai.pipes.filters'), ins: Infinity, outs: Infinity, params: {}, blurb: t('ai.pipes.yourAiPolicysRulesRun') },
  words: { label: t('ai.pipes.wordFilter'), group: t('ai.pipes.filters'), ins: Infinity, outs: Infinity, params: { words: '', mode: 'mask' }, blurb: t('ai.pipes.yourOwnWordsOrNames') },
  frame: { label: t('ai.pipes.frame'), group: t('ai.graphHealth.shape'), ins: Infinity, outs: Infinity, params: { text: t('ai.pipes.answerInPlainWordsIn') }, blurb: t('ai.pipes.addsAnInstructionForClaude') },
  ground: { label: t('ai.pipes.groundInConcepts'), group: t('ai.graphHealth.shape'), ins: Infinity, outs: Infinity, params: { max: 12 }, blurb: t('ai.pipes.tellsClaudeWhichConceptsAre') },
  deck: { label: t('ai.pipes.constraintDeck'), group: t('ai.main.muse'), ins: Infinity, outs: Infinity, params: { ...DECK_DEFAULTS }, blurb: t('ai.pipes.formalLimitsAfterTheOulipo') },
  box: { label: t('ai.pipes.possibilityBox'), group: t('ai.main.muse'), ins: Infinity, outs: Infinity, params: { dims: t('ai.pipes.audienceParentsTeensEldersNewcomers'), pick: {}, explored: [] }, blurb: t('ai.pipes.zwickysMorphologicalBoxAFew') },
  role: { label: t('ai.pipes.roleCard'), group: t('ai.main.muse'), ins: Infinity, outs: Infinity, params: { role: 'muse', level: 2 }, blurb: t('ai.pipes.claudePlaysANamedRole') },
  agree: { label: t('ai.pipes.agreement'), group: t('ai.pipes.engines'), ins: Infinity, outs: Infinity, params: { n: 3 }, blurb: t('ai.pipes.asksClaudeTheSameThing') },
  claude: { label: t('ai.bench.claude'), group: t('ai.pipes.engines'), ins: Infinity, outs: Infinity, params: {}, blurb: t('ai.pipes.thePromptThatReachesHere') },
  chatgpt: { label: PROVIDERS.openai.name, group: t('ai.pipes.engines'), ins: Infinity, outs: Infinity, params: { terms: false }, blurb: t('ai.pipes.chatgptBlurb') },
  gemini: { label: PROVIDERS.google.name, group: t('ai.pipes.engines'), ins: Infinity, outs: Infinity, params: { terms: false }, blurb: t('ai.pipes.geminiBlurb') },
  compare: { label: t('ai.pipes.compare'), group: t('ai.pipes.engines'), ins: Infinity, outs: Infinity, params: {}, blurb: t('ai.pipes.compareBlurb') },
  scope: { label: t('ai.pipes.scopeCheck'), group: t('ai.main.answer'), ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: t('ai.pipes.readsTheAnswerLineBy') },
  cover: { label: t('ai.pipes.mustCover'), group: t('ai.main.answer'), ins: Infinity, outs: Infinity, params: { terms: '', fromConcepts: true }, blurb: t('ai.pipes.anOntologyConstrainedCheckLike') },
  cove: { label: t('ai.pipes.selfCheck'), group: t('ai.main.answer'), ins: Infinity, outs: Infinity, params: { max: 6 }, blurb: t('ai.pipes.chainOfVerificationPicksThe') },
  plain: { label: t('ai.pipes.plainWords'), group: t('ai.main.answer'), ins: Infinity, outs: Infinity, params: { grade: 8 }, blurb: t('ai.pipes.readabilityForThePeopleWho') },
  verify: { label: t('ai.pipes.verifier'), group: t('ai.main.answer'), ins: Infinity, outs: Infinity, params: {}, blurb: t('ai.pipes.checksTheNamesAndTies') },
  monitor: { label: t('ai.pipes.scope'), group: t('ai.pipes.watch'), ins: Infinity, outs: Infinity, params: { show: 'auto' }, blurb: t('ai.pipes.aPlainScopeLikeA') },
  answer: { label: t('ai.main.answer'), group: t('ai.main.answer'), ins: Infinity, outs: 0, params: {}, blurb: t('ai.pipes.whereAPersonReadsThe') },
};
export const GROUPS = [t('ai.pipes.start'), t('ai.pipes.meaning'), t('ai.pipes.filters'), t('ai.graphHealth.shape'), t('ai.main.muse'), t('ai.pipes.engines'), t('ai.main.answer'), t('ai.pipes.watch')];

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
  if (!def) throw new Error(t('ai.pipes.noBlockCalled', { type }));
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
  if (!a || !z) return t('ai.pipes.thatBlockIsntHere');
  if (from === to) return t('ai.pipes.aBlockCantPipeInto');
  if (BLOCKS[a.type].outs === 0) return t('ai.pipes.hasNothingToSend', { label: BLOCKS[a.type].label });
  if (BLOCKS[z.type].ins === 0) return t('ai.pipes.doesntTakeAnythingIn', { label: BLOCKS[z.type].label });
  if (patch.pipes.some((p) => p.from === from && p.to === to)) return t('ai.pipes.thoseTwoAreAlreadyJoined');
  if (loops(patch, from, to)) return t('ai.pipes.thatWouldMakeALoop');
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
/** The blocks that ask an AI engine, and which engine each asks (alpha 0.10: ChatGPT and Gemini beside Claude). */
export const ENGINE_OF = { claude: 'anthropic', agree: 'anthropic', chatgpt: 'openai', gemini: 'google' };
export const ASKS = new Set(Object.keys(ENGINE_OF));
const ANSWER_READERS = new Set(['scope', 'cover', 'cove', 'plain', 'verify', 'answer', 'compare']);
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
  ontology: t('ai.pipes.itsWordsAreLookedUp'),
  expand: t('ai.pipes.eachConceptGainsItsBroader'),
  triples: t('ai.pipes.theConceptsAreWrittenOut'),
  facts: t('ai.pipes.whatInYourOwnFacts'),
  slice: t('ai.pipes.thePartOfYourGraph'),
  guard: t('ai.pipes.theSectorGuardMasksNumbers'),
  words: t('ai.pipes.yourOwnWordsOrNames2'),
  rules: t('ai.pipes.yourAiPolicysRulesRun2'),
  frame: t('ai.pipes.anInstructionForClaudeIs'),
  ground: t('ai.pipes.claudeIsToldWhichConcepts'),
  claude: t('ai.pipes.allOfItBecomesOne'),
  chatgpt: t('ai.pipes.allOfItBecomesOne'),
  gemini: t('ai.pipes.allOfItBecomesOne'),
  compare: t('ai.pipes.compareDoes'),
  deck: 'Each card adds a limit for Claude; once there is an answer, the cards are checked against it.',
  box: t('ai.pipes.theCellYouPickedBecomes'),
  role: 'Claude is given a role and a level on the autonomy ladder; the answer is checked for staying on it.',
  agree: 'All of it becomes one prompt, asked a few times; the steadiest answer goes on, with lines only one answer says flagged.',
  scope: t('ai.pipes.theAnswerIsReadLine'),
  cover: 'The answer is checked for the terms it must use; anything missing is flagged.',
  cove: t('ai.pipes.theAnswersClaimsBecomeShort'),
  plain: t('ai.pipes.theAnswerGetsAReading'),
  verify: t('ai.pipes.namesAndTiesInThe'),
  monitor: t('ai.pipes.itIsShownOnThe'),
  answer: t('ai.pipes.aPersonReadsTheAnswer'),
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
  const za = z ? BLOCKS[z.type].label : t('ai.auto.pipes.thatBlock');
  const warn = z && readsOf(z.type) === 'answer' && kind === 'prompt'
    ? t('ai.pipes.readsClaudesAnswerAndNo', { za })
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
  if (!a || !z || !patch.pipes.some((p) => p.from === from && p.to === to)) return t('ai.pipes.thatPipeIsntHere');
  const def = BLOCKS[type];
  if (!def) return t('ai.pipes.noBlockCalled2', { type });
  if (def.ins === 0 || def.outs === 0) return t('ai.pipes.cantSitInTheMiddle', { label: def.label });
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
    types.forEach((tt, i) => {
      const b = addBlock(p, tt, 30 + (i % 3) * 260, 30 + Math.floor(i / 3) * 250, params[tt] ?? {});
      if (prev) pipe(p, prev.id, b.id);
      prev = b;
    });
  };
  const profile = SECTOR_PROFILES[kind];
  const q = text || profile?.examples?.[0] || t('ai.pipes.whatShouldOurBoardKnow');
  if (kind === 'law' || kind === 'health' || kind === 'education') {
    row(['prompt', 'ontology', 'guard', 'ground', 'frame', 'claude', 'scope', 'answer'], {
      prompt: { text: q }, ontology: { packs: profile.packs }, guard: { profile: kind }, scope: { profile: kind },
      frame: { text: t('ai.pipes.writeForWhoReviewsIt', { kind: { law: 'a lawyer', health: 'a clinician', education: 'a teacher' }[kind] }) },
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
    id: 'law-newsletter', sector: 'law', title: t('ai.pipes.lawCommsAPlainLanguage'),
    who: t('ai.pipes.aCommunicationsLeadAtA'), learn: t('ai.pipes.meaningFirstAGuardBefore'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1MeaningFirstTheOntology') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.writeAShortNewsletterPiece') } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['law-practice', 'sali-lmss', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'law' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2ShapeTheAskFrames') } },
      { k: 'x', t: 'expand', at: [1, 1] },
      { k: 'gr', t: 'ground', at: [2, 1] },
      { k: 'f', t: 'frame', at: [3, 1], params: { text: t('ai.pipes.forClientsNotLawyersPlain') } },
      { k: 'n3', t: 'note', at: [0, 2], params: { text: t('ai.pipes.n3OnTheWayBack') } },
      { k: 'c', t: 'claude', at: [1, 2] },
      { k: 'mc', t: 'cover', at: [2, 2] },
      { k: 'pw', t: 'plain', at: [3, 2], params: { grade: 8 } },
      { k: 's', t: 'scope', at: [2, 3], params: { profile: 'law' } },
      { k: 'a', t: 'answer', at: [3, 3] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'x'], ['x', 'gr'], ['gr', 'f'], ['f', 'c'], ['c', 'mc'], ['mc', 'pw'], ['pw', 's'], ['s', 'a']],
  },
  {
    id: 'law-privilege', sector: 'law', title: t('ai.pipes.lawPrivilegedMaterialStopsThe'),
    who: t('ai.pipes.anyoneAtALawOffice'), learn: t('ai.pipes.aSymbolicGuardHoldsBack'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.watchThePipesTurnRed') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.law.examples[2] } },
      { k: 'w', t: 'words', at: [2, 0], params: { words: t('ai.pipes.jordanExample'), mode: 'mask' } },
      { k: 'o', t: 'ontology', at: [3, 0], params: { packs: ['law-practice', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [1, 1], params: { profile: 'law' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'w'], ['w', 'o'], ['o', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'health-brief', sector: 'health', title: t('ai.pipes.healthAiStrategyABoard'),
    who: t('ai.pipes.anAiStrategistAtA'), learn: t('ai.pipes.knowledgeGraphPromptingGiveClaude'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1ThePromptNamesRecords') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.draftAOnePageBrief') } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'health' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2TriplesWriteTheConcepts') } },
      { k: 't', t: 'triples', at: [1, 1] },
      { k: 'f', t: 'frame', at: [2, 1], params: { text: t('ai.pipes.forANonProfitBoard') } },
      { k: 'c', t: 'claude', at: [3, 1] },
      { k: 'n3', t: 'note', at: [0, 2], params: { text: t('ai.pipes.n3MustCoverHoldsThe') } },
      { k: 'mc', t: 'cover', at: [1, 2], params: { terms: 'consent, privacy officer' } },
      { k: 's', t: 'scope', at: [2, 2], params: { profile: 'health' } },
      { k: 'a', t: 'answer', at: [3, 2] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 't'], ['t', 'f'], ['f', 'c'], ['c', 'mc'], ['mc', 's'], ['s', 'a']],
  },
  {
    id: 'health-patient', sector: 'health', title: t('ai.pipes.healthAPatientsDetailsAre'),
    who: t('ai.pipes.anyoneAtAClinic'), learn: t('ai.pipes.maskingNumbersAndStoppingA'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.theGuardMasksTheHealth') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.health.examples[2] } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['clinic-practice', 'hl7-fhir-r4', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'health' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'education-rubric', sector: 'education', title: t('ai.pipes.educationARubricGroundedIn'),
    who: t('ai.pipes.aTeacherOrALearning'), learn: t('ai.pipes.groundADraftInThe'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1ThePromptSaysRubric') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.education.examples[1] } },
      { k: 'o', t: 'ontology', at: [2, 0], params: { packs: ['school-practice', 'case-badges', 'dpv-pd'] } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'education' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2TheFrameAsksFor') } },
      { k: 'f', t: 'frame', at: [1, 1], params: { text: t('ai.pipes.fourLevelsEachTiedTo') } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 's', t: 'scope', at: [3, 1], params: { profile: 'education' } },
      { k: 'a', t: 'answer', at: [3, 2] },
    ],
    pipes: [['q', 'o'], ['o', 'g'], ['g', 'f'], ['f', 'c'], ['c', 's'], ['s', 'a']],
  },
  {
    id: 'education-student', sector: 'education', title: t('ai.pipes.educationAStudentsRecordStays'),
    who: t('ai.pipes.anyoneAtASchool'), learn: t('ai.pipes.maskingAStudentNumberIs'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.theGuardMasksTheStudent') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: SECTOR_PROFILES.education.examples[2] } },
      { k: 'w', t: 'words', at: [2, 0], params: { words: t('ai.pipes.samExample'), mode: 'mask' } },
      { k: 'g', t: 'guard', at: [3, 0], params: { profile: 'education' } },
      { k: 'c', t: 'claude', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'w'], ['w', 'g'], ['g', 'c'], ['c', 'a']],
  },
  {
    id: 'cove', sector: 'any', title: t('ai.pipes.chainOfVerificationASecond'),
    who: t('ai.pipes.anyoneWhoReliesOnFigures'), learn: t('ai.pipes.claimsBecomeQuestions'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.askTheFirstClaudeSelf') } },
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
    id: 'compare-engines', sector: 'any', title: t('ai.pipes.compareEnginesTitle'),
    who: t('ai.pipes.compareEnginesWho'), learn: t('ai.pipes.compareEnginesLearn'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.compareEnginesNote1') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.compareEnginesPrompt') } },
      { k: 'f', t: 'frame', at: [2, 0] },
      { k: 'c', t: 'claude', at: [3, 0] },
      { k: 'g', t: 'chatgpt', at: [3, 1] },
      { k: 'm', t: 'gemini', at: [3, 2] },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.compareEnginesNote2') } },
      { k: 'x', t: 'compare', at: [4, 1] },
      { k: 'a', t: 'answer', at: [5, 1] },
    ],
    pipes: [['q', 'f'], ['f', 'c'], ['f', 'g'], ['f', 'm'], ['c', 'x'], ['g', 'x'], ['m', 'x'], ['x', 'a']],
  },
  {
    id: 'facts-loop', sector: 'any', title: t('ai.pipes.yourFactsInClaudeOut'),
    who: t('ai.pipes.anyOrganisationWithRhizomeOn'), learn: t('ai.pipes.symbolicToNeuralAndBack'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.yourFactsRunsTheRacks') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.whatShouldOurBoardKnow') } },
      { k: 'fx', t: 'facts', at: [2, 0] },
      { k: 'f', t: 'frame', at: [3, 0], params: { text: t('ai.pipes.forTheBoardFiveShort') } },
      { k: 'c', t: 'claude', at: [1, 1] },
      { k: 'v', t: 'verify', at: [2, 1] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'fx'], ['fx', 'f'], ['f', 'c'], ['c', 'v'], ['v', 'a']],
  },
  /* Muse (stage 6): creative scenarios. set: 'muse' puts them on the Muse tab, not on Pipes. */
  {
    id: 'muse-oulipo', set: 'muse', sector: 'muse', title: t('ai.pipes.constraintDeckAVolunteerCall'),
    who: t('ai.pipes.aVolunteerCoordinator'), learn: t('ai.pipes.limitsSparkIdeas'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1PickTheLimitsThe') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.writeACallOutFor') } },
      { k: 'd', t: 'deck', at: [2, 0], params: { cards: ['plain', 'short', 'metaphor', 'you'], words: 50, theme: 'ocean' } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2CheckedOnTheWay') } },
      { k: 'c', t: 'claude', at: [3, 0] },
      { k: 'a', t: 'answer', at: [3, 1] },
    ],
    pipes: [['q', 'd'], ['d', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-box', set: 'muse', sector: 'muse', title: t('ai.pipes.possibilityBoxManyWaysTo'),
    who: t('ai.pipes.aCommsLeadAtA'), learn: t('ai.pipes.aSetProductOfOptions'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1TheBoxThreeDimensions') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.ideasForTellingPeopleAbout') } },
      { k: 'b', t: 'box', at: [2, 0], params: { pick: { Audience: 'teens', Channel: 'podcast', Tone: 'playful' } } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2TheMuseAtLevel') } },
      { k: 'r', t: 'role', at: [3, 0], params: { role: 'muse', level: 2 } },
      { k: 'c', t: 'claude', at: [3, 1] },
      { k: 'a', t: 'answer', at: [4, 0] },
    ],
    pipes: [['q', 'b'], ['b', 'r'], ['r', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-critic', set: 'muse', sector: 'muse', title: t('ai.pipes.criticAtLevel1Questions'),
    who: t('ai.pipes.aBoardWorkingOnIts'), learn: t('ai.pipes.theLowestRungOfThe'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1Level1Of5') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.ourDraftMissionWeLeverage') } },
      { k: 'r', t: 'role', at: [2, 0], params: { role: 'critic', level: 1 } },
      { k: 'c', t: 'claude', at: [1, 1] },
      { k: 'a', t: 'answer', at: [2, 1] },
    ],
    pipes: [['q', 'r'], ['r', 'c'], ['c', 'a']],
  },
  {
    id: 'muse-devil', set: 'muse', sector: 'muse', title: t('ai.pipes.devilsAdvocateAskedThreeTimes'),
    who: t('ai.pipes.aTeamDecidingOnA'), learn: t('ai.pipes.pointsEveryAnswerMakes'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1ArgueTheOtherSide') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.wePlanToMoveOur') } },
      { k: 'r', t: 'role', at: [2, 0], params: { role: 'devil', level: 2 } },
      { k: 'n2', t: 'note', at: [0, 1], params: { text: t('ai.pipes.n2AskedThreeTimesAgreement') } },
      { k: 'g', t: 'agree', at: [1, 1], params: { n: 3 } },
      { k: 'a', t: 'answer', at: [2, 1] },
    ],
    pipes: [['q', 'r'], ['r', 'g'], ['g', 'a']],
  },
  {
    id: 'muse-lipogram', set: 'muse', sector: 'muse', title: t('ai.pipes.lipogramNewsletterTitlesWithoutAn'),
    who: t('ai.pipes.anyoneNamingAThing'), learn: t('ai.pipes.anOddRuleForces'),
    blocks: [
      { k: 'n1', t: 'note', at: [0, 0], params: { text: t('ai.pipes.n1PlayALipogramLeaves') } },
      { k: 'q', t: 'prompt', at: [1, 0], params: { text: t('ai.pipes.suggestTitlesForOurSpring') } },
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
  if (k.type === 'deck') return checkDeck(k.params, answer).flatMap((c) => c.misses.map((m) => ({ line: m.line ?? '', why: `${c.label}: ${m.why}`, by: t('ai.pipes.constraintDeck') })));
  if (k.type === 'role') return checkRole(k.params.role, k.params.level, answer).map((m) => ({ line: m.line ?? '', why: m.why, by: t('ai.pipes.roleCard') }));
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
  out.answerSet = packets.map((p) => p.answerSet).find(Boolean) ?? null;
  out.answerBy = packets.map((p) => p.answerBy).find(Boolean) ?? null;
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

const COUNT_WORDS = new Set(['card', 'claim', 'concept', 'finding', 'flag', 'line', 'mask', 'masked', 'question', 'rule', 'term', 'thing', 'tie', 'triple', 'word']);
const plural = (n, one, many = `${one}s`) => (COUNT_WORDS.has(one) ? t(`ai.count.${one}`, { n }) : `${n} ${n === 1 ? one : many}`);

/**
 * Run the patch. `env` lends what the run can't do alone:
 *   packOf(id)       → an indexed ontology pack (async), or null
 *   facts(text, p)   → [finding lines] from your facts, or null when there are none (async)
 *   verify(lines)    → [{ ok, problems }] against your facts, or null
 *   answers          { [claude block id]: { prompt, text, status, note } }, what Claude said last time
 *   lanes            [{ provider, ready, why }] from GET /api/ai/compare: which engines this org can ask (alpha 0.10)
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
          say(p.text.trim() ? plural(p.text.trim().split(/\s+/).length, 'word') : t('ai.pipes.emptyTypeAPrompt'), p.text.trim() ? 'ok' : 'note');
          break;
        case 'ontology': {
          const packs = (await Promise.all((prm.packs ?? []).map((pid) => env.packOf?.(pid)))).filter(Boolean);
          if (!packs.length) { say(t('ai.pipes.noOntologyPluggedIn'), 'note'); break; }
          const onAnswer = p.answer != null;
          const tagged = tagAll(onAnswer ? p.answer : p.text, packs).flatMap(({ pack, tags }) => tags.map((tt) => { const c = pack.byId?.get(tt.id); return { pack: pack.id, short: pack.short ?? pack.name, id: tt.id, label: tt.label, path: tt.path, hits: tt.hits, via: tt.via, alt: (c?.alt ?? []).slice(0, 4), def: c?.def ?? '' }; }));
          if (onAnswer) {
            const before = new Set(p.concepts.map((c) => `${c.pack}:${c.id}`));
            const added = tagged.filter((c) => !before.has(`${c.pack}:${c.id}`));
            p.answerConcepts = tagged;
            if (added.length) note('note', t('ai.pipes.theAnswerBroughtInThe', { plural: plural(added.length, 'concept'), list: added.slice(0, 6).map((c) => c.label).join(', ') }));
            say(t('ai.pipes.answerNew', { plural: plural(tagged.length, 'concept'), n: added.length }), added.length ? 'note' : 'ok');
          } else {
            const seen = new Set(p.concepts.map((c) => `${c.pack}:${c.id}`));
            p.concepts.push(...tagged.filter((c) => !seen.has(`${c.pack}:${c.id}`)));
            say(plural(tagged.length, 'concept'));
          }
          break;
        }
        case 'guard': {
          const profile = SECTOR_PROFILES[prm.profile];
          if (!profile) { say(t('ai.pipes.pickASectorProfile'), 'note'); break; }
          const onAnswer = p.answer != null;
          const g = sectorGuard(onAnswer ? p.answer : p.text, profile, grouped(p.concepts));
          if (onAnswer) p.answer = g.safer; else p.text = g.safer;
          for (const hit of g.hits) note(hit.level, `${hit.why}${hit.level === 'mask' ? ` (${plural(Number(hit.found) || 1, 'masked')})` : ''}`);
          if (g.stopped) p.stopped = true;
          const masked = g.hits.filter((x) => x.level === 'mask').length;
          say(g.stopped ? t('ai.pipes.stoppedAPersonDecidesFirst') : masked ? t('ai.auto.pipes.applied', { plural: plural(masked, 'mask') }) : g.hits.length ? t('ai.pipes.aNoteToRead') : t('ai.pipes.nothingToHoldBack'), g.stopped ? 'stop' : masked ? 'mask' : g.hits.length ? 'note' : 'ok');
          break;
        }
        case 'rules': {
          const rules = env.rules ?? [];
          if (!rules.length) { say(t('ai.pipes.noAiPolicyRulesYet'), 'note'); break; }
          const onAnswer = p.answer != null;
          const r = checkText(rules, onAnswer ? p.answer : p.text, { concepts: onAnswer ? (p.answerConcepts ?? p.concepts) : p.concepts });
          if (!r.fired.length) { say(t('ai.auto.pipes.checkedNoneFired', { plural: plural(rules.length, 'rule') })); break; }
          const why = (f) => `“${f.title}” (${f.via === 'concept' ? t('ai.auto.pipes.byMeaning', { concept: f.concept }) : `“${f.word}”`})`;
          const by = (lv) => r.fired.filter((f) => f.level === lv);
          if (onAnswer) {
            for (const f of r.fired.filter((x) => x.level !== 'go')) p.flags.push({ line: '', why: `${RULE_LEVELS[f.level].word}: ${why(f)}`, by: t('ai.pipes.ruleCheck') });
            const n = r.fired.filter((x) => x.level !== 'go').length;
            say(n ? t('ai.auto.pipes.theAnswerRunsInto', { plural: plural(n, 'rule') }) : t('ai.pipes.onlyGreenRulesFired'), n ? 'note' : 'ok');
            break;
          }
          if (by('block').length) { p.stopped = true; note('stop', t('ai.pipes.yourAiPolicySaysDont', { list: by('block').map(why).join('; ') })); }
          if (by('stop').length) note('note', t('ai.pipes.dashisProxyWillHoldThis', { list: by('stop').map(why).join('; ') }));
          for (const f of by('go')) { const rule = rules.find((x) => x.id === f.id); note('note', `${t('ai.tpl.fineWithCare', { why: why(f) })}${rule?.safeguards ? `. ${rule.safeguards}` : ''}.`); }
          say(r.level === 'block' ? t('ai.pipes.stoppedByYourRules') : r.level === 'stop' ? t('ai.pipes.aPersonWillReviewIt') : t('ai.auto.pipes.fired', { plural: plural(by('go').length, t('ai.pipes.greenRule')) }), r.level === 'block' ? 'stop' : r.level === 'stop' ? 'note' : 'ok');
          break;
        }
        case 'words': {
          const words = String(prm.words ?? '').split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
          if (!words.length) { say(t('ai.pipes.noWordsYet'), 'note'); break; }
          const key = p.answer != null ? 'answer' : 'text';
          const found = words.filter((w) => new RegExp(`(?<![\\w])${escapeRe(w)}(?![\\w])`, 'i').test(p[key]));
          if (!found.length) { say(t('ai.pipes.noneOfTheWordsTurned')); break; }
          if (prm.mode === 'stop') { p.stopped = true; note('stop', t('ai.pipes.stoppedOn', { list: found.join(', ') })); say(t('ai.pipes.stoppedOn2', { plural: plural(found.length, 'word') }), 'stop'); break; }
          for (const w of found) p[key] = p[key].replace(new RegExp(`(?<![\\w])${escapeRe(w)}(?![\\w])`, 'gi'), '[removed]');
          note('mask', t('ai.pipes.masked', { list: found.join(', ') }));
          say(t('ai.auto.pipes.masked', { plural: plural(found.length, 'word') }), 'mask');
          break;
        }
        case 'frame': {
          const tt = String(prm.text ?? '').trim();
          if (tt) p.frames.push(tt);
          say(tt ? t('ai.pipes.addsAnInstruction') : t('ai.pipes.noInstructionYet'), tt ? 'ok' : 'note');
          break;
        }
        case 'ground': {
          const max = Number(prm.max) || 12;
          const by = grouped(p.concepts);
          if (!by.length) { say(t('ai.pipes.noConceptsReachHerePut'), 'note'); break; }
          const lines = by.map(({ pack, tags }) => `- ${tags[0].short}: ${tags.slice(0, max).map((tt) => tt.label).join('; ')}`);
          p.frames.push(t('ai.pipes.conceptsInPlayFromThe', { list: lines.join('\n') }));
          say(t('ai.pipes.names', { plural: plural(Math.min(p.concepts.length, max * by.length), 'concept') }));
          break;
        }
        case 'expand': {
          if (!p.concepts.length) { say(t('ai.pipes.noConceptsReachHerePut'), 'note'); break; }
          const up = Math.max(1, Number(prm.up) || 2);
          const lines = p.concepts.slice(0, 16).map((c) => {
            const broader = (c.path ?? []).slice(0, -1).slice(-up).reverse();
            const parts = [broader.length ? t('ai.auto.pipes.aKindOf', { join: broader.join(' › ') }) : '', prm.alt && c.alt?.length ? t('ai.auto.pipes.alsoCalled', { join: c.alt.join(', ') }) : ''].filter(Boolean);
            return parts.length ? `- ${c.label} (${c.short}): ${parts.join('; ')}` : null;
          }).filter(Boolean);
          if (!lines.length) { say(t('ai.pipes.nothingBroaderOrOtherNames'), 'note'); break; }
          p.frames.push(t('ai.pipes.whereTheseWordsSitIn', { list: lines.join('\n') }));
          say(t('ai.pipes.laddersFor', { plural: plural(lines.length, 'concept') }));
          break;
        }
        case 'triples': {
          if (!p.concepts.length) { say(t('ai.pipes.noConceptsReachHerePut'), 'note'); break; }
          const max = Math.max(4, Number(prm.max) || 24);
          const rows = [];
          for (const c of p.concepts) {
            rows.push(t('ai.auto.pipes.promptMentions', { label: c.label }));
            const path = c.path ?? [];
            if (path.length > 1) rows.push(`${c.label} | is a kind of | ${path[path.length - 2]}`);
            if (c.via) rows.push(t('ai.auto.pipes.isTheStandardTermFor', { label: c.label, x: c.hits?.[0] ?? c.label, via: c.via }));
          }
          const uniq = [...new Set(rows)].slice(0, max);
          p.frames.push(`A small knowledge graph of the prompt (subject | relation | object):\n${uniq.join('\n')}\nKeep to these relations; say so if the answer needs one that isn't here.`);
          say(plural(uniq.length, 'triple'));
          break;
        }
        case 'slice': {
          const g = await env.graph?.();
          if (!g?.facts) { say(t('ai.pipes.noGraphHereRhizomeIs'), 'note'); break; }
          const r = graphSlice(g.facts, p.text, { max: prm.max ?? 30, held: g.held ?? [], concepts: p.concepts });
          if (r.hidden) note('note', t('ai.pipes.keptOutHeldKnowledgeOr', { plural: plural(r.hidden, 'thing') }));
          if (!r.seeds.length) { say(t('ai.pipes.thePromptNamesNothingIn'), 'note'); break; }
          p.context.push(...r.lines);
          say(t('ai.auto.pipes.ofThings', { length: r.nodes.length, total: r.total, plural: plural(r.ties.length, 'tie') }));
          break;
        }
        case 'facts': {
          if (!env.facts) { say(t('ai.pipes.noFactsHereRhizomeIs'), 'note'); break; }
          const lines = await env.facts(p.text, prm);
          if (lines == null) { say(t('ai.pipes.noFactsHereRhizomeIs'), 'note'); break; }
          p.context.push(...lines);
          say(lines.length ? plural(lines.length, 'finding') : t('ai.pipes.nothingInYourFacts'), lines.length ? 'ok' : 'note');
          break;
        }
        case 'claude': case 'chatgpt': case 'gemini': {
          p.prompt = composePrompt(p);
          p.answerSet = null;
          const last = env.answers?.[id];
          const lane = env.lanes?.find((l) => l.provider === ENGINE_OF[b.type]);
          if (lane && !lane.ready) { p.answer = null; say(lane.why || t('ai.pipes.noKeyForThisEngine', { name: def.label }), 'stop'); break; }
          if (p.stopped) { p.answer = null; say(t('ai.pipes.wontSendABlockStopped'), 'stop'); break; }
          if (!p.text.trim()) { say(t('ai.pipes.nothingToSendYet'), 'note'); break; }
          if (!last) { say(t('ai.pipes.readyPressAsk'), 'note'); break; }
          if (last.status !== 'answered') { say(last.note ?? t('ai.pipes.notAnswered'), 'stop'); break; }
          p.answer = last.text;
          p.answerBy = { provider: ENGINE_OF[b.type], name: def.label, block: id };
          p.flags = [];
          applyKeeps(p);
          say(last.prompt === p.prompt ? t('ai.main.answered') : t('ai.pipes.answeredButThePromptHas'), last.prompt === p.prompt ? 'ok' : 'note');
          break;
        }
        case 'deck': {
          if (p.answer != null) {
            const r = checkDeck(prm, p.answer);
            for (const f of museChecks({ type: 'deck', params: prm }, p.answer)) p.flags.push(f);
            const kept = r.filter((c) => c.kept).length;
            say(r.length ? t('ai.pipes.keptOf', { kept, plural: plural(r.length, 'card') }) : t('ai.pipes.noCardsPicked'), !r.length ? 'note' : kept === r.length ? 'ok' : 'mask');
            break;
          }
          const asks = deckAsks(prm);
          if (!asks.length) { say(t('ai.pipes.pickACardOrTwo'), 'note'); break; }
          p.frames.push(t('ai.auto.pipes.constraintsToKeepTo', { join: asks.map((a) => `- ${a}`).join('\n') }));
          p.keep.push({ type: 'deck', params: structuredClone(prm) });
          say(t('ai.auto.pipes.forClaudeToKeep', { plural: plural(asks.length, 'card') }));
          break;
        }
        case 'box': {
          const dims = parseDims(prm.dims);
          const cov = coverage(dims, prm.explored ?? []);
          if (!dims.length) { say(t('ai.pipes.addADimensionNameOption'), 'note'); break; }
          const key = cellKey(dims, prm.pick);
          if (p.answer != null) { say(t('ai.auto.pipes.ofCellsExplored', { explored: cov.explored, total: cov.total })); break; }
          if (!key) { say(t('ai.pipes.pickOneOptionOnEach', { total: cov.total }), 'note'); break; }
          p.frames.push(cellAsk(dims, prm.pick));
          say(t('ai.auto.pipes.ofExplored', { key, explored: cov.explored, total: cov.total }));
          break;
        }
        case 'role': {
          const r = ROLES[prm.role] ?? ROLES.muse;
          const l = LADDER[Math.min(5, Math.max(1, Number(prm.level) || 2)) - 1];
          if (p.answer != null) {
            const fs = museChecks({ type: 'role', params: prm }, p.answer);
            p.flags.push(...fs);
            say(fs.length ? t('ai.auto.pipes.offLevel', { plural: plural(fs.length, 'line'), x: l.n }) : t('ai.auto.pipes.stayedOnLevel', { label: r.label, x: l.n }), fs.length ? 'mask' : 'ok');
            break;
          }
          p.frames.push(roleAsk(prm.role, prm.level));
          p.keep.push({ type: 'role', params: structuredClone(prm) });
          say(t('ai.auto.pipes.level', { label: r.label, x: l.n, toLowerCase: l.label.toLowerCase() }));
          break;
        }
        case 'agree': {
          p.prompt = composePrompt(p);
          const last = env.answers?.[id];
          const n = Math.min(5, Math.max(2, Number(prm.n) || 3));
          if (p.stopped) { p.answer = null; say(t('ai.pipes.wontSendABlockStopped'), 'stop'); break; }
          if (!p.text.trim()) { say(t('ai.pipes.nothingToSendYet'), 'note'); break; }
          if (!last) { say(t('ai.pipes.readyPressAskTimes', { n }), 'note'); break; }
          if (last.status !== 'answered' || !last.texts?.length) { say(last.note ?? t('ai.pipes.notAnswered'), 'stop'); break; }
          const a = agreement(last.texts);
          p.answer = last.texts[a.pick];
          p.answerSet = null;
          p.answerBy = { provider: 'anthropic', name: PROVIDERS.anthropic.name, block: id };
          p.flags = [];
          p.agreement = a;
          applyKeeps(p);
          note('note', `${last.texts.length} answers agree ${Math.round(a.score * 100)}%; the steadiest went on.`);
          if (a.low) p.flags.push({ line: '', why: t('ai.pipes.lowAgreementTheAnswersDiffer'), by: t('ai.pipes.agreement') });
          for (const l of a.lines) if (l.of && !l.backed) p.flags.push({ line: l.line, why: t('ai.pipes.onlyOneOfAnswersSays', { num: String(l.of + 1) }), by: t('ai.pipes.agreement') });
          const changed = last.prompt !== p.prompt;
          say(t('ai.auto.pipes.agree', { round: Math.round(a.score * 100), x: a.low ? t('ai.auto.pipes.aPersonShouldLook') : '', x2: changed ? t('ai.auto.pipes.butThePromptHasChanged') : '' }), a.low ? 'mask' : changed ? 'note' : 'ok');
          break;
        }
        case 'compare': {
          // Many engines in, one set of answers out (d, 2026-12-02). Each inlet is read on its own,
          // not merged, so every engine's answer is kept beside the others.
          const ins = patch.pipes.filter((x) => x.to === id && out[x.from]).map((x) => out[x.from]);
          const got = ins.filter((x) => x.answer != null);
          p.answerSet = null;
          if (ins.length < 2) { p.answer = null; say(t('ai.pipes.pipeTwoEnginesIn'), 'note'); break; }
          if (!got.length) { p.answer = null; say(ins.some((x) => x.stopped) ? t('ai.pipes.stoppedBeforeClaude') : t('ai.pipes.waitsForTheEngines', { n: ins.length }), ins.some((x) => x.stopped) ? 'stop' : 'note'); break; }
          const set = got.map((x, i) => ({ provider: x.answerBy?.provider ?? '', name: x.answerBy?.name ?? t('ai.pipes.answerNumber', { n: i + 1 }), text: x.answer, flags: x.flags ?? [], only: [] }));
          const only = linesOnlyIn(set.map((x) => x.text));
          set.forEach((x, i) => { x.only = only[i] ?? []; });
          const waiting = ins.length - got.length;
          p.flags = [];
          p.answerSet = set;
          if (set.length < 2) { p.answer = set[0].text; say(t('ai.pipes.oneAnswerSoFar', { n: waiting }), 'note'); break; }
          const a = agreement(set.map((x) => x.text));
          p.agreement = a;
          p.answer = set[a.pick].text;
          if (a.low) p.flags.push({ line: '', why: t('ai.pipes.lowAgreementTheAnswersDiffer'), by: def.label });
          for (const line of set[a.pick].only) p.flags.push({ line, why: t('ai.compare.onlyThisOne', { name: set[a.pick].name }).replace(/\s*:\s*$/, ''), by: def.label });
          note('note', t('ai.pipes.compareNote', { n: set.length, score: Math.round(a.score * 100), name: set[a.pick].name }));
          say(t('ai.pipes.compareSays', { n: set.length, score: Math.round(a.score * 100) }) + (waiting ? ` ${t('ai.pipes.stillWaiting', { n: waiting })}` : ''), a.low ? 'mask' : waiting ? 'note' : 'ok');
          break;
        }
        case 'scope': {
          const profile = SECTOR_PROFILES[prm.profile];
          if (!profile) { say(t('ai.pipes.pickASectorProfile'), 'note'); break; }
          if (p.answer == null) { say(t('ai.pipes.waitsForAnAnswer'), 'note'); break; }
          const flagged = scopeCheck(p.answer, profile).filter((l) => l.flags.length);
          for (const l of flagged) for (const f of l.flags) p.flags.push({ line: l.line, why: f.why, by: t('ai.pipes.scopeCheck') });
          say(flagged.length ? t('ai.auto.pipes.toLookAt', { plural: plural(flagged.length, 'line') }) : t('ai.pipes.nothingOutOfScope'), flagged.length ? 'mask' : 'ok');
          break;
        }
        case 'cover': {
          if (p.answer == null) { say(t('ai.pipes.waitsForAnAnswer'), 'note'); break; }
          const want = [...String(prm.terms ?? '').split(/[,\n]/).map((tt) => ({ label: tt.trim(), alt: [] })).filter((tt) => tt.label), ...(prm.fromConcepts ? p.concepts : [])];
          if (!want.length) { say(t('ai.pipes.noTermsToCover'), 'note'); break; }
          const low = p.answer.toLowerCase();
          const seen = new Set();
          const missing = want.filter((tt) => { const k = tt.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return ![tt.label, ...(tt.alt ?? [])].some((w) => low.includes(String(w).toLowerCase())); });
          for (const m of missing) p.flags.push({ line: '', why: t('ai.pipes.doesntCover', { label: m.label }), by: t('ai.pipes.mustCover') });
          say(missing.length ? t('ai.auto.pipes.missingOf', { plural: plural(missing.length, 'term'), size: seen.size }) : t('ai.pipes.coversAll', { size: seen.size }), missing.length ? 'mask' : 'ok');
          break;
        }
        case 'cove': {
          if (p.answer == null) { say(t('ai.pipes.waitsForAnAnswer'), 'note'); break; }
          const labels = p.concepts.map((c) => c.label.toLowerCase());
          const claims = p.answer.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((l) => l.length > 12)
            .filter((l) => /\d/.test(l) || /\b(?:v\.|vs\.?|s\.\s?\d|Act|Regulation|Code)\b/.test(l) || /\b[A-Z][a-z]+\s+[A-Z][a-z]+/.test(l) || labels.some((x) => l.toLowerCase().includes(x)))
            .slice(0, Math.max(1, Number(prm.max) || 6));
          if (!claims.length) { say(t('ai.pipes.noCheckableClaimsFound'), 'note'); break; }
          p.checking = p.answer;
          p.text = t('ai.auto.pipes.checkEachStatementOnIts', { join: claims.map((c, i) => `${i + 1}. ${c}`).join('\n') });
          p.frames = [];
          p.context = [];
          p.answer = null;
          p.flags = [];
          note('note', t('ai.pipes.turnedIntoQuestionsForA', { plural: plural(claims.length, 'claim') }));
          say(t('ai.auto.pipes.pipeIntoAClaude', { plural: plural(claims.length, 'question') }));
          break;
        }
        case 'plain': {
          if (p.answer == null) { say(t('ai.pipes.waitsForAnAnswer'), 'note'); break; }
          const sentences = p.answer.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => /\w/.test(x));
          const words = p.answer.match(/[A-Za-z’']+/g) ?? [];
          const syl = (w) => Math.max(1, (w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g) ?? []).length);
          const grade = words.length ? Math.max(0, 0.39 * (words.length / Math.max(1, sentences.length)) + 11.8 * (words.reduce((a, w) => a + syl(w), 0) / words.length) - 15.59) : 0;
          const aim = Number(prm.grade) || 8;
          for (const sn of sentences) if ((sn.match(/[A-Za-z’']+/g) ?? []).length > 25) p.flags.push({ line: sn.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''), why: t('ai.pipes.longSentenceTryTwo'), by: t('ai.pipes.plainWords') });
          const jargon = p.concepts.filter((c) => !['law-practice', 'clinic-practice', 'school-practice'].includes(c.pack) && c.label.split(/\s+/).length > 1 && p.answer.toLowerCase().includes(c.label.toLowerCase()));
          for (const j of jargon.slice(0, 4)) p.flags.push({ line: '', why: t('ai.pipes.usesTheStandardTermExplain', { label: j.label }), by: t('ai.pipes.plainWords') });
          p.grade = Math.round(grade * 10) / 10;
          say(t('ai.pipes.readingGradeAim', { grade: p.grade, aim }), p.grade > aim ? 'mask' : 'ok');
          break;
        }
        case 'verify': {
          if (p.answer == null) { say(t('ai.pipes.waitsForAnAnswer'), 'note'); break; }
          const lines = p.answer.split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 30);
          const res = env.verify?.(lines);
          if (!res) { say(t('ai.pipes.noFactsToCheckAgainst'), 'note'); break; }
          let n = 0;
          res.forEach((r, i) => { if (!r.ok) { n++; p.flags.push({ line: lines[i], why: r.problems.join('; ') || t('ai.pipes.notInYourFacts'), by: t('ai.pipes.verifier') }); } });
          say(n ? t('ai.auto.pipes.notInYourFacts', { plural: plural(n, 'line') }) : t('ai.pipes.everyNameChecksOut'), n ? 'mask' : 'ok');
          break;
        }
        case 'monitor': {
          const show = prm.show ?? 'auto';
          const what = show === 'prompt' ? composePrompt(p) : show === 'answer' || (show === 'auto' && p.answer != null) ? p.answer ?? '' : p.text;
          p.scoped = what;
          say(what ? `${plural(what.trim().split(/\s+/).filter(Boolean).length, 'word')}${p.stopped ? ` ${t('ai.auto.pipes.stopped')}` : ''}` : t('ai.pipes.nothingFlowingYet'), what ? (p.stopped ? 'stop' : 'ok') : 'note');
          break;
        }
        case 'answer':
          if (p.answerSet?.length > 1) { say(`${t('ai.pipes.answersN', { n: p.answerSet.length })} · ${plural(p.flags.length, 'flag')}`, p.flags.length ? 'mask' : 'ok'); break; }
          say(p.answer == null ? (p.stopped ? t('ai.pipes.stoppedBeforeClaude') : t('ai.pipes.noAnswerYet')) : `${plural(p.answer.split(/\n+/).filter((l) => l.trim()).length, 'line')} · ${plural(p.flags.length, 'flag')}`, p.answer == null ? 'note' : p.flags.length ? 'mask' : 'ok');
          break;
        default: say(t('ai.pipes.unknownBlock'), 'note');
      }
    } catch (err) {
      say(t('ai.pipes.couldntRun', { message: err.message }), 'stop');
    }
    out[id] = p;
  }
  return { out, summary };
}
