// weaveAI › Weaves: a saved pipe, signed off, that travels to Teach, the command box and the rack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWeave, updateWeave, signOff, isSigned, weaveHash, weaveFacts, withInput, runWeave, teachGate, weaveIssues, weaveForLyceum, isOpenCourse, matchHelper, usable, RUN_CAP_DEFAULT } from '../src/ai/weaves.js';
import { blankPipes, addBlock, pipe } from '../src/ai/pipes.js';

function simple() {
  const p = blankPipes();
  const q = addBlock(p, 'prompt', 0, 0, { text: 'placeholder' }), f = addBlock(p, 'frame', 0, 0, { text: 'Answer in two lines.' }), c = addBlock(p, 'claude'), a = addBlock(p, 'answer');
  pipe(p, q.id, f.id); pipe(p, f.id, c.id); pipe(p, c.id, a.id);
  return p;
}
const fakeAsk = (reply = 'Line one.\nLine two.') => { const seen = []; const fn = async (q) => { seen.push(q); return { request: { status: 'answered', reply } }; }; fn.seen = seen; return fn; };

test('weaves: a sign-off is for one version of the pipe', () => {
  const w = makeWeave(simple(), { name: 'Two lines', by: 'amara' });
  assert.equal(isSigned(w), false);
  const s = signOff(w, 'amara');
  assert.equal(isSigned(s), true);
  const moved = structuredClone(s.patch); moved.blocks[0].x = 900;
  assert.equal(weaveHash(moved), s.hash, 'moving a block changes nothing');
  const changed = structuredClone(s.patch); changed.blocks[1].params.text = 'Answer in ten lines.';
  assert.equal(isSigned(updateWeave(s, changed)), false, 'a changed pipe needs signing again');
  const tampered = { ...s, patch: changed };
  assert.equal(isSigned(tampered), false, 'a patch swapped under the hash doesn’t count');
  assert.equal(weaveFacts(s).asks, 1);
});

test('weaves: a run masks personal details, asks in order and returns the answer', async () => {
  const w = signOff(makeWeave(simple(), { name: 'Two lines' }), 'amara');
  assert.match(withInput(w, 'hello').blocks.find((b) => b.type === 'prompt').params.text, /hello/);
  const ask = fakeAsk();
  const r = await runWeave(w, 'Email me at jo@example.org about the plan', { ask });
  assert.equal(r.status, 'answered');
  assert.equal(r.asked, 1);
  assert.match(r.answer, /Line one/);
  assert.ok(!ask.seen[0].prompt.includes('jo@example.org'), 'the email address is masked before it goes');
  assert.match(ask.seen[0].prompt, /Answer in two lines/);
  assert.equal((await runWeave(w, '   ', { ask })).status, 'empty');
  const held = await runWeave(w, 'Hi', { ask: async () => ({ request: { status: 'held' } }) });
  assert.equal(held.status, 'held');
});

test('weaves: a stopping block means nothing is sent', async () => {
  const p = blankPipes();
  const q = addBlock(p, 'prompt'), g = addBlock(p, 'words', 0, 0, { words: 'secret', mode: 'stop' }), c = addBlock(p, 'claude'), a = addBlock(p, 'answer');
  pipe(p, q.id, g.id); pipe(p, g.id, c.id); pipe(p, c.id, a.id);
  const ask = fakeAsk();
  const r = await runWeave(signOff(makeWeave(p), 'amara'), 'The secret plan', { ask });
  assert.equal(r.status, 'stopped');
  assert.equal(ask.seen.length, 0);
});

test('weaves: an Agreement block asks n times in one run', async () => {
  const p = blankPipes();
  const q = addBlock(p, 'prompt'), g = addBlock(p, 'agree', 0, 0, { n: 3 }), a = addBlock(p, 'answer');
  pipe(p, q.id, g.id); pipe(p, g.id, a.id);
  const ask = fakeAsk('Same answer.');
  const r = await runWeave(signOff(makeWeave(p), 'amara'), 'What now?', { ask });
  assert.equal(r.asked, 3);
  assert.equal(r.answer, 'Same answer.');
});

test('weaves: the Teach gate needs a signed weave, the author’s tick, the switch on and runs left', () => {
  const w = signOff(makeWeave(simple(), { name: 'Two lines' }), 'amara');
  const course = { kind: 'course', ai: { cap: 3 } };
  const ids = (b, c, o) => teachGate(b, c, o).problems.map((x) => x.id);
  assert.deepEqual(ids({ settings: {} }, course), ['pick', 'ack']);
  assert.deepEqual(ids({ settings: { weave: makeWeave(simple()), ack: true } }, course), ['signed']);
  assert.equal(teachGate({ settings: { weave: w, ack: true } }, course).ok, true);
  assert.deepEqual(ids({ settings: { weave: w, ack: true } }, course, { runs: 3 }), ['cap']);
  assert.deepEqual(ids({ settings: { weave: w, ack: true } }, { ai: { off: true } }), ['off']);
  assert.equal(teachGate({ settings: { weave: w, ack: true } }, {}, { runs: RUN_CAP_DEFAULT - 1 }).ok, true);
  // Open courses need the AI lead to sign off again, for that version.
  const open = { kind: 'open' };
  assert.ok(isOpenCourse(open) && isOpenCourse({ adaptedFrom: { lyceumId: 'x' } }) && !isOpenCourse(course));
  assert.deepEqual(ids({ settings: { weave: w, ack: true } }, open), ['open']);
  assert.equal(teachGate({ settings: { weave: w, ack: true, openOk: { by: 'amara', hash: w.hash } } }, open).ok, true);
  assert.deepEqual(weaveIssues({ settings: { weave: w } }, { ai: { off: true } }).map((x) => x.id), ['ack'], 'the switch being off doesn’t stop publishing');
});

