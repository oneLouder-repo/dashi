import { h, options } from '../ui/dom.js';
import { TagSuggest } from '../ui/TagSuggest.js';
import { tagVocab } from '../platform/tagSuggest.js';
import { icon } from '../ui/icons.js';
import { Shell, Avatar, toast } from '../ui/Shell.js';
import { SideNav, swapSide } from '../ui/SideNav.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { uid } from '../core/ops.js';
import { autosaveDoc } from '../platform/storage.js';
import { loadOrg, loadLibrary } from '../platform/docs.js';
import { currentUser } from '../platform/session.js';
import { putMedia, deleteMedia, mediaUrl, maxUploadMb } from '../platform/media.js';
import {
  TYPES, FIELDS, ROLES, typeOf, blankMeta, blankBib, migrateBib, extOf, FILE_KINDS, ACCEPT, formatLabel, titleFromName,
  apaReference, apaCitation, runsToHtml, runsToText, runsToMarkdown, dublinCore, parseReferences, wordCount, annotationLength,
  weekKey, weekLabel, shiftWeek, tagMap, allowedTags, parseRule, groupItems, weekAnnotations, draftBrief, newsletter,
  searchItems, yearOf, sortKey, fileHints, matchReference,
  libraryTags, itemsTagged, suggestTags, renameTag, frameworksFor, weekResources, isMapFile,
} from '../platform/library.js';
import { FORMATS, download, fileName, renderMarkdown, exportDoc, printHtml, exportDublinCore, exportCsl, exportBibtex, exportRis, referenceBlocks, byline } from './exports.js';
import { STYLES, styleOf, referenceList } from '../platform/citeStyles.js';
import { Reader } from './Reader.js';
import { parseMarkdown, toHtml } from '../core/markdown.js';
import { dashiToolbarItems } from './DashiTools.js';
import { uiAlert, uiConfirm, uiForm, uiPrompt } from '../ui/dialog.js';
import { linkTo } from '../plugins.js';
import { t, locale } from '../i18n/index.js';

/** A rule example, typed as-is in every language. */
const RULE_EXAMPLE = 'tag:housing AND (term:equity OR year>=2020) NOT type:webpage';

/**
 * The document library.
 *
 *   #files/<folder>        the repository: uploads, Dashi docs, links, references
 *   #item/<id>             one item: its metadata, preview, reference (APA, Chicago,
 *                          MLA or Harvard), Dublin Core (a Dashi doc opens in the editor)
 *   #read/<id>             read a PDF: highlights and page notes, cited in the chosen style
 *   #bibs                  annotated bibliographies
 *   #bib/<id>/<tab>        one bibliography: annotations, lexicon, groups, references, weekly
 *   #tags, #tag/<tag>      every tag in the library as a cloud; the items under one tag
 *
 * The library's home has "Add a reading": upload a file, paste a link or
 * pick a Dashi doc, annotate it, tag it (with tags suggested from the
 * lexicon) and put it in a bibliography, in one go.
 *
 * Dashi docs are Markdown, edited with Toast UI Editor (WYSIWYG or Markdown),
 * and export to PDF, Word, OpenDocument, HTML and Markdown with their
 * Dublin Core metadata.
 */
const org = loadOrg();
const store = new Store(loadLibrary(), applyCollectionOp);
autosaveDoc('library', store, 300);
Shell(document.querySelector('#shell'), { current: 'library', org });
const me = currentUser(org);

const app = document.querySelector('#app');
app.classList.add('frame', 'library-app');
let side = h('nav');
const main = h('section', { class: 'palette-main library-main' });
app.replaceChildren(side, main);

const lib = () => store.doc;
const features = org.platform?.plan?.features;
const bibsAllowed = features ? !!features.bibliographies : true;
const now = () => Date.now();
const n = (count, word, _plural = null) => t(`library.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const route = () => (decodeURIComponent(location.hash.slice(1)) || 'files/all').split('/');

/* The citation style, remembered per browser. */
let citeStyle = (() => { try { return styleOf(localStorage.getItem('dashi.library.style')).id; } catch { return 'apa'; } })();
const style = () => styleOf(citeStyle);
function StylePicker() {
  return h('select', { class: 'select select-xs style-pick', 'aria-label': t('library.auto.main.citationStyle'), title: t('library.auto.main.citationStyle'), onchange: (e) => {
    citeStyle = e.target.value;
    try { localStorage.setItem('dashi.library.style', citeStyle); } catch { /* private window */ }
    render();
  } }, options(Object.values(STYLES).map((x) => ({ id: x.id, label: x.long })), citeStyle));
}
/** Export references for Zotero, Mendeley, EndNote or LaTeX. */
function ExportRefs(items, name, { label = 'Export references', cls = 'btn btn-sm' } = {}) {
  const refs = () => items().filter((i) => i.kind !== 'doc' || i.meta?.creators?.length);
  const pick = (fn) => (e) => { e.target.closest('details').open = false; const list = refs(); if (!list.length) { toast(t('library.auto.main.noReferencesToExportHere')); return; } fn(list, name); };
  return h('details', { class: 'dropdown dropdown-end' },
    h('summary', { class: cls }, icon('download', 14), label),
    h('ul', { class: 'menu dropdown-content lib-menu' },
      h('li', { class: 'menu-title' }, t('library.auto.main.forZoteroAndReferenceManagers')),
      h('li', {}, h('button', { onclick: pick(exportCsl) }, t('library.auto.main.cslJsonZoterosBestMatch'))),
      h('li', {}, h('button', { onclick: pick(exportBibtex) }, t('library.auto.main.bibtexBibForLatex'))),
      h('li', {}, h('button', { onclick: pick(exportRis) }, t('library.auto.main.risRisEndnoteMendeley')))));
}

/* Re-render on changes, except while someone is typing in the editor. */
let quiet = false;
const apply = (op, opts) => { quiet = true; try { store.apply(op, opts); } finally { quiet = false; } };
store.addEventListener('change', () => { if (!quiet) render(); });
window.addEventListener('hashchange', () => { closeEditor(); render(); main.scrollTop = 0; });

function render() {
  const [view, a] = route();
  drawSide(view, a);
  const scroll = main.scrollTop;
  let page;
  if (view === 'read' && lib().items[a]?.file) page = Reader(lib().items[a], readerCtx);
  else if (view === 'item' && lib().items[a]) page = lib().items[a].kind === 'doc' ? DocPage(lib().items[a]) : ItemPage(lib().items[a]);
  else if (view === 'bibs') page = BibList();
  else if (view === 'bib' && lib().bibs[a]) page = bibsAllowed ? BibPage(lib().bibs[a]) : Upsell();
  else if (view === 'tags') page = TagsPage();
  else if (view === 'tag' && a) page = TagPage(a);
  else page = Files(a || 'all');
  main.classList.toggle('reading', view === 'read');
  main.replaceChildren(page);
  main.scrollTop = scroll;
}

function drawSide(view, a) {
  const items = Object.values(lib().items);
  const folders = Object.values(lib().folders).sort((x, y) => x.name.localeCompare(y.name));
  const count = (f) => items.filter(f).length;
  side = swapSide(side, SideNav({ label: t('library.auto.main.assets'), sections: [
    // The Library is part of Assets (0.2).
    { title: t('library.auto.main.assets'), items: [
      { label: t('library.auto.main.allAssets'), sub: t('library.auto.main.filesMapsPeopleStoriesAnd'), icon: 'dots', href: 'assets.html' },
      { label: t('library.auto.main.assetMap'), sub: t('library.auto.main.seenThroughTheAbcdLens'), icon: 'mapTrifold', href: 'assets.html#view=map' },
      { label: t('library.auto.main.graph'), sub: t('library.auto.main.inRhizomeLinkedFactsAnd'), icon: 'sec-graph', href: linkTo('graph', '#explore') },
    ] },
    { title: t('library.auto.main.library'), items: [
      { label: t('library.auto.main.allDocuments'), sub: n(items.length, 'item'), icon: 'book', href: '#files/all', on: view === 'files' && a === 'all' },
      { label: t('library.auto.main.dashiDocs'), sub: n(count((i) => i.kind === 'doc'), 'doc'), icon: 'doc', href: '#files/docs', on: view === 'files' && a === 'docs' },
      { label: t('library.auto.main.files'), sub: n(count((i) => i.kind === 'file'), 'file'), icon: 'upload', href: '#files/uploads', on: view === 'files' && a === 'uploads' },
      { label: t('library.auto.main.linksAndReferences'), sub: n(count((i) => ['link', 'gdoc', 'ref'].includes(i.kind)), 'item'), icon: 'link', href: '#files/links', on: view === 'files' && a === 'links' },
      { label: t('library.auto.main.ecosystemMaps'), sub: n(count(isMapFile), 'map file'), icon: 'mapper', href: '#files/maps', on: view === 'files' && a === 'maps' },
      { label: t('library.auto.main.tags'), sub: n(libraryTags(lib()).length, 'tag'), icon: 'tag', href: '#tags', on: view === 'tags' || view === 'tag' },
    ] },
    { title: t('library.auto.main.folders'), action: { label: 'New folder', onclick: newFolder }, items: [
      ...folders.map((f) => ({ label: f.name, sub: n(count((i) => i.folderId === f.id), 'item'), icon: 'doc', href: `#files/${f.id}`, on: view === 'files' && a === f.id })),
      { label: t('library.auto.main.notInAFolder'), sub: n(count((i) => !i.folderId || !lib().folders[i.folderId]), 'item'), icon: 'doc', href: '#files/unfiled', on: view === 'files' && a === 'unfiled' },
    ] },
    { title: t('library.auto.main.bibliographies'), action: bibsAllowed && { label: 'New bibliography', onclick: newBib }, items: bibsAllowed ? [
      ...Object.values(lib().bibs).sort((x, y) => x.title.localeCompare(y.title)).map((bib) => ({ label: bib.title, sub: `${n(bib.itemIds.length, 'source')} · ${n(Object.values(bib.annotations).filter((x) => x.text?.trim()).length, 'annotation')}`, icon: 'news', href: `#bib/${bib.id}`, on: view === 'bib' && a === bib.id })),
      { label: t('library.auto.main.allBibliographies'), sub: t('library.auto.main.annotatedWithWeeklyBriefs'), icon: 'news', href: '#bibs', on: view === 'bibs' },
    ] : [{ label: t('library.auto.main.annotatedBibliographies'), sub: t('library.auto.main.standardAndCustomPlans'), icon: 'lock', href: '#bibs', on: view === 'bibs' }] },
  ] }));
}

/* ---------- The repository ---------- */

