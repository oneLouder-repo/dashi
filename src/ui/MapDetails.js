import { h, options } from './dom.js';
import { staffList } from '../platform/org.js';
import { Avatar } from './Shell.js';
import { t } from '../i18n/index.js';

/** A dialog for a map's title, description, owner and members. */
export function MapDetails(ctx) {
  const entry = ctx.index.maps[ctx.mapId];
  const staff = staffList(ctx.org);
  const members = new Set(entry.memberIds);
  const title = h('input', { class: 'input input-sm w-full', name: 'title', value: entry.title });
  const description = h('textarea', { class: 'textarea textarea-sm w-full', name: 'description', rows: 3 }, entry.description ?? '');
  const owner = h('select', { class: 'select select-sm w-full', name: 'owner' }, h('option', { value: '' }, t('tools.auto.mapDetails.noOwner')), options(staff.map((s) => ({ id: s.id, label: s.name })), entry.ownerId));

  const dialog = h('dialog', { class: 'modal' },
    h('form', { class: 'modal-box map-details', method: 'dialog', onsubmit: () => {
      ctx.actions.updateEntry({ title: title.value.trim() || entry.title, description: description.value, ownerId: owner.value || null, memberIds: [...members] });
      const t = title.value.trim() || entry.title;
      ctx.store.apply(ctx.ops.renameMap(t));
      document.dispatchEvent(new CustomEvent('dashi:map-renamed'));
    } },
      h('h3', {}, t('tools.auto.mapDetails.mapDetailsAndPeople')),
      h('p', { class: 'muted' }, t('tools.auto.mapDetails.theOwnerAndMembersCan')),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('tools.auto.assetChooser.title')), title),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('tools.auto.mapDetails.description')), description),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('tools.auto.mapDetails.owner')), owner),
      h('fieldset', { class: 'fieldset' }, h('legend', { class: 'fieldset-legend' }, t('tools.auto.mapDetails.membersCanEditThisMap')),
        h('div', { class: 'member-grid' }, staff.map((s) =>
          h('label', { class: 'member' },
            h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: members.has(s.id), onchange: (e) => (e.target.checked ? members.add(s.id) : members.delete(s.id)) }),
            Avatar(s, 22), s.name)))),
      h('p', { class: 'muted' }, t('tools.auto.mapDetails.createdLastChanged', { createdAt: entry.createdAt, updatedAt: entry.updatedAt })),
      h('div', { class: 'modal-action' },
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => dialog.close() }, t('tools.auto.storyEditor.cancel')),
        h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, t('tools.auto.mapConnections.save')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('shell.dialog.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
