import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stripe billing: the Stripe card (keys pasted in Payments, sealed, last four shown) and the sync check.
// No Stripe Fly secrets here, so the saved keys are the ones in force.
const dataDir = mkdtempSync(join(tmpdir(), 'dashi-stripe-'));
Object.assign(process.env, {
  DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test',
  SUPER_ADMIN_PASSWORD: 'a long test passphrase', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '',
});
const { secretProblem, secretHint, stripeMode, syncReport, currentSubOf } = await import('../server/billing.js');

const SECRET = 'sk_test_51abcDEFghiJKLmno1234';
const SIGNING = 'whsec_testSigningSecret9876';
let subs = [];
const seen = [];
const stripeFetch = async (url, init) => {
  seen.push({ url: String(url), auth: init.headers.authorization });
  const path = new URL(url).pathname.replace('/v1/', '');
  const body = path === 'account' ? { id: 'acct_1', country: 'CA', settings: { dashboard: { display_name: 'Dashi test' } } }
    : path === 'subscriptions' ? { object: 'list', data: subs, has_more: false } : null;
  return new Response(JSON.stringify(body ?? { error: { message: 'No such thing' } }), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
};

let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true, stripeFetch }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(host, method, path, { body, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }), ...headers,
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function devSignIn(email, host = 'localhost') {
  const opts = await call(host, 'GET', '/api/auth/options');
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify({ userId: opts.json.dev.find((u) => u.email === email).id }));
    const req = request({ host: '127.0.0.1', port: srv.port, method: 'POST', path: '/api/auth/dev', headers: { host, 'content-type': 'application/json', 'x-toolbox': '1' } }, (res) => {
      res.resume(); res.on('end', () => resolve(res.headers['set-cookie'][0].split(';')[0]));
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
const sign = (body, secret) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`; };

/* ------------------------------------------------------------- units */
test('pasted secrets are checked, and only their last four are ever shown', () => {
  assert.equal(secretProblem('stripe_secret', SECRET), null);
  assert.equal(secretProblem('stripe_secret', 'rk_live_abcdefgh1234'), null, 'a restricted key will do');
  assert.match(secretProblem('stripe_secret', 'pk_test_abcdefgh1234'), /publishable/);
  assert.match(secretProblem('stripe_secret', 'hello'), /doesn’t look like/);
  assert.match(secretProblem('stripe_webhook', SECRET), /signing secret/);
  assert.equal(secretProblem('stripe_webhook', SIGNING), null);
  assert.equal(secretHint(SECRET), '1234');
  assert.equal(stripeMode(SECRET), 'test');
  assert.equal(stripeMode('sk_live_x'), 'live');
  assert.equal(stripeMode(''), null);
});

test('the sync check lists every place Dashi and Stripe disagree', () => {
  const settings = { prices: { basic: { month: 'price_bm', year: 'price_by' }, standard: { month: 'price_sm' } } };
  const sub = (id, org, price, status = 'active', extra = {}) => ({ id, customer: `cus_${org}`, status, created: 100, metadata: { org_id: org }, items: { data: [{ price: { id: price } }] }, ...extra });
  const orgs = [
    { id: 'a', name: 'A', plan: 'basic', billing: { status: 'active' } }, // matches
    { id: 'b', name: 'B', plan: 'free', billing: {} }, // paying for standard in Stripe
    { id: 'c', name: 'C', plan: 'standard', billing: {} }, // nothing paid
    { id: 'd', name: 'D', plan: 'basic', billing: { comp: true } }, // free account still charged
    { id: 'e', name: 'E', plan: 'basic', billing: { status: 'active' } }, // cancelled in Stripe
    { id: 'f', name: 'F', plan: 'basic', billing: { status: 'trialing' } }, // status out of date
    { id: 'g', name: 'G', plan: 'free', billing: {} }, // free and nothing: fine
  ];
  const all = [sub('s_a', 'a', 'price_bm'), sub('s_b', 'b', 'price_sm'), sub('s_d', 'd', 'price_bm'), sub('s_e', 'e', 'price_bm', 'canceled'),
    sub('s_f', 'f', 'price_by'), sub('s_x', 'zz', 'price_bm'), sub('s_old', 'a', 'price_sm', 'canceled', { created: 50 })];
  const r = syncReport({ orgs, subs: all, settings });
  const by = Object.fromEntries(r.issues.map((i) => [i.orgId ?? i.subscriptionId, i]));
  assert.equal(r.checked, 7);
  assert.equal(r.matched, 2, 'A and G match');
  assert.equal(by.b.kind, 'plan'); assert.equal(by.b.fix, true);
  assert.equal(by.c.kind, 'no-subscription'); assert.equal(by.c.fix, false);
  assert.equal(by.d.kind, 'charging-free');
  assert.equal(by.e.kind, 'plan'); assert.match(by.e.text, /canceled/);
  assert.equal(by.f.kind, 'status'); assert.equal(by.f.fix, true);
  assert.equal(by.s_x.kind, 'orphan');
  assert.equal(currentSubOf(orgs[0], all).id, 's_a', 'a paying subscription speaks before an older cancelled one');
});

/* ------------------------------------------------------------- server */
test('the Stripe card seals the keys, shows the last four, and the saved signing secret checks webhooks', async () => {
  const admin = await devSignIn('admin@localhost');
  let x = (await call('localhost', 'GET', '/api/admin/billing', { cookie: admin })).json;
  assert.equal(x.stripe.connected, false);
  assert.equal(x.stripe.secret.source, null);
  assert.equal((await call('localhost', 'PUT', '/api/admin/billing/keys', { cookie: admin, body: { secretKey: 'pk_test_abcdefgh1234' } })).status, 400);
  const amara = await devSignIn('amara@example.org', 'example.localhost');
  assert.equal((await call('example.localhost', 'PUT', '/api/admin/billing/keys', { cookie: amara, body: { secretKey: SECRET } })).status, 403, 'only the platform admin');

  const saved = await call('localhost', 'PUT', '/api/admin/billing/keys', { cookie: admin, body: { secretKey: SECRET, webhookSecret: SIGNING } });
  assert.equal(saved.status, 200);
  assert.ok(!saved.text.includes(SECRET) && !saved.text.includes(SIGNING), 'a secret never comes back');
  x = (await call('localhost', 'GET', '/api/admin/billing', { cookie: admin }));
  assert.ok(!x.text.includes(SECRET) && !x.text.includes(SIGNING));
  assert.deepEqual([x.json.stripe.connected, x.json.stripe.mode, x.json.stripe.webhook], [true, 'test', true]);
  assert.deepEqual([x.json.stripe.secret.hint, x.json.stripe.secret.source, x.json.stripe.signing.hint], ['1234', 'saved', '9876']);
  const row = srv.db.prepare("SELECT sealed FROM platform_secrets WHERE name = 'stripe_secret'").get();
  assert.ok(!String(row.sealed).includes('sk_test'), 'stored sealed, not in the clear');

  const check = (await call('localhost', 'POST', '/api/admin/billing/keys/check', { cookie: admin })).json;
  assert.equal(check.ok, true); assert.equal(check.name, 'Dashi test');
  assert.equal(seen.at(-1).auth, `Bearer ${SECRET}`, 'the saved key is the one used');

  const event = JSON.stringify({ id: 'evt_card_1', type: 'invoice.paid', data: { object: { customer: 'cus_none', amount_paid: 100 } } });
  assert.equal((await call('localhost', 'POST', '/api/stripe/webhook', { body: event, headers: { 'stripe-signature': sign(event, 'whsec_other') } })).status, 400);
  assert.equal((await call('localhost', 'POST', '/api/stripe/webhook', { body: event, headers: { 'stripe-signature': sign(event, SIGNING) } })).status, 200);

  const health = (await call('localhost', 'GET', '/api/admin/health', { cookie: admin })).json;
  assert.equal(health.stripe.connected, true);
  const audit = (await call('localhost', 'GET', '/api/admin/audit-log', { cookie: admin })).json;
  assert.ok(audit.some((r) => r.action === 'Stripe secret key saved'));
  assert.ok(!JSON.stringify(audit).includes(SECRET));
});

test('the sync check finds a mismatch, and “Use Stripe’s” sets the plan and writes the billing log', async () => {
  const admin = await devSignIn('admin@localhost');
  await call('localhost', 'PUT', '/api/admin/billing', { cookie: admin, body: { prices: { standard: { month: 'price_sm', year: 'price_sy' } } } });
  const org = (await call('localhost', 'GET', '/api/admin/orgs', { cookie: admin })).json.find((o) => o.id === 'org-riverbend');
  await call('localhost', 'PATCH', `/api/admin/orgs/${org.id}`, { cookie: admin, body: { plan: 'basic' } });
  subs = [{ id: 'sub_rb', customer: 'cus_rb', status: 'active', created: 1, metadata: { org_id: org.id }, items: { data: [{ price: { id: 'price_sy', recurring: { interval: 'year' } }, current_period_end: 1_900_000_000 }] } }];
  const r = (await call('localhost', 'POST', '/api/admin/billing/sync', { cookie: admin })).json;
  const mine = r.issues.find((i) => i.orgId === org.id);
  assert.equal(mine.kind, 'plan');
  assert.equal(mine.fix, true);
  const fixed = (await call('localhost', 'POST', '/api/admin/billing/sync/apply', { cookie: admin, body: { orgId: org.id } })).json;
  assert.equal(fixed.plan, 'standard');
  assert.equal(fixed.billing.subscriptionId, 'sub_rb');
  const again = (await call('localhost', 'POST', '/api/admin/billing/sync', { cookie: admin })).json;
  assert.equal(again.issues.find((i) => i.orgId === org.id), undefined, 'matches now');
  const log = (await call('localhost', 'GET', `/api/admin/orgs/${org.id}/record`, { cookie: admin })).json.billingLog;
  assert.ok(log.some((l) => l.kind === 'plan' && l.to_value === 'standard' && l.note === 'Stripe sync check'));
  assert.equal((await call('localhost', 'POST', '/api/admin/billing/sync/apply', { cookie: admin, body: { orgId: 'org-example' } })).status, 409, 'nothing in Stripe to copy');
});

test('removing the saved key disconnects Stripe', async () => {
  const admin = await devSignIn('admin@localhost');
  await call('localhost', 'PUT', '/api/admin/billing/keys', { cookie: admin, body: { clear: 'stripe_secret' } });
  const x = (await call('localhost', 'GET', '/api/admin/billing', { cookie: admin })).json;
  assert.equal(x.stripe.connected, false);
  assert.equal(x.stripe.webhook, true, 'the signing secret stays');
  assert.equal((await call('localhost', 'POST', '/api/admin/billing/sync', { cookie: admin })).status, 502);
});
