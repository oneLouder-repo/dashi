import { h } from '../ui/dom.js';
import { TagSuggest } from '../ui/TagSuggest.js';
import { tagVocab } from '../platform/tagSuggest.js';
import { icon } from '../ui/icons.js';
import { Shell, Avatar, toast } from '../ui/Shell.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { Menu } from '../ui/Menu.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { MiniMap } from '../ui/MiniMap.js';
import { pdfFirstPage } from '../ui/pdfPage.js';
import { standIn } from '../ui/standIn.js';
import { photoOrNull, photoThumb, photoUrl, photoCredit, photoById } from '../platform/photos.js';
import { uiConfirm, uiForm, uiPrompt } from '../ui/dialog.js';
import { uid } from '../core/ops.js';
import { StoryCard, StoryEditor } from '../ui/StoryEditor.js';
import { storyOf, newStoryItem, applyStory } from '../platform/stories.js';
import { saveDoc, loadDoc, onDocChange, session } from '../platform/storage.js';
import { loadOrg, loadAssets, loadMaps, loadLibrary, loadPodcasts, loadStrategy, loadMobilize } from '../platform/docs.js';
import { openRhizomeTray } from './rhizomeTray.js';
import { loadAllMaps } from '../platform/maps.js';
import { currentUser } from '../platform/session.js';
import { enabledPlugins, linkTo } from '../plugins.js';
import { putMedia, deleteMedia, mediaUrl, maxUploadMb } from '../platform/media.js';
import {
  ABCD, abcdById, SENSITIVITY, SOURCES, sourceById, FILE_GROUPS, gatherAssets, ensureItem, newItem, touch, logActivity,
  collectionTree, tagCounts, searchCards, prettySize, migrateAssets, keyOf, homeOf,
} from '../platform/assetHub.js';
import { AssetMapView } from './AssetMap.js';
import { fmt, locale, t } from '../i18n/index.js';

/**
 * The Asset manager: everything the organisation has to work with, in one
 * place, seen through an ABCD (asset-based community development) lens.
 *
 *   left     search, where things come from, the six ABCD types, collections (drop
 *            cards on them), tags
 *   middle   tiles, a list, or the asset map (the ABCD wedges: drag a card into a
 *            wedge to sort it, lines show what links to what)
 *   right    the chosen asset: preview, notes, tags, collections, ABCD type,
 *            sensitivity, related assets and comments; or, with nothing chosen,
 *            recent activity and storage
 *
 * Drop files anywhere on the page to upload them (into the open collection).
 * Big files go up in resumable chunks, with a tray showing each one.
 *
 *   assets.html#src=upload | #coll=<id> | #tag=<tag> | #abcd=<type> | #key=<asset key>
 */
const org = loadOrg();
Shell(document.querySelector('#shell'), { current: 'assets', org });
const me = currentUser(org);
const canEdit = !session() || session().canEdit;
const plugins = new Set(enabledPlugins(org).map((p) => p.id));
const app = document.querySelector('#app');

let hub = loadAssets();
let docs = loadDocs();
function loadDocs() {
  const maps = plugins.has('mapper') ? loadMaps() : null;
  return { org, maps, mapContents: maps ? loadAllMaps(maps) : {}, library: plugins.has('library') ? loadLibrary() : null, podcasts: plugins.has('podcasts') ? loadPodcasts() : null, mobilize: plugins.has('mobilize') ? loadMobilize() : null, ai: plugins.has('ai') ? loadDoc('ai') : null, place: plugins.has('place') ? loadDoc('place') : null };
}

/* ------------------------------------------------------------------ state */
const prefs = (() => { try { return { view: 'tiles', sort: 'recent', size: 's', ...JSON.parse(localStorage.getItem('dashi.assets.prefs') ?? '{}') }; } catch { return { view: 'tiles', sort: 'recent', size: 's' }; } })();
// A link can ask for a view (assets.html#view=map), as the Library's side list does.
{ const v = new URLSearchParams(location.hash.slice(1)).get('view'); if (['tiles', 'list', 'map'].includes(v)) prefs.view = v; }
const savePrefs = () => { try { localStorage.setItem('dashi.assets.prefs', JSON.stringify(prefs)); } catch { /* private window */ } };
let query = '';
let lastQ = null;
let selection = new Set();
let focusKey = null;
const uploads = [];

function scope() {
  const p = new URLSearchParams(location.hash.slice(1));
  return { src: p.get('src'), coll: p.get('coll'), tag: p.get('tag'), abcd: p.get('abcd'), key: p.get('key'), q: p.get('q'), person: p.get('person'), about: p.get('about') };
}
const go = (params) => { location.hash = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString(); };

let saveTimer = null;
function save(what = null, key = null) {
  if (what) logActivity(hub, me?.id ?? null, what, key);
  window.dispatchEvent(new CustomEvent('toolbox:save-pending', { detail: { name: 'assets' } }));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDoc('assets', hub), 250);
  render();
}
// Someone else changed the assets (or a map, the library...): pick it up.
onDocChange('assets', (doc) => { hub = migrateAssets(doc); render(); });
for (const name of ['maps', 'library', 'podcasts', 'org', 'mobilize']) onDocChange(name, () => { docs = loadDocs(); render(); });

/* ------------------------------------------------------------------ cards */
const allCards = () => gatherAssets(hub, docs, { plugins });
function scoped(cards) {
  const s = scope();
  let out = cards;
  if (s.src) out = out.filter((c) => c.source === s.src);
  if (s.coll) { const ids = collectionTree(hub, s.coll); out = out.filter((c) => c.collectionIds.some((id) => ids.has(id))); }
  if (s.tag) out = out.filter((c) => [...c.tags, ...(c.tagsFrom ?? [])].some((tt) => tt.toLowerCase() === s.tag));
  if (s.abcd) out = out.filter((c) => (s.abcd === 'none' ? !c.abcd : c.abcd === s.abcd));
  out = searchCards(out, query);
  const by = {
    recent: (a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
    title: (a, b) => a.title.localeCompare(b.title),
    type: (a, b) => a.kindLabel.localeCompare(b.kindLabel) || a.title.localeCompare(b.title),
    size: (a, b) => (b.file?.size ?? 0) - (a.file?.size ?? 0),
  }[prefs.sort] ?? (() => 0);
  return [...out].sort((a, b) => (b.pinned - a.pinned) || by(a, b));
}
const who = (id) => org.staff?.[id] ?? null;
const ago = (iso) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return t('assets.main.justNow');
  if (s < 3600) return fmt.relative(-Math.round(s / 60), 'minute');
  if (s < 86400) return fmt.relative(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 30) return fmt.relative(-Math.round(s / 86400), 'day');
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
};

/* ------------------------------------------------------------------ layout */
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
let sideEl = h('nav');
const mainEl = h('section', { class: 'ah-main' });
const detailEl = h('aside', { class: 'ah-detail', 'aria-label': t('assets.main.assetDetails') });
const tray = h('div', { class: 'ah-tray', hidden: true, role: 'status', 'aria-live': 'polite' });
const dropCover = h('div', { class: 'ah-drop', hidden: true }, h('div', {}, icon('cloudUpload', 42), h('strong', {}, t('assets.main.dropToUpload')), h('span', { class: 'ah-drop-where' })));
const fileInput = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { upload([...e.target.files]); e.target.value = ''; } });
const searchInput = h('input', { type: 'search', placeholder: t('assets.main.searchAssets'), 'aria-label': t('assets.main.searchAssets'),
  oninput: (e) => { query = e.target.value; drawMain(allCards()); }, onkeydown: (e) => { if (e.key === 'Escape') { query = ''; e.target.value = ''; drawMain(allCards()); } } });
app.classList.add('frame', 'assets-app');
app.replaceChildren(
  sideEl,
  h('div', { class: 'ah-panel' },
    PluginHeader('assets', { actions: canEdit && [
      h('label', { class: 'ah-search' }, icon('search', 16), searchInput),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => fileInput.click() }, icon('cloudUpload', 16), t('assets.main.upload')),
      Menu({ label: t('assets.main.new'), icon: 'plus', align: 'end', items: () => [
        { label: t('assets.main.link'), icon: 'link', hint: t('assets.main.aWebPageVideoOr'), onclick: newLink },
        { label: t('assets.main.note'), icon: 'note', hint: t('assets.main.aStoryASkillSomeone'), onclick: newNote },
        { label: t('assets.main.storyCard'), icon: 'story', hint: t('assets.main.aShortPieceToReuse'), onclick: newStory },
        'sep',
        { label: t('assets.main.collection'), icon: 'folder', hint: t('assets.main.aPlaceToGatherAssets'), onclick: () => newCollection() },
      ] }),
    ] }),
    h('div', { class: 'ah' }, mainEl, detailEl)),
);
document.body.append(tray, dropCover, fileInput);

/* ------------------------------------------------------------------ render */
function render() {
  const s = scope();
  if (s.key && s.key !== focusKey) { focusKey = s.key; selection = new Set([s.key]); }
  // A link can arrive with a search already typed (#q=...), e.g. from a task's toolbox.
  if (s.q != null && s.q !== lastQ) { lastQ = s.q; query = s.q; searchInput.value = s.q; }
  const cards = allCards();
  drawSide(cards);
  drawMain(cards);
  drawDetail(cards);
}
window.addEventListener('hashchange', render);

