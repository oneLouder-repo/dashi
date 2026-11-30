import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { DevicePreview, DeviceToggle, deviceMode } from '../ui/DevicePreview.js';
import { uiConfirm, uiAlert, uiPrompt } from '../ui/dialog.js';
import { readImage } from '../ui/images.js';
import { WHEEL } from '../ui/wheel.js';
import { setCrumbs } from '../ui/crumbs.js';
import { TOOLBOX_TEMPLATES, LOOK_CHOICES, migrateLook, blankLook, accentOf, lookChecks } from '../platform/resources.js';

/**
 * Web → Resources → a toolbox → Look and feel (#res/<id>/look). The public face of a toolbox carries
 * an org's culture, so it gets its own designer: a live preview (desktop and phone) beside the
 * controls, starting from the site's look so nothing has to be set twice. Every choice is saved as
 * it's made; "Back to the site's look" undoes them all.
 *
 *   ToolboxDesigner({ tb, doc, org, siteUrl, touch, rerender })   tb's look lives at doc().toolboxes[id].look
 */
export function ToolboxDesigner({ tb, doc, org, siteUrl, touch: save }) {
  const crumbs = () => setCrumbs([{ label: tb.title, href: `#res/${tb.id}` }, { label: 'Look and feel' }]);
  crumbs();
  // Saving redraws the side list, which starts the trail again: put this page's steps back.
  const touch = (t, patch) => { save(t, patch); crumbs(); };
  const cur = () => doc().toolboxes[tb.id];
  const look = () => cur().look;
  const site = org.sites[tb.siteId];
  let mode = deviceMode();
  const stage = h('div', { class: 'lk-stage' });
  const src = site ? siteUrl(site.id, { view: 'resources', toolbox: tb.slug, frame: '1' }) : null;
  const tell = () => {
    const f = stage.querySelector('iframe');
    try { f?.contentWindow?.postMessage({ type: 'dashi:resources', doc: structuredClone(doc()) }, location.origin); } catch { /* not loaded yet: it reads the saved doc */ }
  };
  const drawStage = () => {
    if (!src) { stage.replaceChildren(h('p', { class: 'muted' }, 'Choose a site in the toolbox’s Settings to see it here.')); return; }
    const room = Math.max(420, Math.min(900, (document.querySelector('.palette-main')?.clientWidth || 1100) - 520));
    const dv = DevicePreview({ src, title: `${tb.title}, as visitors see it`, mode, width: room, aspect: 0.8, url: `${site.name} · ${tb.title}`, phoneHeight: 760, interactive: true });
    dv.querySelector('iframe')?.addEventListener('load', tell);
    stage.replaceChildren(dv);
  };
  const controls = h('div', { class: 'lk-controls' });
  /** Change part of the look: set(['cards', 'shape'], 'square') or set(['accent'], 3). */
  const set = (path, value) => {
    const next = structuredClone(look());
    let at = next;
    for (const k of path.slice(0, -1)) at = at[k];
    at[path[path.length - 1]] = value;
    touch(cur(), { look: migrateLook(next) });
    tell(); draw();
  };
  const box = (title, sub, ...body) => h('section', { class: 'lk-box' }, h('div', { class: 'lk-box-head' }, h('h2', {}, title), sub && h('span', { class: 'muted small' }, sub)), ...body);
  const seg = (label, k, path, value) => h('div', { class: 'lk-row' }, h('span', { class: 'lk-label' }, label),
    h('div', { class: 'wr-seg', role: 'radiogroup', 'aria-label': label }, LOOK_CHOICES[k].map((c) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === c.id), class: value === c.id ? 'on' : '', onclick: () => set(path, c.id) }, c.label))));
  const toggle = (label, path, value) => h('label', { class: 'label cursor-pointer justify-start gap-2' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: value, onchange: (e) => set(path, e.target.checked) }), label);
  const text = (label, path, value, { rows = 0, placeholder = '', max = 400 } = {}) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, label),
    rows ? h('textarea', { class: 'textarea textarea-sm w-full', rows, maxlength: max, placeholder, onchange: (e) => set(path, e.target.value.trim()) }, value)
      : h('input', { class: 'input input-sm w-full', maxlength: max, placeholder, value, onchange: (e) => set(path, e.target.value.trim()) }));
  /** A picture always comes with words for people who can't see it: no words, no picture. */
  const picture = (label, imgPath, altPath, value) => h('div', { class: 'cover-row' },
    h('label', { class: 'btn btn-sm' }, icon('media', 14), value ? `Change the ${label}` : `Add the ${label}`,
      h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => {
        try {
          const data = await readImage(e.target.files[0], 1600);
          const alt = await uiPrompt('Describe the picture in a few words, for people who can’t see it.', '', { title: 'Words for the picture', ok: 'Use the picture', placeholder: 'e.g. Students lowering a water sampler from the wharf' });
          if (!alt?.trim()) { uiAlert('The picture wasn’t added: it needs a few words for people who can’t see it.'); return; }
          const next = structuredClone(look());
          let at = next; for (const k of imgPath.slice(0, -1)) at = at[k];
          at[imgPath[imgPath.length - 1]] = data;
          let at2 = next; for (const k of altPath.slice(0, -1)) at2 = at2[k];
          at2[altPath[altPath.length - 1]] = alt.trim();
          touch(cur(), { look: migrateLook(next) }); tell(); draw();
        } catch (err) { uiAlert(err.message); }
      } })),
    value && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => set(imgPath, null) }, 'Remove it'));

  function draw() {
    const L = look();
    const a = accentOf(L);
    const checks = lookChecks(L);
    controls.replaceChildren(
      checks.length > 0 && h('div', { class: 'alert alert-warning text-sm' }, icon('alert', 16), h('div', {}, h('strong', {}, 'Before it’s fair to everyone'), h('ul', {}, checks.map((c) => h('li', {}, c))))),
      box('Template', 'How the cards are laid out',
        h('div', { class: 'wr-tpls', role: 'radiogroup', 'aria-label': 'Template' }, TOOLBOX_TEMPLATES.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.template === t.id), class: `lk-choice wr-tpl${L.template === t.id ? ' on' : ''}`, onclick: () => set(['template'], t.id) },
          h('span', { class: `wr-tpl-art t-${t.id}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('strong', {}, t.label), h('small', {}, t.blurb)))),
        cur().arrange === 'sections' && h('p', { class: 'muted small' }, 'Each section’s own view (grid, list, a row to scroll, a numbered path) and accent are in Sections, on the toolbox page.')),
      box('Colour', a ? `Accent ${WHEEL[L.accent].label}` : 'The site’s colours',
        h('div', { class: 'wr-swatches', role: 'radiogroup', 'aria-label': 'Accent colour' },
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.accent == null), class: `wr-swatch site${L.accent == null ? ' on' : ''}`, title: 'Follow the site', onclick: () => set(['accent'], null) }, 'Site'),
          WHEEL.map((w, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.accent === i), 'aria-label': w.label, title: w.label, class: `wr-swatch${L.accent === i ? ' on' : ''}`, style: `--sw:${w.hex}`, onclick: () => set(['accent'], i) }))),
        a && h('p', { class: 'small muted' }, a.darkened
          ? `${WHEEL[L.accent].label} is pale on white (contrast ${a.ratio}:1), so words and links use a deeper shade of it that reads clearly.`
          : `Contrast on white ${a.ratio}:1: it reads clearly as text.`)),
      box('Type', 'Headings, size and spacing',
        h('div', { class: 'lk-fonts' }, LOOK_CHOICES.type.map((t) => h('button', { type: 'button', class: `lk-choice lk-font f-${t.id === 'site' ? 'sans' : t.id}${L.type === t.id ? ' on' : ''}`, 'aria-pressed': String(L.type === t.id), onclick: () => set(['type'], t.id) },
          h('span', { class: 'lk-font-aa' }, t.id === 'site' ? '↺' : 'Aa'), h('strong', {}, t.label), h('small', {}, t.id === 'site' ? 'The site’s type' : '')))),
        seg('Size', 'scale', ['scale'], L.scale),
        seg('Spacing', 'tracking', ['tracking'], L.tracking)),
      box('Masthead', 'The top of the toolbox',
        seg('Shows', 'masthead', ['masthead', 'kind'], L.masthead.kind),
        L.masthead.kind === 'cover' && picture('cover picture', ['masthead', 'image'], ['masthead', 'alt'], L.masthead.image),
        L.masthead.kind === 'cover' && L.masthead.image && text('Words for the picture', ['masthead', 'alt'], L.masthead.alt, { max: 200 }),
        L.masthead.kind === 'cover' && !L.masthead.image && h('p', { class: 'muted small' }, cur().cover ? 'Until you add one, it uses the toolbox’s cover from Settings.' : 'Add a picture, or it shows the site’s banner.'),
        text('Opening words (in place of the summary at the top)', ['masthead', 'words'], L.masthead.words, { rows: 2, max: 240, placeholder: 'e.g. Everything we wish we’d had in our first year on the board.' })),
      box('Cards', 'How each resource shows',
        seg('Shape', 'shape', ['cards', 'shape'], L.cards.shape),
        seg('Cover', 'ratio', ['cards', 'ratio'], L.cards.ratio),
        seg('Spacing', 'density', ['cards', 'density'], L.cards.density),
        h('div', { class: 'lk-row' }, toggle('Summary', ['cards', 'summary'], L.cards.summary), toggle('Level', ['cards', 'level'], L.cards.level), toggle('Button', ['cards', 'button'], L.cards.button)),
        seg('Chips', 'chips', ['cards', 'chips'], L.cards.chips),
        L.cards.chips === 'accent' && !a && h('p', { class: 'muted small' }, 'Pick an accent colour above for the chips to wear it.')),
      box('Culture and place', 'Whose words, land and art these are',
        text('Words of welcome', ['culture', 'welcome'], L.culture.welcome, { rows: 2, placeholder: 'e.g. Welcome. Take what helps, and bring your own wisdom back to the circle.' }),
        text('Land or territory acknowledgement', ['culture', 'acknowledgement'], L.culture.acknowledgement, { rows: 3, max: 800, placeholder: 'In your own words, and in the words of the people whose land it is.' }),
        text('The language(s) of the toolbox', ['culture', 'languages'], L.culture.languages, { max: 120, placeholder: 'e.g. English and Mi’kmaw' }),
        h('span', { class: 'fieldset-legend' }, 'Your own artwork or pattern'),
        picture('artwork', ['culture', 'artwork'], ['culture', 'artworkAlt'], L.culture.artwork),
        L.culture.artwork && text('Words for the artwork', ['culture', 'artworkAlt'], L.culture.artworkAlt, { max: 200 }),
        L.culture.artwork && text('Whose artwork it is (the credit shows beside it)', ['culture', 'artworkCredit'], L.culture.artworkCredit, { max: 200, placeholder: 'e.g. Pattern by a local artist, used with permission' }),
        toggle('Thin lines between sections, in the accent', ['culture', 'dividers'], L.culture.dividers)),
      box('Print', 'The one-pager’s sheet',
        seg('Paper', 'paper', ['print', 'paper'], L.print.paper),
        h('div', { class: 'lk-row' }, toggle('A QR code to the toolbox', ['print', 'qr'], L.print.qr), toggle('The cover picture', ['print', 'cover'], L.print.cover)),
        site && h('a', { class: 'btn btn-sm justify-self-start', href: siteUrl(site.id, { view: 'resources', toolbox: tb.slug, sheet: '1' }), target: '_blank', rel: 'noopener' }, icon('filePdf', 14), 'Open the one-pager')),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost justify-self-start', onclick: async () => {
        if (!(await uiConfirm('Go back to the site’s look? Your choices for this toolbox, its pictures and words of welcome included, are cleared.'))) return;
        touch(cur(), { look: blankLook() }); tell(); draw();
      } }, icon('undo', 14), 'Back to the site’s look'));
  }
  const bar = h('div', { class: 'lk-preview-bar' });
  const drawBar = () => bar.replaceChildren(h('strong', {}, 'Preview'), h('span', { class: 'spacer' }), DeviceToggle((m) => { mode = m; drawBar(); drawStage(); }, { mode }));
  draw();
  drawBar();
  drawStage();
  return h('div', { class: 'cms lk' },
    h('header', { class: 'cms-head wr-head' },
      h('div', {}, h('h2', {}, 'Look and feel'), h('p', { class: 'muted' }, `How “${tb.title}” looks to the people it’s for. It starts from ${site ? site.name : 'the site'}’s look; change what makes it yours.`)),
      h('a', { class: 'btn btn-sm', href: `#res/${tb.id}` }, icon('chevronLeft', 14), 'Back to the toolbox')),
    h('div', { class: 'lk-grid' },
      controls,
      h('div', { class: 'lk-preview' },
        bar,
        stage)));
}