let search = '';
let sort = 'updated';
// What the last upload or import said, kept across the redraw it causes.
let lastNote = '';
const say = (el, text) => { lastNote = text; if (el) el.textContent = text; };
function Files(scope) {
  const folder = lib().folders[scope];
  const scopes = {
    all: () => true,
    docs: (i) => i.kind === 'doc',
    uploads: (i) => i.kind === 'file',
    links: (i) => ['link', 'gdoc', 'ref'].includes(i.kind),
    maps: isMapFile,
    unfiled: (i) => !i.folderId || !lib().folders[i.folderId],
  };
  const inScope = folder ? (i) => i.folderId === folder.id : scopes[scope] ?? scopes.all;
  const sorters = {
    updated: (x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0),
    title: (x, y) => (x.meta.title || '').localeCompare(y.meta.title || ''),
    author: (x, y) => sortKey(x.meta).localeCompare(sortKey(y.meta)),
    year: (x, y) => (yearOf(y.meta.issued) || '0').localeCompare(yearOf(x.meta.issued) || '0'),
  };
  const items = searchItems(lib(), search).filter(inScope).sort(sorters[sort]);
  const title = folder ? folder.name : { all: t('library.auto.main.allDocuments'), docs: t('library.auto.main.dashiDocs'), uploads: t('library.auto.main.files'), links: t('library.auto.main.linksAndReferences'), maps: t('library.auto.main.ecosystemMapFiles'), unfiled: t('library.auto.main.notInAFolder') }[scope] ?? t('library.auto.main.allDocuments');
  const status = h('p', { class: 'upload-status', role: 'status' }, lastNote);
  lastNote = '';
  const used = Object.values(lib().items).length;
  const limit = org.platform?.plan?.limits?.documents;

  const list = h('div', { class: 'lib-list' });
  const draw = () => {
    const rows = searchItems(lib(), search).filter(inScope).sort(sorters[sort]);
    list.replaceChildren(rows.length
      ? h('table', { class: 'lib-table' },
          h('thead', {}, h('tr', {}, h('th', {}, t('library.auto.main.title')), h('th', {}, t('library.auto.main.authors')), h('th', {}, t('library.auto.main.year')), h('th', {}, t('library.auto.main.kind')), h('th', {}, t('library.auto.main.tags')), h('th', { class: 'num' }, t('library.auto.main.size')))),
          h('tbody', {}, rows.map(Row)))
      : h('p', { class: 'empty' }, search ? t('library.auto.main.nothingMatchesThatSearch') : t('library.auto.main.nothingHereYetUploadFiles')));
  };
  draw();

  return h('div', {},
    PluginHeader('library', { title: folder ? folder.name : undefined, blurb: folder ? t('library.auto.main.aFolderInYourLibrary') : undefined, actions: h('div', { class: 'lib-actions' },
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => newDoc(folder?.id) }, icon('doc', 15), t('library.auto.main.newDashiDoc')),
      UploadButton(folder?.id, status),
      h('details', { class: 'dropdown dropdown-end' },
        h('summary', { class: 'btn btn-sm' }, icon('plus', 15), t('library.auto.main.add')),
        h('ul', { class: 'menu dropdown-content lib-menu' },
          h('li', {}, h('button', { onclick: () => addLink(folder?.id, 'link') }, icon('link', 15), t('library.auto.main.aWebPage'))),
          h('li', {}, h('button', { onclick: () => addLink(folder?.id, 'gdoc') }, icon('doc', 15), t('library.auto.main.aGoogleDocSheetOr'))),
          h('li', {}, h('button', { onclick: () => addReference(folder?.id) }, icon('book', 15), t('library.auto.main.aReferenceNoFile'))),
          h('li', {}, ImportButton(folder?.id, null, status)))),
      folder && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => renameFolder(folder) }, t('library.auto.main.renameFolder'))) }),
    !folder && scope === 'all' && QuickAdd(),
    h('div', { class: 'lib-toolbar' },
      h('h2', {}, title, h('span', { class: 'muted' }, ` · ${n(items.length, 'item')}`)),
      h('input', { class: 'input input-sm lib-search', type: 'search', placeholder: t('library.auto.main.searchTitlesAuthorsTagsAbstracts'), value: search, 'aria-label': t('library.auto.main.searchTheLibrary'), oninput: (e) => { search = e.target.value; draw(); } }),
      h('select', { class: 'select select-sm', 'aria-label': t('library.auto.main.sortBy'), onchange: (e) => { sort = e.target.value; draw(); } },
        options([{ id: 'updated', label: t('library.auto.main.newestChanges') }, { id: 'title', label: t('library.auto.main.title') }, { id: 'author', label: t('library.auto.main.author') }, { id: 'year', label: t('library.auto.main.year') }], sort)),
      ExportRefs(() => searchItems(lib(), search).filter(inScope), title, { label: 'Export', cls: 'btn btn-sm btn-ghost' })),
    (() => {
      const cloud = !folder && scope === 'all' ? MiniCloud() : null;
      const body = h('div', { class: 'lib-main-col' },
        limit != null && h('p', { class: 'muted small' }, t('library.auto.main.ofDocumentsOnYourPlan', { used, limit, maxUploadMb: maxUploadMb() })),
        status,
        list);
      return cloud ? h('div', { class: 'lib-body' }, body, cloud) : body;
    })());
}

function Row(item) {
  const fk = FILE_KINDS[extOf(item.file?.name)];
  const kindIcon = isMapFile(item) ? 'mapper' : item.kind === 'doc' ? 'doc' : item.kind === 'gdoc' ? 'doc' : item.kind === 'link' ? 'link' : item.kind === 'ref' ? 'book' : fk?.icon ?? 'doc';
  const tone = item.kind === 'doc' ? 'var(--color-primary)' : item.kind === 'gdoc' ? '#1a73e8' : fk?.tone ?? '#666';
  const authors = (item.meta.creators ?? []).filter((c) => ['author', 'host'].includes(c.role ?? 'author'));
  return h('tr', {},
    h('td', {}, h('a', { href: `#item/${item.id}`, class: 'lib-title' }, h('span', { class: 'lib-kind', style: `--kind:${tone}` }, icon(kindIcon, 16)), h('span', {}, item.meta.title || t('library.auto.reader.untitled'), item.meta.containerTitle && h('small', { class: 'muted' }, item.meta.containerTitle)))),
    h('td', { class: 'muted' }, authors.slice(0, 2).map((c) => c.literal ?? c.family).join(', ') + (authors.length > 2 ? ` ${t('library.auto.main.etAl')}` : '')),
    h('td', { class: 'muted' }, yearOf(item.meta.issued) || '—'),
    h('td', {}, h('span', { class: 'badge badge-sm badge-ghost' }, formatLabel(item))),
    h('td', {}, h('div', { class: 'tag-row' }, (item.tags ?? []).slice(0, 3).map((tx) => h('a', { class: 'tag', href: `#tag/${encodeURIComponent(tx)}` }, tx)))),
    h('td', { class: 'num muted' }, item.file ? size(item.file.size) : item.kind === 'doc' ? t('library.auto.main.words', { wordCount: wordCount(item.body) }) : ''));
}
const size = (b) => (b >= 1048576 ? t('library.auto.main.mb', { toFixed: (b / 1048576).toFixed(1) }) : t('library.auto.main.kb', { max: Math.max(1, Math.round(b / 1024)) }));

/** The start and end of a file as text: where a PDF keeps its metadata and DOI. */
async function readHead(file) {
  const dec = new TextDecoder('latin1');
  const head = dec.decode(await file.slice(0, 300000).arrayBuffer());
  return file.size > 300000 ? `${head}\n${dec.decode(await file.slice(-200000).arrayBuffer())}` : head;
}
const typeForFile = (name) => ({ pdf: 'report', xlsx: 'dataset', xls: 'dataset', csv: 'dataset', ods: 'dataset', pptx: 'paper-conference', ppt: 'paper-conference', odp: 'paper-conference' }[extOf(name)] ?? 'document');

function UploadButton(folderId, status) {
  const input = h('input', { type: 'file', multiple: true, accept: ACCEPT, class: 'sr-only', 'aria-label': t('library.auto.main.uploadFiles'), onchange: async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    let done = 0;
    const attached = [];
    for (const file of files) {
      if (file.size > maxUploadMb() * 1048576) { say(status, t('library.auto.main.isOverMbTheLargest', { name: file.name, maxUploadMb: maxUploadMb() })); continue; }
      say(status, t('library.auto.main.uploading', { name: file.name }));
      try {
        const mediaId = await putMedia(file, { kind: 'document', onProgress: (p) => { say(status, t('library.auto.main.uploading2', { name: file.name, round: Math.round(p * 100) })); } });
        const fileInfo = { mediaId, name: file.name, size: file.size, type: file.type || 'application/octet-stream' };
        // A file for a reference that's already here (from Zotero, say) is attached to it.
        const ref = matchReference(lib().items, fileHints(file.name, await readHead(file)));
        if (ref) {
          apply(col.update('items', ref.id, { kind: 'file', file: fileInfo, updatedAt: now() }));
          attached.push(ref.meta.title);
          done++;
          continue;
        }
        apply(col.add('items', {
          id: uid('doc'), kind: 'file', folderId: folderId ?? null, tags: [],
          meta: blankMeta({ type: typeForFile(file.name), title: titleFromName(file.name), creators: me ? [] : [] }),
          file: fileInfo,
          createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null,
        }));
        done++;
      } catch (err) { say(status, `${file.name}: ${err.message}`); return; }
    }
    if (done) say(status, t('library.auto.main.addedOpenOneToFill', { x: n(done, 'file'), x2: attached.length ? ` ${attached.length === 1 ? t('library.auto.main.attachedToItsReference', { x: attached[0] }) : t('library.auto.main.wereAttachedToTheirReferences', { length: attached.length })}` : '' }));
    render();
  } });
  return h('label', { class: 'btn btn-sm' }, icon('upload', 15), t('library.auto.main.uploadFiles'), input);
}

/** Import references (CSL JSON from Zotero, BibTeX, RIS) as items, optionally into a bibliography. */
function ImportButton(folderId, bib, status) {
  const input = h('input', { type: 'file', accept: '.json,.bib,.ris,.txt', class: 'sr-only', 'aria-label': t('library.auto.main.importReferences'), onchange: async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const metas = parseReferences(await file.text(), file.name);
      // Skip what is already in the library (same DOI, or same title and year).
      const seen = new Set(Object.values(lib().items).map((i) => (i.meta.DOI ? `doi:${i.meta.DOI.toLowerCase()}` : `t:${(i.meta.title || '').toLowerCase()}|${yearOf(i.meta.issued)}`)));
      const ops = [];
      const ids = [];
      let skipped = 0;
      for (const meta of metas) {
        const key = meta.DOI ? `doi:${meta.DOI.toLowerCase()}` : `t:${(meta.title || '').toLowerCase()}|${yearOf(meta.issued)}`;
        if (seen.has(key)) {
          skipped++;
          const existing = Object.values(lib().items).find((i) => (i.meta.DOI ? `doi:${i.meta.DOI.toLowerCase()}` : `t:${(i.meta.title || '').toLowerCase()}|${yearOf(i.meta.issued)}`) === key);
          if (existing) ids.push(existing.id);
          continue;
        }
        seen.add(key);
        const id = uid('doc');
        ids.push(id);
        ops.push(col.add('items', { id, kind: meta.URL ? 'link' : 'ref', url: meta.URL ?? '', folderId: folderId ?? null, tags: [], meta, createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null }));
      }
      if (bib) ops.push(col.update('bibs', bib.id, { itemIds: [...new Set([...bib.itemIds, ...ids])] }));
      if (ops.length) apply(col.batch(ops));
      const msg = t('library.auto.main.imported', { x: n(metas.length - skipped, 'reference'), x2: skipped ? ` ${t('library.auto.main.alreadyInTheLibrary', { skipped, x: bib ? t('library.auto.main.addedToThisBibliography') : '' })}` : '' });
      if (status) say(status, msg); else toast(msg);
      render();
    } catch (err) {
      const msg = t('library.auto.main.couldntRead', { name: file.name, message: err.message });
      if (status) say(status, msg); else uiAlert(msg);
    }
  } });
  return h('label', { class: bib ? 'btn btn-sm' : '' }, icon('book', 15), bib ? t('library.auto.main.importReferences') : t('library.auto.main.importFromZoteroCslJson'), input);
}

async function newDoc(folderId) {
  const title = await uiPrompt(t('library.auto.main.titleOfTheNewDoc'), t('library.auto.main.untitledDoc'));
  if (title == null) return;
  const id = uid('doc');
  apply(col.add('items', {
    id, kind: 'doc', folderId: folderId ?? null, tags: [],
    meta: blankMeta({ type: 'manuscript', title: title.trim() || 'Untitled doc', creators: me ? [nameOf(me)] : [], issued: new Date().toISOString().slice(0, 10), publisher: org.name }),
    body: `# ${title.trim() || 'Untitled doc'}\n\n`, createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null,
  }));
  location.hash = `item/${id}`;
}
const nameOf = (person) => {
  const parts = person.name.trim().split(/\s+/);
  return { role: 'author', family: parts.at(-1), given: parts.slice(0, -1).join(' ') };
};

