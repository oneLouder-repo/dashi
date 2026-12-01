import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { col } from '../core/collections.js';
import { uid } from '../core/ops.js';
import { measureIndex } from '../platform/strategy.js';
import { blankStory, STORY_CHARTS } from '../platform/dashboards.js';
import { putMedia, deleteMedia } from '../platform/media.js';
import { StoryView } from '../charts/StoryView.js';
import { uiAlert, uiConfirm } from '../ui/dialog.js';
import { t } from '../i18n/index.js';

/**
 * Data stories mini-tool: a story told in steps, each with a few words, a
 * chart of one measure and, if you like, a short audio clip (a voice from
 * a program, a line from a podcast episode). Readers scroll and the chart
 * changes with them. Public stories are listed on their site.
 */
const VISIBILITY = [{ id: 'private', label: t('dashboards.auto.impactTool.private') }, { id: 'public', label: t('dashboards.auto.dashboardsTool.public') }];

export function StoriesTool(ctx) {
  const { dashboards: store, org } = ctx;
  const stories = Object.values(store.doc.stories ?? {});
  const measures = Object.values(measureIndex(ctx.strategy));
  const firstSite = Object.values(org.sites).find((s) => s.visibility === 'public')?.id ?? null;
  const add = () => {
    const op = store.apply(col.add('stories', { ...blankStory(firstSite), steps: [step(measures[0])] }));
    ctx.storyId = op.id;
    ctx.render();
  };
  const head = h('div', {},
    h('h1', {}, t('dashboards.auto.reportTrack.dataStories')),
    h('p', { class: 'lede' }, t('dashboards.auto.storiesTool.tellWhatTheNumbersMean')));
  if (!stories.length) return h('div', {}, head, h('p', { class: 'empty' }, `${t('dashboards.auto.storiesTool.noStoriesYet')} `, h('button', { class: 'btn btn-sm btn-primary', onclick: add }, icon('plus', 14), t('dashboards.auto.storiesTool.newStory'))));

  const s = stories.find((x) => x.id === ctx.storyId) ?? stories[0];
  ctx.storyId = s.id;
  const save = (patch) => store.apply(col.update('stories', s.id, patch));
  const setStep = (id, patch) => save({ steps: s.steps.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const move = (i, by) => { const steps = [...s.steps]; [steps[i], steps[i + by]] = [steps[i + by], steps[i]]; save({ steps }); };
  const field = (label, input, cls = '') => h('label', { class: `fieldset ${cls}` }, h('span', { class: 'fieldset-legend' }, label), input);

  const stepEditor = (st, i) => h('fieldset', { class: 'story-step-edit' },
    h('legend', {}, t('dashboards.auto.storiesTool.step', { x: i + 1 }),
      h('span', { class: 'step-tools' },
        h('button', { class: 'icon-button', title: t('dashboards.auto.feedbackTool.moveUp'), 'aria-label': t('dashboards.auto.storiesTool.moveStepUp', { x: i + 1 }), disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { class: 'icon-button', title: t('dashboards.auto.storiesTool.moveDown'), 'aria-label': t('dashboards.auto.storiesTool.moveStepDown', { x: i + 1 }), disabled: i === s.steps.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { class: 'icon-button', title: t('dashboards.auto.storiesTool.removeStep'), 'aria-label': t('dashboards.auto.storiesTool.removeStep2', { x: i + 1 }), onclick: () => save({ steps: s.steps.filter((x) => x.id !== st.id) }) }, '×'))),
    field(t('dashboards.auto.dashboardsTool.heading'), h('input', { class: 'input input-sm', name: `st-${st.id}-h`, value: st.heading, onchange: (e) => setStep(st.id, { heading: e.target.value }) })),
    field(t('dashboards.auto.storiesTool.words'), h('textarea', { class: 'textarea textarea-sm', name: `st-${st.id}-t`, rows: 3, onchange: (e) => setStep(st.id, { text: e.target.value }) }, st.text)),
    h('div', { class: 'maker-row' },
      field(t('dashboards.auto.storiesTool.chart'), h('select', { class: 'select select-sm', name: `st-${st.id}-c`, onchange: (e) => setStep(st.id, { chart: e.target.value || null }) }, options(STORY_CHARTS, st.chart ?? ''))),
      st.chart && field(t('dashboards.auto.chartDesigner.measure'), h('select', { class: 'select select-sm', name: `st-${st.id}-m`, onchange: (e) => setStep(st.id, { measureId: e.target.value }) },
        options(measures.map((m) => ({ id: m.id, label: m.name })), st.measureId)))),
    h('div', { class: 'story-audio-row' },
      st.audio
        ? [icon('mic', 16), h('input', { class: 'input input-xs', name: `st-${st.id}-an`, value: st.audio.name ?? '', 'aria-label': t('dashboards.auto.storiesTool.clipName'), onchange: (e) => setStep(st.id, { audio: { ...st.audio, name: e.target.value } }) }),
          h('button', { class: 'btn btn-xs btn-ghost', onclick: () => { if (st.audio.mediaId) deleteMedia(st.audio.mediaId); setStep(st.id, { audio: null }); } }, t('dashboards.auto.storiesTool.removeClip'))]
        : h('label', { class: 'btn btn-xs' }, icon('mic', 14), t('dashboards.auto.storiesTool.addAnAudioClip'),
          h('input', { type: 'file', accept: 'audio/*', class: 'sr-only', onchange: async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try { setStep(st.id, { audio: { mediaId: await putMedia(file), name: file.name.replace(/\.\w+$/, '') } }); } catch (err) { uiAlert(err.message); }
          } }))));

  return h('div', {},
    head,
    h('div', { class: 'tool-picker' },
      h('select', { class: 'select select-sm', name: 'story-pick', 'aria-label': t('dashboards.auto.storiesTool.story'), onchange: (e) => { ctx.storyId = e.target.value; ctx.render(); } },
        options(stories.map((x) => ({ id: x.id, label: `${x.title}${x.visibility === 'public' ? '' : ` ${t('dashboards.auto.dashboardsTool.private')}`}` })), s.id)),
      h('button', { class: 'btn btn-sm', onclick: add }, icon('plus', 14), t('dashboards.auto.storiesTool.newStory')),
      h('button', { class: 'btn btn-sm btn-ghost btn-error', onclick: async () => { if (await uiConfirm(t('dashboards.auto.impactTool.delete', { title: s.title }))) { store.apply(col.remove('stories', s.id)); ctx.storyId = null; ctx.render(); } } }, t('dashboards.auto.feedbackTool.delete'))),
    h('div', { class: 'maker-layout story-maker' },
      h('div', { class: 'maker-controls' },
        field(t('dashboards.auto.chartDesigner.title'), h('input', { class: 'input input-sm', name: 'story-title', value: s.title, onchange: (e) => save({ title: e.target.value.trim() || t('dashboards.auto.storiesTool.untitledStory') }) })),
        field(t('dashboards.auto.storiesTool.summary'), h('input', { class: 'input input-sm', name: 'story-summary', value: s.summary, onchange: (e) => save({ summary: e.target.value }) })),
        h('div', { class: 'maker-row' },
          field(t('dashboards.auto.impactTool.visibility'), h('select', { class: 'select select-sm', name: 'story-vis', onchange: (e) => save({ visibility: e.target.value }) }, options(VISIBILITY, s.visibility))),
          field(t('dashboards.auto.dashboardsTool.site'), h('select', { class: 'select select-sm', name: 'story-site', onchange: (e) => save({ siteId: e.target.value || null }) },
            h('option', { value: '' }, t('dashboards.auto.dashboardsTool.noSite')), options(Object.values(org.sites).map((x) => ({ id: x.id, label: x.name })), s.siteId)))),
        h('p', { class: 'muted small' }, s.visibility === 'public' && s.siteId
          ? [`${t('dashboards.auto.storiesTool.listedOn')} `, h('a', { href: `site.html?site=${s.siteId}&story=${s.id}`, target: '_blank' }, `${org.sites[s.siteId]?.name} ↗`), '. Put it in a page with ', h('code', {}, t('dashboards.auto.storiesTool.story2', { id: s.id })), '.']
          : t('dashboards.auto.impactTool.makeItPublicAndChoose')),
        s.steps.map(stepEditor),
        h('button', { class: 'btn btn-sm', onclick: () => save({ steps: [...s.steps, step(measures[0])] }) }, icon('plus', 14), t('dashboards.auto.storiesTool.addAStep'))),
      h('div', { class: 'maker-preview' }, h('span', { class: 'fieldset-legend' }, t('dashboards.auto.storiesTool.previewScrollTheSteps')), StoryView(s, { strategy: ctx.strategy, data: ctx.data.doc }))));
}

const step = (m) => ({ id: uid('st'), heading: '', text: '', chart: m ? 'line' : null, measureId: m?.id ?? null, audio: null });
