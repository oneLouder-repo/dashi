/**
 * Reads the first sheet of an Excel workbook (.xlsx) as rows of text, for importers.
 * The browser and the server alike: the zip comes apart with core/unzip.js and the sheet's
 * XML is read with plain patterns (no DOM), which is enough for what Excel, Numbers,
 * LibreOffice and Google Sheets write. Formulas give their last saved value, never the formula.
 *
 *   await readXlsx(bytes, { maxRows })  → [[string]]   (fully empty rows left out)
 */
import { unzip } from './unzip.js';

const dec = new TextDecoder();
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unx = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e) => (e[0] === '#'
  ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  : ENT[e.toLowerCase()]));
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], unx(m[2])]));
/** Every <t> in a piece of XML, joined: a cell's text, or a shared string made of styled runs. */
const texts = (xml) => [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unx(m[1])).join('');
const colOf = (ref) => { let n = 0; for (const ch of String(ref).replace(/\d+$/, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

/** @param {Uint8Array} bytes */
export async function readXlsx(bytes, { maxRows = 5000 } = {}) {
  const files = await unzip(bytes, { maxFiles: 1000, maxBytes: 80 * 1048576 });
  const get = (name) => { const f = files.get(name); return f ? dec.decode(f) : null; };
  const wb = get('xl/workbook.xml');
  if (!wb) throw new Error('not-xlsx');
  // The first sheet in the workbook's order, through its relationship.
  const first = /<sheet\b[^>]*>/.exec(wb);
  const rid = first ? attrs(first[0])['r:id'] : null;
  const rels = get('xl/_rels/workbook.xml.rels') ?? '';
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => attrs(m[0])).find((r) => r.Id === rid);
  const target = rel?.Target ?? 'worksheets/sheet1.xml';
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = get(path) ?? get('xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('no-sheet');
  const shared = [...(get('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    if (rows.length >= maxRows) break;
    const row = [];
    let next = 0;
    for (const cm of (rm[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(cm[1]);
      const at = a.r ? colOf(a.r) : next;
      next = at + 1;
      const inner = cm[2] ?? '';
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val;
      if (a.t === 's') val = shared[Number(v)] ?? '';
      else if (a.t === 'inlineStr') val = texts(inner);
      else if (a.t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (a.t === 'e') val = '';
      else val = v != null ? unx(v) : '';
      if (at < 0 || at > 200) continue;
      while (row.length < at) row.push('');
      row[at] = val;
    }
    if (row.some((c) => String(c).trim() !== '')) rows.push(row);
  }
  return rows;
}
