import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { standIn, coverTone } from '../ui/standIn.js';
import { typeById, levelLabel, itemsOf, termsOf, filterItems, hrefOf, toolboxesOn, sectionsOf, manifestOf, accentOf, ONE_PAGER, ACCENTS, RESOURCE_TYPES, packNetworks, packPost, packIntent } from '../platform/resources.js';
import { ShareBar, qrSvg, copyText, shareToMastodon } from './share.js';

/**
 * Resources on a public site (Web, before beta): ?site=x&view=resources
 *
 *   view=resources                  one toolbox: that toolbox; several: the toolboxes as large cards, then the newest cards
 *   &toolbox=<slug>                 one toolbox: its one-pager, search and filters, its sections or thread, what's inside
 *     &q=&type=&topic=&aud=&level=  the search and filters, in the address, so a filtered view can be shared
 *     &sheet=1                      the one-pager as a sheet to print or save as PDF
 *   &res=<id>                       one resource: its card large, the button that opens it, what it's about
 *                                   (a social pack: one post per network, fitted to its length, to copy or post)
 *   &embed=1                        with &toolbox or &res: a small version for another site's frame (ResourcesEmbed)
 *
 * Every toolbox and card has a share bar (src/site/share.js) and, when the server sends the page,
 * a link preview (server/sharePage.js).
 *
 * Each toolbox wears its own look (stage 2: template, accent, type, masthead, cards, culture and
 * place, print), set in Web's toolbox designer and starting from the site's look.
 * A members portal shows its board-only toolboxes the same way, behind sign-in.
 * ctx = { doc (resources), docs (the site's documents), site, link(params), params, preview }
 */
export const RESOURCES_VIEW = 'resources';

/** The site's toolboxes, if it has any to show. */
export const resourcesOn = (doc, siteId, { drafts = false } = {}) => (doc ? toolboxesOn(doc, siteId, { drafts }) : []);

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
        h('span', { class: 'rs-card-level' }, levelLabel(r.level)),
        h('span', { class: 'rs-card-go' }, t.button, icon('chevronRight', 12)))));
}

/** A card as a row, for list sections and paths. */
function ResourceRow(r, ctx, toolbox) {
  const t = typeById[r.type] ?? typeById.link;
  return h('a', { class: 'rs-row', href: ctx.link({ view: RESOURCES_VIEW, toolbox: toolbox.slug, res: r.id }) },
    cover(r.id, r.cover, t.tone),
    h('span', { class: 'rs-row-text' },
      TypeChip(r.type),
      h('strong', { class: 'rs-card-title' }, r.title),
      r.summary && h('span', { class: 'rs-card-sum' }, r.summary)),
    h('span', { class: 'rs-card-go' }, t.button, icon('chevronRight', 12)));
}

