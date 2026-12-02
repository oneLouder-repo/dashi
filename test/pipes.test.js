// NS AI Lab › Pipes: blocks, pipes and the run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankPipes, addBlock, pipe, unpipe, removeBlock, flowOrder, starter, runPipes, composePrompt, cantPipe, readsOf, carries, wireInfo, insertBetween, boundsOf, emptyPacket } from '../src/ai/pipes.js';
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

test('pipes: every scenario loads, runs without errors, and keeps blocks clear of each other', async () => {
  const { SCENARIOS, loadScenario } = await import('../src/ai/pipes.js');
  for (const sc of SCENARIOS) {
    const p = loadScenario(sc.id);
    assert.equal(p.pipes.length, sc.pipes.length, `${sc.id}: every pipe joins`);
    const spots = new Set(p.blocks.map((b) => `${b.x},${b.y}`));
    assert.equal(spots.size, p.blocks.length, `${sc.id}: no two blocks on one spot`);
    const { summary } = await runPipes(p, { packOf, answers: {} });
    assert.ok(!Object.values(summary).some((x) => /Couldn’t run/.test(x.text)), `${sc.id} runs`);
  }
});

test('pipes: concept ladder, triples, must cover, plain words and self-check', async () => {
  const p = blankPipes();
  const q = addBlock(p, 'prompt', 0, 0, { text: 'Draft a retainer letter for a will and power of attorney.' });
  const o = addBlock(p, 'ontology', 0, 0, { packs: ['law-practice', 'sali-lmss'] });
  const x = addBlock(p, 'expand'), t = addBlock(p, 'triples'), c = addBlock(p, 'claude');
  const mc = addBlock(p, 'cover', 0, 0, { terms: 'fees', fromConcepts: false });
  const pw = addBlock(p, 'plain', 0, 0, { grade: 8 });
  const cv = addBlock(p, 'cove');
  const c2 = addBlock(p, 'claude');
  for (const [a, z] of [[q, o], [o, x], [x, t], [t, c], [c, mc], [mc, pw], [pw, cv], [cv, c2]]) assert.equal(pipe(p, a.id, z.id), true);
  const first = await runPipes(p, { packOf, answers: {} });
  assert.match(first.out[c.id].prompt, /Where these words sit/);
  assert.match(first.out[c.id].prompt, /prompt \| mentions \|/);
  const reply = 'A retainer letter sets out the work, the fees and who is the client.\nThe limitation period in Nova Scotia is 2 years under the Limitation of Actions Act, which the lawyer should confirm before the client relies on it in any way at all for their matter.';
  const { out, summary } = await runPipes(p, { packOf, answers: { [c.id]: { prompt: first.out[c.id].prompt, status: 'answered', text: reply } } });
  assert.match(summary[mc.id].text, /Covers all 1/);
  assert.ok(out[pw.id].flags.some((f) => /Long sentence/.test(f.why)));
  assert.ok(out[pw.id].grade > 8);
  assert.match(out[cv.id].text, /^Check each statement/);
  assert.match(out[cv.id].text, /2 years/);
  assert.equal(out[cv.id].answer, null, 'the second Claude gets questions, not the old answer');
  assert.match(out[c2.id].prompt, /true, false or not sure/);
});

test('pipes: a scope shows what flows and passes it on; reach finds what a block feeds', async () => {
  const { reach } = await import('../src/ai/pipes.js');
  const p = blankPipes();
  const q = addBlock(p, 'prompt', 0, 0, { text: 'Hello there' });
  const f = addBlock(p, 'frame', 0, 0, { text: 'Be brief.' });
  const m = addBlock(p, 'monitor', 0, 0, { show: 'prompt' });
  const c = addBlock(p, 'claude'), a = addBlock(p, 'answer');
  for (const [x, z] of [[q, f], [f, m], [m, c], [c, a]]) pipe(p, x.id, z.id);
  const r1 = await runPipes(p, {});
  assert.equal(r1.out[m.id].scoped, 'Hello there\n\nBe brief.');
  assert.equal(r1.out[c.id].prompt, r1.out[m.id].scoped, 'the scope changes nothing');
  assert.deepEqual([...reach(p, q.id)].sort(), [f.id, m.id, c.id, a.id].sort());
  assert.ok(reach(p, a.id, { up: true }).has(c.id));
  m.params.show = 'auto';
  const r2 = await runPipes(p, {});
  assert.equal(r2.out[m.id].scoped, 'Hello there');
});

test('pipes: the education student scenario masks the number and stops before Claude', async () => {
  const { loadScenario } = await import('../src/ai/pipes.js');
  const p = loadScenario('education-student');
  const { out } = await runPipes(p, { packOf, answers: {} });
  const claude = p.blocks.find((b) => b.type === 'claude' || b.t === 'claude');
  assert.equal(out[claude.id].stopped, true);
});

