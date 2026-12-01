import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell } from '../ui/Shell.js';
import { PluginHeader } from '../ui/PluginHeader.js';
import { uiConfirm, uiForm } from '../ui/dialog.js';
import { PLUGINS, enabledPlugins, linkTo } from '../plugins.js';
import { loadOrg } from '../platform/docs.js';
import { loadDoc, saveDoc, session } from '../platform/storage.js';
import { currentUser } from '../platform/session.js';
import { uid } from '../core/ops.js';
import { TOOL_VIEWS } from '../pluginViews/index.js';
import { aiOn } from '../ai/askUi.js';
import { t } from '../i18n/index.js';

/**
 * The page of a plugin installed from a package or made in the plugin
 * designer (Platform admin → Plugins). Until it has a page of its own, its
 * data model drives it: each collection gets a table of records, with a
 * form built from its fields, kept in the org's own documents.
 */
const id = new URLSearchParams(location.search).get('id') ?? '';
const org = loadOrg();
const app = document.querySelector('#app');
const p = PLUGINS.find((x) => x.id === id);
const m = session()?.plugins?.[id];
const me = currentUser(org);
Shell(document.querySelector('#shell'), { current: id, org });

const DOC_NAME = /^[\w-]{1,64}(\/[\w-]{1,64})?$/;
const docName = (d) => (DOC_NAME.test(d.name) ? d.name : `plugin/${id}`);
const docs = {};
const docFor = (d) => (docs[docName(d)] ??= loadDoc(docName(d)) ?? { id: docName(d), collections: {} });
const staff = Object.values(org.staff ?? {}).sort((a, b) => a.name.localeCompare(b.name));

function render() {
  if (!p || !m) {
    return app.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'empty-state' },
      h('h1', {}, t('tools.auto.plugin.noSuchPluginHere')),
      h('p', { class: 'muted' }, t('tools.auto.plugin.itMayHaveBeenUninstalled')),
      h('a', { class: 'btn btn-sm', href: 'index.html' }, t('tools.auto.plugin.backToTheDashboard')))));
  }
  const usable = enabledPlugins(org).some((x) => x.id === id);
  const features = Object.entries(m.features ?? {}).filter(([, on]) => on).length;
  // A tool that lives inside another plugin (the AI tools inside AI, alpha 0.4) leads back to it.
  const parent = p?.parent ? PLUGINS.find((x) => x.id === p.parent) : null;
  const back = parent && linkTo(parent.id);
  app.replaceChildren(h('div', { class: 'page plugin-page', style: `--tone:${m.tone}` },
    back && h('a', { class: 'pv-back', href: back }, icon('chevronLeft', 14), t('tools.auto.plugin.in', { name: parent.name })),
    PluginHeader(id, { actions: h('span', { class: 'pa-ver' }, `v${m.version}`) }),
    !usable && h('p', { class: 'alert alert-warning alert-soft' }, m.status === 'draft'
      ? t('tools.auto.plugin.inDevelopmentOnlyThePlatform')
      : t('tools.auto.plugin.thisPluginIsntSwitchedOn')),
    TOOL_VIEWS[id] && TOOL_VIEWS[id](toolCtx()),
    h(TOOL_VIEWS[id] ? 'details' : 'div', { class: `plugin-generic${TOOL_VIEWS[id] ? ' plugin-records' : ''}` },
      TOOL_VIEWS[id] && h('summary', {}, icon('table', 15), t('tools.auto.plugin.allRecordsAsTables')),
      h('div', { class: 'plugin-generic-main' },
        (m.dataModel?.docs ?? []).flatMap((d) => (d.collections ?? []).map((c) => Collection(d, c))),
        !(m.dataModel?.docs ?? []).some((d) => d.collections?.length) && h('p', { class: 'empty' }, t('tools.auto.plugin.thisPluginKeepsNoRecords'))),
      h('aside', { class: 'plugin-generic-side panel' },
        h('h2', {}, t('tools.auto.plugin.about')),
        h('p', { class: 'muted small' }, (m.builtIn && p.blurb) || m.blurb || t('tools.auto.plugin.noDescriptionYet')),
        h('p', { class: 'small' }, t('tools.auto.plugin.featureOn', { n: features, x2: m.category ? (t.has(`tools.category.${m.category.toLowerCase()}`) ? t(`tools.category.${m.category.toLowerCase()}`) : m.category) : t('tools.auto.index.other') })),
        h('p', { class: 'muted small' }, TOOL_VIEWS[id] ? t('tools.auto.plugin.theTablesShowEveryRecord') : t('tools.semi.thisPageIsGenerated'))))));
}

