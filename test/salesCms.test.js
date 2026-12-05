import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { splitPage, composePage, cleanSaved, cleanHtml, sectionFrom, duplicateSection, withGround, sectionGround, idsIn, TEMPLATE_WORDS, SECTION_TEMPLATES } from '../src/platform/salesCms.js';

// The sales site's page editor (2026-12-05): Dashi's hand-built pages as a menu, sections and a footer, saved per language.
const dataDir = mkdtempSync(join(tmpdir(), 'toolbox-cms-'));
Object.assign(process.env, { DATA_DIR: dataDir, DEV_LOGIN: 'true', SEED_EXAMPLES: 'true', BASE_DOMAIN: 'localhost', NODE_ENV: 'test' });
let srv;
before(async () => { srv = await (await import('../server/index.js')).start({ port: 0, quiet: true }); });
after(() => { srv.server.closeAllConnections?.(); srv.server.close(); srv.db.close(); rmSync(dataDir, { recursive: true, force: true }); });

function call(method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port: srv.port, method, path, headers: {
      host: 'localhost', ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }), ...(method !== 'GET' && { 'x-toolbox': '1' }),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}


test('every page cuts into parts and goes back together unchanged', () => {
  for (const f of ['home.html', 'home.fr.html', 'safe-ai.html', 'safe-ai.fr.html']) {
    const html = readFileSync(f, 'utf8');
    const parts = splitPage(html);
    assert.ok(parts.sections.length >= 6, `${f} has its sections`);
    assert.ok(parts.nav.length >= 4 && parts.nav[0].menu, `${f} has its menu, the first with a dropdown`);
    assert.ok(parts.cta?.label && parts.footer?.startsWith('<footer'));
    assert.equal(parts.sections[0].key, 'hero');
    assert.equal(composePage(html, cleanSaved(parts)), html, `${f} round-trips`);
  }
});

test('moving, hiding, adding and copying sections, and changing the menu, land in the page', () => {
  const html = readFileSync('home.html', 'utf8');
  const p = splitPage(html);
  const [hero, plan, library] = p.sections;
  const added = sectionFrom('points', TEMPLATE_WORDS.en, idsIn(p.sections));
  const copy = duplicateSection(plan, idsIn(p.sections));
  p.sections = [hero, library, plan, added, copy, ...p.sections.slice(3)];
  p.sections.find((s) => s.key === 'privacy').hidden = true;
  p.nav = [{ label: 'Tour', href: '#plan' }, ...p.nav.slice(1)];
  p.cta = { label: 'Try it', href: '/signup.html' };
  const out = composePage(html, cleanSaved(p));
  assert.ok(out.indexOf('id="library"') < out.indexOf('id="plan"'));
  assert.doesNotMatch(out, /id="privacy"/);
  assert.match(out, /id="points"[\s\S]*Third point/);
  assert.match(out, /id="plan-copy" aria-labelledby="plan-h-copy"/);
  assert.match(out, /<a class="nav__link" href="#plan">Tour<\/a>/);
  assert.doesNotMatch(out, />Product </);
  assert.match(out, /<a class="btn btn--primary" href="\/signup.html">Try it<\/a>\s*<\/div>\s*<button class="nav__toggle"/);
  assert.equal(SECTION_TEMPLATES.length, 5);
  assert.equal(sectionGround(withGround(plan.html, 'inverse')), 'inverse');
  assert.equal(sectionGround(withGround(library.html, 'base')), 'base');
});

test('saved HTML loses scripts, handlers, script links and the editor’s marks', () => {
  const dirty = '<section class="section" contenteditable="true" onclick="x()"><script>alert(1)</script><iframe src="//x"></iframe><a href="javascript:alert(1)">a</a><p spellcheck="true">on="fine" words stay</p></section>';
  assert.equal(cleanHtml(dirty), '<section class="section" ><a >a</a><p>on="fine" words stay</p></section>');
  assert.equal(cleanHtml('<p><scr<script>ipt>alert(1)</script ></p>'), '<p><scr</p>');
  assert.doesNotMatch(cleanHtml('<a/onclick=x href=" javascript:y">z</a>'), /onclick|javascript/);
  assert.throws(() => cleanSaved({}));
  const s = cleanSaved({ sections: [{ key: 'a', html: '<div>not a section</div>' }, { key: 'a', html: '<section>ok</section>' }, { key: 'a', html: '<section>two</section>' }], nav: [{ label: 'X', href: 'javascript:alert(1)' }, { label: '' }] });
  assert.equal(s.sections.length, 2);
  assert.notEqual(s.sections[0].key, s.sections[1].key);
  assert.deepEqual(s.nav, [{ label: 'X', href: '#', menu: null }]);
});

test('the platform admin saves a page per language; visitors see it; restore brings the file back', async () => {
  const opts = await call('GET', '/api/auth/options');
  const admin = opts.json.dev.find((u) => u.email === 'admin@localhost');
  const cookie = (await call('POST', '/api/auth/dev', { body: { userId: admin.id } })).headers['set-cookie'][0].split(';')[0];
  const other = opts.json.dev.find((u) => !u.isSuper);
  const nobody = (await call('POST', '/api/auth/dev', { body: { userId: other.id } })).headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('GET', '/api/admin/sales-pages/home', { cookie: nobody })).status, 403);
  assert.equal((await call('GET', '/api/admin/sales-pages/nope', { cookie })).status, 404);

  const got = await call('GET', '/api/admin/sales-pages/safe-ai?lang=en', { cookie });
  assert.equal(got.status, 200);
  assert.equal(got.json.custom, false);
  const parts = got.json;
  parts.sections[1].html = parts.sections[1].html.replace(/Most teams already use AI\. Few can say how\./, 'Edited <b>heading</b>');
  parts.sections.splice(2, 1);
  parts.nav.push({ label: 'Blog', href: '/blog.html' });
  assert.equal((await call('PUT', '/api/admin/sales-pages/safe-ai?lang=en', { cookie, body: { ...parts, sections: [] } })).status, 400);
  const saved = await call('PUT', '/api/admin/sales-pages/safe-ai?lang=en', { cookie, body: parts });
  assert.equal(saved.status, 200);

  const page = await call('GET', '/safe-ai.html');
  assert.match(page.text, /Edited <b>heading<\/b>/);
  assert.doesNotMatch(page.text, /id="tools"/);
  assert.match(page.text, /href="\/blog.html">Blog</);
  const again = await call('GET', '/api/admin/sales-pages/safe-ai?lang=en', { cookie });
  assert.equal(again.json.custom, true);
  assert.equal(again.json.sections.length, parts.sections.length);

  // French is its own version: untouched, and can start from the edited English.
  const fr = await call('GET', '/api/admin/sales-pages/safe-ai?lang=fr', { cookie });
  assert.equal(fr.json.custom, false);
  assert.equal(fr.json.otherCustom, true);
  const fromEn = await call('GET', '/api/admin/sales-pages/safe-ai?lang=fr&from=en', { cookie });
  assert.ok(fromEn.json.missing.includes('Edited heading') || fromEn.json.missing.some((m) => /Edited/.test(m)));
  assert.equal(fromEn.json.sections.length, parts.sections.length);

  assert.equal((await call('DELETE', '/api/admin/sales-pages/safe-ai?lang=en', { cookie })).status, 200);
  assert.equal((await call('GET', '/safe-ai.html')).text, readFileSync('safe-ai.html', 'utf8').replace(/\s*<a class="nav__link nav__lang"[^>]*>[A-Z]{2}<\/a>/, ''));
});