function drawSide(cards) {
  const s = scope();
  const count = (fn) => cards.filter(fn).length;
  const isOn = (params) => Object.entries(params).every(([k, v]) => s[k] === v) && Object.keys(s).filter((k) => s[k] && k !== 'key').length === Object.keys(params).length;
  const dropProps = (target) => ({
    ondragover: (e) => { if (canEdit && e.dataTransfer.types.includes('application/x-dashi-assets')) { e.preventDefault(); e.currentTarget.classList.add('drop-on'); } },
    ondragleave: (e) => e.currentTarget.classList.remove('drop-on'),
    ondrop: (e) => { e.currentTarget.classList.remove('drop-on'); dropOn(e, target); },
  });
  const dot = (color) => h('span', { class: 'ah-dot', style: `background:${color}`, 'aria-hidden': 'true' });
  const roots = Object.values(hub.collections).filter((c) => !c.parentId || !hub.collections[c.parentId]).sort((a, b) => a.name.localeCompare(b.name));
  const collItems = (c, depth = 0) => [
    {
      label: c.name, sub: c.description || t('assets.main.collection'), lead: dot(c.color ?? '#999'), href: `#coll=${c.id}`, on: isOn({ coll: c.id }),
      badge: String(count((x) => x.collectionIds.some((id) => collectionTree(hub, c.id).has(id)))),
      className: 'ah-coll-row', props: { ...dropProps({ coll: c.id }), style: `--depth:${depth}`, oncontextmenu: canEdit ? (e) => { e.preventDefault(); collectionMenu(c, e); } : null },
    },
    ...Object.values(hub.collections).filter((x) => x.parentId === c.id).sort((a, b) => a.name.localeCompare(b.name)).flatMap((x) => collItems(x, depth + 1)),
  ];
  const tags = tagCounts(cards).slice(0, 24);
  sideEl = swapSide(sideEl, SideNav({ label: t('assets.main.assets'), sections: [
    { title: t('assets.main.assets'), items: [
      { label: t('assets.main.allAssets'), sub: t('assets.main.everythingFromEveryPlugin'), icon: 'dots', href: '#', on: !s.src && !s.coll && !s.tag && !s.abcd, badge: String(cards.length) },
      ...SOURCES.filter((x) => !x.plugin || plugins.has(x.plugin)).map((x) => ({ label: x.label, sub: x.sub, icon: x.icon, href: `#src=${x.id}`, on: isOn({ src: x.id }), badge: String(count((c) => c.source === x.id)) })),
    ] },
    { title: t('assets.main.abcdLens'), items: [
      ...ABCD.map((x) => ({ label: x.label, sub: x.hint, lead: dot(x.color), href: `#abcd=${x.id}`, on: isOn({ abcd: x.id }), badge: String(count((c) => c.abcd === x.id)), title: x.hint, props: dropProps({ abcd: x.id }) })),
      { label: t('assets.main.notYetSorted'), sub: t('assets.main.noAbcdTypeYet'), icon: 'question', href: '#abcd=none', on: isOn({ abcd: 'none' }), badge: String(count((c) => !c.abcd)) },
    ] },
    { title: t('assets.main.collections'), action: canEdit && { label: t('assets.main.newCollection'), onclick: () => newCollection() },
      items: roots.length ? roots.flatMap((c) => collItems(c)) : null,
      body: roots.length ? (canEdit ? h('p', { class: 'ah-empty-note' }, t('assets.main.rightClickACollectionTo')) : null) : h('p', { class: 'ah-empty-note' }, t('assets.main.gatherAssetsIntoCollectionsDrag')) },
    // The Library lives inside Assets (0.2): documents and bibliographies are assets too.
    { title: t('assets.main.library'), items: [
      { label: t('assets.main.documents'), sub: t('assets.main.filesDashiDocsAndReferences'), icon: 'book', href: linkTo('library', '#files/all') },
      { label: t('assets.main.bibliographies'), sub: t('assets.main.annotatedWithWeeklyBriefs'), icon: 'news', href: linkTo('library', '#bibs') },
      { label: t('assets.main.libraryTags'), sub: t('assets.main.whatYoureReadingAbout'), icon: 'tag', href: linkTo('library', '#tags') },
    ] },
    // Alpha 0.4: the asset graph moved into Rhizome; its tools stay a click away in a tray.
    linkTo('rhizome') && { title: t('assets.main.rhizomeTools'), items: [
      { label: t('assets.main.rhizomeTools'), sub: t('assets.main.graphSearchLoopsChecksThe'), icon: 'sec-rhizome', onclick: () => openRhizomeTray({ docs: { ...docs, strategy: plugins.has('strategy') ? loadStrategy() : null }, hub, plugins, onFilter: (hash) => { location.hash = hash; } }) },
    ] },
    tags.length && { title: t('assets.main.tags'), body: h('div', { class: 'ah-tags' }, tags.map((tt) => h('a', { href: `#tag=${encodeURIComponent(tt.tag)}`, class: `ah-tag${s.tag === tt.tag ? ' on' : ''}` }, tt.tag, h('small', {}, String(tt.n))))) },
  ] }));
  sideEl.classList.add('ah-side');
}

/** Rename, nest or delete a collection (right-click it in the sidebar). */
function collectionMenu(c, e) {
  const m = Menu({ label: '', className: 'ah-ctx', items: () => [
    { label: t('assets.main.rename'), icon: 'pencil', onclick: () => renameCollection(c) },
    { label: t('assets.main.newCollectionInside'), icon: 'folder', onclick: () => newCollection(c.id) },
    { label: t('assets.main.deleteCollection'), icon: 'trash', danger: true, hint: t('assets.main.theAssetsInItStay'), onclick: () => deleteCollection(c) },
  ] });
  Object.assign(m.style, { position: 'fixed', left: `${e.clientX}px`, top: `${e.clientY}px`, zIndex: 100, width: 0, height: 0, overflow: 'visible' });
  document.body.append(m);
  m.open?.();
  const gone = () => setTimeout(() => m.remove(), 200);
  document.addEventListener('pointerdown', (ev) => { if (!m.contains(ev.target)) gone(); }, { once: true, capture: true });
}

function scopeTitle() {
  const s = scope();
  if (s.coll) return hub.collections[s.coll]?.name ?? t('assets.main.collection');
  if (s.src) return sourceById[s.src]?.label ?? t('assets.main.assets');
  if (s.abcd) return s.abcd === 'none' ? t('assets.main.notYetSorted') : abcdById[s.abcd]?.label ?? t('assets.main.assets');
  if (s.tag) return t('assets.main.tagged', { tag: s.tag });
  return t('assets.main.allAssets');
}

function drawMain(cards) {
  const list = scoped(cards);
  const s = scope();
  const sub = s.abcd && abcdById[s.abcd] ? abcdById[s.abcd].hint : s.coll ? hub.collections[s.coll]?.description : null;
  const views = [['tiles', 'tiles', t('assets.main.tiles2')], ['list', 'list', t('assets.main.list')], ['map', 'mapTrifold', t('assets.assetMap.assetMap')]];
  const bulk = selection.size > 1 ? BulkBar(cards) : null;
  fill(mainEl, 
    h('div', { class: 'ah-bar' },
      h('div', { class: 'ah-title' }, h('h2', {}, scopeTitle()), h('span', { class: 'ah-count' }, `${list.length}`), sub && h('p', {}, sub)),
      h('div', { class: 'ah-tools' },
        prefs.view === 'tiles' && h('div', { class: 'ah-size join', role: 'group', 'aria-label': t('assets.main.tileSize') }, [['s', t('assets.main.small')], ['m', t('assets.main.medium')], ['l', t('assets.main.large')]].map(([id, label], i) =>
          h('button', { type: 'button', class: `btn btn-sm join-item${prefs.size === id ? ' btn-active' : ''}`, title: t('assets.main.tiles', { label }), 'aria-pressed': String(prefs.size === id), onclick: () => { prefs.size = id; savePrefs(); drawMain(allCards()); } },
            h('span', { class: `ah-size-ico s${i}`, 'aria-hidden': 'true' })))),
        prefs.view !== 'map' && h('label', { class: 'ah-sort' }, h('span', { class: 'sr-only' }, t('assets.main.sortBy')), h('select', { class: 'select select-sm', onchange: (e) => { prefs.sort = e.target.value; savePrefs(); drawMain(allCards()); } },
          [['recent', t('assets.main.recentlyChanged')], ['title', t('assets.main.title')], ['type', t('assets.main.type')], ['size', t('assets.main.size')]].map(([id, label]) => h('option', { value: id, selected: prefs.sort === id }, label)))),
        h('div', { class: 'ah-views join', role: 'group', 'aria-label': t('assets.main.view') }, views.map(([id, glyph, label]) =>
          h('button', { type: 'button', class: `btn btn-sm join-item${prefs.view === id ? ' btn-active' : ''}`, 'aria-pressed': String(prefs.view === id), title: label, onclick: () => { prefs.view = id; savePrefs(); drawMain(allCards()); } }, icon(glyph, 16), h('span', {}, label)))))),
    bulk,
    list.length
      ? (prefs.view === 'list' ? ListView(list) : prefs.view === 'map' ? MapView(list, cards) : TileView(list))
      : Empty());
}

function Empty() {
  const s = scope();
  return h('div', { class: 'ah-emptystate' },
    icon(s.coll ? 'folderOpen' : 'dots', 40),
    h('h3', {}, query ? t('assets.main.nothingMatchesThatSearch') : s.coll ? t('assets.main.thisCollectionIsEmpty') : t('assets.main.noAssetsHereYet')),
    h('p', {}, query ? t('assets.main.tryFewerWordsOrTag') : s.coll ? t('assets.main.dragCardsOntoItIn') : t('assets.main.dropFilesAnywhereOnThe')),
    canEdit && !query && h('button', { class: 'btn btn-sm btn-primary', onclick: () => fileInput.click() }, icon('cloudUpload', 16), t('assets.main.uploadFiles')),
    // Arrived from a task's toolbox looking for someone with no card yet: offer one.
    canEdit && query && s.person && h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
      const it = newItem(hub, { kind: 'note', title: s.person, text: s.about ?? '', abcd: 'individual', tags: ['person'], collectionIds: [] }, me?.id);
      save(`added a card for “${it.title}”`, it.id);
      select(allCards().find((c) => c.key === it.id));
    } }, icon('person', 16), t('assets.main.giveACardHere', { person: s.person })));
}

/* ------------------------------------------------------------------ views */
function select(card, e) {
  if (e?.shiftKey || e?.metaKey || e?.ctrlKey) {
    selection.has(card.key) ? selection.delete(card.key) : selection.add(card.key);
  } else selection = new Set([card.key]);
  focusKey = card.key;
  history.replaceState(null, '', `#${new URLSearchParams({ ...Object.fromEntries(Object.entries(scope()).filter(([k, v]) => v && k !== 'key')), key: card.key })}`);
  drawMain(allCards());
  drawDetail(allCards());
}

function dragCards(el, card) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    const keys = selection.has(card.key) ? [...selection] : [card.key];
    e.dataTransfer.setData('application/x-dashi-assets', JSON.stringify(keys));
    e.dataTransfer.effectAllowed = 'copyLink';
    document.body.classList.add('ah-dragging');
  });
  el.addEventListener('dragend', () => document.body.classList.remove('ah-dragging'));
}

/** Cards dropped on a collection are filed in it; on an ABCD type, sorted as it. */
function dropOn(e, { coll, abcd }) {
  const raw = e.dataTransfer.getData('application/x-dashi-assets');
  if (!raw || !canEdit) return;
  e.preventDefault();
  const keys = JSON.parse(raw);
  const cards = allCards().filter((c) => keys.includes(c.key));
  for (const c of cards) {
    const it = ensureItem(hub, c, me?.id);
    if (coll && !it.collectionIds.includes(coll)) it.collectionIds.push(coll);
    if (abcd) it.abcd = abcd;
    touch(hub, it, me?.id);
  }
  const n = cards.length;
  toast(coll ? t('assets.main.nInCollection', { n, name: hub.collections[coll]?.name }) : t('assets.main.nSortedAs', { n, type: abcdById[abcd]?.label }));
  save(coll ? `filed ${n} in “${hub.collections[coll]?.name}”` : `sorted ${n} as ${abcdById[abcd]?.label}`);
}

/**
 * A tile's picture: the image itself, a person's photo, a small drawing of
 * a map, a few lines of a document or note, or a stand-in nature scene in
 * the asset's ABCD colour.
 */
