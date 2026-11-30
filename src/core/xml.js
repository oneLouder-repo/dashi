/**
 * A small, forgiving XML reader and writer (alpha 0.8, stage 4: Common Cartridge). Enough for
 * IMS manifests and QTI: elements, attributes, text, CDATA; comments, processing instructions
 * and doctypes are skipped. Namespace prefixes are kept in names; `local(name)` drops them.
 * No entities beyond the five standard ones and numeric ones; nothing is ever fetched.
 *
 *   parseXml(text)          → { name, attrs, children: [node | string] }  (the root element)
 *   local(name)             → the name without its prefix
 *   kids(node, name)        → child elements with that local name
 *   kid(node, name)         → the first one
 *   textOf(node)            → all the text inside, joined
 *   esc(s)                  → text safe inside XML
 */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()]));
export const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
export const local = (name) => String(name).slice(String(name).indexOf(':') + 1);

/** Attributes by hand (no backtracking regular expression on what a package author wrote). */
function readAttrs(body, j, attrs) {
  const ws = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r';
  while (j < body.length) {
    while (j < body.length && ws(body[j])) j++;
    const k = j;
    while (j < body.length && body[j] !== '=' && !ws(body[j])) j++;
    const key = body.slice(k, j);
    while (j < body.length && ws(body[j])) j++;
    if (body[j] !== '=') { if (j === k) j++; continue; }
    j++;
    while (j < body.length && ws(body[j])) j++;
    const q = body[j];
    if (q !== '"' && q !== "'") continue;
    const e = body.indexOf(q, j + 1);
    if (e < 0) break;
    if (key) attrs[key] = unent(body.slice(j + 1, e));
    j = e + 1;
  }
}

export function parseXml(text) {
  const s = String(text);
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  const top = () => stack[stack.length - 1];
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { const t = s.slice(i); if (t.trim()) top().children.push(unent(t)); break; }
    if (lt > i) { const t = s.slice(i, lt); if (t.trim()) top().children.push(unent(t)); }
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt + 4); i = e < 0 ? s.length : e + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt + 9); top().children.push(s.slice(lt + 9, e < 0 ? s.length : e)); i = e < 0 ? s.length : e + 3; continue; }
    if (s[lt + 1] === '?' || s[lt + 1] === '!') { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    const raw = s.slice(lt + 1, gt);
    i = gt + 1;
    if (raw[0] === '/') {
      const name = raw.slice(1).trim();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      continue;
    }
    const self = raw.endsWith('/');
    const body = self ? raw.slice(0, -1) : raw;
    const sp = body.search(/\s/);
    const name = sp < 0 ? body : body.slice(0, sp);
    const attrs = {};
    if (sp >= 0) readAttrs(body, sp, attrs);
    const node = { name, attrs, children: [] };
    top().children.push(node);
    if (!self) stack.push(node);
  }
  const first = root.children.find((c) => typeof c === 'object');
  if (!first) throw new Error('No XML in that file.');
  return first;
}

export const kids = (node, name) => (node?.children ?? []).filter((c) => typeof c === 'object' && local(c.name) === name);
export const kid = (node, name) => kids(node, name)[0] ?? null;
export const textOf = (node) => (node == null ? '' : typeof node === 'string' ? node : node.children.map(textOf).join(''));
/** The first descendant with this local name, depth first. */
export function find(node, name) {
  for (const c of node?.children ?? []) {
    if (typeof c !== 'object') continue;
    if (local(c.name) === name) return c;
    const deeper = find(c, name);
    if (deeper) return deeper;
  }
  return null;
}
