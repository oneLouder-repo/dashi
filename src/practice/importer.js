/**
 * The member importer (Tamarack stage 4): a spreadsheet of member orgs in, after a safety sweep.
 * Pure (no DOM, no storage), so tests run it as is.
 *
 *   rowsFromFile(name, bytes)          CSV, TSV or Excel → [[text]]
 *   sweep(rows, doc, { labels })       → { columns, unknown, rows: [{ n, data, issues, action, matchId }], summary, newNetworks, newCops }
 *   applyImport(doc, swept, { file, by, at })   → the new document (an entry in doc.imports can undo it)
 *   undoImport(doc, importId)          → the document as it was before that import
 *
 * The sweep never trusts a cell. It trims and tidies text, mends mangled accents, takes the sting
 * out of cells that a spreadsheet would run as formulas, strips HTML, caps long text, reads
 * coordinates written many ways (and catches swapped or sign-flipped ones), matches provinces,
 * networks and CoPs however they're spelled, finds duplicates in the file and members already
 * here, and says what it did to every row. Nothing is saved until a person looks and says so.
 */
import { parseCsv } from '../place/model.js';
import { readXlsx } from '../core/xlsxRead.js';
import { COLUMNS, fold, provinceCode, newId, migratePractice } from './model.js';

export const MAX_ROWS = 2000;
export const MAX_BYTES = 8 * 1048576;
const LIMITS = { name: 160, town: 80, about: 2000, url: 400, tag: 60, link: 160 };
const CANADA = { latMin: 41.6, latMax: 83.2, lngMin: -141.1, lngMax: -52.5 };

/** CSV, TSV or Excel: the file's rows as text. Throws 'too-big' | 'not-a-sheet' | 'empty'. */
export async function rowsFromFile(name, bytes) {
  if (bytes.byteLength > MAX_BYTES) throw new Error('too-big');
  let rows;
  if (/\.xlsx$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) rows = await readXlsx(bytes, { maxRows: MAX_ROWS + 1 });
  else if (/\.(csv|tsv|txt)$/i.test(name) || !/\.(xls|ods|numbers)$/i.test(name)) rows = parseCsv(decodeText(bytes));
  else throw new Error('not-a-sheet');
  if (!rows.length) throw new Error('empty');
  return rows.map((r) => r.map((c) => String(c ?? '')));
}

/** UTF-8 if it reads cleanly, else Windows-1252 (an old Excel "Save as CSV"). */
export function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/* ---------------------------------------------------------------- cells */

/** "Ã©" and friends: UTF-8 read as Windows-1252 somewhere along the way. Mend it when it clearly is. */
export function mendMojibake(s) {
  if (!/[ÃÂâ][\u0080-ÿ€™œ“”‘’–—]/.test(s)) return s;
  try {
    const cp = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
    const bytes = Uint8Array.from([...s].map((ch) => cp[ch] ?? ch.charCodeAt(0)));
    if ([...bytes].some((b) => b > 0xff)) return s;
    const fixed = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return fixed;
  } catch { return s; }
}

/**
 * One cell made safe and tidy, with what was done to it.
 * @returns {{ value: string, did: string[] }}
 */
export function cleanCell(raw, max = 2000) {
  const did = [];
  let s = String(raw ?? '');
  const mended = mendMojibake(s);
  if (mended !== s) { s = mended; did.push('mojibake'); }
  if (/<\/?[a-z][^>]*>/i.test(s)) { s = s.replace(/<\/?[a-z][^>]*>/gi, ' '); did.push('html'); }
  // eslint-disable-next-line no-control-regex
  const noCtl = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200d\ufeff]/g, '');
  if (noCtl !== s) { s = noCtl; did.push('control'); }
  s = s.replace(/\s+/g, ' ').trim();
  // A cell starting = + - @ runs as a formula when someone opens an export in a spreadsheet.
  if (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s))) { s = s.replace(/^[=+\-@\s]+/, '').trim(); did.push('formula'); }
  if (s.length > max) { s = `${s.slice(0, max - 1).trimEnd()}…`; did.push('long'); }
  return { value: s, did };
}