const plainText = (s) => String(s ?? '').replace(/[#*_>`~|[\]]/g, ' ').replace(/\s+/g, ' ').trim();
function Thumb(card, size = 'tile') {
  const abcd = abcdById[card.abcd];
  const colour = abcd?.color ?? '#7f8ba3';
  const el = h('div', { class: `ah-thumb t-${size}`, style: `--abcd:${colour}` }, icon(card.icon, size === 'tile' ? 30 : 18));
  // A story card shows as itself: its picture, title and subtitle (alpha 0.3).
  if (card.source === 'story' && card.item) {
    const st = storyOf(card.item);
    if (st.images[0]) {
      el.replaceChildren(h('img', { src: st.images[0].url, alt: '', loading: 'lazy', draggable: false }));
      if (size === 'tile') { el.classList.add('photo'); el.append(h('span', { class: 'ah-thumb-badge' }, icon('story', 14))); }
      return el;
    }
    if (size !== 'tile') return el;
    el.classList.add('text');
    el.replaceChildren(h('div', { class: 'ah-page' }, h('span', {}, [st.subtitle, st.body].filter(Boolean).join(' · ').slice(0, 260))));
    return el;
  }
  const picture = (src) => el.replaceChildren(h('img', { src, alt: '', loading: 'lazy', draggable: false,
    onerror: (e) => { const fb = standIn(card.key, colour); if (e.target.src !== fb && !e.target.src.startsWith('data:image/svg')) e.target.src = fb; } }));
  const chosen = card.photoId && photoById[card.photoId];
  if (chosen) { picture(card.thumb); el.classList.add('photo'); el.title = photoCredit(chosen); return el; }
  if (card.thumb) { picture(card.thumb); return el; }
  if (card.sensitivity === 'restricted' && card.file) { el.replaceChildren(icon('lock', size === 'tile' ? 26 : 16)); return el; }
  if (card.file && card.group === 'image') {
    mediaUrl(card.file.mediaId).then((url) => { if (url) picture(url); }).catch(() => {});
    return el;
  }
  if (size !== 'tile') return el;
  if (card.file && card.group === 'pdf') {
    el.classList.add('pdf');
    mediaUrl(card.file.mediaId).then((url) => url && pdfFirstPage(url, 200)).then((src) => { if (src) picture(src); }).catch(() => {});
  }
  if (card.source === 'map' && docs.mapContents?.[card.ref?.id]) {
    el.classList.add('map');
    MiniMap(docs.mapContents[card.ref.id], { width: 240, height: 150, label: card.title }).then((s) => el.replaceChildren(s)).catch(() => {});
    return el;
  }
  if (card.source === 'actor') {
    const agent = card.icon === 'agent';
    el.classList.add('note', agent ? 'agent' : 'actor');
    el.replaceChildren(h('div', { class: 'ah-sticky' }, h('strong', {}, card.title), card.description && h('span', {}, card.description)));
    return el;
  }
  const words = plainText(card.text || card.description);
  if (words.length > 40 && ['note', 'library', 'link', 'episode'].includes(card.source)) {
    el.classList.add('text');
    el.replaceChildren(h('div', { class: 'ah-page' }, h('span', {}, words.slice(0, 260))));
    return el;
  }
  el.classList.add('art');
  // About half the stand-ins are a photo from the library, for variety.
  const photo = photoOrNull(card.key);
  picture(photo ? photoThumb(photo) : standIn(card.key, colour));
  if (photo) { el.classList.add('photo'); el.title = photoCredit(photo); }
  el.append(h('span', { class: 'ah-thumb-badge' }, icon(card.icon, 14)));
  return el;
}

function TileView(list) {
  return h('div', { class: `ah-tiles size-${prefs.size}`, role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': t('assets.main.assets') }, list.map((c) => {
    const abcd = abcdById[c.abcd];
    const el = h('div', { class: `ah-tile${selection.has(c.key) ? ' on' : ''}${c.missing ? ' missing' : ''}`, role: 'option', tabindex: 0, 'aria-selected': String(selection.has(c.key)),
      onclick: (e) => select(c, e), ondblclick: () => openCard(c), onkeydown: (e) => { if (e.key === 'Enter') openCard(c); if (e.key === ' ') { e.preventDefault(); select(c, { ctrlKey: true }); } } },
      Thumb(c),
      h('div', { class: 'ah-tile-body' },
        h('strong', { class: 'ah-tile-title', title: c.title }, c.title),
        h('span', { class: 'ah-tile-sub' }, [c.kindLabel, c.sub, c.file ? prettySize(c.file.size) : null].filter(Boolean).join(' · ')),
        h('div', { class: 'ah-tile-meta' },
          abcd && h('span', { class: 'ah-chip', style: `--c:${abcd.color}` }, abcd.short),
          c.sensitivity === 'restricted' && h('span', { class: 'ah-chip lock', title: t('assets.main.restricted') }, icon('lock', 11)),
          c.collectionIds.slice(0, 2).map((id) => hub.collections[id] && h('span', { class: 'ah-chip coll', style: `--c:${hub.collections[id].color ?? '#999'}` }, hub.collections[id].name)),
          c.tags.slice(0, 2).map((tt) => h('span', { class: 'ah-chip tag' }, `#${tt}`)))),
      c.pinned && h('span', { class: 'ah-pin', title: t('assets.main.pinned') }, icon('pin', 12)));
    dragCards(el, c);
    return el;
  }));
}

function ListView(list) {
  return h('div', { class: 'ah-listwrap' }, h('table', { class: 'table table-sm ah-list' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, t('assets.main.title')), h('th', {}, t('assets.main.type')), h('th', {}, t('assets.main.abcd')), h('th', {}, t('assets.main.collectionsAndTags')), h('th', {}, t('assets.main.size')), h('th', {}, t('assets.main.changed')))),
    h('tbody', {}, list.map((c) => {
      const abcd = abcdById[c.abcd];
      const tr = h('tr', { class: selection.has(c.key) ? 'on' : '', tabindex: 0, onclick: (e) => select(c, e), ondblclick: () => openCard(c), onkeydown: (e) => { if (e.key === 'Enter') openCard(c); } },
        h('td', {}, Thumb(c, 'row')),
        h('td', { class: 'ah-list-title' }, h('strong', {}, c.title), c.sub && h('small', {}, c.sub)),
        h('td', {}, c.kindLabel),
        h('td', {}, abcd ? h('span', { class: 'ah-chip', style: `--c:${abcd.color}` }, abcd.short) : h('span', { class: 'muted' }, '—')),
        h('td', {}, h('div', { class: 'ah-tile-meta' }, c.collectionIds.map((id) => hub.collections[id] && h('span', { class: 'ah-chip coll', style: `--c:${hub.collections[id].color ?? '#999'}` }, hub.collections[id].name)), c.tags.map((tt) => h('span', { class: 'ah-chip tag' }, `#${tt}`)))),
        h('td', { class: 'num' }, c.file ? prettySize(c.file.size) : ''),
        h('td', { class: 'muted' }, ago(c.updatedAt)));
      dragCards(tr, c);
      return tr;
    }))));
}

/**
 * The asset map opens as a zoomable sunburst (PR 10): all assets in the
 * centre, then the six ABCD types, then collections (or the first tag),
 * then the assets themselves. Click a ring to zoom in, the centre to step
 * out, an asset to open it. "Arrange" is the wedge map below, for sorting
 * and linking by hand.
 */
function MapView(list, cards) {
  // Alpha 0.4: the wheel and list (the old sunburst's place) or the icicle; Arrange as before.
  const mode = prefs.mapMode === 'arrange' ? 'arrange' : prefs.mapMode === 'icicle' ? 'icicle' : 'wheel';
  const groupBy = prefs.mapGroup === 'filed' ? 'filed' : 'home';
  const by = prefs.mapSize === 'links' ? 'links' : 'count';
  const seg = (items, cur, set) => h('div', { class: 'device-toggle xs', role: 'radiogroup' }, items.map(([id, label]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === id), class: cur === id ? 'on' : '', onclick: () => { set(id); savePrefs(); drawMain(allCards()); } }, label)));
  const bar = h('div', { class: 'ah-map-bar' },
    seg([['wheel', t('assets.main.wheel')], ['icicle', t('assets.main.icicle')], ['arrange', t('assets.main.arrange')]], mode, (v) => { prefs.mapMode = v; }),
    mode !== 'arrange' && h('span', { class: 'ah-map-size' }, h('span', { class: 'muted small' }, t('assets.main.groupBy')), seg([['home', t('assets.main.whereItLives')], ['filed', t('assets.main.collectionOrTag')]], groupBy, (v) => { prefs.mapGroup = v; sunFocus = sunFocus.slice(0, 1); })),
    mode !== 'arrange' && h('span', { class: 'ah-map-size' }, h('span', { class: 'muted small' }, t('assets.main.sizeBy')), seg([['count', t('assets.main.count')], ['links', t('assets.main.links')]], by, (v) => { prefs.mapSize = v; })),
    h('span', { class: 'muted small ah-map-hint' }, mode === 'wheel' ? t('assets.main.clickAWedgeToOpen') : mode === 'icicle' ? t('assets.main.clickABarToOpen') : t('assets.main.dragToSortOrGrab')));
  if (mode === 'arrange') return h('div', { class: 'ah-mapview' }, bar, AssetMap(list));
  const linksOf = (c) => (c.item?.related ?? []).length + list.filter((x) => x.item?.related?.includes(c.key)).length;
  const filedIn = (c) => (c.collectionIds[0] && hub.collections[c.collectionIds[0]] ? hub.collections[c.collectionIds[0]].name : c.tags[0] ? `#${c.tags[0]}` : t('assets.main.notFiled'));
  const groupOf = groupBy === 'home' ? homeOf : filedIn;
  const kinds = [...ABCD, { id: 'none', label: t('assets.main.notYetSorted'), color: '#8a93a8' }];
  const data = { name: t('assets.main.allAssets'), children: kinds.map((k) => {
    const mine = list.filter((c) => (c.abcd ?? 'none') === k.id);
    const groups = new Map();
    for (const c of mine) { const g = groupOf(c); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
    const leaf = (c) => ({ name: c.title, key: c.key, kind: k.id, what: c.kindLabel, home: homeOf(c), value: by === 'links' ? 1 + linksOf(c) : 1 });
    // Nothing filed in this type? Its assets sit straight under it, without a "Not filed" ring.
    const only = groups.size === 1 && groups.has(t('assets.main.notFiled'));
    return { name: k.label, kind: k.id, color: k.color, children: only ? mine.map(leaf) : [...groups].map(([name, cs]) => ({ name, kind: k.id, children: cs.map(leaf) })) };
  }).filter((k) => k.children.length) };
  const kindColor = Object.fromEntries(kinds.map((k) => [k.id, k.color]));
  const kindOfLabel = Object.fromEntries(kinds.map((k) => [k.label, k.id]));
  // Zoomed into one type: offer to arrange it by hand, with the burst into its wedge.
  const arrangeBtn = h('button', { type: 'button', class: 'btn btn-sm ah-sb-arrange', hidden: true }, icon('mapTrifold', 14), h('span', {}));
  const showArrange = (path) => {
    const kind = kindOfLabel[path[0]];
    arrangeBtn.hidden = !kind || kind === 'none';
    if (arrangeBtn.hidden) return;
    arrangeBtn.lastChild.textContent = t('assets.main.arrangeByHand', { what: path[0].toLowerCase() });
    arrangeBtn.onclick = () => { prefs.mapMode = 'arrange'; savePrefs(); mapFocus = kind; mapEmerge = true; drawMain(allCards()); };
  };
  showArrange(sunFocus);
  bar.append(arrangeBtn);
  return h('div', { class: 'ah-mapview' }, bar, AssetMapView({
    data, mode, focus: sunFocus, picked: focusKey,
    color: (kind) => kindColor[kind] ?? '#8a93a8',
    onFocus: (path) => { sunFocus = path; showArrange(path); },
    // Opening an asset shows it beside the map, and the map stays where it is.
    onPick: (leaf) => {
      const c = list.find((x) => x.key === leaf.key);
      if (!c) return;
      selection = new Set([c.key]);
      focusKey = c.key;
      history.replaceState(null, '', `#${new URLSearchParams({ ...Object.fromEntries(Object.entries(scope()).filter(([k, v]) => v && k !== 'key')), key: c.key })}`);
      // The detail panel changes height; keep the page (and so the map) where it was.
      const y = scrollY;
      drawDetail(allCards());
      if (scrollY !== y) scrollTo({ top: y });
    },
  }));
}
let sunFocus = [];   // the names from the centre to the ring the asset sunburst is zoomed into