test('weaves: only an open-use sign-off travels to the Lyceum, and never the author’s tick', () => {
  const w = signOff(makeWeave(simple()), 'amara');
  assert.deepEqual(Object.keys(weaveForLyceum({ weave: w, ack: true, notice: 'n' })), ['notice']);
  const out = weaveForLyceum({ weave: w, ack: true, openOk: { by: 'amara', hash: w.hash }, notice: 'n' });
  assert.ok(out.weave && !('ack' in out));
});

test('weaves: the command box finds a helper by name, and only signed ones switched on are usable', () => {
  const a = { ...signOff(makeWeave(simple(), { id: 'a', name: 'Plain words' }), 'amara'), helper: true };
  const b = { ...makeWeave(simple(), { id: 'b', name: 'Board summary' }), helper: true };
  const list = usable({ a, b }, 'helper');
  assert.deepEqual(list.map((w) => w.id), ['a']);
  assert.equal(matchHelper('Plain words: our grant report is due', list).text, 'our grant report is due');
  assert.equal(matchHelper('weave plain: make this simpler', list).weave.id, 'a');
  assert.equal(matchHelper('what needs me', list), null);
});

test('weaves in Teach: the checks stop publishing until it is signed and understood; the Lyceum keeps the tick behind', async () => {
  const { runChecks } = await import('../src/learning/checks.js');
  const { blankCartridge, addBlock: addCartBlock } = await import('../src/learning/cartridge.js');
  const { snapshotOf, copyOf } = await import('../src/learning/lyceum.js');
  let c = blankCartridge({ title: 'Plain words for families', start: '2027-01-11' });
  const r = addCartBlock(c, { type: 'weave', trackId: c.tracks[0].id, start: 3 });
  c = r.cartridge ?? r;
  const bid = Object.keys(c.blocks).find((k) => c.blocks[k].type === 'weave');
  const issues = () => runChecks(c).filter((i) => i.rule === 'ai').map((i) => i.level);
  assert.deepEqual(issues(), ['block', 'block'], 'no weave, no tick');
  const w = signOff(makeWeave(simple(), { name: 'Two lines' }), 'amara');
  c.blocks[bid].settings = { weave: w, ack: true };
  assert.deepEqual(issues(), []);
  const snap = snapshotOf(c);
  const sb = snap.blocks.find((b) => b.type === 'weave');
  assert.ok(!sb.settings.weave && !sb.settings.ack, 'without an open-use sign-off, the weave stays home');
  c.blocks[bid].settings.openOk = { by: 'amara', hash: w.hash };
  const snap2 = snapshotOf(c);
  assert.ok(snap2.blocks.find((b) => b.type === 'weave').settings.weave);
  const copy = copyOf({ snapshot: snap2 });
  const cb = Object.values(copy.blocks).find((b) => b.type === 'weave');
  assert.ok(cb.settings.weave && !cb.settings.openOk && !cb.settings.ack, 'a copy needs its own org’s tick and sign-off');
});

test('weaves in the rack: findings in, a saved answer out as findings made with AI, stale when the input moves', async () => {
  const { blankPatch, addModule, connect, runPatch } = await import('../src/rhizome/rack.js');
  const w = signOff(makeWeave(simple(), { name: 'Two lines' }), 'amara');
  const p = blankPatch();
  const src = addModule(p, 'measure');
  const wv = addModule(p, 'weave');
  connect(p, { m: src.id, port: 'out' }, { m: wv.id, port: 'in' });
  wv.params.weave = w;
  const { buildFacts } = await import('../src/rhizome/facts.js');
  const { measureFacts } = await import('../src/rhizome/measures.js');
  const { kestrelBundle } = await import('../src/platform/clients/kestrel.js');
  const { docs } = kestrelBundle();
  const facts = buildFacts({ ...docs, mapContents: Object.fromEntries(Object.keys(docs).filter((k) => k.startsWith('map/')).map((k) => [k.slice(4), docs[k]])) });
  const measures = measureFacts(facts, { today: '2026-11-22' });
  const ctx = { facts, measures, calibration: measures.calibration, profile: null, plugins: null };
  let r = runPatch(p, ctx);
  const tr = r.traces[wv.id];
  assert.equal(tr.tool, 'weave');
  wv.params.answer = 'Point one.\nPoint two.'; wv.params.basis = tr.basis; wv.params.at = '2026-11-30';
  r = runPatch(p, ctx);
  assert.equal(r.signals[wv.id].out.findings.length, 2);
  assert.ok(r.signals[wv.id].out.findings.every((f) => f.ai));
  assert.equal(r.traces[wv.id].stale, false);
  wv.params.weave = signOff(makeWeave(simple(), { name: 'Other' }), 'amara');
  wv.params.weave.patch.blocks[1].params.text = 'Changed.';
  wv.params.weave.hash = 'x';
  assert.equal(runPatch(p, ctx).traces[wv.id].stale, true);
});

test('weaves in Teach: the AI warning triangle finds every block that is AI or links to the AI plugin', async () => {
  const { isAiBlock, aiBlocksOf } = await import('../src/learning/cartridge.js');
  assert.equal(isAiBlock({ type: 'weave' }), true);
  assert.equal(isAiBlock({ type: 'read', ref: { plugin: 'ai', type: 'weave', id: 'x' } }), true);
  assert.equal(isAiBlock({ type: 'read' }), false);
  assert.equal(isAiBlock(null), false);
  assert.equal(aiBlocksOf({ a: { type: 'weave' }, b: { type: 'read' } }).length, 1);
  assert.equal(aiBlocksOf([{ type: 'weave' }, { type: 'weave' }]).length, 2);
  assert.equal(aiBlocksOf(undefined).length, 0);
});