/** A coordinate from "44.65", "44,65", "44° 39′ N", "63°34'W", "-63.57°". Null if it isn't one. */
export function parseCoord(raw) {
  const s = String(raw ?? '').trim().toUpperCase().replace(/[’′]/g, "'").replace(/[”″]/g, '"');
  if (!s) return null;
  const dms = /^(-)?\s*(\d{1,3}(?:[.,]\d+)?)\s*°?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*'?)?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*"?)?\s*([NSEWO])?$/.exec(s);
  if (!dms) return null;
  const num = (x) => (x ? Number(x.replace(',', '.')) : 0);
  let v = num(dms[2]) + num(dms[3]) / 60 + num(dms[4]) / 3600;
  if (dms[1] || dms[5] === 'S' || dms[5] === 'W' || dms[5] === 'O') v = -v;
  return Number.isFinite(v) ? Math.round(v * 1e5) / 1e5 : null;
}

const inCanada = (lat, lng) => lat >= CANADA.latMin && lat <= CANADA.latMax && lng >= CANADA.lngMin && lng <= CANADA.lngMax;

/* ---------------------------------------------------------------- headers */

/**
 * Which column is which: by the header's own words, its English or French label, or a known alias.
 * @param {string[]} header  the sheet's first row
 * @param {Record<string, string[]>} [labels]  each column's labels in every language, by column id
 */
export function mapHeaders(header, labels = {}) {
  const names = new Map();
  for (const c of COLUMNS) for (const n of [c.id, ...(labels[c.id] ?? []), ...c.aliases]) if (!names.has(fold(n))) names.set(fold(n), c.id);
  const columns = {};
  const unknown = [];
  header.forEach((h, i) => {
    const id = names.get(fold(h)) ?? names.get(fold(String(h).replace(/\(.*?\)/g, '')));
    if (id && columns[id] == null) columns[id] = i;
    else if (String(h).trim()) unknown.push(String(h).trim());
  });
  return { columns, unknown };
}

/* ---------------------------------------------------------------- the sweep */

/** Match a name to one of `things` ({ id, name }), however it's spelled; null if none. */
function matcher(things, extra = (x) => []) {
  const idx = new Map();
  const strip = (s) => fold(s).replace(/\b(cop|cdp|community of practice|communaute de pratique|network|reseau|example|exemple)\b/g, '').replace(/\s+/g, ' ').trim();
  for (const x of things) for (const n of [x.name, x.id, ...extra(x)]) { idx.set(fold(n), x.id); if (strip(n)) idx.set(strip(n), x.id); }
  return (name) => idx.get(fold(name)) ?? idx.get(strip(name)) ?? null;
}

const splitMany = (s) => String(s ?? '').split(/\s*[;|\n]\s*|\s*,\s*(?=[^,]*:)/).map((x) => x.trim()).filter(Boolean);

/**
 * Sweep the rows. Each issue is { level: 'error' | 'warn' | 'fix' | 'info', field, code, params }.
 * An 'error' row is skipped; everything else goes in, as an add or an update of a member already here.
 */
