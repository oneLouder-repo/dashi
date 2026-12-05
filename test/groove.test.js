// Groove (a personal experiment, stage 1): the platform-admin-only gate, the groovebox's timing and its pattern language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUse, docMode } from '../src/platform/access.js';
import { BUILT_IN_PLUGINS } from '../src/plugins.js';
import {
  REST, GHOST, HIT, ACCENT, euclid, rotate, stepTime, patternSeconds, stepsPerBeat, parseNote, noteName, stepInScale,
  blankGroove, addTrack, removeTrack, setSteps, rowOf, eventsAt, migrateGroove, MAX_TRACKS,
} from '../src/groove/model.js';
import { run, write, KITS } from '../src/groove/lang.js';

const row = (g, id, slot = 'A') => g.patterns[slot][id].s.map((v) => '.oxX'[v]).join('');

test('only the platform admin has a superOnly plugin, and only they get its document', () => {
  const groove = BUILT_IN_PLUGINS.find((p) => p.id === 'groove');
  assert.ok(groove.superOnly && groove.owns.includes('groove'));
  const org = { plugins: {} };
  assert.ok(!canUse(BUILT_IN_PLUGINS, org, 'groove', { role: 'admin', staffId: 's1' }), 'an org admin has no Groove');
  assert.ok(!canUse(BUILT_IN_PLUGINS, org, 'groove'), 'nor does someone with no role');
  assert.ok(canUse(BUILT_IN_PLUGINS, org, 'groove', { role: 'admin', isSuper: true }));
  assert.ok(!canUse(BUILT_IN_PLUGINS, { plugins: { groove: false } }, 'groove', { isSuper: true }), 'the org’s own switch still counts');
  assert.equal(docMode(BUILT_IN_PLUGINS, org, 'groove', { role: 'admin' }), 'public', 'nothing of it is served to anyone else');
  assert.equal(docMode(BUILT_IN_PLUGINS, org, 'groove', { role: 'admin', isSuper: true }), 'write');
});

test('timing: steps per beat, MPC swing and pattern length', () => {
  assert.equal(stepsPerBeat(16), 4);
  assert.equal(stepsPerBeat(32), 4);
  assert.equal(stepsPerBeat(12), 3);
  assert.equal(stepsPerBeat(24), 3);
  const g = { bpm: 120, swing: 50, steps: 16 };
  assert.equal(stepTime(4, g), 0.5, 'beat 2 at 120 is half a second in');
  assert.equal(stepTime(1, g), 0.125);
  assert.ok(Math.abs(stepTime(1, { ...g, swing: 66 }) - 0.165) < 1e-9, '66% lands the off step two thirds through the pair');
  assert.equal(stepTime(2, { ...g, swing: 66 }), 0.25, 'on steps never move');
  assert.equal(stepTime(1, { bpm: 120, swing: 70, steps: 12 }), 0.5 / 3, 'a grid in threes has no swing');
  assert.equal(patternSeconds(g), 2);
  assert.equal(patternSeconds({ bpm: 120, steps: 12 }), 2);
});

test('euclid spreads hits evenly, and rows turn', () => {
  const s = (list) => list.map((v) => (v ? 'x' : '.')).join('');
  assert.equal(s(euclid(3, 8)), 'x..x..x.', 'the tresillo');
  assert.equal(s(euclid(4, 16)), 'x...x...x...x...');
  assert.equal(s(euclid(5, 8)).split('x').length - 1, 5);
  assert.equal(s(euclid(3, 8, 1)), '.x..x..x');
  assert.deepEqual(rotate([1, 0, 0, 0], -1), [0, 0, 0, 1]);
});

test('notes: names, parsing and staying in key', () => {
  assert.equal(parseNote('C4'), 60);
  assert.equal(parseNote('Eb2'), 39);
  assert.equal(parseNote('f#3'), 54);
  assert.equal(parseNote('H2'), null);
  assert.equal(noteName(36), 'C2');
  assert.equal(stepInScale(36, 1, 0, 'minor-pent'), 39, 'C up to Eb in C minor pentatonic');
  assert.equal(stepInScale(36, -1, 0, 'minor-pent'), 34, 'C down to Bb');
});

test('tracks, patterns and what the engine plays', () => {
  const g = blankGroove('t');
  assert.equal(addTrack(g, 'hat').id, 'hat');
  assert.equal(addTrack(g, 'hat').id, 'hat2', 'a second track of a sound gets a number');
  assert.equal(addTrack(g, 'nope'), null);
  const bass = addTrack(g, 'bass');
  rowOf(g, 'A', 'hat').s[0] = ACCENT;
  rowOf(g, 'A', 'hat2').s[0] = GHOST;
  Object.assign(rowOf(g, 'A', bass.id), { s: [HIT, ...Array(15).fill(REST)], n: [43, ...Array(15).fill(null)] });
  g.tracks[1].mute = true;
  const ev = eventsAt(g, 'A', 0);
  assert.deepEqual(ev.map((e) => e.track.id), ['hat', 'bass'], 'a muted track is silent');
  assert.ok(ev[0].accent && ev[0].level > ev[1].level);
  assert.equal(ev[1].note, 43);
  assert.deepEqual(eventsAt(g, 'A', 1), []);
  setSteps(g, 32);
  assert.equal(g.patterns.A.hat.s.length, 32);
  assert.equal(g.patterns.A.hat.s[0], ACCENT, 'a longer pattern keeps what was there');
  removeTrack(g, 'hat');
  assert.ok(!g.patterns.A.hat);
  for (let i = 0; i < 20; i++) addTrack(g, 'kick');
  assert.equal(g.tracks.length, MAX_TRACKS);
});

