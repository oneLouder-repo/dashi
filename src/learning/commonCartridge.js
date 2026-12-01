/**
 * IMS Common Cartridge 1.3 in and out (alpha 0.8, stage 4). Pure: give it files, get files back.
 * Moodle, Canvas, Brightspace and Blackboard all read and write Common Cartridge (.imscc), so a
 * course can move between them and Dashi without retyping.
 *
 *   toCommonCartridge(c)        → [{ name, data: string }]  zip these (src/core/zip.js) as <title>.imscc
 *   fromCommonCartridge(files)  → { cartridge, report: { blocks, skipped: [string] } }  files: Map<name, Uint8Array>
 *
 * Out: one organisation item per week, one item per block. Lessons, readings and the rest become
 * web pages; links become web links (imswl); quizzes with questions become QTI 1.2 assessments
 * (multiple choice); discussions become discussion topics (imsdt). The Dashi cartridge itself rides
 * along as dashi-cartridge.json, so Dashi to Dashi loses nothing.
 * In: that file when it's there; otherwise the organisation's top items become weeks and their
 * items become blocks, in order. Anything Dashi can't use (an LTI link to another tool, a file
 * it can't read) is listed in the report rather than dropped silently.
 */
import { parseXml, kids, kid, textOf, find, local, esc } from '../core/xml.js';
import { blankCartridge, addBlock, blockType, pathByWeek, weekLabel, exportCartridge, importCartridge, lessonSections, FORMAT } from './cartridge.js';
import { t } from '../i18n/index.js';

export const CC_VERSION = '1.3.0';
const NS = {
  cc: 'http://www.imsglobal.org/xsd/imsccv1p3/imscp_v1p1',
  lom: 'http://ltsc.ieee.org/xsd/imsccv1p3/LOM/resource',
  lomimscc: 'http://ltsc.ieee.org/xsd/imsccv1p3/LOM/manifest',
};
const dec = new TextDecoder();

/* ---------------------------------------------------------------- a little markdown, both ways */