export function sweep(rows, docIn, { labels = {}, year = new Date().getFullYear() } = {}) {
  const doc = migratePractice(docIn);
  const [header = [], ...body] = rows;
  const { columns, unknown } = mapHeaders(header, labels);
  const cell = (r, id) => (columns[id] == null ? '' : r[columns[id]] ?? '');
  const out = [];
  const tooMany = body.length > MAX_ROWS;
  const netMatch = matcher(Object.values(doc.networks));
  const copMatch = matcher(Object.values(doc.cops));
  const newNetworks = new Map();
  const newCops = new Map();
  const memberMatch = new Map(Object.values(doc.members).map((m) => [`${fold(m.name)}|${fold(m.town)}`, m.id]));
  const memberByName = new Map();
  for (const m of Object.values(doc.members)) memberByName.set(fold(m.name), memberByName.has(fold(m.name)) ? null : m.id);
  const seen = new Map();
  // Towns with a spot already (members here, or earlier rows), to place rows that have none.
  const townSpot = new Map(Object.values(doc.members).filter((m) => m.lat != null && m.town).map((m) => [`${fold(m.town)}|${m.province ?? ''}`, [m.lat, m.lng]]));

  body.slice(0, MAX_ROWS).forEach((r, i) => {
    const n = i + 2;
    const issues = [];
    const add = (level, field, code, params = {}) => issues.push({ level, field, code, params });
    const text = (id, max) => { const c = cleanCell(cell(r, id), max); for (const d of c.did) add(d === 'long' ? 'warn' : 'fix', id, d === 'formula' ? 'formula' : d === 'long' ? 'tooLong' : d, { max }); return c.value; };
    const data = { name: text('name', LIMITS.name), town: text('town', LIMITS.town), about: text('about', LIMITS.about) };

    if (!data.name) add('error', 'name', 'noName');

    const provRaw = text('province', 60);
    data.province = provRaw ? provinceCode(provRaw) : null;
    if (provRaw && !data.province) add('warn', 'province', 'unknownProvince', { value: provRaw });

    // Coordinates: read, then mend the common slips (swapped, a lost minus sign) before giving up.
    // Coordinates keep their minus sign: only formula marks and stray spaces come off.
    const coord = (id) => String(cell(r, id) ?? '').replace(/^[=+@\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const latRaw = coord('lat'), lngRaw = coord('lng');
    let lat = parseCoord(latRaw), lng = parseCoord(lngRaw);
    if ((latRaw && lat == null) || (lngRaw && lng == null)) { add('warn', 'lat', 'badCoords', { lat: latRaw, lng: lngRaw }); lat = lng = null; }
    if (lat != null && lng != null) {
      if (lat === 0 && lng === 0) { add('warn', 'lat', 'zeroCoords'); lat = lng = null; }
      else {
        if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) { [lat, lng] = [lng, lat]; add('fix', 'lat', 'swapped'); }
        if (!inCanada(lat, lng) && inCanada(lng, lat)) { [lat, lng] = [lng, lat]; add('fix', 'lat', 'swapped'); }
        if (!inCanada(lat, lng) && lng > 0 && inCanada(lat, -lng)) { lng = -lng; add('fix', 'lng', 'lostMinus'); }
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180) { add('warn', 'lat', 'badCoords', { lat: latRaw, lng: lngRaw }); lat = lng = null; }
        else if (!inCanada(lat, lng)) add('warn', 'lat', 'outsideCanada');
      }
    } else if ((lat == null) !== (lng == null)) { add('warn', 'lat', 'halfCoords'); lat = lng = null; }
    if (lat == null && data.town) {
      const spot = townSpot.get(`${fold(data.town)}|${data.province ?? ''}`) ?? [...townSpot.entries()].find(([k]) => k.startsWith(`${fold(data.town)}|`))?.[1];
      if (spot) { [lat, lng] = spot; add('fix', 'lat', 'spotFromTown', { town: data.town }); }
      else add('info', 'lat', 'noSpot');
    } else if (lat == null) add(data.name ? 'warn' : 'info', 'town', 'noPlace');
    if (lat != null && data.town) townSpot.set(`${fold(data.town)}|${data.province ?? ''}`, [lat, lng]);
    data.lat = lat; data.lng = lng;

    // Networks and CoPs: matched however they're spelled; new ones are listed for a person to see.
    data.networks = [];
    for (const raw of splitMany(cleanCell(cell(r, 'networks'), 400).value)) {
      const v = cleanCell(raw, 80).value;
      const id = netMatch(v) ?? [...newNetworks.values()].find((x) => fold(x.name) === fold(v))?.id;
      if (id) { if (!data.networks.includes(id)) data.networks.push(id); }
      else { const nid = `net-new-${fold(v).replace(/ /g, '-')}`; newNetworks.set(nid, { id: nid, name: v }); data.networks.push(nid); add('info', 'networks', 'newNetwork', { name: v }); }
    }
    data.cops = [];
    for (const raw of splitMany(cleanCell(cell(r, 'cops'), 600).value)) {
      const v = cleanCell(raw, 100).value;
      const id = copMatch(v) ?? [...newCops.values()].find((x) => fold(x.name) === fold(v))?.id;
      if (id) { if (!data.cops.includes(id)) data.cops.push(id); }
      else {
        const cid = `cop-new-${fold(v).replace(/ /g, '-')}`;
        newCops.set(cid, { id: cid, name: v, networkId: data.networks[0] ?? null });
        data.cops.push(cid);
        add('info', 'cops', 'newCop', { name: v });
      }
    }
    // A CoP's network counts as the member's network too.
    for (const c of data.cops) { const net = doc.cops[c]?.networkId ?? newCops.get(c)?.networkId; if (net && !data.networks.includes(net)) data.networks.push(net); }
    if (!data.cops.length && data.name) add('info', 'cops', 'noCops');

    const sinceRaw = cleanCell(cell(r, 'since'), 20).value;
    const yr = /(?<!\d)(\d{4})(?!\d)/.exec(sinceRaw)?.[1];
    const since = yr ? Number(yr) : null;
    if (sinceRaw && (since == null || since < 1950 || since > year)) add('warn', 'since', 'badYear', { value: sinceRaw });
    data.since = since && since >= 1950 && since <= year ? since : null;

    let url = cleanCell(cell(r, 'url'), LIMITS.url).value;
    if (url && /^(javascript|data|vbscript|file):/i.test(url)) { add('warn', 'url', 'unsafeUrl'); url = ''; }
    else if (url && !/^https?:\/\//i.test(url)) {
      if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url)) { url = `https://${url}`; add('fix', 'url', 'addedHttps'); }
      else { add('warn', 'url', 'badUrl', { value: url }); url = ''; }
    }
    data.url = url;

    data.links = [];
    for (const raw of splitMany(cell(r, 'links'))) {
      const v = cleanCell(raw, LIMITS.link).value;
      const m = /^(\w+)\s*:\s*(.+)$/.exec(v);
      const kind = m ? { fund: 'fund', funder: 'fund', fonds: 'fund', project: 'project', projet: 'project', person: 'person', personne: 'person', people: 'person' }[m[1].toLowerCase()] : null;
      if (kind && m[2].trim()) data.links.push({ kind, name: m[2].trim() });
      else if (v) add('warn', 'links', 'badLink', { value: v });
    }
    data.tags = [...new Set(splitMany(cell(r, 'tags')).map((x) => cleanCell(x, LIMITS.tag).value).filter(Boolean))].slice(0, 20);

    // Duplicates: in the file (later rows fold into the first), and members already here (an update).
    const key = `${fold(data.name)}|${fold(data.town)}`;
    let action = 'add', matchId = null;
    if (issues.some((x) => x.level === 'error')) action = 'skip';
    else if (seen.has(key)) { action = 'skip'; add('warn', 'name', 'dupInFile', { row: seen.get(key) }); }
    else {
      seen.set(key, n);
      matchId = memberMatch.get(key) ?? (data.town ? null : memberByName.get(fold(data.name))) ?? null;
      if (!matchId && !memberMatch.has(key) && memberByName.get(fold(data.name)) && data.town) add('info', 'name', 'sameNameElsewhere');
      if (matchId) { action = 'update'; add('info', 'name', 'updatesMember'); }
    }
    out.push({ n, data, issues, action, matchId });
  });
  const count = (fn) => out.filter(fn).length;
  return {
    columns, unknown, tooMany, total: body.length,
    missingColumns: COLUMNS.filter((c) => c.required === true && columns[c.id] == null).map((c) => c.id),
    rows: out,
    newNetworks: [...newNetworks.values()], newCops: [...newCops.values()],
    summary: {
      add: count((r) => r.action === 'add'), update: count((r) => r.action === 'update'), skip: count((r) => r.action === 'skip'),
      fixed: count((r) => r.issues.some((x) => x.level === 'fix')), warned: count((r) => r.issues.some((x) => x.level === 'warn')),
      onMap: count((r) => r.action !== 'skip' && r.data.lat != null),
    },
  };
}

