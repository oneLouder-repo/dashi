import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { standIn } from '../ui/standIn.js';
import { typeById, RESOURCE_TYPES, TAXONOMY } from '../platform/resources.js';
import { searchCommons } from '../platform/commons.js';
import { TypeChip } from '../site/resources.js';
import { ShareBar } from '../site/share.js';

/**
 * The Dashi Commons on Dashi's own site (/commons.html, Web Resources stage 4): one searchable shelf
 * of the toolboxes organisations share with everyone. The same cards, chips, search and share links
 * as an org's own Resources page; every card credits its org and opens on that org's site. Open
 * courses open on the Lyceum, their one home.
 *
 *   ?q=&type=&topic=&aud=&org=   the search and filters, in the address, so a view can be shared
 */
const params = () => Object.fromEntries(new URLSearchParams(location.search));

function Card(x, entry) {
  const t = typeById[x.type] ?? typeById.link;
  const course = x.lyceumId ? `/courseware.html?id=${encodeURIComponent(x.lyceumId)}` : null;
  return h('a', { class: 'rs-card', href: course ?? x.url },
    h('span', { class: 'rs-cover', style: x.cover ? null : `--rs-tone:${t.tone}` }, h('img', { src: x.cover || standIn(x.id, t.tone), alt: '', loading: 'lazy' })),
    h('span', { class: 'rs-card-text' },
      TypeChip(x.type),
      h('strong', { class: 'rs-card-title' }, x.title),
      x.summary && h('span', { class: 'rs-card-sum' }, x.summary),
      h('span', { class: 'rs-card-meta' },
        h('span', { class: 'cm-from' }, course ? 'On the Lyceum' : entry.org.name),
        h('span', { class: 'rs-card-go' }, t.button, icon('chevronRight', 12)))));
}

function Entry(e, filtering) {
  const shown = filtering ? e.items : e.items.slice(0, 6);
  return h('section', { class: 'cm-entry' },
    h('header', { class: 'cm-entry-head' },
      h('div', {},
        h('p', { class: 'cm-org' }, 'From ', h('a', { href: e.org.url }, e.org.name)),
        h('h2', {}, h('a', { href: e.url }, e.toolbox.title)),
        e.toolbox.summary && h('p', { class: 'cm-sum' }, e.toolbox.summary)),
      h('a', { class: 'btn btn-sm', href: e.url }, `Open the toolbox (${e.items.length})`, icon('chevronRight', 12))),
    h('div', { class: 'rs-grid' }, shown.map((x) => Card(x, e))),
    !filtering && e.items.length > shown.length && h('a', { class: 'cm-more', href: e.url }, `See all ${e.items.length} on ${e.org.name}’s site`, icon('chevronRight', 12)));
}

/** The page's body, for sales.js. */
export function Commons() {
  const p = params();
  const state = { q: p.q ?? '', type: p.type ?? '', topic: p.topic ?? '', aud: p.aud ?? '', org: p.org ?? '' };
  const body = h('div', { class: 'cm-body', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Gathering the shelf…'));
  const count = h('p', { class: 'cm-count muted', role: 'status' });
  const tools = h('div', { class: 'cm-tools' });
  let entries = [];
  const here = () => {
    const out = new URLSearchParams(Object.entries(state).filter(([, v]) => v));
    return `${location.pathname}${out.size ? `?${out}` : ''}`;
  };
  const draw = () => {
    const filtering = Object.values(state).some(Boolean);
    const shown = searchCommons(entries, { q: state.q, type: state.type, topic: state.topic, audience: state.aud, org: state.org });
    const cards = shown.reduce((n, e) => n + e.items.length, 0);
    count.textContent = entries.length ? `${shown.length} toolbox${shown.length === 1 ? '' : 'es'} · ${cards} resource${cards === 1 ? '' : 's'}` : '';
    if (!entries.length) { body.replaceChildren(h('p', { class: 'empty' }, 'Nothing shared yet. When an organisation shares a toolbox, it shows here.')); return; }
    body.replaceChildren(...(shown.length ? shown.map((e) => Entry(e, filtering)) : [h('p', { class: 'empty' }, 'Nothing matches that yet. Try fewer words, or clear a filter.')]));
  };
  const set = (k, v) => { state[k] = v; history.replaceState(null, '', here()); drawTools(); draw(); };
  const drawTools = () => {
    const all = entries.flatMap((e) => e.items);
    const used = (k) => new Set(all.flatMap((x) => x[k]));
    const groups = [
      { key: 'type', label: 'Type', opts: RESOURCE_TYPES.filter((t) => all.some((x) => x.type === t.id)).map((t) => ({ id: t.id, label: t.label })) },
      { key: 'topic', label: 'Topic', opts: [...used('topics')].sort((a, b) => (TAXONOMY.topics.indexOf(a) + 1 || 99) - (TAXONOMY.topics.indexOf(b) + 1 || 99)).map((x) => ({ id: x, label: x })) },
      { key: 'aud', label: 'For', opts: [...used('audiences')].map((x) => ({ id: x, label: x })) },
      { key: 'org', label: 'From', opts: [...new Map(entries.map((e) => [e.orgId, e.org.name])).entries()].map(([id, label]) => ({ id, label })) },
    ].filter((g) => g.opts.length > 1);
    const search = h('input', { type: 'search', class: 'input rs-search-input', name: 'q', placeholder: 'Search the Commons', 'aria-label': 'Search the Commons', value: state.q,
      oninput: (e) => { state.q = e.target.value; history.replaceState(null, '', here()); draw(); } });
    tools.replaceChildren(
      h('label', { class: 'rs-search' }, icon('search', 16), search),
      groups.length > 0 && h('div', { class: 'rs-filters' }, groups.map((g) => h('div', { class: 'rs-filter', role: 'group', 'aria-label': g.label },
        h('span', { class: 'rs-filter-label' }, g.label),
        g.opts.map((o) => {
          const on = state[g.key] === o.id;
          return h('button', { type: 'button', class: `rs-pill${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => set(g.key, on ? '' : o.id) }, o.label);
        })))),
      count);
  };
  fetch('/api/commons', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : { entries: [] }))
    .catch(() => ({ entries: [] }))
    .then((d) => { entries = d.entries ?? []; drawTools(); draw(); });
  return [
    h('section', { class: 'sales-section cm-hero' },
      h('p', { class: 'eyebrow' }, 'The Dashi Commons'),
      h('h1', {}, 'Free tools, courses and reading, shared by the organisations on Dashi'),
      h('p', { class: 'lede' }, 'Each toolbox stays with the organisation that made it, so it’s always up to date. Take what helps, and pass it on.'),
      ShareBar({ url: location.origin + location.pathname, title: 'The Dashi Commons', text: 'Free tools, courses and reading shared by nonprofits on Dashi' }),
      h('p', { class: 'cm-lyceum muted' }, icon('graduation', 14), ' Open courses here live on the ', h('a', { href: '/lyceum.html#shelf' }, 'Lyceum'), ', Dashi’s shelf of open courses, and open there.')),
    h('section', { class: 'sales-section cm-shelf rs-page' }, tools, body),
  ];
}
