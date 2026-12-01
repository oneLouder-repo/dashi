/**
 * EoViz's ocean pages (alpha 0.5): Ocean data, the windows grid and the 3D
 * studio. main.js routes to them and hands over a small context:
 *
 *   ctx = { doc(), save(note), canEdit, page(current, ...children), download(name, text, type) }
 *
 * Data in reach is the org's own collections, plus what its network shares
 * (GET /api/network/shared?kind=eco), each kept with the org it came from.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { loadD3 } from '../ui/Sunburst.js';
import { isHosted } from '../platform/storage.js';
import { COLLECTION_KINDS, oceanParam, OCEAN_PARAMS, WOCE, detectOcean, spanOf } from './ocean.js';
import { FORMS, SEASONS, DEPTH_BANDS, bandOf, setsOf, yearsOf, titleOf, formsFor, blankWindow, vary, linkSlice, ordered, moveWindow, starters, draw, varsFor } from './windows.js';
import { layersOf, mount } from './studio.js';
import { locale, t } from '../i18n/index.js';

/* ---------------------------------------------------------------- data in reach */

let network = null; // [{ org, collections }]
let loading = null;
/** The network's shared ocean data, fetched once a page load. */
export function loadNetworkEco(onDone) {
  if (network || loading || !isHosted()) return;
  loading = fetch('/api/network/shared?kind=eco').then((r) => (r.ok ? r.json() : { orgs: [] })).then((out) => {
    network = (out.orgs ?? []).map(({ org, data }) => ({ org, collections: data?.collections ?? {} }));
    onDone?.();
  }).catch(() => { network = []; });
}

/** All collections in reach: the org's own, then the network's (each tagged with its org). */
export function inReach(doc) {
  const out = {};
  for (const c of Object.values(doc.collections ?? {})) out[c.id] = { ...c, org: null };
  for (const { org, collections } of network ?? []) for (const c of Object.values(collections)) if (!out[c.id]) out[c.id] = { ...c, org: org.name };
  return out;
}