/** The look's classes and colours, for the toolbox's own pages. */
export function lookAttrs(tb, extra = '') {
  const L = tb.look;
  const a = accentOf(L);
  const cls = ['rs-page', extra, `rs-tpl-${L.template}`, `rs-shape-${L.cards.shape}`, `rs-ratio-${L.cards.ratio.replace('/', 'x')}`, `rs-density-${L.cards.density}`,
    `rs-scale-${L.scale}`, `rs-track-${L.tracking}`, L.type !== 'site' && `rs-font-${L.type}`, !L.cards.summary && 'rs-no-sum', !L.cards.level && 'rs-no-level',
    !L.cards.button && 'rs-no-go', a && 'rs-accented', a && L.cards.chips === 'accent' && 'rs-chips-accent', L.culture.dividers && 'rs-dividers'].filter(Boolean).join(' ');
  return { class: cls, style: a ? `--rs-accent:${a.hex};--rs-accent-text:${a.text};--rs-accent-ink:${a.ink}` : null };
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

/** The page for ?view=resources (with or without &toolbox / &res / &sheet). */
export function ResourcesPage(ctx) {
  const { doc, site, params: p } = ctx;
  const boxes = resourcesOn(doc, site.id, { drafts: !!ctx.preview });
  if (!boxes.length) return { title: 'Resources', body: h('p', { class: 'empty' }, 'There are no resources here yet.') };
  if (p.res) {
    const r = doc.items[p.res];
    const tb = r && boxes.find((b) => b.id === r.toolboxId);
    if (!r || !tb || r.status !== 'published') return { title: 'Not found', body: h('p', { class: 'empty' }, 'That resource is not here.') };
    return { title: r.title, body: ResourcePage(r, tb, ctx) };
  }
  const one = p.toolbox ? boxes.find((b) => b.slug === p.toolbox) : boxes.length === 1 ? boxes[0] : null;
  if (p.toolbox && !one) return { title: 'Not found', body: h('p', { class: 'empty' }, 'That toolbox is not here.') };
  if (one && p.sheet === '1') return { title: `${one.title}: one-pager`, body: OnePagerSheet(one, ctx) };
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

/** The top of a toolbox's page, as its look says: the site's banner, its cover, a pattern, or words only. */
function Masthead(tb, ctx, { only }) {
  const L = tb.look;
  const a = accentOf(L);
  const eyebrow = only ? (tb.visibility === 'board' ? [icon('lock', 13), ' Members only'] : 'Resources') : h('a', { href: ctx.link({ view: RESOURCES_VIEW }) }, '← All toolboxes');
  const text = h('div', { class: 'site-hero-text' },
    h('p', { class: 'site-eyebrow' }, eyebrow),
    h('h1', {}, tb.title),
    (L.masthead.words || tb.summary) && h('p', {}, L.masthead.words || tb.summary),
    L.masthead.words && tb.summary && h('p', { class: 'rs-hero-sub' }, tb.summary));
  const kind = L.masthead.kind;
  if (kind === 'cover' && (L.masthead.image || tb.cover)) {
    return h('section', { class: 'rs-hero rs-hero-cover' },
      h('img', { class: 'rs-hero-art', src: L.masthead.image || tb.cover, alt: L.masthead.image ? L.masthead.alt : '' }), text);
  }
  if (kind === 'pattern') return h('section', { class: 'rs-hero rs-hero-pattern' }, h('img', { class: 'rs-hero-art', src: standIn(tb.id, a?.hex ?? coverTone(tb.id)), alt: '' }), text);
  if (kind === 'plain') return h('section', { class: 'rs-hero rs-hero-plain' }, text);
  return h('section', { class: 'site-hero rs-hero' }, text);
}

/** Words of welcome, the languages, the land or territory acknowledgement, and the org's own artwork with its credit. */
function Culture(tb) {
  const c = tb.look.culture;
  if (!c.welcome && !c.acknowledgement && !c.languages && !c.artwork) return null;
  return h('section', { class: 'rs-culture' },
    c.artwork && h('figure', { class: 'rs-art' }, h('img', { src: c.artwork, alt: c.artworkAlt }), c.artworkCredit && h('figcaption', {}, c.artworkCredit)),
    h('div', { class: 'rs-culture-text' },
      c.welcome && h('p', { class: 'rs-welcome' }, c.welcome),
      c.languages && h('p', { class: 'rs-langs' }, icon('globe', 13), ` In ${c.languages}`),
      c.acknowledgement && h('p', { class: 'rs-ack' }, c.acknowledgement)));
}

/** The one-pager, as the toolbox's front: who it's for, what it helps with, how to use it, who made it. */
function OnePager(tb, ctx, here) {
  const parts = ONE_PAGER.filter((f) => tb.onePager[f.id]);
  return h('section', { class: 'rs-about', 'aria-label': 'About this toolbox' },
    parts.length > 0 && h('dl', { class: 'rs-about-parts' }, parts.map((f) => h('div', {}, h('dt', {}, f.label), h('dd', {}, tb.onePager[f.id])))),
    h('div', { class: 'rs-about-actions' },
      h('a', { class: 'btn btn-sm', href: here({ sheet: '1' }) }, icon('filePdf', 15), 'The one-pager, to print or save as PDF'),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => downloadManifest(tb, ctx) }, icon('download', 15), 'What’s inside, as JSON')));
}

const abs = (href) => { try { return href ? new URL(href, location.href).href : null; } catch { return href; } };
const boxUrl = (tb, ctx) => abs(ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }));
const resUrl = (r, tb, ctx) => abs(ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug, res: r.id }));
const embedUrl = (url) => { const u = new URL(url); u.searchParams.set('embed', '1'); return u.href; };
const manifestFor = (tb, ctx) => manifestOf(ctx.doc, tb, { org: ctx.docs.org, url: boxUrl(tb, ctx), href: (r) => abs(hrefOf(r, ctx.docs, ctx.link)) });

