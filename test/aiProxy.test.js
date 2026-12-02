import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanPrompt, decide, heldOf, ENGINES, tokensOf, resolveKey, keyLooksRight, hintOf, allowanceOf, costOf, policyRules } from '../src/ai/proxy.js';

/* ------------------------------------------------------------ the pure parts */

const HELD = heldOf({ objects: {
  k1: { id: 'k1', title: 'Eel weir teachings', consent: { share: 'held', holders: 'Example knowledge keepers', ocap: true } },
  k2: { id: 'k2', title: 'Open tide tables', consent: { share: 'open' } },
} });

test('the checks see through spelled-out emails and split names', () => {
  for (const t of ['write to jo at example dot org', 'jo [at] example [dot] org', 'jo @ example . org']) {
    const r = scanPrompt(t);
    assert.ok(r.findings.some((f) => f.id === 'email'), t);
    assert.ok(!/example/.test(r.redacted), `${t} → ${r.redacted}`);
  }
  assert.ok(!scanPrompt('We meet at noon at the hall.').findings.some((f) => f.id === 'email'));
  const n = scanPrompt('Ask Maria   Lopez\nabout the budget', { staffNames: ['Maria Lopez'] });
  assert.ok(n.findings.some((f) => f.id === 'names'));
  assert.ok(!n.redacted.includes('Lopez'));
});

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

test('which key a prompt uses, or why none', () => {
  assert.deepEqual(resolveKey({}), { ok: true, source: 'platform', why: 'No platform key yet, so the mock answers.' });
  assert.equal(resolveKey({ platformKey: true }).why, '');
  assert.equal(resolveKey({ platformOn: false }).ok, false);
  assert.equal(resolveKey({ platformOn: false, mode: 'turnkey', orgKey: true }).source, 'turnkey', 'a turnkey client keeps going when the platform key is paused');
  assert.equal(resolveKey({ mode: 'off', platformKey: true }).ok, false);
  assert.ok(keyLooksRight('sk-ant-api03-abcdefghijklmnopqrstuvwxyz'));
  assert.ok(!keyLooksRight('sk-abc') && !keyLooksRight('hello'));
  assert.equal(hintOf('sk-ant-api03-abcdefghijklmnopqrstuvwxyz'), 'wxyz');
});

test('the AI allowance: platform key only, warn at 80%, stop at 100%', () => {
  assert.equal(allowanceOf({ used: 0, allowanceK: 0, source: 'platform' }).level, 'stop', 'no allowance on the plan');
  assert.equal(allowanceOf({ used: 700, allowanceK: 1, source: 'platform' }).level, 'ok');
  assert.equal(allowanceOf({ used: 800, allowanceK: 1, source: 'platform' }).level, 'warn');
  assert.equal(allowanceOf({ used: 1000, allowanceK: 1, source: 'platform' }).level, 'stop');
  assert.equal(allowanceOf({ used: 1e9, allowanceK: null, source: 'platform' }).capped, false, 'no limit');
  assert.equal(allowanceOf({ used: 1e9, allowanceK: 0, source: 'turnkey' }).level, 'ok', 'a turnkey key has its own spend limit');
  assert.equal(costOf(1e6, 1e6), 24, 'Opus 5.5: $4 in + $20 out per million');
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

  // The platform admin is not a reader of the org's prompts.
  const peek = (await call(H, 'GET', '/api/ai/requests', { cookie: admin })).json;
  assert.equal(peek.canReview, false);
  assert.equal(peek.requests.length, 0);
  assert.equal((await call(H, 'GET', `/api/ai/requests/${ok.json.request.id}`, { cookie: admin })).status, 404);

  // People delete their own prompts, and only their own.
  assert.equal((await call(H, 'DELETE', `/api/ai/requests/${ok.json.request.id}`, { cookie: admin })).status, 404);
  assert.equal((await call(H, 'DELETE', `/api/ai/requests/${ok.json.request.id}`, { cookie: lead })).status, 200);
  assert.equal((await call(H, 'GET', `/api/ai/requests/${ok.json.request.id}`, { cookie: lead })).status, 404);
});

