import { h, options } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { uiAlert, uiConfirm, uiPrompt } from '../../ui/dialog.js';
import { putMedia } from '../../platform/media.js';
import { isAudioFile, slugify, nextNumber, seasonsOf, showsInOrder } from '../../platform/podcasts.js';
import { today } from '../../strategy/dates.js';
import * as P from './project.js';
import { rememberFile, FilesPicker } from './Files.js';
import * as S from './slides.js';
import * as F from '../show/format.js';
import { Face, Fitted } from '../show/face.js';
import { Movie } from './Movie.js';
import { PluginHeader } from '../../ui/PluginHeader.js';
import { Transport, Recorder, loadBuffer, cachedBuffer, keepBuffer, sourceKey, monoOf, wavePeaks, silencesOf, mixdown, playOnce, audioContext, loading, loadNews } from './audio.js';
import { t } from '../../i18n/index.js';

/**
 * The Podcast Studio: record, import, arrange and edit an episode in the
 * browser, then mix it down and send it straight to the station as a
 * draft episode with its chapters.
 *
 *   #studio            sessions, and a new one from a template
 *   #studio/<id>       the editor: tracks, clips, the transport and the toolbox
 *
 * It is the Listen plugin's own: sessions live in the podcasts document
 * (`projects`), recordings and imports are stored media like episode audio.
 *
 * ctx = { store, col, doc(), go(hash), org }
 */

/* ================================================================== sessions */
export function StudioHome(ctx) {
  const projects = Object.values(ctx.doc().projects ?? {}).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const create = async (template) => {
    const name = await uiPrompt(t('listen.studio.nameTheSessionAnEpisode'), TEMPLATE_TITLE[template] ?? t('listen.studio.untitledSession'));
    if (!name?.trim()) return;
    const p = P.newProject({ title: name.trim(), template, podcastId: showsInOrder(ctx.doc())[0]?.id ?? null });
    ctx.store.apply(ctx.col.add('projects', p));
    ctx.go(`studio/${p.id}`);
  };
  return h('div', { class: 'pc-main st-home' },
    // The plugin's own header, with its colour (alpha 0.3 PR 17), like every other page.
    PluginHeader('podcasts', { title: t('listen.main.studio'), actions: [h('a', { class: 'btn btn-sm', href: '#studio/files' }, icon('waveform', 14), t('listen.main.audioFiles'))] }),
    h('section', { class: 'st-templates' },
      h('h2', {}, t('listen.studio.startASession')),
      h('div', { class: 'st-tpl-grid' }, P.TEMPLATES.map((tt) =>
        h('button', { type: 'button', class: 'st-tpl', onclick: () => create(tt.id) },
          h('span', { class: 'st-tpl-lanes', 'aria-hidden': 'true' }, tt.tracks.map(([, k]) => h('i', { class: `k-${k}` }))),
          h('strong', {}, tt.label), h('small', {}, tt.blurb))))),
    projects.length > 0 && h('section', { class: 'st-sessions' },
      h('h2', {}, t('listen.studio.yourSessions')),
      h('div', { class: 'st-session-list' }, projects.map((p) => {
        const len = P.projectLength(p);
        const series = ctx.doc().podcasts[p.podcastId];
        return h('a', { class: 'st-session', href: `#studio/${p.id}` },
          h('span', { class: 'st-session-mini', 'aria-hidden': 'true' }, p.tracks.slice(0, 5).map((tt) => h('i', { class: `k-${tt.kind}` },
            P.clipsOn(p, tt.id).map((c) => h('b', { style: `left:${len ? (c.start / len) * 100 : 0}%;width:${len ? Math.max(1, (c.length / len) * 100) : 0}%` }))))),
          h('span', { class: 'st-session-text' },
            h('strong', {}, p.title),
            h('small', { class: 'muted' }, [series?.title, len ? P.clock(len, { tenths: false }) : t('listen.main.empty'), t('listen.count.clips', { n: Object.keys(p.clips).length }), p.episodeId && ctx.doc().episodes[p.episodeId] ? t('listen.studio.sentToTheStation') : null].filter(Boolean).join(' · '))));
      }))));
}
const TEMPLATE_TITLE = { interview: t('listen.studio.newInterview'), solo: t('listen.main.newEpisode'), panel: t('listen.studio.panelDiscussion'), radio: t('listen.project.radioHour'), blank: t('listen.studio.untitledSession') };

