import { h, options } from './dom.js';
import { icon } from './icons.js';
import { uid } from '../core/ops.js';
import { ASSET_KINDS, assetKey } from '../platform/assets.js';
import { NODE_TYPES } from '../platform/strategy.js';
import { typeOf } from '../platform/library.js';
import { linkTo } from '../plugins.js';
import { t } from '../i18n/index.js';

/**
 * A pop-up for adding assets to a task or workplan. One picker per asset
 * kind; each calls pick(asset). The dialog stays open so several things
 * can be added, and items already added show as added.
 *
 *   openAssetChooser({ docs: { maps, mapContents, org, strategy, library }, node, current: () => assets, onPick })
 *
 * To add a kind, add a picker to PICKERS with the same id as in ASSET_KINDS,
 * and a line about it to ABOUT.
 */
const ABOUT = {
  map: t('tools.auto.assetChooser.aWholeEcosystemMapLive'),
  actor: t('tools.auto.assetChooser.actorsAndAgentsFromYour'),
  staff: t('tools.auto.assetChooser.peopleOnYourStaffWho'),
  person: t('tools.auto.assetChooser.someoneOutsideYourStaffA'),
  plan: t('tools.auto.assetChooser.anotherPartOfYourStrategy'),
  document: t('tools.auto.assetChooser.aFileFromYourLibrary'),
  link: t('tools.auto.assetChooser.aWebPageToolOr'),
  literature: t('tools.auto.assetChooser.researchReportsAndEvaluationsThat'),
  media: t('tools.auto.assetChooser.aVideoPhotoRecordingOr'),
};

