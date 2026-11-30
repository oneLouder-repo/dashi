/**
 * Resources (Web, before beta): what an org gives away, as cards people can
 * search, filter, open and share. Resources live in themed toolboxes: most
 * orgs have one, larger orgs four to six. A resource is a card that POINTS
 * to the thing in its own plugin (an article, a public dashboard, an
 * episode, an open course on the Lyceum, a link), never a copy, so it stays
 * up to date and each plugin keeps its own editor.
 *
 * { id: 'resources', version, toolboxes: { [id]: Toolbox }, items: { [id]: Resource } }
 *
 * Toolbox  { id, title, slug, summary, siteId, visibility: 'public' | 'board', status: 'draft' | 'published',
 *            cover, featured, order, terms: { topics: [], audiences: [] }, createdAt, updatedAt }
 *   'board' toolboxes show only on a members portal (siteId is that portal), behind sign-in.
 * Resource { id, toolboxId, ref: { kind, id?, url? }, type, title, summary, cover, topics: [], audiences: [],
 *            level, licence, language, status, featured, order, addedAt }
 *   ref.kind: page | article | dashboard | calculator | story | episode | show | place | plan | lyceum | link | library
 *
 * A resource is public only when it is published, its toolbox is published, public and on a public
 * site, AND its source is public in its own plugin (server/public.js checks that last part against the
 * public documents it hands out). Unpublish the source and the card hides itself.
 */

/** What a card says it is. Each source kind has a default type; editors can change it. */
export const RESOURCE_TYPES = [
  { id: 'course', label: 'Open course', button: 'Start the course', icon: 'graduation', tone: '#3d6b8f' },
  { id: 'learning', label: 'Free learning', button: 'Start learning', icon: 'books', tone: '#2f8a7a' },
  { id: 'article', label: 'Article', button: 'Read', icon: 'news', tone: '#b23a5b' },
  { id: 'tool', label: 'Tool', button: 'Use the tool', icon: 'gift', tone: '#c0702a' },
  { id: 'download', label: 'Download', button: 'Download', icon: 'file', tone: '#55707a' },
  { id: 'listen', label: 'Listen', button: 'Play', icon: 'mic', tone: '#8a5bb8' },
  { id: 'map', label: 'Map', button: 'Open the map', icon: 'pin', tone: '#3f8a52' },
  { id: 'link', label: 'Link', button: 'Open', icon: 'link', tone: '#2d6e8e' },
];
export const typeById = Object.fromEntries(RESOURCE_TYPES.map((t) => [t.id, t]));

/** Where each source comes from, and the type its card starts as. */
export const SOURCE_KINDS = {
  page: { label: 'Page', plugin: 'pages', type: 'article' },
  article: { label: 'News article', plugin: 'pages', type: 'article' },
  dashboard: { label: 'Dashboard', plugin: 'palette', type: 'tool' },
  calculator: { label: 'Impact calculator', plugin: 'palette', type: 'tool' },
  story: { label: 'Data story', plugin: 'palette', type: 'tool' },
  episode: { label: 'Episode', plugin: 'podcasts', type: 'listen' },
  show: { label: 'Series', plugin: 'podcasts', type: 'listen' },
  place: { label: 'Place', plugin: 'place', type: 'map' },
  plan: { label: 'Plan document', plugin: 'strategy', type: 'download' },
  lyceum: { label: 'Open course (Lyceum)', plugin: 'teach', type: 'course' },
  library: { label: 'Library document', plugin: 'library', type: 'download' },
  link: { label: 'Link', plugin: null, type: 'link' },
};

/**
 * The shared Dashi taxonomy: topic and audience terms every toolbox can pick from, with room for the
 * org's own (a toolbox's terms add to these). Levels are fixed.
 */
export const TAXONOMY = {
  topics: ['Governance', 'Fundraising', 'Data and evaluation', 'AI', 'Learning', 'Community', 'Environment', 'Health', 'Equity', 'Communications', 'Planning', 'Youth'],
  audiences: ['Boards', 'Staff', 'Volunteers', 'Educators', 'Young people', 'Funders', 'Community members', 'Partners'],
  levels: [{ id: 'intro', label: 'Getting started' }, { id: 'practising', label: 'Practising' }, { id: 'advanced', label: 'Going deeper' }],
};
export const levelLabel = (id) => TAXONOMY.levels.find((l) => l.id === id)?.label ?? '';

export const LICENCES = ['CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-NC 4.0', 'CC0', 'All rights reserved'];

