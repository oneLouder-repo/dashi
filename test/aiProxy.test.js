import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanPrompt, decide, heldOf, ENGINES, tokensOf } from '../src/ai/proxy.js';

/* ------------------------------------------------------------ the pure parts */

const HELD = heldOf({ objects: {
  k1: { id: 'k1', title: 'Eel weir teachings', consent: { share: 'held', holders: 'Example knowledge keepers', ocap: true } },
  k2: { id: 'k2', title: 'Open tide tables', consent: { share: 'open' } },
} });

test('held knowledge is found and never sent', () => {
  assert.deepEqual(HELD.map((k) => k.id), ['k1']);
  const s = scanPrompt('Summarise the eel weir teachings for our board in three bullets.', { held: HELD });
  assert.equal(s.findings[0].id, 'held');
  assert.equal(decide(s, 'stop'), 'block');
  assert.equal(decide(s, 'all'), 'block');
});

test('the review setting decides what waits for a person', () => {
  const ok = scanPrompt('Draft three bullet points for our volunteers about the spring clean-up day and what to bring.');
  const care = scanPrompt('Help me rank applicants for the youth grant, as a table for the board to discuss.');
  const stop = scanPrompt('Write an email to jo@example.org for the board about the March meeting, in 100 words.');
  assert.equal([ok.level, care.level, stop.level].join(), 'ok,care,stop');
  assert.deepEqual(['stop', 'care', 'all'].map((r) => decide(ok, r)), ['send', 'send', 'hold']);
  assert.deepEqual(['stop', 'care', 'all'].map((r) => decide(care, r)), ['send', 'hold', 'hold']);
  assert.deepEqual(['stop', 'care', 'all'].map((r) => decide(stop, r)), ['hold', 'hold', 'hold']);
  assert.ok(!stop.redacted.includes('jo@example.org'), 'only the safer copy travels');
});

test('the mock engine is deterministic and says it is a mock', async () => {
  const a = await ENGINES.mock.reply('Give me a short list of ideas for the newsletter.', { purpose: 'Newsletter' });
  const b = await ENGINES.mock.reply('Give me a short list of ideas for the newsletter.', { purpose: 'Newsletter' });
  assert.equal(a.text, b.text);
  assert.match(a.text, /^Mocked reply/);
  assert.match(a.text, /a short list/);
  assert.equal(a.inTok, tokensOf('Give me a short list of ideas for the newsletter.'));
  assert.ok(ENGINES.mock.mocked);
});

/* ------------------------------------------------------------- the server */

const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-ai-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function signIn(email, host) {
  const user = (await call(host, 'GET', '/api/auth/options')).json.dev.find((u) => u.email === email);
  const res = await new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify({ userId: user.id }));
    const req = request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: '/api/auth/dev', headers: { host, 'content-type': 'application/json', 'x-toolbox': '1' } }, (r) => { r.resume(); r.on('end', () => resolve(r)); });
    req.on('error', reject); req.write(data); req.end();
  });
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  await call(host, 'POST', '/api/legal/accept', { cookie, body: {} });
  return cookie;
}

test('the proxy answers, holds, blocks, and only reviewers clear', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Test', slug: 'aitest', plan: 'standard', adminEmail: 'lead@aitest.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const H = 'aitest.localhost';
  const lead = await signIn('lead@aitest.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  assert.equal((await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, mobilize: true, ai: true } } })).status, 200, 'switch Mobilize on');
  const put = await call(H, 'PUT', '/api/docs/mobilize', { cookie: lead, body: { objects: { k1: { id: 'k1', title: 'Eel weir teachings', consent: { share: 'held', ocap: true } } } } });
  assert.equal(put.status, 200, put.json?.error);

  const ask = (prompt) => call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt, purpose: 'Test', plugin: 'ai' } });
  const ok = await ask('Draft three bullet points for our volunteers about the spring clean-up day and what to bring.');
  assert.equal(ok.status, 200, ok.json?.error);
  assert.equal(ok.json.request.status, 'answered');
  assert.match(ok.json.request.reply, /^Mocked reply/);
  assert.equal(ok.json.request.engine, 'Claude (mocked)');
  assert.ok(ok.json.request.usage.inTok > 0);

  const held = await ask('Write an email to jo@example.org for the board about the March meeting, in 100 words.');
  assert.equal(held.status, 202);
  assert.equal(held.json.request.status, 'held');
  assert.ok(!held.json.request.text.includes('jo@example.org'), 'the record keeps the safer copy');
  assert.equal(held.json.request.reply, null);

  const blocked = await ask('Summarise the Eel weir teachings for the funders in a paragraph.');
  assert.equal(blocked.json.request.status, 'blocked');
  const no = await call(H, 'POST', `/api/ai/requests/${blocked.json.request.id}/review`, { cookie: lead, body: { decision: 'send' } });
  assert.equal(no.status, 409, 'held knowledge can’t be cleared');

  assert.equal((await call('localhost', 'POST', '/api/ai/ask', { cookie: admin, body: { prompt: 'x' } })).status, 403, 'needs an organisation');
  assert.equal((await call(H, 'POST', '/api/ai/ask', { body: { prompt: 'hello there' } })).status, 403, 'needs a member');

  const list = (await call(H, 'GET', '/api/ai/requests?status=held', { cookie: lead })).json;
  assert.equal(list.canReview, true);
  assert.deepEqual(list.requests.map((x) => x.id), [held.json.request.id]);
  assert.equal(list.settings.review, 'stop');
  assert.equal(list.settings.keepDays, 90);

  const sent = await call(H, 'POST', `/api/ai/requests/${held.json.request.id}/review`, { cookie: lead, body: { decision: 'send', note: 'Checked: the address is gone.' } });
  assert.equal(sent.status, 200, sent.json?.error);
  assert.equal(sent.json.request.status, 'answered');
  assert.equal(sent.json.request.note, 'Checked: the address is gone.');
  assert.equal((await call(H, 'POST', `/api/ai/requests/${held.json.request.id}/review`, { cookie: lead, body: { decision: 'send' } })).status, 409, 'only once');
});