/* ---------------------------------------------------------------- saving */

/** Put a swept file in: new networks and CoPs, new members, updates (blank cells never wipe what's there). */
export function applyImport(docIn, swept, { file = '', by = null, at = new Date().toISOString() } = {}) {
  const doc = migratePractice(structuredClone(docIn));
  const importId = newId('imp');
  const added = [], updated = {}, madeNetworks = [], madeCops = [];
  const used = new Set(swept.rows.filter((r) => r.action !== 'skip').flatMap((r) => [...r.data.networks, ...r.data.cops]));
  const netIds = {}, copIds = {};
  for (const n of swept.newNetworks) if (used.has(n.id)) { const id = newId('net'); netIds[n.id] = id; doc.networks[id] = { id, name: n.name, colour: 'blue', about: '' }; madeNetworks.push(id); }
  for (const c of swept.newCops) if (used.has(c.id)) {
    const id = newId('cop');
    copIds[c.id] = id;
    doc.cops[id] = { id, name: c.name, networkId: netIds[c.networkId] ?? c.networkId ?? null, theme: '', about: '', rhythm: 'monthly', status: 'active', stewards: [], supports: [], gatherings: [] };
    madeCops.push(id);
  }
  const net = (x) => netIds[x] ?? x, cop = (x) => copIds[x] ?? x;
  for (const r of swept.rows) {
    if (r.action === 'skip') continue;
    const d = { ...r.data, networks: r.data.networks.map(net), cops: r.data.cops.map(cop) };
    if (r.action === 'update' && doc.members[r.matchId]) {
      const m = doc.members[r.matchId];
      updated[m.id] = structuredClone(m);
      for (const k of ['town', 'province', 'about', 'since', 'url']) if (d[k] != null && d[k] !== '') m[k] = d[k];
      if (d.lat != null) { m.lat = d.lat; m.lng = d.lng; }
      m.networks = [...new Set([...m.networks, ...d.networks])];
      m.cops = [...new Set([...m.cops, ...d.cops])];
      m.tags = [...new Set([...m.tags, ...d.tags])];
      for (const l of d.links) if (!m.links.some((x) => x.kind === l.kind && fold(x.name) === fold(l.name))) m.links.push(l);
    } else {
      const id = newId('mem');
      doc.members[id] = { id, ...d, source: 'import', importId };
      added.push(id);
    }
  }
  doc.imports.push({ id: importId, at, file, by, rows: swept.total, added, updated, skipped: swept.summary.skip, madeNetworks, madeCops });
  doc.imports = doc.imports.slice(-20);
  return doc;
}

/** Take one import back out: its new members, networks and CoPs go, updated members return to how they were. */
export function undoImport(docIn, importId) {
  const doc = migratePractice(structuredClone(docIn));
  const log = doc.imports.find((x) => x.id === importId);
  if (!log) return doc;
  for (const id of log.added) delete doc.members[id];
  for (const [id, prev] of Object.entries(log.updated)) if (doc.members[id]) doc.members[id] = prev;
  for (const id of log.madeCops ?? []) if (!Object.values(doc.members).some((m) => m.cops.includes(id))) delete doc.cops[id];
  for (const id of log.madeNetworks ?? []) if (!Object.values(doc.members).some((m) => m.networks.includes(id)) && !Object.values(doc.cops).some((c) => c.networkId === id)) delete doc.networks[id];
  doc.imports = doc.imports.filter((x) => x.id !== importId);
  return doc;
}

/** The template: a header row and two example rows, in the page's language. */
export function templateRows(labelOf) {
  return [COLUMNS.map((c) => labelOf(c.id)), ...[0, 1].map((i) => COLUMNS.map((c) => c.example[i] ?? ''))];
}

/** Rows back out as CSV text (cells quoted when they need it). */
export const toCsv = (rows) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
