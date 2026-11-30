import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { uiAlert, uiPrompt } from '../ui/dialog.js';

/**
 * Platform admin → Commons (Web Resources, stage 4): every toolbox organisations share in the Dashi
 * Commons. A toolbox shows at once; here the platform admin can hide one, with a reason the org sees
 * in Web, and show it again. Nobody here can edit a toolbox: it belongs to its org.
 */
export function CommonsAdmin({ call }) {
  const holder = h('div', {}, h('p', { class: 'muted' }, 'Gathering the Commons…'));
  const load = async () => {
    let entries;
    try { entries = (await call('GET', '/api/admin/commons')).entries ?? []; } catch (err) { holder.replaceChildren(h('p', { class: 'text-error' }, err.message)); return; }
    const act = async (path, body) => { try { await call('POST', path, body); await load(); } catch (err) { uiAlert(err.message); } };
    const hide = async (e) => {
      const reason = await uiPrompt('Why is it hidden? The organisation sees this in Web, beside the toolbox.', '', { title: `Hide “${e.toolbox.title}” from the Commons`, ok: 'Hide it', placeholder: 'e.g. Two links go to pages that ask for a payment' });
      if (reason == null) return;
      act('/api/admin/commons/hide', { orgId: e.orgId, toolboxId: e.toolbox.id, reason });
    };
    const shown = entries.filter((e) => !e.hidden).length;
    holder.replaceChildren(
      h('h2', {}, 'The Dashi Commons'),
      h('p', { class: 'muted small cc-lede' }, `${shown} toolbox${shown === 1 ? '' : 'es'} showing, ${entries.length - shown} hidden. A toolbox an organisation shares shows at once. Hide one only when it needs to come down; the organisation sees your reason. `, h('a', { href: '/commons.html', target: '_blank', rel: 'noopener' }, 'Open the Commons')),
      entries.length ? h('table', { class: 'table table-sm cm-admin' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Toolbox'), h('th', {}, 'From'), h('th', {}, 'Cards'), h('th', {}, 'Showing'), h('th', {}))),
        h('tbody', {}, entries.map((e) => h('tr', {},
          h('td', {}, h('a', { href: e.url, target: '_blank', rel: 'noopener' }, e.toolbox.title), e.toolbox.summary && h('div', { class: 'muted small' }, e.toolbox.summary.slice(0, 110))),
          h('td', {}, e.org.name),
          h('td', {}, String(e.items.length)),
          h('td', {}, e.hidden ? h('span', { title: e.hidden.reason }, icon('eyeOff', 13), ` Hidden: ${e.hidden.reason}`) : h('span', {}, icon('globe', 13), ' Showing')),
          h('td', {}, e.hidden
            ? h('button', { type: 'button', class: 'btn btn-xs', onclick: () => act('/api/admin/commons/unhide', { orgId: e.orgId, toolboxId: e.toolbox.id }) }, 'Show it again')
            : h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => hide(e) }, icon('eyeOff', 12), 'Hide')))))) 
        : h('p', { class: 'empty' }, 'No organisation has shared a toolbox yet.'));
  };
  load();
  return holder;
}