async function addLink(folderId, kind) {
  const gdoc = kind === 'gdoc';
  const values = await uiForm({
    title: gdoc ? t('library.auto.main.addAGoogleDocSheet') : t('library.auto.main.addAWebPage'), ok: t('library.auto.main.add'),
    fields: [
      { name: 'url', label: t('library.auto.main.address'), type: 'url', required: true, placeholder: gdoc ? 'https://docs.google.com/…' : 'https://…', help: gdoc ? t('library.auto.main.shareItWithYourTeam') : null },
      { name: 'title', label: t('library.auto.main.title'), placeholder: t('library.auto.main.leaveBlankToUseThe') },
    ],
    validate: ({ url }) => {
      if (!/^https?:\/\//i.test(url.trim())) throw new Error(t('library.auto.main.thatIsntAWebAddress'));
      if (gdoc && !/^https:\/\/(docs|drive)\.google\.com\//.test(url.trim())) throw new Error(t('library.auto.main.thatIsntAGoogleDocs'));
    },
  });
  if (!values) return;
  const url = values.url;
  const title = values.title ?? '';
  const id = uid('doc');
  apply(col.add('items', { id, kind, url: url.trim(), folderId: folderId ?? null, tags: [], meta: blankMeta({ type: kind === 'gdoc' ? 'manuscript' : 'webpage', title: title.trim() || url.trim(), URL: url.trim(), accessed: new Date().toISOString().slice(0, 10) }), createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null }));
  location.hash = `item/${id}`;
}

function addReference(folderId) {
  const id = uid('doc');
  apply(col.add('items', { id, kind: 'ref', folderId: folderId ?? null, tags: [], meta: blankMeta({ type: 'article-journal', title: '' }), createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null }));
  location.hash = `item/${id}`;
}

async function newFolder() {
  const name = await uiPrompt(t('library.auto.main.nameOfTheNewFolder'));
  if (!name?.trim()) return;
  const id = uid('folder');
  apply(col.add('folders', { id, name: name.trim(), parentId: null }));
  location.hash = `files/${id}`;
}
async function renameFolder(f) {
  const name = await uiPrompt(t('library.auto.main.folderName'), f.name);
  if (!name?.trim()) return;
  store.apply(col.update('folders', f.id, { name: name.trim() }));
}

/* ---------- One item ---------- */

const touch = (item, patch) => apply(col.update('items', item.id, { ...patch, updatedAt: now() }));
/** What the PDF reader needs from the library page. */
const readerCtx = {
  me, style, StylePicker, lib, n,
  setNotes: (item, notes) => { quiet = true; try { store.apply(col.update('items', item.id, { notes, updatedAt: now() })); } finally { quiet = false; } },
  addToAnnotation: (bib, item, text) => {
    const cur = bib.annotations?.[item.id] ?? {};
    updateBib(bib, { annotations: { ...bib.annotations, [item.id]: { ...cur, text: `${cur.text ? `${cur.text.trim()}\n\n` : ''}${text}`, updatedAt: now(), by: me?.id ?? null } } });
  },
};
const setMeta = (item, patch) => touch(item, { meta: { ...item.meta, ...patch } });

function ItemPage(item) {
  const preview = h('div', { class: 'lib-preview' });
  fillPreview(item, preview);
  return h('div', { class: 'item-page' },
    h('nav', { class: 'crumbs' }, h('a', { href: '#files/all' }, t('library.auto.main.library')), ' / ', item.folderId && lib().folders[item.folderId] ? [h('a', { href: `#files/${item.folderId}` }, lib().folders[item.folderId].name), ' / '] : null, h('span', {}, formatLabel(item))),
    h('div', { class: 'item-head' },
      h('input', { class: 'title-input', value: item.meta.title, placeholder: t('library.auto.main.title'), 'aria-label': t('library.auto.main.title'), onchange: (e) => { setMeta(item, { title: e.target.value }); render(); } }),
      h('div', { class: 'item-actions' },
        isMapFile(item) && h('a', { class: 'btn btn-sm btn-primary', href: linkTo('mapper', `#open=${encodeURIComponent(item.id)}`), title: t('library.auto.main.openThisMapFileIn') }, icon('mapper', 14), t('library.auto.main.openInEcosystem')),
        item.file && extOf(item.file.name) === 'pdf' && h('a', { class: 'btn btn-sm btn-primary', href: `#read/${item.id}` }, icon('book', 14), (item.notes ?? []).length ? t('library.auto.main.read', { x: n(item.notes.length, 'note') }) : t('library.auto.main.readAndAnnotate')),
        item.file && !isMapFile(item) && h('button', { class: `btn btn-sm${extOf(item.file.name) === 'pdf' ? '' : ' btn-primary'}`, onclick: async () => openMedia(item, false) }, icon('globe', 14), t('library.auto.main.open')),
        item.file && h('button', { class: 'btn btn-sm', onclick: async () => openMedia(item, true) }, icon('download', 14), t('library.auto.main.download')),
        item.url && h('a', { class: 'btn btn-sm btn-primary', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, icon('globe', 14), item.kind === 'gdoc' ? t('library.auto.main.openIn', { replace: formatLabel(item).replace('Google ', 'Google ') }) : t('library.auto.main.openPage')),
        h('button', { class: 'btn btn-sm btn-ghost text-error', onclick: () => removeItem(item) }, icon('trash', 14), t('library.auto.main.delete')))),
    h('div', { class: 'item-grid' },
      h('div', {}, preview, Citation(item), InBibs(item), DublinCore(item)),
      h('div', {}, MetaForm(item))));
}

async function openMedia(item, asDownload) {
  const url = await mediaUrl(item.file.mediaId);
  if (!url) { uiAlert(t('library.auto.main.thatFileIsNoLonger')); return; }
  if (asDownload) { const a = h('a', { href: url.startsWith('blob:') ? url : `${url}?download`, download: item.file.name }); document.body.append(a); a.click(); a.remove(); } else window.open(url, '_blank', 'noopener');
}

async function fillPreview(item, el) {
  if (item.kind === 'gdoc' || item.kind === 'link') {
    el.replaceChildren(h('div', { class: 'link-card' }, icon(item.kind === 'gdoc' ? 'doc' : 'link', 28), h('div', {}, h('strong', {}, formatLabel(item)), h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, item.url),
      item.kind === 'gdoc' && h('p', { class: 'muted small' }, t('library.auto.main.googleFilesStayInGoogle')))));
    return;
  }
  if (item.kind === 'ref') { el.replaceChildren(h('div', { class: 'link-card' }, icon('book', 28), h('div', {}, h('strong', {}, t('library.auto.main.aReference')), h('p', { class: 'muted small' }, t('library.auto.main.noFileAttachedUploadOne')), AttachButton(item)))); return; }
  if (!item.file) return;
  const url = await mediaUrl(item.file.mediaId);
  const ext = extOf(item.file.name);
  const fk = FILE_KINDS[ext];
  if (!url) { el.replaceChildren(h('p', { class: 'empty' }, t('library.auto.main.thisFileIsNoLonger'))); return; }
  if (ext === 'pdf') el.replaceChildren(h('iframe', { class: 'pdf-frame', src: url, title: item.meta.title }));
  else if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) el.replaceChildren(h('img', { class: 'img-preview', src: url, alt: item.meta.title }));
  else if (['txt', 'md', 'csv', 'json', 'bib', 'ris'].includes(ext)) {
    const text = await (await fetch(url)).text().catch(() => '');
    el.replaceChildren(h('pre', { class: 'text-preview' }, text.slice(0, 20000)));
  } else {
    el.replaceChildren(h('div', { class: 'link-card file-card', style: `--kind:${fk?.tone ?? '#666'}` }, icon(fk?.icon ?? 'doc', 32),
      h('div', {}, h('strong', {}, item.file.name), h('span', { class: 'muted' }, `${fk?.label ?? t('library.auto.main.file')} · ${size(item.file.size)}`), h('p', { class: 'muted small' }, t('library.auto.main.openItInWordExcel')))));
  }
}

function AttachButton(item) {
  const input = h('input', { type: 'file', accept: ACCEPT, class: 'sr-only', 'aria-label': t('library.auto.main.attachAFile'), onchange: async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const mediaId = await putMedia(file, { kind: 'document' });
      touch(item, { kind: 'file', file: { mediaId, name: file.name, size: file.size, type: file.type } });
      render();
    } catch (err) { uiAlert(err.message); }
  } });
  return h('label', { class: 'btn btn-sm' }, icon('upload', 14), t('library.auto.main.attachAFile'), input);
}

async function removeItem(item) {
  const inBibs = Object.values(lib().bibs).filter((b) => b.itemIds.includes(item.id));
  if (!await uiConfirm(t('library.auto.main.delete2', { x: item.meta.title || t('library.auto.reader.untitled'), x2: inBibs.length ? ` ${t('library.auto.main.itIsInAndIts', { x: n(inBibs.length, 'bibliography', 'bibliographies') })}` : '' }))) return;
  apply(col.batch([
    ...inBibs.map((b) => { const annotations = { ...b.annotations }; delete annotations[item.id]; return col.update('bibs', b.id, { itemIds: b.itemIds.filter((x) => x !== item.id), annotations }); }),
    col.remove('items', item.id),
  ]));
  if (item.file?.mediaId) deleteMedia(item.file.mediaId);
  location.hash = 'files/all';
}

function Citation(item) {
  const st = style();
  const ref = st.reference(item.meta);
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast(t('library.auto.main.copied')), () => {});
  return h('section', { class: 'card cite-card' },
    h('div', { class: 'cite-head' }, h('h3', {}, t('library.auto.main.reference')), StylePicker()),
    h('p', { class: 'reference', innerHTML: runsToHtml(ref) }),
    h('p', { class: 'muted small' }, `${t('library.auto.main.inTheText')} `, h('code', {}, st.citation(item.meta)), ` ${t('library.auto.main.or')} `, h('code', {}, st.citation(item.meta, { narrative: true }))),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-xs', onclick: () => copy(runsToText(ref)) }, t('library.auto.main.copyReference')),
      h('button', { class: 'btn btn-xs', onclick: () => exportCsl([item], item.meta.title) }, t('library.auto.main.cslJson')),
      h('button', { class: 'btn btn-xs', onclick: () => exportBibtex([item], item.meta.title) }, t('library.auto.main.bibtex')),
      h('button', { class: 'btn btn-xs', onclick: () => exportRis([item], item.meta.title) }, t('library.ris')),
      h('button', { class: 'btn btn-xs', onclick: () => exportDublinCore(item) }, t('library.auto.main.dublinCoreXml'))));
}

function InBibs(item) {
  const bibs = Object.values(lib().bibs);
  if (!bibsAllowed || !bibs.length) return null;
  return h('section', { class: 'card' },
    h('h3', {}, t('library.auto.main.inBibliographies')),
    h('div', { class: 'check-list' }, bibs.map((b) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: b.itemIds.includes(item.id), onchange: (e) => apply(col.update('bibs', b.id, { itemIds: e.target.checked ? [...b.itemIds, item.id] : b.itemIds.filter((x) => x !== item.id) })) }),
      h('a', { href: `#bib/${b.id}` }, b.title)))));
}

function DublinCore(item) {
  const dc = dublinCore(item);
  return h('details', { class: 'card dc-card' },
    h('summary', {}, h('strong', {}, t('library.auto.main.dublinCoreRecord')), h('span', { class: 'muted small' }, ` ${t('library.auto.main.theFifteenElementsMadeFrom')}`)),
    h('table', { class: 'dc-table' }, h('tbody', {}, Object.entries(dc).map(([k, v]) => h('tr', {}, h('th', {}, `dc:${k}`), h('td', {}, Array.isArray(v) ? v.join('; ') || '—' : v || '—'))))));
}

/** The metadata form: the item's type decides which fields show. */
function MetaForm(item) {
  const m = item.meta;
  const tx = typeOf(m.type);
  const field = (key, { area = false, type = 'text' } = {}) => h('label', { class: 'field' },
    h('span', {}, FIELDS[key].label),
    area
      ? h('textarea', { class: 'textarea textarea-sm', rows: 4, name: key, onchange: (e) => setMeta(item, { [key]: e.target.value }) }, m[key] ?? '')
      : h('input', { class: 'input input-sm', type, name: key, value: m[key] ?? '', placeholder: FIELDS[key].date ? t('library.auto.main.yyyyYyyyMmOrYyyy') : '', onchange: (e) => { setMeta(item, { [key]: e.target.value.trim() }); render(); } }));
  return h('section', { class: 'card meta-card' },
    h('h3', {}, t('library.auto.main.details')),
    h('label', { class: 'field' }, h('span', {}, t('library.auto.main.kindOfWork')),
      h('select', { class: 'select select-sm', onchange: (e) => { setMeta(item, { type: e.target.value }); render(); } }, options(TYPES.map((x) => ({ id: x.id, label: x.label })), m.type))),
    Creators(item),
    field('issued'),
    tx.fields.map((k) => field(k, { type: FIELDS[k].date ? 'text' : 'text' })),
    field('abstract', { area: true }),
    h('label', { class: 'field' }, h('span', {}, t('library.auto.main.keywordsSubjectsSeparatedByCommas')),
      h('input', { class: 'input input-sm', value: (m.keywords ?? []).join(', '), onchange: (e) => setMeta(item, { keywords: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }) })),
    h('div', { class: 'field-row' }, field('language'), field('rights')),
    h('hr'),
    h('label', { class: 'field' }, h('span', {}, t('library.auto.main.folder')),
      h('select', { class: 'select select-sm', onchange: (e) => { touch(item, { folderId: e.target.value || null }); render(); } },
        h('option', { value: '' }, t('library.auto.main.notInAFolder')), options(Object.values(lib().folders).map((f) => ({ id: f.id, label: f.name })), item.folderId))),
    TagInput(item.tags ?? [], (tags) => { touch(item, { tags }); render(); }, { label: t('library.auto.main.libraryTags'), suggestions: libraryTags(lib()).map((tx) => tx.tag) }),
    SuggestChips(bibOf(item), { title: m.title, abstract: m.abstract, text: m.note }, item.tags ?? [], (tag) => { touch(item, { tags: [...(item.tags ?? []), tag] }); render(); }),
    field('note', { area: true }));
}

