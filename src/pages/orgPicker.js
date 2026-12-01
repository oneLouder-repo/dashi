import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { initials } from '../platform/org.js';
import { groupOrgs, orgMatches } from '../platform/orgGroups.js';
import { t } from '../i18n/index.js';

/**
 * Many organisations, findable (platform admin home): a search box, a few
 * filters, the ones you opened lately, orgs on their own as a compact grid,
 * and each network folded into one group with its hub first.
 *
 *   OrgPicker({ orgs, open, title })   orgs may carry network: { rootId, role }
 *
 * The recently opened list is kept in this browser only.
 */
const RECENT = 'dashi.platform.recent';
export const recentIds = () => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]').slice(0, 6); } catch { return []; } };
const remember = (id) => { try { localStorage.setItem(RECENT, JSON.stringify([id, ...recentIds().filter((x) => x !== id)].slice(0, 6))); } catch { /* private window: no recents */ } };

const FILTERS = [
  { id: 'all', label: t('auth.orgPicker.all') },
  { id: 'networks', label: t('auth.orgPicker.inANetwork') },
  { id: 'solo', label: t('auth.orgPicker.onTheirOwn') },
  { id: 'paused', label: t('auth.orgPicker.suspended') },
];
const host = (o) => String(o.url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');

export function OrgPicker({ orgs, open, title = t('auth.allOrgs') }) {
  let q = '';
  let filter = 'all';
  const groups = groupOrgs(orgs);
  const byId = new Map(orgs.map((o) => [o.id, o]));

  // Inside a network, "Network: Office" shows as just "Office"; the hub keeps its full name.
  const Tile = (o, within = null) => {
    const short = within && o.id !== within.id && o.name.startsWith(`${within.name}: `) ? o.name.slice(within.name.length + 2) : o.name;
    return h('a', { class: `op-tile${o.status !== 'active' ? ' off' : ''}`, href: open(o), title: o.name, onclick: () => remember(o.id) },
      h('span', { class: 'logo-initials op-mark', 'aria-hidden': 'true' }, initials(short)),
      h('span', { class: 'op-text' }, h('strong', {}, short), h('small', {}, host(o))),
      o.status !== 'active' && h('span', { class: 'badge badge-warning badge-sm' }, o.status));
  };

  const search = h('input', { type: 'search', class: 'input input-sm op-search', placeholder: t('auth.orgPicker.findAnOrganisationByName'), 'aria-label': t('auth.orgPicker.findAnOrganisation'), oninput: () => { q = search.value; draw(); } });
  const chips = h('div', { class: 'op-filters', role: 'group', 'aria-label': t('auth.orgPicker.show') });
  const body = h('div', { class: 'op-body', 'aria-live': 'polite' });

  function draw() {
    chips.replaceChildren(...FILTERS.map((f) => h('button', { type: 'button', class: `btn btn-xs ${filter === f.id ? 'btn-primary' : 'btn-ghost'}`, 'aria-pressed': String(filter === f.id), onclick: () => { filter = f.id; draw(); } }, f.label)));
    const keep = (o) => orgMatches(o, q) && (filter !== 'paused' || o.status !== 'active');
    const parts = [];
    const recent = recentIds().map((id) => byId.get(id)).filter(Boolean);
    if (!q && filter === 'all' && recent.length) parts.push(h('section', { class: 'op-group' }, h('h3', {}, icon('clock', 14), t('auth.orgPicker.openedLately')), h('div', { class: 'op-grid' }, recent.map((o) => Tile(o)))));
    let shown = 0;
    if (filter !== 'solo') {
      for (const net of groups.networks) {
        const hits = net.orgs.filter(keep);
        if (!hits.length) continue;
        shown += hits.length;
        const hubs = net.orgs.filter((o) => o.network?.role === 'hub' || o.id === net.root.id).length;
        parts.push(h('details', { class: 'op-net', open: !!q || filter === 'paused' || null },
          h('summary', {},
            h('span', { class: 'logo-initials op-mark', 'aria-hidden': 'true' }, initials(net.root.name)),
            h('span', { class: 'op-text' }, h('strong', {}, net.root.name), h('small', {}, [t('auth.orgsInNetwork', { n: net.orgs.length }), q && t('auth.matches', { n: hits.length })].filter(Boolean).join(' · '))),
            h('a', { class: 'btn btn-xs btn-ghost', href: open(net.root), onclick: (e) => { e.stopPropagation(); remember(net.root.id); } }, t('auth.orgPicker.openTheHub')),
            hubs > 1 && h('span', { class: 'op-note' }, t('auth.hubs', { n: hubs }))),
          h('div', { class: 'op-grid' }, hits.map((o) => Tile(o, net.root)))));
      }
    }
    if (filter !== 'networks') {
      const solo = groups.solo.filter(keep);
      shown += solo.length;
      if (solo.length) parts.push(h('section', { class: 'op-group' }, filter === 'all' && groups.networks.length ? h('h3', {}, t('auth.orgPicker.onTheirOwn')) : null, h('div', { class: 'op-grid' }, solo.map((o) => Tile(o)))));
    }
    if (!shown) parts.push(h('p', { class: 'muted' }, q ? t('auth.noOrgMatches', { q }) : t('auth.orgPicker.noneHere')));
    body.replaceChildren(...parts);
  }
  draw();
  return h('section', { class: 'op' },
    h('header', { class: 'op-head' },
      h('h2', {}, title, h('span', { class: 'op-count' }, `${orgs.length}`)),
      h('span', { class: 'muted small' }, `${t('auth.networks', { n: groups.networks.length })} · ${t('auth.solo', { n: groups.solo.length })}`)),
    h('div', { class: 'op-tools' }, search, chips),
    body);
}
