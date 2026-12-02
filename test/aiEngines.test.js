import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, keyLooksRightFor, modelFor, keyScope, providerAllowed, providerOfModel, SEED_PRICES } from '../src/ai/providers.js';
import { costOf, engineFor, mockEngine, mayHaveOwnKey, mayHaveTurnkey, spendCapOf } from '../src/ai/proxy.js';
import { openaiEngine, OPENAI_URL } from '../server/engines/openai.js';
import { geminiEngine, geminiUrl } from '../server/engines/gemini.js';
import { postJson } from '../server/engines/http.js';
import { realEngine } from '../server/engines/index.js';
import { whyFailed } from '../server/claude.js';
import { pickRates, guardRates, usdCadOf, rateRoutes, RATES_SCHEMA } from '../server/rates.js';
import { DatabaseSync } from 'node:sqlite';

/** A fake fetch that records each call and answers from a list. */
function fakeFetch(...answers) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    return { ok: a.status < 300, status: a.status, json: async () => a.body };
  };
  f.calls = calls;
  return f;
}

test('each provider knows its keys, models and where its key lives', () => {
  assert.ok(keyLooksRightFor('anthropic', 'sk-ant-api03-0000000000000000000000'));
  assert.ok(!keyLooksRightFor('openai', 'sk-ant-api03-0000000000000000000000'), 'a Claude key is not an OpenAI key');
  assert.ok(keyLooksRightFor('openai', 'sk-proj-00000000000000000000000000'));
  assert.ok(keyLooksRightFor('google', 'AIzaSy0000000000000000000000000000000'));
  assert.ok(!keyLooksRightFor('google', 'sk-proj-00000000000000000000000000'));
  assert.equal(modelFor('openai', 'nope'), PROVIDERS.openai.defaultModel);
  assert.equal(modelFor('google', 'gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(modelFor('unknown', null), 'claude-opus-5-5', 'anything unknown is Claude');
  assert.equal(keyScope('org1'), 'org1', 'Claude keys keep their old place');
  assert.equal(keyScope('org1', 'google'), 'org1:google');
  assert.ok(providerAllowed('anthropic', 'platform'));
  assert.ok(!providerAllowed('openai', 'platform'), 'Dashi’s key is Claude only');
  assert.ok(!providerAllowed('google', 'turnkey'), 'turnkey is Claude only');
  assert.ok(providerAllowed('google', 'own'));
  assert.equal(providerOfModel('gpt-6.2-sol'), 'openai');
  assert.ok(Object.keys(SEED_PRICES).length >= 9);
});

test('Organization and up may bring their own key; turnkey stays Network and Custom', () => {
  assert.deepEqual(['free', 'basic', 'standard', 'network', 'custom'].map(mayHaveOwnKey), [false, false, true, true, true]);
  assert.deepEqual(['standard', 'network', 'custom'].map(mayHaveTurnkey), [false, true, true]);
});

test('costs follow the model that answered', () => {
  assert.equal(costOf(1e6, 1e6, 'claude-opus-5-5'), 24);
  assert.equal(costOf(1e6, 1e6, 'gpt-6.2-sol'), 12);
  assert.equal(costOf(1e6, 1e6, 'gemini-3.8-flash'), 4.5);
  assert.equal(costOf(1e6, 0, 'gpt-6.2-sol', { 'gpt-6.2-sol': { in: 3, out: 9 } }), 3, 'a rates table wins over the seeds');
});

test('each provider has its own labelled mock', async () => {
  assert.equal(engineFor().label, 'Claude (mocked)');
  assert.equal(engineFor(null, 'google').label, 'Gemini (mocked)');
  assert.equal(engineFor(null, 'openai').provider, 'openai');
  const r = await mockEngine('openai').reply('Give me a short list of ideas.');
  assert.match(r.text, /^Mocked reply/);
});

test('the ChatGPT engine calls the Responses API with the safer copy and reads its tokens', async () => {
  const f = fakeFetch({ status: 200, body: { model: 'gpt-6.2-sol-2026-11-01', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'Three ideas.' }] }], usage: { input_tokens: 120, output_tokens: 30 } } });
  const e = openaiEngine('sk-proj-test', 'gpt-6.2-sol', { fetch: f });
  const out = await e.reply('Ideas for [name]', { purpose: 'Newsletter', task: 'ask' });
  assert.deepEqual(out, { text: 'Three ideas.', model: 'gpt-6.2-sol-2026-11-01', inTok: 120, outTok: 30 });
  assert.equal(f.calls[0].url, OPENAI_URL);
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer sk-proj-test');
  assert.equal(f.calls[0].body.model, 'gpt-6.2-sol');
  assert.match(f.calls[0].body.instructions, /placeholders/);
  assert.match(f.calls[0].body.input, /Ideas for \[name\][\s\S]*Newsletter/);
  assert.equal(f.calls[0].body.store, false, 'OpenAI is asked not to keep the response');
  const refused = await openaiEngine('k', 'gpt-6.2-sol', { fetch: fakeFetch({ status: 200, body: { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] } }) }).reply('x');
  assert.match(refused.text, /declined/);
});