test('the platform admin manages keys; keys never come back; off means off', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const KEY = 'sk-ant-api03-test-0000000000000000000000-zz99';
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Net', slug: 'ainet', plan: 'network', adminEmail: 'lead@ainet.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const orgId = r.json.id ?? r.json.org?.id;

  const bad = await call('localhost', 'PUT', '/api/admin/ai', { cookie: admin, body: { key: 'nope' } });
  assert.equal(bad.status, 400);
  const p = await call('localhost', 'PUT', '/api/admin/ai', { cookie: admin, body: { key: KEY } });
  assert.equal(p.json.platform.hasKey, true);
  assert.equal(p.json.platform.hint, 'zz99');
  const all = await call('localhost', 'GET', '/api/admin/ai', { cookie: admin });
  assert.ok(!JSON.stringify(all.json).includes(KEY), 'the key is never sent back');
  assert.ok(all.json.orgs.some((o) => o.id === orgId && o.mode === 'platform'));

  const std = all.json.orgs.find((o) => o.plan === 'standard');
  assert.equal((await call('localhost', 'PUT', `/api/admin/orgs/${std.id}/ai`, { cookie: admin, body: { mode: 'turnkey' } })).status, 400, 'turnkey is for Network and Custom');

  const tk = await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { mode: 'turnkey', key: KEY.replace('zz99', 'tk42') } });
  assert.equal(tk.status, 200, tk.json?.error);
  assert.equal(tk.json.mode, 'turnkey');
  assert.equal(tk.json.hint, 'tk42');
  const log = (await call('localhost', 'GET', `/api/admin/billing-log?org=${orgId}&kind=ai`, { cookie: admin })).json.rows;
  assert.equal(log[0].to_value, 'Turnkey');
  assert.match(log[0].note, /key added, ending tk42/);

  const H = 'ainet.localhost';
  const lead = await signIn('lead@ainet.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const mine = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(mine.mode, 'turnkey');
  assert.equal(mine.mayAddOwn, false);
  assert.ok(!JSON.stringify(mine).includes('tk42') || mine.hint === 'tk42');
  const asked = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Draft three bullet points for our members about the spring gathering and what to bring.' } });
  assert.equal(asked.json.request.keySource, 'turnkey');
  assert.equal((await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { key: KEY } })).status, 403, 'not allowed their own key yet');

  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { allowOwn: true } });
  const own = await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { key: KEY.replace('zz99', 'own1') } });
  assert.equal(own.status, 200, own.json?.error);
  assert.equal(own.json.mode, 'own');

  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { mode: 'off' } });
  const off = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Draft three bullet points for our members about the spring gathering.' } });
  assert.equal(off.status, 403);
  assert.match(off.json.error, /switched off/);
});

test('a plan with no AI allowance stops at the proxy; usage counts what was answered', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Cap', slug: 'aicap', plan: 'standard', adminEmail: 'lead@aicap.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const orgId = r.json.id ?? r.json.org?.id;
  const H = 'aicap.localhost';
  const lead = await signIn('lead@aicap.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const prompt = 'Draft three bullet points for our members about the spring gathering and what to bring.';
  const first = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt } });
  assert.equal(first.status, 200, first.json?.error);
  assert.equal(first.json.usage.prompts, 1);
  assert.equal(first.json.usage.allowance, 1_800_000);
  assert.ok(first.json.usage.used > 0 && first.json.usage.cost > 0);

  const p = await call('localhost', 'PATCH', `/api/admin/orgs/${orgId}`, { cookie: admin, body: { limits: { limits: { aiTokensK: 0 } } } });
  assert.ok(p.status < 300, p.json?.error);
  const stopped = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt } });
  assert.equal(stopped.status, 429);
  assert.match(stopped.json.error, /doesn’t include AI/);
  const mine = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(mine.usage.level, 'stop');
});

