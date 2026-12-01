import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { uiAlert, uiConfirm, uiPrompt } from '../../ui/dialog.js';
import { putMedia, mediaUrl } from '../../platform/media.js';
import { isAudioFile } from '../../platform/podcasts.js';
import { uid } from '../../core/ops.js';
import { audioContext, keepBuffer } from './audio.js';
import { clock } from './project.js';
import { prettySize } from '../../platform/assetHub.js';
import { sessionFromFile } from './slides.js';
import { PluginHeader } from '../../ui/PluginHeader.js';
import { Drawer } from '../../ui/drawer.js';
import { TagSuggest } from '../../ui/TagSuggest.js';
import { tagVocab } from '../../platform/tagSuggest.js';
import { showsInOrder } from '../../platform/podcasts.js';
import { locale, t } from '../../i18n/index.js';

/**
 * The studio's audio files (alpha 0.3): every recording, import, jingle and
 * bed the org has, kept in the podcasts document as `files`, so a station
 * can hold many audio files and reuse them across sessions. The same files
 * show in the Asset manager as assets ("Studio audio"), like episodes do.
 *
 *   AudioFile { id, name, mediaId, duration, size, type, origin: 'import' | 'recording' | 'mixdown',
 *               tags: [], createdAt, createdBy }
 *
 *   #studio/files         the file manager (StudioFiles)
 *   FilesPicker(ctx, …)   the lighter chooser in a session's dock
 *
 * ctx = { store, col, doc(), org, go(hash) }
 */
export const ORIGINS = { import: t('listen.files.imported'), recording: t('listen.files.recordedHere'), mixdown: t('listen.files.mixdown') };

/** Keep a file the studio already stored (a take, an import) in the org's audio files. */
export function rememberFile(ctx, { mediaId, name, duration, size, type, origin = 'import' }) {
  const existing = Object.values(ctx.doc().files ?? {}).find((f) => f.mediaId === mediaId);
  if (existing) return existing;
  const file = { id: uid('aud'), name, mediaId, duration: Math.round((duration ?? 0) * 10) / 10, size: size ?? null, type: type ?? 'audio/wav', origin, tags: [], createdAt: new Date().toISOString(), createdBy: ctx.me ?? null };
  ctx.store.apply(ctx.col.add('files', file));
  return file;
}

