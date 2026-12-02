/**
 * Weaves (final AI stage 7, d 2026-11-30): a saved pipe, signed off by an AI
 * lead, that can travel to other parts of Dashi. A Teach block runs one on a
 * learner's words; the command box opens one with what you typed; a rack
 * module runs one on Rhizome's findings.
 *
 *   weave { id, name, purpose, patch: { blocks, pipes }, hash, by, at,
 *           signedBy, signedAt, signedHash, helper: boolean, rack: boolean }
 *
 * A sign-off is for one version: change the pipe and the hash moves, so the
 * weave needs signing again before it can be used anywhere.
 *
 * Teach is the careful case (d: "be extra careful that Teach authors know a
 * Claude tool is open to the wild"). A Weave block runs only when every one
 * of these holds, and teachGate says which don't:
 *   - the weave is signed off, and the block carries that signed version
 *   - the author has ticked "I understand learners' text goes to Claude"
 *   - the course's AI switch is on (a kill switch per course)
 *   - the course has runs left (a cap per course)
 *   - on an open course (Open offering, or a cart from the Lyceum) an AI lead
 *     has signed it off again for that use
 * Learners' words are always masked for personal details first (redact), and
 * learners see a notice before they type.
 *
 * Pure, apart from runWeave, which asks through the `ask` it is given.
 */
import { runPipes, flowOrder, BLOCKS, ASKS, ENGINE_OF } from './pipes.js';
import { redact } from './literacy.js';
import { weaveHash } from './weaveGate.js';
import { t } from '../i18n/index.js';

export { helperOf, matchHelper, usable, weaveIntents } from './weaveGate.js';
export { weaveHash, isSigned, RUN_CAP_DEFAULT, LEARNER_NOTICE, isOpenCourse, courseAi, teachGate, weaveIssues, weaveForLyceum } from './weaveGate.js';

const ASKERS = ASKS;
/** A pipe as a new weave (a copy: later changes to the canvas don't touch it). */
export function makeWeave(patch, { id = `wv-${Date.now().toString(36)}`, name = t('ai.weaves.untitledWeave'), purpose = '', by = null, at = new Date().toISOString() } = {}) {
  const clean = { blocks: structuredClone(patch?.blocks ?? []), pipes: structuredClone(patch?.pipes ?? []) };
  return { id, name: String(name).trim() || t('ai.weaves.untitledWeave'), purpose: String(purpose).trim(), patch: clean, hash: weaveHash(clean), by, at, signedBy: null, signedAt: null, signedHash: null, helper: false, rack: false };
}

/** Put a new version of the pipe in a weave. Its sign-off stops counting until someone signs again. */
export function updateWeave(w, patch) {
  const clean = { blocks: structuredClone(patch?.blocks ?? []), pipes: structuredClone(patch?.pipes ?? []) };
  return { ...w, patch: clean, hash: weaveHash(clean) };
}

export const signOff = (w, who, at = new Date().toISOString()) => ({ ...w, signedBy: who, signedAt: at, signedHash: w.hash });
/** What a weave does, in plain numbers: how many times it asks Claude for one run, and whether it has a prompt to start from. */
export function weaveFacts(w) {
  const blocks = w?.patch?.blocks ?? [];
  const asks = blocks.reduce((n, b) => n + (ASKS.has(b.type) && b.type !== 'agree' ? 1 : b.type === 'agree' ? Math.min(5, Math.max(2, Number(b.params?.n) || 3)) : 0), 0);
  return { asks, prompts: blocks.filter((b) => b.type === 'prompt').length, blocks: blocks.filter((b) => b.type !== 'note').map((b) => BLOCKS[b.type]?.label ?? b.type) };
}

/** The weave's pipe with someone's words as its first Prompt. → a patch (a copy). */
export function withInput(w, text) {
  const patch = structuredClone(w.patch);
  const first = flowOrder(patch).map((id) => patch.blocks.find((b) => b.id === id)).find((b) => b?.type === 'prompt');
  if (first) first.params = { ...first.params, text: String(text ?? '') };
  return patch;
}

/**
 * Run a weave on someone's words: the symbolic blocks run at once, and each
 * Claude (or Agreement) block asks in flow order through `ask`, so a second
 * Claude sees the first one's answer. Nothing is sent once a block stops it.
 * → { status: 'answered' | 'stopped' | 'held' | 'blocked' | 'failed' | 'empty', answer, flags, notes, asked, note }
 */
/**
 * @param {any} w @param {string} text
 * @param {{ ask: (q: any) => Promise<{ request: any }>, env?: any, mask?: boolean, purpose?: string, plugin?: string, task?: string }} o
 */
export async function runWeave(w, text, { ask, env = {}, mask = true, purpose = '', plugin = 'ai', task = 'weave' }) {
  const input = mask ? redact(text) : String(text ?? '');
  if (!input.trim()) return { status: 'empty', answer: null, flags: [], notes: [], asked: 0, note: t('ai.weaves.nothingToSendYet') };
  const patch = withInput(w, input);
  const answers = {};
  let asked = 0;
  for (let round = 0; round < 12; round++) {
    const r = await runPipes(patch, { ...env, answers });
    const next = flowOrder(patch).find((id) => ASKERS.has(patch.blocks.find((b) => b.id === id)?.type) && !answers[id]);
    const p = next && r.out[next];
    if (!next || !p || p.stopped || !p.prompt.trim()) return finish(r, patch, asked, next && p?.stopped ? 'stopped' : null);
    const b = patch.blocks.find((x) => x.id === next);
    const n = b.type === 'agree' ? Math.min(5, Math.max(2, Number(b.params?.n) || 3)) : 1;
    const texts = [];
    for (let i = 0; i < n; i++) {
      const { request } = await ask({ prompt: p.prompt, purpose: purpose || t('ai.weaves.weave', { name: w.name }), plugin, task, ...(ENGINE_OF[b.type] !== 'anthropic' ? { provider: ENGINE_OF[b.type], acceptTerms: !!b.params?.terms } : {}) });
      asked++;
      if (request.status !== 'answered') return { status: request.status ?? 'failed', answer: null, flags: [], notes: p.notes, asked, note: request.status === 'held' ? t('ai.weaves.aPersonWillLookAt') : request.status === 'blocked' ? t('ai.weaves.dashisChecksStoppedThis') : (request.note ?? t('ai.pipesUi.claudeCouldntAnswerTryAgain')) };
      texts.push(request.reply ?? '');
    }
    answers[next] = { prompt: p.prompt, text: texts[0], texts, status: 'answered' };
  }
  return { status: 'failed', answer: null, flags: [], notes: [], asked, note: t('ai.weaves.theWeaveWentRoundToo') };
}

/** The packet a person reads: the first Answer block's, else the last block with an answer. */
function finish(r, patch, asked, stopped) {
  const order = flowOrder(patch);
  const answerBlock = order.find((id) => patch.blocks.find((b) => b.id === id)?.type === 'answer' && r.out[id]?.answer != null);
  const last = answerBlock ?? [...order].reverse().find((id) => r.out[id]?.answer != null);
  const p = last ? r.out[last] : null;
  if (stopped || !p) {
    const all = Object.values(r.out);
    return { status: stopped || all.some((x) => x.stopped) ? 'stopped' : 'empty', answer: null, flags: [], notes: all.flatMap((x) => x.notes).filter((n) => n.level === 'stop' || n.level === 'mask'), asked, note: stopped ? t('ai.weaves.aBlockInTheWeave') : t('ai.weaves.theWeaveHasNoClaude') };
  }
  return { status: 'answered', answer: p.answer, flags: p.flags, notes: p.notes, asked, note: '' };
}

