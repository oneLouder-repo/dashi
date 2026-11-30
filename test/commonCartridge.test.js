import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { blankCartridge, addBlock, publish } from '../src/learning/cartridge.js';
import { toCommonCartridge, fromCommonCartridge, mdHtml, htmlMd } from '../src/learning/commonCartridge.js';
import { zipBytes, crc32 } from '../src/core/zip.js';
import { unzip } from '../src/core/unzip.js';
import { parseXml, find, textOf } from '../src/core/xml.js';

const enc = new TextEncoder();
const asMap = (files) => new Map(files.map((f) => [f.name, enc.encode(f.data)]));

function course() {
  let c = { ...blankCartridge({ title: 'Reading the tide', weeks: 2 }), id: 'crt_tide', summary: 'Tide tables & shore walks.' };
  const add = (b) => ({ cartridge: c } = addBlock(c, b));
  add({ id: 'b1', type: 'lesson', start: 0, title: 'What a tide is', body: '## Why\n\nThe **moon** pulls.\n\n- High\n- Low' });
  add({ id: 'b2', type: 'video', start: 1, title: 'Tide film', settings: { url: 'https://video.example/tide' } });
  add({ id: 'b3', type: 'quiz', start: 8, title: 'Check yourself', settings: { questions: [{ q: 'What pulls the tide?', options: ['The moon', 'The wind'], answer: 0 }, { q: 'How many highs a day?', options: ['One', 'Two', 'Three'], answer: 1 }] } });
  add({ id: 'b4', type: 'discussion', start: 9, title: 'Your shore', body: 'Where do you walk?' });
  add({ id: 'b5', type: 'lesson', start: 2, title: 'Marking notes', settings: { visibility: 'teachers' } });
  return publish(c);
}

test('markdown and HTML, both ways, plainly', () => {
  assert.equal(mdHtml('**a** <b>'), '<p><strong>a</strong> &lt;b&gt;</p>');
  assert.match(mdHtml('- one\n- two'), /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.equal(htmlMd('<h2>Why</h2><p>The <strong>moon</strong> &amp; <a href="https://x.example">sun</a></p><script>bad()</script>'), '# Why\n\nThe **moon** & [sun](https://x.example)');
});

test('out: a Common Cartridge 1.3 manifest with weeks, pages, a link, a QTI quiz and a topic', () => {
  const files = toCommonCartridge(course());
  const names = files.map((f) => f.name);
  assert.equal(names[0], 'imsmanifest.xml');
  const m = parseXml(files[0].data);
  assert.equal(textOf(find(m, 'schemaversion')), '1.3.0');
  const types = [...files[0].data.matchAll(/type="([^"]+)"/g)].map((x) => x[1]);
  assert.ok(types.includes('imsqti_xmlv1p2/imscc_xmlv1p3/assessment'));
  assert.ok(types.includes('imswl_xmlv1p3'));
  assert.ok(types.includes('imsdt_xmlv1p3'));
  assert.ok(names.includes('dashi-cartridge.json'));
  assert.ok(!files.some((f) => f.data.includes('Marking notes') && f.name !== 'dashi-cartridge.json'), 'teacher-only blocks stay home');
  assert.match(files[0].data, /<title>Week 1<\/title>[\s\S]*<title>Week 2<\/title>/);
});

test('round trip: zip, unzip, and Dashi gets its own cartridge back', async () => {
  const bytes = await zipBytes(toCommonCartridge(course()));
  const back = fromCommonCartridge(await unzip(bytes));
  assert.equal(back.report.dashi, true);
  assert.equal(back.cartridge.title, 'Reading the tide');
  assert.equal(Object.keys(back.cartridge.blocks).length, 5);
  assert.equal(back.cartridge.status, 'draft');
});

test('in: a package from another system (no Dashi file) becomes weeks of blocks', async () => {
  const files = toCommonCartridge(course()).filter((f) => f.name !== 'dashi-cartridge.json');
  files[0].data = files[0].data.replace(/\s*<resource identifier="dashi_cartridge"[^\n]*/, '')
    .replace('</resources>', '    <resource identifier="lti1" type="imsbasiclti_xmlv1p3"><file href="lti1.xml"/></resource>\n  </resources>')
    .replace('</item>\n      </item>', '</item>\n        <item identifier="i_lti" identifierref="lti1"><title>Outside tool</title></item>\n      </item>\n      </item>'.replace('\n      </item>\n      </item>', '\n      </item>'));
  const { cartridge: c, report } = fromCommonCartridge(asMap(files));
  const blocks = Object.values(c.blocks).sort((a, b) => a.start - b.start);
  assert.deepEqual(blocks.map((b) => b.type), ['lesson', 'resource', 'quiz', 'discussion']);
  assert.equal(blocks[0].title, 'What a tide is');
  assert.match(blocks[0].body, /\*\*moon\*\*/);
  assert.ok(!blocks[0].body.includes('What a tide is'), 'the page title is not repeated in the body');
  assert.equal(blocks[1].settings.url, 'https://video.example/tide');
  assert.deepEqual(blocks[2].settings.questions[1], { q: 'How many highs a day?', options: ['One', 'Two', 'Three'], answer: 1 });
  assert.ok(blocks[2].start >= 7, 'week 2');
  assert.equal(report.blocks, 4);
  assert.match(report.skipped.join(' '), /Outside tool.*LTI/);
});

test('unzip reads deflated files too (what Moodle and Canvas write)', async () => {
  const text = '<manifest identifier="x"><organizations/><resources/></manifest>';
  const raw = enc.encode(text);
  const comp = deflateRawSync(raw);
  const name = enc.encode('imsmanifest.xml');
  const local = new Uint8Array(30 + name.length + comp.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(14, crc32(raw), true); lv.setUint32(18, comp.length, true); lv.setUint32(22, raw.length, true); lv.setUint16(26, name.length, true);
  local.set(name, 30); local.set(comp, 30 + name.length);
  const cd = new Uint8Array(46 + name.length);
  const cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(16, crc32(raw), true); cv.setUint32(20, comp.length, true); cv.setUint32(24, raw.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, 0, true);
  cd.set(name, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true); ev.setUint32(12, cd.length, true); ev.setUint32(16, local.length, true);
  const zip = new Uint8Array([...local, ...cd, ...end]);
  const files = await unzip(zip);
  assert.equal(new TextDecoder().decode(files.get('imsmanifest.xml')), text);
  await assert.rejects(() => unzip(enc.encode('not a zip')), /isn’t a zip/);
  assert.equal(fromCommonCartridge(files).report.blocks, 0);
});