/* ================================================================== the editor */
export function StudioEditor(ctx, projectId) {
  let project = structuredClone(ctx.doc().projects[projectId]);
  if (!project) return h('div', { class: 'pc-main' }, h('p', { class: 'empty' }, t('listen.studio.thatSessionIsntHere')), h('a', { class: 'btn btn-sm', href: '#studio' }, t('listen.main.allSessions')));
  migrate(project);
  const getEpisode = (id) => ctx.doc().episodes[id];
  const transport = new Transport();
  const undo = [];
  const redo = [];
  // Pixels per second: 40, or less for a long session so it opens seen whole (alpha 0.3 PR 17).
  let pps = Math.max(0.2, Math.min(40, ((typeof innerWidth === 'number' ? innerWidth : 1400) - 560) / (P.projectLength(project) + 30)));
  let playhead = 0;
  let selected = null;           // clip id
  let track = project.tracks[0]?.id ?? null;   // the armed track
  let range = null;              // { from, to } on the timeline
  let snapOn = true;
  let recorder = null;
  let recStart = 0;
  let dock = project.slides.length ? 'slides' : 'clip';
  let saveTimer = null;
  let slidePick = null;          // the slide being edited
  let shown = undefined;         // the slide on the screen now
  // The slideshow view (a film editor over snug tracks) or the plain audio view.
  let view = project.view ?? (project.kind === 'slideshow' || project.slides.length ? 'movie' : 'daw');
  if (view === 'movie' && dock === 'slides') dock = 'files';
  let dockOpen = view !== 'movie';  // the dock under the tracks, folded to its tabs in the slideshow view
  let keepStageOnce = false;     // the change came from words typed on the stage, which already shows it

  /* ---------- state changes */
  const write = () => { saveTimer = null; ctx.store.apply(ctx.col.update('projects', project.id, structuredClone(project))); };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(write, 300); };
  // Leaving the session (another tab of Listen, another page) inside the wait used to lose the last
  // change, often the slides just made: write it straight away, then let the document save at once.
  const flushSave = () => { if (!saveTimer) return; clearTimeout(saveTimer); write(); ctx.store.flush?.(); };
  const onLeave = () => { flushSave(); if (!root.isConnected) { removeEventListener('hashchange', onLeave); removeEventListener('pagehide', onLeave); } };
  addEventListener('hashchange', onLeave);
  addEventListener('pagehide', onLeave);
  const commit = (next, { keepRedo = false } = {}) => {
    if (!next || next === project) return;
    undo.push(project);
    if (undo.length > 100) undo.shift();
    if (!keepRedo) redo.length = 0;
    delete next.lastId;
    project = next;
    if (selected && !project.clips[selected]) selected = null;
    if (!project.tracks.some((tt) => tt.id === track)) track = project.tracks[0]?.id ?? null;
    save();
    if (transport.playing) restart();
    const keepStage = keepStageOnce;
    keepStageOnce = false;
    draw({ keepStage });
  };
  const commitSlides = (slides, { keepStage = false } = {}) => { keepStageOnce = keepStage; commit({ ...structuredClone(project), slides: F.normaliseSlides(slides) }); };
  const doUndo = () => { if (!undo.length) return; redo.push(project); project = undo.pop(); save(); draw(); };
  const doRedo = () => { if (!redo.length) return; undo.push(project); project = redo.pop(); save(); draw(); };
  const restart = () => { const tt = transport.position(); transport.play(project, tt, getEpisode); };

  /* ---------- layout */
  const root = h('div', { class: 'st', tabindex: '-1' });
  const titleIn = h('input', { class: 'st-title', value: project.title, 'aria-label': t('listen.studio.sessionName'), onchange: (e) => commit({ ...structuredClone(project), title: e.target.value.trim() || project.title }) });
  const seriesSel = h('select', { class: 'select select-sm', 'aria-label': t('listen.studio.forWhichSeries'), onchange: (e) => commit({ ...structuredClone(project), podcastId: e.target.value || null }) },
    h('option', { value: '' }, t('listen.studio.noSeriesYet')), options(showsInOrder(ctx.doc()).map((s) => ({ id: s.id, label: s.title })), project.podcastId));
  const timeEl = h('output', { class: 'st-time', 'aria-live': 'off' }, '0:00.0');
  const meter = h('span', { class: 'st-meter', 'aria-hidden': 'true' }, h('i'));
  const playBtn = h('button', { type: 'button', class: 'st-tbtn st-play', title: t('listen.studio.playOrPauseSpace'), 'aria-label': t('listen.player.play'), onclick: () => togglePlay() }, icon('play', 18));
  const recBtn = h('button', { type: 'button', class: 'st-tbtn st-rec', title: t('listen.studio.recordOnTheSelectedTrack'), 'aria-label': t('listen.studio.record'), onclick: () => toggleRecord() }, h('span', { class: 'st-rec-dot' }));
  const zoomIn = h('input', { type: 'range', class: 'st-zoom', min: 0.2, max: 400, step: 'any', value: pps, 'aria-label': t('listen.format.zoom'), oninput: (e) => { const c = scroller.scrollLeft / pps + scroller.clientWidth / 2 / pps; pps = +e.target.value; draw(); scroller.scrollLeft = c * pps - scroller.clientWidth / 2; } });
  const fileIn = h('input', { type: 'file', accept: '.mp3,.wav,audio/*', multiple: true, class: 'sr-only', onchange: (e) => importFiles([...e.target.files], track, freeSpot(track, playhead)) });
  // Where an import goes: the playhead, or after the track's last clip if something is already there.
  const freeSpot = (trackId, at) => {
    const on = P.clipsOn(project, trackId);
    return on.some((c) => c.start <= at + 0.01 && P.clipEnd(c) > at) ? Math.max(...on.map(P.clipEnd)) : at;
  };

  // The slide showing at the playhead, small, in the transport (alpha 0.3 PR 17). Click it for the Slides tab.
  const miniScreen = h('button', { type: 'button', class: 'st-mini-screen', title: t('listen.studio.theSlideShowingNowOpen'), onclick: () => { dock = 'slides'; drawDock(); } });
  const bigScreen = h('div', { class: 'st-screen', 'aria-live': 'polite' });
  const heads = h('div', { class: 'st-heads' });
  const ruler = h('div', { class: 'st-ruler' });
  const lanes = h('div', { class: 'st-lanes' });
  const playLine = h('div', { class: 'st-playhead', 'aria-hidden': 'true' });
  const rangeEl = h('div', { class: 'st-range', hidden: true });
  const canvasWrap = h('div', { class: 'st-canvas' }, ruler, lanes, rangeEl, playLine);
  const scroller = h('div', { class: 'st-scroll' }, canvasWrap);
  const dockEl = h('div', { class: 'st-dock' });
  const status = h('p', { class: 'st-status muted small', role: 'status' });
  const say = (...msg) => { status.replaceChildren(...msg.filter(Boolean)); };

  // "Loading audio…" over the timeline while long files come down and are decoded (d, 2026-12-01).
  const loadingEl = h('div', { class: 'st-loading', role: 'status', 'aria-live': 'polite', hidden: true });
  const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
  const nameOfKey = (key) => [...Object.values(project.clips), ...project.pads].find((c) => sourceKey(c.source) === key)?.name ?? 'audio';
  const drawLoading = () => {
    const rows = [...loading].map(([key, st]) => {
      const pct = st.total ? Math.min(100, Math.round((st.got / st.total) * 100)) : null;
      const what = st.phase === 'decode' ? t('listen.studio.gettingItReadyToEdit') : pct != null ? `${pct}% · ${mb(st.got)} of ${mb(st.total)}` : mb(st.got);
      return h('div', { class: 'st-loading-row' },
        h('span', { class: 'loading loading-spinner loading-xs', 'aria-hidden': 'true' }),
        h('span', { class: 'st-loading-text' }, h('strong', {}, t('listen.studio.loading', { nameOfKey: nameOfKey(key) })), h('small', {}, what)),
        h('span', { class: 'st-loading-bar', 'aria-hidden': 'true' }, h('span', { style: `width:${st.phase === 'decode' ? 100 : pct ?? 8}%` })));
    });
    loadingEl.hidden = !rows.length;
    loadingEl.replaceChildren(...rows, rows.length ? h('small', { class: 'st-loading-note' }, t('listen.studio.longEpisodesTakeALittle')) : null);
  };
  loadNews.addEventListener('change', drawLoading);

  const tool = (label, ic, onclick, { key, title, cls = '' } = {}) => h('button', { type: 'button', class: `st-tool ${cls}`, title: `${title ?? label}${key ? ` (${key})` : ''}`, onclick }, icon(ic, 15), h('span', {}, label));
  const toolbar = h('div', { class: 'st-toolbar', role: 'toolbar', 'aria-label': t('listen.studio.editingTools') });
  const drawToolbar = () => toolbar.replaceChildren(
    tool(t('listen.studio.undo'), 'undo', doUndo, { key: '⌘Z' }), tool(t('listen.studio.redo'), 'redo', doRedo, { key: '⇧⌘Z' }),
    h('span', { class: 'st-sep' }),
    tool(t('listen.studio.split'), 'scissors', splitHere, { key: 'S', title: t('listen.studio.cutTheSelectedClipOr') }),
    tool(t('listen.main.delete'), 'trash', deleteSelection, { key: '⌫', title: t('listen.studio.deleteTheSelectedClipOr') }),
    tool(t('listen.movie.duplicate'), 'copy', () => selected && commit(P.duplicateClip(project, selected)), { key: 'D' }),
    h('span', { class: 'st-sep' }),
    tool(t('listen.studio.marker'), 'flag', () => commit(P.addMarker(project, playhead)), { key: 'M', title: t('listen.studio.addAChapterMarkerAt') }),
    tool(t('listen.format.slide'), 'image', () => addSlideHere(), { key: 'L', title: t('listen.studio.addASlideAtThe') }),
    tool(t('listen.studio.silence'), 'plus', async () => { const s = Number(await uiPrompt(t('listen.studio.secondsOfSilenceToInsert'), '2')); if (s > 0) commit(P.insertSilence(project, playhead, s)); }, { title: t('listen.studio.insertSilenceAtThePlayhead') }),
    h('span', { class: 'st-sep' }),
    h('label', { class: 'st-snap', title: t('listen.studio.snapClipsToEachOthers') }, h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: snapOn, onchange: (e) => { snapOn = e.target.checked; } }), t('listen.studio.snap')),
    h('span', { class: 'spacer' }),
    h('label', { class: 'st-zoom-wrap' }, icon('search', 14), zoomIn));

  const viewToggle = h('div', { class: 'st-view', role: 'group', 'aria-label': t('listen.studio.view') });
  const drawViewToggle = () => viewToggle.replaceChildren(...[['movie', t('listen.main.slideshow'), 'image'], ['daw', t('listen.studio.audio'), 'waveform']].map(([id, label, ic]) =>
    h('button', { type: 'button', class: view === id ? 'on' : '', 'aria-pressed': String(view === id), title: id === 'movie' ? t('listen.studio.slidesAboveSnugTracksLike') : t('listen.studio.fullSizeAudioTracks'), onclick: () => setView(id) }, icon(ic, 13), label)));
  const movie = Movie({
    project: () => project,
    playhead: () => (transport.playing ? transport.position() : playhead),
    playing: () => transport.playing,
    length: () => P.projectLength(project),
    pick: () => slidePick,
    setPick: (id) => { slidePick = id; },
    commitSlides,
    seek: (tt) => { seek(tt); draw(); },
    addSlideHere: () => addSlideHere(),
    play: () => { if (!transport.playing) togglePlay(); },
    say: (...m) => say(...m),
  });
  function setView(v) {
    view = v;
    project = { ...project, view: v };
    save();
    applyView();
    draw();
  }
  function applyView() {
    root.classList.toggle('movie', view === 'movie');
    movie.el.hidden = view !== 'movie';
    LANE = view === 'movie' ? 44 : 76;
    SLANE = view === 'movie' ? 70 : 62;
    if (view === 'movie' && dock === 'slides') dock = 'files';
    drawViewToggle();
  }

  root.append(
    h('header', { class: 'st-head' },
      h('a', { class: 'btn btn-sm btn-ghost btn-square', href: '#studio', title: t('listen.main.allSessions'), 'aria-label': t('listen.main.allSessions') }, icon('chevronLeft', 16)),
      titleIn, seriesSel,
      viewToggle,
      h('span', { class: 'spacer' }),
      h('label', { class: 'btn btn-sm' }, icon('upload', 14), t('listen.studio.importAudio'), fileIn),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => exportWav() }, icon('download', 14), t('listen.studio.downloadWav')),
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => toEpisode() }, icon('radio', 14), project.episodeId && getEpisode(project.episodeId) ? t('listen.studio.updateTheEpisode') : t('listen.studio.sendToTheStation'))),
    movie.el,
    h('div', { class: 'st-transport' },
      h('button', { type: 'button', class: 'st-tbtn', title: t('listen.studio.backToTheStartHome'), 'aria-label': t('listen.studio.backToTheStart'), onclick: () => seek(0) }, icon('skipBack', 16)),
      playBtn, recBtn, timeEl, meter, toolbar, miniScreen),
    h('div', { class: 'st-body' }, heads, scroller, loadingEl),
    dockEl, status);

  /* ---------- drawing */
  let LANE = 76;
  let SLANE = 62;
  applyView();
  const x = (tt) => tt * pps;
  const tAt = (clientX) => Math.max(0, (clientX - canvasWrap.getBoundingClientRect().left) / pps);

  function draw({ keepStage = false } = {}) {
    const len = Math.max(P.projectLength(project) + 30, (scroller.clientWidth || 900) / pps);
    canvasWrap.style.width = `${x(len)}px`;
    drawToolbar();
    drawHeads();
    drawRuler(len);
    drawLanes();
    drawRange();
    drawDock();
    if (view === 'movie') movie.draw({ keepStage });
    placePlayhead();
    titleIn.value = project.title;
  }

  function drawHeads() {
    heads.replaceChildren(h('div', { class: 'st-heads-top' }, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: addTrackAsk }, icon('plus', 12), t('listen.studio.track'))),
      ...project.tracks.map((tt, i) => h('div', { class: `st-head-row k-${tt.kind}${tt.id === track ? ' armed' : ''}`, style: `height:${LANE}px`, onpointerdown: (e) => {
          // Pick the track to record on; a control inside keeps its focus.
          track = tt.id;
          for (const r of heads.querySelectorAll('.st-head-row')) r.classList.toggle('armed', r === e.currentTarget);
          for (const l of lanes.querySelectorAll('.st-lane')) l.classList.toggle('armed', l.dataset.track === tt.id);
        } },
        h('div', { class: 'st-head-top' },
          h('input', { class: 'st-track-name', value: tt.name, 'aria-label': t('listen.studio.trackName'), onchange: (e) => commit(P.updateTrack(project, tt.id, { name: e.target.value || tt.name })) }),
          h('button', { type: 'button', class: `st-ms${tt.muted ? ' on' : ''}`, title: t('listen.studio.mute'), 'aria-pressed': String(tt.muted), onclick: () => commit(P.updateTrack(project, tt.id, { muted: !tt.muted })) }, 'M'),
          h('button', { type: 'button', class: `st-ms solo${tt.solo ? ' on' : ''}`, title: t('listen.studio.solo'), 'aria-pressed': String(tt.solo), onclick: () => commit(P.updateTrack(project, tt.id, { solo: !tt.solo })) }, 'S')),
        h('div', { class: 'st-head-mid' },
          h('select', { class: 'st-kind', 'aria-label': t('listen.studio.kindOfTrack'), onchange: (e) => commit(P.updateTrack(project, tt.id, { kind: e.target.value, duck: e.target.value === 'music' })) }, options(P.TRACK_KINDS.map((k) => ({ id: k.id, label: k.label })), tt.kind)),
          h('input', { type: 'range', class: 'st-vol', min: 0, max: 2, step: 0.05, value: tt.gain, title: t('listen.studio.volumeDb', { num: String(Math.round(P.gainToDb(tt.gain) * 10) / 10) }), 'aria-label': t('listen.studio.volume', { name: tt.name }), onchange: (e) => commit(P.updateTrack(project, tt.id, { gain: +e.target.value })) }),
          h('input', { type: 'range', class: 'st-pan', min: -1, max: 1, step: 0.1, value: tt.pan, title: t('listen.studio.leftRight'), 'aria-label': t('listen.studio.pan', { name: tt.name }), onchange: (e) => commit(P.updateTrack(project, tt.id, { pan: +e.target.value })) })),
        h('div', { class: 'st-head-bot' },
          tt.kind === 'music' && h('label', { class: 'st-duck', title: t('listen.studio.dipThisMusicWhileVoices') }, h('input', { type: 'checkbox', checked: tt.duck, onchange: (e) => commit(P.updateTrack(project, tt.id, { duck: e.target.checked })) }), t('listen.studio.duckUnderVoices')),
          h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'st-icon', title: t('listen.studio.moveUp'), 'aria-label': t('listen.studio.moveTrackUp'), disabled: i === 0, onclick: () => commit(P.moveTrack(project, tt.id, -1)) }, icon('chevronUp', 12)),
          h('button', { type: 'button', class: 'st-icon', title: t('listen.studio.moveDown'), 'aria-label': t('listen.studio.moveTrackDown'), disabled: i === project.tracks.length - 1, onclick: () => commit(P.moveTrack(project, tt.id, 1)) }, icon('chevronDown', 12)),
          h('button', { type: 'button', class: 'st-icon', title: t('listen.studio.removeTrack'), 'aria-label': t('listen.studio.removeTrack'), onclick: async () => { if (!P.clipsOn(project, tt.id).length || await uiConfirm(t('listen.studio.removeAndItsClips', { name: tt.name }), { danger: true, ok: t('listen.main.remove') })) commit(P.removeTrack(project, tt.id)); } }, icon('trash', 12))))),
      h('div', { class: 'st-head-row st-head-slides', style: `height:${SLANE}px` },
        h('div', { class: 'st-head-top' }, h('strong', {}, icon('image', 13), t('listen.studio.slides')), h('span', { class: 'muted small' }, String(project.slides.length))),
        h('div', { class: 'st-head-bot' }, h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => addSlideHere() }, icon('plus', 12), t('listen.studio.atThePlayhead')))));
  }

  function drawRuler(len) {
    const step = P.rulerStep(pps);
    lanes.style.setProperty('--grid', `${x(step)}px`);
    const ticks = [];
    for (let tt = 0; tt <= len; tt += step) ticks.push(h('span', { class: 'st-tick', style: `left:${x(tt)}px` }, P.clock(tt, { tenths: step < 1 })));
    ruler.replaceChildren(...ticks, ...project.markers.map((m) => h('button', { type: 'button', class: 'st-marker', style: `left:${x(m.at)}px`, title: `${m.title} · ${P.clock(m.at)}`, onclick: (e) => { e.stopPropagation(); seek(m.at); dock = 'chapters'; drawDock(); } }, icon('flag', 11), h('span', {}, m.title))));
  }

  function drawLanes() {
    lanes.replaceChildren(...project.tracks.map((tt) => {
      const lane = h('div', { class: `st-lane k-${tt.kind}${tt.id === track ? ' armed' : ''}`, 'data-track': tt.id, style: `height:${LANE}px` });
      for (const c of P.clipsOn(project, tt.id)) lane.append(Clip(c, tt));
      if (recorder && tt.id === track) lane.append(h('div', { class: 'st-clip recording', style: `left:${x(recStart)}px;width:${x(recorder.elapsed())}px` }, h('span', { class: 'st-clip-name' }, t('listen.studio.recording'))));
      lane.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); lane.classList.add('drop'); } });
      lane.addEventListener('dragleave', () => lane.classList.remove('drop'));
      lane.addEventListener('drop', (e) => { e.preventDefault(); lane.classList.remove('drop'); importFiles([...e.dataTransfer.files], tt.id, tAt(e.clientX)); });
      return lane;
    }), SlideLane());
  }

  /*
   * The slide track (alpha 0.3 PR 17): a triggered slide show along the
   * audio. Each slide is a small card from its start to the next one's.
   * Click one to jump there and edit it; drag it along to retime it.
   */
  function SlideLane() {
    const lane = h('div', { class: 'st-lane st-slide-lane', style: `height:${SLANE}px` });
    const spans = F.spans(project.slides, P.projectLength(project));
    const cur = view === 'movie' ? movie.current()?.id : slidePick;
    spans.forEach((sl, i) => {
      const w = Math.max(6, x(sl.until - sl.at) - 2);
      const thumb = view === 'movie' && w > 44;
      const el = h('button', { type: 'button', class: `st-slide k-${sl.kind}${sl.id === cur ? ' on' : ''}${thumb ? ' thumb' : ''}`, 'data-slide': sl.id, style: `left:${x(sl.at)}px;width:${w}px;--tone:${sl.tone}`, title: `${i + 1}. ${sl.title} · ${P.clock(sl.at, { tenths: false })} · ${sl.transition.type}` },
        thumb && Fitted(Face(sl), { height: SLANE - 14, fit: false }),
        h('b', {}, String(i + 1)), h('span', {}, sl.title),
        view === 'movie' && i > 0 && sl.transition.type !== 'cut' && h('i', { class: `st-tr t-${sl.transition.type}`, 'aria-hidden': 'true', style: `width:${Math.max(4, Math.min(w / 2, x(sl.transition.ms / 1000)))}px` }));
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const x0 = e.clientX, at0 = sl.at;
        let moved = false;
        el.setPointerCapture(e.pointerId);
        const move = (ev) => { const dx = ev.clientX - x0; if (Math.abs(dx) > 3) moved = true; if (moved) el.style.left = `${x(Math.max(0, at0 + dx / pps))}px`; };
        const up = (ev) => {
          el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
          slidePick = sl.id; dock = 'slides';
          if (moved) commitSlides(F.patchSlide(project.slides, sl.id, { at: Math.max(0, at0 + (ev.clientX - x0) / pps) }));
          else { seek(sl.at); draw(); }
        };
        el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
      });
      lane.append(el);
    });
    if (!spans.length) lane.append(h('span', { class: 'st-slide-empty muted small' }, t('listen.studio.noSlidesYetPressL')));
    return lane;
  }
  function addSlideHere() {
    const at = transport.playing ? transport.position() : playhead;
    // A new slide takes the look of the one showing before it, with fresh words.
    const before = S.slideAt(project.slides, at);
    const fresh = F.newSlide(at, before ? { bg: before.bg, banner: before.banner, tone: before.tone, ink: before.ink, transition: before.transition } : {}, project.slides.length);
    slidePick = fresh.id;
    if (view !== 'movie') dock = 'slides';
    commitSlides([...project.slides, fresh]);
  }
  /** A slide as it shows on the screen: its colour, its kind, its words. */
  const SlideFace = (sl, n, height) => (sl ? Fitted(Face(sl, { n, total: project.slides.length }), { height }) : h('div', { class: 'st-face empty' }, h('p', {}, project.slides.length ? t('listen.studio.beforeTheFirstSlide') : t('listen.studio.noSlides'))));
  function updateScreen(tt) {
    if (!project.slides.length || view === 'movie') { miniScreen.hidden = true; return; }
    miniScreen.hidden = false;
    const sl = S.slideAt(project.slides, tt);
    if (sl === shown) return;
    shown = sl;
    const n = sl ? [...project.slides].sort((a, b) => a.at - b.at).indexOf(sl) + 1 : 0;
    miniScreen.replaceChildren(SlideFace(sl, n, 62));
    if (dock === 'slides') bigScreen.replaceChildren(SlideFace(sl, n, 220));
    for (const el of lanes.querySelectorAll('.st-slide')) el.classList.toggle('live', el.dataset.slide === sl?.id);
  }

  function Clip(c, tt) {
    const el = h('div', { class: `st-clip k-${tt.kind}${c.id === selected ? ' on' : ''}`, style: `left:${x(c.start)}px;width:${Math.max(3, x(c.length))}px`, 'data-clip': c.id, title: `${c.name} · ${P.clock(c.length)}` });
    const cv = h('canvas', { class: 'st-wave', height: LANE - 18 });
    el.append(...[
      h('span', { class: 'st-clip-name' }, c.name, c.gain !== 1 && h('small', {}, ` ${t('listen.studio.gainDb', { sign: c.gain > 1 ? '+' : '', db: Math.round(P.gainToDb(c.gain) * 10) / 10 })}`)),
      cv,
      c.fadeIn > 0 && h('span', { class: 'st-fade in', style: `width:${x(c.fadeIn)}px` }),
      c.fadeOut > 0 && h('span', { class: 'st-fade out', style: `width:${x(c.fadeOut)}px` }),
      h('span', { class: 'st-edge l', 'data-act': 'trim-start', title: t('listen.studio.dragToTrim') }),
      h('span', { class: 'st-edge r', 'data-act': 'trim-end', title: t('listen.studio.dragToTrim') }),
      h('span', { class: 'st-fh l', 'data-act': 'fade-in', title: t('listen.studio.dragToFadeIn') }),
      h('span', { class: 'st-fh r', 'data-act': 'fade-out', title: t('listen.studio.dragToFadeOut') })].filter(Boolean));
    drawWave(cv, c, el);
    el.addEventListener('pointerdown', (e) => clipPointer(e, c));
    el.addEventListener('dblclick', (e) => { splitAtTime(c.id, tAt(e.clientX)); });
    return el;
  }

  const waveCache = new Map();
  async function drawWave(cv, c, el) {
    const width = Math.min(8000, Math.max(3, Math.round(x(c.length))));
    cv.width = width;
    let w = waveCache.get(sourceKey(c.source));
    if (!w) {
      try {
        const buf = await loadBuffer(c.source, getEpisode);
        const per = 100;   // peak pairs per second
        w = { per, data: await wavePeaks(buf, per) };
        waveCache.set(sourceKey(c.source), w);
      } catch (err) { el.classList.add('missing'); el.title = err.message; return; }
    }
    const g = cv.getContext('2d');
    const H = cv.height;
    g.clearRect(0, 0, width, H);
    g.fillStyle = getComputedStyle(el).getPropertyValue('--wave') || '#fff';
    const total = w.data.length / 2;
    for (let px = 0; px < width; px++) {
      const t0 = c.offset + (px / width) * c.length;
      const t1 = c.offset + ((px + 1) / width) * c.length;
      let lo = 0, hi = 0;
      for (let b = Math.floor(t0 * w.per); b <= Math.min(total - 1, Math.floor(t1 * w.per)); b++) { lo = Math.min(lo, w.data[b * 2]); hi = Math.max(hi, w.data[b * 2 + 1]); }
      const amp = Math.min(1, c.gain);
      const y1 = H / 2 - hi * amp * (H / 2), y2 = H / 2 - lo * amp * (H / 2);
      g.fillRect(px, y1, 1, Math.max(1, y2 - y1));
    }
  }

  function drawRange() {
    rangeEl.hidden = !range;
    if (range) { rangeEl.style.left = `${x(range.from)}px`; rangeEl.style.width = `${x(range.to - range.from)}px`; }
  }

  function placePlayhead() {
    const tt = transport.playing ? transport.position() : playhead;
    playLine.style.transform = `translateX(${x(tt)}px)`;
    timeEl.textContent = P.clock(tt);
    updateScreen(tt);
  }

  /* ---------- the dock: clip, chapters, sound pads, episodes */
  function drawDock() {
    const c = project.clips[selected];
    const tabs = [['clip', t('listen.studio.clip')], view !== 'movie' && ['slides', t('listen.studio.slides2', { n: project.slides.length })], ['chapters', t('listen.studio.chapters', { n: project.markers.length })], ['files', t('listen.studio.audioFilesN', { n: Object.keys(ctx.doc().files ?? {}).length })], ['pads', t('listen.studio.soundPads')], ['library', t('listen.studio.fromTheStation')], ['keys', t('listen.studio.shortcuts')]];
    const body = dock === 'slides' ? SlidesPanel() : dock === 'chapters' ? Chapters() : dock === 'files' ? FilesTab() : dock === 'pads' ? Pads() : dock === 'library' ? Library() : dock === 'keys' ? Keys() : ClipPanel(c);
    dockEl.replaceChildren(
      h('div', { class: 'st-tabs', role: 'tablist' }, tabs.filter(Boolean).map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(dock === id), class: dock === id ? 'on' : '', onclick: () => {
        // In the slideshow view the dock folds to its tabs, to leave room for the stage: the open tab's button folds it.
        if (view === 'movie' && dock === id) dockOpen = !dockOpen; else { dock = id; dockOpen = true; }
        drawDock();
      } }, label)),
        view === 'movie' && h('button', { type: 'button', class: 'st-dock-fold', 'aria-label': dockOpen ? t('listen.studio.foldThePanelAway') : t('listen.studio.openThePanel'), onclick: () => { dockOpen = !dockOpen; drawDock(); } }, icon(dockOpen ? 'chevronDown' : 'chevronUp', 13))),
      (view !== 'movie' || dockOpen) ? h('div', { class: 'st-dock-body' }, body) : '');
    dockEl.classList.toggle('folded', view === 'movie' && !dockOpen);
  }

  function ClipPanel(c) {
    if (!c) return h('p', { class: 'muted' }, range ? t('listen.studio.selectedToDeleteTakesIt', { clock: P.clock(range.from), clock2: P.clock(range.to), clock3: P.clock(range.to - range.from) }) : t('listen.studio.clickAClipToWork'));
    const db = Math.round(P.gainToDb(c.gain) * 10) / 10;
    const num = (label, value, min, max, step, onchange, suffix = '') => h('label', { class: 'st-field' }, h('span', {}, label),
      h('input', { type: 'range', min, max, step, value, oninput: (e) => { e.target.nextSibling.textContent = `${(+e.target.value).toFixed(1)}${suffix}`; }, onchange: (e) => onchange(+e.target.value) }), h('output', {}, `${value.toFixed(1)}${suffix}`));
    return h('div', { class: 'st-clip-panel' },
      h('div', { class: 'st-field-row' },
        h('label', { class: 'st-field' }, h('span', {}, t('listen.format.name')), h('input', { class: 'input input-xs', value: c.name, onchange: (e) => commit(P.updateClip(project, c.id, { name: e.target.value || c.name })) })),
        h('span', { class: 'muted small' }, t('listen.studio.startsLong', { clock: P.clock(c.start), clock2: P.clock(c.length) }))),
      h('div', { class: 'st-field-row' },
        num(t('listen.studio.volume2'), db, -24, 18, 0.5, (v) => commit(P.updateClip(project, c.id, { gain: P.dbToGain(v) })), ' dB'),
        num(t('listen.studio.fadeIn'), c.fadeIn, 0, Math.min(10, c.length / 2), 0.1, (v) => commit(P.updateClip(project, c.id, { fadeIn: v })), ' s'),
        num(t('listen.studio.fadeOut'), c.fadeOut, 0, Math.min(10, c.length / 2), 0.1, (v) => commit(P.updateClip(project, c.id, { fadeOut: v })), ' s')),
      h('div', { class: 'st-actions' },
        h('button', { type: 'button', class: 'btn btn-xs', title: t('listen.studio.bringTheLoudestMomentUp'), onclick: () => normalise(c) }, icon('waveform', 13), t('listen.studio.normalise')),
        h('button', { type: 'button', class: 'btn btn-xs', title: t('listen.studio.shortenEveryPauseLongerThan'), onclick: () => tighten(c) }, icon('scissors', 13), t('listen.studio.tightenPauses')),
        h('button', { type: 'button', class: 'btn btn-xs', title: t('listen.studio.trimTheQuietOffThe'), onclick: () => trimQuiet(c) }, icon('arrowsIn', 13), t('listen.studio.trimTheQuietEnds')),
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => { commit(P.updateClip(project, c.id, { fadeIn: Math.min(1, c.length / 4), fadeOut: Math.min(2, c.length / 4) })); } }, t('listen.studio.quickFades')),
        h('button', { type: 'button', class: 'btn btn-xs', title: t('listen.studio.keepItOnTheSound'), onclick: () => commit(P.addPad(project, { name: c.name, source: c.source, offset: c.offset, length: c.length })) }, icon('tiles', 13), t('listen.studio.makeASoundPad')),
        h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => commit(P.removeClips(project, [c.id])) }, icon('trash', 13), t('listen.main.delete'))));
  }

  function Chapters() {
    if (!project.markers.length) return h('p', { class: 'muted' }, t('listen.studio.chapterMarkersBecomeTheEpisodes'));
    return h('ol', { class: 'st-chapters' }, project.markers.map((m) => h('li', {},
      h('button', { type: 'button', class: 'st-chap-time', onclick: () => seek(m.at) }, P.clock(m.at, { tenths: false })),
      h('input', { class: 'input input-xs', value: m.title, 'aria-label': t('listen.main.chapterTitle'), onchange: (e) => commit(P.updateMarker(project, m.id, { title: e.target.value || m.title })) }),
      h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('listen.studio.moveItToThePlayhead'), onclick: () => commit(P.updateMarker(project, m.id, { at: playhead })) }, t('listen.studio.moveHere')),
      h('button', { type: 'button', class: 'st-icon', 'aria-label': t('listen.main.removeChapter'), onclick: () => commit(P.removeMarker(project, m.id)) }, icon('trash', 12)))));
  }

  function Pads() {
    const padIn = h('input', { type: 'file', accept: '.mp3,.wav,audio/*', class: 'sr-only', onchange: async (e) => {
      for (const f of e.target.files) {
        const src = await storeFile(f);
        if (!src) continue;
        const b = await loadBuffer(src.source, getEpisode);
        commit(P.addPad(project, { name: src.name, source: src.source, offset: 0, length: b.duration }));
      }
    } });
    return h('div', { class: 'st-pads' },
      ...project.pads.map((d, i) => h('div', { class: 'st-pad', style: `--pad:${d.colour}` },
        h('button', { type: 'button', class: 'st-pad-hit', title: t('listen.studio.play', { name: d.name, num: String(i + 1) }), onclick: () => playOnce(d.source, getEpisode).catch((err) => say(err.message)) }, h('strong', {}, d.name), h('small', {}, `${i < 9 ? `${i + 1} · ` : ''}${P.clock(d.length)}`)),
        h('div', { class: 'st-pad-tools' },
          h('button', { type: 'button', title: t('listen.studio.dropItOnTheSelected'), onclick: () => dropPad(d) }, icon('download', 12), t('listen.studio.insert')),
          h('button', { type: 'button', 'aria-label': t('listen.studio.remove', { name: d.name }), onclick: () => commit(P.removePad(project, d.id)) }, icon('close', 12))))),
      h('label', { class: 'st-pad st-pad-add' }, icon('plus', 18), h('small', {}, t('listen.studio.addAJingleStingOr')), padIn),
      h('p', { class: 'muted small st-pads-note' }, t('listen.studio.tapAPadToHear')));
  }

  /** The org's audio files, a lighter chooser: hear one, add it at the playhead. */
  function FilesTab() {
    return FilesPicker(ctx, {
      onUploaded: () => drawDock(),
      onAdd: async (f) => {
        say(t('listen.studio.loading2', { name: f.name }));
        try {
          const source = { mediaId: f.mediaId };
          const b = await loadBuffer(source, getEpisode);
          commit(P.addClip(project, { trackId: track, source, name: f.name, start: playhead, length: b.duration, sourceLength: b.duration }));
          say(t('listen.studio.addedAt', { name: f.name, clock: P.clock(playhead) }));
        } catch (err) { say(err.message); }
      },
    });
  }

  function Library() {
    const eps = Object.values(ctx.doc().episodes).filter((e) => e.audio && (e.audio.url || e.audio.mediaId)).sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')).slice(0, 40);
    if (!eps.length) return h('p', { class: 'muted' }, t('listen.studio.episodesOnTheStationAppear'));
    // Audio linked from another website can't be opened for editing here (the browser keeps other sites' files apart).
    const here = (e) => e.audio.mediaId || !/^https?:/i.test(e.audio.url) || new URL(e.audio.url).origin === location.origin;
    return h('ul', { class: 'st-lib' }, eps.map((e) => h('li', {},
      h('span', {}, h('strong', {}, e.title), h('small', { class: 'muted' }, ` ${ctx.doc().podcasts[e.podcastId]?.title ?? ''}`)),
      !here(e) ? h('small', { class: 'muted', title: e.audio.url }, t('listen.studio.linkedFromAnotherWebsiteDownload')) : h('button', { type: 'button', class: 'btn btn-xs', onclick: async () => {
        say(t('listen.studio.loading3', { title: e.title }));
        try {
          const source = { episodeId: e.id };
          const b = await loadBuffer(source, getEpisode);
          commit(P.addClip(project, { trackId: track, source, name: e.title, start: playhead, length: b.duration, sourceLength: b.duration }));
          say(t('listen.studio.addedAt2', { title: e.title, clock: P.clock(playhead) }));
        } catch (err) { say(err.message); }
      } }, icon('plus', 12), t('listen.studio.addAtThePlayhead')))));
  }

  /** The Slides tab: the screen as it is at the playhead, and the slide picked, to edit. */
  function SlidesPanel() {
    shown = undefined; updateScreen(transport.playing ? transport.position() : playhead);
    const sorted = [...project.slides].sort((a, b) => a.at - b.at);
    const sl = project.slides.find((s) => s.id === slidePick) ?? S.slideAt(project.slides, playhead) ?? sorted[0];
    const i = sl ? sorted.indexOf(sl) : -1;
    const set = (patch) => commitSlides(F.patchSlide(project.slides, sl.id, patch));
    const go = (d) => { const n = sorted[i + d]; if (!n) return; slidePick = n.id; seek(n.at); draw(); };
    return h('div', { class: 'st-slides-panel' },
      h('div', { class: 'st-screen-wrap' }, bigScreen, h('p', { class: 'muted small' }, t('listen.studio.whatShowsAtThePlayhead'))),
      sl ? h('div', { class: 'st-slide-edit' },
        h('div', { class: 'st-field-row' },
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', disabled: i <= 0, onclick: () => go(-1) }, icon('chevronLeft', 12)),
          h('strong', {}, t('listen.movie.slideOf', { num: String(i + 1), n: sorted.length })),
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost', disabled: i >= sorted.length - 1, onclick: () => go(1) }, icon('chevronRight', 12)),
          h('span', { class: 'muted small' }, t('listen.movie.starts', { clock: P.clock(sl.at) })),
          h('button', { type: 'button', class: 'btn btn-xs', title: t('listen.studio.startThisSlideAtThe'), onclick: () => set({ at: playhead }) }, t('listen.studio.startAtThePlayhead')),
          h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn btn-xs btn-ghost text-error', 'aria-label': t('listen.studio.deleteThisSlide'), onclick: () => { slidePick = null; commitSlides(S.removeSlide(project.slides, sl.id)); } }, icon('trash', 12))),
        h('div', { class: 'st-field-row' },
          h('label', { class: 'st-field grow' }, h('span', {}, t('listen.format.title')), h('input', { class: 'input input-xs', value: sl.title, onchange: (e) => set({ title: e.target.value || sl.title }) })),
          h('label', { class: 'st-field' }, h('span', {}, t('listen.studio.kind')), h('select', { class: 'select select-xs', onchange: (e) => set({ kind: e.target.value }) }, options(F.KINDS.map((k) => ({ id: k.id, label: k.label })), sl.kind))),
          h('label', { class: 'st-field' }, h('span', {}, t('listen.studio.cardColour')), h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(sl.bg.colour) ? sl.bg.colour : '#ffffff', onchange: (e) => set({ bg: { ...sl.bg, colour: e.target.value } }) }))),
        h('p', { class: 'muted small' }, t('listen.studio.wordsListsPicturesDataCards'),
          h('button', { type: 'button', class: 'btn btn-xs', onclick: () => setView('movie') }, icon('image', 12), t('listen.studio.openTheSlideshowView'))))
        : h('p', { class: 'muted' }, t('listen.studio.noSlidesYetAddOne')));
  }

  const Keys = () => h('dl', { class: 'st-keys' }, [
    [t('listen.studio.space'), t('listen.studio.playOrPause')], ['R', t('listen.studio.recordOnTheSelectedTrack2')], ['S', t('listen.studio.splitAtThePlayhead')], ['⌫ / Delete', t('listen.studio.deleteTheClipOrThe')],
    ['D', t('listen.studio.duplicateTheClip')], ['M', t('listen.studio.addAChapterMarker')], ['L', t('listen.studio.addASlide')], ['⌘Z / ⇧⌘Z', t('listen.studio.undoRedo')], ['+ / −', t('listen.format.zoom')], ['← / →', t('listen.studio.nudgeThePlayheadFor5')],
    [t('listen.main.home'), t('listen.studio.backToTheStart')], ['1–9', t('listen.studio.playASoundPad')], [t('listen.studio.doubleClickAClip'), t('listen.studio.splitItThere')],
  ].flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)]));

  /* ---------- pointer work on the timeline */
  function clipPointer(e, c) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const act = e.target.dataset.act ?? 'move';
    selected = c.id;
    track = c.trackId;
    range = null;
    if (dock !== 'clip') dock = 'clip';
    const startX = e.clientX;
    const orig = { ...c };
    let preview = project;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let moved = false;
    const onMove = (ev) => {
      const dt = (ev.clientX - startX) / pps;
      if (Math.abs(ev.clientX - startX) > 2) moved = true;
      if (!moved) return;
      const near = snapOn ? 8 / pps : 0;
      if (act === 'move') {
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.st-lane');
        let s = Math.max(0, orig.start + dt);
        if (snapOn) { const a = P.snap(project, s, { near, except: c.id }); const b = P.snap(project, s + orig.length, { near, except: c.id }) - orig.length; s = Math.abs(a - s) <= Math.abs(b - s) ? a : b; }
        preview = P.moveClip(project, c.id, s, lane?.dataset.track);
      } else if (act === 'trim-start') preview = P.trimClip(project, c.id, 'start', snapOn ? P.snap(project, orig.start + dt, { near, except: c.id }) : orig.start + dt);
      else if (act === 'trim-end') preview = P.trimClip(project, c.id, 'end', snapOn ? P.snap(project, orig.start + orig.length + dt, { near, except: c.id }) : orig.start + orig.length + dt);
      else if (act === 'fade-in') preview = P.updateClip(project, c.id, { fadeIn: Math.max(0, Math.min(orig.length / 2, orig.fadeIn + dt)) });
      else if (act === 'fade-out') preview = P.updateClip(project, c.id, { fadeOut: Math.max(0, Math.min(orig.length / 2, orig.fadeOut - dt)) });
      const nc = preview.clips[c.id];
      el.style.left = `${x(nc.start)}px`;
      el.style.width = `${Math.max(3, x(nc.length))}px`;
      if (nc.trackId !== orig.trackId || el.parentElement?.dataset.track !== nc.trackId) lanes.querySelector(`[data-track="${nc.trackId}"]`)?.append(el);
      el.querySelector('.st-fade.in')?.style.setProperty('width', `${x(nc.fadeIn)}px`);
      el.querySelector('.st-fade.out')?.style.setProperty('width', `${x(nc.fadeOut)}px`);
      if (act.startsWith('fade')) { if (!el.querySelector(`.st-fade.${act === 'fade-in' ? 'in' : 'out'}`)) el.append(h('span', { class: `st-fade ${act === 'fade-in' ? 'in' : 'out'}`, style: `width:${x(act === 'fade-in' ? nc.fadeIn : nc.fadeOut)}px` })); }
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (moved) commit(preview); else draw();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  }

  // The ruler: click to move the playhead, drag to select time.
  ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.st-marker')) return;
    const t0 = tAt(e.clientX);
    ruler.setPointerCapture(e.pointerId);
    let dragged = false;
    const move = (ev) => { const t1 = tAt(ev.clientX); if (Math.abs(t1 - t0) * pps > 3) { dragged = true; range = { from: Math.min(t0, t1), to: Math.max(t0, t1) }; selected = null; drawRange(); } };
    const up = () => { ruler.removeEventListener('pointermove', move); ruler.removeEventListener('pointerup', up); if (!dragged) { range = null; slidePick = null; seek(t0); } draw(); };
    ruler.addEventListener('pointermove', move);
    ruler.addEventListener('pointerup', up);
  });
  // Empty lane: pick the track, move the playhead, shift-drag to select time.
  lanes.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.st-clip')) return;
    const lane = e.target.closest('.st-lane');
    if (lane) track = lane.dataset.track;
    selected = null;
    const t0 = tAt(e.clientX);
    if (!e.shiftKey) { range = null; slidePick = null; seek(t0); draw(); return; }
    lanes.setPointerCapture(e.pointerId);
    const move = (ev) => { const t1 = tAt(ev.clientX); range = { from: Math.min(t0, t1), to: Math.max(t0, t1) }; drawRange(); };
    const up = () => { lanes.removeEventListener('pointermove', move); lanes.removeEventListener('pointerup', up); draw(); };
    lanes.addEventListener('pointermove', move);
    lanes.addEventListener('pointerup', up);
  });
  scroller.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const tt = tAt(e.clientX);
    const before = e.clientX - scroller.getBoundingClientRect().left;
    pps = Math.max(4, Math.min(400, pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    zoomIn.value = pps;
    draw();
    scroller.scrollLeft = tt * pps - before;
  }, { passive: false });
  heads.addEventListener('scroll', () => { scroller.scrollTop = heads.scrollTop; });
  scroller.addEventListener('scroll', () => { heads.scrollTop = scroller.scrollTop; });

  /* ---------- editing actions */
  function seek(tt) {
    playhead = Math.max(0, tt);
    if (transport.playing) transport.play(project, playhead, getEpisode);
    else transport.seek(playhead);
    placePlayhead();
  }
  function splitAtTime(id, tt) { const { project: next, rightId } = P.splitClip(project, id, tt); if (rightId) { selected = rightId; commit(next); } }
  function splitHere() {
    const at = transport.playing ? transport.position() : playhead;
    if (selected) return splitAtTime(selected, at);
    const next = P.splitAll(project, at);
    if (next !== project) commit(next);
  }
  function deleteSelection() {
    if (range) { commit(P.rippleDelete(project, range.from, range.to)); say(t('listen.studio.tookOutAndClosedThe', { clock: P.clock(range.to - range.from) })); range = null; draw(); return; }
    if (selected) commit(P.removeClips(project, [selected]));
  }
  async function normalise(c) {
    const b = await loadBuffer(c.source, getEpisode);
    const s = monoOf(b).subarray(Math.floor(c.offset * b.sampleRate), Math.floor((c.offset + c.length) * b.sampleRate));
    const g = P.normaliseGain(s, -1);
    commit(P.updateClip(project, c.id, { gain: Math.round(g * 1000) / 1000 }));
    say(`Normalised “${c.name}”: ${g >= 1 ? '+' : ''}${Math.round(P.gainToDb(g) * 10) / 10} dB.`);
  }
  async function tighten(c) {
    say(t('listen.studio.listeningForLongPauses'));
    const sil = await silencesOf(c.source, getEpisode, { thresholdDb: -40, minLength: 0.7 });
    const { project: next, removed } = P.tightenPauses(project, c.id, sil, { keep: 0.5 });
    if (!removed) { say(t('listen.studio.noPausesLongerThanAbout')); return; }
    commit(next);
    say(t('listen.studio.tightenedThePausesShorterEvery', { clock: P.clock(removed) }));
  }
  async function trimQuiet(c) {
    const sil = await silencesOf(c.source, getEpisode, { thresholdDb: -45, minLength: 0.15 });
    const inClip = sil.filter((s) => s.to > c.offset && s.from < c.offset + c.length);
    let next = project;
    const head = inClip.find((s) => s.from <= c.offset + 0.01);
    if (head) next = P.trimClip(next, c.id, 'start', c.start + (head.to - c.offset) - 0.1);
    const nc = next.clips[c.id];
    const tail = inClip.find((s) => s.to >= c.offset + c.length - 0.01);
    if (tail && tail.from > nc.offset) next = P.trimClip(next, c.id, 'end', nc.start + (tail.from - nc.offset) + 0.15);
    if (next === project) { say(t('listen.studio.noQuietAtEitherEnd')); return; }
    commit(next);
    say(t('listen.studio.trimmedTheQuietOffThe'));
  }
  async function dropPad(d) {
    if (!track) return;
    try {
      const b = await loadBuffer(d.source, getEpisode);
      commit(P.addClip(project, { trackId: track, source: d.source, name: d.name, start: playhead, offset: d.offset ?? 0, length: d.length ?? b.duration, sourceLength: b.duration }));
    } catch (err) { say(err.message); }
  }
  async function addTrackAsk() {
    const kind = project.tracks.some((tt) => tt.kind === 'voice') ? (project.tracks.some((tt) => tt.kind === 'music') ? 'fx' : 'music') : 'voice';
    commit(P.addTrack(project, `${P.TRACK_KINDS.find((k) => k.id === kind).label} ${project.tracks.filter((tt) => tt.kind === kind).length + 1}`, kind));
  }

  /* ---------- sound in */
  async function storeFile(file) {
    if (!isAudioFile(file) && !/^audio\//.test(file.type)) { uiAlert(t('listen.studio.isntAnAudioFileMp3', { name: file.name })); return null; }
    say(t('listen.studio.saving', { name: file.name }));
    try {
      const buf = await audioContext().decodeAudioData(await file.arrayBuffer());
      const mediaId = await putMedia(file, { onProgress: (f) => say(t('listen.studio.saving2', { name: file.name, floor: Math.floor(f * 100) })) });
      const source = { mediaId };
      keepBuffer(source, buf);
      // Every import is kept in the org's audio files, to use again in any session.
      rememberFile(ctx, { mediaId, name: file.name.replace(/\.[a-z0-9]+$/i, ''), duration: buf.duration, size: file.size, type: file.type, origin: 'import' });
      say(t('listen.studio.isIn', { name: file.name }));
      return { source, buffer: buf, name: file.name.replace(/\.[a-z0-9]+$/i, '') };
    } catch (err) { say(''); uiAlert(t('listen.studio.couldntBringIn', { name: file.name, message: err.message })); return null; }
  }
  async function importFiles(files, trackId, at) {
    let tt = at;
    let next = project;
    for (const f of files) {
      const s = await storeFile(f);
      if (!s) continue;
      next = P.addClip(next, { trackId: trackId ?? next.tracks[0]?.id, source: s.source, name: s.name, start: tt, length: s.buffer.duration, sourceLength: s.buffer.duration });
      selected = next.lastId;
      tt += s.buffer.duration;
    }
    if (next !== project) commit(next);
  }

  async function toggleRecord() {
    if (recorder) return stopRecording();
    if (!track) { uiAlert(t('listen.studio.addATrackToRecord')); return; }
    if (!navigator.mediaDevices?.getUserMedia) { uiAlert(t('listen.studio.thisBrowserCantRecordTry')); return; }
    const r = new Recorder();
    try { await r.start(micId); } catch (err) { uiAlert(err.name === 'NotAllowedError' ? t('listen.studio.theBrowserWasntAllowedTo') : t('listen.studio.couldntStartTheMicrophone', { message: err.message })); return; }
    recorder = r;
    recStart = playhead;
    recBtn.classList.add('on');
    root.classList.add('is-recording');
    // Hear the rest of the session while recording (headphones on).
    if (Object.keys(project.clips).length) transport.play(project, playhead, getEpisode);
    say(t('listen.studio.recordingOn', { track: project.tracks.find((tt) => tt.id === track)?.name }));
    draw();
  }
  async function stopRecording() {
    const r = recorder;
    recorder = null;
    recBtn.classList.remove('on');
    root.classList.remove('is-recording');
    transport.stop();
    say(t('listen.studio.savingTheTake'));
    try {
      const take = await r.stop();
      const name = t('listen.studio.take', { num: String(Object.values(project.clips).filter((c) => /^Take /.test(c.name)).length + 1) });
      const file = new File([take.wav], `${slugify(project.title) || 'session'}-${slugify(name)}.wav`, { type: 'audio/wav' });
      const mediaId = await putMedia(file, { onProgress: (f) => say(t('listen.studio.savingTheTake2', { floor: Math.floor(f * 100) })) });
      keepBuffer({ mediaId }, take.buffer);
      rememberFile(ctx, { mediaId, name: `${project.title} · ${name}`, duration: take.duration, size: file.size, type: 'audio/wav', origin: 'recording' });
      const next = P.addClip(project, { trackId: track, source: { mediaId }, name, start: recStart, length: take.duration, sourceLength: take.duration });
      selected = next.lastId;
      playhead = recStart + take.duration;
      commit(next);
      say(t('listen.studio.takeSaved', { name, length: P.clock(take.duration) }));
    } catch (err) { say(''); uiAlert(t('listen.studio.theTakeCouldntBeSaved', { message: err.message })); draw(); }
  }
  const micId = null;   // the system's default microphone

  /* ---------- sound out */
  async function togglePlay() {
    if (recorder) return stopRecording();
    if (transport.playing) { transport.stop(); playhead = transport.position(); playBtn.replaceChildren(icon('play', 18)); playBtn.setAttribute('aria-label', 'Play'); placePlayhead(); return; }
    try { await transport.play(project, playhead, getEpisode); } catch (err) { say(err.message); return; }
    playBtn.replaceChildren(icon('pause', 18));
    playBtn.setAttribute('aria-label', 'Pause');
  }
  async function exportWav() {
    try {
      const { blob } = await mixdown(project, getEpisode, { onProgress: say });
      const a = h('a', { href: URL.createObjectURL(blob), download: `${slugify(project.title) || 'session'}.wav` });
      document.body.append(a); a.click(); a.remove();
      say(t('listen.studio.mixedDownMbWav', { toFixed: (blob.size / 1048576).toFixed(1) }));
    } catch (err) { say(''); uiAlert(err.message); }
  }
  async function toEpisode() {
    const doc = ctx.doc();
    const series = doc.podcasts[project.podcastId] ?? showsInOrder(doc)[0];
    if (!series) { uiAlert(t('listen.studio.makeASeriesFirstListen')); return; }
    const existing = project.episodeId && doc.episodes[project.episodeId];
    if (existing && !(await uiConfirm(t('listen.studio.replaceTheAudioAndChapters', { title: existing.title }), { ok: t('listen.studio.replace') }))) return;
    try {
      const { blob, duration } = await mixdown(project, getEpisode, { onProgress: say });
      const file = new File([blob], `${slugify(project.title) || 'episode'}.wav`, { type: 'audio/wav' });
      say(t('listen.studio.sendingToTheStation'));
      const mediaId = await putMedia(file, { onProgress: (f) => say(t('listen.studio.sendingToTheStation2', { floor: Math.floor(f * 100) })) });
      const audio = { mediaId, duration: Math.round(duration), mimetype: 'audio/wav', size: file.size, name: file.name };
      const chapters = P.chaptersOf(project);
      let id = existing?.id;
      // The slides go with the mix, so the episode plays as a slideshow on the station and in Learn.
      const slides = structuredClone(project.slides);
      if (existing) ctx.store.apply(ctx.col.update('episodes', id, { audio, chapters, slides }));
      else {
        const season = seasonsOf(doc, series.id).at(-1)?.number ?? 1;
        const add = ctx.col.add('episodes', {
          podcastId: series.id, season, number: nextNumber(doc, series.id, season), type: 'full', title: project.title, slug: slugify(project.title),
          description: '', notes: '', transcript: '', status: 'draft', publishedAt: today(), audio, personIds: [], guests: [], cover: null, explicit: false,
          chapters, slides, tags: [], related: [],
        });
        id = add.id;
        ctx.store.apply(add);
      }
      project = { ...project, episodeId: id };
      save();
      say(existing ? `${t('listen.studio.theEpisodeHasTheNew')} ` : `${t('listen.studio.sentToTheStationAs')} `, h('a', { href: `#episodes/${id}` }, t('listen.studio.openItToAddThe')));
      draw();
    } catch (err) { say(''); uiAlert(err.message); }
  }

  /* ---------- keys and the clock */
  const onKey = (e) => {
    if (!root.isConnected) { removeEventListener('keydown', onKey); return; }
    if (e.target.isContentEditable || e.target.closest('input,textarea,select,[contenteditable],dialog')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (mod && k.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
    else if (mod) return;
    else if (k === 's' || k === 'S') splitHere();
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSelection(); }
    else if (k === 'd' || k === 'D') { if (selected) commit(P.duplicateClip(project, selected)); }
    else if (k === 'l' || k === 'L') addSlideHere();
    else if (k === 'm' || k === 'M') commit(P.addMarker(project, transport.playing ? transport.position() : playhead));
    else if (k === 'r' || k === 'R') toggleRecord();
    else if (k === 'Home') seek(0);
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); seek((transport.playing ? transport.position() : playhead) + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1)); }
    else if (k === '+' || k === '=') { pps = Math.min(400, pps * 1.3); zoomIn.value = pps; draw(); }
    else if (k === '-' || k === '_') { pps = Math.max(0.2, pps / 1.3); zoomIn.value = pps; draw(); }
    else if (/^[1-9]$/.test(k) && project.pads[+k - 1]) playOnce(project.pads[+k - 1].source, getEpisode).catch(() => {});
    else if (k === 'Escape') { selected = null; range = null; draw(); }
  };
  addEventListener('keydown', onKey);

  const tick = () => {
    if (!root.isConnected) { transport.stop(); recorder?.cancel(); return; }
    if (transport.playing) {
      const tt = transport.position();
      if (tt > transport.end + 0.5 && !recorder) { transport.stop(); playhead = 0; transport.seek(0); playBtn.replaceChildren(icon('play', 18)); }
      // Keep the playhead in view.
      const px = x(tt);
      if (px > scroller.scrollLeft + scroller.clientWidth - 60 || px < scroller.scrollLeft) scroller.scrollLeft = px - 80;
    }
    placePlayhead();
    if (view === 'movie') movie.tick(transport.playing ? transport.position() : playhead);
    const lv = recorder ? recorder.level() : transport.playing ? transport.level() : 0;
    meter.firstChild.style.width = `${Math.min(100, lv * 100)}%`;
    meter.classList.toggle('hot', lv > 0.95);
    if (recorder) { const live = lanes.querySelector('.st-clip.recording'); if (live) live.style.width = `${x(recorder.elapsed())}px`; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Warm the cache, then draw (waveforms appear as each sound loads).
  queueMicrotask(() => { draw(); root.focus({ preventScroll: true }); });
  for (const c of Object.values(project.clips)) if (!cachedBuffer(c.source)) loadBuffer(c.source, getEpisode).catch(() => {});
  drawLoading();
  root.stop = () => { transport.stop(); recorder?.cancel(); loadNews.removeEventListener('change', drawLoading); };
  return root;
}

function migrate(p) {
  p.tracks ??= []; p.clips ??= {}; p.markers ??= []; p.pads ??= []; p.slides = F.normaliseSlides(p.slides ?? []);
  for (const tt of p.tracks) { tt.gain ??= 1; tt.pan ??= 0; tt.duck ??= tt.kind === 'music'; }
  for (const c of Object.values(p.clips)) { c.gain ??= 1; c.fadeIn ??= 0; c.fadeOut ??= 0; c.offset ??= 0; }
}