/** What a plugin's own tool view works with: its first document's records, and the forms below. */
function toolCtx() {
  const d = m.dataModel?.docs?.[0] ?? { name: `plugin/${id}`, collections: [] };
  const coll = (cid) => (d.collections ?? []).find((c) => c.id === cid) ?? { id: cid, label: cid, fields: [] };
  const canEdit = !session() || session().canEdit;
  const ctx = {
    id, org, me, canEdit, render, ai: aiOn(org),
    doc: (name) => docFor({ name }),
    save: (name) => saveDoc(docName({ name }), docFor({ name })),
    records: (cid) => Object.values(docFor(d).collections?.[cid] ?? {}).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
    put: (cid, rec, { quiet = false } = {}) => {
      const doc = docFor(d);
      doc.collections ??= {};
      doc.collections[cid] ??= {};
      const rid = rec.id ?? uid(cid.slice(0, 4));
      const now = new Date().toISOString();
      doc.collections[cid][rid] = { ...rec, id: rid, updatedAt: now, updatedBy: me?.id ?? null, createdAt: rec.createdAt ?? now };
      saveDoc(docName(d), doc);
      if (!quiet) render();
      return rid;
    },
    remove: (cid, rid) => { delete docFor(d).collections?.[cid]?.[rid]; saveDoc(docName(d), docFor(d)); render(); },
    edit: (cid, rec = null) => edit(d, coll(cid), rec?.id ? rec : rec ? { ...rec, id: undefined, _new: true } : null),
  };
  return ctx;
}

function Collection(d, c) {
  const doc = docFor(d);
  const rows = Object.values(doc.collections?.[c.id] ?? {}).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const shown = (c.fields ?? []).slice(0, 5);
  const canEdit = !session() || session().canEdit;
  return h('section', { class: 'panel plugin-coll' },
    h('div', { class: 'panel-head' },
      h('h2', {}, c.label || c.id), h('span', { class: 'badge badge-ghost' }, String(rows.length)),
      h('span', { class: 'spacer' }),
      canEdit && h('button', { class: 'btn btn-sm btn-primary', onclick: () => edit(d, c, null) }, icon('plus', 14), t('tools.auto.assetChooser.add'))),
    rows.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm' },
          h('thead', {}, h('tr', {}, shown.map((f) => h('th', {}, f.label || f.id)), h('th', {}))),
          h('tbody', {}, rows.map((r) => h('tr', {},
            shown.map((f) => h('td', {}, display(f, r[f.id]))),
            h('td', { class: 'row-actions' }, canEdit && [
              h('button', { class: 'btn btn-xs btn-ghost', onclick: () => edit(d, c, r) }, icon('pencil', 13), t('tools.auto.index.edit')),
              h('button', { class: 'btn btn-xs btn-ghost', 'aria-label': t('tools.auto.plugin.delete'), onclick: async () => {
                if (!(await uiConfirm(t('tools.auto.plugin.deleteThis', { singular: singular(c.label) })))) return;
                delete doc.collections[c.id][r.id];
                saveDoc(docName(d), doc);
                render();
              } }, icon('trash', 13))]))))))
      : h('p', { class: 'muted' }, t('tools.auto.plugin.noYet', { toLowerCase: (c.label || 'records').toLowerCase() })));
}

const singular = (s = 'record') => s.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '');

function display(f, v) {
  if (v == null || v === '') return h('span', { class: 'muted' }, '—');
  if (f.type === 'boolean') return v ? icon('check', 14) : '';
  if (f.type === 'person') return org.staff?.[v]?.name ?? '—';
  if (f.type === 'url') return h('a', { href: v, target: '_blank', rel: 'noopener' }, String(v).replace(/^https?:\/\//, '').slice(0, 40));
  if (f.type === 'list') return Array.isArray(v) ? v.join(', ') : String(v);
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

async function edit(d, c, record) {
  const fields = (c.fields ?? []).map((f) => {
    const value = record?.[f.id] ?? (f.type === 'boolean' ? false : '');
    const base = { name: f.id, label: f.label || f.id, required: !!f.required, value };
    switch (f.type) {
      case 'longtext': return { ...base, type: 'textarea' };
      case 'number': return { ...base, type: 'number' };
      case 'date': return { ...base, type: 'date' };
      case 'boolean': return { ...base, type: 'checkbox' };
      case 'url': return { ...base, type: 'url', placeholder: 'https://' };
      case 'select': return { ...base, type: 'select', options: [{ id: '', label: '—' }, ...(f.options ?? []).map((o) => ({ id: o, label: o }))] };
      case 'person': return { ...base, type: 'select', options: [{ id: '', label: '—' }, ...staff.map((s) => ({ id: s.id, label: s.name }))] };
      case 'list': return { ...base, value: Array.isArray(value) ? value.join(', ') : value, help: t('tools.auto.plugin.separateItemsWithCommas') };
      default: return base;
    }
  });
  const isNew = !record?.id;
  const v = await uiForm({ title: isNew ? t('tools.auto.plugin.new', { singular: singular(c.label) }) : t('tools.auto.plugin.edit', { singular: singular(c.label) }), fields, ok: isNew ? t('tools.auto.assetChooser.add') : t('tools.auto.mapConnections.save'), wide: fields.length > 4 });
  if (!v) return;
  for (const f of c.fields ?? []) if (f.type === 'list' && typeof v[f.id] === 'string') v[f.id] = v[f.id].split(',').map((x) => x.trim()).filter(Boolean);
  const doc = docFor(d);
  doc.collections ??= {};
  doc.collections[c.id] ??= {};
  const rid = record?.id ?? uid(c.id.slice(0, 4));
  const { _new, ...base } = record ?? {};
  doc.collections[c.id][rid] = { ...base, ...v, id: rid, updatedAt: new Date().toISOString(), updatedBy: me?.id ?? null, createdAt: record?.createdAt ?? new Date().toISOString() };
  saveDoc(docName(d), doc);
  render();
}

render();
