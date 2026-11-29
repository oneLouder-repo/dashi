import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardsOf, ruleOfFinding, mayLead, newFlag, digestOf, digestLines, lastMonth, BUILT_IN } from '../src/ai/rulecards.js';
import { installPlan, BLANK, recordId } from '../src/ai/profiles.js';

// AI governance stage 2: every rule a plain sentence with an owner and a review date.
const policy = installPlan({}, BLANK, { at: '2026-01-10T00:00:00Z' }).docs['plugin/ai-policy'];

test('policy rules become cards in plain words, red first, then Dashi’s own checks', () => {
  const cards = cardsOf({ policy, ai: { settings: { leads: ['s-lead'] } }, today: '2026-11-29' });
  assert.equal(cards[0].level, 'block');
  assert.match(cards[0].sentence, /^Don’t send prompts for deciding who gets/);
  assert.match(cards[0].sentence, /“shortlist”/);
  assert.equal(cards[0].owner, 's-lead', 'the AI lead owns a rule nobody else owns');
  assert.equal(cards[0].pack, 'blank');
  assert.equal(cards[0].reviewBy, '2027-01-10', 'a year after it was made');
  assert.equal(cards.filter((c) => c.kind === 'check').length, BUILT_IN.length);
  const green = cards.find((c) => c.level === 'go');
  assert.match(green.sentence, /fine to go ahead, with this care: A person reads it before it goes out\.$/);
});

test('what people set on a card wins; reviews come due', () => {
  const rid = recordId('blank', 'rule-personal');
  const ai = { cards: { [rid]: { owner: 's-7', reviewBy: '2026-12-15', sentence: 'Our words.' } } };
  const c = cardsOf({ policy, ai, today: '2026-11-29' }).find((x) => x.ruleId === rid);
  assert.equal(c.owner, 's-7'); assert.equal(c.sentence, 'Our words.');
  assert.equal(c.due, false); assert.equal(c.soon, true);
  assert.equal(cardsOf({ policy, ai, today: '2026-12-15' }).find((x) => x.ruleId === rid).due, true);
});

test('findings name their rule; flags keep the prompt only when shared', () => {
  assert.equal(ruleOfFinding('policy-abc'), 'abc');
  assert.equal(ruleOfFinding('health'), 'check:health');
  const f = newFlag({ id: 'f1', findingId: 'policy-abc', title: 'Your AI policy: X', note: ' wrong ' });
  assert.equal(f.prompt, null); assert.equal(f.note, 'wrong'); assert.equal(f.status, 'open');
  assert.equal(newFlag({ id: 'f2', findingId: 'health', prompt: 'the text' }).prompt, 'the text');
});

test('the admin or a named AI lead may lead', () => {
  const ai = { settings: { leads: ['s-1'] } };
  assert.ok(mayLead({ isAdmin: true, ai }));
  assert.ok(mayLead({ staffId: 's-1', ai }));
  assert.ok(!mayLead({ staffId: 's-2', ai }));
});

test('the monthly digest counts, never quotes', () => {
  const rid = recordId('blank', 'rule-decisions');
  const ai = { flags: { f1: { ...newFlag({ id: 'f1', findingId: `policy-${rid}`, prompt: 'SECRET' }), at: '2026-11-03T00:00:00Z' } } };
  const requests = [{ findings: [{ id: `policy-${rid}` }, { id: 'health' }] }, { findings: [{ id: 'health' }] }, { findings: [{ id: 'short' }] }];
  const d = digestOf({ policy, ai, requests, month: '2026-11', today: '2026-12-01' });
  assert.equal(d.prompts, 3);
  assert.deepEqual(d.fired.map((x) => [x.title, x.n]), [['Health information', 2], ['Deciding who gets a service, a grant or a job', 1]]);
  assert.equal(d.flagged, 1); assert.equal(d.open, 1);
  const text = digestLines(d, { org: 'Tidemark Law' }).join('\n');
  assert.match(text, /3 prompts went through Dashi/);
  assert.ok(!text.includes('SECRET'));
  assert.equal(lastMonth('2026-01-01'), '2025-12');
});
