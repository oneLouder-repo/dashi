import { coverArt } from '../ui/standIn.js';
import { episodeHref, stationTheme } from './podcasts.js';
import { themeColours } from './themes.js';
import { uid } from '../core/ops.js';
import { linkTo } from '../plugins.js';
import { assetCards as knowledgeCards } from '../mobilize/model.js';
import { photoById, photoThumb } from './photos.js';
import { profileCards } from '../ai/profiles.js';
import { locale, t } from '../i18n/index.js';

/**
 * The Asset manager's document ('assets'): everything an organisation has
 * to work with, seen through an ABCD lens (Asset-Based Community
 * Development, after Kretzmann and McKnight). An asset is a gift, not a
 * gap: people's skills, groups, institutions, places, money and exchange,
 * stories and culture, and the files and maps that hold them.
 *
 *   items        { id: AssetItem }       what the org has added itself
 *   collections  { id: Collection }      folders, which can nest (parentId)
 *   positions    { collectionId|'all': { itemKey: { x, y } } }  where cards sit on the asset map
 *   activity     [ { at, by, what, key } ]  the latest 60 changes, newest first
 *
 * AssetItem {
 *   id, kind: 'file' | 'link' | 'note' | 'story' | 'ref',
 *   title, description, tags: [], collectionIds: [], abcd, sensitivity,
 *   file?: { mediaId, name, size, type },   an upload (chunked, see platform/media.js)
 *   url?,                                   a link
 *   text?,                                  a note (Markdown)
 *   story?: { subtitle, body, images, form }, a story card (alpha 0.3, see platform/stories.js)
 *   ref?: { type, id, mapId? },             something elsewhere in Dashi (see SOURCES)
 *   meta: { creator, date, source, licence, location, language },
 *   related: [itemKey], comments: [{ id, by, at, text }],
 *   pinned, createdAt, createdBy, updatedAt, updatedBy
 * }
 *
 * Things elsewhere in Dashi (maps, actors, people, library items, episodes,
 * Dashi docs) show here live, without being copied: each has a key like
 * `map:<id>` or `actor:<mapId>/<actorId>`. Tagging one, filing it in a
 * collection or writing about it makes a small `ref` item that points at
 * it, so the original stays the one true copy.
 */

/** The six ABCD asset types, plus files that are simply the org's records. */
export const ABCD = [
  { id: 'individual', label: t('assets.assetHub.individuals'), short: t('assets.assetHub.people'), hint: t('assets.assetHub.giftsSkillsAndPassionsOf'), color: '#ef7f2d', icon: 'person' },
  { id: 'association', label: t('assets.assetHub.associations'), short: t('assets.assetHub.groups'), hint: t('assets.assetHub.clubsCirclesNetworksAndInformal'), color: '#4da65c', icon: 'users' },
  { id: 'institution', label: t('assets.assetHub.institutions'), short: t('assets.assetHub.institutions'), hint: t('assets.assetHub.agenciesSchoolsFundersGovernments'), color: '#2c4fa3', icon: 'org' },
  { id: 'physical', label: t('assets.assetHub.physical'), short: t('assets.assetHub.places'), hint: t('assets.assetHub.landBuildingsSpacesAndEquipment'), color: '#3e8fa6', icon: 'pin' },
  { id: 'economic', label: t('assets.assetHub.economic'), short: t('assets.assetHub.exchange'), hint: t('assets.assetHub.moneyLocalBusinessTradesAnd'), color: '#f4a93b', icon: 'handshake' },
  { id: 'cultural', label: t('assets.assetHub.cultural'), short: t('assets.assetHub.stories'), hint: t('assets.assetHub.storiesHeritageLanguageArtAnd'), color: '#7b2fe8', icon: 'story' },
];
export const abcdById = Object.fromEntries(ABCD.map((a) => [a.id, a]));

