import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, SELF_CHECK, COURSES, pathFor, aiLiteracyCartridges, achievementOf, withAiLiteracy, literacyOf, LITERACY_PACK } from '../src/ai/path.js';
import { newNearMiss, digestOf, digestLines, cardsOf } from '../src/ai/rulecards.js';
import { briefingOf } from '../src/ai/briefing.js';
import { enrol, markDone, progress } from '../src/learning/records.js';

const org = { name: 'Example Org', staff: { a: { id: 'a', name: 'A', roleId: 'admin' }, b: { id: 'b', name: 'B', roleId: 'staff' }, g: { id: 'g', name: 'G', roleId: 'guest' } } };
const rules = [
  { id: 'r1', useCase: 'Ranking grant applicants', light: 'Red: not here', words: ['rank'] },
  { id: 'r2', useCase: 'Drafting a funder report', light: 'Green: go ahead', safeguards: 'A person checks it.' },
  { id: 'r3', useCase: 'Summarising case notes', light: 'Amber: with care', words: ['case notes'] },
];

test('the self-check finds gaps for a role and points to the courses that fill them', () => {
  for (const r of ROLES) for (const cmp of r.needs) assert.ok(SELF_CHECK.some((s) => s.cmp === cmp), `${r.id} needs ${cmp} with a statement`);
  for (const r of ROLES) for (const cmp of r.needs) assert.ok(COURSES.some((c) => c.competencies.includes(cmp)), `${cmp} has a course`);
  const blank = pathFor('staff', {});
  assert.equal(blank.ready, false);
  assert.equal(blank.gaps.length, ROLES[0].needs.length);
  const all = Object.fromEntries(SELF_CHECK.map((s) => [s.id, 'yes']));
  assert.equal(pathFor('ai-lead', all).ready, true);
  assert.deepEqual(pathFor('ai-lead', all).courses, []);
  const p = pathFor('board', { ...all, community: 'some' });
  assert.deepEqual(p.gaps, ['Community and held knowledge']);
  assert.deepEqual(p.courses.map((c) => c.id), ['crt_ai2']);
  // A board member isn't asked about prompt-writing.
  assert.ok(!pathFor('board', {}).gaps.includes('Asking well'));
  assert.deepEqual(pathFor('board', {}).courses.find((c) => c.id === 'crt_ai1').fills, ['Saying when AI helped']);
});

test('the courses are published cartridges with an Open Badges 3.0 achievement, and the rules course uses the org’s rules', () => {
  const cs = aiLiteracyCartridges('a', { rules, issuer: 'Example Org' });
  assert.deepEqual(cs.map((c) => c.id), COURSES.map((c) => c.id));
  for (const c of cs) {
    assert.equal(c.credential.rule, 'required-done');
    assert.deepEqual(c.credential.badge.type, ['Achievement']);
    assert.ok(c.credential.badge['@context'].some((u) => u.includes('ob/v3p0')));
    assert.equal(c.credential.badge.alignment.length, c.competencies.length);
    assert.equal(c.credential.badge.creator.name, 'Example Org');
    assert.ok(progress(c, null).of > 0, `${c.id} has required blocks`);
  }
  const ours = cs.at(-1);
  const lesson = Object.values(ours.blocks).find((b) => b.type === 'lesson');
  assert.match(lesson.body, /Don’t send prompts for ranking grant applicants/);
  const quiz = Object.values(ours.blocks).find((b) => b.type === 'quiz');
  assert.deepEqual(quiz.settings.questions.map((q) => q.answer), [2, 1, 0]);
  assert.equal(achievementOf({ id: 'x', title: 'X' }).name, 'X');
});

test('Teach gets the courses once, offered to everyone, and literacy counts who earned a badge', () => {
  let teach = withAiLiteracy({ cartridges: {}, offers: {} }, org, { rules, by: 'a' });
  assert.ok(teach.packs.includes(LITERACY_PACK));
  assert.equal(Object.keys(teach.offers).length, 4);
  teach = withAiLiteracy(teach, org, { rules: [], by: 'a' });
  assert.equal(Object.keys(teach.offers).length, 4);
  assert.match(Object.values(teach.cartridges.crt_ai_rules.blocks).find((b) => b.type === 'lesson').body, /will appear here/);
  const c = teach.cartridges.crt_ai3;
  let learn = enrol({ people: {} }, 'b', c);
  for (const b of Object.values(c.blocks).filter((x) => x.required)) learn = markDone(learn, 'b', c.id, b.id);
  learn = enrol(learn, 'a', teach.cartridges.crt_ai1);
  const lit = literacyOf(teach, learn, org);
  assert.equal(lit.people, 2);
  assert.equal(lit.earnedAny, 1);
  assert.equal(lit.joined, 2);
  assert.deepEqual(lit.courses.find((x) => x.id === 'crt_ai3'), { id: 'crt_ai3', title: c.title, there: true, joined: 1, earned: 1 });
});

test('near misses reach rule cards and the digest, and the board briefing has counts and no names', () => {
  const ai = { settings: { leads: ['a'] }, nearMisses: {
    n1: newNearMiss({ id: 'n1', at: '2026-11-10T10:00:00Z', by: 'b', what: 'Nearly pasted a case note', ruleId: 'r3', caught: 'checks' }),
    n2: newNearMiss({ id: 'n2', at: '2026-11-12T10:00:00Z', by: 'b', what: 'Sent a draft with a made-up figure', caught: 'nobody', harm: 'real' }),
    n3: newNearMiss({ id: 'n3', at: '2026-10-01T10:00:00Z', by: 'b', what: 'old', caught: 'bogus', harm: 'bogus' }),
  } };
  assert.equal(ai.nearMisses.n3.caught, 'person');
  assert.equal(ai.nearMisses.n3.harm, 'none');
  const policy = { collections: { rules: Object.fromEntries(rules.map((r) => [r.id, r])) } };
  const cards = cardsOf({ policy, ai, today: '2026-11-29' });
  assert.equal(cards.find((c) => c.ruleId === 'r3').missesOpen, 1);
  const d = digestOf({ policy, ai, requests: [], month: '2026-11', today: '2026-11-29' });
  assert.equal(d.nearMisses, 2);
  assert.equal(d.missedByAll, 1);
  assert.ok(digestLines(d).some((l) => /2 near misses were reported, 1 that nobody caught/.test(l)));
  const register = { collections: { tools: { t1: { name: 'Example Chat', status: 'Approved', dataHome: 'Canada' }, t2: { name: 'Example Notes', status: 'Trial' } } } };
  const b = briefingOf({ org: 'Example Org', register, cards, digest: d, nearMisses: Object.values(ai.nearMisses), literacy: { people: 4, there: true, earnedAny: 1, courses: [] }, health: { score: 81, grade: 'fair', entities: 40, checks: [] }, month: '2026-11' });
  assert.equal(b.headline.find((x) => x.label === 'near misses').value, '2');
  assert.equal(b.headline.find((x) => x.label.includes('badge')).value, '25%');
  assert.deepEqual(b.sections.map((x) => x.id), ['tools', 'rules', 'month', 'misses', 'literacy', 'health']);
  const text = b.sections.flatMap((x) => x.lines).join(' ');
  assert.match(text, /don’t yet know where the data goes/);
  assert.match(text, /did real harm/);
  assert.match(b.sections[2].title, /November 2026/);
  assert.ok(!/Nearly pasted|made-up figure/.test(text), 'no near-miss text in the briefing');
});
