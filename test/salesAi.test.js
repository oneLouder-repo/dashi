// Final AI stage 8: the AI sales page. Honest by construction: every outside price has a link and a date,
// and the page never claims compliance or certification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../safe-ai.html', import.meta.url), 'utf8');
const home = readFileSync(new URL('../home.html', import.meta.url), 'utf8');
// The page's words only: cut each <style> block by position, then the tags, then any stray angle brackets.
const text = page.split('</style>').map((part) => { const at = part.indexOf('<style'); return at < 0 ? part : part.slice(0, at); }).join(' ')
  .replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ');

test('sales AI page: every outside price links to the company’s own pricing page, with the date checked', () => {
  for (const host of ['microsoft.com', 'clio.com', 'getfreed.ai', 'heidihealth.com']) assert.match(page, new RegExp(`href="https://[\\w.]*${host.replace('.', '\\.')}[^"]*"`), host);
  assert.match(text, /Checked on 30 November 2026/);
});

test('sales AI page: no claim of compliance or certification, only the honest negatives', () => {
  for (const m of text.matchAll(/[^.]*\b(complian\w*|certif\w*)\b[^.]*\./gi)) assert.match(m[0], /won.t|isn.t|not|That Dashi makes you compliant/i, m[0]);
});

test('sales AI page: the loops hold a finished frame, and both pages link to it', () => {
  const loops = page.match(/data-m-loop style="[^"]*"/g) ?? [];
  assert.ok(loops.length >= 4);
  for (const l of loops) assert.match(l, /--m-still/);
  assert.match(home, /href="\/safe-ai\.html"/);
  assert.match(home, /href="\/ai-sales\.css"/);
});