/**
 * Toolbox parts (stage 2). How a toolbox is arranged: all its cards together, in sections side by
 * side, or as one thread (a numbered path to follow, step by step).
 */
export const ARRANGE = ['all', 'sections', 'thread'];
/** How one section shows its cards. */
export const SECTION_VIEWS = [
  { id: 'grid', label: 'Grid' }, { id: 'list', label: 'List' }, { id: 'carousel', label: 'A row to scroll' }, { id: 'path', label: 'Numbered path' },
];
/** The one-pager: a short overview, the toolbox's front page and its printable sheet. */
export const ONE_PAGER = [
  { id: 'forWho', label: 'Who it’s for' }, { id: 'helpsWith', label: 'What it helps with' }, { id: 'howTo', label: 'How to use it' }, { id: 'madeBy', label: 'Who made it' },
];

/** The 12-hue wheel (as src/ui/wheel.js), for a toolbox's own accent. */
export const ACCENTS = ['#f7c744', '#f4a93b', '#ef7f2d', '#e35a2c', '#c8432f', '#ef8a7e', '#c77deb', '#7b2fe8', '#2c4fa3', '#3e8fa6', '#4da65c', '#b2dfc4'];
const wheelOrNull = (x) => (Number.isInteger(x) && x >= 0 && x < ACCENTS.length ? x : null);

/** Toolbox templates, made for toolboxes. "site" follows the site's own look. */
export const TOOLBOX_TEMPLATES = [
  { id: 'gallery', label: 'Gallery', blurb: 'Even rows of cards' },
  { id: 'magazine', label: 'Magazine', blurb: 'The first card large, then the rest' },
  { id: 'shelf', label: 'Shelf', blurb: 'Each section a row you scroll' },
  { id: 'path', label: 'Path', blurb: 'A numbered list, one step after another' },
];
export const LOOK_CHOICES = {
  type: [{ id: 'site', label: 'Follow the site' }, { id: 'sans', label: 'Clean sans' }, { id: 'serif', label: 'Warm serif' }, { id: 'rounded', label: 'Friendly' }, { id: 'grotesk', label: 'Bold grotesk' }],
  scale: [{ id: 's', label: 'Smaller' }, { id: 'm', label: 'Usual' }, { id: 'l', label: 'Larger' }],
  tracking: [{ id: 'tight', label: 'Tight' }, { id: 'normal', label: 'Usual' }, { id: 'wide', label: 'Open' }],
  masthead: [{ id: 'site', label: 'The site’s banner' }, { id: 'cover', label: 'The toolbox’s cover' }, { id: 'pattern', label: 'A pattern in the accent' }, { id: 'plain', label: 'Plain, words only' }],
  shape: [{ id: 'rounded', label: 'Rounded' }, { id: 'soft', label: 'Very round' }, { id: 'square', label: 'Square' }],
  ratio: [{ id: '16/9', label: 'Wide' }, { id: '4/3', label: 'Classic' }, { id: '1/1', label: 'Square' }, { id: 'none', label: 'No cover' }],
  density: [{ id: 'roomy', label: 'Roomy' }, { id: 'cosy', label: 'Usual' }, { id: 'compact', label: 'Compact' }],
  chips: [{ id: 'type', label: 'Each type its own colour' }, { id: 'accent', label: 'All in the accent' }],
  paper: [{ id: 'letter', label: 'US Letter' }, { id: 'a4', label: 'A4' }],
};
const pickOf = (k, v, dflt) => (LOOK_CHOICES[k].some((c) => c.id === v) ? v : dflt);
const str = (v, n = 600) => String(v ?? '').slice(0, n);
const img = (v) => (typeof v === 'string' && /^(data:image\/|https:\/\/|\/)/.test(v) ? v : null);

