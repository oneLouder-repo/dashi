// NS AI Lab › Pipes: blocks, pipes and the run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankPipes, addBlock, pipe, unpipe, removeBlock, flowOrder, starter, runPipes, composePrompt, cantPipe } from '../src/ai/pipes.js';
import { CATALOGUE, indexPack, SECTOR_PROFILES } from '../src/ai/ontology.js';

const packs = new Map();
const packOf = async (id) => {
  if (!packs.has(id)) { const e = CATALOGUE.find((c) => c.id === id); packs.set(id, e?.load ? indexPack(await e.load()) : null); }
  return packs.get(id);
};

test('pipes: join, refuse loops and doubles, flow in order', () => {
  const p = blankPipes();
  const a = addBlock(p, 'prompt'), b = addBlock(p, 'frame'), c = addBlock(p, 'claude'), n = addBlock(p, 'note');
  assert.equal(pipe(p, a.id, b.id), true);
  assert.equal(pipe(p, b.id, c.id), true);
  assert.match(String(pipe(p, c.id, a.id)), /doesn’t take anything in/);
  assert.match(String(pipe(p, c.id, b.id)), /loop/);
  assert.match(String(pipe(p, a.id, b.id)), /already/);
  assert.match(cantPipe(p, n.id, c.id), /nothing to send/);
  assert.deepEqual(flowOrder(p).filter((id) => id !== n.id), [a.id, b.id, c.id]);
  unpipe(p, a.id, b.id);
  assert.equal(p.pipes.length, 1);
  removeBlock(p, b.id);
  assert.equal(p.pipes.length, 0);
});

test('pipes: the health starter masks the health card and stops a named patient before Claude', async () => {
  const q = SECTOR_PROFILES.health.examples[2];
  const p = starter('health', q);
  const { out, summary } = await runPipes(p, { packOf, answers: {} });
  const byType = (t) => p.blocks.find((b) => b.type === t).id;
  const guarded = out[byType('guard')];
  assert.ok(!guarded.text.includes('1234 567 890'), 'the health card is masked');
  assert.ok(guarded.text.includes('[health card]'));
  assert.equal(guarded.stopped, true);
  assert.equal(summary[byType('claude')].level, 'stop');
  assert.equal(out[byType('answer')].answer, null);
});

test('pipes: an answer flows on to the scope check and the Answer block', async () => {
  const p = starter('health', 'Write a plain-language handout on what to bring to a diabetes check-up.');
  const cl = p.blocks.find((b) => b.type === 'claude').id;
  const first = await runPipes(p, { packOf, answers: {} });
  const prompt = first.out[cl].prompt;
  assert.match(prompt, /Concepts in play/);
  assert.match(prompt, /clinician/);
  const answers = { [cl]: { prompt, status: 'answered', text: '- Bring your glucose meter.\n- Start 500 mg of metformin twice a day.' } };
  const { out, summary } = await runPipes(p, { packOf, answers });
  const ans = out[p.blocks.find((b) => b.type === 'answer').id];
  assert.equal(ans.flags.length, 1);
  assert.match(ans.flags[0].why, /dose/);
  assert.equal(summary[cl].text, 'Answered');
});

test('pipes: word filter masks or stops; facts and frames reach the prompt', async () => {
  const p = blankPipes();
  const a = addBlock(p, 'prompt', 0, 0, { text: 'Ask Jordan Example about the Harbour grant.' });
  const w = addBlock(p, 'words', 0, 0, { words: 'Jordan Example', mode: 'mask' });
  const f = addBlock(p, 'facts');
  const fr = addBlock(p, 'frame', 0, 0, { text: 'For the board.' });
  const c = addBlock(p, 'claude');
  pipe(p, a.id, w.id); pipe(p, w.id, f.id); pipe(p, f.id, fr.id); pipe(p, fr.id, c.id);
  const { out } = await runPipes(p, { facts: async () => ['Harbour grant: $40,000 (Example)'] });
  assert.equal(out[w.id].text, 'Ask [removed] about the Harbour grant.');
  assert.match(out[c.id].prompt, /1\. Harbour grant/);
  assert.match(out[c.id].prompt, /For the board\.$/);
  assert.equal(composePrompt(out[c.id]), out[c.id].prompt);
  w.params.mode = 'stop';
  const again = await runPipes(p, {});
  assert.equal(again.out[c.id].stopped, true);
});