/**
 * The asset map (alpha 0.2): six ABCD wedges around the organisation.
 *
 *   Overview   each wedge shows its count and a few leading assets (the most
 *              connected), never a crowd of dots. Click a wedge to open it.
 *   One wedge  every asset of that type, fanned out in calm rows. The other
 *              five types sit along the top: drop an asset on one to re-sort it.
 *
 * Everywhere: drag an asset into another wedge to sort it; grab the small
 * ring on an asset's right and drop it on another asset to link them (like
 * a connector on the mapper); + adds an asset of that type.
 */
let mapFocus = null;   // the ABCD type opened, or null for all six
let mapEmerge = false; // just opened (or closed) a wedge: let the next view grow in
const quietMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * Open a wedge (or go back to all six) the way the sunburst does: the wedge
 * bursts outward to fill the map, then its assets emerge one after another.
 */
function burstTo(svgEl, type, wg = null) {
  const go = () => { mapFocus = type; mapEmerge = true; drawMain(allCards()); };
  if (quietMotion() || !svgEl.isConnected) { go(); return; }
  svgEl.classList.add('bursting');
  wg?.classList.add('burst');
  setTimeout(go, 380);
}
function AssetMap(list) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v); parent?.append(n); return n; };
  if (mapFocus && !abcdById[mapFocus]) mapFocus = null;
  const W = mapFocus ? 900 : 820, H = mapFocus ? 380 : 760;
  const svgEl = el('svg', { viewBox: `0 0 ${W} ${H}`, class: `ah-map ah-map2${mapFocus ? ' focused' : ''}${mapEmerge && !quietMotion() ? ' emerging' : ''}`, role: 'group', 'aria-label': mapFocus ? t('assets.main.assetMap', { label: abcdById[mapFocus].label }) : t('assets.main.assetMapTheSixAbcd') });
  const defs = el('defs', {}, svgEl);
  ABCD.forEach((x) => {
    const g = el('radialGradient', { id: `ahg-${x.id}`, cx: '50%', cy: mapFocus ? '100%' : '50%', r: mapFocus ? '95%' : '55%' }, defs);
    // As bold as the sunburst's rings (PR 10 touch-up); the fanned-out view stays lighter, under its assets.
    el('stop', { offset: '0%', 'stop-color': x.color, 'stop-opacity': mapFocus ? '0.10' : '0.78' }, g);
    el('stop', { offset: '100%', 'stop-color': x.color, 'stop-opacity': mapFocus ? '0.32' : '1' }, g);
  });
  mapEmerge = false;
  let pillN = 0;
  // Lines sit over the wedges (they were hidden under the bold fills) and under the assets.
  const layer = el('g', { class: 'ah-layer' }, svgEl);
  const lines = el('g', { class: 'ah-lines' }, svgEl);
  const nodes = el('g', { class: 'ah-nodes' }, svgEl);
  const pos = new Map();
  const byType = (tt) => list.filter((c) => (c.abcd ?? 'none') === tt);
  // Every connection the map can draw: links made here, and the relationships drawn between actors on the ecosystem maps.
  const byKey = new Map(list.map((c) => [c.key, c]));
  const conns = [];
  { const seen = new Set();
    const add = (a, b, kind) => { const id = [a, b].sort().join('|'); if (a === b || !byKey.has(a) || !byKey.has(b) || seen.has(id)) return; seen.add(id); conns.push({ a, b, kind }); };
    for (const c of list) for (const k of c.item?.related ?? []) add(c.key, k, 'related');
    const end = (x) => (typeof x === 'object' && x ? x.actorId : x);
    for (const [mapId, content] of Object.entries(docs.mapContents ?? {})) for (const cn of Object.values(content?.connectors ?? {})) add(`actor:${mapId}/${end(cn.from ?? cn.source)}`, `actor:${mapId}/${end(cn.to ?? cn.target)}`, 'map'); }
  const degree = new Map();
  for (const { a, b } of conns) { degree.set(a, (degree.get(a) ?? 0) + 1); degree.set(b, (degree.get(b) ?? 0) + 1); }
  const linksOf = (c) => degree.get(c.key) ?? 0;
  const lead = (cs, n) => [...cs].sort((a, b) => linksOf(b) - linksOf(a) || (b.item?.updatedAt ?? '').localeCompare(a.item?.updatedAt ?? '')).slice(0, n);
  const svgPoint = (e) => { const r = svgEl.getBoundingClientRect(); const vb = svgEl.viewBox.baseVal; return { x: ((e.clientX - r.left) / r.width) * vb.width, y: ((e.clientY - r.top) / r.height) * vb.height }; };
  const short = (tt, n = mapFocus ? 20 : 15) => (tt.length > n ? `${tt.slice(0, n - 1)}…` : tt);

  /* ---------- an asset, as a pill with a link ring */
  function Pill(c, x, y, { quiet = false } = {}) {
    pos.set(c.key, { x, y });
    const colour = abcdById[c.abcd]?.color ?? '#8a93a8';
    const label = short(c.title);
    const w = Math.max(70, label.length * 7.6 + 38);
    const g = el('g', { class: `ah-node ah-pill${selection.has(c.key) ? ' on' : ''}${quiet ? ' quiet' : ''}`, transform: `translate(${x},${y})`, style: `--i:${pillN++}`, tabindex: 0, role: 'button', 'aria-label': `${c.title}, ${c.kindLabel}`, 'data-key': c.key }, nodes);
    el('rect', { x: -w / 2, y: -15, width: w, height: 30, rx: 15, class: 'ah-node-box', style: `--c:${colour}` }, g);
    el('circle', { cx: -w / 2 + 15, cy: 0, r: 5.5, class: 'ah-node-dot', style: `fill:${colour}` }, g);
    el('text', { x: -w / 2 + 27, y: 4.5, class: 'ah-node-label' }, g).textContent = label;
    const ring = canEdit ? el('circle', { cx: w / 2 + 2, cy: 0, r: 7, class: 'ah-link-ring' }, g) : null;
    if (ring) el('title', {}, ring).textContent = t('assets.main.dragToAnotherAssetTo');
    el('title', {}, g).textContent = `${c.title} · ${c.kindLabel}${linksOf(c) ? ` · ${t('assets.count.links', { n: linksOf(c) })}` : ''}`;
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter') select(c, e); });
    g.addEventListener('pointerdown', (e) => (e.target === ring ? linkDrag(e, c, g) : moveDrag(e, c, g)));
    return g;
  }

  /* ---------- grab-and-link */
  function linkDrag(e, c, g) {
    e.preventDefault(); e.stopPropagation();
    const from = pos.get(c.key);
    const band = el('path', { class: 'ah-band' }, lines);
    g.setPointerCapture(e.pointerId);
    svgEl.classList.add('linking');
    const targetAt = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.ah-node[data-key]');
    const move = (ev) => {
      const q = svgPoint(ev);
      const mx = (from.x + q.x) / 2, my = Math.min(from.y, q.y) - 40;
      band.setAttribute('d', `M${from.x},${from.y} Q${mx},${my} ${q.x},${q.y}`);
      nodes.querySelectorAll('.ah-node.target').forEach((n) => n.classList.remove('target'));
      const tt = targetAt(ev);
      if (tt && tt !== g) tt.classList.add('target');
    };
    const up = (ev) => {
      g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
      svgEl.classList.remove('linking');
      band.remove();
      const tt = targetAt(ev);
      nodes.querySelectorAll('.ah-node.target').forEach((n) => n.classList.remove('target'));
      if (!tt || tt === g) return;
      const other = list.find((x) => x.key === tt.dataset.key);
      if (!other) return;
      const a = ensureItem(hub, c, me?.id), b = ensureItem(hub, other, me?.id);
      const linked = a.related.includes(other.key);
      a.related = linked ? a.related.filter((k) => k !== other.key) : [...a.related, other.key];
      b.related = linked ? b.related.filter((k) => k !== c.key) : [...new Set([...b.related, c.key])];
      touch(hub, a, me?.id); touch(hub, b, me?.id);
      toast(linked ? t('assets.main.unlinkedAnd', { title: c.title, title2: other.title }) : t('assets.main.linkedAnd', { title: c.title, title2: other.title }));
      save(`${linked ? 'unlinked' : 'linked'} “${c.title}” and “${other.title}”`, a.id);
    };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
  }

  /* ---------- drag to move or re-sort */
  function moveDrag(e, c, g) {
    e.preventDefault();
    const start = svgPoint(e), orig = { ...pos.get(c.key) };
    let moved = false;
    // Bring it to the front first: moving it in the page later would drop the pointer capture.
    if (nodes.lastChild !== g) nodes.append(g);
    g.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const q = svgPoint(ev);
      if (!moved && Math.hypot(q.x - start.x, q.y - start.y) < 4) return;
      if (!canEdit) return;
      moved = true;
      g.classList.add('dragging');
      const np = { x: Math.max(30, Math.min(W - 30, orig.x + q.x - start.x)), y: Math.max(16, Math.min(svgEl.viewBox.baseVal.height - 16, orig.y + q.y - start.y)) };
      pos.set(c.key, np);
      g.setAttribute('transform', `translate(${np.x},${np.y})`);
      const hot = dropType(np, ev);
      svgEl.querySelectorAll('[data-abcd]').forEach((w) => w.classList.toggle('hot', w.dataset.abcd === hot));
      wrap.querySelectorAll('[data-abcd-chip]').forEach((w) => w.classList.toggle('hot', w.dataset.abcdChip === hot));
      drawLines();
    };
    const up = (ev) => {
      g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
      svgEl.querySelectorAll('.hot').forEach((w) => w.classList.remove('hot'));
      wrap.querySelectorAll('.hot').forEach((w) => w.classList.remove('hot'));
      if (!moved) return select(c, e);
      const np = pos.get(c.key);
      const type = dropType(np, ev);
      if (type && type !== 'none' && type !== c.abcd) {
        const it = ensureItem(hub, c, me?.id);
        it.abcd = type;
        touch(hub, it, me?.id);
        toast(t('assets.main.isNow', { title: c.title, what: abcdById[type].label.toLowerCase() }));
        save(`sorted “${c.title}” as ${abcdById[type].label}`, c.key);
        return;
      }
      if (mapFocus) { (hub.positions[`focus:${mapFocus}`] ??= {})[c.key] = { x: Math.round(np.x), y: Math.round(np.y) }; save(); }
      else drawMain(allCards());
    };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
  }

  const drawLines = () => {
    lines.querySelectorAll('.ah-line').forEach((n) => n.remove());
    for (const { a, b, kind } of conns) {
      const p = pos.get(a), q = pos.get(b);
      if (!p || !q) continue;
      // Curves bow towards the middle, so lines between wedges don't cross the labels.
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      const [cx0, cy0] = mapFocus ? [W / 2, H + 200] : [W / 2, 360];
      const bx = mx + (cx0 - mx) * 0.25, by = my + (cy0 - my) * 0.25;
      const line = el('path', { d: `M${p.x},${p.y} Q${bx},${by} ${q.x},${q.y}`, class: `ah-line related${kind === 'map' ? ' map' : ''}` }, lines);
      el('title', {}, line).textContent = `${byKey.get(a).title} ↔ ${byKey.get(b).title}${kind === 'map' ? ` ${t('assets.main.onAnEcosystemMap')}` : ''}`;
    }
  };

  /* ---------- overview: six calm wedges */
  let dropType;
  const wrap = h('div', { class: 'ah-mapwrap ah-mapwrap2' });
  if (!mapFocus) {
    const cx = W / 2, cy = 350, R = 286, r0 = 78;
    const wedge = (i) => [(-90 + i * 60 - 30) * Math.PI / 180, (-90 + i * 60 + 30) * Math.PI / 180];
    const pt = (a, r) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const typeAt = (x, y) => {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r0 || d > R + 10) return 'none';
      let a = Math.atan2(y - cy, x - cx) * 180 / Math.PI + 90 + 30;
      a = ((a % 360) + 360) % 360;
      return ABCD[Math.floor(a / 60)]?.id ?? 'none';
    };
    dropType = (np) => typeAt(np.x, np.y);
    // Show connections at the top level: the strongest links between types
    // choose who leads each wedge first (up to three per wedge), then the
    // busiest assets fill what room is left.
    // Links across types first: they show how the wedges work together.
    const pairs = conns.map(({ a, b }) => [byKey.get(a), byKey.get(b)]).filter(([a, b]) => abcdById[a.abcd] && abcdById[b.abcd]);
    pairs.sort(([a, b], [c, d]) => ((c.abcd !== d.abcd) - (a.abcd !== b.abcd)) || (linksOf(c) + linksOf(d)) - (linksOf(a) + linksOf(b)));
    const featured = new Map(ABCD.map((x) => [x.id, []]));
    const room = (c) => featured.get(c.abcd).includes(c) || featured.get(c.abcd).length < 3;
    for (const [a, b] of pairs.slice(0, 60)) {
      if (!room(a) || !room(b)) continue;
      for (const c of [a, b]) if (!featured.get(c.abcd).includes(c)) featured.get(c.abcd).push(c);
    }
    const taken = [];
    const fits = (qx, qy, w, hh) => taken.every(([tx, ty, tw, th]) => Math.abs(tx - qx) * 2 >= tw + w || Math.abs(ty - qy) * 2 >= th + hh);
    ABCD.forEach((x, i) => {
      const [a0, a1] = wedge(i);
      const cs = byType(x.id);
      const gap = 0.012;
      const [x0, y0] = pt(a0 + gap, r0), [x1, y1] = pt(a0 + gap, R), [x2, y2] = pt(a1 - gap, R), [x3, y3] = pt(a1 - gap, r0);
      const wg = el('g', { class: 'ah-wedge2', 'data-abcd': x.id, style: `--c:${x.color}`, tabindex: 0, role: 'button', 'aria-label': t('assets.main.openAssets', { label: x.label, n: cs.length }) }, layer);
      el('path', { d: `M${x0},${y0} L${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 0 0 ${x0},${y0} Z`, class: 'ah-wedge-bg', fill: `url(#ahg-${x.id})` }, wg);
      const mid = (a0 + a1) / 2;
      // The name and count sit outside the ring, so the inside stays calm.
      const [lx, ly] = pt(mid, R + 26);
      const anchor = lx < cx - 30 ? 'end' : lx > cx + 30 ? 'start' : 'middle';
      const lab = el('text', { x: lx, y: ly + (ly < cy ? -4 : 14), class: 'ah-wedge-name', 'text-anchor': anchor }, wg);
      el('tspan', { class: 'ah-wedge-count' }, lab).textContent = `${cs.length} `;
      el('tspan', {}, lab).textContent = x.label;
      el('title', {}, wg).textContent = t('assets.main.clickToOpen', { label: x.label, hint: x.hint });
      // A clear way to add one of these.
      if (canEdit) {
        const [px, py] = pt(mid, r0 + 34);
        taken.push([px, py, 30, 30]);
        const add = el('g', { class: 'ah-wedge-add', transform: `translate(${px},${py})`, role: 'button', tabindex: 0, 'aria-label': t('assets.main.add3', { what: x.short.toLowerCase() }) }, wg);
        el('circle', { r: 12 }, add);
        el('path', { d: 'M-5,0 H5 M0,-5 V5' }, add);
        el('title', {}, add).textContent = t('assets.main.addTo', { label: x.label });
        add.addEventListener('click', (e) => { e.stopPropagation(); addAsset(x.id); });
      }
      wg.style.setProperty('--i', String(i));
      wg.addEventListener('click', (e) => { if (e.target.closest('.ah-wedge-add')) return; burstTo(svgEl, x.id, wg); });
      wg.addEventListener('keydown', (e) => { if (e.key === 'Enter') burstTo(svgEl, x.id, wg); });
      // A few leading assets in the outer band; the rest wait inside.
      // Up to three, wherever they fit without touching (nothing piles up).
      const top = [...featured.get(x.id), ...lead(cs.filter((c) => !featured.get(x.id).includes(c)), 3)].slice(0, 3);
      const span = a1 - a0;
      const cands = [];
      for (const rr of [R - 40, R - 92, R - 144]) for (const f of [0, -0.26, 0.26]) cands.push(pt(mid + f * span, rr));
      for (const c of top) {
        const w = Math.max(70, short(c.title).length * 7.6 + 38) + 18;
        const spot = cands.find(([qx, qy]) => fits(qx, qy, w, 34) && typeAt(qx - w / 2 + 10, qy) !== 'none' && typeAt(qx + w / 2 - 10, qy) === x.id && typeAt(qx - w / 2 + 10, qy) === x.id);
        if (!spot) continue;
        taken.push([spot[0], spot[1], w, 34]);
        Pill(c, spot[0], spot[1]);
      }
      const placed = top.filter((c) => pos.has(c.key)).length;
      if (cs.length > placed) {
        const [mx2, my2] = cands.find(([qx, qy]) => fits(qx, qy, 90, 22)) ?? pt(mid, R - 150);
        taken.push([mx2, my2, 90, 22]);
        const more = el('text', { x: mx2, y: my2 + 4, class: 'ah-more', 'text-anchor': 'middle' }, wg);
        more.textContent = t('assets.main.plusMore', { n: cs.length - placed });
      }
    });
    // The hub sits over the lines, so links between wedges pass behind it.
    const hubG = el('g', { class: 'ah-hub' });
    svgEl.insertBefore(hubG, nodes);
    el('circle', { cx, cy, r: r0 - 10, class: 'ah-core' }, hubG);
    el('text', { x: cx, y: cy - 2, class: 'ah-core-label', 'text-anchor': 'middle' }, hubG).textContent = short(org.name, 20);
    el('text', { x: cx, y: cy + 16, class: 'ah-core-sub', 'text-anchor': 'middle' }, hubG).textContent = t('assets.count.assets', { n: list.filter((c) => c.abcd).length });
    // Not yet sorted: a tray along the bottom, to drag into a wedge.
    const loose = byType('none');
    if (loose.length) {
      el('text', { x: 24, y: H - 52, class: 'ah-tray-label' }, layer).textContent = t('assets.main.notYetSortedDragInto', { n: loose.length });
      let x = 60;
      for (const c of loose.slice(0, 7)) { const w = Math.max(70, short(c.title).length * 7.6 + 38); if (x + w > W - 120) break; Pill(c, x + w / 2 - 36, H - 24, { quiet: true }); x += w + 14; }
      if (loose.length > 7) el('text', { x: W - 24, y: H - 20, class: 'ah-more', 'text-anchor': 'end' }, layer).textContent = t('assets.main.plusMoreInList', { n: loose.length - 7 });
    }
    wrap.append(svgEl, h('p', { class: 'ah-map-note' }, t('assets.main.linesShowWhatConnectsSolid')));
  } else {
    /* ---------- one wedge, fanned out */
    const x = abcdById[mapFocus];
    const cs = byType(mapFocus);
    const saved = hub.positions[`focus:${mapFocus}`] ?? {};
    dropType = (np, ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-abcd-chip]')?.dataset.abcdChip ?? null;
    // Calm rows, centred, curving gently like the wedge they came from.
    const shown = cs.slice(0, 140);
    const widths = shown.map((c) => Math.max(70, short(c.title).length * 7.6 + 38) + 22);
    const rows = [];
    let row = [], used = 0;
    shown.forEach((c, j) => { if (row.length && used + widths[j] > W - 80) { rows.push(row); row = []; used = 0; } row.push(j); used += widths[j]; });
    if (row.length) rows.push(row);
    const cx = W / 2, top = 64, step = 54;
    const fullH = Math.max(H, top + rows.length * step + 60);
    svgEl.setAttribute('viewBox', `0 0 ${W} ${fullH}`);
    el('path', { d: `M20,${fullH - 20} L20,70 Q${cx},-30 ${W - 20},70 L${W - 20},${fullH - 20} Z`, class: 'ah-fan', fill: `url(#ahg-${x.id})`, style: `--c:${x.color}` }, layer);
    rows.forEach((r, ri) => {
      const total = r.reduce((tt, j) => tt + widths[j], 0);
      let px = cx - total / 2;
      for (const j of r) {
        const c = shown[j];
        const mx = px + widths[j] / 2;
        const curve = ((mx - cx) / (W / 2)) ** 2 * 26;
        const sp = saved[c.key];
        Pill(c, sp?.x ?? mx - 4, sp?.y ?? top + ri * step + curve);
        px += widths[j];
      }
    });
    if (!cs.length) el('text', { x: cx, y: 300, class: 'ah-empty', 'text-anchor': 'middle' }, layer).textContent = t('assets.main.noYet', { what: x.label.toLowerCase(), hint: x.hint });
    const others = ABCD.filter((o) => o.id !== mapFocus);
    wrap.append(...[
      h('div', { class: 'ah-focus-bar' },
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => burstTo(svgEl, null) }, icon('chevronLeft', 14), t('assets.main.allSix')),
        h('span', { class: 'ah-focus-title', style: `--c:${x.color}` }, icon(x.icon, 16), h('strong', {}, x.label), h('small', {}, `${cs.length} · ${x.hint}`)),
        h('span', { class: 'spacer' }),
        canEdit && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => addAsset(mapFocus) }, icon('plus', 14), t('assets.main.add3', { what: x.short.toLowerCase() }))),
      h('div', { class: 'ah-chips', 'aria-label': t('assets.main.otherTypesDropAnAsset') }, others.map((o) =>
        h('button', { type: 'button', class: 'ah-chip', 'data-abcd-chip': o.id, style: `--c:${o.color}`, onclick: () => burstTo(svgEl, o.id) }, icon(o.icon, 13), o.label, h('small', {}, String(byType(o.id).length))))),
      svgEl,
      cs.length > shown.length && h('p', { class: 'ah-map-note' }, t('assets.main.showingOfNarrowWithA', { n: shown.length, n2: cs.length })),
      h('p', { class: 'ah-map-note' }, t('assets.main.dragToArrangeRememberedDrop'))].filter(Boolean));
  }
  drawLines();
  return wrap;
}