/** A toolbox's look: everything optional, and each choice starts from the site's own look. */
export function migrateLook(l = {}) {
  const x = l ?? {};
  const m = x.masthead ?? {}, c = x.cards ?? {}, cu = x.culture ?? {}, pr = x.print ?? {};
  const bool = (v, dflt) => (typeof v === 'boolean' ? v : dflt);
  return {
    template: TOOLBOX_TEMPLATES.some((t) => t.id === x.template) ? x.template : 'gallery',
    accent: wheelOrNull(x.accent),
    type: pickOf('type', x.type, 'site'), scale: pickOf('scale', x.scale, 'm'), tracking: pickOf('tracking', x.tracking, 'normal'),
    masthead: { kind: pickOf('masthead', m.kind, 'site'), image: img(m.image), alt: str(m.alt, 200), words: str(m.words, 240) },
    cards: { shape: pickOf('shape', c.shape, 'rounded'), ratio: pickOf('ratio', c.ratio, '16/9'), density: pickOf('density', c.density, 'cosy'),
      summary: bool(c.summary, true), level: bool(c.level, true), button: bool(c.button, true), chips: pickOf('chips', c.chips, 'type') },
    culture: { welcome: str(cu.welcome, 400), acknowledgement: str(cu.acknowledgement, 800), languages: str(cu.languages, 120),
      artwork: img(cu.artwork), artworkAlt: str(cu.artworkAlt, 200), artworkCredit: str(cu.artworkCredit, 200), dividers: bool(cu.dividers, false) },
    print: { paper: pickOf('paper', pr.paper, 'letter'), qr: bool(pr.qr, true), cover: bool(pr.cover, true) },
  };
}
export const blankLook = () => migrateLook({});

/** The manifest's own version: 1 to start; a new version, with a note, when the box changes. */
function migrateManifest(m = {}) {
  const versions = (Array.isArray(m?.versions) ? m.versions : []).filter((v) => Number.isInteger(v?.version) && v.version > 0)
    .map((v) => ({ version: v.version, at: String(v.at ?? ''), note: str(v.note, 280), count: Number.isInteger(v.count) ? v.count : 0 }))
    .sort((a, b) => a.version - b.version);
  const version = Math.max(1, Number.isInteger(m?.version) ? m.version : 1, ...versions.map((v) => v.version));
  return { version, versions };
}

/** A new manifest version for a toolbox: the patch to apply.   newVersion(tb, 'Two new courses', 12) */
export function newVersion(tb, note, count, at = new Date().toISOString()) {
  const m = migrateManifest(tb.manifest);
  const version = (m.versions.length ? m.version + 1 : m.version);
  return { manifest: { version, versions: [...m.versions, { version, at, note: str(note, 280), count }] } };
}

/** WCAG contrast between two colours, 1 to 21. */
export function contrast(a, b) {
  const lum = (hex) => {
    const n = parseInt(String(hex).replace('#', ''), 16);
    const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const darken = (hex, t) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - t)));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
/**
 * A toolbox's accent, and the shade of it that reads as text on white (4.5:1 at least), so a pale
 * pick still passes.   accentOf(look) → { hex, text, ink, ratio, darkened } | null
 */
export function accentOf(look) {
  const i = wheelOrNull(look?.accent);
  if (i == null) return null;
  const hex = ACCENTS[i];
  let text = hex, t = 0;
  while (contrast(text, '#ffffff') < 4.5 && t < 0.9) { t += 0.05; text = darken(hex, t); }
  const ink = contrast(hex, '#ffffff') >= 4.5 ? '#ffffff' : '#16181d';
  return { hex, text, ink, ratio: Math.round(contrast(hex, '#ffffff') * 10) / 10, darkened: text !== hex };
}

/** What the designer still asks for before the look is fair to everyone: alt text, readable colour. */
export function lookChecks(look) {
  const out = [];
  if (look.masthead.image && !look.masthead.alt.trim()) out.push('The cover picture needs words for people who can’t see it.');
  if (look.culture.artwork && !look.culture.artworkAlt.trim()) out.push('The artwork needs words for people who can’t see it.');
  if (look.culture.artwork && !look.culture.artworkCredit.trim()) out.push('Say whose artwork it is, so the credit shows.');
  return out;
}

/** A toolbox's sections, each with its cards, and the cards in none (shown last, as "More").   sectionsOf(tb, items) */
export function sectionsOf(tb, items) {
  const known = new Set(tb.sections.map((x) => x.id));
  const out = tb.sections.map((x) => ({ ...x, items: items.filter((r) => r.sectionId === x.id) }));
  const rest = items.filter((r) => !r.sectionId || !known.has(r.sectionId));
  if (rest.length) out.push({ id: '', title: tb.sections.length ? 'More' : '', intro: '', view: 'grid', accent: null, items: rest });
  return out;
}

/**
 * The manifest: every resource in the box, with its type, version, licence and where it comes
 * from, plus the box's own version and date, as plain JSON another org or an LMS can pick up.
 * `href(item)` gives a card's address and `url` the toolbox's.
 *   manifestOf(doc, tb, { org, url, href })
 */
