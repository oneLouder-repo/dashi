import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMAIN_STEPS, stepsFor, ticksOf, manualStep } from '../src/platform/domainSteps.js';

test('the custom domain checklist ticks what Dashi can see and keeps the rest for people', () => {
  assert.equal(DOMAIN_STEPS.length, 10);
  const pending = stepsFor({ status: 'pending', createdAt: 5 });
  assert.equal(pending.done, 1, 'only "added"');
  assert.equal(pending.next, 'intake');
  assert.equal(pending.of, 8, 'the optional steps don’t count');
  const live = stepsFor({ status: 'active', primary: true, httpsAt: 9 }, { intake: { at: 1, by: 'Admin' }, ttl: { at: 2 } });
  assert.deepEqual(live.steps.filter((s) => s.done).map((s) => s.id), ['intake', 'ttl', 'added', 'verified', 'active', 'https', 'primary']);
  assert.equal(live.next, 'closed');
  assert.equal(live.finished, false);
  assert.equal(stepsFor({ status: 'active', primary: true, httpsAt: 9 }, { intake: { at: 1 }, ttl: { at: 1 }, closed: { at: 3 } }).finished, true);
  assert.equal(stepsFor({ status: 'verified', primary: true, httpsAt: 9 }).steps.find((s) => s.id === 'primary').done, false, 'main address counts once live');
  assert.equal(manualStep('intake'), true);
  assert.equal(manualStep('active'), false);
  assert.equal(manualStep('nope'), false);
  assert.deepEqual(ticksOf('not json'), {});
  assert.deepEqual(ticksOf('[1]'), {});
});