/** Add an asset straight onto the map: a note (a person, a group, a place…) or a link, already sorted. */
async function addAsset(abcd) {
  const x = abcdById[abcd];
  const v = await uiForm({ title: t('assets.main.addTo', { label: x.label }), ok: t('assets.main.add'), fields: [
    { name: 'title', label: t('assets.main.name'), required: true, placeholder: { individual: 'e.g. Marguerite, bannock and storytelling', association: 'e.g. Tuesday knitting circle', institution: 'e.g. St. Martha’s Hospital', physical: 'e.g. The community hall kitchen', economic: 'e.g. Saturday farmers’ market', cultural: 'e.g. Mi’kmaw language circle' }[abcd] },
    { name: 'text', label: t('assets.main.whatTheyBring'), type: 'textarea', rows: 3, placeholder: x.hint },
    { name: 'url', label: t('assets.main.webAddressOptional'), type: 'url', placeholder: 'https://' },
  ] });
  if (!v) return;
  const url = v.url?.trim();
  const it = newItem(hub, { kind: url ? 'link' : 'note', ...(url ? { url, description: v.text } : { text: v.text }), title: v.title.trim(), abcd, collectionIds: scope().coll ? [scope().coll] : [] }, me?.id);
  save(`added “${it.title}” to ${x.label}`, it.id);
  select(allCards().find((c) => c.key === it.id));
}

