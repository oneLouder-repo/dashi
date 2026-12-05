import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm, uiPrompt } from '../ui/dialog.js';
import { t, locale } from '../i18n/index.js';
import {
  CMS_PAGES, composePage, sectionTitle, sectionGround, sectionId, withGround, cleanHtml,
  SECTION_TEMPLATES, TEMPLATE_WORDS, sectionFrom, duplicateSection, idsIn,
} from '../platform/salesCms.js';

/**
 * Platform admin → Sales site → Pages: the editor for Dashi's own hand-built public pages.
 *
 * One page in one language at a time. The left column is the page as a list: the main menu and its
 * button, the sections in order (drag or the arrows to move, the eye to hide, the pencil to edit),
 * and the footer. The right is the page itself, redrawn from the list as it changes. Editing happens
 * in a drawer over it: menu links in a small form, sections and the footer in a visual editor that
 * wears the page's own styles, with a formatting toolbar and an HTML view. Nothing reaches visitors
 * until Save; Restore original drops the saved version and the page shows its file again.
 */
export function SalesPages({ call, page: startPage = 'home', onPage = null }) {
  const st = { page: CMS_PAGES[startPage] ? startPage : 'home', lang: 'en', data: null, sections: [], nav: [], cta: null, footer: null, dirty: false, sel: null, device: 'desktop', missing: [] };

  const root = h('div', { class: 'cms' });
  const status = h('span', { class: 'cms-status', role: 'status' });
  const outline = h('div', { class: 'cms-outline' });
  const frame = h('iframe', { class: 'cms-frame', title: t('sales.cms.previewTitle') });
  const stage = h('div', { class: 'cms-stage' }, frame);
  const notice = h('div', { class: 'cms-notice' });
  const saveBtn = h('button', { class: 'btn btn-sm btn-primary', onclick: () => save() }, t('sales.cms.save'));
  const restoreBtn = h('button', { class: 'btn btn-sm btn-ghost', onclick: () => restore() }, t('sales.cms.restore'));
  const liveLink = h('a', { class: 'btn btn-sm btn-ghost', target: '_blank', rel: 'noopener' }, t('sales.cms.viewLive'), ' ↗');

  const seg = (items, on, pick) => h('div', { class: 'segmented small', role: 'group' },
    items.map(([id, label]) => h('button', { type: 'button', class: id === on ? 'on' : '', 'aria-pressed': String(id === on), onclick: () => pick(id) }, label)));

  const bar = h('div', { class: 'cms-bar' });
  const drawBar = () => bar.replaceChildren(
    seg([['home', t('sales.cms.pageHome')], ['safe-ai', t('sales.cms.pageAi')]], st.page, (p) => switchTo(p, st.lang)),
    seg([['en', 'EN'], ['fr', 'FR']], st.lang, (l) => switchTo(st.page, l)),
    status,
    h('span', { class: 'cms-bar-sp' }),
    restoreBtn, liveLink, saveBtn);

  const deviceSeg = () => seg([['desktop', t('sales.cms.desktop')], ['phone', t('sales.cms.phone')]], st.device, (d) => { st.device = d; preview(); drawPreviewHead(); });
  const previewHead = h('div', { class: 'cms-preview-head' });
  const drawPreviewHead = () => previewHead.replaceChildren(h('span', { class: 'cms-label' }, t('sales.cms.preview')), h('span', { class: 'cms-bar-sp' }), deviceSeg());

  root.append(bar, notice, h('div', { class: 'cms-body' }, outline, h('div', { class: 'cms-preview' }, previewHead, stage)));

  /* ---------------------------------------------------------------- state */
  const mark = (dirty = true) => { st.dirty = dirty; drawStatus(); };
  const drawStatus = () => {
    const d = st.data;
    status.textContent = st.dirty ? t('sales.cms.unsaved')
      : d?.custom ? t('sales.cms.savedAt', { when: d.savedAt ? new Date(d.savedAt).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '' })
        : t('sales.cms.original');
    status.dataset.state = st.dirty ? 'dirty' : d?.custom ? 'custom' : 'original';
    saveBtn.disabled = !st.dirty;
    restoreBtn.disabled = !d?.custom && !st.dirty;
    liveLink.href = `${CMS_PAGES[st.page].path}?lang=${st.lang}`;
  };

  async function load(from = null) {
    outline.replaceChildren(h('p', { class: 'muted small' }, t('sales.cms.loading')));
    try {
      const d = await call('GET', `/api/admin/sales-pages/${st.page}?lang=${st.lang}${from ? `&from=${from}` : ''}`);
      st.data = d;
      st.sections = d.sections.map((s) => ({ ...s }));
      st.nav = d.nav.map((n) => ({ ...n }));
      st.cta = d.cta ? { ...d.cta } : null;
      st.footer = d.footer;
      st.sel = null;
      st.missing = d.missing ?? [];
      fresh = true;
      mark(!!from);
      drawNotice();
      drawOutline();
      preview();
    } catch (err) { outline.replaceChildren(h('p', { class: 'cms-error' }, err.message)); }
  }

  async function switchTo(page, lang) {
    if (page === st.page && lang === st.lang) return;
    if (st.dirty && !(await uiConfirm(t('sales.cms.leaveUnsaved'), { ok: t('sales.cms.leave'), danger: true }))) return;
    st.page = page; st.lang = lang;
    onPage?.(page);
    drawBar();
    load();
  }

  async function save() {
    try {
      const r = await call('PUT', `/api/admin/sales-pages/${st.page}?lang=${st.lang}`, { sections: st.sections, nav: st.nav, cta: st.cta, footer: st.footer });
      st.data = { ...st.data, custom: true, savedAt: r.savedAt };
      st.missing = [];
      mark(false);
      drawNotice();
    } catch (err) { status.textContent = err.message; status.dataset.state = 'error'; }
  }

  async function restore() {
    if (!(await uiConfirm(st.data?.custom ? t('sales.cms.restoreAsk') : t('sales.cms.discardAsk'), { ok: st.data?.custom ? t('sales.cms.restore') : t('sales.cms.discard'), danger: true }))) return;
    try {
      if (st.data?.custom) await call('DELETE', `/api/admin/sales-pages/${st.page}?lang=${st.lang}`);
      load();
    } catch (err) { status.textContent = err.message; }
  }

  /** French has its own version: say so, and offer to start it from the edited English. */
  function drawNotice() {
    const parts = [];
    if (st.lang === 'fr' && st.data?.otherCustom && !st.data?.custom && !st.dirty) {
      parts.push(h('div', { class: 'cms-callout' },
        h('p', {}, t('sales.cms.frBehind')),
        h('button', { class: 'btn btn-xs', onclick: () => load('en') }, t('sales.cms.frFromEn'))));
    }
    if (st.missing.length) {
      parts.push(h('details', { class: 'cms-callout warn' },
        h('summary', {}, t('sales.cms.frMissing', { n: st.missing.length })),
        h('ul', { class: 'cms-missing' }, st.missing.slice(0, 40).map((m) => h('li', {}, m)))));
    }
    if (st.lang === 'en' && st.data?.otherCustom) parts.push(h('p', { class: 'cms-hint' }, t('sales.cms.enAndFr')));
    notice.replaceChildren(...parts);
  }

  /* ---------------------------------------------------------------- outline */
  const move = (list, i, by) => { const j = i + by; if (j < 0 || j >= list.length) return false; [list[i], list[j]] = [list[j], list[i]]; return true; };
  const iconBtn = (name, label, onclick, extra = {}) => h('button', { type: 'button', class: 'cms-ib', title: label, 'aria-label': label, onclick, ...extra }, icon(name, 15));

  function drawOutline() {
    const navRows = st.nav.map((it, i) => h('li', { class: 'cms-row cms-nav-row' },
      h('div', { class: 'cms-row-main' },
        h('span', { class: 'cms-row-title' }, it.label, it.menu && h('span', { class: 'cms-tag' }, t('sales.cms.dropdown'))),
        h('span', { class: 'cms-row-meta' }, it.href)),
      h('div', { class: 'cms-row-acts' },
        iconBtn('chevronUp', t('sales.cms.moveUp'), () => { if (move(st.nav, i, -1)) changed(); }, { disabled: i === 0 }),
        iconBtn('chevronDown', t('sales.cms.moveDown'), () => { if (move(st.nav, i, 1)) changed(); }, { disabled: i === st.nav.length - 1 }),
        iconBtn('pencil', t('sales.cms.edit'), () => editNav(i)))));
    const ctaRow = st.cta && h('li', { class: 'cms-row cms-nav-row is-cta' },
      h('div', { class: 'cms-row-main' }, h('span', { class: 'cms-row-title' }, st.cta.label, h('span', { class: 'cms-tag' }, t('sales.cms.button'))), h('span', { class: 'cms-row-meta' }, st.cta.href)),
      h('div', { class: 'cms-row-acts' }, iconBtn('pencil', t('sales.cms.edit'), () => editCta())));

    let dragFrom = -1;
    const strips = st.sections.map((s, i) => {
      const ground = sectionGround(s.html);
      const row = h('li', {
        class: `cms-row cms-strip${st.sel === s.key ? ' is-sel' : ''}${s.hidden ? ' is-hidden' : ''}`, 'data-ground': ground, draggable: 'true',
        ondragstart: (e) => { dragFrom = i; row.classList.add('is-drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.key); },
        ondragend: () => row.classList.remove('is-drag'),
        ondragover: (e) => { if (dragFrom < 0) return; e.preventDefault(); row.classList.add('is-over'); },
        ondragleave: () => row.classList.remove('is-over'),
        ondrop: (e) => { e.preventDefault(); row.classList.remove('is-over'); if (dragFrom < 0 || dragFrom === i) return; const [it] = st.sections.splice(dragFrom, 1); st.sections.splice(i, 0, it); dragFrom = -1; changed(); },
      },
      h('span', { class: 'cms-grip', 'aria-hidden': 'true' }, icon('dragHandle', 14)),
      h('button', { type: 'button', class: 'cms-row-main', onclick: () => select(s.key), ondblclick: () => editSection(s.key) },
        h('span', { class: 'cms-row-title' }, sectionTitle(s.html) || t('sales.cms.untitled')),
        h('span', { class: 'cms-row-meta' }, [groundLabel(ground), sectionId(s.html) && `#${sectionId(s.html)}`, s.hidden && t('sales.cms.hiddenTag')].filter(Boolean).join(' · '))),
      h('div', { class: 'cms-row-acts' },
        iconBtn('chevronUp', t('sales.cms.moveUp'), () => { if (move(st.sections, i, -1)) changed(); }, { disabled: i === 0 }),
        iconBtn('chevronDown', t('sales.cms.moveDown'), () => { if (move(st.sections, i, 1)) changed(); }, { disabled: i === st.sections.length - 1 }),
        iconBtn(s.hidden ? 'eyeOff' : 'eye', s.hidden ? t('sales.cms.show') : t('sales.cms.hide'), () => { s.hidden = !s.hidden; changed(); }, { 'aria-pressed': String(!s.hidden) }),
        iconBtn('pencil', t('sales.cms.edit'), () => editSection(s.key))));
      return row;
    });

    outline.replaceChildren(
      h('section', { class: 'cms-group' },
        h('header', { class: 'cms-group-head' }, h('h3', {}, t('sales.cms.menu')), h('button', { class: 'btn btn-xs btn-ghost', onclick: () => editNav(-1) }, icon('plus', 13), t('sales.cms.addLink'))),
        h('ul', { class: 'cms-list' }, navRows, ctaRow)),
      h('section', { class: 'cms-group' },
        h('header', { class: 'cms-group-head' }, h('h3', {}, t('sales.cms.sections'), h('span', { class: 'cms-count' }, String(st.sections.length))), h('button', { class: 'btn btn-xs btn-ghost', onclick: () => addSection() }, icon('plus', 13), t('sales.cms.addSection'))),
        h('ol', { class: 'cms-list' }, strips),
        h('p', { class: 'cms-hint' }, t('sales.cms.dragHint'))),
      st.footer && h('section', { class: 'cms-group' },
        h('header', { class: 'cms-group-head' }, h('h3', {}, t('sales.cms.footer'))),
        h('ul', { class: 'cms-list' }, h('li', { class: 'cms-row cms-strip', 'data-ground': 'footer' },
          h('button', { type: 'button', class: 'cms-row-main', onclick: () => editFooter() },
            h('span', { class: 'cms-row-title' }, sectionTitle(st.footer) || t('sales.cms.footer')),
            h('span', { class: 'cms-row-meta' }, t('sales.cms.footerMeta'))),
          h('div', { class: 'cms-row-acts' }, iconBtn('pencil', t('sales.cms.edit'), () => editFooter()))))));
  }

  const groundLabel = (g) => ({ hero: t('sales.cms.groundHero'), base: t('sales.cms.groundBase'), surface: t('sales.cms.groundSurface'), inverse: t('sales.cms.groundInverse'), brand: t('sales.cms.groundBrand') }[g] ?? g);

  function changed() { mark(); drawOutline(); preview(); }
  function select(key) { st.sel = st.sel === key ? null : key; drawOutline(); highlight(true); }

  /* ---------------------------------------------------------------- preview */
  /** @type {any} */
  let timer = 0;
  let fresh = true;
  function preview() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!st.data) return;
      const keep = fresh ? 0 : frame.contentWindow?.scrollY ?? 0;
      fresh = false;
      const sections = st.sections.map((s) => ({ ...s, html: s.html.replace(/^(\s*<section\b)/i, `$1 data-cms-key="${s.key}"`) }));
      let html = composePage(st.data.shell, { sections, nav: st.nav, cta: st.cta, footer: st.footer });
      html = html.replace(/<\/head>/i, `<style>[data-cms-key]{scroll-margin-top:80px}[data-cms-key].cms-on{outline:3px solid #d0621b;outline-offset:-3px}[data-cms-key]:hover{outline:1px dashed rgb(208 98 27 / .6);outline-offset:-1px;cursor:pointer}</style></head>`);
      frame.onload = () => {
        const doc = frame.contentDocument;
        if (!doc) return;
        frame.contentWindow.scrollTo(0, keep);
        doc.addEventListener('click', (e) => {
          const a = /** @type {Element} */ (e.target).closest?.('a, button');
          if (a) e.preventDefault();
          const sec = /** @type {Element} */ (e.target).closest?.('[data-cms-key]');
          if (sec) { st.sel = sec.getAttribute('data-cms-key'); drawOutline(); highlight(false); }
        }, true);
        doc.addEventListener('dblclick', (e) => {
          const sec = /** @type {Element} */ (e.target).closest?.('[data-cms-key]');
          if (sec) editSection(sec.getAttribute('data-cms-key'));
        });
        highlight(false);
      };
      frame.srcdoc = html;
      fit();
    }, 120);
  }
  function highlight(scroll) {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.querySelectorAll('.cms-on').forEach((el) => el.classList.remove('cms-on'));
    const el = st.sel && doc.querySelector(`[data-cms-key="${st.sel}"]`);
    if (el) { el.classList.add('cms-on'); if (scroll) frame.contentWindow.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + frame.contentWindow.scrollY - 72), behavior: 'smooth' }); }
  }
  /** The desktop preview is a 1280px page scaled into the column; the phone one is 390px wide, unscaled. */
  function fit() {
    const w = st.device === 'phone' ? 390 : 1280;
    const room = stage.clientWidth || 800;
    const scale = st.device === 'phone' ? 1 : Math.min(1, room / w);
    frame.style.width = `${w}px`;
    frame.style.height = `${Math.round((stage.clientHeight || 700) / scale)}px`;
    frame.style.transform = `scale(${scale})`;
    stage.dataset.device = st.device;
  }
  new ResizeObserver(() => fit()).observe(stage);

  /* ---------------------------------------------------------------- menu */
  function editNav(i) {
    const it = i >= 0 ? st.nav[i] : { label: '', href: '/', menu: null };
    const label = h('input', { class: 'input input-sm', value: it.label, maxLength: 60, required: true });
    const href = h('input', { class: 'input input-sm cms-mono', value: it.href, maxLength: 500 });
    const keepMenu = it.menu && h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: true });
    const err = h('p', { class: 'cms-error', role: 'alert' });
    const d = Drawer({
      title: i >= 0 ? t('sales.cms.editLink') : t('sales.cms.addLink'),
      sub: t('sales.cms.linkSub'),
      body: h('div', { class: 'cms-form' },
        h('label', { class: 'field' }, h('span', {}, t('sales.cms.linkLabel')), label),
        h('label', { class: 'field' }, h('span', {}, t('sales.cms.linkHref')), href, h('small', { class: 'muted' }, t('sales.cms.linkHrefHint'))),
        keepMenu && h('label', { class: 'cms-check' }, keepMenu, h('span', {}, t('sales.cms.keepDropdown'))),
        err),
      actions: [
        i >= 0 && h('button', { class: 'btn btn-sm btn-ghost cms-danger', onclick: async () => { if (await uiConfirm(t('sales.cms.removeLinkAsk', { label: it.label }), { danger: true, ok: t('sales.cms.remove') })) { st.nav.splice(i, 1); d.close(); changed(); } } }, t('sales.cms.remove')),
        h('span', { class: 'cms-bar-sp' }),
        h('button', { class: 'btn btn-sm', onclick: () => d.close() }, t('sales.cms.cancel')),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
          if (!label.value.trim()) { err.textContent = t('sales.cms.needLabel'); label.focus(); return; }
          const next = { ...it, label: label.value.trim(), href: href.value.trim() || '#', menu: keepMenu && !keepMenu.checked ? null : it.menu };
          if (i >= 0) st.nav[i] = next; else st.nav.push(next);
          d.close(); changed();
        } }, t('sales.cms.done')),
      ].filter(Boolean),
    });
  }

  function editCta() {
    const label = h('input', { class: 'input input-sm', value: st.cta.label, maxLength: 40 });
    const href = h('input', { class: 'input input-sm cms-mono', value: st.cta.href, maxLength: 500 });
    const d = Drawer({
      title: t('sales.cms.editButton'), sub: t('sales.cms.buttonSub'),
      body: h('div', { class: 'cms-form' }, h('label', { class: 'field' }, h('span', {}, t('sales.cms.linkLabel')), label), h('label', { class: 'field' }, h('span', {}, t('sales.cms.linkHref')), href)),
      actions: [h('span', { class: 'cms-bar-sp' }), h('button', { class: 'btn btn-sm', onclick: () => d.close() }, t('sales.cms.cancel')),
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => { if (label.value.trim()) st.cta = { label: label.value.trim(), href: href.value.trim() || '/signup.html' }; d.close(); changed(); } }, t('sales.cms.done'))],
    });
  }

  /* ---------------------------------------------------------------- sections */
  function addSection() {
    const at = st.sel ? st.sections.findIndex((s) => s.key === st.sel) + 1 : st.sections.length;
    const words = TEMPLATE_WORDS[st.lang] ?? TEMPLATE_WORDS.en;
    const put = (s) => { st.sections.splice(at, 0, s); st.sel = s.key; d.close(); changed(); setTimeout(() => highlight(true), 400); editSection(s.key); };
    const card = (id, title, sub, onclick) => h('button', { type: 'button', class: 'cms-tpl', onclick },
      h('span', { class: `cms-tpl-art art-${id}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
      h('span', { class: 'cms-tpl-text' }, h('strong', {}, title), h('small', {}, sub)));
    const selected = st.sel && st.sections.find((s) => s.key === st.sel);
    const d = Drawer({
      title: t('sales.cms.addSection'),
      sub: selected ? t('sales.cms.addAfter', { title: sectionTitle(selected.html) || t('sales.cms.untitled') }) : t('sales.cms.addAtEnd'),
      wide: true,
      body: h('div', { class: 'cms-tpls' },
        SECTION_TEMPLATES.map((tpl) => card(tpl.id, t(`sales.cms.tpl.${tpl.id}`), t(`sales.cms.tpl.${tpl.id}Sub`), () => put(sectionFrom(tpl.id, words, idsIn(st.sections))))),
        selected && card('copy', t('sales.cms.tpl.copy'), t('sales.cms.tpl.copySub', { title: sectionTitle(selected.html) || t('sales.cms.untitled') }), () => put(duplicateSection(selected, idsIn(st.sections))))),
      actions: [h('span', { class: 'cms-bar-sp' }), h('button', { class: 'btn btn-sm', onclick: () => d.close() }, t('sales.cms.cancel'))],
    });
  }

  function editSection(key) {
    const i = st.sections.findIndex((s) => s.key === key);
    if (i < 0) return;
    const s = st.sections[i];
    st.sel = key; drawOutline(); highlight(true);
    const ground = sectionGround(s.html);
    RichEditor({
      title: sectionTitle(s.html) || t('sales.cms.untitled'),
      html: s.html, tag: 'section', shell: st.data.shell, ground: ground === 'hero' ? null : ground,
      onDone: (html) => { s.html = html; changed(); },
      onRemove: async (d) => { if (await uiConfirm(t('sales.cms.removeSectionAsk'), { danger: true, ok: t('sales.cms.remove') })) { st.sections.splice(st.sections.indexOf(s), 1); st.sel = null; d.close(); changed(); } },
      onDuplicate: (d, html) => { const copy = duplicateSection({ ...s, html }, idsIn(st.sections)); st.sections.splice(st.sections.indexOf(s) + 1, 0, copy); st.sel = copy.key; d.close(); changed(); },
    });
  }

  function editFooter() {
    RichEditor({ title: t('sales.cms.footer'), html: st.footer, tag: 'footer', shell: st.data.shell, ground: null, onDone: (html) => { st.footer = html; changed(); } });
  }

  drawBar();
  drawPreviewHead();
  load();
  return root;
}

/**
 * The visual editor for one section (or the footer), in a wide drawer: the section drawn with the
 * page's own styles in a frame, its words editable in place, and a toolbar for the formatting a sales
 * page needs: paragraph or heading, bold, italic, link, lists, clear. Pictures, mock screens and
 * icons stay as they are (edit them in the HTML view). The HTML view shows the same section as markup.
 */
function RichEditor({ title, html, tag, shell, ground, onDone, onRemove = null, onDuplicate = null }) {
  let mode = 'visual';
  let current = html;
  let curGround = ground;
  const frame = h('iframe', { class: 'cms-edit-frame', title: t('sales.cms.editorTitle') });
  const code = h('textarea', { class: 'textarea cms-code', spellcheck: 'false', 'aria-label': t('sales.cms.htmlView') });
  const holder = h('div', { class: 'cms-edit-holder' }, frame);
  const err = h('p', { class: 'cms-error', role: 'alert' });

  const doc = () => frame.contentDocument;
  const rootEl = () => doc()?.querySelector(`main > ${tag}, body > ${tag}`);
  const exec = (cmd, val = null) => { const d = doc(); if (!d || mode !== 'visual') return; d.execCommand(cmd, false, val); frame.contentWindow.focus(); sync(); };

  /** Read the section back from the frame, without the editor's own attributes. */
  function readBack() {
    if (mode === 'html') return code.value.trim();
    const el = rootEl();
    if (!el) return current;
    const copy = /** @type {Element} */ (el.cloneNode(true));
    copy.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
    copy.removeAttribute('contenteditable');
    copy.removeAttribute('spellcheck');
    return copy.outerHTML;
  }

  function draw() {
    // The page's head without its scripts (they would rewrite the markup we save), motion off, the section alone.
    // (the shell is the page file on this server, not anyone's input)
    const head = cleanHtml(/<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(shell)?.[1] ?? '', { keep: ['meta', 'link', 'style'] });
    const htmlAttrs = (/<html\b([^>]*)>/i.exec(shell)?.[1] ?? '').replace(/\sdata-motion(="[^"]*")?/, '');
    const css = `<style>
      html{scroll-behavior:auto} body{min-height:100vh}
      [contenteditable="true"]{outline:none}
      [contenteditable="true"] :is(h1,h2,h3,h4,p,li,a,span,blockquote,figcaption,dt,dd):hover{box-shadow:inset 0 -1px 0 rgb(208 98 27 / .45)}
      [contenteditable="false"]{opacity:.92;cursor:not-allowed}
      ::selection{background:rgb(208 98 27 / .25)}
    </style>`;
    frame.srcdoc = `<!doctype html><html${htmlAttrs} data-motion="off"><head>${head}${css}</head><body><main id="top">${tag === 'section' ? current : ''}</main>${tag === 'footer' ? current : ''}</body></html>`;
    frame.onload = () => {
      const el = rootEl();
      if (!el) return;
      el.setAttribute('contenteditable', 'true');
      el.setAttribute('spellcheck', 'true');
      // Mock screens, pictures, icons and effects aren't text: keep them whole.
      el.querySelectorAll('.ui, svg, img, picture, video, .stage, .hero__window, [data-fx], [data-ui], .frame, .shot-frame').forEach((n) => n.setAttribute('contenteditable', 'false'));
      const d = doc();
      d.execCommand('styleWithCSS', false, 'false');
      d.execCommand('defaultParagraphSeparator', false, 'p');
      d.addEventListener('selectionchange', sync);
      d.addEventListener('click', (e) => { if (/** @type {Element} */ (e.target).closest('a')) e.preventDefault(); });
      d.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); }
      });
    };
  }

  /* toolbar */
  const block = h('select', { class: 'select select-xs cms-block', 'aria-label': t('sales.cms.tb.block'), onchange: () => exec('formatBlock', `<${block.value}>`) },
    [['p', t('sales.cms.tb.paragraph')], ['h2', t('sales.cms.tb.h2')], ['h3', t('sales.cms.tb.h3')], ['h4', t('sales.cms.tb.h4')], ['blockquote', t('sales.cms.tb.quote')]].map(([v, l]) => h('option', { value: v }, l)));
  const tb = (label, content, onclick, state = null) => {
    const b = h('button', { type: 'button', class: 'cms-tb', title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick }, content);
    if (state) b.dataset.state = state;
    return b;
  };
  async function link() {
    const d = doc();
    const sel = d?.getSelection();
    if (!sel || sel.isCollapsed) { err.textContent = t('sales.cms.tb.selectFirst'); return; }
    const range = sel.getRangeAt(0).cloneRange();
    const was = /** @type {Element} */ (sel.anchorNode?.parentElement)?.closest('a')?.getAttribute('href') ?? '';
    const href = await uiPrompt(t('sales.cms.tb.linkTo'), was || '/', { title: t('sales.cms.tb.link'), help: t('sales.cms.linkHrefHint') });
    if (href == null) return;
    sel.removeAllRanges(); sel.addRange(range);
    if (/^\s*(javascript|vbscript|data):/i.test(href)) { err.textContent = t('sales.cms.tb.badLink'); return; }
    exec('createLink', href.trim());
  }
  const tools = h('div', { class: 'cms-toolbar', role: 'toolbar', 'aria-label': t('sales.cms.tb.label') },
    block,
    h('span', { class: 'cms-tb-sep' }),
    tb(t('sales.cms.tb.bold'), h('b', {}, 'B'), () => exec('bold'), 'bold'),
    tb(t('sales.cms.tb.italic'), h('i', {}, 'I'), () => exec('italic'), 'italic'),
    tb(t('sales.cms.tb.link'), icon('link', 15), () => link()),
    tb(t('sales.cms.tb.unlink'), icon('close', 13), () => exec('unlink')),
    h('span', { class: 'cms-tb-sep' }),
    tb(t('sales.cms.tb.bullets'), icon('listBullets', 15), () => exec('insertUnorderedList'), 'insertUnorderedList'),
    tb(t('sales.cms.tb.numbers'), icon('listNumbers', 15), () => exec('insertOrderedList'), 'insertOrderedList'),
    h('span', { class: 'cms-tb-sep' }),
    tb(t('sales.cms.tb.clear'), icon('eraser', 15), () => exec('removeFormat')),
    tb(t('sales.cms.tb.undo'), icon('undo', 15), () => exec('undo')),
    tb(t('sales.cms.tb.redo'), icon('redo', 15), () => exec('redo')));

  function sync() {
    const d = doc();
    if (!d || mode !== 'visual') return;
    err.textContent = '';
    tools.querySelectorAll('[data-state]').forEach((b) => { let on = false; try { on = d.queryCommandState(b.dataset.state); } catch { /* not supported */ } b.setAttribute('aria-pressed', String(on)); });
    let v = '';
    try { v = String(d.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, ''); } catch { /* not supported */ }
    if ([...block.options].some((o) => o.value === v)) block.value = v;
  }

  const groundSel = curGround && h('select', { class: 'select select-xs', 'aria-label': t('sales.cms.ground'), onchange: () => { current = withGround(readBack(), groundSel.value); curGround = groundSel.value; if (mode === 'html') code.value = current; else draw(); } },
    ['base', 'surface', 'inverse', 'brand'].map((g) => h('option', { value: g, selected: g === curGround }, t(`sales.cms.ground${g[0].toUpperCase()}${g.slice(1)}`))));

  const modeSeg = h('div', { class: 'segmented small', role: 'tablist' });
  const drawMode = () => modeSeg.replaceChildren(...[['visual', t('sales.cms.visual')], ['html', t('sales.cms.htmlView')]].map(([id, l]) =>
    h('button', { type: 'button', role: 'tab', class: id === mode ? 'on' : '', 'aria-selected': String(id === mode), onclick: () => setMode(id) }, l)));
  function setMode(next) {
    if (next === mode) return;
    current = readBack();
    mode = next;
    if (mode === 'html') { code.value = current; holder.replaceChildren(code); tools.classList.add('is-off'); }
    else { holder.replaceChildren(frame); tools.classList.remove('is-off'); draw(); }
    drawMode();
  }

  drawMode();
  draw();
  const d = Drawer({
    title, sub: t('sales.cms.editorSub'), wide: /** @type {any} */ ('xl'),
    body: h('div', { class: 'cms-editor' },
      h('div', { class: 'cms-editor-bar' }, tools, h('span', { class: 'cms-bar-sp' }), groundSel && h('label', { class: 'cms-inline' }, h('span', {}, t('sales.cms.ground')), groundSel), modeSeg),
      err, holder),
    actions: [
      onRemove && h('button', { class: 'btn btn-sm btn-ghost cms-danger', onclick: () => onRemove(d) }, icon('trash', 14), t('sales.cms.remove')),
      onDuplicate && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => onDuplicate(d, cleanHtml(readBack())) }, icon('copy', 14), t('sales.cms.duplicate')),
      h('span', { class: 'cms-bar-sp' }),
      h('button', { class: 'btn btn-sm', onclick: () => d.close() }, t('sales.cms.cancel')),
      h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
        const out = cleanHtml(readBack()).trim();
        if (!new RegExp(`^<${tag}\\b[\\s\\S]*</${tag}>$`, 'i').test(out)) { err.textContent = t('sales.cms.badHtml', { tag }); return; }
        onDone(out); d.close();
      } }, t('sales.cms.done')),
    ].filter(Boolean),
  });
  d.el.classList.add('cms-drawer');
}
