import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { standIn, coverTone } from '../ui/standIn.js';
import { typeById, levelLabel, itemsOf, termsOf, filterItems, hrefOf, toolboxesOn, RESOURCE_TYPES } from '../platform/resources.js';

/**
 * Resources on a public site (Web, before beta): ?site=x&view=resources
 *
 *   view=resources                  one toolbox: that toolbox; several: the toolboxes as large cards, then the newest cards
 *   &toolbox=<slug>                 one toolbox: search, filters and its cards
 *     &q=&type=&topic=&aud=&level=  the search and filters, in the address, so a filtered view can be shared
 *   &res=<id>                       one resource: its card large, the button that opens it, what it's about
 *
 * A members portal shows its board-only toolboxes the same way, behind sign-in.
 * ctx = { doc (resources), docs (the site's documents), site, link(params), params }
 */
export const RESOURCES_VIEW = 'resources';

/** The site's toolboxes, if it has any to show. */
export const resourcesOn = (doc, siteId) => (doc ? toolboxesOn(doc, siteId) : []);

const cover = (seed, url, tone) => h('span', { class: 'rs-cover', style: url ? null : `--rs-tone:${tone}` },
  h('img', { src: url || standIn(seed, tone), alt: '', loading: 'lazy' }));

/** The type chip: a small rectangle, the type's colour as a bar on the right. */
export const TypeChip = (type) => {
  const t = typeById[type] ?? typeById.link;
  return h('span', { class: 'rs-chip', style: `--bar:${t.tone}` }, icon(t.icon, 12), t.label);
};

/** One card. The whole card opens the resource's own page. */
export function ResourceCard(r, ctx, toolbox) {
  const t = typeById[r.type] ?? typeById.link;
  return h('a', { class: `rs-card${r.featured ? ' featured' : ''}`, href: ctx.link({ view: RESOURCES_VIEW, toolbox: toolbox.slug, res: r.id }) },
    cover(r.id, r.cover, t.tone),
    h('span', { class: 'rs-card-text' },
      TypeChip(r.type),
      h('strong', { class: 'rs-card-title' }, r.title),
      r.summary && h('span', { class: 'rs-card-sum' }, r.summary),
      h('span', { class: 'rs-card-meta' },
        h('span', {}, levelLabel(r.level)),
        h('span', { class: 'rs-card-go' }, t.button, icon('chevronRight', 12)))));
}

function ToolboxCard(tb, n, ctx) {
  const tone = coverTone(tb.id);
  return h('a', { class: 'rs-box', href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }) },
    cover(tb.id, tb.cover, tone),
    h('span', { class: 'rs-box-text' },
      h('small', { class: 'rs-eyebrow' }, tb.visibility === 'board' ? [icon('lock', 11), ' Board only'] : 'Toolbox'),
      h('strong', {}, tb.title),
      tb.summary && h('span', {}, tb.summary),
      h('span', { class: 'rs-card-meta' }, `${n} resource${n === 1 ? '' : 's'}`, h('span', { class: 'rs-card-go' }, 'Open the toolbox', icon('chevronRight', 12)))));
}

