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

/* ---------------------------------------------------------------- stage 2: toolbox parts and looks */
import { partsFor } from '../src/platform/clients/resources.js';

test('toolbox parts migrate to known values, and a card only keeps a section its toolbox has', () => {
  const d = R.migrateResources({
    toolboxes: { a: { title: 'Box', arrange: 'weird', sections: [{ id: 's1', title: 'One', view: 'spiral', accent: 99 }, { title: 'no id' }], onePager: { forWho: 'Boards', other: 'x' }, manifest: { version: 0 }, look: { template: 'x', accent: 3, cards: { ratio: '9/1', summary: false } } } },
    items: { r1: { toolboxId: 'a', sectionId: 's1' }, r2: { toolboxId: 'a', sectionId: 'gone' } },
  });
  const tb = d.toolboxes.a;
  assert.equal(tb.arrange, 'all');
  assert.deepEqual(tb.sections, [{ id: 's1', title: 'One', intro: '', view: 'grid', accent: null }]);
  assert.deepEqual(Object.keys(tb.onePager), R.ONE_PAGER.map((f) => f.id));
  assert.equal(tb.onePager.forWho, 'Boards');
  assert.equal(tb.manifest.version, 1);
  assert.equal(tb.look.template, 'gallery');
  assert.equal(tb.look.accent, 3);
  assert.equal(tb.look.cards.ratio, '16/9');
  assert.equal(tb.look.cards.summary, false);
  assert.equal(d.items.r1.sectionId, 's1');
  assert.equal(d.items.r2.sectionId, null);
});

test('a look only takes pictures from safe places', () => {
  const L = R.migrateLook({ masthead: { image: 'javascript:alert(1)' }, culture: { artwork: 'data:image/png;base64,AAAA' } });
  assert.equal(L.masthead.image, null);
  assert.equal(L.culture.artwork, 'data:image/png;base64,AAAA');
  assert.ok(R.lookChecks(L).some((x) => /artwork needs words/.test(x)));
  assert.ok(R.lookChecks(L).some((x) => /whose artwork/.test(x)));
  assert.deepEqual(R.lookChecks(R.blankLook()), []);
});

test('a pale accent gets a deeper shade for words, so text always reads at 4.5:1', () => {
  for (let i = 0; i < R.ACCENTS.length; i++) {
    const a = R.accentOf({ accent: i });
    assert.ok(R.contrast(a.text, '#ffffff') >= 4.5, `${R.ACCENTS[i]} → ${a.text}`);
    assert.ok(R.contrast(a.hex, a.ink) >= 3, `ink on ${R.ACCENTS[i]}`);
  }
  assert.equal(R.accentOf({ accent: null }), null);
  assert.equal(Math.round(R.contrast('#000000', '#ffffff')), 21);
});

test('sections hold their cards, and cards in none come last as More', () => {
  const d = R.migrateResources({ toolboxes: { a: { sections: [{ id: 's1', title: 'One' }] } }, items: { r1: { toolboxId: 'a', sectionId: 's1', title: 'A' }, r2: { toolboxId: 'a', title: 'B' } } });
  const out = R.sectionsOf(d.toolboxes.a, R.itemsOf(d, 'a'));
  assert.deepEqual(out.map((x) => [x.title, x.items.map((r) => r.id)]), [['One', ['r1']], ['More', ['r2']]]);
});

test('a new version adds to the history with its note and count', () => {
  const tb = R.migrateResources({ toolboxes: { a: {} } }).toolboxes.a;
  const one = R.newVersion(tb, 'First cards', 4, '2026-11-01T00:00:00Z');
  assert.equal(one.manifest.version, 1, 'the first recorded version is 1');
  const two = R.newVersion({ ...tb, ...one }, 'More', 6, '2026-11-30T00:00:00Z');
  assert.equal(two.manifest.version, 2);
  assert.deepEqual(two.manifest.versions.map((v) => [v.version, v.note, v.count]), [[1, 'First cards', 4], [2, 'More', 6]]);
});

test('the manifest lists published cards with type, licence, source and address, and the box version', () => {
  const docs = seeded('org-kestrel');
  const tb = docs.resources.toolboxes['tb-kestrel-giving'];
  docs.resources.items.rs_draft = { ...docs.resources.items['rs-kestrel-giving-0'], id: 'rs_draft', status: 'draft' };
  const m = R.manifestOf(docs.resources, tb, { org: docs.org, url: 'https://kestrel.example/r', href: (r) => `https://kestrel.example/${r.id}` });
  assert.equal(m.schema, 'dashi.toolbox.manifest/1');
  assert.equal(m.toolbox.version, 2);
  assert.equal(m.toolbox.date, '2026-11-30');
  assert.equal(m.publisher.name, docs.org.name);
  assert.ok(!m.items.some((x) => x.id === 'rs_draft'));
  assert.ok(m.items.every((x) => x.licence && x.typeLabel && x.source && x.url.startsWith('https://')));
  assert.deepEqual(m.sections.map((x) => x.title), ['Learn together', 'Know the bay', 'Stories from the bay']);
  assert.equal(JSON.parse(JSON.stringify(m)).items.length, m.items.length, 'plain JSON');
});

test('the parts top-up fills Example toolboxes once, and leaves a toolbox someone has arranged alone', () => {
  const docs = CLIENT_ORGS.find((o) => o.id === 'org-halcyon').docs();
  const base = resourcesFor('org-halcyon', (n) => docs[n] ?? null).resources;
  // As a platform seeded before stage 2: strip the parts.
  const old = structuredClone(base);
  for (const tb of Object.values(old.toolboxes)) { tb.arrange = 'all'; tb.sections = []; tb.onePager = {}; }
  old.toolboxes['tb-halcyon-data'].onePager = { forWho: 'Our own words' };
  const out = partsFor((n) => (n === 'resources' ? old : null)).resources;
  assert.equal(out.toolboxes['tb-halcyon-classroom'].arrange, 'thread');
  assert.equal(out.toolboxes['tb-halcyon-sea'].sections.length, 2);
  assert.equal(out.toolboxes['tb-halcyon-data'].onePager.forWho, 'Our own words');
  assert.deepEqual(partsFor((n) => (n === 'resources' ? out : null)), {});
  assert.ok(CLIENT_TOPUPS.some((t) => t.id === 'web-resources-parts-halcyon'));
});

test('visitors get the parts and the look with the toolbox', () => {
  const pub = publicDocs(seeded('org-halcyon'), today).resources;
  const tb = pub.toolboxes['tb-halcyon-sea'];
  assert.equal(tb.arrange, 'sections');
  assert.equal(tb.look.template, 'shelf');
  assert.ok(Object.values(pub.items).some((r) => r.sectionId === 'sec-listen'));
});
