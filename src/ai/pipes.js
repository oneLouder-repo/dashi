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
];

/** Every kind of block. `ins`/`outs` are how many pipes can come in and go out (Infinity for many). */
export const BLOCKS = {
  prompt: { label: 'Prompt', group: 'Start', ins: 0, outs: Infinity, params: { text: '' }, blurb: 'What a person asks, in their own words. Every pipe starts here.' },
  note: { label: 'Note', group: 'Start', ins: 0, outs: 0, params: { text: '' }, blurb: 'A sticky note for the canvas. Nothing flows through it.' },
  ontology: { label: 'Ontology', group: 'Meaning', ins: Infinity, outs: Infinity, params: { packs: ['dpv-pd'] }, blurb: 'Finds the concepts the text touches. After Claude, it reads the answer instead and shows what the answer brought in.' },
  facts: { label: 'Your facts', group: 'Meaning', ins: Infinity, outs: Infinity, params: { narrator: true, verifier: true }, blurb: 'The rack’s Translator finds what in your organisation’s facts speaks to the text. Those findings travel on with the prompt.' },
  guard: { label: 'Sector guard', group: 'Filters', ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: 'A sector profile’s guard: masks numbers that identify people, and stops privileged or record-like material before it leaves.' },
  words: { label: 'Word filter', group: 'Filters', ins: Infinity, outs: Infinity, params: { words: '', mode: 'mask' }, blurb: 'Your own words or names: each one is masked, or the pipe stops when one turns up.' },
  frame: { label: 'Frame', group: 'Shape', ins: Infinity, outs: Infinity, params: { text: 'Answer in plain words, in short lines.' }, blurb: 'Adds an instruction for Claude: who it’s for, how long, what to avoid.' },
  ground: { label: 'Ground in concepts', group: 'Shape', ins: Infinity, outs: Infinity, params: { max: 12 }, blurb: 'Tells Claude which concepts are in play, so the answer stays in your vocabulary and says when it steps outside.' },
  claude: { label: 'Claude', group: 'Claude', ins: Infinity, outs: Infinity, params: {}, blurb: 'The prompt that reaches here goes to Claude through Dashi’s proxy: checked, recorded, held for review when it needs it. Press Ask to send it.' },
  scope: { label: 'Scope check', group: 'Answer', ins: Infinity, outs: Infinity, params: { profile: 'law' }, blurb: 'Reads the answer line by line and flags what a professional should look at: advice, doses, diagnoses, citations.' },
  verify: { label: 'Verifier', group: 'Answer', ins: Infinity, outs: Infinity, params: {}, blurb: 'Checks the names and ties in the answer against your facts. A line that names something not in your facts is flagged.' },
  answer: { label: 'Answer', group: 'Answer', ins: Infinity, outs: 0, params: {}, blurb: 'Where a person reads the answer, with every flag from the blocks before it.' },
};
export const GROUPS = ['Start', 'Meaning', 'Filters', 'Shape', 'Claude', 'Answer'];

export const emptyPacket = () => ({ text: '', concepts: [], context: [], frames: [], notes: [], stopped: false, prompt: '', answer: null, flags: [] });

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
  if (kind === 'law' || kind === 'health') {
    row(['prompt', 'ontology', 'guard', 'ground', 'frame', 'claude', 'scope', 'answer'], {
      prompt: { text: q }, ontology: { packs: profile.packs }, guard: { profile: kind }, scope: { profile: kind },
      frame: { text: kind === 'law' ? 'Write for a lawyer who reviews it before anyone relies on it.' : 'Write for a clinician who reviews it before anyone relies on it.' },
    });
  } else {
    row(['prompt', 'facts', 'frame', 'claude', 'verify', 'answer'], { prompt: { text: q } });
  }
  return p;
}

/* ------------------------------------------------------------ the run */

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
          const tagged = tagAll(onAnswer ? p.answer : p.text, packs).flatMap(({ pack, tags }) => tags.map((t) => ({ pack: pack.id, short: pack.short ?? pack.name, id: t.id, label: t.label, path: t.path, hits: t.hits, via: t.via })));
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
          say(last.prompt === p.prompt ? 'Answered' : 'Answered, but the prompt has changed since', last.prompt === p.prompt ? 'ok' : 'note');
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