function Creators(item) {
  const list = item.meta.creators ?? [];
  const set = (creators) => { setMeta(item, { creators }); render(); };
  return h('fieldset', { class: 'creators' },
    h('legend', {}, t('library.auto.main.authorsAndOtherContributors')),
    list.map((c, i) => h('div', { class: 'creator-row' },
      h('select', { class: 'select select-xs', 'aria-label': t('library.auto.main.role'), onchange: (e) => set(list.map((x, j) => (j === i ? { ...x, role: e.target.value } : x))) }, options(ROLES.map((r) => ({ id: r, label: r[0].toUpperCase() + r.slice(1) })), c.role ?? 'author')),
      c.literal != null
        ? h('input', { class: 'input input-xs grow', value: c.literal, placeholder: t('library.auto.main.organisation'), 'aria-label': t('library.auto.main.organisationName'), onchange: (e) => set(list.map((x, j) => (j === i ? { role: x.role, literal: e.target.value } : x))) })
        : [h('input', { class: 'input input-xs', value: c.family ?? '', placeholder: t('library.auto.main.familyName'), 'aria-label': t('library.auto.main.familyName'), onchange: (e) => set(list.map((x, j) => (j === i ? { ...x, family: e.target.value } : x))) }),
          h('input', { class: 'input input-xs', value: c.given ?? '', placeholder: t('library.auto.main.givenNames'), 'aria-label': t('library.auto.main.givenNames'), onchange: (e) => set(list.map((x, j) => (j === i ? { ...x, given: e.target.value } : x))) })],
      h('button', { class: 'icon-button', title: t('library.auto.main.moveUp'), 'aria-label': t('library.auto.main.moveUp'), disabled: i === 0, onclick: () => { const next = [...list]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; set(next); } }, '↑'),
      h('button', { class: 'icon-button', 'aria-label': t('library.auto.main.remove'), onclick: () => set(list.filter((_, j) => j !== i)) }, '×'))),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-xs', onclick: () => set([...list, { role: 'author', family: '', given: '' }]) }, t('library.main.addPerson')),
      h('button', { class: 'btn btn-xs', onclick: () => set([...list, { role: 'author', literal: '' }]) }, t('library.main.addOrganisation'))));
}

/** Tags as chips, with an input to add more (from a fixed list when `allowed` is given). */
function TagInput(tags, onChange, { label = t('library.auto.main.tags'), allowed = null, suggestions = [] } = {}) {
  const listId = `tags-${Math.random().toString(36).slice(2, 8)}`;
  const add = (v) => {
    const tx = v.trim().toLowerCase();
    if (!tx || tags.includes(tx)) return;
    if (allowed && !allowed.map((a) => a.toLowerCase()).includes(tx)) { toast(t('library.auto.main.isntInThisBibliographysLexicon', { x: tx }), 'error'); return; }
    onChange([...tags, tx]);
  };
  const input = allowed
    ? h('select', { class: 'select select-xs', 'aria-label': t('library.auto.main.addTo', { label }), onchange: (e) => { if (e.target.value) add(e.target.value); } }, h('option', { value: '' }, t('library.main.addTerm')), allowed.filter((a) => !tags.includes(a.toLowerCase())).map((a) => h('option', { value: a }, a)))
    : h('input', { class: 'input input-xs tag-add', placeholder: t('library.main.addTag'), list: listId, 'aria-label': t('library.auto.main.addTo', { label }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(e.target.value); } }, onchange: (e) => add(e.target.value) });
  return h('div', { class: 'field' },
    h('span', {}, label),
    h('div', { class: 'tag-row editable' },
      tags.map((tx) => h('span', { class: 'tag' }, tx, h('button', { 'aria-label': t('library.auto.main.remove2', { x: tx }), onclick: () => onChange(tags.filter((x) => x !== tx)) }, '×'))),
      input,
      !allowed && h('datalist', { id: listId }, suggestions.filter((s) => !tags.includes(s)).map((s) => h('option', { value: s })))));
}

/* ---------- Dashi docs: the editor ---------- */

let editor = null;
let editorFor = null;
function closeEditor() {
  // Keep what was typed since the last save.
  const item = editorFor && lib().items[editorFor];
  if (editor && item) { const body = editor.getMarkdown(); if (body !== item.body) apply(col.update('items', item.id, { body, updatedAt: now() })); }
  if (editor) { try { editor.destroy(); } catch { /* gone */ } }
  editor = null;
  editorFor = null;
}

