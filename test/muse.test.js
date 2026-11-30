// weaveAI › Muse: constraint deck, possibility box, role cards with an autonomy ladder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckAsks, checkDeck, parseDims, boxSize, cellKey, coverage, nextCell, roleAsk, checkRole, LADDER, ROLES } from '../src/ai/muse.js';
import { blankPipes, addBlock, pipe, runPipes, markExplored, SCENARIOS, loadScenario, BLOCKS } from '../src/ai/pipes.js';

test('muse: the constraint deck asks for each card and checks what comes back', () => {
  const prm = { cards: ['plain', 'short', 'metaphor', 'you', 'mention'], words: 20, theme: 'ocean', mention: 'Harbour Food Bank' };
  assert.equal(deckAsks(prm).length, 5);
  const good = checkDeck(prm, 'You could be the tide that lifts Saturday mornings at Harbour Food Bank. Come help.');
  assert.ok(good.every((c) => c.kept), JSON.stringify(good));
  const bad = checkDeck(prm, 'We leverage synergies to empower stakeholders across our whole network every single Saturday morning, all year round, for local families in need.');
  const missed = Object.fromEntries(bad.map((c) => [c.card, c.kept]));
  assert.deepEqual(missed, { plain: false, short: false, metaphor: false, you: false, mention: false });
  assert.match(checkDeck({ cards: ['lipogram'], letter: 'e' }, 'Spring in our plot')[0].misses.length ? 'x' : 'kept', /kept/);
  assert.match(checkDeck({ cards: ['lipogram'], letter: 'e' }, 'Seeds of spring')[0].misses[0].why, /Seeds/);
  assert.equal(checkDeck({ cards: ['lines'], lines: 3 }, '- a\n- b\n- c')[0].kept, true);
  assert.equal(deckAsks({ cards: ['mention'], mention: '' }).length, 0, 'an empty Must mention asks nothing');
});

test('muse: the possibility box is a set product, counts what was explored and spreads the next pick', () => {
  const dims = parseDims('Audience: parents, teens, elders\nChannel: poster, podcast\nnot a dimension\nTone: warm');
  assert.deepEqual(dims.map((d) => d.name), ['Audience', 'Channel', 'Tone']);
  assert.equal(boxSize(dims), 6);
  assert.equal(cellKey(dims, { Audience: 'teens', Channel: 'podcast', Tone: 'warm' }), 'teens | podcast | warm');
  assert.equal(cellKey(dims, { Audience: 'teens' }), '');
  const explored = ['parents | poster | warm', 'teens | poster | warm', 'nonsense'];
  const cov = coverage(dims, explored);
  assert.equal(cov.explored, 2);
  assert.equal(cov.byDim[1].options[0].n, 2);
  assert.deepEqual(nextCell(dims, explored), { Audience: 'elders', Channel: 'podcast', Tone: 'warm' });
  const all = ['parents', 'teens', 'elders'].flatMap((a) => ['poster', 'podcast'].map((c) => `${a} | ${c} | warm`));
  assert.equal(nextCell(dims, all), null);
});

test('muse: role cards say the role and the rung, and check the answer stays on it', () => {
  assert.equal(LADDER.length, 5);
  assert.match(roleAsk('critic', 1), /You are the Critic\. You find/);
  assert.match(roleAsk('critic', 1), /Level 1 of 5, question only/);
  assert.equal(checkRole('critic', 1, 'What does “synergies” mean to a neighbour?\nWho is it for?').length, 0);
  assert.equal(checkRole('critic', 1, 'What is it for?\nRewrite it as: We feed families.').length, 1);
  assert.equal(checkRole('devil', 4, 'Online saves money.').length, 1);
  assert.equal(checkRole('devil', 4, 'Arguing the other side: online loses the people without data plans.').length, 0);
  assert.ok(Object.keys(ROLES).length >= 5);
});

test('muse: blocks in a pipe frame the prompt, and the next Claude checks the answer against them', async () => {
  const p = blankPipes();
  const q = addBlock(p, 'prompt', 0, 0, { text: 'Ideas for our mentoring program.' });
  const b = addBlock(p, 'box', 0, 0, { pick: { Audience: 'teens', Channel: 'podcast', Tone: 'playful' } });
  const d = addBlock(p, 'deck', 0, 0, { cards: ['lines'], lines: 2 });
  const r = addBlock(p, 'role', 0, 0, { role: 'muse', level: 1 });
  const c = addBlock(p, 'claude'), a = addBlock(p, 'answer');
  pipe(p, q.id, b.id); pipe(p, b.id, d.id); pipe(p, d.id, r.id); pipe(p, r.id, c.id); pipe(p, c.id, a.id);
  const one = await runPipes(p, { answers: {} });
  const prompt = one.out[c.id].prompt;
  assert.match(prompt, /Audience = teens; Channel = podcast; Tone = playful/);
  assert.match(prompt, /exactly 2 short lines/);
  assert.match(prompt, /You are the Muse/);
  assert.match(one.summary[b.id].text, /0 of 36 explored/);
  const two = await runPipes(p, { answers: { [c.id]: { prompt, text: 'What if teens hosted it?\nA mentor game show.\nA third line.', status: 'answered' } } });
  const by = two.out[a.id].flags.map((f) => f.by);
  assert.ok(by.includes('Constraint deck') && by.includes('Role card'), JSON.stringify(two.out[a.id].flags));
  assert.deepEqual(markExplored(p, c.id), [b.id]);
  assert.deepEqual(b.params.explored, ['teens | podcast | playful']);
  assert.deepEqual(markExplored(p, c.id), [], 'a cell counts once');
});

test('muse: the creative scenarios load, and only use blocks that exist', () => {
  const muse = SCENARIOS.filter((s) => s.set === 'muse');
  assert.ok(muse.length >= 4 && muse.length <= 6);
  for (const sc of muse) {
    for (const b of sc.blocks) assert.ok(BLOCKS[b.t], `${sc.id}: ${b.t}`);
    const p = loadScenario(sc.id);
    assert.equal(p.pipes.length, sc.pipes.length);
    assert.ok(sc.blocks.some((b) => b.t === 'note'));
  }
});
