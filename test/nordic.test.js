import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteDesign, TEMPLATES, COLLECTIONS, templateLook, stationTemplate } from '../src/platform/siteDesign.js';

const nordic = TEMPLATES.filter((t) => t.collection === 'nordic');

test('six Nordic site templates, one per kind of site', () => {
  assert.deepEqual(nordic.map((t) => t.id), ['fjord', 'atelier', 'linen', 'birch', 'stream', 'echo']);
  assert.deepEqual(nordic.map((t) => t.kind), ['Organisation', 'Portfolio', 'Blog', 'Personal', 'Social home', 'Show']);
  for (const t of TEMPLATES) assert.ok(COLLECTIONS.some((c) => c.id === t.collection), t.id);
});

test('a Nordic template brings its own type and banner', () => {
  assert.equal(siteDesign({ look: { template: 'linen' } }).type, 'serif');
  assert.equal(siteDesign({ look: { template: 'linen' } }).masthead.preset, 'none');
  assert.equal(siteDesign({ look: { template: 'fjord' } }).collection, 'nordic');
  assert.equal(siteDesign({}).collection, 'classic');
});

test('switching template resets header, type and drawn banner, but keeps your own picture', () => {
  const drawn = templateLook({ template: 'harbour', type: 'rounded', header: 'over', masthead: { preset: 'hills', height: 'l', focus: 50 } }, 'atelier');
  const d = siteDesign({ look: drawn });
  assert.equal(d.template, 'atelier');
  assert.equal(d.type, 'grotesk');
  assert.equal(d.header, 'light');
  assert.equal(d.masthead.preset, 'contours');
  const pic = templateLook({ masthead: { preset: 'upload', image: 'data:image/png;base64,x', height: 's' } }, 'birch');
  assert.equal(siteDesign({ look: pic }).masthead.preset, 'upload');
});

test('a station wears its own template, or its site’s', () => {
  const site = { look: { template: 'journal' } };
  assert.equal(stationTemplate({ look: {} }, site), 'journal');
  assert.equal(stationTemplate({ look: { template: 'site' } }, site), 'journal');
  assert.equal(stationTemplate({ look: { template: 'echo' } }, site), 'echo');
  assert.equal(stationTemplate({ look: { template: 'nope' } }, site), 'journal');
});

test('every Nordic template has its styles, and the site page loads them', () => {
  const css = readFileSync(new URL('../site-nordic.css', import.meta.url), 'utf8');
  for (const t of nordic) assert.match(css, new RegExp(`\\.tpl-${t.id}\\b`), t.id);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(readFileSync(new URL('../site.html', import.meta.url), 'utf8'), /site-nordic\.css/);
});

test('the station’s show and episode pages have their stylesheet, chips with the bar on the right', () => {
  const css = readFileSync(new URL('../station.css', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../site.html', import.meta.url), 'utf8'), /station\.css/);
  assert.match(css, /\.sx-chip \{[^}]*inset -3px 0 0/);
  assert.match(css, /\.sx-season\.on \{[^}]*inset -3px 0 0/);
  assert.match(css, /prefers-reduced-motion/);
});