test('the org’s AI policy is enforced: red uses stop, amber uses wait for review', async () => {
  const pol = policyRules({ collections: { rules: {
    a: { id: 'a', useCase: 'Youth details', light: 'Red: not here', words: ['youth participant'] },
    b: { id: 'b', useCase: 'Survey answers', light: 'Amber: with care', words: 'survey answers, minutes' },
    c: { id: 'c', useCase: 'Newsletters', light: 'Green: go ahead', words: ['newsletter'] },
  } } });
  assert.equal(pol.length, 2, 'green uses and rules without words add nothing');
  assert.equal(decide(scanPrompt('List each youth\nparticipant by school', { policy: pol }), 'stop'), 'block', 'words match across line breaks');
  assert.equal(decide(scanPrompt('Find themes in these survey answers', { policy: pol }), 'stop'), 'hold');
  assert.equal(decide(scanPrompt('Tidy this up', { policy: pol, purpose: 'Board minutes' }), 'stop'), 'hold', 'the purpose counts too');
  assert.equal(decide(scanPrompt('Draft our spring newsletter', { policy: pol }), 'stop'), 'send');
  assert.equal(decide(scanPrompt('Our youthful participants', { policy: pol }), 'stop'), 'send', 'whole words only');

  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Policy', slug: 'aipol', plan: 'standard', adminEmail: 'lead@aipol.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const H = 'aipol.localhost';
  const lead = await signIn('lead@aipol.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true, 'ai-policy': true } } });
  const put = await call(H, 'PUT', `/api/docs/${encodeURIComponent('plugin/ai-policy')}`, { cookie: lead, body: { id: 'plugin/ai-policy', collections: { rules: {
    a: { id: 'a', useCase: 'Hiring decisions', light: 'Red: not here', safeguards: 'People decide.', words: ['job applicant'] } } } } });
  assert.equal(put.status, 200, put.json?.error);
  const ask = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Rank this job applicant against the others.' } });
  assert.equal(ask.status, 202);
  assert.equal(ask.json.request.status, 'blocked');
  assert.match(ask.json.request.findings[0].note, /AI policy says this use is not for AI here/);
  const rev = await call(H, 'POST', `/api/ai/requests/${ask.json.request.id}/review`, { cookie: lead, body: { decision: 'send' } });
  assert.equal(rev.status, 409);
  assert.match(rev.json.error, /AI Policy Studio/);
});

test('a Weave block in a course opens its own gate: signed, ticked, switched on, capped', async () => {
  const { makeWeave, signOff } = await import('../src/ai/weaves.js');
  const { blankPipes, addBlock, pipe } = await import('../src/ai/pipes.js');
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Weave', slug: 'aiweave', plan: 'standard', adminEmail: 'lead@aiweave.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const H = 'aiweave.localhost';
  const lead = await signIn('lead@aiweave.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: false, teach: true } } });
  const p = blankPipes();
  const q = addBlock(p, 'prompt'), c = addBlock(p, 'claude');
  pipe(p, q.id, c.id);
  const weave = signOff(makeWeave(p, { name: 'Echo' }), 'lead');
  const teach = (settings, ai = { cap: 2 }) => ({ cartridges: { c1: { id: 'c1', kind: 'course', ai, tracks: [], blocks: { b1: { id: 'b1', type: 'weave', title: 'Ask Claude', settings } } } } });
  assert.equal((await call(H, 'PUT', '/api/docs/teach', { cookie: lead, body: teach({ weave, ack: false }) })).status, 200);
  const ask = (extra = {}) => call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Help me plan a short talk about our garden for the spring fair.', ...extra } });
  assert.equal((await ask()).status, 403, 'the AI plugin is off, so no plain asks');
  const unticked = await ask({ course: 'c1', block: 'b1' });
  assert.equal(unticked.status, 403);
  assert.match(unticked.json.error, /hasn’t ticked/);
  await call(H, 'PUT', '/api/docs/teach', { cookie: lead, body: teach({ weave, ack: true }) });
  assert.equal((await ask({ course: 'c1', block: 'b1' })).status, 200);
  assert.equal((await ask({ course: 'c1', block: 'b1' })).status, 200);
  const capped = await ask({ course: 'c1', block: 'b1' });
  assert.equal(capped.status, 403);
  assert.match(capped.json.error, /used all 2/);
  await call(H, 'PUT', '/api/docs/teach', { cookie: lead, body: teach({ weave, ack: true }, { cap: 10, off: true }) });
  assert.match((await ask({ course: 'c1', block: 'b1' })).json.error, /switched off/);
  assert.equal((await ask({ course: 'c1', block: 'nope' })).status, 403);
});

test('an Organization org switches to Gemini on its own key, and back (alpha 0.10)', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Gem', slug: 'aigem', plan: 'standard', adminEmail: 'lead@aigem.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const orgId = r.json.id ?? r.json.org?.id;
  const H = 'aigem.localhost';
  const lead = await signIn('lead@aigem.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const GKEY = 'AIzaSyTest000000000000000000000000gm42';

  const s0 = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(s0.provider, 'anthropic', 'Claude is the default');
  assert.equal(s0.eligible, true, 'Organization may bring its own key');
  assert.deepEqual(s0.providers.map((p) => p.id), ['anthropic', 'openai', 'google']);
  assert.equal((await call(H, 'PUT', '/api/ai/engine', { cookie: lead, body: { provider: 'google', acceptTerms: true } })).status, 403, 'not allowed own keys yet');

  assert.equal((await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { mode: 'turnkey' } })).status, 400, 'turnkey is still Network and Custom');
  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { allowOwn: true } });
  assert.equal((await call(H, 'PUT', '/api/ai/engine', { cookie: lead, body: { provider: 'google', acceptTerms: true } })).status, 400, 'needs a Gemini key first');
  assert.equal((await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { provider: 'google', key: 'sk-ant-api03-wrong-000000000000000000' } })).status, 400, 'a Claude key is not a Gemini key');
  const k = await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { provider: 'google', key: GKEY } });
  assert.equal(k.status, 200, k.json?.error);
  assert.equal(k.json.provider, 'anthropic', 'a key alone switches nothing');
  assert.equal(k.json.keys.google.hint, 'gm42');
  assert.ok(!JSON.stringify(k.json).includes(GKEY), 'the key never comes back');
  assert.equal((await call(H, 'PUT', '/api/ai/engine', { cookie: lead, body: { provider: 'google' } })).status, 400, 'needs the terms tick');
  const sw = await call(H, 'PUT', '/api/ai/engine', { cookie: lead, body: { provider: 'google', model: 'gemini-3.5-flash-lite', acceptTerms: true } });
  assert.equal(sw.status, 200, sw.json?.error);
  assert.equal(sw.json.provider, 'google');
  assert.equal(sw.json.mode, 'own');
  assert.equal(sw.json.model, 'gemini-3.5-flash-lite');
  assert.ok(sw.json.termsAt);

  // A hand-set rate (Platform › AI › AI rates) prices the answer.
  assert.equal((await call('localhost', 'PUT', '/api/admin/ai/rates', { cookie: admin, body: { model: 'gemini-3.5-flash-lite', in: 1, out: 1 } })).status, 400, 'needs a source link');
  const hand = await call('localhost', 'PUT', '/api/admin/ai/rates', { cookie: admin, body: { model: 'gemini-3.5-flash-lite', in: 1, out: 3, sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing' } });
  assert.equal(hand.status, 200, hand.json?.error);
  assert.equal(hand.json.rates['gemini-3.5-flash-lite'].source, 'hand');
  const seen = await call(H, 'GET', '/api/ai/rates', { cookie: lead });
  assert.equal(seen.status, 200);
  assert.equal(seen.json.rates['gemini-3.5-flash-lite'].out, 3);
  assert.equal((await call(H, 'GET', '/api/admin/ai/rates', { cookie: lead })).status, 403, 'members see rates, not the admin side');

  const asked = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Draft three bullet points for our members about the spring gathering and what to bring.' } });
  assert.equal(asked.status, 200, asked.json?.error);
  assert.equal(asked.json.request.engine, 'Gemini (mocked)');
  assert.equal(asked.json.request.provider, 'google');
  assert.equal(asked.json.request.keySource, 'own');
  const t = asked.json.request.usage;
  assert.ok(Math.abs(asked.json.request.cost - (t.inTok * 1 + t.outTok * 3) / 1e6) < 1e-12, 'priced at the hand-set rate of the day');
  assert.equal(asked.json.usage.capped, false, 'Dashi’s allowance doesn’t cap an own key');

  const log = (await call('localhost', 'GET', `/api/admin/billing-log?org=${orgId}&kind=ai`, { cookie: admin })).json.rows;
  assert.match(log[0].to_value, /^Gemini/);

  // The Usage tab: counts and money, never prompts.
  const use = await call(H, 'GET', '/api/ai/usage', { cookie: lead });
  assert.equal(use.status, 200, use.json?.error);
  assert.equal(use.json.engine.provider, 'google');
  assert.equal(use.json.engine.payer, 'org');
  assert.equal(use.json.status.answered, 1);
  assert.equal(use.json.byPlugin[0].plugin, 'ai');
  assert.equal(use.json.byPerson.length, 1, 'admins see spend by person');
  assert.deepEqual(use.json.elsewhere.map((e) => e.provider), ['anthropic', 'openai', 'google']);
  assert.ok(use.json.elsewhere.find((e) => e.current).model === 'gemini-3.5-flash-lite');
  assert.ok(!JSON.stringify(use.json).includes('spring gathering'), 'no prompt text');
  assert.equal((await call(H, 'GET', '/api/ai/usage', { cookie: admin })).status, 403, 'the platform admin is not a reader here');

  // The org's own spend cap is enforced on its own key.
  assert.equal((await call(H, 'PUT', '/api/ai/cap', { cookie: lead, body: { capUsd: -1 } })).status, 400);
  const capped = await call(H, 'PUT', '/api/ai/cap', { cookie: lead, body: { capUsd: 0 } });
  assert.equal(capped.status, 200, capped.json?.error);
  assert.equal(capped.json.capUsd, 0);
  assert.equal(capped.json.usage.level, 'stop');
  const stopped = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt: 'Draft three bullet points for our members about the spring gathering.' } });
  assert.equal(stopped.status, 429);
  assert.match(stopped.json.error, /spend cap/);
  const lifted = await call(H, 'PUT', '/api/ai/cap', { cookie: lead, body: { capUsd: null } });
  assert.equal(lifted.json.capUsd, null);
  assert.equal(lifted.json.usage.level, 'ok');

  const gone = await call(H, 'DELETE', '/api/ai/key?provider=google', { cookie: lead });
  assert.equal(gone.status, 200);
  assert.equal(gone.json.provider, 'anthropic', 'back to Claude when the engine’s key goes');
  assert.equal(gone.json.mode, 'platform');
  assert.equal(gone.json.keys.google, null);
});

