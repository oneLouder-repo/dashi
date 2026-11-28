import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashName, monogramColours, contrast, markSvg } from '../src/ui/avatars.js';
import { isOldPortrait, sketchFor } from '../src/platform/org.js';
import { portrait, rng, FIRST, LAST } from '../src/platform/mockText.js';

test('monograms are stable per name and always readable', () => {
  assert.equal(hashName('Amara Okafor'), hashName(' amara okafor '));
  for (const f of FIRST) for (const l of LAST.slice(0, 6)) {
    const c = monogramColours(`${f} ${l}`);
    assert.ok(contrast(c.fg, c.bg) >= 4.5, `${f} ${l}: ${c.fg} on ${c.bg}`);
  }
});

test('marks are valid little SVGs', () => {
  const svg = markSvg('Hana Kim');
  assert.match(svg, /^<svg[^>]+viewBox="0 0 80 80"/);
  assert.equal(svg, markSvg('Hana Kim'));
});

test('test people get ink sketch files, and old clip-art faces are swapped', () => {
  assert.match(portrait(rng('x')), /^\/vendor\/avatars\/sketch\/(0[1-9]|1\d|2[0-4])\.svg$/);
  const old = `data:image/svg+xml;base64,${Buffer.from('<svg viewBox="0 0 100 100"><path d="M14 100 Q16 74 50 72 Q84 74 86 100Z"/></svg>').toString('base64')}`;
  assert.ok(isOldPortrait(old));
  assert.ok(!isOldPortrait('data:image/png;base64,AAAA'));
  assert.equal(sketchFor('Owen Tremblay'), sketchFor('Owen Tremblay'));
});
