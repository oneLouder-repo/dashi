import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { autosaveDoc, loadDoc } from '../platform/storage.js';
import { Drawer } from '../ui/drawer.js';
import { uiConfirm, uiAlert, uiPrompt } from '../ui/dialog.js';
import { readImage } from '../ui/images.js';
import { setCrumbs } from '../ui/crumbs.js';
import { reach } from '../plugins.js';
import { standIn } from '../ui/standIn.js';
import { migrateResources, blankResources, toolboxSlug, itemsOf, sourcesOf, itemFromSource, sectionsOf, newVersion, RESOURCE_TYPES, typeById, SOURCE_KINDS, TAXONOMY, LICENCES, ONE_PAGER, SECTION_VIEWS, ACCENTS, levelLabel, PACK_NETWORKS, migratePack, packPost, packFromPost } from '../platform/resources.js';
import { textFor as socialText } from '../platform/social.js';
import { ToolboxDesigner } from './resourcesLook.js';
import { WHEEL } from '../ui/wheel.js';
import { TypeChip } from '../site/resources.js';
import { t } from '../i18n/index.js';

/**
 * Web → Resources (before beta): the org's themed toolboxes and the cards in them.
 *
 *   #res           every toolbox, with what is live
 *   #res/<id>      one toolbox: its cards, how they're arranged (together, in sections, as a thread);
 *                  Settings, the one-pager, Sections, Add resources and each card open in a drawer
 *   #res/<id>/look the toolbox's look and feel, with a live preview (src/sites/resourcesLook.js)
 *
 * A card points to something in its own plugin (see platform/resources.js). The picker lists only
 * plugins this person can use, and says why something can't be public yet.
 * A social pack (stage 3) lives here instead: ready-made posts for each network, made blank or from a
 * Social post (when this person can read Social), edited in its own drawer.
 */