/** Upload audio files from the computer into the library: returns the files kept. */
export async function uploadFiles(ctx, fileList, say = () => {}) {
  const out = [];
  for (const f of fileList) {
    if (!isAudioFile(f) && !/^audio\//.test(f.type)) { uiAlert(t('listen.files.isntAnAudioFileMp3', { name: f.name })); continue; }
    try {
      say(t('listen.studio.saving', { name: f.name }));
      const buf = await audioContext().decodeAudioData(await f.arrayBuffer());
      const mediaId = await putMedia(f, { onProgress: (p) => say(t('listen.studio.saving2', { name: f.name, floor: Math.floor(p * 100) })) });
      keepBuffer({ mediaId }, buf);
      out.push(rememberFile(ctx, { mediaId, name: f.name.replace(/\.[a-z0-9]+$/i, ''), duration: buf.duration, size: f.size, type: f.type, origin: 'import' }));
    } catch (err) { uiAlert(t('listen.studio.couldntBringIn', { name: f.name, message: err.message })); }
  }
  say(out.length ? t('listen.files.nIn', { n: out.length }) : '');
  return out;
}

/** The sessions that use a file. */
export const usesOf = (doc, file) => Object.values(doc.projects ?? {}).filter((p) =>
  Object.values(p.clips ?? {}).some((c) => c.source?.mediaId === file.mediaId) || (p.pads ?? []).some((d) => d.source?.mediaId === file.mediaId));

/** The episodes that play a file (podBeam imports, mixdowns published as episodes). */
export const episodesOf = (doc, file) => Object.values(doc.episodes ?? {}).filter((e) => e.audio?.mediaId === file.mediaId);

/**
 * Alpha 0.3 PR 17: open a file in the studio's multitrack (DAW) view. The
 * first time makes a session from it (with its slide show, if it has one);
 * after that it goes back to that session.
 */
export function openInStudio(ctx, file) {
  const doc = ctx.doc();
  const had = Object.values(doc.projects ?? {}).find((p) => p.fromFile === file.id);
  if (had) return ctx.go(`studio/${had.id}`);
  const p = sessionFromFile(file, { podcastId: showsInOrder(doc)[0]?.id ?? null });
  ctx.store.apply(ctx.col.add('projects', p));
  ctx.go(`studio/${p.id}`);
}

/** A small play button that plays a file (one at a time across the page). */
let playing = null;
function PlayButton(file) {
  const btn = h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square af-play', 'aria-label': t('listen.files.play', { name: file.name }), title: t('listen.player.play') }, icon('play', 14));
  btn.onclick = async () => {
    if (playing?.btn === btn) { playing.audio.pause(); playing = null; btn.replaceChildren(icon('play', 14)); return; }
    if (playing) { playing.audio.pause(); playing.btn.replaceChildren(icon('play', 14)); }
    const url = await mediaUrl(file.mediaId);
    if (!url) return uiAlert(t('listen.files.thatFileIsMissingIt'));
    const audio = new Audio(url);
    playing = { audio, btn };
    btn.replaceChildren(icon('pause', 14));
    audio.onended = () => { btn.replaceChildren(icon('play', 14)); if (playing?.btn === btn) playing = null; };
    audio.play().catch(() => {});
  };
  return btn;
}

const sorted = (doc) => Object.values(doc.files ?? {}).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

/** #studio/files: every audio file, to upload, play, rename, tag or delete. */
export function StudioFiles(ctx) {
  let query = '';
  let origin = 'all';
  const status = h('span', { class: 'muted small', role: 'status' });
  const say = (tt) => { status.textContent = tt; };
  const input = h('input', { type: 'file', accept: '.mp3,.wav,.m4a,audio/*', multiple: true, class: 'sr-only', onchange: async (e) => { await uploadFiles(ctx, [...e.target.files], say); e.target.value = ''; draw(); } });
  const list = h('div', { class: 'af-list' });
  const draw = () => {
    const doc = ctx.doc();
    const all = sorted(doc);
    const q = query.toLowerCase();
    const shown = all.filter((f) => (origin === 'all' || f.origin === origin) && (!q || [f.name, f.description, f.credit, ...(f.tags ?? [])].filter(Boolean).join(' ').toLowerCase().includes(q)));
    list.replaceChildren(shown.length ? h('table', { class: 'table af-table' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, t('listen.format.name')), h('th', {}, t('listen.files.length')), h('th', {}, t('listen.files.whereFrom')), h('th', {}, t('listen.files.usedIn')), h('th', {}, ''))),
      h('tbody', {}, shown.map((f) => {
        const uses = usesOf(doc, f);
        return h('tr', {},
          h('td', {}, PlayButton(f)),
          h('td', {}, h('button', { type: 'button', class: 'af-name', title: t('listen.files.detailsTagsAndCopies'), onclick: () => FileTray(ctx, f.id, draw) }, f.name), f.slides?.length > 0 && h('span', { class: 'af-slides', title: t('listen.files.thisFileHasASlide') }, icon('image', 12), t('listen.files.slides', { n: f.slides.length })), h('small', { class: 'muted af-size' }, [prettySize(f.size), (f.tags ?? []).map((tt) => `#${tt}`).join(' ')].filter(Boolean).join(' · '))),
          h('td', { class: 'af-num' }, clock(f.duration ?? 0, { tenths: false })),
          h('td', {}, ORIGINS[f.origin] ?? t('listen.files.imported')),
          h('td', {}, (() => {
            const links = [...episodesOf(doc, f).map((e) => h('a', { href: `#episodes/${e.id}` }, t('listen.files.episodeCode', { code: `${e.season ? `S${e.season} ` : ''}E${e.number ?? ''}` }))), ...uses.map((p) => h('a', { href: `#studio/${p.id}` }, p.title))];
            return links.length ? links.slice(0, 2).map((a, i) => [i ? ', ' : '', a]) : h('span', { class: 'muted' }, t('listen.files.notUsedYet'));
          })()),
          h('td', { class: 'af-tools' },
            h('button', { type: 'button', class: 'btn btn-xs af-open', title: t('listen.files.openItInTheStudios'), onclick: () => openInStudio(ctx, f) }, icon('waveform', 13), t('listen.files.editInStudio')),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => FileTray(ctx, f.id, draw) }, t('listen.files.details')),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: async () => { const n = await uiPrompt(t('listen.format.name'), f.name, { title: t('listen.files.renameTheFile'), ok: t('listen.files.rename') }); if (n?.trim()) { ctx.store.apply(ctx.col.update('files', f.id, { name: n.trim() })); draw(); } } }, t('listen.files.rename')),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: async () => { const tt = await uiPrompt(t('listen.files.tagsSeparatedByCommas'), (f.tags ?? []).join(', '), { title: t('listen.files.tagTheFile'), ok: t('listen.files.save') }); if (tt != null) { ctx.store.apply(ctx.col.update('files', f.id, { tags: tt.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean) })); draw(); } } }, t('listen.main.tags')),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-error', 'aria-label': t('listen.files.delete', { name: f.name }), onclick: async () => {
              if (!await uiConfirm(uses.length ? t('listen.files.usedInSessions', { name: f.name, n: uses.length }) : t('listen.files.deleteFromTheList', { name: f.name }))) return;
              ctx.store.apply(ctx.col.remove('files', f.id)); draw();
            } }, icon('trash', 13))));
      })))
      : h('p', { class: 'empty' }, all.length ? t('listen.files.nothingMatches') : t('listen.files.noAudioFilesYetUpload')));
  };
  const counts = () => { const all = sorted(ctx.doc()); return Object.fromEntries(['all', ...Object.keys(ORIGINS)].map((k) => [k, k === 'all' ? all.length : all.filter((f) => f.origin === k).length])); };
  const c = counts();
  const seg = h('div', { class: 'join af-filter' }, ['all', ...Object.keys(ORIGINS)].map((k) => h('button', { type: 'button', class: `btn btn-sm join-item${origin === k ? ' btn-active' : ''}`, onclick: (e) => { origin = k; [...seg.children].forEach((b) => b.classList.toggle('btn-active', b === e.currentTarget)); draw(); } }, k === 'all' ? t('listen.files.all', { all: c.all }) : `${ORIGINS[k]} ${c[k]}`)));
  draw();
  return h('div', { class: 'pc-main af' },
    PluginHeader('podcasts', { title: t('listen.main.audioFiles'), actions: [h('label', { class: 'btn btn-primary btn-sm' }, icon('upload', 15), t('listen.files.uploadAudio'), input)] }),
    h('div', { class: 'af-bar' },
      h('label', { class: 'input input-sm af-search' }, icon('search', 14), h('input', { type: 'search', placeholder: t('listen.files.searchNamesAndTags'), oninput: (e) => { query = e.target.value; draw(); } })),
      seg, status),
    list);
}

