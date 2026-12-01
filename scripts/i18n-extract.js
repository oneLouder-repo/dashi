// Moves a file's plain interface text into an English catalogue (alpha 0.9, docs/I18N.md).
//
//   node scripts/i18n-extract.js <area> <file...> [--write]
//
// It finds string literals where interface text lives: h() children; the title,
// placeholder, aria-label, alt, data-tip and label props; label, hint, note,
// heading, title, ok, cancel, text, empty and blurb fields in object literals; and the
// text arguments of toast, the ui dialogs and the card/field/empty helpers, and new Error(). Each becomes
// t('<area>.<slug>'), the same text sharing one key. Without --write it prints
// what it would do. With --write it edits the files, adds the t() import, and
// merges the new keys into src/i18n/en/<area>.js. Template literals and
// anything else are left for a person: run lint with the file in done.js to
// list what's left.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { relative, dirname } from 'node:path';
import * as espree from 'espree';
import * as eslintScope from 'eslint-scope';

const [area, ...rest] = process.argv.slice(2);
const write = rest.includes('--write');
const files = rest.filter((f) => !f.startsWith('--'));
if (!area || !files.length) { console.error('usage: node scripts/i18n-extract.js <area> <file...> [--write]'); process.exit(1); }

const PROPS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'data-tip', 'label', 'aria-description']);
const FIELDS = new Set(['label', 'hint', 'note', 'heading', 'title', 'ok', 'cancel', 'text', 'empty', 'blurb', 'sub', 'placeholder', 'tip', 'help', 'what']);
// Calls whose arguments are interface text, by position: dialogs, toasts, and the card, field and empty-state helpers pages share.
const CALLS = { toast: [0], uiAlert: [0], uiConfirm: [0], uiPrompt: [0, 1], card: [0], Card: [0], empty: [0], field: [0, 2], section: [0], stat: [1], Error: [0] };
const wordy = (s) => /\p{L}{2,}/u.test(s.replace(/\b(dashi|Dashi)\b/g, '')) && !/^[a-z][\w-]*$/.test(s) && !/^[a-z]+:[a-z]*$/.test(s) && !/^[#./]|^https?:/.test(s);

const catPath = `src/i18n/en/${area}.js`;
const existing = existsSync(catPath) ? (await import(new URL(`../${catPath}`, import.meta.url))).default : {};
const byText = new Map(Object.entries(existing).filter(([, v]) => typeof v === 'string').map(([k, v]) => [v, k]));
const added = {};

const slug = (text) => {
  const words = text.replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).slice(0, 5);
  const camel = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'text';
  return camel.replace(/^(\d)/, 'n$1');
};
function keyFor(scope, text) {
  if (byText.has(text)) return byText.get(text);
  const base = `${area}.${scope}.${slug(text)}`;
  let k = base;
  for (let i = 2; k in existing || k in added; i++) k = `${base}${i}`;
  added[k] = text;
  byText.set(text, k);
  return k;
}

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const ast = espree.parse(src, { ecmaVersion: 2024, sourceType: 'module', range: true });
  const scope = file.split('/').pop().replace(/\.js$/, '').replace(/^./, (c) => c.toLowerCase());
  const edits = [];
  const take = (node) => {
    if (node?.type === 'Literal' && typeof node.value === 'string' && wordy(node.value)) edits.push({ node, key: keyFor(scope, node.value) });
  };
  const keyName = (p) => (p.key?.type === 'Identifier' ? p.key.name : p.key?.type === 'Literal' ? String(p.key.value) : null);
  const visit = (node, parent) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'NewExpression' && node.callee.name === 'Error') take(node.arguments[0]);
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
      const name = node.callee.name;
      if (name === 'h') {
        const [, props, ...children] = node.arguments;
        for (const c of children) {
          take(c);
          if (c?.type === 'ConditionalExpression') { take(c.consequent); take(c.alternate); }
          if (c?.type === 'LogicalExpression') take(c.right);
        }
        if (props?.type === 'ObjectExpression') for (const p of props.properties) if (p.type === 'Property' && PROPS.has(keyName(p))) take(p.value);
      }
      for (const i of CALLS[name] ?? []) { const a = node.arguments[i]; take(a); if (a?.type === 'ConditionalExpression') { take(a.consequent); take(a.alternate); } if (a?.type === 'LogicalExpression') take(a.right); }
    }
    if (node.type === 'Property' && FIELDS.has(keyName(node)) && parent?.type === 'ObjectExpression') {
      take(node.value);
      if (node.value?.type === 'ConditionalExpression') { take(node.value.consequent); take(node.value.alternate); }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'parent' || k === 'range') continue;
      if (Array.isArray(v)) v.forEach((c) => visit(c, node));
      else if (v && typeof v.type === 'string') visit(v, node);
    }
  };
  visit(ast, null);
  const seen = new Set();
  const uniq = edits.filter((e) => !seen.has(e.node.range[0]) && seen.add(e.node.range[0]));
  // The file's own variables named t (a loop's t, a (t) => ... argument) are renamed, so t() is the translator.
  const changes = uniq.map(({ node, key }) => ({ start: node.range[0], end: node.range[1], text: `t('${key}')` }));
  if (uniq.length) {
    const sm = eslintScope.analyze(ast, { ecmaVersion: 2024, sourceType: 'module' });
    const names = new Set(sm.scopes.flatMap((s) => s.variables.map((v) => v.name)));
    let alt = 'tt';
    for (let i = 2; names.has(alt); i++) alt = `tt${i}`;
    for (const s of sm.scopes) for (const v of s.variables) {
      if (v.name !== 't' || v.defs.some((d) => d.type === 'ImportBinding')) continue;
      const at = new Set();
      for (const id of [...v.identifiers, ...v.references.map((r) => r.identifier)]) {
        if (at.has(id.range[0])) continue;
        at.add(id.range[0]);
        // A shorthand { t } property keeps its key: { t: tt }.
        const text = src.slice(id.range[0], id.range[1]) === 't' ? alt : null;
        if (text) changes.push({ start: id.range[0], end: id.range[1], text, shorthand: id });
      }
      console.log(`  renamed the file's own "t" to "${alt}"`);
    }
    // Shorthand properties and patterns: { t } → { t: tt }.
    const short = [];
    const walk = (n) => { if (!n || typeof n.type !== 'string') return; if (n.type === 'Property' && n.shorthand && n.key.name === 't') short.push(n.key.range[0]); for (const [k, v] of Object.entries(n)) { if (k === 'range') continue; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === 'string') walk(v); } };
    walk(ast);
    for (const c of changes) if (c.shorthand && short.includes(c.start)) c.text = `t: ${alt}`;
  }
  changes.sort((a, b) => b.start - a.start);
  let out = src;
  for (const c of changes) out = out.slice(0, c.start) + c.text + out.slice(c.end);
  console.log(`${file}: ${uniq.length} strings`);
  if (!write) { for (const e of uniq.reverse()) console.log(`  ${e.key}  ${JSON.stringify(e.node.value)}`); continue; }
  if (uniq.length && !/import \{[^}]*\bt\b[^}]*\} from '[^']*i18n\/index\.js'/.test(out)) {
    let rel = relative(dirname(file), 'src/i18n/index.js');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    const m = out.match(/import \{([^}]*)\} from '([^']*i18n\/index\.js)';/);
    if (m) out = out.replace(m[0], `import {${m[1].replace(/\s*$/, '')}, t } from '${m[2]}';`);
    else {
      const imports = [...out.matchAll(/^import [^;]+;$/gm)];
      const at = imports.length ? imports.at(-1).index + imports.at(-1)[0].length : 0;
      out = `${out.slice(0, at)}${at ? '\n' : ''}import { t } from '${rel}';${at ? '' : '\n'}${out.slice(at)}`;
    }
  }
  writeFileSync(file, out);
}

if (write && Object.keys(added).length) {
  const all = { ...existing, ...added };
  const body = Object.entries(all).map(([k, v]) => `  ${JSON.stringify(k).replace(/^"|"$/g, "'")}: ${typeof v === 'string' ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : JSON.stringify(v)},`).join('\n');
  const head = existsSync(catPath) ? readFileSync(catPath, 'utf8').split('export default')[0] : `/** ${area}: English source text (alpha 0.9). */\n`;
  writeFileSync(catPath, `${head}export default {\n${body}\n};\n`);
  console.log(`${catPath}: ${Object.keys(added).length} new keys`);
}