const inline = (tt) => esc(tt)
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
/** Markdown (Dashi's light kind) as simple HTML. */
export function mdHtml(md) {
  const out = [];
  for (const block of String(md ?? '').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    const head = lines[0].match(/^(#{1,4})\s+(.*)$/);
    if (head && lines.length === 1) out.push(`<h${head[1].length + 1}>${inline(head[2])}</h${head[1].length + 1}>`);
    else if (lines.every((l) => /^\s*[-*]\s+/.test(l))) out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`);
    else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`);
    else out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
  }
  return out.join('\n');
}
/** HTML from another system as plain markdown: headings, lists, links, bold and paragraphs; other tags are dropped.
 * One pass over the tags (no regex stripping) and entities decoded once, so nothing is ever unescaped twice.
 * The result is markdown text: Dashi shows it with Markdown(), which never treats it as HTML. */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (tt) => tt.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
  if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
});
const SKIP = new Set(['script', 'style', 'head', 'title']);
const BREAK = new Set(['p', 'div', 'ul', 'ol', 'table', 'tr', 'blockquote', 'section', 'article']);
export function htmlMd(html, { dropTitle = false } = {}) {
  const s = String(html ?? '');
  let out = '';
  let i = 0;
  let skip = null;
  // A page's own <h1> repeats the block's title: leave the first one out when asked.
  let dropH1 = dropTitle;
  const links = [];
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const text = s.slice(i, lt < 0 ? s.length : lt);
    if (!skip && text) out += decode(text);
    if (lt < 0) break;
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    const raw = s.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (raw.startsWith('!') || raw.startsWith('?')) continue;
    const close = raw.startsWith('/');
    const body = close ? raw.slice(1) : raw;
    let n = 0;
    while (n < body.length && /[a-z0-9]/i.test(body[n])) n++;
    const tag = body.slice(0, n).toLowerCase();
    if (skip) { if (close && tag === skip) skip = null; continue; }
    if (SKIP.has(tag)) { if (!close && !body.endsWith('/')) skip = tag; continue; }
    if (tag === 'h1' && !close && dropH1) { dropH1 = false; skip = 'h1'; continue; }
    if (/^h[1-6]$/.test(tag)) out += close ? '\n\n' : `\n\n${'#'.repeat(Math.min(4, Math.max(1, Number(tag[1]) - 1)))} `;
    else if (tag === 'li' && !close) out += '\n- ';
    else if (tag === 'br') out += '\n';
    else if (BREAK.has(tag) && close) out += '\n\n';
    else if (tag === 'strong' || tag === 'b') out += '**';
    else if (tag === 'em' || tag === 'i') out += '*';
    else if (tag === 'a') {
      if (!close) {
        const at = body.indexOf('href=');
        const q = at >= 0 ? body[at + 5] : '';
        const end = q === '"' || q === "'" ? body.indexOf(q, at + 6) : -1;
        const href = end > 0 ? decode(body.slice(at + 6, end)) : '';
        const ok = /^https?:\/\//.test(href);
        links.push(ok ? href : null);
        if (ok) out += '[';
      } else {
        const href = links.pop();
        if (href) out += `](${href})`;
      }
    }
  }
  return out.split('\n').map((l) => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------------------------------------------------------------- out */

const page = (title, body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head>\n<body>\n<h1>${esc(title)}</h1>\n${body}\n</body></html>\n`;
const WEBLINK = new Set(['video', 'resource', 'live', 'office', 'meetup']);

function blockBody(c, b) {
  const tt = blockType(b.type);
  const parts = [];
  if (b.body) parts.push(mdHtml(b.body));
  for (const s of lessonSections(b)) {
    if (s.kind === 'text' && s.text) parts.push(mdHtml(s.text));
    else if (s.kind === 'image' && s.alt) parts.push(`<p><em>(A picture: ${esc(s.alt)})</em></p>`);
  }
  if (!parts.length) parts.push(`<p>${esc(tt.blurb)}</p>`);
  if (b.settings?.url) parts.push(`<p><a href="${esc(b.settings.url)}">${esc(b.settings.url)}</a></p>`);
  if (b.minutes) parts.push(`<p><small>About ${b.minutes} minutes.</small></p>`);
  return parts.join('\n');
}

function qti(id, title, questions) {
  const items = questions.map((q, i) => {
    const ids = (q.options ?? []).map((_, k) => `${id}_q${i}_a${k}`);
    return `    <item ident="${id}_q${i}" title="${esc(`Question ${i + 1}`)}">
      <itemmetadata><qtimetadata><qtimetadatafield><fieldlabel>cc_profile</fieldlabel><fieldentry>cc.multiple_choice.v0p1</fieldentry></qtimetadatafield></qtimetadata></itemmetadata>
      <presentation>
        <material><mattext texttype="text/plain">${esc(q.q)}</mattext></material>
        <response_lid ident="response1" rcardinality="Single"><render_choice>
${(q.options ?? []).map((o, k) => `          <response_label ident="${ids[k]}"><material><mattext texttype="text/plain">${esc(o)}</mattext></material></response_label>`).join('\n')}
        </render_choice></response_lid>
      </presentation>
      <resprocessing><outcomes><decvar maxvalue="100" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>
        <respcondition continue="No"><conditionvar><varequal respident="response1">${ids[q.answer] ?? ids[0] ?? ''}</varequal></conditionvar><setvar action="Set" varname="SCORE">100</setvar></respcondition>
      </resprocessing>
    </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<questestinterop xmlns="http://www.imsglobal.org/xsd/ims_qtiasiv1p2">
  <assessment ident="${id}" title="${esc(title)}">
    <qtimetadata><qtimetadatafield><fieldlabel>cc_profile</fieldlabel><fieldentry>cc.exam.v0p1</fieldentry></qtimetadatafield></qtimetadata>
    <section ident="root_section">
${items}
    </section>
  </assessment>
</questestinterop>
`;
}

/** The course as Common Cartridge 1.3 files. Teacher-only blocks and muted tracks stay home. */
export function toCommonCartridge(c) {
  const files = [];
  const resources = [];
  const weeks = pathByWeek(c);
  const org = [];
  for (const w of weeks) {
    const items = [];
    for (const b of w.blocks) {
      const id = `r_${b.id.replace(/[^\w-]/g, '_')}`;
      const title = b.title || blockType(b.type).label;
      const questions = (b.settings?.questions ?? []).filter((q) => q?.q && q.options?.length);
      if (['quiz', 'exam'].includes(b.type) && questions.length) {
        const href = `${id}/assessment.xml`;
        files.push({ name: href, data: qti(id, title, questions) });
        resources.push(`    <resource identifier="${id}" type="imsqti_xmlv1p2/imscc_xmlv1p3/assessment"><file href="${href}"/></resource>`);
      } else if (b.type === 'discussion') {
        const href = `${id}/topic.xml`;
        files.push({ name: href, data: `<?xml version="1.0" encoding="UTF-8"?>\n<topic xmlns="http://www.imsglobal.org/xsd/imsccv1p3/imsdt_v1p3">\n  <title>${esc(title)}</title>\n  <text texttype="text/html">${esc(blockBody(c, b))}</text>\n</topic>\n` });
        resources.push(`    <resource identifier="${id}" type="imsdt_xmlv1p3"><file href="${href}"/></resource>`);
      } else if (WEBLINK.has(b.type) && b.settings?.url && !b.body) {
        const href = `${id}/link.xml`;
        files.push({ name: href, data: `<?xml version="1.0" encoding="UTF-8"?>\n<webLink xmlns="http://www.imsglobal.org/xsd/imsccv1p3/imswl_v1p3">\n  <title>${esc(title)}</title>\n  <url href="${esc(b.settings.url)}" target="_blank"/>\n</webLink>\n` });
        resources.push(`    <resource identifier="${id}" type="imswl_xmlv1p3"><file href="${href}"/></resource>`);
      } else {
        const href = `${id}/index.html`;
        files.push({ name: href, data: page(title, blockBody(c, b)) });
        resources.push(`    <resource identifier="${id}" type="webcontent" href="${href}"><file href="${href}"/></resource>`);
      }
      items.push(`        <item identifier="i_${id}" identifierref="${id}"><title>${esc(title)}</title></item>`);
    }
    if (items.length) org.push(`      <item identifier="w${w.week}"><title>${esc(weekLabel(w.week))}</title>\n${items.join('\n')}\n      </item>`);
  }
  files.push({ name: 'dashi-cartridge.json', data: exportCartridge(c) });
  resources.push('    <resource identifier="dashi_cartridge" type="webcontent"><file href="dashi-cartridge.json"/></resource>');
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="dashi_${esc(c.id)}" xmlns="${NS.cc}" xmlns:lomimscc="${NS.lomimscc}">
  <metadata>
    <schema>IMS Common Cartridge</schema>
    <schemaversion>${CC_VERSION}</schemaversion>
    <lomimscc:lom><lomimscc:general>
      <lomimscc:title><lomimscc:string language="en">${esc(c.title)}</lomimscc:string></lomimscc:title>
      ${c.summary ? `<lomimscc:description><lomimscc:string language="en">${esc(c.summary)}</lomimscc:string></lomimscc:description>` : ''}
    </lomimscc:general>${c.licence ? `<lomimscc:rights><lomimscc:description><lomimscc:string language="en">${esc(c.licence)}</lomimscc:string></lomimscc:description></lomimscc:rights>` : ''}</lomimscc:lom>
  </metadata>
  <organizations>
    <organization identifier="org_1" structure="rooted-hierarchy">
      <item identifier="root">
${org.join('\n')}
      </item>
    </organization>
  </organizations>
  <resources>
${resources.join('\n')}
  </resources>
</manifest>
`;
  return [{ name: 'imsmanifest.xml', data: manifest }, ...files];
}

/* ---------------------------------------------------------------- in */

const read = (files, name) => { const b = files.get(name); return b ? dec.decode(b) : null; };
const join = (base, href) => {
  const parts = `${base}${href}`.split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
};

function questionsOf(xml) {
  const root = parseXml(xml);
  const out = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (typeof c !== 'object') continue;
      if (local(c.name) === 'item') {
        const pres = kid(c, 'presentation');
        const q = textOf(find(pres, 'mattext') ?? find(pres, 'material')).trim();
        const labels = [];
        const collect = (x) => { for (const y of x?.children ?? []) if (typeof y === 'object') { if (local(y.name) === 'response_label') labels.push(y); else collect(y); } };
        collect(pres);
        const right = textOf(find(kid(c, 'resprocessing'), 'varequal')).trim();
        if (q && labels.length >= 2) out.push({ q: htmlMd(q), options: labels.map((l) => htmlMd(textOf(find(l, 'mattext')))), answer: Math.max(0, labels.findIndex((l) => l.attrs.ident === right)) });
      } else walk(c);
    }
  };
  walk(root);
  return out;
}

