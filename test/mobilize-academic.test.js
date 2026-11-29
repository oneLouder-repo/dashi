import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateMobilize } from '../src/mobilize/model.js';
import { actuaMobilize } from '../src/mobilize/actua.js';
import { addStage2 } from '../src/mobilize/actua2.js';
import { addAcademic, ACTUA_CALLS } from '../src/mobilize/actua3.js';
import { migrateCall, wordCount, fitWords, countdown, callsInOrder, abstractStarter, submissionCheck, creditStatement, keyDates, academicTally } from '../src/mobilize/academic.js';
import { followStationColours } from '../src/platform/podcasts.js';
import { toneOf, setCoverTones, coverTone } from '../src/ui/standIn.js';
import { themeColours } from '../src/platform/themes.js';

const actua = () => addAcademic(addStage2(actuaMobilize(), null));

test('calls migrate to a safe shape', () => {
  const c = migrateCall({ id: 'c1', kind: 'nope', status: 'nope', limit: '250.4', deadline: '2027-01-02T10:00:00Z', authors: [{ name: 'A', roles: ['writing', 'bogus'] }] });
  assert.equal(c.kind, 'conference');
  assert.equal(c.status, 'watching');
  assert.equal(c.limit, 250);
  assert.equal(c.deadline, '2027-01-02');
  assert.deepEqual(c.authors[0].roles, ['writing']);
  assert.deepEqual(migrateMobilize({}).calls, {});
});

test('words are counted and fitted to a limit', () => {
  assert.equal(wordCount('Youth are ahead — of their teachers’ AI use, in 2026.'), 10);
  assert.equal(wordCount(''), 0);
  const t = 'One two three. Four five six seven. Eight nine ten.';
  assert.equal(fitWords(t, 20), t);
  assert.equal(fitWords(t, 8), 'One two three. Four five six seven.');
  assert.ok(wordCount(fitWords('a b c d e f g h i j', 4)) <= 4);
});

test('a countdown says how far away a deadline is', () => {
  assert.deepEqual(countdown('2026-12-12', '2026-11-28'), { days: 14, label: 'In 14 days', tone: 'soon' });
  assert.equal(countdown('2026-11-28', '2026-11-28').label, 'Today');
  assert.equal(countdown('2026-11-20', '2026-11-28').tone, 'late');
  assert.equal(countdown('2027-06-01', '2026-11-28').tone, 'ahead');
  assert.equal(countdown(null, '2026-11-28').tone, null);
});

test('Actua’s example calls: open ones by deadline, all marked as examples', () => {
  const doc = actua();
  assert.equal(Object.keys(doc.calls).length, ACTUA_CALLS.length);
  assert.ok(ACTUA_CALLS.every((c) => c.title.startsWith('Example')));
  const { open, closed } = callsInOrder(doc, '2026-11-28');
  assert.deepEqual(open.map((r) => r.call.id), ['call-forum-2027', 'call-issue-families', 'call-chapter-systems', 'call-land-gathering']);
  assert.deepEqual(closed.map((r) => r.call.id), ['call-teachers-2026']);
  assert.equal(academicTally(doc, '2026-11-28').next.title, doc.calls['call-forum-2027'].title);
  // Idempotent: a second pass changes nothing.
  assert.deepEqual(addAcademic(doc).calls, doc.calls);
});

test('the submission check names what is missing, and held knowledge waits for its holders', () => {
  const doc = actua();
  assert.equal(submissionCheck(doc, doc.calls['call-forum-2027']).ready, true);
  const empty = submissionCheck(doc, doc.calls['call-issue-families']);
  assert.equal(empty.ready, false);
  assert.deepEqual(empty.checks.filter((c) => !c.ok).map((c) => c.id), ['abstract', 'authors', 'corresponding', 'writing']);
  const land = submissionCheck(doc, doc.calls['call-land-gathering']);
  const holders = land.checks.find((c) => c.id === 'holders');
  assert.ok(holders, 'a call on held knowledge checks for its holders');
  assert.equal(holders.ok, false, 'not before the holders sign off on the object');
  const over = { ...doc.calls['call-forum-2027'], abstract: 'word '.repeat(260) };
  assert.equal(submissionCheck(doc, over).checks.find((c) => c.id === 'abstract').ok, false);
});

test('an abstract starts from the knowledge, within the word limit', () => {
  const doc = actua();
  const c = { ...doc.calls['call-issue-families'], limit: 40 };
  const a = abstractStarter(doc, c);
  assert.ok(a.length > 0);
  assert.ok(wordCount(a) <= 40);
  assert.equal(abstractStarter(doc, { ...c, objectIds: [] }), '');
});