function DocPage(item) {
  const host = h('div', { class: 'doc-editor' });
  const words = h('span', { class: 'muted small' }, t('library.auto.main.words', { wordCount: wordCount(item.body) }));
  let timer;
  const save = () => {
    const body = editor?.getMarkdown() ?? item.body;
    const current = lib().items[item.id];
    if (!current || body === current.body) return;
    const h1 = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
    touch(current, { body, ...(h1 && h1 !== current.meta.title && current.meta.title === (current.body.match(/^#\s+(.+)$/m)?.[1]?.trim()) ? { meta: { ...current.meta, title: h1 } } : {}) });
  };
  const mount = () => {
    closeEditor();
    if (!window.toastui?.Editor) { host.replaceChildren(h('textarea', { class: 'textarea doc-fallback', onchange: (e) => touch(item, { body: e.target.value }) }, item.body)); return; }
    editor = new window.toastui.Editor({
      el: host,
      height: '100%',
      initialEditType: localStorage.getItem('dashi.doc-mode') === 'markdown' ? 'markdown' : 'wysiwyg',
      previewStyle: 'tab',
      initialValue: item.body ?? '',
      usageStatistics: false,
      autofocus: false,
      placeholder: t('library.auto.main.writeHereTheToolbarHas'),
      toolbarItems: [['heading', 'bold', 'italic', 'strike'], dashiToolbarItems(() => editor), ['ul', 'ol', 'task'], ['table', 'link', 'image', 'quote', 'hr'], ['indent', 'outdent', 'code', 'codeblock']],
      events: {
        change: () => { words.textContent = t('library.auto.main.words', { wordCount: wordCount(editor.getMarkdown()) }); clearTimeout(timer); timer = setTimeout(save, 600); },
        blur: save,
        changeMode: (mode) => { try { localStorage.setItem('dashi.doc-mode', mode); } catch { /* fine */ } },
      },
    });
    editorFor = item.id;
  };
  queueMicrotask(mount);
  window.addEventListener('beforeunload', save, { once: true });

  const exportMenu = h('details', { class: 'dropdown dropdown-end' },
    h('summary', { class: 'btn btn-sm btn-primary' }, icon('download', 14), t('library.auto.main.export')),
    h('ul', { class: 'menu dropdown-content lib-menu' },
      FORMATS.map((f) => h('li', {}, h('button', { onclick: async (e) => { save(); e.target.closest('details').open = false; await exportDoc(lib().items[item.id], f.id, org); } }, `${f.label} (.${f.ext})`))),
      h('li', {}, h('button', { onclick: (e) => { save(); e.target.closest('details').open = false; const it = lib().items[item.id]; printHtml(it.meta.title, it.body, { dc: dublinCore(it), org }); } }, t('library.auto.main.printOrSaveAsPdf'))),
      h('li', { class: 'menu-title' }, t('library.auto.main.metadata')),
      h('li', {}, h('button', { onclick: () => exportDublinCore(lib().items[item.id]) }, t('library.auto.main.dublinCoreXml'))),
      h('li', {}, h('button', { onclick: () => exportCsl([lib().items[item.id]], item.meta.title) }, t('library.auto.main.cslJsonForZotero')))));

  const metaPanel = h('details', { class: 'doc-meta' },
    h('summary', { class: 'btn btn-sm' }, icon('settings', 14), t('library.auto.main.detailsAndCitation')),
    h('div', { class: 'doc-meta-body' }, Citation(item), MetaForm(item), DublinCore(item)));

  return h('div', { class: 'doc-page' },
    h('div', { class: 'doc-bar' },
      h('nav', { class: 'crumbs' }, h('a', { href: '#files/docs' }, t('library.auto.main.dashiDocs')), ' / '),
      h('input', { class: 'title-input doc-title', value: item.meta.title, 'aria-label': t('library.auto.main.title'), onchange: (e) => setMeta(lib().items[item.id], { title: e.target.value }) }),
      words,
      h('span', { class: 'muted small' }, byline(item.meta)),
      h('span', { class: 'spacer' }),
      metaPanel,
      exportMenu,
      h('button', { class: 'btn btn-sm btn-ghost', 'aria-label': t('library.auto.main.deleteDoc'), title: t('library.auto.main.deleteDoc'), onclick: () => { closeEditor(); removeItem(item); } }, icon('trash', 14))),
    host);
}

/* ---------- Bibliographies ---------- */

function Upsell() {
  return h('div', {},
    PluginHeader('library', { title: t('library.auto.main.annotatedBibliographies') }),
    h('div', { class: 'card upsell' },
      icon('lock', 28),
      h('div', {},
        h('h3', {}, t('library.auto.main.annotatedBibliographiesComeWithThe')),
        h('p', {}, t('library.auto.main.collectSourcesIntoBibliographiesWrite')),
        h('a', { class: 'btn btn-sm btn-primary', href: 'org.html#plan' }, t('library.auto.main.seePlans')))));
}

function BibList() {
  if (!bibsAllowed) return Upsell();
  const bibs = Object.values(lib().bibs);
  return h('div', {},
    PluginHeader('library', { title: t('library.auto.main.annotatedBibliographies'), blurb: t('library.auto.main.collectionsOfSourcesWithAnnotations'), actions: h('button', { class: 'btn btn-sm btn-primary', onclick: newBib }, icon('plus', 14), t('library.auto.main.newBibliography')) }),
    bibs.length
      ? h('div', { class: 'bib-cards' }, bibs.map((b) => {
          const annotated = Object.entries(b.annotations).filter(([id, a]) => b.itemIds.includes(id) && a.text?.trim()).length;
          return h('a', { class: 'card bib-card', href: `#bib/${b.id}` },
            h('h3', {}, b.title),
            h('p', { class: 'muted' }, b.description || t('library.auto.main.noDescriptionYet')),
            h('div', { class: 'meter' }, h('span', { style: `width:${b.itemIds.length ? (annotated / b.itemIds.length) * 100 : 0}%` })),
            h('span', { class: 'small muted' }, t('library.auto.main.ofAnnotated', { annotated, x: n(b.itemIds.length, 'source'), x2: n(Object.keys(b.lexicon.terms).length, 'lexicon term'), x3: n(Object.keys(b.weeks).length, 'weekly brief') })));
        }))
      : h('p', { class: 'empty' }, t('library.auto.main.noBibliographiesYet')));
}

async function newBib() {
  const title = await uiPrompt(t('library.auto.main.nameOfTheBibliography'), t('library.auto.main.annotatedBibliography'));
  if (!title?.trim()) return;
  const bib = blankBib(title.trim());
  apply(col.add('bibs', bib));
  location.hash = `bib/${bib.id}`;
}

const updateBib = (bib, patch) => apply(col.update('bibs', bib.id, patch));

function BibPage(bib) {
  migrateBib(bib);
  const tabs = [
    { id: 'annotations', label: t('library.auto.main.annotations'), icon: 'doc' },
    { id: 'lexicon', label: t('library.auto.main.lexicon'), icon: 'tidy' },
    { id: 'groups', label: t('library.auto.main.groups'), icon: 'strategy' },
    { id: 'references', label: t('library.auto.exports.references'), icon: 'book' },
    { id: 'weekly', label: t('library.auto.main.weeklyBriefAndNewsletter'), icon: 'news' },
  ].map((tx) => ({ ...tx, href: `#bib/${bib.id}/${tx.id}` }));
  const [, , tab] = route();
  const current = tab || 'annotations';
  const body = { annotations: Annotations, lexicon: Lexicon, groups: Groups, references: References, weekly: Weekly }[current] ?? Annotations;
  return h('div', { class: 'bib-page' },
    PluginHeader('library', {
      title: bib.title,
      blurb: bib.description || t('library.auto.main.anAnnotatedBibliography'),
      actions: h('div', { class: 'lib-actions' },
        h('button', { class: 'btn btn-sm', onclick: () => pickItems(bib) }, icon('plus', 14), t('library.auto.main.addSources')),
        ImportButton(null, bib),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: async () => {
          const v = await uiForm({ title: t('library.auto.main.renameTheBibliography'), fields: [
            { name: 'title', label: t('library.auto.main.name'), value: bib.title, required: true },
            { name: 'description', label: t('library.auto.main.oneLineOnWhatIt'), value: bib.description ?? '' }] });
          if (!v) return;
          updateBib(bib, { title: v.title.trim() || bib.title, description: v.description.trim() });
          render();
        } }, t('library.auto.main.rename')),
        h('button', { class: 'btn btn-sm btn-ghost', 'aria-label': t('library.auto.main.deleteBibliography'), onclick: async () => { if (await uiConfirm(t('library.auto.main.deleteAndItsAnnotationsThe', { title: bib.title }))) { apply(col.remove('bibs', bib.id)); location.hash = 'bibs'; } } }, icon('trash', 14))),
      tabs, current,
    }),
    body(bib));
}

/** Pick library items to add to a bibliography. */
function pickItems(bib) {
  const chosen = new Set(bib.itemIds);
  let q = '';
  const listEl = h('div', { class: 'pick-list' });
  const draw = () => listEl.replaceChildren(...searchItems(lib(), q).sort((a, b) => sortKey(a.meta).localeCompare(sortKey(b.meta))).map((it) => h('label', { class: 'pick-row' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: chosen.has(it.id), onchange: (e) => (e.target.checked ? chosen.add(it.id) : chosen.delete(it.id)) }),
    h('span', { innerHTML: runsToHtml(apaReference(it.meta)) }))));
  draw();
  const dlg = h('dialog', { class: 'modal' },
    h('div', { class: 'modal-box pick-box' },
      h('h3', {}, t('library.auto.main.sourcesIn', { title: bib.title })),
      h('input', { class: 'input input-sm w-full', type: 'search', placeholder: t('library.auto.main.searchTheLibrary'), oninput: (e) => { q = e.target.value; draw(); } }),
      listEl,
      h('div', { class: 'modal-action' },
        h('button', { class: 'btn btn-sm', onclick: () => dlg.close() }, t('library.auto.dashiTools.cancel')),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => { updateBib(bib, { itemIds: [...chosen].filter((id) => lib().items[id]) }); dlg.close(); render(); } }, t('library.auto.main.save')))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

const bibItems = (bib) => bib.itemIds.map((id) => lib().items[id]).filter(Boolean);
const allTags = (bib) => [...new Set(Object.values(bib.annotations).flatMap((a) => a.tags ?? []))].sort();

function Annotations(bib) {
  const items = bibItems(bib).sort((a, b) => sortKey(a.meta).localeCompare(sortKey(b.meta)));
  const annotated = items.filter((it) => bib.annotations[it.id]?.text?.trim()).length;
  let filter = 'all';
  const listEl = h('div', { class: 'annotation-list' });
  const draw = () => listEl.replaceChildren(...items.filter((it) => {
    const a = bib.annotations[it.id];
    const len = annotationLength(wordCount(a?.text));
    return filter === 'all' || (filter === 'todo' ? len === 'empty' : filter === 'short' ? len === 'short' || len === 'long' : len === 'ok');
  }).map((it) => AnnotationCard(bib, it)));
  draw();
  if (!items.length) return h('div', { class: 'empty-state' }, h('p', {}, t('library.auto.main.noSourcesInThisBibliography')), h('button', { class: 'btn btn-sm btn-primary', onclick: () => pickItems(bib) }, t('library.auto.main.addSourcesFromTheLibrary')));
  return h('div', {},
    h('div', { class: 'lib-toolbar' },
      h('h2', {}, t('library.auto.main.ofAnnotated2', { annotated, x: n(items.length, 'source') })),
      h('div', { class: 'join' }, [['all', t('library.auto.main.all')], ['todo', t('library.auto.main.notStarted')], ['short', t('library.auto.main.tooShortOrLong')], ['ok', '200–600 words']].map(([id, label]) =>
        h('button', { class: `btn btn-xs join-item${filter === id ? ' btn-active' : ''}`, onclick: (e) => { filter = id; e.target.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('btn-active', b === e.target)); draw(); } }, label)))),
    bib.lexicon.constrainTags && h('p', { class: 'muted small' }, t('library.auto.main.tagsComeFromThisBibliographys')),
    listEl);
}

function AnnotationCard(bib, item) {
  const a = bib.annotations[item.id] ?? { text: '', tags: [] };
  const count = h('span', { class: 'word-count' });
  const meter = h('div', { class: 'word-meter', 'aria-hidden': 'true' }, h('span'));
  const show = (text) => {
    const w = wordCount(text);
    const len = annotationLength(w);
    count.textContent = t('library.auto.main.words2', { w, x: len === 'short' ? ` ${t('library.auto.main.toGo', { x: 200 - w })}` : len === 'long' ? ` ${t('library.auto.main.over', { x: w - 600 })}` : len === 'ok' ? ` ${t('library.auto.main.goodLength')}` : '' });
    count.dataset.len = len;
    meter.dataset.len = len;
    meter.firstChild.style.width = `${Math.min(100, (w / 600) * 100)}%`;
  };
  show(a.text);
  const save = (patch) => {
    const next = { ...a, ...patch, updatedAt: now(), by: me?.id ?? a.by ?? null, addedAt: a.addedAt ?? now() };
    apply(col.update('bibs', bib.id, { annotations: { ...lib().bibs[bib.id].annotations, [item.id]: next } }));
  };
  const author = a.by && org.staff[a.by];
  return h('article', { class: 'card annotation' },
    h('div', { class: 'annotation-head' },
      h('p', { class: 'reference', innerHTML: runsToHtml(style().reference(item.meta)) }),
      item.file && extOf(item.file.name) === 'pdf' && h('a', { class: 'btn btn-xs btn-ghost', href: `#read/${item.id}` }, t('library.auto.main.read2')),
      h('a', { class: 'btn btn-xs btn-ghost', href: `#item/${item.id}` }, t('library.auto.main.open')),
      h('button', { class: 'icon-button', 'aria-label': t('library.auto.main.takeOutOfThisBibliography'), title: t('library.auto.main.takeOutOfThisBibliography'), onclick: () => { updateBib(bib, { itemIds: bib.itemIds.filter((x) => x !== item.id) }); render(); } }, '×')),
    h('textarea', { class: 'textarea annotation-text', rows: 6, placeholder: t('library.auto.main.summariseTheSourceAssessIt'), 'aria-label': t('library.auto.main.annotationFor', { title: item.meta.title }),
      oninput: (e) => show(e.target.value), onchange: (e) => save({ text: e.target.value }) }, a.text ?? ''),
    h('div', { class: 'annotation-foot' },
      h('div', { class: 'word-box' }, meter, count),
      TagInput(a.tags ?? [], (tags) => { save({ tags }); render(); }, { label: t('library.auto.main.tags'), allowed: allowedTags(bib), suggestions: [...new Set([...allTags(bib), ...libraryTags(lib()).map((tx) => tx.tag)])] }),
      SuggestChips(bib, { title: item.meta.title, abstract: item.meta.abstract, text: a.text }, a.tags ?? [], (tag) => { save({ tags: [...(a.tags ?? []), tag] }); render(); }),
      a.updatedAt && h('span', { class: 'muted small' }, author ? Avatar(author, 18) : null, ` ${t('library.auto.main.week', { x: author ? author.name.split(' ')[0] : '', toLocaleDateString: new Date(a.updatedAt).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }), x2: weekKey(new Date(a.updatedAt)).split('-W')[1] })}`)));
}

/** The lexicon: a fixed vocabulary of terms in facets, scored against each source. */
function Lexicon(bib) {
  const lx = bib.lexicon;
  const facets = Object.values(lx.facets);
  const terms = Object.values(lx.terms).sort((a, b) => (lx.facets[a.facetId]?.name ?? '~').localeCompare(lx.facets[b.facetId]?.name ?? '~') || a.label.localeCompare(b.label));
  const items = bibItems(bib).sort((a, b) => sortKey(a.meta).localeCompare(sortKey(b.meta)));
  const setLx = (patch) => { updateBib(bib, { lexicon: { ...lib().bibs[bib.id].lexicon, ...patch } }); render(); };
  const cell = (itemId, termId) => lx.cells[itemId]?.[termId] ?? 0;
  const cycle = (itemId, termId) => {
    const v = (cell(itemId, termId) + 1) % 4;
    setLx({ cells: { ...lx.cells, [itemId]: { ...(lx.cells[itemId] ?? {}), [termId]: v } } });
  };
  const addTerm = async () => {
    const label = await uiPrompt(t('library.auto.main.newTermAWordOr'));
    if (!label?.trim()) return;
    if (terms.some((tx) => tx.label.toLowerCase() === label.trim().toLowerCase())) { uiAlert(t('library.auto.main.thatTermIsAlreadyIn')); return; }
    const id = uid('term');
    setLx({ terms: { ...lx.terms, [id]: { id, label: label.trim().toLowerCase(), definition: '', facetId: facets[0]?.id ?? null } } });
  };
  const addFacet = async () => {
    const name = await uiPrompt(t('library.auto.main.newFacetADimensionOf'));
    if (!name?.trim()) return;
    const id = uid('facet');
    setLx({ facets: { ...lx.facets, [id]: { id, name: name.trim() } } });
  };
  const LEVELS = [t('library.auto.main.notAddressed'), t('library.auto.main.mentioned'), t('library.auto.main.discussed'), t('library.auto.main.central')];
  return h('div', { class: 'lexicon' },
    h('p', { class: 'lede' }, t('library.auto.main.aConstrainedLexiconIsThe')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm toggle-primary', checked: !!lx.constrainTags, onchange: (e) => setLx({ constrainTags: e.target.checked }) }), t('library.auto.main.annotationTagsMustComeFrom')),
    h('div', { class: 'lex-columns' },
      h('section', { class: 'card' },
        h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.facets')), h('button', { class: 'btn btn-xs', onclick: addFacet }, t('library.main.addFacet'))),
        facets.length ? h('ul', { class: 'plain-list' }, facets.map((f) => h('li', {},
          h('input', { class: 'input input-xs', value: f.name, 'aria-label': t('library.auto.main.facetName'), onchange: (e) => setLx({ facets: { ...lx.facets, [f.id]: { ...f, name: e.target.value } } }) }),
          h('span', { class: 'muted small' }, n(terms.filter((tx) => tx.facetId === f.id).length, 'term')),
          h('button', { class: 'icon-button', 'aria-label': t('library.auto.main.remove3', { name: f.name }), onclick: () => { const next = { ...lx.facets }; delete next[f.id]; setLx({ facets: next }); } }, '×')))) : h('p', { class: 'muted small' }, t('library.auto.main.noFacetsYet'))),
      h('section', { class: 'card grow' },
        h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.terms', { length: terms.length })), h('button', { class: 'btn btn-xs', onclick: addTerm }, t('library.main.addTerm'))),
        terms.length ? h('table', { class: 'term-table' }, h('tbody', {}, terms.map((tx) => h('tr', {},
          h('td', {}, h('input', { class: 'input input-xs', value: tx.label, 'aria-label': t('library.auto.main.term'), onchange: (e) => setLx({ terms: { ...lx.terms, [tx.id]: { ...tx, label: e.target.value.trim().toLowerCase() } } }) })),
          h('td', {}, h('select', { class: 'select select-xs', 'aria-label': t('library.auto.main.facet'), onchange: (e) => setLx({ terms: { ...lx.terms, [tx.id]: { ...tx, facetId: e.target.value || null } } }) }, h('option', { value: '' }, t('library.auto.main.noFacet')), options(facets.map((f) => ({ id: f.id, label: f.name })), tx.facetId))),
          h('td', { class: 'grow' }, h('input', { class: 'input input-xs w-full', value: tx.definition ?? '', placeholder: t('library.auto.main.whatItMeansHere'), 'aria-label': t('library.auto.main.definition'), onchange: (e) => setLx({ terms: { ...lx.terms, [tx.id]: { ...tx, definition: e.target.value } } }) })),
          h('td', {}, h('button', { class: 'icon-button', 'aria-label': t('library.auto.main.remove4', { label: tx.label }), onclick: () => { const next = { ...lx.terms }; delete next[tx.id]; setLx({ terms: next }); } }, '×')))))) : h('p', { class: 'muted small' }, t('library.auto.main.noTermsYet')))),
    h('h2', {}, t('library.auto.main.matrix')),
    h('p', { class: 'muted small' }, `${t('library.auto.main.clickACellToStep')} `, LEVELS.map((l, i) => h('span', { class: 'lvl-key' }, h('i', { class: `lvl lvl-${i}` }), l)), '.'),
    terms.length && items.length ? h('div', { class: 'matrix-wrap' }, h('table', { class: 'matrix' },
      h('thead', {},
        h('tr', {}, h('th', {}), ...groupBy(terms, (tx) => tx.facetId).map(([fid, ts]) => h('th', { colspan: ts.length, class: 'facet-head' }, lx.facets[fid]?.name ?? t('library.auto.main.noFacet')))),
        h('tr', {}, h('th', { class: 'src-head' }, t('library.auto.main.source')), ...terms.map((tx) => h('th', { class: 'term-head', title: tx.definition || tx.label }, h('span', {}, tx.label))))),
      h('tbody', {}, items.map((it) => h('tr', {},
        h('th', { class: 'src' }, h('a', { href: `#item/${it.id}` }, apaCitation(it.meta).replace(/^\(|\)$/g, ''))),
        ...terms.map((tx) => { const v = cell(it.id, tx.id); return h('td', {}, h('button', { class: `lvl lvl-${v}`, title: `${it.meta.title} × ${tx.label}: ${LEVELS[v]}`, 'aria-label': t('library.auto.main.in', { label: tx.label, title: it.meta.title, x: LEVELS[v] }), onclick: () => cycle(it.id, tx.id) })); })))),
      h('tfoot', {}, h('tr', {}, h('th', {}, t('library.auto.main.sources')), ...terms.map((tx) => h('td', { class: 'num' }, String(items.filter((it) => cell(it.id, tx.id) > 0).length))))))) : h('p', { class: 'empty' }, t('library.auto.main.addTermsAndSourcesTo')));
}
const groupBy = (xs, key) => { const m = new Map(); for (const x of xs) { const k = key(x) ?? ''; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return [...m]; };

/** Groups: rules in a small grammar that sort the sources. */
function Groups(bib) {
  const groups = groupItems(lib(), bib);
  const setGroups = (list) => { updateBib(bib, { groups: list }); render(); };
  const rules = bib.groups;
  return h('div', { class: 'groups' },
    h('div', { class: 'groups-grid' },
      h('section', { class: 'card' },
        h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.rules')), h('button', { class: 'btn btn-xs', onclick: () => setGroups([...rules, { id: uid('group'), name: t('library.main.newGroup'), rule: 'tag:' }]) }, t('library.main.addRule'))),
        rules.length ? h('ol', { class: 'rule-list' }, rules.map((g, i) => {
          let err = '';
          try { parseRule(g.rule); } catch (e) { err = e.message; }
          return h('li', {},
            h('input', { class: 'input input-xs', value: g.name, placeholder: t('library.auto.main.groupName'), 'aria-label': t('library.auto.main.groupName'), onchange: (e) => setGroups(rules.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x))) }),
            h('input', { class: `input input-xs rule-input${err ? ' input-error' : ''}`, value: g.rule, 'aria-label': t('library.auto.main.rule'), spellcheck: false, onchange: (e) => setGroups(rules.map((x) => (x.id === g.id ? { ...x, rule: e.target.value } : x))) }),
            h('div', { class: 'rule-tools' },
              h('button', { class: 'icon-button', disabled: i === 0, 'aria-label': t('library.auto.main.moveUp'), onclick: () => { const next = [...rules]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; setGroups(next); } }, '↑'),
              h('button', { class: 'icon-button', 'aria-label': t('library.auto.main.removeRule'), onclick: () => setGroups(rules.filter((x) => x.id !== g.id)) }, '×')),
            err && h('span', { class: 'rule-error' }, err));
        })) : h('p', { class: 'muted small' }, t('library.auto.main.noRulesYetEverySource'))),
      h('section', { class: 'card grammar' },
        h('h3', {}, t('library.auto.main.theGroupingGrammar')),
        h('p', { class: 'small' }, t('library.main.ruleHelp')),
        h('table', { class: 'grammar-table' }, h('tbody', {}, [
          ['tag:housing', t('library.auto.main.annotatedWithATag')],
          ['term:equity', t('library.auto.main.scoresOnALexiconTerm')],
          [t('library.auto.main.facetPolicyLever'), t('library.auto.main.scoresOnAnyTermIn')],
          ['type:report', t('library.auto.main.aKindOfWorkReport')],
          ['year>=2020, year:2015..2019', t('library.auto.main.byYear')],
          ['author:okafor', t('library.auto.main.anAuthorsNameContains')],
          [t('library.auto.main.folderFieldNotes'), t('library.auto.main.inALibraryFolder')],
          [t('library.auto.main.hasAnnotationHasFile'), t('library.auto.main.hasOne')],
          ['words<200', t('library.auto.main.annotationLength')],
          ['resilience', t('library.auto.main.aWordInTheTitle')],
          [t('library.auto.main.byTagByYearBy'), t('library.auto.main.oneGroupPerValue')],
        ].map(([code, what]) => h('tr', {}, h('td', {}, h('code', {}, code)), h('td', { class: 'muted' }, what))))),
        h('p', { class: 'small' }, `${t('library.auto.main.example')} `, h('code', {}, RULE_EXAMPLE)))),
    h('h2', {}, t('library.auto.main.groups')),
    h('div', { class: 'group-cards' }, groups.map((g) => h('section', { class: 'card group-card' },
      h('h3', {}, g.name || t('library.auto.main.untitledGroup'), h('span', { class: 'badge badge-sm badge-ghost' }, g.itemIds.length)),
      g.rule && h('code', { class: 'small muted' }, g.rule),
      g.error ? h('p', { class: 'rule-error' }, g.error) : g.itemIds.length ? h('ul', { class: 'plain-list small' }, g.itemIds.map((id) => h('li', {}, h('a', { href: `#item/${id}` }, lib().items[id].meta.title || t('library.auto.reader.untitled')), h('span', { class: 'muted' }, ` ${apaCitation(lib().items[id].meta)}`)))) : h('p', { class: 'muted small' }, t('library.auto.main.noSourcesMatch'))))));
}

/** The APA reference list, whole or by group, to copy or download. */
let refsByGroup = false;
function References(bib) {
  const items = bibItems(bib);
  const st = style();
  const groups = refsByGroup ? groupItems(lib(), bib).filter((g) => g.itemIds.length) : [{ name: '', itemIds: items.map((i) => i.id) }];
  const list = (g) => referenceList(citeStyle, g.itemIds.map((id) => lib().items[id].meta));
  const markdown = () => groups.map((g) => `${g.name ? `## ${g.name}\n\n` : ''}${list(g).map(runsToMarkdown).join('\n\n')}`).join('\n\n');
  const extra = () => groups.flatMap((g) => referenceBlocks(g.itemIds.map((id) => lib().items[id]), g.name || null, st.reference));
  const dc = { title: `${bib.title}: ${st.listTitle.toLowerCase()}`, creator: [org.name], subject: allTags(bib), description: bib.description, language: 'en', date: new Date().toISOString().slice(0, 10) };
  const save = async (f) => {
    const blob = f.id === 'md' ? new Blob([`# ${bib.title}: ${st.listTitle}\n\n${markdown()}\n`], { type: f.type }) : await renderMarkdown('', f.id, { title: `${bib.title}: ${st.listTitle}`, dc, extraBlocks: extra(), org });
    download(blob, fileName(`${bib.title} ${st.listTitle.toLowerCase()}`, f.ext), f.type);
  };
  return h('div', { class: 'references' },
    h('div', { class: 'lib-toolbar' },
      h('h2', {}, `${st.listTitle} (${items.length})`),
      StylePicker(),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', checked: refsByGroup, onchange: (e) => { refsByGroup = e.target.checked; render(); } }), t('library.auto.main.byGroup')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-sm', onclick: () => navigator.clipboard?.writeText(groups.map((g) => `${g.name ? `${g.name}\n\n` : ''}${list(g).map(runsToText).join('\n\n')}`).join('\n\n')).then(() => toast(t('library.auto.main.copied'))) }, t('library.auto.main.copy')),
      FORMATS.map((f) => h('button', { class: 'btn btn-sm', onclick: () => save(f) }, f.label)),
      ExportRefs(() => items, t('library.auto.main.references', { title: bib.title }), { label: t('library.auto.main.zoteroBibtexRis') })),
    h('div', { class: 'card ref-sheet' }, groups.map((g) => [
      g.name && h('h3', {}, g.name),
      list(g).map((r) => h('p', { class: 'reference', innerHTML: runsToHtml(r) })),
    ]), !items.length && h('p', { class: 'empty' }, t('library.auto.main.noSourcesYet'))));
}

/** The weekly brief: state of play, policy brief, tag map and newsletter. */
let week = weekKey();
let briefEditor = null;
function Weekly(bib) {
  const w = bib.weeks[week] ?? { policy: '', stateOfPlay: '' };
  const notes = weekAnnotations(lib(), bib, week);
  const map = tagMap(bib, { week });
  const saveWeek = (patch) => updateBib(bib, { weeks: { ...lib().bibs[bib.id].weeks, [week]: { ...(lib().bibs[bib.id].weeks[week] ?? {}), ...patch, updatedAt: now() } } });
  const go = (k) => { week = k; render(); };
  const preview = h('div', { class: 'newsletter-preview' });
  const md = () => newsletter(lib(), lib().bibs[bib.id], week, { orgName: org.name });
  const drawPreview = () => { preview.innerHTML = toHtml(parseMarkdown(md())); };
  drawPreview();
  const dc = { title: t('library.auto.main.weekOf', { title: bib.title, weekLabel: weekLabel(week) }), creator: [org.name], subject: map.tags.map((tx) => tx.tag), language: 'en', date: new Date().toISOString().slice(0, 10), description: w.stateOfPlay?.slice(0, 280) };

  const policyHost = h('div', { class: 'brief-editor' });
  queueMicrotask(() => {
    try { briefEditor?.destroy(); } catch { /* gone */ }
    briefEditor = null;
    if (!window.toastui?.Editor) { policyHost.replaceChildren(h('textarea', { class: 'textarea w-full', rows: 12, onchange: (e) => { saveWeek({ policy: e.target.value }); drawPreview(); } }, w.policy ?? '')); return; }
    let tx;
    briefEditor = new window.toastui.Editor({
      el: policyHost, height: '360px', initialEditType: 'wysiwyg', previewStyle: 'tab', initialValue: w.policy ?? '', usageStatistics: false,
      placeholder: t('library.auto.main.purposeKeyFindingsImplicationsRecommendations'),
      toolbarItems: [['heading', 'bold', 'italic'], ['ul', 'ol'], ['link', 'quote']],
      events: { change: () => { clearTimeout(tx); tx = setTimeout(() => { saveWeek({ policy: briefEditor.getMarkdown() }); drawPreview(); }, 700); } },
    });
  });

  const sopWords = (text) => { const c = wordCount(text); return t('library.auto.main.ofAbout500Words', { c, x: c > 550 ? ` ${t('library.auto.main.aLittleLong')}` : '' }); };
  const sop = h('textarea', { class: 'textarea w-full', rows: 8, placeholder: t('library.auto.main.whereThingsStandThisWeek'), 'aria-label': t('library.auto.main.stateOfPlay'), oninput: (e) => { sopCount.textContent = sopWords(e.target.value); }, onchange: (e) => { saveWeek({ stateOfPlay: e.target.value }); drawPreview(); } }, w.stateOfPlay ?? '');
  const sopCount = h('span', { class: 'muted small' }, sopWords(w.stateOfPlay));
  const recs = h('textarea', { class: 'textarea w-full', rows: 5, placeholder: t('library.auto.main.n1WhatToDoBy'), 'aria-label': t('library.auto.main.recommendations'), onchange: (e) => { saveWeek({ recommendations: e.target.value }); drawPreview(); } }, w.recommendations ?? '');
  // The data model the brief is laid out by: remembered per bibliography.
  const models = frameworksFor(bib);
  const framework = w.framework ?? bib.framework ?? 'themes';
  const frameworkSelect = h('select', { class: 'select select-sm', 'aria-label': t('library.auto.main.layTheBriefOutBy'), title: t('library.auto.main.theDataModelTheDraft'),
    onchange: (e) => { updateBib(bib, { framework: e.target.value }); saveWeek({ framework: e.target.value }); } },
    options(models.map((m) => ({ id: m.id, label: m.label })), framework));
  const resources = weekResources(lib(), bib, week);

  return h('div', { class: 'weekly' },
    h('div', { class: 'week-bar' },
      h('button', { class: 'btn btn-sm btn-square', 'aria-label': t('library.auto.main.previousWeek'), onclick: () => go(shiftWeek(week, -1)) }, '‹'),
      h('div', { class: 'week-label' }, h('strong', {}, t('library.auto.main.week2', { x: week.split('-W')[1] })), h('span', { class: 'muted' }, weekLabel(week))),
      h('button', { class: 'btn btn-sm btn-square', 'aria-label': t('library.auto.main.nextWeek'), onclick: () => go(shiftWeek(week, 1)) }, '›'),
      week !== weekKey() && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => go(weekKey()) }, t('library.auto.main.thisWeek')),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, t('library.auto.main.thisWeek2', { x: n(notes.length, 'annotation'), x2: Object.keys(bib.weeks).length ? t('library.auto.main.briefsFor', { x: n(Object.keys(bib.weeks).length, 'week') }) : t('library.auto.main.noBriefsYet') })),
      h('label', { class: 'muted small week-model' }, `${t('library.auto.main.layTheBriefOutBy')} `, frameworkSelect),
      h('button', { class: 'btn btn-sm', disabled: !notes.length, title: t('library.auto.main.aFirstDraftFromThis'), onclick: async () => {
        if ((w.policy?.trim() || w.stateOfPlay?.trim() || w.recommendations?.trim()) && !await uiConfirm(t('library.auto.main.replaceThisWeeksBriefState'))) return;
        saveWeek(draftBrief(lib(), lib().bibs[bib.id], week, { framework: frameworkSelect.value }));
        render();
      } }, t('library.auto.main.draftFromThisWeeksAnnotations'))),
    h('div', { class: 'weekly-grid' },
      h('div', {},
        h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.stateOfPlay')), sopCount), sop),
        h('section', { class: 'card' }, h('h3', {}, t('library.auto.main.policyBrief')), policyHost),
        h('section', { class: 'card' }, h('h3', {}, t('library.auto.main.recommendations')), recs),
        h('section', { class: 'card' },
          h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.resources', { length: resources.length })), h('span', { class: 'muted small' }, t('library.auto.main.thisWeeksSourcesWithLinks'))),
          resources.length ? h('ul', { class: 'plain-list' }, resources.map((r) => h('li', {},
            h('a', { href: `#item/${r.id}` }, r.title), h('span', { class: 'muted small' }, ` ${r.cite} · ${r.kind}`),
            r.url && [' ', h('a', { class: 'small', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, t('library.main.linkOut'))]))) : h('p', { class: 'muted small' }, t('library.auto.main.sourcesYouAnnotateThisWeek'))),
        h('section', { class: 'card' },
          h('h3', {}, t('library.auto.main.thisWeeksAnnotations', { length: notes.length })),
          notes.length ? h('ul', { class: 'plain-list' }, notes.map(({ item, annotation }) => h('li', { class: 'week-note' },
            h('a', { href: `#bib/${bib.id}/annotations` }, item.meta.title), h('span', { class: 'muted small' }, ` ${t('library.auto.main.words3', { apaCitation: apaCitation(item.meta), wordCount: wordCount(annotation.text) })}`),
            h('div', { class: 'tag-row' }, (annotation.tags ?? []).map((tx) => h('span', { class: 'tag' }, tx)))))) : h('p', { class: 'muted small' }, t('library.auto.main.noAnnotationsWrittenThisWeek')))),
      h('div', {},
        h('section', { class: 'card' }, h('h3', {}, t('library.auto.main.tagMap')), TagMapView(map)),
        h('section', { class: 'card newsletter-card' },
          h('div', { class: 'section-head' }, h('h3', {}, t('library.auto.main.newsletter')), h('span', { class: 'muted small' }, t('library.auto.main.stateOfPlayBriefRecommendations'))),
          h('div', { class: 'row-actions' },
            FORMATS.map((f) => h('button', { class: 'btn btn-xs', onclick: async () => {
              const text = md();
              const blob = f.id === 'md' ? new Blob([text], { type: f.type }) : await renderMarkdown(text, f.id, { title: dc.title, dc, org });
              download(blob, fileName(`${bib.title} ${week}`, f.ext), f.type);
            } }, f.label)),
            h('button', { class: 'btn btn-xs', onclick: () => printHtml(dc.title, md(), { dc, org }) }, t('library.auto.main.print')),
            h('button', { class: 'btn btn-xs', onclick: () => {
              const html = toHtml(parseMarkdown(md()));
              const asText = () => navigator.clipboard?.writeText(md()).then(() => toast(t('library.auto.main.copiedAsText')));
              if (!window.ClipboardItem) { asText(); return; }
              const data = [new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([md()], { type: 'text/plain' }) })];
              navigator.clipboard.write(data).then(() => toast(t('library.auto.main.copiedReadyToPasteInto')), asText);
            } }, t('library.auto.main.copyForEmail'))),
          preview))));
}

