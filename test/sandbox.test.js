// The NS AI sandbox (testing and dev) and the real Claude engine's plumbing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFacts } from '../src/rhizome/facts.js';
import { measureFacts } from '../src/rhizome/measures.js';
import { runPatch } from '../src/rhizome/rack.js';
import { kestrelBundle } from '../src/platform/clients/kestrel.js';
import { sandboxPatch, SANDBOX_TOOLS } from '../src/ai/sandbox.js';
import { engineFor, ENGINES } from '../src/ai/proxy.js';
import { whyFailed, realEngineAllowed, claudeEngine } from '../server/claude.js';

const ctx = (() => {
  const { docs } = kestrelBundle();
  const mapContents = Object.fromEntries(Object.keys(docs).filter((k) => k.startsWith('map/')).map((k) => [k.slice(4), docs[k]]));
  const facts = buildFacts({ ...docs, mapContents });
  const measures = measureFacts(facts, { today: '2026-11-22' });
  return { facts, measures, calibration: measures.calibration, profile: null, plugins: null };
})();

test('the sandbox patch chains the tools that are on, with Claude at the end', () => {
  const { patch, ids, tail } = sandboxPatch('Who links the most groups?', { narrator: { on: true }, verifier: { on: true }, critic: { on: true } });
  assert.deepEqual(Object.keys(ids).sort(), ['claude', 'critic', 'narrator', 'translator', 'verifier']);
  assert.equal(tail.m, ids.verifier);
  assert.equal(tail.port, 'ok');
  const into = patch.cables.find((c) => c.to.m === ids.claude);
  assert.equal(into.from.m, ids.verifier);
  const { traces } = runPatch(patch, ctx);
  assert.ok(traces[ids.translator], 'the translator ran');
});

test('only the translator is always on; side tools never sit in the chain', () => {
  const { ids, tail } = sandboxPatch('anything', {});
  assert.deepEqual(Object.keys(ids).sort(), ['claude', 'translator']);
  assert.equal(tail.m, ids.translator);
  assert.ok(SANDBOX_TOOLS.find((t) => t.id === 'translator').always);
  const all = Object.fromEntries(SANDBOX_TOOLS.map((t) => [t.id, { on: true }]));
  const full = sandboxPatch('anything', all);
  assert.equal(full.tail.m, full.ids.guardrail);
  assert.equal(full.tail.port, 'pass');
});

test('the mock stays in place unless the server hands in a real engine, and tests never call out', () => {
  assert.equal(engineFor(), ENGINES.mock);
  const real = claudeEngine('sk-ant-test-not-a-key');
  assert.equal(engineFor(real), real);
  assert.equal(real.mocked, false);
  assert.equal(realEngineAllowed(), false, 'the test runner keeps the mock');
});

test('a failed call gets a plain reason, never the key or the raw error', () => {
  assert.match(whyFailed({ status: 401, message: 'invalid x-api-key sk-ant-123' }), /refused the key/);
  assert.match(whyFailed({ status: 429 }), /rate limit/);
  assert.match(whyFailed({ status: 529 }), /busy/);
  assert.match(whyFailed({ status: 400, message: 'Your credit balance is too low' }), /out of credit/);
  assert.match(whyFailed({ name: 'APIConnectionError' }), /network/);
  for (const s of [401, 403, 429, 500]) assert.doesNotMatch(whyFailed({ status: s, message: 'sk-ant-123' }), /sk-ant/);
});