test('a saved document is made safe to draw', () => {
  const d = migrateGroove({ grooves: { a: { bpm: 999, swing: 10, steps: 17, tracks: [{ id: 'kick', voice: 'kick' }, { id: 'x', voice: 'laser' }], patterns: { A: { kick: { s: [2, 9, 'x'] }, gone: { s: [1] } } }, song: ['A', 'Z'] } } });
  const g = d.grooves.a;
  assert.equal(d.open, 'a');
  assert.deepEqual([g.bpm, g.swing, g.steps], [180, 50, 16]);
  assert.deepEqual(g.tracks.map((t) => t.id), ['kick']);
  assert.deepEqual(g.patterns.A.kick.s.slice(0, 3), [2, 3, 0]);
  assert.equal(g.patterns.A.kick.s.length, 16);
  assert.ok(!g.patterns.A.gone);
  assert.deepEqual(g.song, ['A']);
  assert.deepEqual(migrateGroove(null).order, []);
});

test('the pattern language writes rows, and never changes the groove it is given', () => {
  const g = blankGroove('t');
  const out = run(g, 'A', 'kick x...x...x..x....\nsnare on 2 4; hat euclid 7/16\nhat shift +1 # a comment\nrim Xo.');
  assert.deepEqual(out.errors, []);
  assert.equal(g.tracks.length, 0, 'the original is untouched');
  assert.equal(row(out.groove, 'kick'), 'x...x...x..x....');
  assert.equal(row(out.groove, 'snare'), '....x.......x...');
  assert.equal(row(out.groove, 'hat').split('x').length - 1, 7);
  assert.equal(row(out.groove, 'rim'), 'Xo.Xo.Xo.Xo.Xo.X', 'a short row repeats to fill');
  assert.deepEqual(out.groove.tracks.map((t) => t.id), ['kick', 'snare', 'hat', 'rim'], 'a sound named joins the rack');
});

test('the language: notes, settings, patterns and the song', () => {
  const out = run(blankGroove('t'), 'A', 'bass C2 . Eb2! .\ntempo 300\nswing 58\nkey Eb minor\nhat every 4 from 3\nhat swing 62\nhat vol 50\nhat mute\npattern B\nkick x...\ncopy B C\nsong a b c\nsteps 32');
  assert.deepEqual(out.errors, []);
  const g = out.groove;
  assert.deepEqual(g.patterns.A.bass.n.slice(0, 4), [36, null, 39, null]);
  assert.deepEqual(g.patterns.A.bass.s.slice(0, 4), [HIT, REST, ACCENT, REST]);
  assert.deepEqual([g.bpm, g.swing, g.root, g.scale], [180, 58, 3, 'minor']);
  assert.equal(g.patterns.A.hat.s.slice(0, 16).map((v) => '.x'[v ? 1 : 0]).join(''), '..x...x...x...x.');
  const hat = g.tracks.find((t) => t.id === 'hat');
  assert.deepEqual([hat.swing, hat.vol, hat.mute], [62, 0.5, true]);
  assert.equal(out.slot, 'B');
  assert.deepEqual(g.patterns.C.kick.s, g.patterns.B.kick.s);
  assert.deepEqual(g.song, ['A', 'B', 'C']);
  assert.equal(g.steps, 32);
  assert.equal(g.patterns.B.kick.s.length, 32);
});

test('the language says what went wrong, by line, and keeps the lines that worked', () => {
  const out = run(blankGroove('t'), 'A', 'kick x...\nlaser zap\nbass H9\nsteps 17\nkit nothing\nkick dance');
  assert.deepEqual(out.errors.map((e) => [e.line, e.code]), [[2, 'unknown'], [3, 'note'], [4, 'steps'], [5, 'kit'], [6, 'verb']]);
  assert.equal(out.done.length, 1);
  assert.equal(row(out.groove, 'kick'), 'x...x...x...x...');
});

test('every kit loads cleanly, fill builds up, and a pattern written out reads back the same', () => {
  for (const name of Object.keys(KITS)) {
    const out = run(blankGroove('t'), 'A', `kit ${name}`);
    assert.deepEqual(out.errors, [], name);
    assert.ok(out.groove.tracks.length >= 4, name);
    const text = write(out.groove, 'A');
    assert.equal(write(run(blankGroove('t'), 'A', text).groove, 'A'), text, `${name} round-trips`);
  }
  assert.equal(run(blankGroove('t'), 'A', 'kit afrobeat').groove.steps, 12, 'the 12/8 bell is a grid in threes');
  const filled = run(blankGroove('t'), 'A', 'kit boom-bap\nfill').groove;
  assert.equal(row(filled, 'snare').slice(12), 'XoxX');
});