/** @param {any} doc @param {any} tb @param {{ org?: any, url?: string, href?: (r: any) => (string | null) }} [opts] */
export function manifestOf(doc, tb, { org = null, url = '', href = () => null } = {}) {
  const items = itemsOf(doc, tb.id, { published: true });
  const m = migrateManifest(tb.manifest);
  const last = m.versions[m.versions.length - 1];
  const entry = (r) => ({
    id: r.id, title: r.title, summary: r.summary, type: r.type, typeLabel: typeById[r.type]?.label ?? r.type, level: r.level || null,
    licence: r.licence, language: r.language, topics: r.topics, audiences: r.audiences,
    source: SOURCE_KINDS[r.ref.kind]?.label ?? 'Link', url: href(r), section: tb.sections.find((x) => x.id === r.sectionId)?.title ?? null,
  });
  return {
    schema: 'dashi.toolbox.manifest/1',
    toolbox: { title: tb.title, slug: tb.slug, summary: tb.summary, url, version: m.version, date: (last?.at || tb.updatedAt || tb.createdAt || '').slice(0, 10), arrange: tb.arrange, languages: tb.look?.culture?.languages || null },
    publisher: { name: org?.name ?? '' },
    onePager: tb.onePager,
    sections: tb.arrange === 'sections' ? tb.sections.map((x) => ({ title: x.title, intro: x.intro, items: items.filter((r) => r.sectionId === x.id).map((r) => r.id) })) : [],
    items: items.map(entry),
    versions: m.versions,
  };
}

export const blankResources = () => ({ id: 'resources', version: 1, toolboxes: {}, items: {} });

const slugify = (s = '') => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-') || 'toolbox';
/** A slug no other toolbox uses. */
export function toolboxSlug(doc, title, exceptId = null) {
  const base = slugify(title);
  const taken = new Set(Object.values(doc.toolboxes).filter((t) => t.id !== exceptId).map((t) => t.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);

/** Fill in anything missing. */
export function migrateResources(doc) {
  const d = { ...blankResources(), ...(doc ?? {}) };
  d.toolboxes = { ...(d.toolboxes ?? {}) };
  d.items = { ...(d.items ?? {}) };
  let i = 0;
  for (const [id, t] of Object.entries(d.toolboxes)) {
    d.toolboxes[id] = {
      title: 'Toolbox', summary: '', siteId: null, cover: null, featured: false, order: i++, createdAt: null, updatedAt: null,
      ...t, id,
      slug: t.slug || slugify(t.title),
      visibility: t.visibility === 'board' ? 'board' : 'public',
      status: t.status === 'published' ? 'published' : 'draft',
      terms: { topics: list(t.terms?.topics), audiences: list(t.terms?.audiences) },
      arrange: ARRANGE.includes(t.arrange) ? t.arrange : 'all',
      sections: (Array.isArray(t.sections) ? t.sections : []).filter((x) => x && typeof x.id === 'string').map((x) => ({
        id: x.id, title: String(x.title || 'Section'), intro: String(x.intro ?? ''), view: SECTION_VIEWS.some((v) => v.id === x.view) ? x.view : 'grid', accent: wheelOrNull(x.accent),
      })),
      onePager: Object.fromEntries(ONE_PAGER.map((f) => [f.id, String(t.onePager?.[f.id] ?? '')])),
      manifest: migrateManifest(t.manifest),
      look: migrateLook(t.look),
    };
  }
  for (const [id, r] of Object.entries(d.items)) {
    const kind = SOURCE_KINDS[r.ref?.kind] ? r.ref.kind : 'link';
    d.items[id] = {
      summary: '', cover: null, level: '', licence: 'CC BY 4.0', language: 'en', featured: false, order: 0, addedAt: null,
      ...r, id,
      ref: { ...(r.ref ?? {}), kind },
      type: typeById[r.type] ? r.type : SOURCE_KINDS[kind].type,
      title: r.title || 'Untitled',
      status: r.status === 'published' ? 'published' : 'draft',
      topics: list(r.topics), audiences: list(r.audiences),
      sectionId: typeof r.sectionId === 'string' && d.toolboxes[r.toolboxId]?.sections.some((x) => x.id === r.sectionId) ? r.sectionId : null,
    };
  }
  return d;
}

/** A toolbox's resources, in order (featured first). */
export function itemsOf(doc, toolboxId, { published = false } = {}) {
  return Object.values(doc.items).filter((r) => r.toolboxId === toolboxId && (!published || r.status === 'published'))
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order || a.title.localeCompare(b.title));
}

/** The toolboxes a site shows, in order: published ones, public on a public site or board-only on a portal. */
export function toolboxesOn(doc, siteId, { drafts = false } = {}) {
  return Object.values(doc.toolboxes).filter((t) => t.siteId === siteId && (drafts || t.status === 'published'))
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order || a.title.localeCompare(b.title));
}