/** The page for ?view=resources (with or without &toolbox / &res). */
export function ResourcesPage(ctx) {
  const { doc, site, params: p } = ctx;
  const boxes = resourcesOn(doc, site.id);
  if (!boxes.length) return { title: 'Resources', body: h('p', { class: 'empty' }, 'There are no resources here yet.') };
  if (p.res) {
    const r = doc.items[p.res];
    const tb = r && boxes.find((b) => b.id === r.toolboxId);
    if (!r || !tb || r.status !== 'published') return { title: 'Not found', body: h('p', { class: 'empty' }, 'That resource is not here.') };
    return { title: r.title, body: ResourcePage(r, tb, ctx) };
  }
  const one = p.toolbox ? boxes.find((b) => b.slug === p.toolbox) : boxes.length === 1 ? boxes[0] : null;
  if (p.toolbox && !one) return { title: 'Not found', body: h('p', { class: 'empty' }, 'That toolbox is not here.') };
  if (one) return { title: one.title, body: ToolboxPage(one, ctx, { only: boxes.length === 1 }) };
  const live = (tb) => itemsOf(doc, tb.id, { published: true });
  const newest = boxes.flatMap((tb) => live(tb).map((r) => [r, tb])).sort((a, b) => String(b[0].addedAt ?? '').localeCompare(String(a[0].addedAt ?? ''))).slice(0, 6);
  return { title: 'Resources', body: h('div', { class: 'rs-page' },
    h('section', { class: 'site-hero rs-hero' }, h('div', { class: 'site-hero-text' },
      h('p', { class: 'site-eyebrow' }, site.visibility === 'private' ? [icon('lock', 13), ' Members only'] : ctx.docs.org.name),
      h('h1', {}, 'Resources'),
      h('p', {}, `Free tools, courses and reading from ${ctx.docs.org.name}, gathered by theme. Take what helps, and pass it on.`))),
    h('div', { class: 'rs-boxes' }, boxes.map((tb) => ToolboxCard(tb, live(tb).length, ctx))),
    newest.length > 0 && h('section', { class: 'rs-section' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Newest')),
      h('div', { class: 'rs-grid' }, newest.map(([r, tb]) => ResourceCard(r, ctx, tb))))) };
}

const FILTERS = [
  { key: 'type', label: 'Type', of: (terms) => terms.types.map((id) => ({ id, label: typeById[id].label })) },
  { key: 'topic', label: 'Topic', of: (terms) => terms.topics.map((x) => ({ id: x, label: x })) },
  { key: 'aud', label: 'For', of: (terms) => terms.audiences.map((x) => ({ id: x, label: x })) },
  { key: 'level', label: 'Level', of: (terms) => terms.levels.map((id) => ({ id, label: levelLabel(id) })) },
];

function ToolboxPage(tb, ctx, { only }) {
  const { doc, params: p } = ctx;
  const all = itemsOf(doc, tb.id, { published: true });
  const terms = termsOf(tb, all);
  const state = { q: p.q ?? '', type: p.type ?? '', topic: p.topic ?? '', aud: p.aud ?? '', level: p.level ?? '' };
  const here = (extra = {}) => {
    const out = { view: RESOURCES_VIEW, toolbox: tb.slug };
    for (const [k, v] of Object.entries({ ...state, ...extra })) if (v) out[k] = v;
    return ctx.link(out);
  };
  const grid = h('div', { class: 'rs-grid', 'aria-live': 'polite' });
  const count = h('p', { class: 'rs-count muted', role: 'status' });
  const draw = () => {
    const shown = filterItems(all, { q: state.q, type: state.type, topic: state.topic, audience: state.aud, level: state.level });
    count.textContent = shown.length === all.length ? `${all.length} resource${all.length === 1 ? '' : 's'}` : `${shown.length} of ${all.length} resources`;
    grid.replaceChildren(...(shown.length ? shown.map((r) => ResourceCard(r, ctx, tb)) : [h('p', { class: 'empty' }, 'Nothing matches that yet. Try fewer words, or clear a filter.')]));
  };
  const search = h('input', { type: 'search', class: 'input rs-search-input', placeholder: `Search ${tb.title}`, 'aria-label': `Search ${tb.title}`, value: state.q,
    oninput: (e) => { state.q = e.target.value; history.replaceState(null, '', here()); draw(); } });
  const chips = FILTERS.map((f) => ({ f, opts: f.of(terms) })).filter((x) => x.opts.length > 1 || (x.opts.length === 1 && state[x.f.key]))
    .map(({ f, opts }) => h('div', { class: 'rs-filter', role: 'group', 'aria-label': f.label },
      h('span', { class: 'rs-filter-label' }, f.label),
      opts.map((o) => {
        const on = state[f.key] === o.id;
        return h('a', { class: `rs-pill${on ? ' on' : ''}`, href: here({ [f.key]: on ? '' : o.id }), 'aria-pressed': String(on) }, o.label);
      })));
  draw();
  return h('div', { class: 'rs-page' },
    h('section', { class: 'site-hero rs-hero' }, h('div', { class: 'site-hero-text' },
      h('p', { class: 'site-eyebrow' }, only ? (tb.visibility === 'board' ? [icon('lock', 13), ' Members only'] : 'Resources') : h('a', { href: ctx.link({ view: RESOURCES_VIEW }) }, '← All toolboxes')),
      h('h1', {}, tb.title),
      tb.summary && h('p', {}, tb.summary))),
    h('div', { class: 'rs-tools' },
      h('label', { class: 'rs-search' }, icon('search', 16), search),
      chips.length > 0 && h('div', { class: 'rs-filters' }, chips),
      count),
    grid);
}

function ResourcePage(r, tb, ctx) {
  const t = typeById[r.type] ?? typeById.link;
  const href = hrefOf(r, ctx.docs, ctx.link);
  const external = href && /^https?:/.test(href);
  const others = itemsOf(ctx.doc, tb.id, { published: true }).filter((x) => x.id !== r.id);
  const related = others.map((x) => [x, x.topics.filter((k) => r.topics.includes(k)).length + (x.type === r.type ? 0.5 : 0)])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([x]) => x);
  const status = h('span', { class: 'rs-copied muted', role: 'status' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.href); status.textContent = 'Link copied'; } catch { status.textContent = 'Copy the address from the bar above'; }
  };
  return h('div', { class: 'rs-page rs-one' },
    h('p', { class: 'rs-crumbs' }, h('a', { href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }) }, `← ${tb.title}`)),
    h('article', { class: 'rs-detail' },
      cover(r.id, r.cover, t.tone),
      h('div', { class: 'rs-detail-text' },
        TypeChip(r.type),
        h('h1', {}, r.title),
        r.summary && h('p', { class: 'lede' }, r.summary),
        h('div', { class: 'rs-actions' },
          href ? h('a', { class: 'btn btn-primary', href, target: external ? '_blank' : null, rel: external ? 'noopener' : null }, icon(t.icon, 16), t.button, external ? h('span', { class: 'sr-only' }, ' (opens in a new tab)') : null)
            : h('span', { class: 'muted' }, 'This one isn’t open just now.'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: copy }, icon('copy', 15), 'Copy link'), status),
        h('dl', { class: 'rs-facts' },
          r.licence && [h('dt', {}, 'Licence'), h('dd', {}, r.licence)],
          r.level && [h('dt', {}, 'Level'), h('dd', {}, levelLabel(r.level))],
          r.audiences.length > 0 && [h('dt', {}, 'For'), h('dd', {}, r.audiences.join(', '))],
          r.topics.length > 0 && [h('dt', {}, 'Topics'), h('dd', {}, r.topics.map((x) => h('a', { class: 'rs-pill', href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug, topic: x }) }, x)))],
          [h('dt', {}, 'From'), h('dd', {}, ctx.docs.org.name)]))),
    related.length > 0 && h('section', { class: 'rs-section' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Related')),
      h('div', { class: 'rs-grid' }, related.map((x) => ResourceCard(x, ctx, tb)))));
}

export { RESOURCE_TYPES };
