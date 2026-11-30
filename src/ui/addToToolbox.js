import { h } from './dom.js';
import { icon } from './icons.js';
import { uiPanel } from './dialog.js';
import { toast } from './toast.js';
import { loadDoc, saveDoc, canWriteDoc } from '../platform/storage.js';
import { migrateResources, itemsOf, itemFromSource } from '../platform/resources.js';

/**
 * "Add to a toolbox" (Web Resources, stage 4): a button for the other plugins (an episode in Listen,
 * a dashboard, a Lyceum cart) that puts a card for the thing in one of the org's Resources toolboxes.
 * The card points to the thing, never a copy. It shows only to people who can change Resources (Web)
 * and when the org has a toolbox, so plugin access holds.
 *
 *   AddToToolbox({ kind, id, title, summary, cover, public: bool, size })   → a button, or null
 */
export function AddToToolbox({ kind, id, title, summary = '', cover = null, public: isPublic = true, size = 'sm' }) {
  if (!canWriteDoc('resources')) return null;
  const doc = loadDoc('resources');
  if (!doc || !Object.keys(doc.toolboxes ?? {}).length) return null;
  return h('button', { type: 'button', class: `btn btn-${size} btn-ghost`, title: 'Put a card for this in one of your Resources toolboxes', onclick: () => pick({ kind, id, title, summary, cover, isPublic }) },
    icon('package', size === 'xs' ? 12 : 14), 'Add to a toolbox');
}

function pick({ kind, id, title, summary, cover, isPublic }) {
  const d = migrateResources(loadDoc('resources'));
  const boxes = Object.values(d.toolboxes).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  const inBox = (tb) => itemsOf(d, tb.id).some((r) => r.ref.kind === kind && r.ref.id === id);
  let chosen = boxes.find((tb) => !inBox(tb))?.id ?? null;
  /** @type {() => (boolean | null)} */
  let doSave = () => null;
  // uiPanel resolves with what close() was last given (undefined keeps it open): a pick, then "Add the card".
  return uiPanel({
    title: 'Add to a toolbox', message: `A card for “${title}” goes in the toolbox you pick. It points here, so it stays up to date.`, ok: 'Add the card', cancel: 'Cancel', wide: false,
    build: (close) => {
      close(chosen ? true : undefined);
      const list = h('div', { class: 'att-list', role: 'radiogroup', 'aria-label': 'Toolboxes' }, boxes.map((tb) => {
        const there = inBox(tb);
        return h('label', { class: `att-row${there ? ' off' : ''}` },
          h('input', { type: 'radio', name: 'att-box', class: 'radio radio-sm', value: tb.id, disabled: there, checked: tb.id === chosen,
            onchange: () => { chosen = tb.id; close(true); } }),
          h('span', {}, h('strong', {}, tb.title), h('small', { class: 'muted' }, there ? 'Already in it' : [tb.visibility === 'board' ? 'Board only' : 'Public', tb.status === 'published' ? '' : ', draft'].join(''))));
      }));
      const save = () => {
        if (!chosen) return null;
        const fresh = migrateResources(loadDoc('resources'));
        const tb = fresh.toolboxes[chosen];
        if (!tb) return null;
        const rid = `rs_${Math.random().toString(36).slice(2, 10)}`;
        const item = itemFromSource({ kind, ref: { kind, id }, title, summary, cover, public: isPublic }, tb.id, { order: itemsOf(fresh, tb.id).length });
        fresh.items[rid] = { ...item, id: rid };
        fresh.toolboxes[tb.id] = { ...tb, updatedAt: new Date().toISOString() };
        saveDoc('resources', fresh);
        toast(isPublic ? `Added to “${tb.title}”` : `Added to “${tb.title}” as a draft card. Publish it in Web once this is public.`);
        return true;
      };
      doSave = save;
      return h('div', { class: 'att' }, list, !boxes.length && h('p', { class: 'muted' }, 'There are no toolboxes yet. Start one in Web → Resources.'));
    },
  }).then((ok) => { if (ok) doSave(); });
}