/**
 * One audio file in a tray (d, 2026-11-27): a scaled-back asset manager. Its name, a description,
 * credit and licence, tags; save a copy (the same sound under a new name, for another edit); edit it
 * in the studio; delete it. Changes save as you go.
 */
function FileTray(ctx, id, redraw) {
  const cur = () => ctx.doc().files?.[id];
  const f0 = cur();
  if (!f0) return;
  const put = (patch) => { ctx.store.apply(ctx.col.update('files', id, patch)); redraw(); };
  const fieldOf = (label, el, note) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, label), el, note && h('span', { class: 'label muted small' }, note));
  const text = (key, ph) => h('input', { class: 'input input-sm w-full', value: f0[key] ?? '', placeholder: ph, onchange: (e) => put({ [key]: e.target.value.trim() }) });
  // Tags, with suggestions from the name and description and the tags on the other files.
  const tagsHost = h('div');
  const TagsField = () => { drawTags(); return tagsHost; };
  const drawTags = () => {
    const f = cur();
    if (!f) return;
    const others = Object.values(ctx.doc().files ?? {}).filter((x) => x.id !== id).map((x) => ({ text: [x.name, x.description].filter(Boolean).join('. '), tags: x.tags ?? [] }));
    tagsHost.replaceChildren(
      fieldOf(t('listen.main.tags'), h('input', { class: 'input input-sm w-full', value: (f.tags ?? []).join(', '), placeholder: t('listen.files.interviewIntroBed'), onchange: (e) => { put({ tags: e.target.value.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean) }); drawTags(); } }), t('listen.files.separatedByCommasSearchFinds')),
      TagSuggest({ text: [f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' '), f.description, f.credit].filter(Boolean).join('. '), have: f.tags ?? [], vocab: tagVocab(others),
        onAdd: (tag) => { put({ tags: [...new Set([...(cur().tags ?? []), tag])] }); drawTags(); } }));
  };
  const body = () => {
    const f = cur();
    if (!f) return h('p', { class: 'empty' }, t('listen.files.thatFileWasDeleted'));
    const doc = ctx.doc();
    const uses = usesOf(doc, f);
    const eps = episodesOf(doc, f);
    return h('div', { class: 'af-tray lx-form' },
      h('div', { class: 'af-tray-play' }, PlayButton(f), h('span', {}, clock(f.duration ?? 0, { tenths: false })), h('span', { class: 'muted small' }, [prettySize(f.size), ORIGINS[f.origin] ?? t('listen.files.imported'), f.createdAt && new Date(f.createdAt).toLocaleDateString(locale())].filter(Boolean).join(' · '))),
      fieldOf(t('listen.format.name'), h('input', { class: 'input input-sm w-full', value: f.name, onchange: (e) => { if (e.target.value.trim()) { put({ name: e.target.value.trim() }); d.setTitle(e.target.value.trim(), t('listen.files.audioFile')); } } })),
      fieldOf(t('listen.main.description'), h('textarea', { class: 'textarea textarea-sm w-full', rows: 3, placeholder: t('listen.files.whatItIsWhoIs'), onchange: (e) => { put({ description: e.target.value.trim() }); drawTags(); } }, f.description ?? '')),
      h('div', { class: 'af-tray-two' },
        fieldOf(t('listen.files.credit'), text('credit', t('listen.files.whoMadeOrRecordedIt'))),
        fieldOf(t('listen.files.licence'), text('licence', t('listen.files.yoursCcBy40')))),
      TagsField(),
      h('div', { class: 'af-tray-uses' }, h('h4', {}, t('listen.files.usedIn')),
        eps.length || uses.length
          ? h('ul', {}, [...eps.map((e) => h('li', {}, h('a', { href: `#episodes/${e.id}` }, icon('music', 13), e.title))), ...uses.map((p) => h('li', {}, h('a', { href: `#studio/${p.id}` }, icon('waveform', 13), p.title)))])
          : h('p', { class: 'muted small' }, t('listen.files.notUsedYet2'))));
  };
  const copy = async () => {
    const f = cur();
    const name = await uiPrompt(t('listen.files.nameOfTheCopy'), `${f.name} (copy)`, { title: t('listen.files.saveACopy'), ok: t('listen.files.saveTheCopy') });
    if (!name?.trim()) return;
    const { id: _old, ...rest } = structuredClone(f);
    const dup = { ...rest, id: uid('aud'), name: name.trim(), copyOf: f.id, createdAt: new Date().toISOString(), createdBy: ctx.me ?? null };
    ctx.store.apply(ctx.col.add('files', dup));
    redraw(); d.close(); FileTray(ctx, dup.id, redraw);
  };
  const d = Drawer({ title: f0.name, sub: t('listen.files.audioFile'), lead: h('span', { class: 'tc-lead', style: 'background:#6d4fc2' }, icon('waveform', 18)), body: body(), actions: [
    h('button', { type: 'button', class: 'btn btn-sm btn-ghost text-error', onclick: async () => {
      const f = cur(); const n = usesOf(ctx.doc(), f).length;
      if (!await uiConfirm(n ? t('listen.files.usedInSessions', { name: f.name, n }) : t('listen.files.deleteFromTheList', { name: f.name }))) return;
      ctx.store.apply(ctx.col.remove('files', id)); redraw(); d.close();
    } }, icon('trash', 14), t('listen.main.delete')),
    h('button', { type: 'button', class: 'btn btn-sm', onclick: copy }, icon('copy', 14), t('listen.files.saveACopy')),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { d.close(); openInStudio(ctx, cur()); } }, icon('waveform', 14), t('listen.files.editInStudio')),
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('listen.files.done')),
  ] });
}