/** A Common Cartridge (or a Moodle/Canvas export of one) as a Dashi draft. */
export function fromCommonCartridge(files) {
  const report = { blocks: 0, skipped: [] };
  const own = read(files, 'dashi-cartridge.json');
  if (own) {
    try { if (JSON.parse(own)?.format === FORMAT) { const cartridge = importCartridge(own); return { cartridge, report: { blocks: Object.keys(cartridge.blocks).length, skipped: [], dashi: true } }; } } catch { /* fall back to the manifest */ }
  }
  const text = read(files, 'imsmanifest.xml');
  if (!text) throw new Error(t('learn.commonCartridge.noImsmanifestXmlThisIsnt'));
  const m = parseXml(text);
  const title = textOf(find(find(kid(m, 'metadata'), 'title'), 'string') ?? find(kid(m, 'metadata'), 'title')).trim() || 'Imported course';
  const summary = textOf(find(find(kid(m, 'metadata'), 'description'), 'string')).trim();
  const res = new Map(kids(kid(m, 'resources'), 'resource').map((r) => [r.attrs.identifier, r]));
  const org = find(kid(m, 'organizations'), 'organization');
  let tops = kids(org, 'item');
  if (tops.length === 1 && !tops[0].attrs.identifierref) tops = kids(tops[0], 'item');
  // A flat course (no weeks): every item in week 1.
  if (tops.length && tops.every((tt) => tt.attrs.identifierref)) tops = [{ name: 'item', attrs: {}, children: tops }];
  let c = { ...blankCartridge({ title, weeks: Math.max(1, tops.length) }), summary: summary || '' };
  const leaves = (item) => (item.attrs.identifierref ? [item] : kids(item, 'item').flatMap(leaves));

  const blockFor = (item, start) => {
    const name = textOf(kid(item, 'title')).trim();
    const r = res.get(item.attrs.identifierref);
    if (!r) { report.skipped.push(`${name || item.attrs.identifierref}: no resource`); return; }
    const type = String(r.attrs.type ?? '');
    const href = r.attrs.href ?? kid(r, 'file')?.attrs.href ?? '';
    const base = href.includes('/') ? href.slice(0, href.lastIndexOf('/') + 1) : '';
    const body = read(files, href);
    let patch = null;
    if (type.startsWith('webcontent')) {
      if (/\.html?$/i.test(href) && body != null) patch = { type: 'lesson', body: htmlMd(body, { dropTitle: true }) };
      else if (files.has(href)) patch = { type: 'resource', body: `A file from the original course: ${href.split('/').pop()}. Add it to Assets and link it here.` };
    } else if (type.startsWith('imswl')) {
      const x = body && parseXml(body);
      const url = x && find(x, 'url')?.attrs.href;
      if (url && /^https?:\/\//.test(url)) patch = { type: 'resource', settings: { url } };
    } else if (type.startsWith('imsdt')) {
      const x = body && parseXml(body);
      patch = { type: 'discussion', body: x ? htmlMd(textOf(find(x, 'text'))) : '' };
    } else if (type.startsWith('imsqti') || type.includes('assessment')) {
      const qhref = href || kid(r, 'file')?.attrs.href;
      const xml = read(files, qhref) ?? read(files, join(base, 'assessment.xml'));
      const questions = xml ? questionsOf(xml) : [];
      if (questions.length) patch = { type: 'quiz', settings: { questions } };
      else report.skipped.push(`${name}: a quiz with question types Dashi can’t read yet`);
    } else if (type.startsWith('imsbasiclti')) {
      report.skipped.push(`${name}: a link to another tool (LTI); add it again once LTI arrives`);
    } else report.skipped.push(`${name}: ${type || 'unknown'} isn’t something Dashi reads`);
    if (!patch) return;
    ({ cartridge: c } = addBlock(c, /** @type {any} */ ({ ...patch, start, title: name || blockType(patch.type).label })));
    report.blocks++;
  };

  tops.forEach((top, w) => {
    const list = leaves(top);
    list.forEach((item, k) => blockFor(item, w * 7 + Math.min(6, k)));
  });
  return { cartridge: c, report };
}