/** Every term a toolbox's filters offer: the shared taxonomy's terms that its cards use, then its own. */
export function termsOf(toolbox, items) {
  const used = (k) => new Set(items.flatMap((r) => r[k]));
  const of = (k) => {
    const u = used(k);
    return [...new Set([...TAXONOMY[k].filter((x) => u.has(x)), ...(toolbox?.terms?.[k] ?? []), ...[...u].filter((x) => !TAXONOMY[k].includes(x))])];
  };
  return { topics: of('topics'), audiences: of('audiences'), types: RESOURCE_TYPES.filter((t) => items.some((r) => r.type === t.id)).map((t) => t.id), levels: TAXONOMY.levels.filter((l) => items.some((r) => r.level === l.id)).map((l) => l.id) };
}

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
/**
 * Search and filter cards. Every word of `q` must start a word in the title, summary, topics or
 * audiences; each filter, when set, must match.   filterItems(items, { q: 'board budget', type: 'tool', topic: 'Governance' })
 */
export function filterItems(items, { q = '', type = '', topic = '', audience = '', level = '' } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return items.filter((r) => {
    if (type && r.type !== type) return false;
    if (topic && !r.topics.includes(topic)) return false;
    if (audience && !r.audiences.includes(audience)) return false;
    if (level && r.level !== level) return false;
    if (!words.length) return true;
    const hay = ` ${fold([r.title, r.summary, ...r.topics, ...r.audiences, typeById[r.type]?.label].join(' ')).replace(/[^\p{L}\p{N}]+/gu, ' ')}`;
    return words.every((w) => hay.includes(` ${w}`));
  });
}

const coverUrl = (c) => (typeof c === 'string' ? c : c?.url ?? c?.src ?? null);
const live = (p, today) => p.status === 'published' && (p.publishedAt ?? '') <= today;

/**
 * Everything in the org's documents a card could point to, for the picker. `board` adds what only a
 * members portal may show (library documents, dashboards on a private site). Each:
 * { key, ref, kind, title, summary, cover, siteId, public, why }  (why: what it needs before it can be public)
 *   sourcesOf({ org, pages, dashboards, podcasts, place, plandocs, library, lyceum: [carts] }, '2026-11-30')
 */
export function sourcesOf(docs, today, { board = false } = {}) {
  const sites = docs.org?.sites ?? {};
  const isPublicSite = (id) => !!sites[id] && sites[id].visibility !== 'private';
  const out = [];
  const add = (kind, id, title, summary, extra = {}) => out.push({ key: `${kind}:${id}`, ref: { kind, id }, kind, title: title || 'Untitled', summary: summary ?? '', cover: null, siteId: null, public: true, why: '', ...extra });
  for (const p of Object.values(docs.pages?.pages ?? {})) {
    const ok = live(p, today) && isPublicSite(p.siteId);
    add(p.kind === 'article' ? 'article' : 'page', p.id, p.title, p.summary, { cover: coverUrl(p.cover), siteId: p.siteId, public: ok, why: ok ? '' : p.status !== 'published' ? 'Still a draft in Web' : 'Not on a public site yet' });
  }
  for (const [coll, kind] of [['dashboards', 'dashboard'], ['calculators', 'calculator'], ['stories', 'story']]) {
    for (const x of Object.values(docs.dashboards?.[coll] ?? {})) {
      const ok = x.visibility === 'public' && isPublicSite(x.siteId);
      add(kind, x.id, x.title, x.description ?? x.intro ?? x.summary, { siteId: x.siteId, public: ok, why: ok ? '' : 'Private in the Workbench' });
    }
  }
  const pods = docs.podcasts;
  const station = pods?.station?.siteId;
  for (const e of Object.values(pods?.episodes ?? {})) {
    const ok = isPublicSite(station) && e.status === 'published' && (e.publishedAt ?? '') <= today;
    add('episode', e.id, e.title, e.description, { siteId: station, public: ok, why: ok ? '' : !isPublicSite(station) ? 'The station isn’t on a public site' : 'Not out yet in Listen' });
  }
  for (const s of Object.values(pods?.podcasts ?? {})) add('show', s.id, s.title, s.description, { siteId: station, public: isPublicSite(station), why: isPublicSite(station) ? '' : 'The station isn’t on a public site' });
  for (const pl of Object.values(docs.place?.places ?? {})) {
    const ok = !pl.held && Object.keys(sites).some(isPublicSite);
    add('place', pl.id, pl.name, pl.note ?? pl.about ?? '', { siteId: Object.keys(sites).find(isPublicSite) ?? null, public: ok, why: ok ? '' : 'Held back on the Place map' });
  }
  for (const pd of Object.values(docs.plandocs?.docs ?? {})) {
    const ok = pd.status === 'published' && !!(pd.release?.snapshot ?? pd.snapshot) && isPublicSite(pd.siteId);
    const snap = pd.release?.snapshot ?? pd.snapshot;
    add('plan', pd.id, snap?.plan?.title ?? pd.title ?? 'Plan document', '', { siteId: pd.siteId, public: ok, why: ok ? '' : 'Not published in the Plan designer' });
  }
  for (const c of docs.lyceum ?? []) {
    const ok = c.status !== 'withdrawn';
    add('lyceum', c.id, c.title, c.summary, { public: ok, why: ok ? '' : 'Withdrawn from the Lyceum', badge: !!c.badge });
  }
  if (board) {
    for (const it of Object.values(docs.library?.items ?? {})) {
      add('library', it.id, it.meta?.title, it.meta?.abstract ?? it.note ?? '', { public: false, why: 'Library documents show on members portals only' });
    }
  }
  return out;
}