test('Compare checks a prompt once, then asks every engine with a key (alpha 0.10)', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Cmp', slug: 'aicmp', plan: 'standard', adminEmail: 'lead@aicmp.example' } });
  assert.ok(r.status < 300, r.json?.error);
  const orgId = r.json.id ?? r.json.org?.id;
  const H = 'aicmp.localhost';
  const lead = await signIn('lead@aicmp.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const prompt = 'Draft three bullet points for our members about the spring gathering and what to bring.';

  const p0 = (await call(H, 'GET', '/api/ai/compare', { cookie: lead })).json;
  assert.deepEqual(p0.lanes.map((l) => l.ready), [true, false, false], 'only Claude, on Dashi’s key');
  assert.equal((await call(H, 'POST', '/api/ai/compare', { cookie: lead, body: { prompt } })).status, 400, 'needs two engines');

  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { allowOwn: true } });
  await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { provider: 'openai', key: 'sk-proj-test0000000000000000000000oa11' } });
  await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { provider: 'google', key: 'AIzaSyTest000000000000000000000000gm11' } });
  const p1 = (await call(H, 'GET', '/api/ai/compare', { cookie: lead })).json;
  assert.deepEqual(p1.lanes.map((l) => l.source), ['platform', 'own', 'own']);
  assert.equal(p1.lanes[1].model, 'gpt-6.2-astra', 'the same tier as the org’s Claude Opus');
  assert.equal(p1.runsLeft, 30);
  assert.equal((await call(H, 'POST', '/api/ai/compare', { cookie: lead, body: { prompt } })).status, 400, 'needs the terms tick');

  const run = await call(H, 'POST', '/api/ai/compare', { cookie: lead, body: { prompt, acceptTerms: true } });
  assert.equal(run.status, 200, run.json?.error);
  assert.deepEqual(run.json.requests.map((q) => q.provider), ['anthropic', 'openai', 'google']);
  assert.deepEqual(run.json.requests.map((q) => q.engine), ['Claude (mocked)', 'ChatGPT (mocked)', 'Gemini (mocked)']);
  assert.ok(run.json.requests.every((q) => q.status === 'answered' && q.cost > 0));
  assert.equal(new Set(run.json.requests.map((q) => q.task)).size, 1, 'one run, one task');
  assert.equal((await call(H, 'GET', '/api/ai/compare', { cookie: lead })).json.runsLeft, 29, 'a run on Dashi’s key counts once');

  const held = await call(H, 'POST', '/api/ai/compare', { cookie: lead, body: { prompt: 'Write an email to jo@example.org for the board about the March meeting, in 100 words.', acceptTerms: true } });
  assert.equal(held.status, 202);
  assert.equal(held.json.requests.length, 1, 'a held prompt goes to no engine');
  assert.equal(held.json.requests[0].status, 'held');
});

