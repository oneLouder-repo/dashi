import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { DevicePreview, DeviceToggle, deviceMode } from '../ui/DevicePreview.js';
import { uiConfirm, uiAlert, uiPrompt } from '../ui/dialog.js';
import { readImage } from '../ui/images.js';
import { WHEEL } from '../ui/wheel.js';
import { setCrumbs } from '../ui/crumbs.js';
import { TOOLBOX_TEMPLATES, LOOK_CHOICES, migrateLook, blankLook, accentOf, lookChecks } from '../platform/resources.js';
import { t } from '../i18n/index.js';

/**
 * Web → Resources → a toolbox → Look and feel (#res/<id>/look). The public face of a toolbox carries
 * an org's culture, so it gets its own designer: a live preview (desktop and phone) beside the
 * controls, starting from the site's look so nothing has to be set twice. Every choice is saved as
 * it's made; "Back to the site's look" undoes them all.
 *
 *   ToolboxDesigner({ tb, doc, org, siteUrl, touch, rerender })   tb's look lives at doc().toolboxes[id].look
 */
export function ToolboxDesigner({ tb, doc, org, siteUrl, touch: save }) {
  const crumbs = () => setCrumbs([{ label: tb.title, href: `#res/${tb.id}` }, { label: t('web.main.lookAndFeel') }]);
  crumbs();
  // Saving redraws the side list, which starts the trail again: put this page's steps back.
  const touch = (tt, patch) => { save(tt, patch); crumbs(); };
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
    if (!src) { stage.replaceChildren(h('p', { class: 'muted' }, t('web.resourcesLook.chooseASiteInThe'))); return; }
    const room = Math.max(420, Math.min(900, (document.querySelector('.palette-main')?.clientWidth || 1100) - 520));
    const dv = DevicePreview({ src, title: t('web.asVisitorsSee', { name: tb.title }), mode, width: room, aspect: 0.8, url: `${site.name} · ${tb.title}`, phoneHeight: 760, interactive: true });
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
    h('label', { class: 'btn btn-sm' }, icon('media', 14), value ? t('web.resourcesLook.changeThe', { label }) : t('web.resourcesLook.addThe', { label }),
      h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => {
        try {
          const data = await readImage(e.target.files[0], 1600);
          const alt = await uiPrompt(t('web.resourcesLook.describeThePictureInA'), '', { title: t('web.resources.wordsForThePicture'), ok: t('web.resourcesLook.useThePicture'), placeholder: t('web.resourcesLook.eGStudentsLoweringA') });
          if (!alt?.trim()) { uiAlert(t('web.resourcesLook.thePictureWasntAddedIt')); return; }
          const next = structuredClone(look());
          let at = next; for (const k of imgPath.slice(0, -1)) at = at[k];
          at[imgPath[imgPath.length - 1]] = data;
          let at2 = next; for (const k of altPath.slice(0, -1)) at2 = at2[k];
          at2[altPath[altPath.length - 1]] = alt.trim();
          touch(cur(), { look: migrateLook(next) }); tell(); draw();
        } catch (err) { uiAlert(err.message); }
      } })),
    value && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => set(imgPath, null) }, t('web.resourcesLook.removeIt')));

  function draw() {
    const L = look();
    const a = accentOf(L);
    const checks = lookChecks(L);
    controls.replaceChildren(
      checks.length > 0 && h('div', { class: 'alert alert-warning text-sm' }, icon('alert', 16), h('div', {}, h('strong', {}, t('web.resourcesLook.beforeItsFairToEveryone')), h('ul', {}, checks.map((c) => h('li', {}, c))))),
      box(t('web.main.template'), t('web.resourcesLook.howTheCardsAreLaid'),
        h('div', { class: 'wr-tpls', role: 'radiogroup', 'aria-label': t('web.main.template') }, TOOLBOX_TEMPLATES.map((tt) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.template === tt.id), class: `lk-choice wr-tpl${L.template === tt.id ? ' on' : ''}`, onclick: () => set(['template'], tt.id) },
          h('span', { class: `wr-tpl-art t-${tt.id}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('strong', {}, tt.label), h('small', {}, tt.blurb)))),
        cur().arrange === 'sections' && h('p', { class: 'muted small' }, t('web.resourcesLook.eachSectionsOwnViewGrid'))),
      box(t('web.resourcesLook.colour'), a ? t('web.resourcesLook.accent', { label: WHEEL[L.accent].label }) : t('web.resourcesLook.theSitesColours'),
        h('div', { class: 'wr-swatches', role: 'radiogroup', 'aria-label': t('web.resourcesLook.accentColour') },
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.accent == null), class: `wr-swatch site${L.accent == null ? ' on' : ''}`, title: t('web.resourcesLook.followTheSite'), onclick: () => set(['accent'], null) }, t('web.main.site')),
          WHEEL.map((w, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(L.accent === i), 'aria-label': w.label, title: w.label, class: `wr-swatch${L.accent === i ? ' on' : ''}`, style: `--sw:${w.hex}`, onclick: () => set(['accent'], i) }))),
        a && h('p', { class: 'small muted' }, a.darkened
          ? t('web.resourcesLook.isPaleOnWhiteContrast', { label: WHEEL[L.accent].label, ratio: a.ratio })
          : t('web.resourcesLook.contrastOnWhite1It', { ratio: a.ratio }))),
      box(t('web.main.type'), t('web.resourcesLook.headingsSizeAndSpacing'),
        h('div', { class: 'lk-fonts' }, LOOK_CHOICES.type.map((tt) => h('button', { type: 'button', class: `lk-choice lk-font f-${tt.id === 'site' ? 'sans' : tt.id}${L.type === tt.id ? ' on' : ''}`, 'aria-pressed': String(L.type === tt.id), onclick: () => set(['type'], tt.id) },
          h('span', { class: 'lk-font-aa' }, tt.id === 'site' ? '↺' : t('web.main.aa')), h('strong', {}, tt.label), h('small', {}, tt.id === 'site' ? t('web.resourcesLook.theSitesType') : '')))),
        seg(t('web.resourcesLook.size'), 'scale', ['scale'], L.scale),
        seg(t('web.resourcesLook.spacing'), 'tracking', ['tracking'], L.tracking)),
      box(t('web.resourcesLook.masthead'), t('web.resourcesLook.theTopOfTheToolbox'),
        seg(t('web.resourcesLook.shows'), 'masthead', ['masthead', 'kind'], L.masthead.kind),
        L.masthead.kind === 'cover' && picture(t('web.auto.resourcesLook.coverPicture'), ['masthead', 'image'], ['masthead', 'alt'], L.masthead.image),
        L.masthead.kind === 'cover' && L.masthead.image && text(t('web.resources.wordsForThePicture'), ['masthead', 'alt'], L.masthead.alt, { max: 200 }),
        L.masthead.kind === 'cover' && !L.masthead.image && h('p', { class: 'muted small' }, cur().cover ? t('web.resourcesLook.untilYouAddOneIt') : t('web.resourcesLook.addAPictureOrIt')),
        text(t('web.resourcesLook.openingWordsInPlaceOf'), ['masthead', 'words'], L.masthead.words, { rows: 2, max: 240, placeholder: t('web.resourcesLook.eGEverythingWeWish') })),
      box(t('web.resources.cards'), t('web.resourcesLook.howEachResourceShows'),
        seg(t('web.main.shape'), 'shape', ['cards', 'shape'], L.cards.shape),
        seg(t('web.resourcesLook.cover'), 'ratio', ['cards', 'ratio'], L.cards.ratio),
        seg(t('web.resourcesLook.spacing'), 'density', ['cards', 'density'], L.cards.density),
        h('div', { class: 'lk-row' }, toggle('Summary', ['cards', 'summary'], L.cards.summary), toggle('Level', ['cards', 'level'], L.cards.level), toggle('Button', ['cards', 'button'], L.cards.button)),
        seg(t('web.resourcesLook.chips'), 'chips', ['cards', 'chips'], L.cards.chips),
        L.cards.chips === 'accent' && !a && h('p', { class: 'muted small' }, t('web.resourcesLook.pickAnAccentColourAbove'))),
      box(t('web.resourcesLook.cultureAndPlace'), t('web.resourcesLook.whoseWordsLandAndArt'),
        text(t('web.resourcesLook.wordsOfWelcome'), ['culture', 'welcome'], L.culture.welcome, { rows: 2, placeholder: t('web.resourcesLook.eGWelcomeTakeWhat') }),
        text(t('web.resourcesLook.landOrTerritoryAcknowledgement'), ['culture', 'acknowledgement'], L.culture.acknowledgement, { rows: 3, max: 800, placeholder: t('web.resourcesLook.inYourOwnWordsAnd') }),
        text(t('web.resourcesLook.theLanguageSOfThe'), ['culture', 'languages'], L.culture.languages, { max: 120, placeholder: t('web.resourcesLook.eGEnglishAndMikmaw') }),
        h('span', { class: 'fieldset-legend' }, t('web.resourcesLook.yourOwnArtworkOrPattern')),
        picture('artwork', ['culture', 'artwork'], ['culture', 'artworkAlt'], L.culture.artwork),
        L.culture.artwork && text(t('web.resourcesLook.wordsForTheArtwork'), ['culture', 'artworkAlt'], L.culture.artworkAlt, { max: 200 }),
        L.culture.artwork && text(t('web.resourcesLook.whoseArtworkItIsThe'), ['culture', 'artworkCredit'], L.culture.artworkCredit, { max: 200, placeholder: t('web.resourcesLook.eGPatternByA') }),
        toggle(t('web.look.thinLines'), ['culture', 'dividers'], L.culture.dividers)),
      box(t('web.resourcesLook.print'), t('web.resourcesLook.theOnePagersSheet'),
        seg(t('web.resourcesLook.paper'), 'paper', ['print', 'paper'], L.print.paper),
        h('div', { class: 'lk-row' }, toggle(t('web.look.qrToToolbox'), ['print', 'qr'], L.print.qr), toggle(t('web.look.coverPicture'), ['print', 'cover'], L.print.cover)),
        site && h('a', { class: 'btn btn-sm justify-self-start', href: siteUrl(site.id, { view: 'resources', toolbox: tb.slug, sheet: '1' }), target: '_blank', rel: 'noopener' }, icon('filePdf', 14), t('web.resourcesLook.openTheOnePager'))),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost justify-self-start', onclick: async () => {
        if (!(await uiConfirm(t('web.resourcesLook.goBackToTheSites')))) return;
        touch(cur(), { look: blankLook() }); tell(); draw();
      } }, icon('undo', 14), t('web.resourcesLook.backToTheSitesLook')));
  }
  const bar = h('div', { class: 'lk-preview-bar' });
  const drawBar = () => bar.replaceChildren(h('strong', {}, t('web.main.preview')), h('span', { class: 'spacer' }), DeviceToggle((m) => { mode = m; drawBar(); drawStage(); }, { mode }));
  draw();
  drawBar();
  drawStage();
  return h('div', { class: 'cms lk' },
    h('header', { class: 'cms-head wr-head' },
      h('div', {}, h('h2', {}, t('web.main.lookAndFeel')), h('p', { class: 'muted' }, t(site ? 'web.look.howItLooks' : 'web.look.howItLooksSite', { title: tb.title, site: site?.name }))),
      h('a', { class: 'btn btn-sm', href: `#res/${tb.id}` }, icon('chevronLeft', 14), t('web.resourcesLook.backToTheToolbox'))),
    h('div', { class: 'lk-grid' },
      controls,
      h('div', { class: 'lk-preview' },
        bar,
        stage)));
}