export function openAssetChooser({ docs, node, current, onPick, kind = 'actor' }) {
  const dialog = h('dialog', { class: 'chooser', 'aria-labelledby': 'chooser-title' });
  const pane = h('div', { class: 'chooser-pane' });
  const kinds = h('div', { class: 'chooser-kinds', role: 'tablist', 'aria-orientation': 'vertical' });
  const status = h('span', { class: 'chooser-status', role: 'status' });
  const used = () => new Set(current().map(assetKey));
  const pick = (asset) => {
    onPick({ id: uid('as'), ...asset });
    status.textContent = t('tools.auto.assetChooser.added', { label: asset.label });
    show(kind);
  };

  function show(k) {
    kind = k;
    const counts = {};
    for (const a of current()) counts[a.kind] = (counts[a.kind] ?? 0) + 1;
    kinds.replaceChildren(...ASSET_KINDS.map((x) =>
      h('button', { role: 'tab', class: x.id === kind ? 'on' : '', 'aria-selected': String(x.id === kind), onclick: () => { status.textContent = ''; show(x.id); } },
        icon(x.icon, 18), h('span', {}, x.label), counts[x.id] ? h('span', { class: 'chooser-count', title: t('tools.auto.assetChooser.added2', { x: counts[x.id] }) }, counts[x.id]) : null)));
    const focused = pane.contains(document.activeElement) ? document.activeElement.name : null;
    const k0 = ASSET_KINDS.find((x) => x.id === kind);
    pane.replaceChildren(
      h('div', { class: 'chooser-intro' }, h('h3', {}, k0.label), h('p', {}, ABOUT[kind] ?? '')),
      ...[PICKERS[kind]({ docs, node, used: used(), pick })].flat(Infinity).filter(Boolean));
    (focused && pane.querySelector(`[name="${focused}"]`) || pane.querySelector('input, select, button'))?.focus();
  }

  const typeLabel = NODE_TYPES[node.type]?.label?.toLowerCase() ?? 'item';
  dialog.append(
    h('div', { class: 'chooser-head' },
      h('div', { class: 'chooser-title' },
        h('h2', { id: 'chooser-title' }, t('tools.auto.assetChooser.addAssets')),
        h('span', { title: node.title }, t('tools.auto.assetChooser.toThe', { typeLabel, title: node.title }))),
      h('button', { class: 'icon-button', 'aria-label': t('tools.auto.assetChooser.close'), onclick: () => dialog.close() }, '×')),
    h('div', { class: 'chooser-body' }, kinds, pane),
    h('div', { class: 'chooser-foot' }, status, h('button', { class: 'btn btn-sm btn-primary', onclick: () => dialog.close() }, t('tools.auto.assetChooser.done'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  show(kind);
  return dialog;
}

/** A searchable list of things to pick, in optional groups. */
function pickList({ items, used, pick, placeholder, name, empty = t('tools.auto.assetChooser.nothingMatches') }) {
  const search = h('input', { type: 'search', class: 'input input-sm chooser-search', name, placeholder, 'aria-label': placeholder });
  const list = h('ul', { class: 'pick-list' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    let group = null;
    const rows = [];
    for (const it of items) {
      if (q && !`${it.label} ${it.sub ?? ''}`.toLowerCase().includes(q)) continue;
      if (it.group && it.group !== group) rows.push(h('li', { class: 'pick-group' }, (group = it.group)));
      const added = used.has(assetKey(it.asset));
      rows.push(h('li', {}, h('button', { class: 'pick-row', disabled: added, 'aria-label': `${added ? t('tools.auto.assetChooser.added3') : t('tools.auto.assetChooser.add')}: ${it.label}`, onclick: () => pick(it.asset) },
        h('span', { class: 'pick-text' }, h('span', { class: 'pick-label' }, it.label), it.sub && h('small', {}, it.sub)),
        added ? h('span', { class: 'pick-added' }, t('tools.assetChooser.added')) : h('span', { class: 'pick-add' }, icon('plus', 14), t('tools.auto.assetChooser.add')))));
    }
    list.replaceChildren(...(rows.length ? rows : [h('li', { class: 'pick-empty' }, items.length ? t('tools.auto.assetChooser.nothingMatches') : empty)]));
  };
  search.addEventListener('input', draw);
  draw();
  return items.length > 6 ? [search, list] : [list];
}

/**
 * A small form. `fields` are [name, label, attrs]; attrs.options makes a
 * select, attrs.wide spans both columns.
 */
function form(fields, submit, button = t('tools.auto.assetChooser.add')) {
  const inputs = Object.fromEntries(fields.map(([name, , attrs = {}]) => {
    const { options: opts, wide, ...rest } = attrs;
    return [name, opts
      ? h('select', { name, class: 'select select-sm' }, options(opts))
      : h('input', { name, class: 'input input-sm', ...rest })];
  }));
  return h('form', { class: 'chooser-form', onsubmit: (e) => {
    e.preventDefault();
    const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
    if (submit(values) !== false) { e.target.reset(); e.target.querySelector('input')?.focus(); }
  } },
    fields.map(([name, label, attrs = {}]) => h('label', { class: `chooser-field${attrs.wide ? ' wide' : ''}` }, h('span', {}, label, attrs.required && h('em', { 'aria-hidden': 'true' }, ' *')), inputs[name])),
    h('div', { class: 'chooser-actions' }, h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, icon('plus', 14), button)));
}

const section = (title, ...children) => h('section', { class: 'chooser-section' }, h('h4', {}, title), ...children);

/** Library items for document or literature assets. */
function libraryItems(docs, kind) {
  const items = Object.values(docs.library?.items ?? {});
  const SCHOLARLY = ['article-journal', 'book', 'chapter', 'paper-conference', 'thesis', 'article-magazine', 'article-newspaper'];
  const fits = kind === 'literature'
    ? (it) => ['ref', 'link'].includes(it.kind) || (it.kind === 'file' && (SCHOLARLY.includes(it.meta.type) || it.meta.DOI))
    : (it) => ['file', 'doc', 'gdoc'].includes(it.kind);
  return items
    .filter(fits)
    .sort((a, b) => String(a.meta.title).localeCompare(String(b.meta.title)))
    .map((it) => {
      const who = it.meta.creators?.[0];
      const year = String(it.meta.issued ?? '').slice(0, 4);
      const kindLabel = kind === 'literature' ? typeOf(it.meta.type).label : { file: (it.file?.name.split('.').pop() ?? 'file').toUpperCase(), doc: t('tools.auto.assetChooser.dashiDoc'), gdoc: t('tools.auto.assetChooser.googleFile') }[it.kind];
      return {
        label: it.meta.title || t('tools.auto.assetChooser.untitled'),
        sub: [kindLabel, who && (who.literal ?? who.family) + (it.meta.creators.length > 1 ? ` ${t('tools.auto.assetChooser.etAl')}` : ''), year].filter(Boolean).join(' · '),
        asset: { kind, libraryId: it.id, label: it.meta.title || t('tools.auto.assetChooser.untitled'), year: year || undefined },
      };
    });
}

const PICKERS = {
  map: ({ docs, used, pick }) => {
    const live = Object.values(docs.maps?.maps ?? {}).sort((a, b) => a.title.localeCompare(b.title)).map((entry) => ({
      group: 'Maps in Ecosystem',
      label: entry.title,
      sub: t('tools.auto.assetChooser.actors', { length: Object.keys(docs.mapContents?.[entry.id]?.actors ?? {}).length, x: entry.description ? ` · ${entry.description}` : '' }),
      asset: { kind: 'map', ref: entry.id, label: entry.title },
    }));
    const files = Object.values(docs.library?.items ?? {}).filter((it) => it.kind === 'file' && /\.dashi-map\.json$/i.test(it.file?.name ?? '')).map((it) => ({
      group: 'Map files in the library',
      label: it.meta.title || it.file.name,
      sub: it.file.name,
      asset: { kind: 'map', libraryId: it.id, label: it.meta.title || it.file.name },
    }));
    const items = [...live, ...files];
    if (!items.length) return h('p', { class: 'pick-empty' }, `${t('tools.auto.assetChooser.noEcosystemMapsYet')} `, h('a', { href: linkTo('mapper') }, t('tools.auto.assetChooser.openTheMapper')), '.');
    return pickList({ name: 'q-map', used, pick, placeholder: t('tools.auto.assetChooser.searchMaps'), items });
  },

  actor: ({ docs, used, pick }) => {
    // Every map's actors, grouped by map.
    const items = Object.values(docs.maps?.maps ?? {}).flatMap((entry) =>
      Object.values(docs.mapContents?.[entry.id]?.actors ?? {}).sort((a, b) => a.label.localeCompare(b.label)).map((a) => ({
        group: entry.title,
        label: a.label,
        sub: `${a.kind === 'agent' ? t('tools.auto.assetChooser.agent') : t('tools.auto.assetChooser.actor')} · ${a.category.replace(/-/g, ' ')}`,
        asset: { kind: 'actor', mapId: entry.id, ref: a.id, label: a.label },
      })));
    if (!items.length) return h('p', { class: 'pick-empty' }, `${t('tools.auto.assetChooser.yourEcosystemMapsHaveNo')} `, h('a', { href: linkTo('mapper') }, t('tools.auto.assetChooser.openTheMapper')), '.');
    return pickList({ name: 'q-actor', used, pick, placeholder: t('tools.auto.assetChooser.searchYourMaps'), items });
  },

  staff: ({ docs, node, used, pick }) => {
    const on = new Set([...(node.assigneeIds ?? []), ...(node.staffIds ?? [])]);
    const staff = Object.values(docs.org.staff).sort((a, b) => (on.has(b.id) - on.has(a.id)) || a.name.localeCompare(b.name));
    return pickList({ name: 'q-staff', used, pick, placeholder: t('tools.auto.assetChooser.searchStaff'),
      items: staff.map((s) => ({
        group: on.has(s.id) ? 'Already on this work' : 'Everyone else',
        label: s.name, sub: s.title,
        asset: { kind: 'staff', ref: s.id, label: s.name },
      })) });
  },

  person: ({ docs, used, pick }) => {
    // People outside the org already named somewhere in the strategy, so they can be reused.
    const known = new Map();
    for (const n of Object.values(docs.strategy.nodes)) for (const a of n.assets ?? []) if (a.kind === 'person') known.set(assetKey(a), a);
    return [
      form([['label', t('tools.auto.assetChooser.name'), { required: true }], ['detail', t('tools.auto.assetChooser.roleOrOrganisation')]], ({ label, detail }) => (label ? pick({ kind: 'person', label, detail: detail || undefined }) : false)),
      known.size > 0 && section(t('tools.auto.assetChooser.peopleAlreadyNamedInYour'),
        pickList({ name: 'q-person', used, pick, placeholder: t('tools.auto.assetChooser.searchPeople'),
          items: [...known.values()].map((a) => ({ label: a.label, sub: a.detail, asset: { kind: 'person', label: a.label, detail: a.detail } })) })),
    ];
  },

  plan: ({ docs, node, used, pick }) =>
    pickList({ name: 'q-plan', used, pick, placeholder: t('tools.auto.assetChooser.searchTheStrategy'),
      items: Object.values(docs.strategy.nodes)
        .filter((n) => n.id !== node.id)
        .map((n) => ({ group: NODE_TYPES[n.type].label + 's', label: n.title, asset: { kind: 'plan', ref: n.id, label: n.title } }))
        .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label)) }),

  document: ({ docs, used, pick }) => {
    const MAX = 300 * 1024;
    const lib = libraryItems(docs, 'document');
    const file = h('input', { type: 'file', name: 'file', class: 'file-input file-input-sm' });
    const note = h('p', { class: 'chooser-hint' }, t('tools.auto.assetChooser.upTo300KbBigger'));
    return [
      lib.length > 0 && section(t('tools.auto.assetChooser.fromYourLibrary'), pickList({ name: 'q-doc', used, pick, placeholder: t('tools.auto.assetChooser.searchTheLibrary'), items: lib })),
      section(t('tools.auto.assetChooser.uploadASmallFile'),
        h('div', { class: 'chooser-upload' }, file,
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => {
            const f = file.files[0];
            if (!f) { note.textContent = t('tools.auto.assetChooser.chooseAFileFirst'); return; }
            const detail = t('tools.auto.assetChooser.kb', { x: f.type || t('tools.auto.assetChooser.file'), ceil: Math.ceil(f.size / 1024) });
            if (f.size > MAX) { note.textContent = t('tools.auto.assetChooser.isTooBigToKeep', { name: f.name }); return; }
            const reader = new FileReader();
            reader.onload = () => pick({ kind: 'document', label: f.name, detail, dataUrl: reader.result });
            reader.readAsDataURL(f);
          } }, icon('upload', 14), t('tools.auto.assetChooser.addFile'))),
        note),
      section(t('tools.auto.assetChooser.linkToADocument'),
        form([['url', t('tools.auto.assetChooser.link'), { type: 'url', placeholder: 'https://', required: true }], ['label', t('tools.auto.assetChooser.title')]],
          ({ label, url }) => (url ? pick({ kind: 'document', label: label || url, url, detail: t('tools.auto.assetChooser.linkedDocument') }) : false))),
    ];
  },

  link: ({ pick }) =>
    form([['url', t('tools.auto.assetChooser.link'), { type: 'url', placeholder: 'https://', required: true, wide: true }], ['label', t('tools.auto.assetChooser.title')], ['detail', t('tools.auto.assetChooser.whyItMatters')]],
      ({ url, label, detail }) => (url ? pick({ kind: 'link', url, label: label || url, detail: detail || undefined }) : false)),

  literature: ({ docs, used, pick }) => {
    const lib = libraryItems(docs, 'literature');
    return [
      lib.length > 0 && section(t('tools.auto.assetChooser.fromYourLibrary'), pickList({ name: 'q-lit', used, pick, placeholder: t('tools.auto.assetChooser.searchReferences'), items: lib })),
      section(lib.length ? t('tools.auto.assetChooser.orTypeOneIn') : t('tools.auto.assetChooser.typeOneIn'),
        form([['label', t('tools.auto.assetChooser.citationOrTitle'), { required: true, wide: true }], ['year', t('tools.auto.assetChooser.year'), { inputmode: 'numeric', maxlength: 4, placeholder: '2024' }], ['url', t('tools.auto.assetChooser.linkOrDoi'), { placeholder: 'https://doi.org/' }]],
          ({ label, year, url }) => (label ? pick({ kind: 'literature', label, year: year || undefined, url: url || undefined }) : false))),
    ];
  },

  media: ({ pick }) =>
    form([['label', t('tools.auto.assetChooser.title'), { required: true, wide: true }], ['detail', t('tools.auto.assetChooser.type'), { options: [t('tools.auto.assetChooser.video'), t('tools.auto.assetChooser.photo'), t('tools.auto.assetChooser.audio'), t('tools.auto.assetChooser.podcast'), t('tools.auto.assetChooser.slides')].map((x) => ({ id: x, label: x })) }], ['url', t('tools.auto.assetChooser.link'), { type: 'url', placeholder: 'https://' }]],
      ({ label, detail, url }) => (label ? pick({ kind: 'media', label, detail, url: url || undefined }) : false)),
};