test('a Pipes engine block asks its own engine through the proxy (alpha 0.10)', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Pipe', slug: 'aipipe', plan: 'standard', adminEmail: 'lead@aipipe.example' } });
  const orgId = r.json.id ?? r.json.org?.id;
  const H = 'aipipe.localhost';
  const lead = await signIn('lead@aipipe.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const prompt = 'List three things to bring to the spring gathering, one line each.';
  const noKey = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt, provider: 'openai', acceptTerms: true, plugin: 'sandbox', task: 'sandbox' } });
  assert.equal(noKey.status, 403, 'no ChatGPT key, no ChatGPT block');
  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { allowOwn: true } });
  await call(H, 'PUT', '/api/ai/key', { cookie: lead, body: { provider: 'openai', key: 'sk-proj-test0000000000000000000000oa22' } });
  assert.equal((await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt, provider: 'openai', plugin: 'sandbox', task: 'sandbox' } })).status, 400, 'needs the terms tick');
  const gpt = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt, provider: 'openai', acceptTerms: true, plugin: 'sandbox', task: 'sandbox' } });
  assert.equal(gpt.status, 200, gpt.json?.error);
  assert.equal(gpt.json.request.provider, 'openai');
  assert.equal(gpt.json.request.engine, 'ChatGPT (mocked)');
  const cl = await call(H, 'POST', '/api/ai/ask', { cookie: lead, body: { prompt, provider: 'anthropic', plugin: 'sandbox', task: 'sandbox' } });
  assert.equal(cl.json.request.provider, 'anthropic', 'the Claude block still asks Claude, on Dashi’s key');
});

