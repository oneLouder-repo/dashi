import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARK_STYLES, migrateMark, markLetters, markColour, markSvg, orgLogoUrl, markOnDocs, cleanLetters } from '../src/platform/orgMark.js';
import { migrateOrg } from '../src/platform/org.js';
import { pdf } from '../src/core/pdf.js';
import { parseMarkdown } from '../src/core/markdown.js';
import { planSnapshot, logoPlace } from '../src/platform/plandocs.js';
import { actuaOrg, ACTUA_COLOURS } from '../src/platform/clients/actua.js';

test('migrateOrg gives every org mark settings, and cleans bad ones', () => {
  const org = migrateOrg({ id: 'o', name: 'Riverbend Food Hub' });
  assert.deepEqual(org.mark, { style: 'monogram', hue: 'auto', letters: '', worn: false, onDocs: true });
  const bad = migrateMark({ name: 'X', mark: { style: 'sparkle', hue: 'neon', letters: 'a-b-c-d', onDocs: 0 } });
  assert.equal(bad.mark.style, 'monogram');
  assert.equal(bad.mark.hue, 'auto');
  assert.equal(bad.mark.letters, 'ABC');
  assert.equal(bad.mark.onDocs, true, 'only an explicit false turns the back mark off');
  assert.equal(cleanLetters('<script>'), 'SCR');
});

test('letters skip small words, or use the org’s own', () => {
  assert.equal(markLetters({ name: 'Strategic AI at Actua' }), 'SA');
  assert.equal(markLetters({ name: 'The Office of Shared Futures' }), 'OS');
  assert.equal(markLetters({ name: 'Strategic AI at Actua', mark: { letters: 'a' } }), 'A');
  assert.equal(markLetters({ name: '' }), '?');
});

test('the colour follows a wheel pick, then the brand colour, then the name', () => {
  assert.equal(markColour({ name: 'X', mark: { hue: 'teal' } }), '#3e8fa6');
  assert.equal(markColour({ name: 'X', theme: { palette: 'custom', colors: { primary: '#1f3fbf' } }, mark: { hue: 'auto' } }), '#1f3fbf');
  assert.equal(markColour({ name: 'Same name' }), markColour({ name: 'Same name' }));
});

test('every style draws safe SVG, and an uploaded logo wins', () => {
  for (const st of MARK_STYLES) {
    for (const worn of [false, true]) {
      const svg = markSvg({ name: 'Kestrel <Bay> & Co', mark: { style: st.id, worn } });
      assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 100 100"/);
      assert.ok(!svg.includes('<Bay>'), 'names are escaped');
      assert.equal(svg.includes('feTurbulence'), worn);
    }
  }
  assert.match(orgLogoUrl({ name: 'A' }), /^data:image\/svg\+xml;base64,/);
  assert.equal(orgLogoUrl({ name: 'A', logo: 'https://x.example/logo.png' }), 'https://x.example/logo.png');
  assert.equal(markOnDocs({ mark: { onDocs: false } }), false);
  assert.equal(markOnDocs({}), true);
});

test('Actua starts with a cobalt "A" until its logo is uploaded', () => {
  const org = actuaOrg();
  assert.equal(org.logo, null);
  assert.equal(markLetters(org), 'A');
  assert.equal(markColour(org), ACTUA_COLOURS.primary);
});

test('plan documents carry the logo or the drawn mark, front and back by default', () => {
  const strategy = { rootId: 'r', nodes: { r: { id: 'r', type: 'framework', children: ['p'] }, p: { id: 'p', type: 'plan', title: 'Plan', parentId: 'r', children: [] } } };
  const snap = planSnapshot(strategy, null, 'p', migrateOrg({ id: 'o', name: 'Riverbend' }));
  assert.match(snap.org.logo, /^data:image\/svg\+xml/);
  assert.equal(logoPlace({}), 'both');
  assert.equal(logoPlace({ logo: 'back' }), 'back');
  assert.equal(logoPlace({ logo: 'sideways' }), 'both');
});

test('the PDF writer puts the mark on the last page only', () => {
  // A 1×1 JPEG's bytes stand in: the writer copies them as they are.
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
  const blocks = parseMarkdown(Array.from({ length: 80 }, (_, i) => `Paragraph ${i} with some words in it to fill the page.`).join('\n\n'));
  const out = Buffer.from(pdf(blocks, { title: 'T' }, { mark: { bytes, w: 1, h: 1, name: 'Riverbend' } })).toString('latin1');
  assert.equal((out.match(/\/Subtype \/Image/g) ?? []).length, 1);
  assert.equal((out.match(/\/XObject << \/M1/g) ?? []).length, 1);
  assert.ok(out.includes('/M1 Do'));
  assert.ok(out.includes('(Riverbend) Tj'));
  assert.ok(out.includes(Buffer.from(bytes).toString('latin1')), 'the JPEG goes in byte for byte');
  const plain = Buffer.from(pdf(blocks, { title: 'T' })).toString('latin1');
  assert.ok(!plain.includes('/XObject'));
  // The xref offsets still point at objects.
  const xref = Number(out.match(/startxref\n(\d+)/)[1]);
  assert.equal(out.slice(xref, xref + 4), 'xref');
});
