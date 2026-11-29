// Idle sign-out and dashi.toml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseToml, loadSettingsFile, settingsView, findSettingsFile } from '../server/settingsFile.js';
import { idleState } from '../src/platform/idle.js';

test('dashi.toml: tables, comments, strings, numbers, booleans and arrays', () => {
  const t = parseToml('# top\n[platform]\nbase_domain = "dashiapp.ca" # here\nhttps = true\n[security]\nidle_minutes = 30\nlist = ["a", \'b\']\nname = "a # not a comment"');
  assert.deepEqual(t, { 'platform.base_domain': 'dashiapp.ca', 'platform.https': true, 'security.idle_minutes': 30, 'security.list': ['a', 'b'], 'security.name': 'a # not a comment' });
  assert.throws(() => parseToml('[x]\nwhat'), /line 2/);
  assert.throws(() => parseToml('a = 1\na = 2'), /twice/);
});

test('the environment wins over the file, secrets are refused, and the admin view never shows a secret', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dashi-toml-'));
  writeFileSync(join(dir, 'dashi.toml'), '[platform]\nbase_domain = "file.example"\nopen_signup = false\n[security]\nidle_minutes = 15\n[secrets]\nanthropic_api_key = "sk-ant-nope"\n[odd]\nthing = 1\n');
  const env = { DASHI_CONFIG: join(dir, 'dashi.toml'), BASE_DOMAIN: 'env.example', STRIPE_SECRET_KEY: 'sk_test_x' };
  const info = loadSettingsFile(env, dir);
  assert.equal(env.BASE_DOMAIN, 'env.example', 'environment wins');
  assert.equal(env.IDLE_MINUTES, '15');
  assert.equal(env.OPEN_SIGNUP, 'false');
  assert.equal(env.ANTHROPIC_API_KEY, undefined, 'a secret in the file is ignored');
  assert.deepEqual(info.refused, ['secrets.anthropic_api_key']);
  assert.deepEqual(info.unknown, ['odd.thing']);
  const view = settingsView(env, info);
  const by = (e) => view.find((v) => v.env === e);
  assert.equal(by('BASE_DOMAIN').source, 'environment');
  assert.equal(by('IDLE_MINUTES').source, 'file');
  assert.equal(by('SESSION_DAYS').source, 'default');
  assert.equal(by('STRIPE_SECRET_KEY').value, 'set');
  assert.ok(!JSON.stringify(view).includes('sk_test_x'));
  // A broken file is reported, not fatal.
  writeFileSync(join(dir, 'bad.toml'), 'nope nope');
  assert.match(loadSettingsFile({ DASHI_CONFIG: join(dir, 'bad.toml') }, dir).error, /line 1/);
  // Tests never pick up a stray file.
  assert.equal(findSettingsFile({ NODE_ENV: 'test' }, dir), null);
});

test('idle state: ok, a warning two minutes before, then out', () => {
  const m = 60_000;
  assert.equal(idleState(10 * m, 0, 30).state, 'ok');
  assert.equal(idleState(28.5 * m, 0, 30).state, 'warn');
  assert.ok(idleState(28.5 * m, 0, 30).left <= 1.5 * m);
  assert.equal(idleState(30 * m, 0, 30).state, 'out');
  // A short limit warns in its last quarter.
  assert.equal(idleState(3.5 * m, 0, 5).state, 'ok');
  assert.equal(idleState(4 * m, 0, 5).state, 'warn');
});