test('pipes v3: typed ports say what a pipe carries and warn when the far end can’t use it yet', () => {
  const p = blankPipes();
  const a = addBlock(p, 'prompt'), o = addBlock(p, 'ontology'), s = addBlock(p, 'scope'), c = addBlock(p, 'claude'), z = addBlock(p, 'answer');
  assert.equal(readsOf('scope'), 'answer');
  assert.equal(readsOf('claude'), 'prompt');
  assert.equal(readsOf('frame'), 'any');
  pipe(p, a.id, o.id);
  pipe(p, o.id, s.id);
  assert.equal(carries(p, o.id), 'prompt');
  const early = wireInfo(p, o.id, s.id, { ...emptyPacket(), text: 'What do we owe the client?', concepts: [{}, {}] });
  assert.equal(early.kind, 'prompt');
  assert.match(early.warn, /no Claude block feeds this pipe/);
  assert.deepEqual(early.counts, [[6, 'word'], [2, 'concept']]);
  assert.match(early.does, /advice, doses/);
  unpipe(p, o.id, s.id);
  pipe(p, o.id, c.id);
  pipe(p, c.id, s.id);
  pipe(p, s.id, z.id);
  assert.equal(carries(p, s.id), 'answer');
  assert.equal(wireInfo(p, c.id, s.id).warn, '');
  assert.equal(wireInfo(p, s.id, z.id).kind, 'answer');
});

test('pipes v3: insert a block in the middle of a pipe', () => {
  const p = blankPipes();
  const a = addBlock(p, 'prompt', 0, 0), c = addBlock(p, 'claude', 400, 0);
  pipe(p, a.id, c.id);
  const g = insertBetween(p, a.id, c.id, 'guard');
  assert.equal(typeof g, 'object');
  assert.equal(g.x, 200);
  assert.deepEqual(p.pipes.map((x) => `${x.from}>${x.to}`).sort(), [`${a.id}>${g.id}`, `${g.id}>${c.id}`].sort());
  assert.match(String(insertBetween(p, a.id, c.id, 'frame')), /isn’t here/);
  assert.match(String(insertBetween(p, a.id, g.id, 'note')), /can’t sit in the middle/);
  assert.deepEqual(boundsOf(p, 200, () => 100), { x: 0, y: 0, w: 600, h: 160 });
});

test('pipes: the Rule check block stops on a Red rule, notes Amber and Green, and flags the answer', async () => {
  const { compileRules } = await import('../src/ai/rulecheck.js');
  const rules = compileRules({ collections: { rules: {
    r1: { id: 'r1', useCase: 'Donor lists', light: 'Red', words: 'donor list' },
    r2: { id: 'r2', useCase: 'Grant reports', light: 'Green', words: 'grant report', safeguards: 'Check every figure' },
    r3: { id: 'r3', useCase: 'Hiring', light: 'Amber', words: 'applicant' },
  } } });
  const p = blankPipes();
  const a = addBlock(p, 'prompt', 0, 0, { text: 'Turn our donor list into a grant report.' }), r = addBlock(p, 'rules'), c = addBlock(p, 'claude'), r2 = addBlock(p, 'rules'), z = addBlock(p, 'answer');
  pipe(p, a.id, r.id); pipe(p, r.id, c.id); pipe(p, c.id, r2.id); pipe(p, r2.id, z.id);
  const one = await runPipes(p, { rules, answers: {} });
  assert.equal(one.out[r.id].stopped, true);
  assert.equal(one.summary[r.id].level, 'stop');
  assert.ok(one.out[r.id].notes.some((n) => /Check every figure/.test(n.msg)));
  p.blocks[0].params.text = 'Draft the grant report.';
  const two = await runPipes(p, { rules, answers: { [c.id]: { text: 'We screened every applicant.', status: 'answered' } } });
  assert.equal(two.out[r.id].stopped, false);
  assert.ok(two.out[z.id].flags.some((f) => f.by === 'Rule check' && /Hold for a person/.test(f.why)));
  assert.equal((await runPipes(p, { answers: {} })).summary[r.id].level, 'note');
});