/* ------------------------------------------------------------------ bulk */
function BulkBar(cards) {
  const chosen = cards.filter((c) => selection.has(c.key));
  const own = chosen.filter((c) => c.item && c.item.kind !== 'ref');
  return h('div', { class: 'ah-bulk', role: 'toolbar', 'aria-label': t('assets.main.selectedAssets') },
    h('strong', {}, t('assets.main.selected', { n: chosen.length })),
    canEdit && [
      h('button', { class: 'btn btn-xs', onclick: () => bulkTag(chosen) }, icon('tag', 13), t('assets.main.tag')),
      Menu({ label: t('assets.main.addToCollection'), icon: 'folder', className: 'btn-xs', items: () => Object.values(hub.collections).length
        ? Object.values(hub.collections).map((c) => ({ label: c.name, onclick: () => { for (const x of chosen) { const it = ensureItem(hub, x, me?.id); if (!it.collectionIds.includes(c.id)) it.collectionIds.push(c.id); touch(hub, it, me?.id); } save(`filed ${chosen.length} in “${c.name}”`); } }))
        : [{ note: t('assets.main.noCollectionsYet') }, { label: t('assets.main.newCollection2'), onclick: () => newCollection(null, chosen) }] }),
      Menu({ label: t('assets.main.abcd'), icon: 'circlesThree', className: 'btn-xs', items: () => ABCD.map((x) => ({ label: x.label, onclick: () => { for (const c of chosen) { const it = ensureItem(hub, c, me?.id); it.abcd = x.id; touch(hub, it, me?.id); } save(`sorted ${chosen.length} as ${x.label}`); } })) }),
      own.length > 0 && h('button', { class: 'btn btn-xs btn-ghost text-error', onclick: () => removeItems(own) }, icon('trash', 13), t('assets.main.delete2', { n: own.length })),
    ],
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { selection = new Set(); render(); } }, t('assets.main.clear')));
}

async function bulkTag(chosen) {
  const v = await uiPrompt(t('assets.main.tags'), '', { title: t('assets.main.tagAssets', { n: chosen.length }), help: t('assets.main.separateTagsWithCommas'), ok: t('assets.main.addTags') });
  const tags = cleanTags(v);
  if (!tags.length) return;
  for (const c of chosen) { const it = ensureItem(hub, c, me?.id); it.tags = [...new Set([...it.tags, ...tags])]; touch(hub, it, me?.id); }
  save(`tagged ${chosen.length} with ${tags.map((tt) => `#${tt}`).join(' ')}`);
}
const cleanTags = (v) => String(v ?? '').split(',').map((tt) => tt.trim().toLowerCase().replace(/^#/, '').slice(0, 40)).filter(Boolean);

/* ------------------------------------------------------------------ detail */
function drawDetail(cards) {
  const card = focusKey && cards.find((c) => c.key === focusKey);
  const one = card && selection.size <= 1;
  detailEl.classList.toggle('focus', !!one);
  fill(detailEl, ...(one ? Detail(card) : Overview(cards)));
}

function Overview(cards) {
  const own = Object.values(hub.items).filter((i) => i.kind === 'file');
  const bytes = own.reduce((n, i) => n + (i.file?.size ?? 0), 0);
  const groups = FILE_GROUPS.map((g) => ({ ...g, n: own.filter((i) => g === FILE_GROUPS.find((x) => x.test(i.file?.type ?? '', i.file?.name ?? ''))).length })).filter((g) => g.n);
  const sorted = cards.filter((c) => c.abcd).length;
  return [
    h('h3', { class: 'ah-d-head' }, t('assets.main.atAGlance')),
    h('div', { class: 'ah-stats' },
      h('div', {}, h('strong', {}, String(cards.length)), h('span', {}, t('assets.main.assetsWord'))),
      h('div', {}, h('strong', {}, prettySize(bytes) || prettySize(0)), h('span', {}, t('assets.main.uploaded'))),
      h('div', {}, h('strong', {}, `${cards.length ? Math.round((sorted / cards.length) * 100) : 0}%`), h('span', {}, t('assets.main.sortedByAbcd')))),
    h('div', { class: 'ah-abcd-bar', role: 'img', 'aria-label': t('assets.main.assetsByAbcdType') }, ABCD.map((x) => {
      const n = cards.filter((c) => c.abcd === x.id).length;
      return n ? h('a', { href: `#abcd=${x.id}`, style: `flex:${n};background:${x.color}`, title: `${x.label}: ${n}` }) : null;
    })),
    groups.length ? h('ul', { class: 'ah-groups' }, groups.map((g) => h('li', {}, icon(g.icon, 15), g.label, h('span', {}, String(g.n))))) : null,
    h('h3', { class: 'ah-d-head' }, t('assets.main.recentActivity')),
    hub.activity.length
      ? h('ul', { class: 'ah-activity' }, hub.activity.slice(0, 14).map((a) => h('li', {}, Avatar(who(a.by) ?? { name: '?' }, 22), h('div', {}, h('span', {}, h('b', {}, who(a.by)?.name?.split(' ')[0] ?? t('assets.main.someone')), ' ', a.what), h('small', {}, ago(a.at))))))
      : h('p', { class: 'muted small' }, t('assets.main.uploadsFilingAndCommentsShow')),
    h('p', { class: 'ah-tip' }, icon('info', 14), h('span', {}, t('assets.main.tipShiftOrCtrlClick'))),
  ];
}

function Detail(c) {
  const it = c.item;
  const own = it && it.kind !== 'ref';
  const editable = canEdit;
  const field = (label, control) => h('label', { class: 'ah-field' }, h('span', {}, label), control);
  const change = (fn, what) => { const item = ensureItem(hub, c, me?.id); fn(item); touch(hub, item, me?.id); save(what, c.key); };
  const abcdNow = c.abcd;

  return [
    h('div', { class: 'ah-d-top' },
      h('span', { class: 'ah-d-kind' }, icon(c.icon, 15), c.kindLabel),
      h('span', { class: 'spacer' }),
      editable && h('button', { class: `btn btn-xs btn-ghost btn-square${c.pinned ? ' on' : ''}`, title: c.pinned ? t('assets.main.unpin') : t('assets.main.pinToTheTop'), 'aria-pressed': String(!!c.pinned), onclick: () => change((x) => { x.pinned = !x.pinned; }) }, icon('pin', 15)),
      h('button', { class: 'btn btn-xs btn-ghost btn-square', title: t('assets.main.close'), 'aria-label': t('assets.main.close'), onclick: () => { focusKey = null; selection = new Set(); go(Object.fromEntries(Object.entries(scope()).filter(([k, v]) => v && k !== 'key'))); } }, icon('close', 15))),
    Preview(c),
    c.source === 'story' ? null : own && editable
      ? h('input', { class: 'ah-d-title', value: c.title, 'aria-label': t('assets.main.title'), onchange: (e) => change((x) => { x.title = e.target.value.trim() || x.title; }, 'renamed an asset') })
      : h('h2', { class: 'ah-d-title static' }, c.title),
    c.missing && h('p', { class: 'alert alert-warning alert-soft small' }, t('assets.main.thisHasBeenRemovedWhere')),
    !own && !c.missing && c.href && h('p', { class: 'ah-d-src' }, t('assets.main.livesIn', { where: sourceById[c.source]?.label ?? 'Dashi' }), ' ', h('a', { href: c.href }, t('assets.main.openItThere'))),
    c.source !== 'story' && field(own ? t('assets.main.description') : t('assets.main.notesHere'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 3, disabled: !editable, placeholder: own ? t('assets.main.whatItIsAndWhy') : t('assets.main.whatThisMeansForYour'), value: it?.description ?? (own ? '' : ''),
      onchange: (e) => change((x) => { x.description = e.target.value; }, 'added notes') })),
    !own && c.description && h('p', { class: 'ah-d-desc' }, c.description),
    c.source === 'story' && own && editable && h('button', { class: 'btn btn-sm w-full', onclick: () => editStory(c.item) }, icon('pencil', 14), t('assets.main.editStoryCard')),
    c.text != null && own && c.source !== 'story' && field(t('assets.main.note'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 6, disabled: !editable, value: c.text, onchange: (e) => change((x) => { x.text = e.target.value; }) })),
    h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.abcdType')),
      h('div', { class: 'ah-abcd-pick', role: 'radiogroup', 'aria-label': t('assets.main.abcdType') }, ABCD.map((x) =>
        h('button', { type: 'button', role: 'radio', class: abcdNow === x.id ? 'on' : '', 'aria-checked': String(abcdNow === x.id), disabled: !editable, style: `--c:${x.color}`, title: x.hint,
          onclick: () => change((y) => { y.abcd = abcdNow === x.id ? null : x.id; }, `sorted “${c.title}” as ${x.label}`) }, icon(x.icon, 14), x.short)))),
    h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.tags')), TagEditor(c, editable, change)),
    h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.collections')),
      h('div', { class: 'ah-chips-wrap' },
        Object.values(hub.collections).sort((a, b) => a.name.localeCompare(b.name)).map((col) => {
          const on = c.collectionIds.includes(col.id);
          return h('button', { type: 'button', class: `ah-chip coll toggle${on ? ' on' : ''}`, style: `--c:${col.color ?? '#999'}`, disabled: !editable, 'aria-pressed': String(on),
            onclick: () => change((x) => { x.collectionIds = on ? x.collectionIds.filter((id) => id !== col.id) : [...x.collectionIds, col.id]; }, on ? null : `filed “${c.title}” in “${col.name}”`) }, col.name);
        }),
        editable && h('button', { type: 'button', class: 'ah-chip add', onclick: () => newCollection(null, [c]) }, icon('plus', 11), t('assets.main.new')))),
    h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.sensitivity')),
      h('div', { class: 'segmented ah-seg' }, SENSITIVITY.map((x) => h('button', { type: 'button', class: c.sensitivity === x.id ? 'on' : '', disabled: !editable, title: x.hint, 'aria-pressed': String(c.sensitivity === x.id),
        onclick: () => change((y) => { y.sensitivity = x.id; }, `marked “${c.title}” ${x.label.toLowerCase()}`) }, icon(x.icon, 13), x.label)))),
    own && Meta(c, editable, change),
    Related(c, editable, change),
    Comments(c, editable),
    h('dl', { class: 'ah-info' },
      c.file && [h('dt', {}, t('assets.main.file')), h('dd', {}, `${c.file.name} · ${prettySize(c.file.size)}`)],
      it?.createdAt && [h('dt', {}, t('assets.main.added')), h('dd', {}, `${ago(it.createdAt)}${who(it.createdBy) ? ` by ${who(it.createdBy).name}` : ''}`)],
      c.updatedAt && [h('dt', {}, t('assets.main.changed')), h('dd', {}, `${ago(c.updatedAt)}${who(c.by) ? ` by ${who(c.by).name}` : ''}`)]),
    h('div', { class: 'ah-d-actions' },
      c.file && h('button', { class: 'btn btn-sm', onclick: async () => { const url = await mediaUrl(c.file.mediaId); if (url) window.open(c.group === 'image' || c.group === 'pdf' || c.group === 'audio' || c.group === 'video' ? url : `${url}${url.startsWith('blob:') ? '' : '?download'}`, '_blank', 'noopener'); } }, icon('download', 15), t('assets.main.open')),
      c.url && h('a', { class: 'btn btn-sm', href: c.url, target: '_blank', rel: 'noopener noreferrer' }, icon('link', 15), t('assets.main.visit')),
      c.href && !c.url && !own && h('a', { class: 'btn btn-sm', href: c.href }, icon('arrowsIn', 15), t('assets.main.openInDashi')),
      editable && own && h('button', { class: 'btn btn-sm btn-ghost text-error', onclick: () => removeItems([c]) }, icon('trash', 15), t('assets.main.delete')),
      editable && !own && it && h('button', { class: 'btn btn-sm btn-ghost', title: t('assets.main.forgetTheTagsCollectionsAnd'), onclick: async () => {
        if (!(await uiConfirm(t('assets.main.forgetYourNotesTagsAnd'), { danger: false, ok: t('assets.main.forgetThem') }))) return;
        delete hub.items[it.id];
        save('cleared notes on an asset');
      } }, t('assets.main.forgetNotes'))),
  ];
}