export function resourcesAdmin({ org, docs, pagesDoc, placeDoc, today, siteUrl, rerender }) {
  const store = new Store(migrateResources(loadDoc('resources') ?? blankResources()), applyCollectionOp);
  autosaveDoc('resources', store, 250);
  const doc = () => store.doc;
  let drawer = null;
  let lyceum = null;
  const loadLyceum = async () => {
    if (lyceum) return lyceum;
    try {
      const res = await fetch('/api/lyceum/mine', { headers: { accept: 'application/json' } });
      lyceum = res.ok ? (await res.json()).carts ?? [] : [];
    } catch { lyceum = []; }
    return lyceum;
  };
  const open = (opts) => { drawer?.close(); drawer = Drawer({ ...opts, onClose: () => { drawer = null; } }); return drawer; };
  const sitesFor = (vis) => Object.values(org.sites).filter((s) => (vis === 'board' ? s.visibility === 'private' : s.visibility !== 'private'));
  const stateOf = (tb) => {
    const site = org.sites[tb.siteId];
    if (tb.status !== 'published') return ['draft', t('web.main.draft')];
    if (!site) return ['draft', t('web.resources.noSiteYet')];
    return ['live', tb.visibility === 'board' ? t('web.resources.liveOnMembers', { name: site.name }) : t('web.resources.liveOn', { name: site.name })];
  };
  const sourceDocs = () => ({ org, pages: pagesDoc(), dashboards: docs.dashboards, podcasts: docs.podcasts, plandocs: docs.plandocs, library: docs.library, place: placeDoc(), lyceum: lyceum ?? [] });

  /** A new toolbox, on `siteId` if given (a members portal makes it a board toolbox), then its settings. */
  function newToolbox(siteId = null) {
    const title = Object.keys(doc().toolboxes).length ? t('web.resources.newToolbox') : t('web.resources.ourFreeResources');
    const site = (siteId && org.sites[siteId]) || sitesFor('public')[0];
    const visibility = site?.visibility === 'private' ? 'board' : 'public';
    const raw = {
      title, slug: toolboxSlug(doc(), title), summary: '', siteId: site?.id ?? null, visibility, status: 'draft', cover: null, featured: false,
      order: Object.keys(doc().toolboxes).length, terms: { topics: [], audiences: [] }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    // Filled out as a saved one would be (sections, manifest, look...): the toolbox page reads them at once.
    const { id: _tmp, ...full } = migrateResources({ ...blankResources(), toolboxes: { tmp: raw } }).toolboxes.tmp;
    const op = store.apply(col.add('toolboxes', full));
    location.hash = `res/${op.id}`;
    setTimeout(() => settings(doc().toolboxes[op.id]), 0);
  }

  /** #res: every toolbox. */
  function Overview() {
    setCrumbs([]);
    const boxes = Object.values(doc().toolboxes).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    return h('div', { class: 'cms' },
      h('header', { class: 'cms-head wr-head' },
        h('div', {}, h('h2', {}, t('web.main.resources')), h('p', { class: 'muted' }, t('web.resources.whatYouGiveAwayAs'))),
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => newToolbox() }, icon('plus', 15), t('web.resources.newToolbox'))),
      boxes.length ? h('div', { class: 'wr-boxes' }, boxes.map((tb) => {
        const [cls, label] = stateOf(tb);
        const n = itemsOf(doc(), tb.id).length;
        return h('a', { class: 'wr-box', href: `#res/${tb.id}` },
          h('span', { class: 'wr-state' }, h('span', { class: `status-dot ${cls}` }), label),
          h('strong', {}, tb.visibility === 'board' ? [icon('lock', 13), ' ', tb.title] : tb.title),
          tb.summary && h('small', {}, tb.summary),
          h('small', {}, t('web.count.resources', { n })));
      }))
        : h('div', { class: 'empty-state' }, h('p', {}, t('web.resources.noToolboxesYetStartOne')),
          h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => newToolbox() }, icon('plus', 15), t('web.resources.startAToolbox'))));
  }

  /** #res/<id>: one toolbox and its cards. */
  function ToolboxPage(tb) {
    setCrumbs([{ label: tb.title }]);
    if (!commonsState && tb.commons) loadCommons().then(() => { if (location.hash === `#res/${tb.id}`) rerender(); });
    const items = itemsOf(doc(), tb.id);
    const [cls, label] = stateOf(tb);
    const site = org.sites[tb.siteId];
    const ARR = [['all', t('web.resources.allTogether')], ['sections', t('web.resources.inSections')], ['thread', t('web.resources.asAThreadStepBy')]];
    const tiles = (list) => h('div', { class: 'wr-items' }, list.map((r) => ItemTile(r, tb)));
    const body = !items.length
      ? h('div', { class: 'empty-state' }, h('p', {}, t('web.resources.nothingInThisToolboxYet')), h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => picker(tb) }, icon('plus', 15), t('web.resources.addResources')))
      : tb.arrange === 'sections'
        ? h('div', {}, sectionsOf(tb, items).map((sec) => h('section', { class: 'wr-sec' },
          h('p', { class: 'wr-group' }, sec.accent != null && h('i', { class: 'wr-dot', style: `background:${ACCENTS[sec.accent]}` }), sec.title || t('web.resources.cards'), h('span', { class: 'muted' }, ` · ${sec.items.length} · ${SECTION_VIEWS.find((v) => v.id === sec.view)?.label ?? ''}`)),
          sec.items.length ? tiles(sec.items) : h('p', { class: 'muted small' }, t('web.resources.noCardsHereYetOpen')))))
        : tb.arrange === 'thread' ? h('ol', { class: 'wr-thread' }, items.map((r, i) => h('li', {}, h('span', { class: 'wr-step' }, String(i + 1)), ItemTile(r, tb)))) : tiles(items);
    return h('div', { class: 'cms' },
      h('header', { class: 'cms-head wr-head' },
        h('div', {},
          h('h2', {}, tb.visibility === 'board' ? [icon('lock', 16), ' ', tb.title] : tb.title),
          h('p', { class: 'muted' }, tb.summary || t('web.resources.noSummaryYetOpenSettings')),
          h('span', { class: 'wr-state' }, h('span', { class: `status-dot ${cls}` }), label, ` · ${t('web.resources.stateLine', { resources: t('web.count.resources', { n: items.length }), published: items.filter((r) => r.status === 'published').length, version: tb.manifest.version })}`,
            tb.commons && tb.visibility === 'public' && (hiddenNote(tb) ? h('span', { class: 'wr-commons-chip hidden', title: hiddenNote(tb).reason }, icon('eyeOff', 12), t('web.resources.hiddenFromTheCommons')) : h('span', { class: 'wr-commons-chip' }, icon('globe', 12), t('web.resources.inTheDashiCommons'))))),
        h('div', { class: 'flex gap-2 flex-wrap' },
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => picker(tb) }, icon('plus', 15), t('web.resources.addResources')),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => settings(tb) }, icon('settings', 15), t('web.main.settings')),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => onePager(tb) }, icon('fileText', 15), t('web.resources.onePager')),
          h('a', { class: 'btn btn-sm', href: `#res/${tb.id}/look` }, icon('palette', 15), t('web.main.lookAndFeel')),
          tb.status === 'published'
            ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => save(tb, { status: 'draft' }) }, t('web.resources.unpublish'))
            : h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: !site, title: site ? null : t('web.resources.chooseASiteInSettings'), onclick: () => save(tb, { status: 'published' }) }, t('web.main.publish')),
          site && h('a', { class: 'btn btn-sm btn-ghost', href: siteUrl(site.id, { view: 'resources', toolbox: tb.slug }), target: '_blank', rel: 'noopener' }, icon('globe', 14), t('web.main.viewOnSite')))),
      h('div', { class: 'wr-arrange' },
        h('span', { class: 'lk-label' }, t('web.resources.arrange')),
        h('div', { class: 'wr-seg', role: 'radiogroup', 'aria-label': t('web.resources.howTheCardsAreArranged') }, ARR.map(([id, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(tb.arrange === id), class: tb.arrange === id ? 'on' : '', onclick: () => save(tb, { arrange: id }) }, l))),
        tb.arrange === 'sections' && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => sectionsDrawer(tb) }, icon('rows', 13), t('web.resources.sections2', { n: tb.sections.length })),
        tb.arrange === 'thread' && h('span', { class: 'muted small' }, t('web.resources.visitorsFollowTheCardsIn')),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: t('web.resources.tellPeopleWhoDownloadedThe'), onclick: () => bump(tb) }, icon('tag', 13), t('web.resources.newVersionNow', { version: tb.manifest.version }))),
      body);
  }

  async function bump(tb) {
    const note = await uiPrompt(t('web.resources.whatChangedInALine'), '', { title: t('web.resources.versionOf', { n: tb.manifest.versions.length ? tb.manifest.version + 1 : tb.manifest.version, title: tb.title }), ok: t('web.resources.makeTheNewVersion'), placeholder: t('web.resources.eGTwoNewCourses') });
    if (note == null) return;
    save(tb, newVersion(doc().toolboxes[tb.id], note, itemsOf(doc(), tb.id, { published: true }).length));
  }

  /** The one-pager's four parts, in a drawer. */
  function onePager(tb) {
    const cur = () => doc().toolboxes[tb.id];
    const site = org.sites[tb.siteId];
    const d = open({ title: t('web.resources.onePager'), sub: tb.title, lead: h('span', { class: 'tc-lead', style: 'background:#2c4fa3' }, icon('fileText', 18)),
      body: h('div', { class: 'grid gap-3' },
        h('p', { class: 'muted small' }, t('web.resources.aShortOverviewAtThe')),
        ONE_PAGER.map((f) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, f.label),
          h('textarea', { class: 'textarea textarea-sm w-full', name: `op-${f.id}`, rows: 3, maxlength: 500, onchange: (e) => { touch(cur(), { onePager: { ...cur().onePager, [f.id]: e.target.value.trim() } }); rerender(); } }, cur().onePager[f.id]))),
        site && h('a', { class: 'btn btn-sm justify-self-start', href: siteUrl(site.id, { view: 'resources', toolbox: tb.slug, sheet: '1' }), target: '_blank', rel: 'noopener' }, icon('filePdf', 14), t('web.resources.openTheSheetToPrint'))),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
  }

  /** A toolbox's sections: their names, short intros, views and accents, in order. */
  function sectionsDrawer(tb) {
    const cur = () => doc().toolboxes[tb.id];
    const put = (sections) => { touch(cur(), { sections }); rerender(); draw(); };
    const draw = () => {
      const secs = cur().sections;
      const edit = (i, patch) => put(secs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
      d.setBody(h('div', { class: 'grid gap-3' },
        h('p', { class: 'muted small' }, t('web.resources.sectionsSitSideBySide')),
        secs.map((sec, i) => h('div', { class: 'wr-pick wr-sec-edit' },
          h('div', { class: 'grid gap-2' },
            h('input', { class: 'input input-sm w-full', name: `sec-title-${i}`, 'aria-label': t('web.resources.sectionName'), value: sec.title, onchange: (e) => edit(i, { title: e.target.value.trim() || t('web.resources.section') }) }),
            h('input', { class: 'input input-sm w-full', name: `sec-intro-${i}`, 'aria-label': t('web.resources.aLineAboutTheSection'), placeholder: t('web.resources.aLineAboutItOptional'), value: sec.intro, onchange: (e) => edit(i, { intro: e.target.value.trim() }) }),
            h('div', { class: 'flex gap-2 flex-wrap' },
              h('select', { class: 'select select-xs', name: `sec-view-${i}`, 'aria-label': t('web.resources.howItShows'), onchange: (e) => edit(i, { view: e.target.value }) }, options(SECTION_VIEWS, sec.view)),
              h('select', { class: 'select select-xs', name: `sec-accent-${i}`, 'aria-label': t('web.resources.itsAccent'), onchange: (e) => edit(i, { accent: e.target.value === '' ? null : Number(e.target.value) }) },
                options([{ id: '', label: t('web.resources.noAccent') }, ...WHEEL.map((w, k) => ({ id: String(k), label: w.label }))], sec.accent == null ? '' : String(sec.accent))))),
          h('div', { class: 'flex flex-col gap-1' },
            h('button', { type: 'button', class: 'btn btn-xs btn-ghost', 'aria-label': t('web.resources.moveUp'), disabled: i === 0, onclick: () => { const n = [...secs]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; put(n); } }, icon('chevronUp', 12)),
            h('button', { type: 'button', class: 'btn btn-xs btn-ghost', 'aria-label': t('web.resources.moveDown'), disabled: i === secs.length - 1, onclick: () => { const n = [...secs]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; put(n); } }, icon('chevronDown', 12)),
            h('button', { type: 'button', class: 'btn btn-xs btn-ghost', 'aria-label': t('web.resources.removeTheSection'), onclick: async () => {
              if (!(await uiConfirm(t('web.resources.removeTheSectionItsCards', { title: sec.title })))) return;
              store.apply(col.batch(itemsOf(doc(), tb.id).filter((r) => r.sectionId === sec.id).map((r) => col.update('items', r.id, { sectionId: null }))));
              put(secs.filter((x) => x.id !== sec.id));
            } }, icon('trash', 12))))),
        h('button', { type: 'button', class: 'btn btn-sm justify-self-start', onclick: () => put([...secs, { id: `sec_${Math.random().toString(36).slice(2, 8)}`, title: t('web.resources.section2', { num: String(secs.length + 1) }), intro: '', view: 'grid', accent: null }]) }, icon('plus', 13), t('web.resources.addASection'))));
    };
    const d = open({ title: t('web.resources.sections'), sub: tb.title, lead: h('span', { class: 'tc-lead', style: 'background:#3e8fa6' }, icon('rows', 18)), body: h('div'),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
    draw();
  }

  function ItemTile(r, tb) {
    const tt = typeById[r.type];
    return h('button', { type: 'button', class: 'wr-item', onclick: () => itemDrawer(r, tb) },
      h('span', { class: 'rs-cover', style: r.cover ? null : `--rs-tone:${tt.tone}` }, h('img', { src: r.cover || standIn(r.id, tt.tone), alt: '' })),
      h('span', { class: 'wr-item-text' },
        TypeChip(r.type),
        h('strong', {}, r.title),
        h('small', {}, [r.status === 'published' ? t('web.main.published') : t('web.main.draft'), r.featured ? t('web.resources.featured') : '', SOURCE_KINDS[r.ref.kind]?.label].filter(Boolean).join(' · '))));
  }

  const touch = (tb, patch) => store.apply(col.update('toolboxes', tb.id, { ...patch, updatedAt: new Date().toISOString() }));
  function save(tb, patch) { touch(tb, patch); rerender(); }

  /** What the platform admin said about our toolboxes in the Commons (hidden, and why). Loaded once a visit. */
  let commonsState = null;
  const loadCommons = async () => {
    if (commonsState) return commonsState;
    try {
      const res = await fetch('/api/commons/mine', { headers: { accept: 'application/json' } });
      commonsState = res.ok ? await res.json() : { hidden: {} };
    } catch { commonsState = { hidden: {} }; }
    return commonsState;
  };
  const hiddenNote = (tb) => commonsState?.hidden?.[tb.id] ?? null;

  /** "Share in the Dashi Commons": off by default, public toolboxes only. */
  function CommonsTick(cur) {
    const hid = hiddenNote(cur);
    return h('div', { class: 'wr-commons' },
      h('label', { class: 'label cursor-pointer justify-start gap-2' },
        h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', name: 'tb-commons', checked: cur.commons, onchange: (e) => { touch(cur, { commons: e.target.checked }); rerender(); } }),
        t('web.resources.shareInTheDashiCommons')),
      h('p', { class: 'muted small wr-commons-help' }, t('web.resources.theCommonsIsOneShelf')),
      hid && h('p', { class: 'wr-hidden', role: 'note' }, icon('eyeOff', 14), h('span', {}, h('strong', {}, t('web.resources.hiddenFromTheCommonsBy')), t('web.resources.why', { reason: hid.reason }), t('web.resources.itStillShowsOnYour'))));
  }

  /** A toolbox's settings, in a drawer. */
  function settings(tb) {
    const draw = () => {
      const cur = doc().toolboxes[tb.id];
      if (!cur) return;
      const field = (legend, el, hint) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, legend), el, hint && h('span', { class: 'label muted small' }, hint));
      const sites = sitesFor(cur.visibility);
      d.setBody(h('div', { class: 'grid gap-3' },
        field(t('web.resources.name'), h('input', { class: 'input input-sm w-full', name: 'tb-title', value: cur.title, onchange: (e) => { const title = e.target.value.trim() || t('web.resources.toolbox'); touch(cur, { title, slug: toolboxSlug(doc(), title, cur.id) }); rerender(); } })),
        field(t('web.resources.whoItsForInA'), h('textarea', { class: 'textarea textarea-sm w-full', name: 'tb-summary', rows: 3, onchange: (e) => { touch(cur, { summary: e.target.value.trim() }); rerender(); } }, cur.summary)),
        field(t('web.main.whoCanSeeIt'), h('select', { class: 'select select-sm w-full', name: 'tb-vis', onchange: (e) => {
          const visibility = e.target.value;
          touch(cur, { visibility, siteId: sitesFor(visibility)[0]?.id ?? null }); rerender(); draw();
        } }, options([{ id: 'public', label: t('web.resources.everyoneAPublicSite') }, { id: 'board', label: t('web.resources.boardOnlyAMembersPortal') }], cur.visibility)),
        cur.visibility === 'board' ? t('web.resources.showsOnlyOnAMembers') : t('web.resources.showsOnAPublicSite')),
        sites.length ? field(t('web.main.onWhichSite'), h('select', { class: 'select select-sm w-full', name: 'tb-site', onchange: (e) => { touch(cur, { siteId: e.target.value }); rerender(); } }, options(sites.map((s) => ({ id: s.id, label: s.name })), cur.siteId)))
          : h('p', { class: 'muted small' }, cur.visibility === 'board' ? t('web.resources.thereIsNoMembersPortal') : t('web.resources.thereIsNoPublicSite')),
        h('label', { class: 'label cursor-pointer justify-start gap-2' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: cur.featured, onchange: (e) => { touch(cur, { featured: e.target.checked }); rerender(); } }), t('web.resources.featureItFirstWhenA')),
        cur.visibility === 'public' && CommonsTick(cur),
        h('div', { class: 'cover-row' },
          h('label', { class: 'btn btn-sm' }, icon('media', 14), cur.cover ? t('web.resources.changeCover') : t('web.main.addACoverImage'),
            h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => { try { touch(cur, { cover: await readImage(e.target.files[0], 1200) }); rerender(); draw(); } catch (err) { uiAlert(err.message); } } })),
          cur.cover && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { touch(cur, { cover: null }); rerender(); draw(); } }, t('web.main.removeCover'))),
        field(t('web.resources.yourOwnTopicsBesideDashis'), h('input', { class: 'input input-sm w-full', name: 'tb-topics', placeholder: t('web.resources.commaBetweenEachEG'), value: cur.terms.topics.join(', '),
          onchange: (e) => { touch(cur, { terms: { ...cur.terms, topics: splitTerms(e.target.value) } }); } })),
        field(t('web.resources.yourOwnAudiences'), h('input', { class: 'input input-sm w-full', name: 'tb-aud', placeholder: t('web.resources.eGFishingFamiliesClub'), value: cur.terms.audiences.join(', '),
          onchange: (e) => { touch(cur, { terms: { ...cur.terms, audiences: splitTerms(e.target.value) } }); } })),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-error justify-self-start', onclick: async () => {
          if (!(await uiConfirm(t('web.resources.deleteAndItsCardsWhat', { title: cur.title, n: itemsOf(doc(), cur.id).length })))) return;
          const packs = itemsOf(doc(), cur.id).filter((r) => r.ref.kind === 'pack' && doc().packs[r.ref.id]).map((r) => r.ref.id);
          store.apply(col.batch([...itemsOf(doc(), cur.id).map((r) => col.remove('items', r.id)), ...[...new Set(packs)].map((id) => col.remove('packs', id)), col.remove('toolboxes', cur.id)]));
          d.close(); location.hash = 'res';
        } }, icon('trash', 14), t('web.resources.deleteThisToolbox'))));
    };
    const d = open({ title: t('web.resources.toolboxSettings'), sub: tb.title, lead: h('span', { class: 'tc-lead', style: 'background:#4da65c' }, icon('package', 18)), body: h('div'),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
    draw();
  }

  /** Add resources: everything this person's plugins hold, grouped by kind, and a link of your own. */
  async function picker(tb) {
    const d = open({ title: t('web.resources.addResources'), sub: tb.title, wide: true, lead: h('span', { class: 'tc-lead', style: 'background:#4da65c' }, icon('plus', 18)), body: h('p', { class: 'muted' }, t('web.resources.gatheringWhatYouCanShare')),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
    await loadLyceum();
    let q = '';
    const board = tb.visibility === 'board';
    const draw = () => {
      const added = new Set(itemsOf(doc(), tb.id).map((r) => `${r.ref.kind}:${r.ref.id ?? r.ref.url}`));
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const all = sourcesOf(sourceDocs(), today, { board })
        .filter((s) => !SOURCE_KINDS[s.kind].plugin || reach(SOURCE_KINDS[s.kind].plugin))
        .filter((s) => words.every((w) => `${s.title} ${s.summary}`.toLowerCase().includes(w)));
      const groups = Object.keys(SOURCE_KINDS).map((k) => /** @type {[string, typeof all]} */ ([k, all.filter((s) => s.kind === k)])).filter(([, l]) => l.length);
      list.replaceChildren(...groups.flatMap(([k, l]) => [
        h('p', { class: 'wr-group' }, `${SOURCE_KINDS[k].label}s`),
        ...l.map((s) => {
          const ok = s.public || board;
          const isIn = added.has(s.key);
          return h('div', { class: `wr-pick${ok ? '' : ' off'}` },
            h('div', {}, h('strong', {}, s.title), h('small', {}, ok ? (s.summary ? String(s.summary).slice(0, 120) : SOURCE_KINDS[k].label) : s.why)),
            isIn ? h('span', { class: 'muted small' }, icon('check', 13), t('web.resources.added'))
              : h('button', { type: 'button', class: 'btn btn-xs', disabled: !ok, title: ok ? null : s.why, onclick: () => { add(tb, s); draw(); } }, icon('plus', 12), t('web.main.add')));
        }),
      ]));
      if (!groups.length) list.replaceChildren(h('p', { class: 'muted' }, q ? t('web.resources.nothingMatchesThat') : t('web.resources.nothingToAddYetFrom')));
    };
    const list = h('div', { class: 'wr-picker-list' });
    const linkTitle = h('input', { class: 'input input-sm w-full', name: 'link-title', placeholder: t('web.resources.whatItIsEG') });
    const linkUrl = h('input', { class: 'input input-sm w-full', name: 'link-url', type: 'url', placeholder: 'https://…' });
    d.setBody(h('div', {},
      h('label', { class: 'rs-search' }, icon('search', 16), h('input', { type: 'search', class: 'input rs-search-input', name: 'pick-q', 'aria-label': t('web.resources.searchWhatYouCanAdd'), placeholder: t('web.resources.searchWhatYouCanAdd'), oninput: (e) => { q = e.target.value; draw(); } })),
      h('p', { class: 'muted small' }, board ? t('web.resources.aBoardOnlyToolboxCan') : t('web.resources.onlyThingsThatArePublic')),
      list,
      !board && PackStarter(tb),
      h('p', { class: 'wr-group' }, t('web.resources.aLinkOfYourOwn')),
      h('div', { class: 'grid gap-2' }, linkTitle, linkUrl,
        h('button', { type: 'button', class: 'btn btn-sm justify-self-start', onclick: () => {
          const url = linkUrl.value.trim();
          if (!/^https:\/\/[^\s]+\.[^\s]+/.test(url)) { uiAlert(t('web.resources.aLinkNeedsAFull')); return; }
          add(tb, { kind: 'link', ref: { kind: 'link', url }, title: linkTitle.value.trim() || new URL(url).hostname, summary: '', public: true });
          linkTitle.value = ''; linkUrl.value = '';
          draw();
        } }, icon('link', 13), t('web.resources.addTheLink')))));
    draw();
  }

  /** The picker's "Social pack" part: start one blank, or from a post in Social. */
  function PackStarter(tb) {
    const social = reach('social') ? loadDoc('social') : null;
    const posts = Object.values(social?.posts ?? {}).filter((p) => p.text).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))).slice(0, 40);
    const pick = h('select', { class: 'select select-sm', name: 'pack-from', 'aria-label': t('web.resources.aSocialPostToStart') },
      options([{ id: '', label: t('web.resources.startFromASocialPost') }, ...posts.map((p) => ({ id: p.id, label: (p.title || p.text).slice(0, 70) }))], ''));
    return h('div', { class: 'grid gap-2' },
      h('p', { class: 'wr-group' }, t('web.resources.aSocialPack')),
      h('p', { class: 'muted small' }, t('web.resources.readyMadePostsForBluesky')),
      h('div', { class: 'flex gap-2 flex-wrap' },
        posts.length > 0 && pick,
        posts.length > 0 && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => {
          const post = social.posts[pick.value];
          if (!post) { uiAlert(t('web.resources.pickAPostFirst')); return; }
          newPack(tb, packFromPost(post, social.settings ?? {}, socialText));
        } }, icon('share', 13), t('web.resources.makeThePack')),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => newPack(tb, migratePack({ title: t('web.resources.newSocialPack') })) }, icon('plus', 13), posts.length ? t('web.resources.startABlankOne') : t('web.resources.makeASocialPack'))));
  }

  function newPack(tb, pack) {
    const at = new Date().toISOString();
    const op = store.apply(col.add('packs', { ...pack, id: undefined, createdAt: at, updatedAt: at }));
    const src = { kind: 'pack', ref: { kind: 'pack', id: op.id }, title: pack.title, summary: pack.intro, cover: pack.cover, public: true };
    const item = store.apply(col.add('items', { ...itemFromSource(src, tb.id, { order: itemsOf(doc(), tb.id).length }), status: 'draft' }));
    touch(tb, {});
    rerender();
    packDrawer(item.id, tb);
  }

  /** A pack's posts, one box per network with its count, and the picture, its words and the link. */
  function packDrawer(itemId, tb) {
    const item = () => doc().items[itemId];
    const pk = () => doc().packs[item()?.ref.id];
    const put = (patch) => { store.apply(col.update('packs', pk().id, { ...patch, updatedAt: new Date().toISOString() })); touch(tb, {}); rerender(); };
    const draw = () => {
      const p = pk();
      if (!p) return;
      const field = (legend, el, hint) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, legend), el, hint && h('span', { class: 'label muted small' }, hint));
      const counter = (n) => {
        const out = h('span', { class: 'rs-pack-count' });
        const show = (text) => { const x = packPost({ ...pk(), posts: { ...pk().posts, [n.id]: text } }, n.id); out.textContent = `${x.count} / ${x.limit}${x.over ? t('web.resources.tooLong', { n: x.over }) : ''}`; out.classList.toggle('over', x.over > 0); };
        show(p.posts[n.id]);
        return [out, show];
      };
      d.setBody(h('div', { class: 'grid gap-3' },
        h('p', { class: 'muted small' }, t('web.resources.visitorsCopyTheseOrOpen')),
        field(t('web.resources.packNameTheCardsTitle'), h('input', { class: 'input input-sm w-full', name: 'pk-title', value: p.title, onchange: (e) => { const title = e.target.value.trim() || t('web.resources.socialPack'); put({ title }); store.apply(col.update('items', itemId, { title })); rerender(); } })),
        field(t('web.resources.aLineAboutIt'), h('textarea', { class: 'textarea textarea-sm w-full', name: 'pk-intro', rows: 2, maxlength: 600, onchange: (e) => put({ intro: e.target.value.trim() }) }, p.intro)),
        field(t('web.resources.theLinkThePostsShare'), h('input', { class: 'input input-sm w-full', name: 'pk-link', type: 'url', placeholder: 'https://…', value: p.link, onchange: (e) => {
          const v = e.target.value.trim();
          if (v && !/^https:\/\//.test(v)) { uiAlert(t('web.resources.theLinkNeedsAFull')); e.target.value = p.link; return; }
          put({ link: v }); draw();
        } }), t('web.resources.itGoesAtTheEnd')),
        field(t('web.resources.hashtags'), h('input', { class: 'input input-sm w-full', name: 'pk-tags', placeholder: t('web.resources.eGKestrelbayCoastalcare'), value: p.hashtags.join(', '), onchange: (e) => { put(migratePack({ ...pk(), hashtags: e.target.value.split(/[,\s]+/) })); draw(); } })),
        h('div', { class: 'cover-row' },
          h('label', { class: 'btn btn-sm' }, icon('media', 14), p.cover ? t('web.resources.changeThePicture') : t('web.resources.addAPictureToPost'),
            h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only', onchange: async (e) => {
              try {
                const cover = await readImage(e.target.files[0], 1200);
                const alt = await uiPrompt(t('web.resources.describeThePictureForPeople'), pk().coverAlt, { title: t('web.resources.wordsForThePicture'), ok: t('web.resources.save'), placeholder: t('web.resources.eGVolunteersPlantingDune') });
                if (alt == null) return;
                put({ cover, coverAlt: alt.trim() }); store.apply(col.update('items', itemId, { cover })); rerender(); draw();
              } catch (err) { uiAlert(err.message); }
            } })),
          p.cover && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { put({ cover: null, coverAlt: '' }); draw(); } }, t('web.resources.removeThePicture'))),
        p.cover && field(t('web.resources.wordsForThePicture'), h('input', { class: 'input input-sm w-full', name: 'pk-alt', required: true, value: p.coverAlt, onchange: (e) => put({ coverAlt: e.target.value.trim() }) }),
          p.coverAlt ? null : t('web.resources.neededSayWhatThePicture')),
        PACK_NETWORKS.map((n) => {
          const [count, show] = counter(n);
          return h('div', { class: 'rs-pack-card wr-pack-net', style: `--bar:${n.colour}` },
            h('header', {}, h('strong', {}, n.label), count),
            h('textarea', { class: 'textarea textarea-sm w-full', name: `pk-${n.id}`, rows: n.limit > 500 ? 5 : 3, 'aria-label': t('web.resources.thePost', { label: n.label }),
              oninput: (e) => show(e.target.value), onchange: (e) => put({ posts: { ...pk().posts, [n.id]: e.target.value } }) }, p.posts[n.id]));
        })));
    };
    const d = open({ title: t('web.resources.socialPack'), sub: item()?.title ?? '', wide: true, lead: h('span', { class: 'tc-lead', style: `background:${typeById.social.tone}` }, icon('share', 18)), body: h('div'),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
    draw();
  }

  function add(tb, src) {
    store.apply(col.add('items', itemFromSource(src, tb.id, { order: itemsOf(doc(), tb.id).length })));
    touch(tb, {});
    rerender();
  }

  /** One card, in a drawer: how it shows, what it's about, whether it's out. */
  function itemDrawer(r, tb) {
    const draw = () => {
      const cur = doc().items[r.id];
      if (!cur) return;
      const set = (patch, redraw = false) => { store.apply(col.update('items', cur.id, patch)); touch(tb, {}); rerender(); if (redraw) draw(); };
      const field = (legend, el) => h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, legend), el);
      const tick = (k, terms) => h('div', { class: 'wr-terms', role: 'group', 'aria-label': k === 'topics' ? t('web.resources.topics') : t('web.resources.audiences') }, terms.map((x) => h('label', {},
        h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: cur[k].includes(x), onchange: (e) => set({ [k]: e.target.checked ? [...cur[k], x] : cur[k].filter((y) => y !== x) }) }), x)));
      const box = doc().toolboxes[tb.id];
      const siblings = itemsOf(doc(), tb.id);
      const at = siblings.findIndex((x) => x.id === cur.id);
      const move = (dir) => {
        const other = siblings[at + dir];
        if (!other) return;
        store.apply(col.batch(siblings.map((x, i) => col.update('items', x.id, { order: i === at ? at + dir : i === at + dir ? at : i }))));
        rerender(); draw();
      };
      d.setBody(h('div', { class: 'grid gap-3' },
        cur.ref.kind === 'pack'
          ? h('div', { class: 'flex gap-2 items-center flex-wrap' }, h('p', { class: 'muted small' }, t('web.resources.aSocialPackItsPosts')), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => packDrawer(cur.id, tb) }, icon('pencil', 13), t('web.resources.editThePosts')))
          : h('p', { class: 'muted small' }, t('web.resources.pointsTo', { what: `${SOURCE_KINDS[cur.ref.kind]?.label ?? t('web.resources.aLink')}${cur.ref.url ? ` (${cur.ref.url})` : ''}` })),
        field(t('web.main.title'), h('input', { class: 'input input-sm w-full', name: 'res-title', value: cur.title, onchange: (e) => set({ title: e.target.value.trim() || t('web.main.untitled') }) })),
        field(t('web.resources.summaryTwoOrThreeLines'), h('textarea', { class: 'textarea textarea-sm w-full', name: 'res-summary', rows: 3, maxlength: 280, onchange: (e) => set({ summary: e.target.value.trim() }) }, cur.summary)),
        h('div', { class: 'grid grid-cols-2 gap-3' },
          field(t('web.main.type'), h('select', { class: 'select select-sm w-full', name: 'res-type', onchange: (e) => set({ type: e.target.value }) }, options(RESOURCE_TYPES.map((tt) => ({ id: tt.id, label: tt.label })), cur.type))),
          field(t('web.resources.level'), h('select', { class: 'select select-sm w-full', name: 'res-level', onchange: (e) => set({ level: e.target.value }) }, options([{ id: '', label: t('web.resources.notSet') }, ...TAXONOMY.levels], cur.level))),
          field(t('web.resources.licence'), h('select', { class: 'select select-sm w-full', name: 'res-licence', onchange: (e) => set({ licence: e.target.value }) }, options(LICENCES.map((x) => ({ id: x, label: x })), cur.licence))),
          field(t('web.main.status'), h('select', { class: 'select select-sm w-full', name: 'res-status', onchange: (e) => set({ status: e.target.value }) }, options([{ id: 'published', label: t('web.main.published') }, { id: 'draft', label: t('web.main.draft') }], cur.status)))),
        box.arrange === 'sections' && field(t('web.resources.section'), h('select', { class: 'select select-sm w-full', name: 'res-section', onchange: (e) => set({ sectionId: e.target.value || null }) },
          options([{ id: '', label: t('web.resources.noneShowsUnderMore') }, ...box.sections.map((x) => ({ id: x.id, label: x.title }))], cur.sectionId ?? ''))),
        h('div', {}, h('span', { class: 'fieldset-legend' }, t('web.resources.topics')), tick('topics', [...new Set([...TAXONOMY.topics, ...box.terms.topics, ...cur.topics])])),
        h('div', {}, h('span', { class: 'fieldset-legend' }, t('web.resources.for')), tick('audiences', [...new Set([...TAXONOMY.audiences, ...box.terms.audiences, ...cur.audiences])])),
        h('label', { class: 'label cursor-pointer justify-start gap-2' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: cur.featured, onchange: (e) => set({ featured: e.target.checked }) }), t('web.resources.featureItAtTheTop')),
        h('div', { class: 'cover-row' },
          h('label', { class: 'btn btn-sm' }, icon('media', 14), cur.cover ? t('web.resources.changeCover') : t('web.main.addACoverImage'),
            h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => { try { set({ cover: await readImage(e.target.files[0], 1200) }, true); } catch (err) { uiAlert(err.message); } } })),
          cur.cover && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => set({ cover: null }, true) }, t('web.main.removeCover'))),
        h('div', { class: 'flex gap-2 flex-wrap' },
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: at <= 0, onclick: () => move(-1) }, icon('chevronLeft', 13), t('web.resources.earlier')),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: at >= siblings.length - 1, onclick: () => move(1) }, t('web.resources.later'), icon('chevronRight', 13)),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-error', onclick: async () => {
            const pack = cur.ref.kind === 'pack' && !Object.values(doc().items).some((x) => x.id !== cur.id && x.ref.kind === 'pack' && x.ref.id === cur.ref.id) ? cur.ref.id : null;
            if (!(await uiConfirm(pack ? t('web.resources.deleteTheSocialPackIts', { title: cur.title }) : t('web.resources.takeOutOfThisToolbox', { title: cur.title })))) return;
            store.apply(col.batch([col.remove('items', cur.id), ...(pack && doc().packs[pack] ? [col.remove('packs', pack)] : [])])); d.close(); rerender();
          } }, icon('trash', 13), t('web.resources.takeItOut'))),
        h('p', { class: 'muted small' }, levelLabel(cur.level) ? t('web.resources.showsAs', { label: typeById[cur.type].label, levelLabel: levelLabel(cur.level) }) : t('web.resources.showsAs2', { label: typeById[cur.type].label }))));
    };
    const d = open({ title: r.title, sub: t('web.resources.aCardInThisToolbox'), lead: h('span', { class: 'tc-lead', style: `background:${typeById[r.type].tone}` }, icon(typeById[r.type].icon, 18)), body: h('div'),
      actions: [h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => d.close() }, t('web.resources.done'))] });
    draw();
  }

  return {
    store,
    newToolbox,
    count: () => Object.keys(doc().toolboxes).length,
    live: () => Object.values(doc().toolboxes).filter((tt) => tt.status === 'published').length,
    /** The page for a route, or null when the route isn't one of ours. */
    page(route) {
      if (route === 'res') return Overview();
      const m = /^res\/([^/]+)(\/look)?$/.exec(route);
      if (!m) return null;
      const tb = doc().toolboxes[m[1]];
      if (!tb) return Overview();
      return m[2] ? ToolboxDesigner({ tb, doc, org, siteUrl, touch }) : ToolboxPage(tb);
    },
  };
}

const splitTerms = (s) => [...new Set(String(s).split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 24);