/** Tags this week as a cloud sized by use, and the pairs that go together. */
function TagMapView(map) {
  if (!map.tags.length) return h('p', { class: 'muted small' }, t('library.auto.main.noTaggedAnnotationsThisWeek'));
  const max = map.tags[0].n;
  return h('div', {},
    h('div', { class: 'tag-cloud' }, map.tags.map((tx) => h('span', { class: 'cloud-tag', style: `font-size:${(0.85 + (tx.n / max) * 0.9).toFixed(2)}rem; --w:${(0.35 + (tx.n / max) * 0.65).toFixed(2)}`, title: `${tx.tag}: ${n(tx.n, 'annotation')}` }, tx.tag, h('small', {}, tx.n)))),
    map.pairs.length > 0 && h('div', {},
      h('h4', {}, t('library.auto.main.oftenTogether')),
      h('ul', { class: 'pair-list' }, map.pairs.slice(0, 8).map((p) => h('li', {}, h('span', { class: 'tag' }, p.a), h('span', { class: 'pair-line', style: `--n:${p.n}` }), h('span', { class: 'tag' }, p.b), h('span', { class: 'muted small' }, ` ${p.n}×`))))));
}

/* ---------- Tags ---------- */

/** The bibliography an item is in (the first), for lexicon suggestions. */
const bibOf = (item) => Object.values(lib().bibs).find((b) => b.itemIds.includes(item.id)) ?? null;

