import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/platform/resources.js';
import { resourcesFor, packsFor } from '../src/platform/clients/resources.js';
import { CLIENT_ORGS, CLIENT_TOPUPS } from '../src/platform/clients/index.js';
import { publicDocs } from '../server/public.js';
import { previewOf, withPreview, coverOf } from '../server/sharePage.js';
import { textFor } from '../src/platform/social.js';

// Web Resources, stage 3: sharing, link previews, embeds and social packs.
const today = '2026-11-30';
const kestrel = () => {
  const docs = CLIENT_ORGS.find((o) => o.id === 'org-kestrel').docs();
  const read = (n) => docs[n] ?? null;
  const resources = resourcesFor('org-kestrel', read).resources;
  const withPacks = packsFor((n) => (n === 'resources' ? resources : read(n))).resources;
  return { ...docs, resources: withPacks };
};

test('a pack keeps to known networks, https links, clean hashtags and safe pictures', () => {
  const p = R.migratePack({ posts: { bluesky: 'Hi', myspace: 'no' }, link: 'http://x.org', hashtags: ['#Give Local', '', '##Bay'], cover: 'javascript:alert(1)' });
  assert.deepEqual(Object.keys(p.posts), R.PACK_NETWORKS.map((n) => n.id));
  assert.equal(p.link, '');
  assert.deepEqual(p.hashtags, ['GiveLocal', 'Bay']);
  assert.equal(p.cover, null);
  assert.equal(R.migrateResources({ packs: { a: { title: 'X' } } }).packs.a.id, 'a');
});

test('a post adds its hashtags and link, counts as the networks do, and says when it is too long', () => {
  const pack = R.migratePack({ link: 'https://k.example/give', hashtags: ['Bay'], posts: { bluesky: 'Give 🌊', instagram: 'Give #bay', mastodon: 'x'.repeat(520) } });
  const b = R.packPost(pack, 'bluesky');
  assert.equal(b.text, 'Give 🌊\n\n#Bay\n\nhttps://k.example/give');
  assert.equal(b.count, 6 + 2 + 4 + 2 + 22);
  assert.equal(b.over, 0);
  // Instagram: no link (it wouldn't work), and a hashtag already in the words isn't added twice.
  assert.equal(R.packPost(pack, 'instagram').text, 'Give #bay');
  assert.ok(R.packPost(pack, 'mastodon').over > 0);
  assert.deepEqual(R.packNetworks(pack).map((n) => n.id), ['bluesky', 'mastodon', 'instagram']);
});

test('share links open each network’s own new-post box, and Mastodon takes any way of naming a server', () => {
  const links = Object.fromEntries(R.shareLinks('https://k.example/a?b=1', 'A guide & more').map((l) => [l.id, l.href]));
  assert.ok(links.bluesky.startsWith('https://bsky.app/intent/compose?text=A%20guide%20%26%20more%20https%3A%2F%2Fk.example'));
  assert.equal(links.linkedin, 'https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fk.example%2Fa%3Fb%3D1');
  assert.ok(links.facebook.includes('sharer.php?u=https%3A%2F%2Fk.example'));
  assert.ok(links.email.startsWith('mailto:?subject='));
  assert.equal(R.mastodonServer('https://Mastodon.Social/@me'), 'mastodon.social');
  assert.equal(R.mastodonServer('@me@mstdn.ca'), 'mstdn.ca');
  assert.equal(R.mastodonServer('not a server'), '');
  assert.equal(R.mastodonShare('mstdn.ca', 'hi there'), 'https://mstdn.ca/share?text=hi%20there');
  assert.equal(R.mastodonShare('nope', 'x'), null);
  assert.equal(R.packIntent('instagram', 'x'), null);
});

test('the embed snippet escapes what it holds', () => {
  const s = R.embedSnippet('https://k.example/?a=1&embed=1', 'Tools "for" <you>');
  assert.ok(s.startsWith('<iframe src="https://k.example/?a=1&amp;embed=1"'));
  assert.ok(s.includes('title="Tools &quot;for&quot; &lt;you>"'));
});

test('a pack from a Social post takes its words per network, its hashtags and its picture', () => {
  const post = { id: 'p1', title: 'Fund opens', text: 'The fund opens soon.', perNetwork: { linkedin: { text: 'A longer word for LinkedIn.' } }, media: { kind: 'image', src: 'https://x.example/a.jpg', alt: 'A hall' } };
  const pack = R.packFromPost(post, { hashtags: ['Bay'], signoff: 'Give local' }, textFor);
  assert.equal(pack.title, 'Fund opens');
  assert.equal(pack.posts.bluesky, 'The fund opens soon.');
  assert.equal(pack.posts.linkedin, 'A longer word for LinkedIn.');
  assert.deepEqual(pack.hashtags, ['Bay']);
  assert.equal(pack.cover, 'https://x.example/a.jpg');
  assert.equal(pack.coverAlt, 'A hall');
  assert.equal(pack.fromPost, 'p1');
});