/** The lighter chooser, in a session's dock: search, hear, add at the playhead. */
export function FilesPicker(ctx, { onAdd, onUploaded }) {
  let query = '';
  const say = (tt) => { status.textContent = tt; };
  const status = h('span', { class: 'muted small', role: 'status' });
  const input = h('input', { type: 'file', accept: '.mp3,.wav,.m4a,audio/*', multiple: true, class: 'sr-only', onchange: async (e) => { const got = await uploadFiles(ctx, [...e.target.files], say); e.target.value = ''; onUploaded?.(got); draw(); } });
  const list = h('ul', { class: 'st-lib af-pick' });
  const draw = () => {
    const q = query.toLowerCase();
    const files = sorted(ctx.doc()).filter((f) => !q || [f.name, ...(f.tags ?? [])].join(' ').toLowerCase().includes(q)).slice(0, 60);
    list.replaceChildren(...(files.length ? files.map((f) => h('li', {},
      PlayButton(f),
      h('span', {}, h('strong', {}, f.name), h('small', { class: 'muted' }, ` ${clock(f.duration ?? 0, { tenths: false })} · ${ORIGINS[f.origin] ?? t('listen.files.imported')}`)),
      h('button', { type: 'button', class: 'btn btn-xs', onclick: () => onAdd(f) }, icon('plus', 12), t('listen.studio.addAtThePlayhead'))))
      : [h('li', { class: 'muted' }, query ? t('listen.files.nothingMatches') : t('listen.files.noAudioFilesYetUpload2'))]));
  };
  draw();
  return h('div', { class: 'af-picker' },
    h('div', { class: 'af-bar' },
      h('label', { class: 'input input-sm af-search' }, icon('search', 14), h('input', { type: 'search', placeholder: t('listen.files.searchAudioFiles'), oninput: (e) => { query = e.target.value; draw(); } })),
      h('label', { class: 'btn btn-sm' }, icon('upload', 14), t('listen.files.upload'), input),
      h('a', { class: 'btn btn-sm btn-ghost', href: '#studio/files' }, t('listen.files.manageFiles')),
      status),
    list);
}