function Preview(c) {
  const box = h('div', { class: 'ah-preview' });
  const abcd = abcdById[c.abcd];
  box.style.setProperty('--abcd', abcd?.color ?? '#8a93a8');
  const plain = () => box.replaceChildren(h('div', { class: 'ah-preview-icon' }, icon(c.icon, 44)));
  if (c.sensitivity === 'restricted' && c.file) {
    box.replaceChildren(h('div', { class: 'ah-preview-icon' }, icon('lock', 36), h('small', {}, t('assets.main.restrictedOpenItOnPurpose'))));
    return box;
  }
  if (c.thumb && !c.photoId) { box.replaceChildren(h('img', { src: c.thumb, alt: '' })); return box; }
  if (c.source === 'story' && c.item) {
    box.classList.add('story');
    box.replaceChildren(StoryCard(storyOf(c.item)));
    return box;
  }
  if (c.file) {
    plain();
    mediaUrl(c.file.mediaId).then((url) => {
      if (!url) return box.replaceChildren(h('div', { class: 'ah-preview-icon' }, icon('warn', 36), h('small', {}, t('assets.main.theFileIsNoLonger'))));
      if (c.group === 'image') box.replaceChildren(h('img', { src: url, alt: c.item?.meta?.alt ?? '' }));
      else if (c.group === 'audio') box.replaceChildren(h('audio', { src: url, controls: true, preload: 'metadata' }));
      else if (c.group === 'video') box.replaceChildren(h('video', { src: url, controls: true, preload: 'metadata' }));
      else if (c.group === 'pdf') pdfFirstPage(url, 320).then((src) => { if (src) { box.classList.add('page'); box.replaceChildren(h('img', { src, alt: t('assets.main.firstPageOf', { title: c.title }) })); } });
    }).catch(() => {});
    return box;
  }
  if (c.source === 'map' && docs.mapContents?.[c.ref?.id]) {
    plain();
    MiniMap(docs.mapContents[c.ref.id], { width: 300, height: 190, label: c.title }).then((s) => { box.classList.add('map'); box.replaceChildren(s); }).catch(() => {});
    return box;
  }
  // Everything else shows the same picture as its tile (a link's photo or
  // stand-in, a note's page, a sticky), so the panel matches what was clicked.
  const tile = Thumb(c, 'tile');
  tile.classList.add('ah-preview-tile');
  const photo = tile.classList.contains('photo') && ((c.photoId && photoById[c.photoId]) || photoOrNull(c.key));
  if (photo) tile.querySelector('img')?.setAttribute('src', photoUrl(photo));
  let host = '';
  if (c.url) try { host = new URL(c.url, location.href).hostname.replace(/^www\./, ''); } catch { /* not a URL */ }
  box.classList.add('art');
  // (replaceChildren would print a bare false, so leave the missing parts out.)
  box.replaceChildren(...[tile,
    host && h('a', { class: 'ah-preview-host', href: c.url, target: '_blank', rel: 'noopener' }, icon('link', 13), host),
    photo && h('small', { class: 'ah-photo-credit' }, photoCredit(photo))].filter(Boolean));
  return box;
}

/** What an asset says, for the tag suggester. */
const cardText = (c) => [c.title, c.description, c.sub, c.kindLabel].filter(Boolean).join('. ');
function TagEditor(c, editable, change) {
  const cards = allCards();
  const known = tagCounts(cards).map((tt) => tt.tag);
  const listId = `ah-tags-${Math.random().toString(36).slice(2, 7)}`;
  const input = h('input', { class: 'ah-tag-input', placeholder: t('assets.main.addATag'), list: listId, 'aria-label': t('assets.main.addATag'), disabled: !editable,
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const tags = cleanTags(input.value);
        if (tags.length) change((x) => { x.tags = [...new Set([...x.tags, ...tags])]; }, `tagged “${c.title}” ${tags.map((tt) => `#${tt}`).join(' ')}`);
      }
    } });
  const box = h('div', { class: 'ah-tagbox' },
    c.tags.map((tt) => h('span', { class: 'ah-chip tag' }, `#${tt}`, editable && h('button', { type: 'button', 'aria-label': t('assets.main.remove', { tag: tt }), onclick: () => change((x) => { x.tags = x.tags.filter((y) => y !== tt); }) }, '×'))),
    (c.tagsFrom ?? []).filter((tt) => !c.tags.includes(tt)).map((tt) => h('span', { class: 'ah-chip tag from', title: t('assets.main.fromTheLibrary') }, `#${tt}`)),
    editable && input,
    h('datalist', { id: listId }, known.map((tt) => h('option', { value: tt }))));
  if (!editable) return box;
  const vocab = tagVocab(cards.filter((x) => x.key !== c.key).map((x) => ({ text: cardText(x), tags: [...x.tags, ...(x.tagsFrom ?? [])] })));
  return h('div', {}, box, TagSuggest({ text: cardText(c), have: [...c.tags, ...(c.tagsFrom ?? [])], vocab,
    onAdd: (tag) => change((x) => { x.tags = [...new Set([...x.tags, tag])]; }, `tagged “${c.title}” #${tag}`) }));
}

function Meta(c, editable, change) {
  const m = c.item.meta ?? {};
  const row = (key, label, type = 'text') => h('label', { class: 'ah-meta-row' }, h('span', {}, label),
    h('input', { class: 'input input-xs', type, value: m[key] ?? '', disabled: !editable, onchange: (e) => change((x) => { x.meta = { ...x.meta, [key]: e.target.value.trim() }; }) }));
  return h('details', { class: 'ah-meta' }, h('summary', {}, t('assets.main.metadata')),
    row('creator', t('assets.main.madeBy')), row('date', t('assets.main.date'), 'date'), row('source', t('assets.main.sourceOrOwner')), row('licence', t('assets.main.licenceOrPermission')),
    row('location', t('assets.main.place')), row('language', t('assets.main.language')), c.group === 'image' && row('alt', t('assets.main.altText')));
}

function Related(c, editable, change) {
  const cards = allCards();
  const rel = (c.item?.related ?? []).map((k) => cards.find((x) => x.key === k)).filter(Boolean);
  const back = cards.filter((x) => x.item?.related?.includes(c.key) && !rel.includes(x));
  return h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.related', { num: String(rel.length + back.length) })),
    h('ul', { class: 'ah-related' }, [...rel, ...back].map((x) => h('li', {},
      h('button', { type: 'button', class: 'ah-rel', onclick: () => select(x) }, icon(x.icon, 14), h('span', {}, x.title), h('small', {}, x.kindLabel)),
      editable && rel.includes(x) && h('button', { type: 'button', class: 'ah-x', 'aria-label': t('assets.main.unlink', { title: x.title }), onclick: () => change((y) => { y.related = y.related.filter((k) => k !== x.key); }) }, '×')))),
    editable && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => linkPicker(c, change) }, icon('plus', 13), t('assets.main.linkAnotherAsset')));
}

async function linkPicker(c, change) {
  const cards = allCards().filter((x) => x.key !== c.key);
  let q = '';
  const chosen = new Set(c.item?.related ?? []);
  const list = h('ul', { class: 'pick-list' });
  const draw = () => list.replaceChildren(...searchCards(cards, q).slice(0, 50).map((x) => h('li', {},
    h('button', { type: 'button', class: `pick-row${chosen.has(x.key) ? ' on' : ''}`, onclick: () => { chosen.has(x.key) ? chosen.delete(x.key) : chosen.add(x.key); draw(); } },
      icon(x.icon, 16), h('span', { class: 'pick-text' }, h('strong', {}, x.title), h('small', {}, [x.kindLabel, x.sub].filter(Boolean).join(' · '))),
      h('span', { class: 'pick-state' }, chosen.has(x.key) ? [icon('check', 14), ` ${t('assets.main.linked')}`] : t('assets.main.link'))))));
  draw();
  const { uiPanel } = await import('../ui/dialog.js');
  const ok = await uiPanel({ title: t('assets.main.linkAssetsTo', { title: c.title }), ok: t('assets.main.save'), cancel: t('assets.main.cancel'), message: t('assets.main.relatedAssetsShowOnEach'),
    build: () => h('div', { class: 'pick' }, h('input', { class: 'input input-sm w-full', type: 'search', placeholder: t('assets.main.findAnAsset'), oninput: (e) => { q = e.target.value; draw(); } }), list) });
  if (ok) change((x) => { x.related = [...chosen]; }, `linked assets to “${c.title}”`);
}

function Comments(c, editable) {
  const list = c.item?.comments ?? [];
  const box = h('textarea', { class: 'textarea textarea-sm w-full', rows: 2, placeholder: t('assets.main.saySomethingAboutThisAsset') });
  return h('div', { class: 'ah-field' }, h('span', {}, t('assets.main.comments', { n: list.length })),
    list.length ? h('ul', { class: 'ah-comments' }, list.map((m) => h('li', {}, Avatar(who(m.by) ?? { name: '?' }, 22),
      h('div', {}, h('p', {}, h('b', {}, who(m.by)?.name ?? t('assets.main.someone')), h('small', {}, ` · ${ago(m.at)}`)), h('p', {}, m.text))))) : null,
    editable && h('div', { class: 'ah-comment-new' }, box, h('button', { type: 'button', class: 'btn btn-xs btn-primary', onclick: () => {
      const text = box.value.trim();
      if (!text) return;
      const it = ensureItem(hub, c, me?.id);
      it.comments.push({ id: uid('cm'), by: me?.id ?? null, at: new Date().toISOString(), text: text.slice(0, 4000) });
      touch(hub, it, me?.id);
      save(`commented on “${c.title}”`, c.key);
    } }, t('assets.main.post'))));
}