test('Kestrel gets three Example packs in a Share the news section, once', () => {
  const d = kestrel().resources;
  assert.equal(Object.keys(d.packs).length, 3);
  const cards = Object.values(d.items).filter((r) => r.ref.kind === 'pack');
  assert.equal(cards.length, 3);
  assert.ok(cards.every((r) => r.type === 'social' && r.sectionId === 'sec-share'));
  assert.ok(Object.values(d.packs).every((p) => p.intro.startsWith('Example')));
  for (const p of Object.values(d.packs)) for (const n of R.packNetworks(p)) assert.equal(R.packPost(p, n.id).over, 0, `${p.id} on ${n.id} fits`);
  assert.deepEqual(packsFor((n) => (n === 'resources' ? d : null)), {});
  assert.ok(CLIENT_TOPUPS.some((t) => t.id === 'web-resources-packs-kestrel'));
});

test('visitors get only the packs a public card points to', () => {
  const docs = kestrel();
  docs.resources.packs.orphan = R.migratePack({ id: 'orphan', title: 'Not on a card' });
  const pub = publicDocs(docs, today).resources;
  assert.equal(Object.keys(pub.packs).length, 3);
  assert.ok(!pub.packs.orphan);
  // A card whose pack has gone hides itself.
  docs.resources.items['rs-x'] = { ...Object.values(docs.resources.items).find((r) => r.ref.kind === 'pack'), id: 'rs-x', ref: { kind: 'pack', id: 'gone' } };
  assert.ok(!publicDocs(docs, today).resources.items['rs-x']);
});

test('link previews say what the page shows, from public documents only, escaped', () => {
  const docs = kestrel();
  const pub = publicDocs(docs, today);
  const origin = 'https://kestrel.dashiapp.ca';
  const tb = pub.resources.toolboxes['tb-kestrel-giving'];
  const box = previewOf(pub, { site: 'site-main', view: 'resources', toolbox: tb.slug }, origin);
  assert.equal(box.title, `${tb.title} · ${pub.org.name}`);
  assert.equal(box.description, tb.look.masthead.words);
  const card = previewOf(pub, { site: 'site-main', view: 'resources', res: 'rs-pack-kestrel-vital-signs' }, origin);
  assert.ok(card.title.startsWith('Vital Signs 2026'));
  // A board-only card never shows in a preview, even by its id.
  const boardCard = Object.values(docs.resources.items).find((r) => r.toolboxId === 'tb-kestrel-board');
  assert.equal(previewOf(pub, { site: 'site-main', view: 'resources', res: boardCard.id }, origin).title, pub.org.name);
  // A members portal says only its name.
  assert.equal(previewOf(pub, { site: 'site-board' }, origin).description, 'Members only. Sign in to see it.');
  const html = withPreview('<head><title>x</title></head>', { title: 'A "quote" <b>', description: 'd', image: null, siteName: 'S' }, 'https://k/?a=1&b=2');
  assert.ok(html.includes('<title>A &quot;quote&quot; &lt;b&gt;</title>'));
  assert.ok(html.includes('property="og:url" content="https://k/?a=1&amp;b=2"'));
  assert.ok(html.includes('content="summary"'));
});

test('a preview points stored pictures at the cover address, which sends only ordinary public pictures', () => {
  const docs = kestrel();
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  docs.resources.items['rs-pack-kestrel-vital-signs'].cover = png;
  docs.resources.toolboxes['tb-kestrel-board'].cover = png;
  const pub = publicDocs(docs, today);
  const p = previewOf(pub, { view: 'resources', res: 'rs-pack-kestrel-vital-signs' }, 'https://k');
  assert.equal(p.image, 'https://k/og/cover?res=rs-pack-kestrel-vital-signs');
  const c = coverOf(pub, { res: 'rs-pack-kestrel-vital-signs' });
  assert.equal(c.type, 'image/png');
  assert.equal(c.body.length, 8);
  assert.equal(coverOf(pub, { toolbox: 'tb-kestrel-board' }), null);
  docs.resources.items['rs-pack-kestrel-vital-signs'].cover = 'data:image/svg+xml;base64,PHN2Zz4=';
  assert.equal(coverOf(publicDocs(docs, today), { res: 'rs-pack-kestrel-vital-signs' }), null);
});