const n = (count, word, _plural = null) => t(`eoviz.count.${word.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n: count });
const kindLabel = (id) => COLLECTION_KINDS.find((k) => k.id === id)?.label ?? id;

/* ---------------------------------------------------------------- ocean data */

/** Bring in an ocean file: returns true when it was one (GLODAP, exchange, float or mooring). */
export function takeOceanFile(ctx, name, text) {
  const f = detectOcean(text);
  if (!f) return false;
  const doc = ctx.doc();
  let made;
  try { made = f.read(text, name); } catch (err) { toast(t('eoviz.auto.oceanViews.thatFileCouldntBeRead', { label: f.label, message: err.message })); return true; }
  const partnerId = Object.values(doc.partners ?? {})[0]?.id ?? null;
  for (const c of made) {
    if (!c.rows.length) continue;
    const id = `col-${(c.meta?.expocode ?? c.meta?.wmo ?? c.name).toString().toLowerCase().replace(/[^\w]+/g, '-').slice(0, 40)}`;
    doc.collections[id] = { ...c, id, partnerId };
  }
  ctx.save(t('eoviz.auto.oceanViews.broughtIn', { name, x: n(made.length, 'collection'), label: f.label }));
  location.hash = '#ocean';
  return true;
}

export function OceanData(ctx) {
  const doc = ctx.doc();
  const all = inReach(doc);
  const list = Object.values(all);
  const flagsOf = (c) => { const tt = { 2: 0, 3: 0, 4: 0 }; for (const f of c.flags ?? []) for (const ch of f) if (tt[ch] != null) tt[ch]++; return tt; };
  const row = (c) => {
    const s = spanOf({ [c.id]: c });
    const f = flagsOf(c);
    return h('tr', {},
      h('td', {}, h('strong', {}, c.name), c.meta?.mock && h('span', { class: 'eo-share' }, t('eoviz.oceanViews.mock')), h('div', { class: 'eo-note' }, c.platform || kindLabel(c.kind))),
      h('td', {}, kindLabel(c.kind)),
      h('td', {}, c.org ?? t('eoviz.oceanViews.ours')),
      h('td', {}, c.cols.map((k) => oceanParam(k)?.short ?? k).join(', ')),
      h('td', {}, Number(c.rows.length).toLocaleString(locale())),
      h('td', {}, s.from === s.to ? s.from : `${s.from} → ${s.to}`),
      h('td', { title: t('eoviz.oceanViews.questionableBadKeptAndLeft', { value: f[3], value2: f[4] }) }, t('eoviz.oceanViews.flagged', { num: String(f[3] + f[4]) })),
      h('td', { class: 'eo-cite' }, c.cite?.text ? h('span', { title: c.cite.text }, c.cite.license || t('eoviz.oceanViews.cite')) : '–'));
  };
  const own = list.filter((c) => !c.org); const theirs = list.filter((c) => c.org);
  return ctx.page('ocean',
    h('div', { class: 'eo-intro eo-ocean-intro' }, h('h2', {}, icon('waves', 20), t('eoviz.main.oceanData')),
      h('p', {}, t('eoviz.oceanViews.cruisesFloatsAndMooringsIn'))),
    h('div', { class: 'eo-row' },
      h('a', { class: 'btn btn-sm btn-primary', href: '#windows' }, icon('tiles', 15), t('eoviz.oceanViews.openTheWindows')),
      h('a', { class: 'btn btn-sm', href: '#studio' }, icon('layers', 15), t('eoviz.oceanViews.the3dStudio')),
      ctx.canEdit && h('button', { class: 'btn btn-sm', onclick: () => ctx.pickFile() }, icon('upload', 15), t('eoviz.oceanViews.bringInGlodapExchangeFloat'))),
    h('section', { class: 'eo-panel' },
      h('header', { class: 'eo-panel-head' }, h('h3', {}, t('eoviz.oceanViews.ours')), h('span', { class: 'eo-note' }, n(own.length, 'collection'))),
      own.length ? table(own.map(row)) : h('p', { class: 'eo-note' }, t('eoviz.oceanViews.noneYetBringInA'))),
    h('section', { class: 'eo-panel' },
      h('header', { class: 'eo-panel-head' }, h('h3', {}, t('eoviz.oceanViews.fromTheNetwork')), h('span', { class: 'eo-note' }, isHosted() ? (network ? n(theirs.length, 'collection') : t('eoviz.auto.oceanViews.loading')) : t('eoviz.oceanViews.onTheHostedPlatform'))),
      h('p', { class: 'eo-note' }, t('eoviz.oceanViews.whatLinkedOrganisationsShareWith')),
      theirs.length ? table(theirs.map(row)) : h('p', { class: 'eo-note' }, network ? t('eoviz.oceanViews.nothingSharedYet') : '')),
    h('section', { class: 'eo-panel' }, h('h3', {}, t('eoviz.oceanViews.formatsEovizReadsForThe')),
      h('dl', { class: 'eo-ref' }, [
        [t('eoviz.auto.oceanViews.glodapMergedProduct'), 'CSV with G2… columns; -9999 is missing; flags 0 (calculated), 2 (good), 9 (none). Cite the version (CC BY 4.0).'],
        [t('eoviz.auto.oceanViews.woceCchdoExchange'), t('eoviz.auto.oceanViews.bottleLineCommentsNamesThen')],
        [t('eoviz.auto.oceanViews.profilingFloats'), t('eoviz.auto.oceanViews.argoStyleCsvPlatformNumber')],
        [t('eoviz.auto.oceanViews.moorings'), t('eoviz.auto.oceanViews.mooringLatLonLinesThen')],
        [t('eoviz.auto.oceanViews.workedOut'), 'σθ (EOS-80 at the surface; use TEOS-10 for papers) and AOU (Garcia and Gordon 1992), from values that pass the flags.'],
      ].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))));
}
const table = (rows) => h('div', { class: 'eo-table-wrap' }, h('table', { class: 'eo-table' },
  h('thead', {}, h('tr', {}, [t('eoviz.auto.oceanViews.collection'), t('eoviz.auto.oceanViews.kind'), t('eoviz.auto.oceanViews.org'), t('eoviz.auto.oceanViews.variables'), t('eoviz.auto.oceanViews.rows'), t('eoviz.auto.oceanViews.when'), t('eoviz.auto.main.flags'), t('eoviz.auto.oceanViews.licence')].map((tt) => h('th', {}, tt)))),
  h('tbody', {}, rows)));

/* ---------------------------------------------------------------- the windows grid */

const chip = (label, control) => h('label', { class: 'eo-chip' }, h('span', {}, label), control);
const sel = (name, value, opts, onchange) => h('select', { class: 'eo-chip-select', name, onchange: (e) => onchange(e.target.value) },
  opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
const sliceKey = (s) => (s?.kind === 'year' ? `y:${s.year}` : s?.kind === 'season' ? `s:${s.season}` : s?.kind === 'range' ? `r:${s.from}:${s.to}` : 'all');
const sliceOf = (key) => {
  if (key.startsWith('y:')) return { kind: 'year', year: Number(key.slice(2)) };
  if (key.startsWith('s:')) return { kind: 'season', season: key.slice(2) };
  if (key.startsWith('r:')) { const [, from, to] = key.split(':'); return { kind: 'range', from: Number(from), to: Number(to) }; }
  return { kind: 'all' };
};

let windowsDraft = null; // edits by someone who can't save, kept for the visit
export function Windows(ctx) {
  const doc = ctx.doc();
  const all = inReach(doc);
  const sets = setsOf(all);
  const windows = () => windowsDraft ?? doc.windows ?? {};
  const put = (next, note) => {
    if (ctx.canEdit) { doc.windows = next; ctx.save(note); } else { windowsDraft = next; ctx.rerender(); }
  };
  const change = (w, patch) => {
    let next = { ...windows(), [w.id]: { ...w, ...patch } };
    if (patch.slice) next = linkSlice(next, w.id);
    put(next);
  };
  const list = ordered(windows());
  const grid = h('div', { class: 'eo-windows' });
  const add = (w) => put({ ...windows(), [w.id]: { ...w, order: list.length } }, 'Window added');

  loadD3().then((d3) => {
    grid.replaceChildren(...list.map((w) => WindowCard(d3, w)));
    if (!list.length) grid.append(h('p', { class: 'eo-note' }, t('eoviz.oceanViews.noWindowsYetStartFrom')));
  }).catch(() => grid.replaceChildren(h('p', { class: 'eo-note' }, t('eoviz.main.theChartLibraryCouldNot'))));

  function WindowCard(d3, w) {
    const set = sets.find((s) => s.key === w.set);
    const years = set ? yearsOf(all, set.ids) : [];
    const vars = set ? varsFor(set, all) : OCEAN_PARAMS.map((p) => p.id);
    let drawn;
    try { drawn = set ? draw(d3, w, set, all) : null; } catch (err) { drawn = { svg: h('p', { class: 'eo-note' }, t('eoviz.oceanViews.couldntDraw', { message: err.message })), n: 0 }; }
    const legend = drawn?.legend;
    const slices = [['all', t('eoviz.auto.oceanViews.allYears')], ...years.map((y) => [`y:${y}`, String(y)]), ...SEASONS.map((s) => [`s:${s.id}`, s.label]),
      ...(years.length > 2 ? [[`r:${years[0]}:${years[Math.floor(years.length / 2)]}`, `${years[0]}–${years[Math.floor(years.length / 2)]}`], [`r:${years[Math.floor(years.length / 2) + 1]}:${years.at(-1)}`, `${years[Math.floor(years.length / 2) + 1]}–${years.at(-1)}`]] : [])];
    const btn = (label, ic, onclick, opts = {}) => h('button', { class: `btn btn-xs ${opts.on ? 'btn-active' : 'btn-ghost'}`, title: opts.title ?? label, 'aria-pressed': opts.on != null ? String(!!opts.on) : null, onclick }, icon(ic, 13), opts.text === false ? null : label);
    return h('article', { class: `eo-window${w.size === 2 ? ' wide' : ''}${w.studio ? ' in-studio' : ''}${w.link ? ' linked' : ''}` },
      h('header', { class: 'eo-window-head' },
        h('strong', {}, titleOf(w, set)),
        h('label', { class: 'eo-studio-toggle', title: t('eoviz.oceanViews.showThisWindowInThe') }, h('input', { type: 'checkbox', class: 'toggle toggle-xs', name: `studio-${w.id}`, checked: !!w.studio, onchange: (e) => change(w, { studio: e.target.checked }) }), t('eoviz.oceanViews.studio'))),
      h('div', { class: 'eo-chips' },
        chip(t('eoviz.auto.oceanViews.data'), sel(`set-${w.id}`, w.set, sets.map((s) => [s.key, `${s.label}${s.org ? ` · ${s.org}` : ''}`]), (v) => { const s = sets.find((x) => x.key === v); change(w, { set: v, form: formsFor(s.kind).some((f) => f.id === w.form) ? w.form : formsFor(s.kind)[0].id }); })),
        chip(t('eoviz.auto.oceanViews.query'), h('span', { class: 'eo-chip-group' },
          sel(`var-${w.id}`, w.var, vars.map((k) => [k, oceanParam(k)?.short ?? k]), (v) => change(w, { var: v })),
          w.form === 'scatter' && sel(`y-${w.id}`, w.y ?? '', vars.filter((k) => k !== w.var).map((k) => [k, t('eoviz.auto.oceanViews.against', { x: oceanParam(k)?.short ?? k })]), (v) => change(w, { y: v })),
          sel(`band-${w.id}`, bandOf(w.depth).id, DEPTH_BANDS.map((b) => [b.id, b.label]), (v) => change(w, { depth: DEPTH_BANDS.find((b) => b.id === v).range })),
          sel(`keep-${w.id}`, w.keep ?? 'good', [['good', t('eoviz.auto.oceanViews.goodFlags')], ['all', t('eoviz.auto.oceanViews.allFlags')]], (v) => change(w, { keep: v })))),
        chip(t('eoviz.auto.main.time'), sel(`slice-${w.id}`, sliceKey(w.slice), slices, (v) => change(w, { slice: sliceOf(v) }))),
        chip(t('eoviz.auto.oceanViews.form'), sel(`form-${w.id}`, w.form, (set ? formsFor(set.kind) : FORMS).map((f) => [f.id, f.label]), (v) => change(w, { form: v })))),
      h('div', { class: 'eo-window-chart' }, drawn?.svg ?? h('p', { class: 'eo-note' }, t('eoviz.oceanViews.thisWindowsDataIsntIn'))),
      h('footer', { class: 'eo-window-foot' },
        h('span', { class: 'eo-note eo-legend' }, legendOf(legend), drawn ? ` · ${n(drawn.n, 'row')}` : ''),
        h('span', { class: 'eo-window-actions' },
          btn(t('eoviz.auto.oceanViews.varyTime'), 'clock', () => add(vary(w, 'time', set, all)), { title: t('eoviz.oceanViews.aCopyOneYearOn') }),
          btn(t('eoviz.auto.oceanViews.varyQuery'), 'sliders', () => add(vary(w, 'query', set, all)), { title: t('eoviz.oceanViews.aCopyTheNextVariable') }),
          btn(t('eoviz.auto.oceanViews.varyForm'), 'chart', () => add(vary(w, 'form', set, all)), { title: t('eoviz.oceanViews.aCopyTheNextForm') }),
          btn(t('eoviz.auto.oceanViews.link'), 'link', () => change(w, { link: !w.link }), { on: w.link, title: t('eoviz.oceanViews.linkedWindowsShareTheirTime'), text: false }),
          btn(t('eoviz.auto.oceanViews.size'), w.size === 2 ? 'arrowsIn' : 'fit', () => change(w, { size: w.size === 2 ? 1 : 2 }), { title: w.size === 2 ? t('eoviz.oceanViews.makeItSmall') : t('eoviz.oceanViews.makeItWide'), text: false }),
          btn(t('eoviz.auto.oceanViews.left'), 'chevronLeft', () => put(moveWindow(windows(), w.id, -1)), { title: t('eoviz.oceanViews.moveLeft'), text: false }),
          btn(t('eoviz.auto.oceanViews.right'), 'chevronRight', () => put(moveWindow(windows(), w.id, 1)), { title: t('eoviz.oceanViews.moveRight'), text: false }),
          btn(t('eoviz.auto.oceanViews.remove'), 'trash', () => { const next = { ...windows() }; delete next[w.id]; put(next, 'Window removed'); }, { title: t('eoviz.oceanViews.removeThisWindow'), text: false }))));
  }

  const gallery = starters(sets, all);
  return ctx.page('windows',
    h('div', { class: 'eo-intro eo-ocean-intro' }, h('h2', {}, icon('tiles', 20), t('eoviz.main.windows')),
      h('p', {}, t('eoviz.oceanViews.smallViewsOfTheData')),
      !ctx.canEdit && h('p', { class: 'eo-note' }, t('eoviz.oceanViews.youCanArrangeWindowsFor'))),
    h('div', { class: 'eo-row' },
      sets.length ? h('label', { class: 'eo-note' }, t('eoviz.oceanViews.addAWindowOn'), sel('add-set', '', [['', t('eoviz.auto.oceanViews.chooseData')], ...sets.map((s) => [s.key, `${s.label}${s.org ? ` · ${s.org}` : ''}`])], (v) => { if (v) add(blankWindow(sets.find((s) => s.key === v))); })) : h('p', { class: 'eo-note' }, t('eoviz.oceanViews.noOceanDataInReach')),
      h('a', { class: 'btn btn-sm btn-primary', href: '#studio' }, icon('layers', 15), t('eoviz.oceanViews.the3dStudio2', { n: list.filter((w) => w.studio).length }))),
    grid,
    gallery.length > 0 && h('details', { class: 'eo-panel eo-gallery', open: !list.length },
      h('summary', {}, h('strong', {}, t('eoviz.oceanViews.starterGallery')), h('span', { class: 'eo-note' }, ` ${t('eoviz.oceanViews.toBeginFrom', { num: n(gallery.length, 'window') })}`)),
      h('ul', {}, gallery.map((g) => h('li', {}, h('div', {}, h('strong', {}, g.about), h('p', { class: 'eo-note' }, titleOf(g.window, sets.find((s) => s.key === g.window.set)))),
        h('button', { class: 'btn btn-xs', onclick: () => add(g.window) }, icon('plus', 13), t('eoviz.oceanViews.add')))))));
}

function legendOf(legend) {
  if (!legend) return '';
  if (legend.note) return legend.note;
  if (legend.years?.length) return t('eoviz.auto.oceanViews.colourYear', { x: legend.years[0], at: legend.years.at(-1) });
  if (legend.names) return `${n(legend.names.length, 'line')}`;
  if (legend.var) { const p = oceanParam(legend.var); const [a, b] = legend.scale.domain(); const f = (v) => (Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(2)); return `${p?.short ?? legend.var} ${f(a)}–${f(b)}${p?.unit ? ` ${p.unit}` : ''}`; }
  return '';
}

/* ---------------------------------------------------------------- the 3D studio */

let studio = null;
const studioState = { stretch: 1, hidden: new Set() };
export function Studio(ctx) {
  const doc = ctx.doc();
  const all = inReach(doc);
  const sets = setsOf(all);
  const wins = ordered(windowsDraft ?? doc.windows ?? {});
  const on = wins.filter((w) => w.studio);
  const layers = layersOf(wins, all, titleOf);
  const holder = h('div', { class: 'eo-studio-canvas' }, h('p', { class: 'eo-note eo-studio-wait' }, on.length ? t('eoviz.oceanViews.startingTheStudio') : t('eoviz.oceanViews.switchOnAWindowsStudio')));
  studio?.dispose(); studio = null;
  const paint = () => studio?.update(layers, { stretch: studioState.stretch, visible: new Set(layers.map((l) => l.id).filter((id) => !studioState.hidden.has(id.replace(/-curtain$/, '')))) });
  if (layers.length) {
    Promise.all([loadD3(), Promise.resolve()]).then(async ([d3]) => {
      try {
        holder.replaceChildren();
        studio = await mount(holder, { d3 });
        paint();
      } catch (err) { holder.replaceChildren(h('p', { class: 'eo-note' }, t('eoviz.oceanViews.the3dStudioCouldntStart', { message: err.message }))); }
    });
  }
  const KIND = { cloud: t('eoviz.auto.oceanViews.bottleCloud'), curtain: 'curtain', ribbons: t('eoviz.auto.oceanViews.floatRibbons'), helix: t('eoviz.auto.oceanViews.mooringHelix') };
  return ctx.page('studio',
    h('div', { class: 'eo-intro eo-ocean-intro' }, h('h2', {}, icon('layers', 20), t('eoviz.main.n3dStudio')),
      h('p', {}, t('eoviz.oceanViews.theWindowsYouSwitchedOn'))),
    h('div', { class: 'eo-studio' },
      holder,
      h('aside', { class: 'eo-panel eo-studio-side' },
        h('h3', {}, t('eoviz.oceanViews.inTheStudio')),
        on.length ? h('ul', { class: 'eo-studio-list' }, on.map((w) => {
          const set = sets.find((s) => s.key === w.set);
          const kinds = layers.filter((l) => l.id === w.id || l.id === `${w.id}-curtain`).map((l) => KIND[l.kind]);
          return h('li', {}, h('label', { class: 'eo-check' },
            h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', name: `show-${w.id}`, checked: !studioState.hidden.has(w.id), onchange: (e) => { if (e.target.checked) studioState.hidden.delete(w.id); else studioState.hidden.add(w.id); paint(); } }),
            h('span', {}, h('strong', {}, titleOf(w, set)), h('span', { class: 'eo-note' }, ` ${kinds.join(' and ') || t('eoviz.auto.oceanViews.nothingInReach')}`))));
        })) : h('p', { class: 'eo-note' }, t('eoviz.oceanViews.noneYetOnWindowsSwitch')),
        h('label', { class: 'eo-note eo-stretch' }, t('eoviz.oceanViews.depthStretch'),
          h('input', { type: 'range', class: 'range range-xs', name: 'stretch', min: 0.2, max: 3, step: 0.1, value: studioState.stretch, oninput: (e) => { studioState.stretch = Number(e.target.value); paint(); } })),
        h('div', { class: 'eo-row' },
          h('button', { class: 'btn btn-xs', onclick: () => studio?.reset() }, icon('refresh', 13), t('eoviz.oceanViews.resetTheView')),
          h('button', { class: 'btn btn-xs', onclick: () => { const url = studio?.snapshot(); if (url) { const a = h('a', { href: url, download: 'eoviz-studio.png' }); document.body.append(a); a.click(); a.remove(); } } }, icon('download', 13), t('eoviz.oceanViews.saveAPicture'))),
        h('a', { class: 'btn btn-xs btn-ghost', href: '#windows' }, icon('tiles', 13), t('eoviz.oceanViews.backToTheWindows')),
        h('p', { class: 'eo-note' }, t('eoviz.oceanViews.coloursFollowEachWindowsVariable')))));
}
/** Stop the studio when leaving its page. */
export const leaveStudio = () => { studio?.dispose(); studio = null; };
export const OCEAN_WOCE = WOCE;
