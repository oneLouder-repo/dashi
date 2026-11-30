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