/** Tags suggested from what a source says: the lexicon's terms first, then tags the library already uses. */
function SuggestChips(bib, source, has, onAdd) {
  const extra = suggestTags(lib(), bib, { ...source, has }).slice(0, 8).map((x) => ({ tag: x.tag, why: x.from, title: x.from === 'lexicon' ? t('library.auto.main.fromTheLexicon', { x: x.facet ? ` (${x.facet})` : '' }) : t('library.auto.main.aTagAlreadyUsedIn') }));
  // Then the semantic suggester: tags on similar sources, and themes (platform/tagSuggest.js).
  const vocab = tagVocab(Object.values(lib().items).map((it) => ({ text: [it.meta?.title, it.meta?.abstract, it.meta?.note].filter(Boolean).join('. '), tags: [...(it.tags ?? []), ...(it.meta?.keywords ?? [])] })));
  return TagSuggest({ text: [source.title, source.abstract, source.text].filter(Boolean).join('. '), have: has, vocab, extra, limit: 6, onAdd });
}

/** A cloud of tags, sized by how many items carry each; each links to its items. */
function Cloud(tags, { max = Infinity } = {}) {
  const shown = tags.slice(0, max);
  const top = shown[0]?.n ?? 1;
  return h('div', { class: 'tag-cloud' }, shown.sort((a, b) => a.tag.localeCompare(b.tag)).map((tx) =>
    h('a', { class: 'cloud-tag', href: `#tag/${encodeURIComponent(tx.tag)}`, style: `font-size:${(0.85 + (tx.n / top) * 0.9).toFixed(2)}rem; --w:${(0.35 + (tx.n / top) * 0.65).toFixed(2)}`, title: `${tx.tag}: ${n(tx.n, 'item')}` }, tx.tag, h('small', {}, tx.n))));
}

function MiniCloud() {
  const tags = libraryTags(lib());
  if (!tags.length) return null;
  return h('aside', { class: 'card lib-cloud', 'aria-label': t('library.auto.main.tags') },
    h('div', { class: 'section-head' }, h('h3', {}, icon('tag', 15), ` ${t('library.auto.main.tags')}`), h('a', { class: 'small', href: '#tags' }, t('library.auto.main.all2', { length: tags.length }))),
    Cloud(tags, { max: 24 }));
}

function TagsPage() {
  const tags = libraryTags(lib());
  return h('div', {},
    PluginHeader('library', { title: t('library.auto.main.tags'), blurb: 'Every tag in the library: on items, in annotations, and keywords. Bigger means more items. Pick one to see its items; rename or merge tags to keep your vocabulary tidy.' }),
    tags.length ? [
      h('section', { class: 'card' }, Cloud(tags)),
      h('table', { class: 'lib-table' }, h('thead', {}, h('tr', {}, h('th', {}, t('library.auto.main.tag')), h('th', { class: 'num' }, t('library.auto.main.items')), h('th', {}, ''))),
        h('tbody', {}, tags.map((tx) => h('tr', {},
          h('td', {}, h('a', { class: 'tag', href: `#tag/${encodeURIComponent(tx.tag)}` }, tx.tag)),
          h('td', { class: 'num' }, String(tx.n)),
          h('td', {}, h('button', { class: 'btn btn-xs btn-ghost', onclick: () => renameTagEverywhere(tx.tag) }, t('library.auto.main.renameOrMerge')))))))]
      : h('p', { class: 'empty' }, t('library.auto.main.noTagsYetTagItems')));
}

function TagPage(tag) {
  const items = itemsTagged(lib(), tag).sort((a, b) => sortKey(a.meta).localeCompare(sortKey(b.meta)));
  const notes = (it) => Object.values(lib().bibs).map((b) => ({ b, a: b.annotations[it.id] })).filter((x) => x.a?.text?.trim() && (x.a.tags ?? []).includes(tag));
  return h('div', {},
    h('nav', { class: 'crumbs' }, h('a', { href: '#tags' }, t('library.auto.main.tags')), ' / ', h('span', {}, tag)),
    PluginHeader('library', { title: `#${tag}`, blurb: t('library.auto.main.tagged', { x: n(items.length, 'item'), tag }), actions: h('button', { class: 'btn btn-sm btn-ghost', onclick: () => renameTagEverywhere(tag) }, t('library.auto.main.renameOrMerge')) }),
    items.length ? h('div', { class: 'tag-items' }, items.map((it) => h('article', { class: 'card tag-item' },
      h('p', { class: 'reference', innerHTML: runsToHtml(apaReference(it.meta)) }),
      h('div', { class: 'row-actions' }, h('a', { class: 'btn btn-xs', href: `#item/${it.id}` }, t('library.auto.main.open')), h('span', { class: 'badge badge-sm badge-ghost' }, formatLabel(it))),
      notes(it).map(({ b, a }) => h('blockquote', { class: 'tag-note' }, h('span', {}, a.text.length > 320 ? `${a.text.slice(0, 320)}…` : a.text), h('a', { class: 'muted small', href: `#bib/${b.id}/annotations` }, ` · ${b.title}`))))))
      : h('p', { class: 'empty' }, t('library.auto.main.nothingCarriesThisTagAny')));
}