/**
 * The address a card opens, from a public site. `link(params)` makes a link on the site being read;
 * sources on another site get that site's address.   hrefOf(item, docs, link)
 */
export function hrefOf(item, docs, link) {
  const { kind, id, url } = item.ref;
  const on = (siteId, params) => (siteId ? `?${new URLSearchParams({ site: siteId, ...params })}` : link(params));
  if (kind === 'link') return url || null;
  if (kind === 'lyceum') return `/courseware.html?id=${encodeURIComponent(id)}`;
  if (kind === 'page' || kind === 'article') { const p = docs.pages?.pages?.[id]; return p ? on(p.siteId, { page: p.slug }) : null; }
  if (kind === 'story') { const s = docs.dashboards?.stories?.[id]; return s ? on(s.siteId, { story: id }) : null; }
  if (kind === 'dashboard' || kind === 'calculator') {
    const x = docs.dashboards?.[kind === 'dashboard' ? 'dashboards' : 'calculators']?.[id];
    return x ? `${on(x.siteId, {})}#${encodeURIComponent(id)}` : null;
  }
  if (kind === 'episode') return docs.podcasts?.episodes?.[id] ? on(docs.podcasts.station?.siteId, { episode: id }) : null;
  if (kind === 'show') return docs.podcasts?.podcasts?.[id] ? on(docs.podcasts.station?.siteId, { show: id }) : null;
  if (kind === 'place') return docs.place?.places?.[id] ? link({ place: id }) : null;
  if (kind === 'plan') { const pd = docs.plandocs?.docs?.[id]; return pd ? on(pd.siteId, { plan: id }) : null; }
  if (kind === 'library') return link({ doc: id });
  return null;
}

/** A new card for a source, its fields filled from the source. */
export function itemFromSource(src, toolboxId, { order = 0, now = new Date().toISOString() } = {}) {
  return {
    toolboxId, ref: { ...src.ref }, type: SOURCE_KINDS[src.kind]?.type ?? 'link', title: src.title, summary: String(src.summary ?? '').slice(0, 280),
    cover: src.cover ?? null, topics: [], audiences: [], level: '', licence: 'CC BY 4.0', language: 'en',
    status: src.public ? 'published' : 'draft', featured: false, order, addedAt: now,
  };
}

/**
 * The public part of the resources document, for visitors: published toolboxes that are public and on
 * a public site, and their published cards whose source is public. `isPublic(ref)` answers for the
 * source (server/public.js passes a check against the public documents it hands out).
 */
export function publicResources(doc, { publicSite, isPublic }) {
  const d = migrateResources(doc);
  const toolboxes = Object.fromEntries(Object.entries(d.toolboxes).filter(([, t]) => t.status === 'published' && t.visibility === 'public' && publicSite(t.siteId)));
  const items = Object.fromEntries(Object.entries(d.items).filter(([, r]) => toolboxes[r.toolboxId] && r.status === 'published' && r.ref.kind !== 'library' && isPublic(r.ref)));
  return { id: 'resources', version: d.version, toolboxes, items };
}
