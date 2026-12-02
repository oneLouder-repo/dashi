// Builds the French copies of Dashi's static sales pages (home.fr.html, safe-ai.fr.html)
// from the English pages and the phrase list in src/i18n/fr/salesPages.json.
// Run after editing home.html or safe-ai.html: node scripts/sales-fr.js (add --check to only verify).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FR = JSON.parse(readFileSync(join(root, 'src/i18n/fr/salesPages.json'), 'utf8'));
const PAGES = [['home.html', 'home.fr.html'], ['safe-ai.html', 'safe-ai.fr.html']];
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…', copy: '©', middot: '·', rarr: '→', larr: '←', times: '×' };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return NAMED[e.toLowerCase()] ?? m;
});
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const norm = (s) => unescape(s).replace(/\s+/g, ' ').trim();

/** @param {string} src */
export function frenchPage(src) {
  const missing = new Set();
  const parts = src.split(/(<(style|script|svg)\b[\s\S]*?<\/\2>)/);
  let out = '';
  for (let i = 0; i < parts.length; i += 3) {
    let text = parts[i];
    text = text.replace(/>([^<]+)(?=<|$)/g, (m, body) => {
      const key = norm(body);
      if (!key || !/[A-Za-z]{2}/.test(key) || key.startsWith('once the live')) return m;
      if (FR[key] == null) { missing.add(key); return m; }
      const lead = body.match(/^\s*/)[0], tail = body.match(/\s*$/)[0];
      return '>' + lead + esc(FR[key]) + tail;
    });
    text = text.replace(/\b(alt|aria-label|title|placeholder|content)="([^"]*)"/g, (m, attr, v) => {
      const key = norm(v);
      if (!FR[key]) { if (/[A-Za-z]{2}/.test(key) && key.includes(' ') && !key.includes('=')) missing.add(key); return m; }
      return `${attr}="${esc(FR[key]).replace(/"/g, '&quot;')}"`;
    });
    out += text + (parts[i + 1] ?? '');
  }
  out = out.replace('<html lang="en"', '<html lang="fr"')
    .replace(/(<a class="nav__link nav__lang" href=")\?lang=fr(" hreflang=")fr(" lang=")fr(" aria-label=")Français(">)FR(<\/a>)/,
      '$1?lang=en$2en$3en$4English$5EN$6');
  return { html: out, missing: [...missing] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let bad = 0;
  for (const [en, fr] of PAGES) {
    const { html, missing } = frenchPage(readFileSync(join(root, en), 'utf8'));
    if (missing.length) { bad++; console.log(`${en}: no French for\n  ` + missing.join('\n  ')); }
    if (check) {
      if (readFileSync(join(root, fr), 'utf8') !== html) { bad++; console.log(`${fr} is out of date: run node scripts/sales-fr.js`); }
    } else writeFileSync(join(root, fr), html);
  }
  process.exit(bad ? 1 : 0);
}