test('an org admin asks for its own AI keys by ticket; the platform admin turns it on (alpha 0.10)', async () => {
  const admin = await signIn('admin@localhost', 'localhost');
  const r = await call('localhost', 'POST', '/api/admin/orgs', { cookie: admin, body: { name: 'AI Ask', slug: 'aiask', plan: 'standard', adminEmail: 'lead@aiask.example' } });
  const orgId = r.json.id ?? r.json.org?.id;
  const H = 'aiask.localhost';
  const lead = await signIn('lead@aiask.example', H);
  const org = (await call(H, 'GET', '/api/docs/org', { cookie: lead })).json ?? {};
  await call(H, 'PUT', '/api/docs/org', { cookie: lead, body: { ...org, plugins: { ...org.plugins, ai: true } } });
  const s0 = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(s0.mayAskOwn, true);
  assert.equal(s0.mayAddOwn, false);
  assert.equal(s0.keyRequest, null);
  const tk = await call(H, 'POST', '/api/tickets', { cookie: lead, body: { kind: 'ai-keys', title: 'Turn on our own AI keys (Gemini)', body: 'We’d like Gemini.', context: { aiEngine: 'google' } } });
  assert.equal(tk.status, 201, tk.json?.error);
  assert.equal(tk.json.kind, 'ai-keys');
  assert.equal((await call(H, 'POST', '/api/tickets', { cookie: lead, body: { kind: 'ai-keys', title: 'Again', body: 'Again' } })).status, 409, 'one open request at a time');
  const s1 = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(s1.keyRequest.id, tk.json.id);
  // The platform admin presses "Let them add their own keys": the client record flag, a reply, resolved.
  await call('localhost', 'PUT', `/api/admin/orgs/${orgId}/ai`, { cookie: admin, body: { allowOwn: true } });
  await call('localhost', 'PATCH', `/api/tickets/${tk.json.id}`, { cookie: admin, body: { status: 'resolved' } });
  const s2 = (await call(H, 'GET', '/api/ai/settings', { cookie: lead })).json;
  assert.equal(s2.mayAddOwn, true);
  assert.equal(s2.mayAskOwn, false);
  assert.equal(s2.keyRequest, null);
});
