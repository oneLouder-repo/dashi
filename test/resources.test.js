import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/platform/resources.js';
import { resourcesFor } from '../src/platform/clients/resources.js';
import { CLIENT_ORGS, CLIENT_TOPUPS } from '../src/platform/clients/index.js';
import { publicDocs } from '../server/public.js';

const today = '2026-11-30';
const seeded = (id) => {
  const docs = CLIENT_ORGS.find((o) => o.id === id).docs();
  return { ...docs, ...resourcesFor(id, (n) => docs[n] ?? null) };
};

test('migrate fills in toolboxes and cards, and keeps visibility and status to known values', () => {
  const d = R.migrateResources({ toolboxes: { a: { title: 'Free tools', visibility: 'secret', status: 'live' } }, items: { x: { toolboxId: 'a', ref: { kind: 'nope' }, type: 'odd', topics: ['AI', '', 3] } } });
  assert.equal(d.toolboxes.a.slug, 'free-tools');
  assert.equal(d.toolboxes.a.visibility, 'public');
  assert.equal(d.toolboxes.a.status, 'draft');
  assert.equal(d.items.x.ref.kind, 'link');
  assert.equal(d.items.x.type, 'link');
  assert.deepEqual(d.items.x.topics, ['AI']);
  assert.equal(R.migrateResources(null).version, 1);
});

test('a slug no other toolbox uses', () => {
  const d = R.migrateResources({ toolboxes: { a: { title: 'Free tools' } } });
  assert.equal(R.toolboxSlug(d, 'Free tools'), 'free-tools-2');
  assert.equal(R.toolboxSlug(d, 'Free tools', 'a'), 'free-tools');
});

test('search and filters: every word must match, each filter must match', () => {
  const items = Object.values(R.migrateResources({ items: {
    a: { toolboxId: 't', title: 'Board budget basics', type: 'course', topics: ['Governance'], audiences: ['Boards'], level: 'intro' },
    b: { toolboxId: 't', title: 'Youth grants', summary: 'How the youth panel picks', type: 'article', topics: ['Youth'], audiences: ['Young people'], level: 'practising' },
  } }).items);
  assert.deepEqual(R.filterItems(items, { q: 'board budget' }).map((r) => r.id), ['a']);
  assert.deepEqual(R.filterItems(items, { q: 'panel' }).map((r) => r.id), ['b']);
  assert.deepEqual(R.filterItems(items, { q: 'udget' }), [], 'words match from their start');
  assert.deepEqual(R.filterItems(items, { q: 'bud' }).map((r) => r.id), ['a']);
  assert.deepEqual(R.filterItems(items, { type: 'course', topic: 'Governance' }).map((r) => r.id), ['a']);
  assert.deepEqual(R.filterItems(items, { audience: 'Boards', level: 'practising' }), []);
  const terms = R.termsOf({ terms: { topics: ['Local giving'], audiences: [] } }, items);
  assert.deepEqual(terms.topics, ['Governance', 'Youth', 'Local giving']);
  assert.deepEqual(terms.types, ['course', 'article']);
});

test('sources say which ones can go in a public toolbox, and library documents only for the board', () => {
  const docs = CLIENT_ORGS.find((o) => o.id === 'org-kestrel').docs();
  const pub = R.sourcesOf(docs, today);
  assert.ok(pub.some((s) => s.key === 'article:blog-vital' && s.public));
  assert.ok(pub.some((s) => s.key === 'article:blog-draft' && !s.public && s.why));
  assert.ok(!pub.some((s) => s.kind === 'library'));
  assert.ok(R.sourcesOf(docs, today, { board: true }).some((s) => s.kind === 'library' && !s.public));
});

test('visitors get published public toolboxes only, and only cards whose source is public', () => {
  const docs = seeded('org-kestrel');
  const board = Object.values(docs.resources.toolboxes).find((t) => t.visibility === 'board');
  assert.ok(board, 'Kestrel has a board-only toolbox');
  // A draft toolbox, a draft card, and a card pointing at a draft article.
  docs.resources.toolboxes.tb_draft = { ...docs.resources.toolboxes['tb-kestrel-giving'], id: 'tb_draft', slug: 'draft', status: 'draft' };
  docs.resources.items.rs_draft = { ...docs.resources.items['rs-kestrel-giving-0'], id: 'rs_draft', status: 'draft' };
  docs.resources.items.rs_hidden = { ...docs.resources.items['rs-kestrel-giving-0'], id: 'rs_hidden', ref: { kind: 'article', id: 'blog-draft' } };
  docs.resources.items.rs_http = { ...docs.resources.items['rs-kestrel-giving-0'], id: 'rs_http', ref: { kind: 'link', url: 'http://plain.example' } };
  const out = publicDocs(docs, today).resources;
  assert.deepEqual(Object.keys(out.toolboxes), ['tb-kestrel-giving']);
  for (const r of Object.values(out.items)) {
    assert.equal(r.toolboxId, 'tb-kestrel-giving');
    assert.equal(r.status, 'published');
    assert.notEqual(r.ref.kind, 'library');
  }
  for (const id of ['rs_draft', 'rs_hidden', 'rs_http']) assert.ok(!out.items[id], id);
});

test('nothing goes out when Web is off', () => {
  const docs = seeded('org-kestrel');
  docs.org = { ...docs.org, plugins: { ...docs.org.plugins, pages: false } };
  assert.equal(publicDocs(docs, today).resources, undefined);
});

test('Halcyon gets three public toolboxes and a board portal for the fourth', () => {
  const docs = seeded('org-halcyon');
  assert.equal(docs.org.sites['site-board'].visibility, 'private');
  const all = Object.values(docs.resources.toolboxes);
  assert.equal(all.length, 4);
  assert.equal(all.filter((t) => t.visibility === 'board').length, 1);
  assert.equal(Object.keys(publicDocs(docs, today).resources.toolboxes).length, 3);
  assert.ok(Object.values(docs.resources.toolboxes).every((t) => t.summary.startsWith('Example')));
});

test('the top-ups are there, and leave an org with toolboxes alone', () => {
  assert.ok(CLIENT_TOPUPS.some((t) => t.id === 'web-resources-kestrel'));
  assert.ok(CLIENT_TOPUPS.some((t) => t.id === 'web-resources-halcyon'));
  const docs = seeded('org-kestrel');
  assert.deepEqual(resourcesFor('org-kestrel', (n) => docs[n] ?? null), {});
});

test('a card links to its source on the site it lives on', () => {
  const docs = seeded('org-kestrel');
  const link = (p) => `?${new URLSearchParams({ site: 'site-main', ...p })}`;
  const href = (id) => R.hrefOf(docs.resources.items[id], docs, link);
  const vital = Object.values(docs.resources.items).find((r) => r.ref.kind === 'page' && r.ref.id === 'pg-vital');
  assert.equal(R.hrefOf(vital, docs, link), `?site=${docs.pages.pages['pg-vital'].siteId}&page=${docs.pages.pages['pg-vital'].slug}`);
  const course = Object.values(docs.resources.items).find((r) => r.ref.kind === 'lyceum');
  assert.match(href(course.id), /^\/courseware\.html\?id=lyc_ex_/);
});