/** Save the manifest as a JSON file. */
function downloadManifest(tb, ctx) {
  const m = manifestFor(tb, ctx);
  const url = URL.createObjectURL(new Blob([JSON.stringify(m, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `${tb.slug}-manifest-v${m.toolbox.version}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A thread: one numbered path, with ticks a visitor keeps on this device (nothing is sent anywhere). */
function Path(items, ctx, tb, key) {
  const store = `dashi.rs.done.${key}`;
  let done = new Set();
  try { done = new Set(JSON.parse(localStorage.getItem(store) ?? '[]')); } catch { /* private window: ticks last this visit only */ }
  const bar = h('span', { class: 'rs-progress-bar' }, h('i'));
  const label = h('span', { class: 'rs-progress-label' });
  const show = () => {
    const n = items.filter((r) => done.has(r.id)).length;
    label.textContent = `${n} of ${items.length} done`;
    bar.firstChild.style.width = `${items.length ? (n / items.length) * 100 : 0}%`;
  };
  const tick = (r) => h('label', { class: 'rs-tick' },
    h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: done.has(r.id), 'aria-label': `Done: ${r.title}`, onchange: (e) => {
      if (e.target.checked) done.add(r.id); else done.delete(r.id);
      try { localStorage.setItem(store, JSON.stringify([...done])); } catch { /* fine */ }
      show();
    } }), 'Done');
  show();
  return h('div', { class: 'rs-thread' },
    h('div', { class: 'rs-progress', role: 'status' }, label, bar),
    h('ol', { class: 'rs-path' }, items.map((r, i) => h('li', {}, h('span', { class: 'rs-step', 'aria-hidden': 'true' }, String(i + 1)), ResourceRow(r, ctx, tb), tick(r)))));
}

/** One section's cards, in its own view. */
function SectionView(sec, ctx, tb, shelf) {
  const view = shelf && sec.view === 'grid' ? 'carousel' : sec.view;
  if (view === 'path') return Path(sec.items, ctx, tb, `${tb.id}.${sec.id}`);
  if (view === 'list') return h('div', { class: 'rs-list' }, sec.items.map((r) => ResourceRow(r, ctx, tb)));
  return h('div', { class: view === 'carousel' ? 'rs-carousel' : 'rs-grid', tabindex: view === 'carousel' ? '0' : null, 'aria-label': view === 'carousel' ? `${sec.title || 'Resources'}, scroll sideways for more` : null },
    sec.items.map((r) => ResourceCard(r, ctx, tb)));
}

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
  const L = tb.look;
  const body = h('div', { class: 'rs-body', 'aria-live': 'polite' });
  const count = h('p', { class: 'rs-count muted', role: 'status' });
  const arranged = () => {
    if (tb.arrange === 'thread' || (tb.arrange === 'all' && L.template === 'path')) return [Path(all, ctx, tb, tb.id)];
    if (tb.arrange === 'sections') {
      return sectionsOf(tb, all).filter((sec) => sec.items.length).map((sec) => h('section', { class: 'rs-sec', style: sec.accent != null ? `--rs-sec:${ACCENTS[sec.accent]}` : null },
        sec.title && h('div', { class: 'rs-sec-head' }, h('h2', {}, sec.title), sec.intro && h('p', { class: 'muted' }, sec.intro)),
        SectionView(sec, ctx, tb, L.template === 'shelf')));
    }
    return [h('div', { class: `rs-grid${L.template === 'magazine' ? ' rs-magazine' : ''}` }, all.map((r) => ResourceCard(r, ctx, tb)))];
  };
  const draw = () => {
    const filtering = Object.values(state).some(Boolean);
    const shown = filterItems(all, { q: state.q, type: state.type, topic: state.topic, audience: state.aud, level: state.level });
    count.textContent = shown.length === all.length ? `${all.length} resource${all.length === 1 ? '' : 's'}` : `${shown.length} of ${all.length} resources`;
    if (!filtering) { body.replaceChildren(...arranged()); return; }
    body.replaceChildren(shown.length ? h('div', { class: 'rs-grid' }, shown.map((r) => ResourceCard(r, ctx, tb))) : h('p', { class: 'empty' }, 'Nothing matches that yet. Try fewer words, or clear a filter.'));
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
  return h('div', lookAttrs(tb),
    Masthead(tb, ctx, { only }),
    Culture(tb),
    OnePager(tb, ctx, here),
    !ctx.preview && ShareBar({ url: boxUrl(tb, ctx), title: tb.title, text: tb.summary || tb.title, embed: tb.visibility === 'public' ? embedUrl(boxUrl(tb, ctx)) : null, height: 560 }),
    h('div', { class: 'rs-tools' },
      h('label', { class: 'rs-search' }, icon('search', 16), search),
      chips.length > 0 && h('div', { class: 'rs-filters' }, chips),
      count),
    body,
    Inside(tb, ctx, all));
}

/** "What's inside": the manifest, as visitors read it, with its version and a JSON download. */
function Inside(tb, ctx, all) {
  if (!all.length) return null;
  const m = manifestFor(tb, ctx);
  return h('details', { class: 'rs-inside' },
    h('summary', {}, h('strong', {}, 'What’s inside'), h('span', { class: 'muted' }, ` · version ${m.toolbox.version}${m.toolbox.date ? `, ${m.toolbox.date}` : ''} · ${all.length} resource${all.length === 1 ? '' : 's'}`)),
    h('table', { class: 'rs-inside-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Resource'), h('th', {}, 'Type'), h('th', {}, 'Licence'), h('th', {}, 'From'))),
      h('tbody', {}, m.items.map((x) => h('tr', {}, h('td', {}, x.title), h('td', {}, x.typeLabel), h('td', {}, x.licence), h('td', {}, x.source))))),
    h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => downloadManifest(tb, ctx) }, icon('download', 14), `Download the manifest (JSON, version ${m.toolbox.version})`));
}

/**
 * The one-pager as one sheet (?sheet=1): the toolbox's cover, its four parts, what's inside, a QR
 * code back to the box, and the acknowledgement. The print window's "Save as PDF" makes the PDF.
 */
function OnePagerSheet(tb, ctx) {
  const L = tb.look;
  const a = accentOf(L);
  const all = itemsOf(ctx.doc, tb.id, { published: true });
  const m = manifestFor(tb, ctx);
  const url = boxUrl(tb, ctx);
  const qr = h('div', { class: 'rs-sheet-qr' });
  if (L.print.qr && url) qrSvg(url, `QR code that opens ${tb.title}`).then((svg) => qr.prepend(svg)).catch(() => qr.remove());
  const art = L.print.cover && (L.masthead.image || tb.cover);
  const sheet = h('article', { class: `rs-sheet paper-${L.print.paper}`, style: a ? `--rs-accent:${a.hex};--rs-accent-text:${a.text};--rs-accent-ink:${a.ink}` : null },
    h('style', {}, `@page { size: ${L.print.paper === 'a4' ? 'A4' : 'letter'}; margin: 0; }`),
    h('header', { class: 'rs-sheet-head' },
      art ? h('img', { class: 'rs-sheet-art', src: art, alt: L.masthead.image ? L.masthead.alt : '' }) : h('img', { class: 'rs-sheet-art', src: standIn(tb.id, a?.hex ?? coverTone(tb.id)), alt: '' }),
      h('div', { class: 'rs-sheet-title' },
        h('small', {}, ctx.docs.org.name),
        h('h1', {}, tb.title),
        (L.masthead.words || tb.summary) && h('p', {}, L.masthead.words || tb.summary))),
    L.culture.welcome && h('p', { class: 'rs-sheet-welcome' }, L.culture.welcome),
    h('div', { class: 'rs-sheet-parts' }, ONE_PAGER.filter((f) => tb.onePager[f.id]).map((f) => h('section', {}, h('h2', {}, f.label), h('p', {}, tb.onePager[f.id])))),
    h('div', { class: 'rs-sheet-low' },
      h('section', { class: 'rs-sheet-inside' }, h('h2', {}, 'What’s inside'),
        h('ul', {}, all.slice(0, 12).map((r) => h('li', {}, h('strong', {}, r.title), h('span', {}, ` · ${typeById[r.type]?.label ?? ''}`)))),
        all.length > 12 && h('p', { class: 'muted' }, `And ${all.length - 12} more in the toolbox.`)),
      L.print.qr && h('div', { class: 'rs-sheet-scan' }, qr, h('p', {}, 'Scan to open the toolbox'), h('small', {}, (url ?? '').replace(/^https?:\/\//, '')))),
    L.culture.acknowledgement && h('p', { class: 'rs-sheet-ack' }, L.culture.acknowledgement),
    h('footer', { class: 'rs-sheet-foot' }, `From ${ctx.docs.org.name} · Version ${m.toolbox.version}${m.toolbox.date ? `, ${m.toolbox.date}` : ''} · Each resource keeps its own licence.${L.culture.artwork && L.culture.artworkCredit ? ` Artwork: ${L.culture.artworkCredit}.` : ''}`));
  return h('div', { class: 'rs-sheet-wrap' },
    h('div', { class: 'rs-sheet-bar' },
      h('a', { href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }) }, `← ${tb.title}`),
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => print() }, icon('filePdf', 15), 'Print or save as PDF')),
    sheet);
}

function ResourcePage(r, tb, ctx) {
  const t = typeById[r.type] ?? typeById.link;
  const href = hrefOf(r, ctx.docs, ctx.link);
  const external = href && /^https?:/.test(href);
  const others = itemsOf(ctx.doc, tb.id, { published: true }).filter((x) => x.id !== r.id);
  const related = others.map((x) => [x, x.topics.filter((k) => r.topics.includes(k)).length + (x.type === r.type ? 0.5 : 0)])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([x]) => x);
  const url = resUrl(r, tb, ctx);
  const pack = r.ref.kind === 'pack' ? ctx.doc.packs?.[r.ref.id] : null;
  const section = tb.arrange === 'sections' && tb.sections.find((x) => x.id === r.sectionId);
  return h('div', lookAttrs(tb, 'rs-one'),
    h('p', { class: 'rs-crumbs' }, h('a', { href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }) }, `← ${tb.title}`), section ? h('span', { class: 'muted' }, ` · ${section.title}`) : null),
    h('article', { class: 'rs-detail' },
      cover(r.id, r.cover, t.tone),
      h('div', { class: 'rs-detail-text' },
        TypeChip(r.type),
        h('h1', {}, r.title),
        r.summary && h('p', { class: 'lede' }, r.summary),
        !pack && h('div', { class: 'rs-actions' },
          href ? h('a', { class: 'btn btn-primary', href, target: external ? '_blank' : null, rel: external ? 'noopener' : null }, icon(t.icon, 16), t.button, external ? h('span', { class: 'sr-only' }, ' (opens in a new tab)') : null)
            : h('span', { class: 'muted' }, 'This one isn’t open just now.')),
        pack && h('div', { class: 'rs-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => document.getElementById('rs-posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, icon(t.icon, 16), t.button)),
        !ctx.preview && ShareBar({ url, title: r.title, text: r.summary || r.title, embed: tb.visibility === 'public' ? embedUrl(url) : null }),
        h('dl', { class: 'rs-facts' },
          r.licence && [h('dt', {}, 'Licence'), h('dd', {}, r.licence)],
          r.level && [h('dt', {}, 'Level'), h('dd', {}, levelLabel(r.level))],
          r.audiences.length > 0 && [h('dt', {}, 'For'), h('dd', {}, r.audiences.join(', '))],
          r.topics.length > 0 && [h('dt', {}, 'Topics'), h('dd', {}, r.topics.map((x) => h('a', { class: 'rs-pill', href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug, topic: x }) }, x)))],
          [h('dt', {}, 'From'), h('dd', {}, ctx.docs.org.name)]))),
    pack && PackPosts(pack, r, ctx),
    related.length > 0 && h('section', { class: 'rs-section' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Related')),
      h('div', { class: 'rs-grid' }, related.map((x) => ResourceCard(x, ctx, tb)))));
}

/**
 * A social pack's posts, blog-style: the picture to post with, then one card per network, its
 * words fitted to that network's length, a count, Copy, and a button that opens a new post there
 * (Mastodon asks for the visitor's server; Instagram has no such page, so it's copy and paste).
 */
function PackPosts(pack, r, ctx) {
  const nets = packNetworks(pack);
  const picture = pack.cover && h('figure', { class: 'rs-pack-pic' },
    h('img', { src: pack.cover, alt: pack.coverAlt }),
    h('figcaption', {}, pack.coverAlt && h('span', { class: 'muted' }, pack.coverAlt),
      h('a', { class: 'btn btn-sm btn-ghost', href: pack.cover, download: `${r.id}-picture` }, icon('download', 14), 'Save the picture')));
  return h('section', { class: 'rs-pack', id: 'rs-posts', 'aria-label': 'Posts to share' },
    h('div', { class: 'section-head' }, h('h2', {}, 'Posts to share'), h('p', { class: 'muted' }, 'Each one is ready for its network. Copy it, or open a new post with it filled in. You post it from your own account.')),
    pack.intro && pack.intro !== r.summary && h('p', { class: 'rs-pack-intro' }, pack.intro),
    picture,
    nets.length ? h('div', { class: 'rs-pack-posts' }, nets.map((n) => PackCard(pack, n, ctx))) : h('p', { class: 'empty' }, 'No posts in this pack yet.'));
}

function PackCard(pack, n, ctx) {
  const post = packPost(pack, n.id);
  const status = h('span', { class: 'muted share-status', role: 'status' });
  const intent = packIntent(n.id, post.text, pack.link);
  const go = n.id === 'mastodon'
    ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => shareToMastodon(post.text) }, icon('share', 14), 'Post on Mastodon')
    : intent && h('a', { class: 'btn btn-sm btn-ghost', href: intent, target: '_blank', rel: 'noopener' }, icon('share', 14), `Post on ${n.label}`, h('span', { class: 'sr-only' }, ' (opens in a new tab)'));
  return h('article', { class: 'rs-pack-card', style: `--bar:${n.colour}` },
    h('header', {}, h('strong', {}, n.label), h('span', { class: `rs-pack-count${post.over ? ' over' : ''}` }, `${post.count} / ${post.limit}`)),
    h('p', { class: 'rs-pack-text' }, post.text),
    n.id === 'instagram' && h('small', { class: 'muted' }, 'Instagram needs the picture: save it, then paste these words with it.'),
    n.id === 'facebook' && h('small', { class: 'muted' }, 'Facebook fills in the link; paste the words above it.'),
    h('footer', {},
      h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => copyText(post.text, status, 'Post copied') }, icon('copy', 14), 'Copy'),
      !ctx.preview && go, status));
}

/**
 * The small version another site frames (&embed=1): one card, or a toolbox's first cards, each
 * opening the full page here in a new tab. No header, footer or banner.
 */
export function ResourcesEmbed(ctx) {
  const { doc, site, params: p } = ctx;
  const boxes = resourcesOn(doc, site.id).filter((b) => b.visibility === 'public');
  const out = (body) => h('div', { class: 'rs-embed' }, body,
    h('a', { class: 'rs-embed-from', href: ctx.link({ view: RESOURCES_VIEW }), target: '_blank', rel: 'noopener' }, `From ${ctx.docs.org.name}`, icon('chevronRight', 12)));
  if (p.res) {
    const r = doc.items[p.res];
    const tb = r && boxes.find((b) => b.id === r.toolboxId);
    if (!r || !tb || r.status !== 'published') return out(h('p', { class: 'empty' }, 'This resource isn’t shared any more.'));
    return out(h('div', lookAttrs(tb, 'rs-embed-one'), ResourceCard(r, ctx, tb)));
  }
  const tb = boxes.find((b) => b.slug === p.toolbox) ?? (boxes.length === 1 ? boxes[0] : null);
  if (!tb) return out(h('p', { class: 'empty' }, 'This toolbox isn’t shared any more.'));
  const all = itemsOf(doc, tb.id, { published: true });
  return out(h('div', lookAttrs(tb, 'rs-embed-box'),
    h('a', { class: 'rs-embed-title', href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }), target: '_blank', rel: 'noopener' }, h('strong', {}, tb.title), tb.summary && h('span', { class: 'muted' }, tb.summary)),
    h('div', { class: 'rs-grid' }, all.slice(0, 3).map((r) => ResourceCard(r, ctx, tb))),
    all.length > 3 && h('a', { class: 'btn btn-sm', href: ctx.link({ view: RESOURCES_VIEW, toolbox: tb.slug }), target: '_blank', rel: 'noopener' }, `See all ${all.length} in the toolbox`)));
}

export { RESOURCE_TYPES };