async function renameTagEverywhere(from) {
  const to = await uiPrompt(t('library.auto.main.renameToAnExistingTag', { from }), from);
  if (!to?.trim() || to.trim().toLowerCase() === from) return;
  const { items, bibs } = renameTag(lib(), from, to);
  const ops = [
    ...Object.entries(items).map(([id, patch]) => col.update('items', id, { ...patch, updatedAt: now() })),
    ...Object.entries(bibs).map(([id, patch]) => col.update('bibs', id, patch)),
  ];
  if (ops.length) apply(col.batch(ops));
  toast(t('library.auto.main.renamedToAcrossAnd', { from, toLowerCase: to.trim().toLowerCase(), x: n(Object.keys(items).length, 'item'), x2: n(Object.keys(bibs).length, 'bibliography', 'bibliographies') }));
  location.hash = `tag/${encodeURIComponent(to.trim().toLowerCase())}`;
  render();
}

/* ---------- Add a reading: one form from the library's home ---------- */

/** The form's state, kept across redraws (each save redraws the page). */
const qa = { mode: 'file', title: '', url: '', pickId: '', text: '', tags: [], keywords: '', bibId: null, file: null, open: null };
try { qa.bibId = localStorage.getItem('dashi.library.quickBib'); } catch { /* private window */ }

function QuickAdd() {
  const bibs = bibsAllowed ? Object.values(lib().bibs).sort((a, b) => a.title.localeCompare(b.title)) : [];
  if (!bibs.find((b) => b.id === qa.bibId)) qa.bibId = bibs[0]?.id ?? '';
  const bib = () => lib().bibs[qa.bibId] ?? null;
  const thisWeek = () => (bib() ? weekAnnotations(lib(), bib(), weekKey()).length : 0);
  const status = h('p', { class: 'muted small', role: 'status' });

  const modes = [['file', 'upload', t('library.auto.main.uploadAFile')], ['link', 'link', t('library.auto.main.pasteALink')], ['dashi', 'doc', t('library.auto.main.fromDashi')]];
  const source = h('div', { class: 'qa-source' });
  const drawSource = () => {
    if (qa.mode === 'file') {
      source.replaceChildren(h('label', { class: 'qa-drop' },
        h('input', { type: 'file', accept: ACCEPT, class: 'sr-only', 'aria-label': t('library.auto.main.chooseAFile'), onchange: (e) => {
          qa.file = e.target.files[0] ?? null;
          if (qa.file && !qa.title) { qa.title = titleFromName(qa.file.name); titleInput.value = qa.title; refreshSuggest(); }
          drawSource();
        } }),
        icon('upload', 18), h('span', {}, qa.file ? `${qa.file.name} · ${size(qa.file.size)}` : t('library.auto.main.chooseAPdfWordFile'))));
    } else if (qa.mode === 'link') {
      source.replaceChildren(h('input', { class: 'input input-sm w-full', type: 'url', placeholder: 'https://…', value: qa.url, 'aria-label': t('library.auto.main.webAddress'), oninput: (e) => { qa.url = e.target.value.trim(); } }));
    } else {
      const items = Object.values(lib().items).sort((a, b) => (b.kind === 'doc') - (a.kind === 'doc') || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      source.replaceChildren(h('select', { class: 'select select-sm w-full', 'aria-label': t('library.auto.main.aDashiDocOrSomething'), onchange: (e) => {
        qa.pickId = e.target.value;
        const it = lib().items[qa.pickId];
        if (it) { qa.title = it.meta.title; titleInput.value = qa.title; refreshSuggest(); }
      } }, h('option', { value: '' }, t('library.auto.main.pickADashiDocOr')),
        items.map((it) => h('option', { value: it.id, selected: it.id === qa.pickId }, `${it.kind === 'doc' ? `${t('library.auto.main.dashiDoc')} ` : `${formatLabel(it)} · `}${it.meta.title || t('library.auto.reader.untitled')}`))));
    }
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('btn-active', b.dataset.mode === qa.mode));
  };
  const tabs = h('div', { class: 'join' }, modes.map(([id, ic, label]) => h('button', { type: 'button', class: 'btn btn-sm join-item', 'data-mode': id, onclick: () => { qa.mode = id; drawSource(); } }, icon(ic, 14), label)));

  const titleInput = h('input', { class: 'input input-sm w-full', placeholder: t('library.auto.main.title'), value: qa.title, 'aria-label': t('library.auto.main.title'), oninput: (e) => { qa.title = e.target.value; }, onchange: refreshSuggestLater });
  const count = h('span', { class: 'word-count' });
  const showCount = () => { const w = wordCount(qa.text); const len = annotationLength(w); count.textContent = t('library.auto.main.words2', { w, x: len === 'short' ? ` ${t('library.auto.main.toGo', { x: 200 - w })}` : len === 'long' ? ` ${t('library.auto.main.over', { x: w - 600 })}` : len === 'ok' ? ` ${t('library.auto.main.goodLength')}` : '' }); count.dataset.len = len; };
  const textArea = h('textarea', { class: 'textarea w-full', rows: 5, 'aria-label': t('library.auto.main.annotation'), placeholder: t('library.auto.main.yourAnnotationWhatItSays'),
    oninput: (e) => { qa.text = e.target.value; showCount(); }, onchange: refreshSuggestLater }, qa.text);
  showCount();
  const tagHost = h('div');
  const suggestHost = h('div');
  const drawTags = () => tagHost.replaceChildren(TagInput(qa.tags, (tags) => { qa.tags = tags; drawTags(); refreshSuggest(); }, { label: t('library.auto.main.tags'), allowed: bib() ? allowedTags(bib()) : null, suggestions: libraryTags(lib()).map((tx) => tx.tag) }));
  function refreshSuggest() { suggestHost.replaceChildren(SuggestChips(bib(), { title: qa.title, text: qa.text }, qa.tags, (tag) => { qa.tags = [...qa.tags, tag]; drawTags(); refreshSuggest(); }) ?? ''); }
  function refreshSuggestLater() { setTimeout(refreshSuggest, 0); }
  drawTags();
  refreshSuggest();
  const keywords = h('input', { class: 'input input-sm w-full', placeholder: t('library.auto.main.keywordsSeparatedByCommas'), value: qa.keywords, 'aria-label': t('library.auto.main.keywords'), oninput: (e) => { qa.keywords = e.target.value; } });
  const bibSelect = bibs.length
    ? h('select', { class: 'select select-sm', 'aria-label': t('library.auto.main.bibliography'), onchange: (e) => { qa.bibId = e.target.value; try { localStorage.setItem('dashi.library.quickBib', qa.bibId); } catch { /* fine */ } drawTags(); refreshSuggest(); weekNote.textContent = weekText(); } },
        options(bibs.map((b) => ({ id: b.id, label: b.title })), qa.bibId), h('option', { value: '' }, t('library.auto.main.noBibliographyKeepTheNote')))
    : null;
  const weekText = () => (bib() ? t('library.auto.main.annotatedInThisWeek', { x: n(thisWeek(), 'source'), title: bib().title }) : '');
  const weekNote = h('span', { class: 'muted small' }, weekText());

  const save = async (e) => {
    e.preventDefault();
    let item = null;
    const kws = qa.keywords.split(',').map((x) => x.trim()).filter(Boolean);
    try {
      if (qa.mode === 'file') {
        if (!qa.file) { status.textContent = t('library.auto.main.chooseAFileFirst'); return; }
        if (qa.file.size > maxUploadMb() * 1048576) { status.textContent = t('library.auto.main.thatFileIsOverMb', { maxUploadMb: maxUploadMb() }); return; }
        status.textContent = t('library.auto.main.uploading', { name: qa.file.name });
        const mediaId = await putMedia(qa.file, { kind: 'document', onProgress: (p) => { status.textContent = t('library.auto.main.uploading2', { name: qa.file.name, round: Math.round(p * 100) }); } });
        item = { id: uid('doc'), kind: 'file', folderId: null, tags: [], meta: blankMeta({ type: /\.dashi-map\.json$/i.test(qa.file.name) ? 'dataset' : typeForFile(qa.file.name), title: qa.title.trim() || titleFromName(qa.file.name) }),
          file: { mediaId, name: qa.file.name, size: qa.file.size, type: qa.file.type || 'application/octet-stream' }, createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null };
      } else if (qa.mode === 'link') {
        if (!/^https?:\/\//i.test(qa.url)) { status.textContent = t('library.auto.main.pasteAWebAddressThat'); return; }
        const gdoc = /^https:\/\/(docs|drive)\.google\.com\//.test(qa.url);
        item = { id: uid('doc'), kind: gdoc ? 'gdoc' : 'link', url: qa.url, folderId: null, tags: [], meta: blankMeta({ type: gdoc ? 'manuscript' : 'webpage', title: qa.title.trim() || qa.url, URL: qa.url, accessed: new Date().toISOString().slice(0, 10) }), createdAt: now(), updatedAt: now(), createdBy: me?.id ?? null };
      } else {
        if (!lib().items[qa.pickId]) { status.textContent = t('library.auto.main.pickADashiDocOr2'); return; }
      }
    } catch (err) { status.textContent = err.message; return; }
    const id = item?.id ?? qa.pickId;
    const ops = [];
    if (item) ops.push(col.add('items', { ...item, meta: { ...item.meta, keywords: kws } }));
    else if (kws.length) { const ex = lib().items[id]; ops.push(col.update('items', id, { meta: { ...ex.meta, keywords: [...new Set([...(ex.meta.keywords ?? []), ...kws])] }, updatedAt: now() })); }
    const b = bib();
    if (b) {
      const prev = b.annotations[id] ?? {};
      const annotation = { ...prev, text: qa.text.trim() || prev.text || '', tags: [...new Set([...(prev.tags ?? []), ...qa.tags])], updatedAt: now(), by: me?.id ?? null, addedAt: prev.addedAt ?? now() };
      ops.push(col.update('bibs', b.id, { itemIds: [...new Set([...b.itemIds, id])], annotations: { ...b.annotations, [id]: annotation } }));
    } else {
      const base = item ?? lib().items[id];
      const patch = { tags: [...new Set([...(base.tags ?? []), ...qa.tags])] };
      if (qa.text.trim()) patch.meta = { ...base.meta, ...(item ? { keywords: kws } : {}), note: [base.meta.note, qa.text.trim()].filter(Boolean).join('\n\n') };
      if (item) ops[0] = col.add('items', { ...item, ...patch, meta: patch.meta ?? { ...item.meta, keywords: kws } });
      else ops.push(col.update('items', id, { ...patch, updatedAt: now() }));
    }
    apply(col.batch(ops));
    const title = lib().items[id]?.meta.title ?? 'it';
    Object.assign(qa, { title: '', url: '', pickId: '', text: '', tags: [], keywords: '', file: null, open: true });
    lastNote = b ? t('library.auto.main.addedToAnnotatedThisWeek', { title, title2: b.title, x: n(weekAnnotations(lib(), lib().bibs[b.id], weekKey()).length, 'source') }) : t('library.auto.main.addedToTheLibrary', { title });
    toast(lastNote);
    render();
    requestAnimationFrame(() => document.querySelector('.quick-add input[aria-label="Title"]')?.focus());
  };

  drawSource();
  // Closed until asked for, but always the first thing on the page.
  const open = qa.open ?? false;
  return h('details', { class: 'card quick-add', open, ontoggle: (e) => { qa.open = e.target.open; } },
    h('summary', {},
      h('span', { class: 'qa-badge' }, icon('plus', 16)),
      h('span', { class: 'qa-sum' }, h('strong', {}, t('library.auto.main.addAReading')), h('span', { class: 'muted small' }, t('library.auto.main.uploadLinkOrPickIt'))),
      weekNote,
      h('span', { class: 'qa-chev', 'aria-hidden': 'true' }, icon('chevronDown', 16))),
    h('form', { class: 'qa-form', onsubmit: save },
      h('div', { class: 'qa-row' }, tabs),
      source,
      titleInput,
      textArea,
      h('div', { class: 'qa-row' }, h('div', { class: 'word-box' }, count)),
      tagHost,
      suggestHost,
      keywords,
      h('div', { class: 'qa-row' },
        bibSelect ?? h('span', { class: 'muted small' }, bibsAllowed ? h('span', {}, `${t('library.auto.main.noBibliographiesYet')} `, h('a', { href: '#bibs' }, t('library.auto.main.makeOne')), ` ${t('library.auto.main.toCollectAnnotationsByWeek')}`) : t('library.main.bibsPlanNote')),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, t('library.auto.main.addAndAnnotate'))),
      status));
}

render();
