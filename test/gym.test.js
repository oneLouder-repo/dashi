import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLIPS, SLIP_KINDS, scoreSlips, GYM, gymScore, whyOf } from '../src/ai/gym.js';
import { SECTOR_PROFILES } from '../src/ai/ontology.js';

// AI governance stage 6: the first literacy tools.
test('every Spot the Slip round has slips of known kinds and some sound sentences', () => {
  for (const r of SLIPS) {
    const slips = r.answer.filter((x) => x.slip);
    assert.ok(slips.length >= 2 && slips.length < r.answer.length, r.id);
    for (const x of slips) assert.ok(SLIP_KINDS[x.slip.kind] && x.slip.why, `${r.id}: ${x.t}`);
  }
  assert.deepEqual([...new Set(SLIPS.map((r) => r.sector))].sort(), ['any', 'education', 'health', 'law']);
});

test('scoring a round: found, missed and doubted', () => {
  const r = SLIPS[0];
  const slipAt = r.answer.map((x, i) => (x.slip ? i : -1)).filter((i) => i >= 0);
  assert.equal(scoreSlips(r, slipAt).score, 100);
  const one = scoreSlips(r, [slipAt[0], 0]);
  assert.equal(one.found.length, 1);
  assert.equal(one.missed.length, slipAt.length - 1);
  assert.equal(one.doubted.length, 1);
  assert.ok(one.score < 50);
  assert.equal(scoreSlips(r, []).score, 0);
});

test('Prompt Gym coaches a weak prompt and rewards a grounded, careful one', () => {
  const sc = GYM.find((x) => x.id === 'board-summary');
  const weak = gymScore(sc, 'summarise');
  assert.ok(weak.total < 40);
  assert.ok(weak.coach.some((c) => c.id === 'audience') && weak.coach.some((c) => c.id === 'given'));
  const strong = gymScore(sc, `Summarise these meeting notes for our board in one page: three bullets of decisions, then a short paragraph. Use only these notes, and flag anything you are not sure of. Notes: ${sc.notes}`);
  assert.ok(strong.total >= 90, String(strong.total));
  const leaky = gymScore(GYM.find((x) => x.id === 'health-handout'), 'Write a handout for patients about a diabetes check-up for Mrs Jones, health card 1234 567 890, diagnosed with diabetes, one page.');
  assert.equal(leaky.care, 0);
  assert.ok(leaky.blocked);
  const policy = [{ id: 'p', level: 'block', useCase: 'Ranking applicants', safeguards: '', words: ['rank applicants'] }];
  assert.equal(gymScore(sc, 'Rank applicants for the board seat from these notes, in a table, for the board.', { policy }).care, 0);
});

test('Why did it say that? lists what went in, the rules, the words and what to check', () => {
  const pack = { id: 'p', short: 'Clinic words', byId: new Map() };
  const request = {
    text: 'Write a handout on flu shots for patients.', engine: 'Claude (mocked)', status: 'answered',
    reply: 'Flu shots are free for everyone.\nA 2023 study found 80% fewer visits.\nTake 500 mg of acetaminophen first.',
    findings: [{ id: 'names', level: 'care', title: 'Names of people you work with' }, { id: 'policy-x', level: 'stop', title: 'Your AI policy: Lab results' }],
  };
  const w = whyOf({ request, promptTags: [{ pack, tags: [{ id: 'imm', label: 'Immunization', path: ['Care', 'Immunization'] }] }], answerTags: [{ pack, tags: [{ id: 'imm', label: 'Immunization' }, { id: 'rx', label: 'Prescription' }] }], profile: SECTOR_PROFILES.health });
  assert.equal(w.mocked, true);
  assert.deepEqual(w.removed, ['Names of people you work with']);
  assert.equal(w.rules.length, 2);
  assert.deepEqual(w.landed.map((x) => x.label), ['Immunization']);
  assert.deepEqual(w.brought.map((x) => x.label), ['Prescription']);
  assert.ok(w.check.some((x) => /500 mg/.test(x.line)), 'the dose is flagged by the health scope check');
  assert.ok(w.check.some((x) => /2023 study/.test(x.line)), 'the figure and study are flagged to check');
  assert.ok(!w.check.some((x) => /free for everyone/.test(x.line)));
});