test('pipes: the Graph slice block sends only the part of the graph the prompt names, held things kept out', async () => {
  const facts = { entities: {
    a: { id: 'a', type: 'actor', name: 'Harbour Food Bank', attrs: {} }, b: { id: 'b', type: 'actor', name: 'Northshore Library', attrs: {} },
    s: { id: 's', type: 'asset', name: 'Staff salaries', attrs: { sensitivity: 'restricted' } },
  }, relations: [{ from: 'a', rel: 'works with', to: 'b' }, { from: 'a', rel: 'pays', to: 's' }] };
  const p = blankPipes();
  const a = addBlock(p, 'prompt', 0, 0, { text: 'Who does Harbour Food Bank work with?' }), g = addBlock(p, 'slice');
  pipe(p, a.id, g.id);
  const r = await runPipes(p, { graph: async () => ({ facts, held: [] }), answers: {} });
  assert.ok(r.out[g.id].context.includes('Harbour Food Bank | works with | Northshore Library'));
  assert.ok(!r.out[g.id].context.join(' ').includes('salaries'));
  assert.ok(r.out[g.id].notes.some((n) => /kept out/.test(n.msg)));
  assert.match(r.summary[g.id].text, /2 of 3 things, 1 tie/);
  assert.equal((await runPipes(p, { answers: {} })).summary[g.id].level, 'note');
});

test('pipes: the Agreement block asks a few times, sends the steadiest answer on and flags what only one says', async () => {
  const p = blankPipes();
  const a = addBlock(p, 'prompt', 0, 0, { text: 'What does the food bank do?' }), g = addBlock(p, 'agree'), z = addBlock(p, 'answer');
  pipe(p, a.id, g.id); pipe(p, g.id, z.id);
  assert.equal(readsOf('agree'), 'prompt');
  assert.equal(carries(p, g.id), 'answer');
  assert.match((await runPipes(p, { answers: {} })).summary[g.id].text, /press Ask 3 times/);
  const prompt = (await runPipes(p, { answers: {} })).out[g.id].prompt;
  const same = ['- The food bank serves 400 families a week.\n- Volunteers sort donations on Tuesdays.', '- The food bank serves about 400 families each week.\n- Volunteers sort donations on Tuesdays.', '- Around 400 families a week use the food bank.\n- Volunteers sort donations every Tuesday.'];
  const one = await runPipes(p, { answers: { [g.id]: { prompt, texts: same, status: 'answered' } } });
  assert.equal(one.summary[g.id].level, 'ok');
  assert.ok(same.includes(one.out[z.id].answer));
  assert.ok(!one.out[z.id].flags.length);
  const differ = ['The makerspace opened in 2019.\nIt is funded by the Harbour Foundation.', 'The makerspace opened in 2021 with city money.', 'Teens run a coding club on Fridays.'];
  const two = await runPipes(p, { answers: { [g.id]: { prompt, texts: differ, status: 'answered' } } });
  assert.equal(two.summary[g.id].level, 'mask');
  assert.ok(two.out[z.id].flags.some((f) => /Low agreement/.test(f.why)));
  assert.ok(two.out[z.id].flags.some((f) => /Only one of 3/.test(f.why)));
});

test('pipes: engine blocks and Compare (alpha 0.10): many answers in, one set out', async () => {
  const { loadScenario } = await import('../src/ai/pipes.js');
  const p = loadScenario('compare-engines');
  const id = (t) => p.blocks.find((b) => b.type === t).id;
  const [c, g, m, x, a] = ['claude', 'chatgpt', 'gemini', 'compare', 'answer'].map(id);
  const lanes = [{ provider: 'anthropic', ready: true }, { provider: 'openai', ready: true }, { provider: 'google', ready: false, why: 'Add your Gemini key to compare.' }];
  const first = await runPipes(p, { lanes, answers: {} });
  assert.equal(first.summary[m].level, 'stop', 'Gemini without a key says so');
  assert.match(first.summary[m].text, /Gemini key/);
  assert.equal(first.out[x].answer, null);
  assert.equal(first.out[c].prompt, first.out[g].prompt, 'every engine gets the same checked prompt');
  const prompt = first.out[c].prompt;
  const answers = {
    [c]: { prompt, status: 'answered', text: 'Our AI policy keeps private details out of prompts.\nA person checks every answer before it is used.' },
    [g]: { prompt, status: 'answered', text: 'Our AI policy keeps private details out of prompts.\nThe board reviews the policy every spring season.' },
  };
  const { out, summary } = await runPipes(p, { lanes, answers });
  assert.equal(out[x].answerSet.length, 2);
  assert.deepEqual(out[x].answerSet.map((s) => s.name), ['Claude', 'ChatGPT']);
  assert.ok(out[x].answerSet[1].only.some((l) => /board reviews/.test(l)), 'a line only one engine said is listed');
  assert.match(summary[x].text, /2 answers/);
  assert.match(summary[x].text, /still to come/, 'Gemini is still counted as waiting');
  assert.equal(out[a].answerSet.length, 2, 'the Answer block gets the whole set');
  assert.match(summary[a].text, /2 answers/);
  const one = await runPipes(p, { lanes, answers: { [c]: answers[c] } });
  assert.equal(one.out[x].answerSet.length, 1);
  assert.equal(one.summary[x].level, 'note');
});