function openCard(c) {
  if (c.href && !c.item?.kind?.match(/file|note/)) { location.href = c.href; return; }
  select(c);
}

/* ------------------------------------------------------------------ adding */
const ALLOWED = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|epub|zip|png|jpe?g|gif|webp|txt|md|csv|json|bib|ris|mp3|wav|m4a|mp4|m4v|mov|webm)$/i;

function upload(files) {
  if (!canEdit || !files.length) return;
  const limit = maxUploadMb();
  const into = scope().coll && hub.collections[scope().coll] ? scope().coll : null;
  for (const file of files) {
    const job = { id: uid('up'), name: file.name, size: file.size, progress: 0, state: 'waiting', error: null };
    uploads.push(job);
    if (!ALLOWED.test(file.name)) { job.state = 'failed'; job.error = t('assets.main.thisKindOfFileCant'); continue; }
    if (file.size > limit * 1048576) { job.state = 'failed'; job.error = t('assets.main.largerThanMbTheMost', { limit }); continue; }
    job.file = file;
    job.into = into;
  }
  drawTray();
  pump();
}

let running = 0;
async function pump() {
  while (running < 2) {
    const job = uploads.find((j) => j.state === 'waiting');
    if (!job) break;
    running += 1;
    job.state = 'sending';
    drawTray();
    (async () => {
      try {
        const mediaId = await putMedia(job.file, { kind: 'asset', onProgress: (p) => { job.progress = p; drawTray(); } });
        const g = FILE_GROUPS.find((x) => x.test(job.file.type, job.file.name));
        const it = newItem(hub, {
          kind: 'file', title: job.file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || job.file.name,
          file: { mediaId, name: job.file.name, size: job.file.size, type: job.file.type },
          collectionIds: job.into ? [job.into] : [], abcd: g?.id === 'audio' || g?.id === 'video' ? 'cultural' : null,
        }, me?.id);
        job.state = 'done';
        job.key = it.id;
        save(`uploaded “${it.title}”`, it.id);
      } catch (err) {
        job.state = 'failed';
        job.error = err.message;
      } finally {
        running -= 1;
        drawTray();
        pump();
      }
    })();
  }
}

function drawTray() {
  const live = uploads.filter((j) => j.state !== 'cleared');
  tray.hidden = !live.length;
  if (!live.length) return;
  const done = live.filter((j) => j.state === 'done').length;
  const sending = live.filter((j) => j.state === 'sending' || j.state === 'waiting');
  const bytes = sending.reduce((n, j) => n + j.size, 0), sent = sending.reduce((n, j) => n + j.size * j.progress, 0);
  fill(tray, 
    h('div', { class: 'ah-tray-head' },
      h('strong', {}, sending.length ? t('assets.main.uploading', { n: sending.length, percent: bytes ? Math.round((sent / bytes) * 100) : 0 }) : t('assets.main.uploadedN', { n: done })),
      h('span', { class: 'spacer' }),
      !sending.length && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { for (const j of live) j.state = 'cleared'; drawTray(); } }, t('assets.main.done'))),
    h('ul', {}, live.slice(-8).map((j) => h('li', { class: j.state },
      icon(j.state === 'done' ? 'check' : j.state === 'failed' ? 'warn' : 'cloudUpload', 15),
      h('div', { class: 'ah-tray-file' }, h('span', { title: j.name }, j.name), j.error ? h('small', {}, j.error) : h('small', {}, `${prettySize(j.size)}${j.state === 'sending' ? ` · ${Math.round(j.progress * 100)}%` : ''}`),
        j.state === 'sending' && h('progress', { class: 'progress progress-primary', value: j.progress, max: 1 })),
      j.state === 'done' && j.key && h('button', { class: 'btn btn-xs btn-ghost', onclick: () => select(allCards().find((c) => c.key === j.key) ?? { key: j.key }) }, t('assets.main.show'))))));
}

// Drop files anywhere on the page.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) || !canEdit) return;
  dragDepth += 1;
  dropCover.hidden = false;
  const coll = hub.collections[scope().coll];
  dropCover.querySelector('.ah-drop-where').textContent = coll ? `into “${coll.name}”` : 'into the Asset manager';
});
document.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; dropCover.hidden = true; } });
document.addEventListener('dragover', (e) => { if (hasFiles(e) && canEdit) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropCover.hidden = true;
  upload([...e.dataTransfer.files]);
});

async function newLink() {
  const v = await uiForm({ title: t('assets.main.addALink'), ok: t('assets.main.addLink'), fields: [
    { name: 'url', label: t('assets.main.webAddress'), type: 'url', required: true, placeholder: 'https://' },
    { name: 'title', label: t('assets.main.title'), placeholder: t('assets.main.whatItIs') },
    { name: 'description', label: t('assets.main.whyItMatters'), type: 'textarea' },
  ], validate: ({ url }) => { let u; try { u = new URL(url); } catch { throw new Error(t('assets.main.thatDoesntLookLikeA')); } if (!/^https?:$/.test(u.protocol)) throw new Error(t('assets.main.linksMustStartWithHttp')); } });
  if (!v) return;
  const it = newItem(hub, { kind: 'link', url: v.url.trim(), title: v.title.trim() || new URL(v.url).hostname.replace(/^www\./, ''), description: v.description, collectionIds: scope().coll ? [scope().coll] : [] }, me?.id);
  save(`added the link “${it.title}”`, it.id);
  select(allCards().find((c) => c.key === it.id));
}

async function newNote() {
  const v = await uiForm({ title: t('assets.main.addANote'), ok: t('assets.main.addNote'), wide: true, fields: [
    { name: 'title', label: t('assets.main.title'), required: true, placeholder: t('assets.main.eGMargueritesBannockWorkshop') },
    { name: 'text', label: t('assets.main.note'), type: 'textarea', rows: 6, placeholder: t('assets.main.aStoryASkillSomeone2') },
    { name: 'abcd', label: t('assets.main.abcdType'), type: 'select', value: scope().abcd ?? '', options: [{ id: '', label: t('assets.main.notSureYet') }, ...ABCD.map((x) => ({ id: x.id, label: `${x.label}: ${x.hint}` }))] },
  ] });
  if (!v) return;
  const it = newItem(hub, { kind: 'note', title: v.title.trim(), text: v.text, abcd: v.abcd || null, collectionIds: scope().coll ? [scope().coll] : [] }, me?.id);
  save(`added the note “${it.title}”`, it.id);
  select(allCards().find((c) => c.key === it.id));
}

/** Story cards (alpha 0.3): a native asset type, written in a side drawer. */
function newStory() {
  StoryEditor({ onSave: (st) => {
    const it = newStoryItem(st, me?.id ?? null);
    hub.items[it.id] = { ...it, collectionIds: scope().coll ? [scope().coll] : [] };
    save(`added the story card “${it.title}”`, it.id);
    select(allCards().find((c) => c.key === it.id));
  } });
}
function editStory(item) {
  StoryEditor({ story: storyOf(item), onSave: (st) => { applyStory(item, st, me?.id ?? null); save(`edited the story card “${item.title}”`, item.id); } });
}

const COLOURS = ['#2c4fa3', '#3e8fa6', '#ef7f2d', '#7b2fe8', '#2c4fa3', '#c8432f', '#3e8fa6', '#56657f'];
async function newCollection(parentId = null, cards = []) {
  const v = await uiForm({ title: parentId ? t('assets.main.newCollectionIn', { name: hub.collections[parentId]?.name }) : t('assets.main.newCollection'), ok: t('assets.main.create'), fields: [
    { name: 'name', label: t('assets.main.name'), required: true, placeholder: t('assets.main.eGPartnersInThe') },
    { name: 'description', label: t('assets.main.whatGoesHere'), type: 'textarea', rows: 2 },
    { name: 'color', label: t('assets.main.colour'), type: 'select', value: COLOURS[Object.keys(hub.collections).length % COLOURS.length], options: COLOURS.map((c, i) => ({ id: c, label: [t('assets.main.lake'), t('assets.main.teal'), t('assets.main.ochre'), t('assets.main.plum'), t('assets.main.blue'), t('assets.main.rose'), t('assets.main.moss'), t('assets.main.slate')][i] })) },
  ] });
  if (!v) return;
  const id = uid('coll');
  hub.collections[id] = { id, name: v.name.trim(), description: v.description, color: v.color, parentId, createdAt: new Date().toISOString(), createdBy: me?.id ?? null };
  for (const c of cards) { const it = ensureItem(hub, c, me?.id); it.collectionIds.push(id); touch(hub, it, me?.id); }
  save(`made the collection “${v.name.trim()}”`);
}

async function renameCollection(c) {
  const name = await uiPrompt(t('assets.main.name'), c.name, { title: t('assets.main.renameCollection'), ok: t('assets.main.rename2') });
  if (!name?.trim()) return;
  c.name = name.trim();
  save(`renamed a collection to “${c.name}”`);
}

async function deleteCollection(c) {
  const inner = collectionTree(hub, c.id);
  if (!(await uiConfirm(t(inner.size > 1 ? 'assets.main.deleteCollectionAndInner' : 'assets.main.deleteCollectionQ', { name: c.name, n: inner.size - 1 })))) return;
  for (const id of inner) delete hub.collections[id];
  for (const it of Object.values(hub.items)) it.collectionIds = it.collectionIds.filter((id) => !inner.has(id));
  for (const k of inner) delete hub.positions[k];
  if (inner.has(scope().coll)) go({});
  save(`deleted the collection “${c.name}”`);
}

async function removeItems(cards) {
  const own = cards.filter((c) => c.item && c.item.kind !== 'ref');
  if (!own.length) return;
  if (!(await uiConfirm(own.length === 1 ? t('assets.main.deleteItsFileIsRemoved', { title: own[0].title }) : t('assets.main.deleteAssetsTheirFilesAre', { n: own.length })))) return;
  for (const c of own) {
    if (c.item.file?.mediaId) {
      // Only remove the stored file if nothing else in the Asset manager uses it.
      const shared = Object.values(hub.items).some((x) => x !== c.item && x.file?.mediaId === c.item.file.mediaId);
      if (!shared) deleteMedia(c.item.file.mediaId).catch?.(() => {});
    }
    delete hub.items[c.item.id];
    for (const x of Object.values(hub.items)) x.related = (x.related ?? []).filter((k) => k !== c.key);
    selection.delete(c.key);
  }
  if (own.some((c) => c.key === focusKey)) focusKey = null;
  save(own.length === 1 ? `deleted “${own[0].title}”` : `deleted ${own.length} assets`);
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selection.size && canEdit) {
    const cards = allCards().filter((c) => selection.has(c.key));
    if (cards.some((c) => c.item && c.item.kind !== 'ref')) { e.preventDefault(); removeItems(cards); }
  }
  if (e.key === '/' ) { e.preventDefault(); sideEl.querySelector('input[type=search]')?.focus(); }
  if (e.key === 'Escape' && selection.size) { selection = new Set(); focusKey = null; render(); }
});

render();
// Handy for poking at things from the browser console.
window.assetHub = { get hub() { return hub; }, allCards, keyOf };