export const SENSITIVITY = [
  { id: 'public', label: t('assets.assetHub.public'), hint: t('assets.assetHub.fineToShareOutsideThe'), icon: 'globeSimple' },
  { id: 'internal', label: t('assets.assetHub.internal'), hint: t('assets.assetHub.anyoneInTheOrganisation'), icon: 'users' },
  { id: 'restricted', label: t('assets.main.restricted'), hint: t('assets.assetHub.onlyThoseWhoNeedIt'), icon: 'lock' },
];

/** What an item is, for icons, filters and the type column. */
export const FILE_GROUPS = [
  { id: 'image', label: t('assets.assetHub.images'), icon: 'image', test: (tt, n) => /^image\//.test(tt) || /\.(png|jpe?g|gif|webp)$/i.test(n) },
  { id: 'pdf', label: t('assets.assetHub.pdfs'), icon: 'filePdf', test: (tt, n) => /pdf/.test(tt) || /\.pdf$/i.test(n) },
  { id: 'audio', label: t('assets.assetHub.audio'), icon: 'music', test: (tt, n) => /^audio\//.test(tt) || /\.(mp3|wav|m4a)$/i.test(n) },
  { id: 'video', label: t('assets.assetHub.video'), icon: 'video', test: (tt, n) => /^video\//.test(tt) || /\.(mp4|webm|mov)$/i.test(n) },
  { id: 'sheet', label: t('assets.assetHub.spreadsheets'), icon: 'table', test: (tt, n) => /\.(xlsx?|ods|csv)$/i.test(n) },
  { id: 'slides', label: t('assets.assetHub.slides'), icon: 'story', test: (tt, n) => /\.(pptx?|odp)$/i.test(n) },
  { id: 'doc', label: t('assets.main.documents'), icon: 'fileText', test: () => true },
];
export const fileGroup = (file) => FILE_GROUPS.find((g) => g.test(file?.type ?? '', file?.name ?? ''));

/** Kinds of thing an asset can be, from Dashi's own tools. */
export const SOURCES = [
  { id: 'upload', label: t('assets.assetHub.uploadedFiles'), icon: 'cloudUpload', sub: t('assets.assetHub.documentsImagesAudio') },
  { id: 'link', label: t('assets.main.links'), icon: 'link', sub: t('assets.assetHub.pagesAndDrivesElsewhere') },
  { id: 'note', label: t('assets.assetHub.notes'), icon: 'note', sub: t('assets.assetHub.writtenHere') },
  { id: 'story', label: t('assets.assetHub.storyCards'), icon: 'story', sub: t('assets.assetHub.shortPiecesToReuse') },
  { id: 'map', label: t('assets.assetHub.ecosystemMaps'), icon: 'sec-mapper', plugin: 'mapper', sub: t('assets.assetHub.fromTheMapper') },
  { id: 'placemap', label: t('assets.placeMap.title'), icon: 'mapTrifold', plugin: 'place', sub: t('assets.placeMap.fromPlace') },
  { id: 'actor', label: t('assets.assetHub.actorsAgents'), icon: 'actor', plugin: 'mapper', sub: t('assets.assetHub.whoIsOnYourMaps') },
  { id: 'staff', label: t('assets.assetHub.people'), icon: 'person', sub: t('assets.assetHub.yourStaffAndTheirGifts') },
  { id: 'library', label: t('assets.main.library'), icon: 'sec-library', plugin: 'library', sub: t('assets.assetHub.documentsAndReferences') },
  { id: 'episode', label: t('assets.assetHub.podcastEpisodes'), icon: 'sec-podcasts', plugin: 'podcasts', sub: t('assets.assetHub.yourStoriesToldAloud') },
  { id: 'audio', label: t('assets.assetHub.studioAudio'), icon: 'music', plugin: 'podcasts', sub: t('assets.assetHub.recordingsImportsAndBeds') },
  { id: 'knowledge', label: t('assets.assetHub.knowledgeObjects'), icon: 'lightbulb', plugin: 'mobilize', sub: t('assets.assetHub.whatWeLearnToShare') },
  { id: 'profile', label: t('assets.assetHub.aiProfiles'), icon: 'shield', plugin: 'ai', sub: t('assets.assetHub.theSectorPacksYourAi') },
];
export const sourceById = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

export const blankAssets = () => ({ items: {}, collections: {}, positions: {}, activity: [] });

export function migrateAssets(doc) {
  doc ??= blankAssets();
  doc.items ??= {};
  doc.collections ??= {};
  doc.positions ??= {};
  doc.activity ??= [];
  for (const it of Object.values(doc.items)) {
    it.tags ??= [];
    it.collectionIds ??= [];
    it.related ??= [];
    it.comments ??= [];
    it.meta ??= {};
    it.sensitivity ??= 'internal';
  }
  return doc;
}

/**
 * Where an asset lives (alpha 0.4): its podcast series, the Library, Studio audio, its map,
 * Staff, or the asset manager's own uploads, links and notes. Every asset has one, unlike
 * collections and tags, so the asset map groups by it.
 */
export function homeOf(card) {
  if (card.missing) return t('assets.assetHub.removedElsewhere');
  switch (card.source) {
    case 'story': return t('assets.assetHub.storyCards');
    case 'upload': return t('assets.assetHub.uploadedFiles');
    case 'link': return t('assets.main.links');
    case 'note': return t('assets.assetHub.notes');
    case 'map': return t('assets.assetHub.ecosystemMaps');
    case 'actor': return card.sub || t('assets.assetHub.ecosystemMaps');
    case 'staff': return t('assets.assets.staff');
    case 'library': return t('assets.main.library');
    case 'episode': return card.sub || t('assets.assetHub.podcastEpisodes');
    case 'audio': return t('assets.assetHub.studioAudio');
    default: return card.kindLabel || t('assets.assetHub.other');
  }
}

/** The key an asset is known by: its own id, or `type:id` for something elsewhere in Dashi. */
export const keyOf = (ref) => (ref.type === 'actor' ? `actor:${ref.mapId}/${ref.id}` : `${ref.type}:${ref.id}`);
export function refOfKey(key) {
  const m = /^(\w+):(.+)$/.exec(key);
  if (!m) return null;
  if (m[1] === 'actor') { const [mapId, id] = m[2].split('/'); return { type: 'actor', id, mapId }; }
  return { type: m[1], id: m[2] };
}

/** An actor's ABCD type, from its lens category (a best guess the user can change). */
function actorAbcd(a) {
  if (a.kind === 'agent') return 'individual';
  return { ally: 'association', resource: 'economic', gatekeeper: 'institution', community: 'association', problem: 'institution' }[a.category] ?? 'association';
}

/**
 * Every asset the org can see, as one flat list of cards:
 *   { key, item?, source, title, description, tags, collectionIds, abcd, sensitivity,
 *     file?, url?, href, thumb?, photoId?, updatedAt, by, kindLabel, icon }
 * An item's photoId (alpha 0.3 PR 8) picks a library photo as its picture.
 * `docs` is { maps, mapContents, org, library, podcasts } (any may be missing).
 * Things elsewhere in Dashi take tags, collections and notes from their `ref` item, if one exists.
 */
/** A library photo chosen for an item: its id and thumbnail, to spread over a card. */
function photoOf(it) {
  const p = it?.photoId && photoById[it.photoId];
  return p ? { photoId: p.id, thumb: photoThumb(p) } : {};
}

export function gatherAssets(hub, docs = {}, { plugins = null } = {}) {
  const on = (id) => !plugins || plugins.has(id);
  const refs = new Map();
  const out = [];
  for (const it of Object.values(hub.items)) {
    if (it.kind === 'ref' && it.ref) { refs.set(keyOf(it.ref), it); continue; }
    const src = it.kind === 'file' ? 'upload' : it.kind;
    const g = it.kind === 'file' ? fileGroup(it.file) : null;
    if (it.kind === 'story') {
      const st = it.story ?? {};
      out.push({
        key: it.id, item: it, source: 'story', title: it.title || t('assets.assetHub.untitledStory'), description: st.subtitle ?? it.description ?? '', tags: it.tags, collectionIds: it.collectionIds,
        abcd: it.abcd ?? 'cultural', sensitivity: it.sensitivity, file: null, url: null, text: st.body ?? '', href: null, updatedAt: it.updatedAt ?? it.createdAt, by: it.updatedBy ?? it.createdBy,
        kindLabel: t('assets.main.storyCard'), icon: 'story', group: null, pinned: !!it.pinned, story: st, ...photoOf(it),
      });
      continue;
    }
    out.push({
      key: it.id, item: it, source: src, title: it.title || it.file?.name || it.url || t('assets.assetHub.untitled'),
      description: it.description ?? '', tags: it.tags, collectionIds: it.collectionIds, abcd: it.abcd ?? null,
      sensitivity: it.sensitivity, file: it.file ?? null, url: it.url ?? null, text: it.text ?? null,
      href: it.url ?? null, updatedAt: it.updatedAt ?? it.createdAt, by: it.updatedBy ?? it.createdBy,
      kindLabel: it.kind === 'file' ? (g?.label.replace(/s$/, '') ?? t('assets.main.file')) : it.kind === 'link' ? t('assets.main.link') : t('assets.main.note'),
      icon: it.kind === 'file' ? g?.icon ?? 'file' : it.kind === 'link' ? 'link' : 'note',
      group: g?.id ?? null, pinned: !!it.pinned,
      ...photoOf(it),
    });
  }
  const add = (ref, card) => {
    const key = keyOf(ref);
    const it = refs.get(key);
    refs.delete(key);
    out.push({
      key, item: it ?? null, ref, tags: it?.tags ?? [], collectionIds: it?.collectionIds ?? [],
      sensitivity: it?.sensitivity ?? card.sensitivity ?? 'internal', pinned: !!it?.pinned,
      ...card,
      abcd: it?.abcd ?? card.abcd ?? null,
      description: it?.description || card.description || '',
      ...photoOf(it),
    });
  };
  if (on('mapper')) {
    for (const [mapId, entry] of Object.entries(docs.maps?.maps ?? {})) {
      const content = docs.mapContents?.[mapId];
      const n = Object.keys(content?.actors ?? {}).length;
      add({ type: 'map', id: mapId }, { source: 'map', title: entry.title, description: entry.description, href: linkTo('mapper', `#${mapId}`), updatedAt: entry.updatedAt, by: entry.ownerId, kindLabel: t('assets.assets.ecosystemMap'), icon: 'sec-mapper', sub: t('assets.count.actors', { n }), abcd: null });
      for (const a of Object.values(content?.actors ?? {})) {
        add({ type: 'actor', id: a.id, mapId }, { source: 'actor', title: a.label || t('assets.assetHub.untitled'), description: a.meta?.description ?? '', href: linkTo('mapper', `#${mapId}/${a.id}`), kindLabel: a.kind === 'agent' ? t('assets.assets.agent') : t('assets.assets.actor'), icon: a.kind === 'agent' ? 'agent' : 'actor', sub: entry.title, abcd: actorAbcd(a) });
      }
    }
  }
  // The org's Place map (2026-12-05): one card, so it can sit in collections, Teach and the asset graph.
  if (on('place') && docs.place) {
    const pl = docs.place;
    const n = Object.keys(pl.places ?? {}).length + Object.keys(pl.pins ?? {}).length;
    if (n || Object.keys(pl.data ?? {}).length) {
      add({ type: 'placemap', id: 'place' }, { source: 'placemap', title: t('assets.placeMap.title'), description: pl.publicMap ? t('assets.placeMap.public') : t('assets.placeMap.private'), href: linkTo('place', '#map'), kindLabel: t('assets.placeMap.kind'), icon: 'mapTrifold', sub: t('assets.placeMap.sub', { places: Object.keys(pl.places ?? {}).length, pins: Object.keys(pl.pins ?? {}).length }), abcd: 'physical' });
    }
  }
  for (const s of Object.values(docs.org?.staff ?? {})) {
    add({ type: 'staff', id: s.id }, { source: 'staff', title: s.name, description: [s.title, s.bio].filter(Boolean).join(' · '), href: `org.html#people/${s.id}`, kindLabel: t('assets.assets.person'), icon: 'person', sub: s.title, abcd: 'individual', thumb: s.avatar ?? null });
  }
  if (on('library')) {
    for (const li of Object.values(docs.library?.items ?? {})) {
      add({ type: 'library', id: li.id }, { source: 'library', title: li.meta?.title || li.file?.name || t('assets.assetHub.untitled'), description: li.meta?.abstract ?? '', href: linkTo('library', `#item/${li.id}`), file: li.file ?? null, url: li.url ?? null, updatedAt: li.updatedAt ? new Date(li.updatedAt).toISOString() : null, by: li.createdBy, kindLabel: li.kind === 'doc' ? t('assets.assetHub.dashiDoc') : li.kind === 'file' ? (fileGroup(li.file)?.label.replace(/s$/, '') ?? t('assets.main.file')) : t('assets.assetHub.reference'), icon: li.kind === 'doc' ? 'notePencil' : li.kind === 'file' ? fileGroup(li.file)?.icon ?? 'file' : 'book', group: li.file ? fileGroup(li.file)?.id : null, abcd: 'cultural', tagsFrom: li.tags, text: li.kind === 'doc' ? li.body ?? null : null });
    }
  }
  if (on('podcasts')) {
    const tones = themeColours(stationTheme(docs.podcasts?.station, docs.org?.theme ?? {}));
    for (const e of Object.values(docs.podcasts?.episodes ?? {})) {
      const show = docs.podcasts?.podcasts?.[e.podcastId];
      add({ type: 'episode', id: e.id }, { source: 'episode', title: e.title || t('assets.assetHub.untitledEpisode'), description: e.summary ?? e.description ?? '', href: episodeHref(e), kindLabel: t('assets.assetHub.episode'), icon: 'music', sub: show?.title, abcd: 'cultural', sensitivity: e.status === 'published' ? 'public' : 'internal', tagsFrom: e.tags ?? [],
        thumb: e.cover ?? show?.cover ?? (show ? coverArt({ ...show, title: e.title || show.title }, { label: show.title, seed: `${show.id}/${e.id}`, tones }) : null) });
    }
  }
  if (on('podcasts')) {
    // The recording studio's audio files (alpha 0.3): live here, kept in the podcasts document.
    for (const f of Object.values(docs.podcasts?.files ?? {})) {
      add({ type: 'audio', id: f.id }, { source: 'audio', title: f.name || t('assets.assetHub.untitledAudio'), description: '', href: linkTo('podcasts', '#studio/files'), file: { mediaId: f.mediaId, name: `${f.name}.${/mpeg|mp3/.test(f.type ?? '') ? 'mp3' : 'wav'}`, size: f.size, type: f.type || 'audio/wav' }, updatedAt: f.createdAt, by: f.createdBy, kindLabel: t('assets.assetHub.studioAudio'), icon: 'music', group: 'audio', sub: { recording: t('assets.assetHub.recordedInTheStudio'), import: t('assets.assetHub.importedToTheStudio'), mixdown: t('assets.assetHub.studioMixdown') }[f.origin] ?? t('assets.assetHub.studioAudio'), abcd: 'cultural', tagsFrom: f.tags ?? [] });
    }
  }
  if (on('mobilize')) {
    // Knowledge objects (Mobilize): live here; held community knowledge never shows.
    for (const { ref, card } of knowledgeCards(docs.mobilize)) add(ref, { ...card, href: linkTo('mobilize', `#object/${ref.id}`) });
  }
  if (on('ai')) {
    // AI profiles (AI governance, stage 8): each installed pack, as an asset; installed and changed in the AI plugin.
    const staffName = (/** @type {string | null} */ id) => (id && docs.org?.staff?.[id]?.name) || 'someone';
    for (const { ref, card } of profileCards(docs.ai, { staffName })) add(ref, { ...card, href: linkTo('ai', `#profiles/${ref.id}`) });
  }
  // Notes about things that have since been removed elsewhere: keep them, marked missing.
  for (const [key, it] of refs) out.push({ key, item: it, ref: it.ref, source: it.ref.type, title: it.title || t('assets.assetHub.removedItem'), description: it.description ?? '', tags: it.tags, collectionIds: it.collectionIds, abcd: it.abcd ?? null, sensitivity: it.sensitivity, missing: true, kindLabel: t('assets.assetHub.removed'), icon: 'warn', pinned: !!it.pinned });
  return out;
}

/** The item that holds tags, collections and notes for a card (made for things elsewhere in Dashi when first needed). */
export function ensureItem(hub, card, by = null) {
  if (card.item) return card.item;
  const id = uid('asset');
  const at = new Date().toISOString();
  hub.items[id] = migrateAssets({ items: { [id]: { id, kind: 'ref', ref: card.ref, title: card.title, description: '', tags: [], collectionIds: [], abcd: card.abcd ?? null, sensitivity: card.sensitivity ?? 'internal', createdAt: at, createdBy: by } } }).items[id];
  card.item = hub.items[id];
  return card.item;
}

export function newItem(hub, data, by = null) {
  const id = uid('asset');
  const at = new Date().toISOString();
  hub.items[id] = { id, title: '', description: '', tags: [], collectionIds: [], related: [], comments: [], meta: {}, sensitivity: 'internal', abcd: null, ...data, createdAt: at, createdBy: by, updatedAt: at, updatedBy: by };
  return hub.items[id];
}

export function touch(hub, item, by, what) {
  item.updatedAt = new Date().toISOString();
  item.updatedBy = by;
  if (what) logActivity(hub, by, what, item.id);
}

export function logActivity(hub, by, what, key = null) {
  hub.activity.unshift({ at: new Date().toISOString(), by, what, key });
  hub.activity.length = Math.min(hub.activity.length, 60);
}

/** A collection's id and every collection inside it. */
export function collectionTree(hub, id) {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of Object.values(hub.collections)) if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
  }
  return ids;
}

/** Tags in use, most used first: [{ tag, n }]. */
export function tagCounts(cards) {
  const n = new Map();
  for (const c of cards) for (const tt of [...(c.tags ?? []), ...(c.tagsFrom ?? [])]) n.set(tt.toLowerCase(), (n.get(tt.toLowerCase()) ?? 0) + 1);
  return [...n].map(([tag, k]) => ({ tag, n: k })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
}

/** Filter cards by a search box: words match title, description, tags, type and the file name; `tag:x`, `type:x`, `abcd:x` narrow. */
export function searchCards(cards, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return cards;
  return cards.filter((c) => {
    const hay = [c.title, c.description, c.kindLabel, c.sub, c.file?.name, c.url, ...(c.tags ?? []), ...(c.tagsFrom ?? [])].filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => {
      const [k, v] = w.includes(':') ? w.split(':') : [null, w];
      if (k === 'tag') return [...(c.tags ?? []), ...(c.tagsFrom ?? [])].some((tt) => tt.toLowerCase().startsWith(v));
      if (k === 'type') return (c.kindLabel ?? '').toLowerCase().startsWith(v) || c.source === v;
      if (k === 'abcd') return (c.abcd ?? '').startsWith(v) || (abcdById[c.abcd]?.label ?? '').toLowerCase().startsWith(v);
      return hay.includes(v);
    });
  });
}

const dec = (x, d) => x.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
export const prettySize = (n) => (n == null ? '' : n < 1024 ? t('assets.size.b', { n }) : n < 1048576 ? t('assets.size.kb', { n: Math.round(n / 1024) }) : n < 1073741824 ? t('assets.size.mb', { n: dec(n / 1048576, n < 10485760 ? 1 : 0) }) : t('assets.size.gb', { n: dec(n / 1073741824, 1) }));