test('the CRediT statement lists each author with what they did', () => {
  const doc = actua();
  const s = creditStatement(doc.calls['call-forum-2027']);
  assert.match(s.line, /^Research and evaluation lead \(to name\)\*, AI programs lead/);
  assert.match(s.statement, /Conceptualization, Formal analysis, Writing: original draft\./);
  assert.equal(s.corresponding, 'Research and evaluation lead (to name)');
});

test('key dates for the roadmap: major deliverables and deadlines, minor ones on request', () => {
  const doc = actua();
  const major = keyDates(doc);
  assert.ok(major.length > 0);
  assert.ok(major.every((k) => k.major));
  assert.ok(major.some((k) => k.kind === 'call') && major.some((k) => k.kind === 'deliverable'));
  assert.deepEqual(major.map((k) => k.date), [...major.map((k) => k.date)].sort());
  const all = keyDates(doc, { minor: true });
  assert.ok(all.length > major.length);
  assert.ok(all.some((k) => k.kind === 'output'));
  assert.ok(keyDates(doc, { from: '2027-01-01', to: '2027-03-31' }).every((k) => k.date >= '2027-01-01' && k.date <= '2027-03-31'));
  // Held knowledge never puts its working title on Plan's roadmap.
  assert.ok(!all.some((k) => k.kind === 'output' && k.hash === '#object/ko-land-based' && !/held knowledge/.test(k.title)));
});

test('series matched to the station’s colours follow them', () => {
  const doc = { podcasts: { a: { id: 'a', accent: '#9B1D3A' }, b: { id: 'b', accent: '#2f7f9c' }, c: { id: 'c', accent: 'theme:accent' }, d: { id: 'd', accent: null } } };
  assert.deepEqual(followStationColours(doc, { primary: '#9b1d3a', accent: '#1f7a72' }), ['a']);
  assert.equal(doc.podcasts.a.accent, 'theme:primary');
  assert.equal(doc.podcasts.b.accent, '#2f7f9c');
  setCoverTones({ primary: '#123456' });
  assert.equal(toneOf('theme:primary', 'x'), '#123456');
  assert.equal(toneOf('theme:accent', 'x'), coverTone('x'), 'a role the theme lacks falls back to a calm tone');
  assert.equal(toneOf('#abcdef', 'x'), '#abcdef');
  assert.equal(toneOf('theme:primary', 'x', { primary: '#000000' }), '#000000');
  setCoverTones({});
  assert.deepEqual(themeColours({ palette: 'custom', base: 'light', colors: { primary: ' #9b1d3a ', secondary: 'nope' } }), { primary: '#9b1d3a' });
});

import { rollup, fundersPack, packQuarters } from '../src/mobilize/reports.js';
import { STARTERS, AREA_KINDS } from '../src/platform/plandocs.js';

test('the funder pack leaves held and internal knowledge out, and only counts it', () => {
  const doc = migrateMobilize(actua());
  const today = '2026-11-28';
  const qs = packQuarters(doc, today);
  assert.deepEqual(qs.map((q) => q.key), [...qs].map((q) => q.key).sort().reverse(), 'newest first');
  assert.ok(qs.length > 0);
  const key = qs.find((q) => rollup(doc, q.key, today).shared.length)?.key;
  assert.ok(key, 'some quarter shared something');
  const open = fundersPack(doc, key, today);
  const r = rollup(doc, key, today);
  const hide = r.shared[0].object;
  hide.consent = { ...(hide.consent ?? {}), share: 'held' };
  const pack = fundersPack(doc, key, today);
  assert.ok(pack.withheld >= 1);
  assert.ok(!pack.shared.some((s) => s.from === hide.title));
  assert.ok(!pack.heard.some((s) => s.from === hide.title));
  assert.ok(pack.stats.shared < open.stats.shared || open.withheld > 0);
  assert.equal(pack.quarter.key, key);
});

test('the roll-up counts calls sent or presented in the quarter', () => {
  const doc = migrateMobilize(actua());
  const today = '2026-11-28';
  const keys = packQuarters(doc, today).map((q) => q.key);
  const all = keys.flatMap((k) => rollup(doc, k, today).calls);
  assert.ok(all.every((c) => c.submittedAt || ['accepted', 'presented'].includes(c.status)));
});

test('the Plan designer offers a Knowledge report starter', () => {
  const starters = Array.isArray(STARTERS) ? STARTERS : Object.values(STARTERS);
  const k = starters.find((s) => s.id === 'knowledge');
  assert.ok(k, 'knowledge starter');
  assert.equal(k.needs, 'mobilize');
  const kinds = Array.isArray(AREA_KINDS) ? AREA_KINDS : Object.values(AREA_KINDS);
  assert.ok(kinds.some((a) => a.id === 'knowledge'));
});