test('the Gemini engine sends the key in a header, skips thoughts and counts them as output', async () => {
  const f = fakeFetch({ status: 200, body: { modelVersion: 'gemini-3.8-flash', candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: 'An answer.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10, thoughtsTokenCount: 40 } } });
  const out = await geminiEngine('AIzaTest', 'gemini-3.8-flash', { fetch: f }).reply('Hello');
  assert.deepEqual(out, { text: 'An answer.', model: 'gemini-3.8-flash', inTok: 50, outTok: 50 });
  assert.equal(f.calls[0].url, geminiUrl('gemini-3.8-flash'));
  assert.equal(f.calls[0].init.headers['x-goog-api-key'], 'AIzaTest');
  assert.ok(!f.calls[0].url.includes('AIzaTest'), 'the key never goes in the URL');
  assert.match(f.calls[0].body.systemInstruction.parts[0].text, /Dashi/);
  const blocked = await geminiEngine('k', 'gemini-3.8-flash', { fetch: fakeFetch({ status: 200, body: { promptFeedback: { blockReason: 'SAFETY' } } }) }).reply('x');
  assert.match(blocked.text, /declined/);
});

test('a busy provider is retried; a refused key is not', async () => {
  const f = fakeFetch({ status: 503, body: {} }, { status: 200, body: { ok: 1 } });
  assert.deepEqual(await postJson('https://x.test', {}, {}, { fetch: f, pause: 0 }), { ok: 1 });
  assert.equal(f.calls.length, 2);
  const g = fakeFetch({ status: 401, body: { error: { message: 'Incorrect API key provided: sk-proj-***' } } });
  await assert.rejects(postJson('https://x.test', {}, {}, { fetch: g, pause: 0 }), (e) => e.status === 401);
  assert.equal(g.calls.length, 1);
  const n = fakeFetch(new TypeError('fetch failed'));
  await assert.rejects(postJson('https://x.test', {}, {}, { fetch: n, pause: 0 }), (e) => e.name === 'APIConnectionError');
  assert.equal(n.calls.length, 3);
});

test('failures read in plain words and name the provider', () => {
  assert.match(whyFailed({ status: 401 }), /^Claude refused the key/);
  assert.match(whyFailed({ status: 401 }, 'openai'), /^ChatGPT refused the key\. Check it in AI › Settings/);
  assert.match(whyFailed({ status: 400, message: 'API key not valid. Please pass a valid API key.' }, 'google'), /^Gemini refused the key/);
  assert.match(whyFailed({ status: 429, message: 'You exceeded your current quota' }, 'openai'), /out of credit or over its quota/);
  assert.match(whyFailed({ status: 404 }, 'google'), /doesn’t offer that model/);
  assert.match(whyFailed({ name: 'APIConnectionError' }, 'google'), /couldn’t reach Gemini/);
});

test('the right adapter is picked for each provider', () => {
  assert.equal(realEngine({ provider: 'openai', key: 'k' }).provider, 'openai');
  assert.equal(realEngine({ provider: 'google', key: 'k', model: 'gemini-3.5-flash-lite' }).label, 'Gemini 3.5 Flash-Lite');
  assert.equal(realEngine({ provider: 'anthropic', key: 'k' }).provider, 'anthropic');
});

test('the own-key spend cap warns at 80% and stops at 100%', () => {
  assert.equal(spendCapOf({ cost: 5, capUsd: 10, source: 'platform' }).spendCapped, false, 'only an own key');
  assert.equal(spendCapOf({ cost: 5, capUsd: null, source: 'own' }).spendCapped, false, 'no cap set');
  assert.equal(spendCapOf({ cost: 5, capUsd: 10, source: 'own' }).capLevel, 'ok');
  assert.equal(spendCapOf({ cost: 8, capUsd: 10, source: 'own' }).capLevel, 'warn');
  const s = spendCapOf({ cost: 10.5, capUsd: 10, source: 'own' });
  assert.deepEqual([s.capLevel, s.capPct], ['stop', 100]);
  assert.match(s.capWhy, /US\$10\.00/);
});

/* ---------------------------------------------------------------- rates */

const LIST = {
  'claude-opus-5-5': { input_cost_per_token: 4e-6, output_cost_per_token: 2e-5, cache_read_input_token_cost: 4e-7, litellm_provider: 'anthropic' },
  'gpt-6.2-sol': { input_cost_per_token: 2e-6, output_cost_per_token: 1e-5, litellm_provider: 'openai' },
  'gemini/gemini-3.8-flash': { input_cost_per_token: 7.5e-7, output_cost_per_token: 3.75e-6, litellm_provider: 'gemini' },
  'gemini-3.1-pro-preview': { input_cost_per_token: 2e-6, output_cost_per_token: 1.2e-5, litellm_provider: 'vertex_ai-language-models' },
};

test('the rates check keeps Dashi’s models, per million tokens', () => {
  const r = pickRates(LIST);
  assert.deepEqual(r['claude-opus-5-5'], { provider: 'anthropic', in: 4, out: 20, cached: 0.4 });
  assert.deepEqual(r['gemini-3.8-flash'], { provider: 'google', in: 0.75, out: 3.75, cached: null });
  assert.equal(r['gemini-3.1-pro-preview'].out, 12, 'a bare id is the fallback');
  assert.equal(r['gpt-6-luna'], undefined, 'missing models are left out');
});

test('a 5x jump or a vanished model is held back for a person', () => {
  const prev = { a: { in: 1, out: 2 }, b: { in: 1, out: 2 }, c: { in: 1, out: 2 } };
  const g = guardRates(prev, { a: { in: 1.2, out: 2 }, b: { in: 9, out: 2 }, d: { in: 1, out: 1 } });
  assert.deepEqual(Object.keys(g.apply).sort(), ['a', 'd']);
  assert.deepEqual(g.changes.map((c) => c.model), ['a']);
  assert.deepEqual(g.needsLook.map((x) => x.model).sort(), ['b', 'c']);
  assert.equal(usdCadOf({ observations: [{ d: '2026-12-01', FXUSDCAD: { v: '1.3912' } }] }), 1.3912);
  assert.equal(usdCadOf({}), null);
});

test('the daily check runs once a day, hand-set rates win, failures keep the last good rates', async () => {
  const db = new DatabaseSync(':memory:');
  for (const s of RATES_SCHEMA) db.exec(s);
  const q = (sql) => db.prepare(sql);
  let day = '2026-12-02', list = LIST, calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (url.includes('bankofcanada')) return { ok: true, status: 200, text: async () => JSON.stringify({ observations: [{ FXUSDCAD: { v: '1.40' } }] }) };
    if (!list) return { ok: false, status: 503, text: async () => '' };
    return { ok: true, status: 200, text: async () => JSON.stringify(list) };
  };
  const r = rateRoutes({ q, now: () => `${day}T12:00:00.000Z`, fetchImpl });
  assert.equal(r.ratesNow()['gpt-6.2-sol'].source, 'seed');
  const run = await r.check();
  assert.equal(run.ok, true);
  assert.equal(run.usdCad, 1.4);
  assert.equal(r.ratesNow()['gpt-6.2-sol'].source, 'checked');
  assert.equal(r.ratesNow()['gpt-6-luna'].source, 'seed', 'a model not in the list keeps its seed');
  const before = calls;
  await r.check();
  assert.equal(calls, before, 'once a day');

  day = '2026-12-03';
  list = { ...LIST, 'gpt-6.2-sol': { input_cost_per_token: 3e-6, output_cost_per_token: 1e-5 } };
  const run2 = await r.check();
  assert.deepEqual(run2.changes.map((c) => c.model), ['gpt-6.2-sol']);
  assert.equal(r.pricesNow()['gpt-6.2-sol'].in, 3);

  day = '2026-12-04';
  list = null;
  const run3 = await r.check();
  assert.equal(run3.ok, false);
  assert.match(run3.note, /Couldn’t read the price list/);
  assert.equal(r.pricesNow()['gpt-6.2-sol'].in, 3, 'the last good rate stays');

  q(`INSERT INTO ai_rate_overrides (model, provider, in_usd, out_usd, source_url, set_at) VALUES ('gpt-6.2-sol', 'openai', 2.5, 11, 'https://openai.com/api/pricing/', '2026-12-04T13:00:00Z')`).run();
  const hand = r.ratesNow()['gpt-6.2-sol'];
  assert.deepEqual([hand.source, hand.in, hand.out], ['hand', 2.5, 11]);
});
