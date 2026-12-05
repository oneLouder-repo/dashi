import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { t } from '../i18n/index.js';
import { publicPlace } from '../place/model.js';
import { PublicMap } from '../site/publicMap.js';
import { embedSnippet } from '../platform/resources.js';
import { copyText } from '../site/share.js';
import { linkTo } from '../plugins.js';
import { WHEEL } from '../ui/wheel.js';

/**
 * Web → Map (d, 2026-12-05): the org's public Place map as a Web property.
 * What visitors see, which pages show it, a button that adds a map page to
 * a site, and the code that shows it on another website, a HubSpot page
 * included. Every way out uses the same embed view (site.html?…&map=…&embed=1).
 *
 * Web never changes the map: whether it is public, and which layers are, is
 * set in Place (each plugin keeps its own settings).
 *
 *   MapAdmin({ org, place, pages, siteUrl, newMapPage })
 *     place       the org's Place document (migrated)
 *     pages       every page, to find the ones that show a map
 *     newMapPage  (siteId) => make a map page on that site and open it
 */
const hex = (id) => WHEEL.find((w) => w.id === id)?.hex ?? '#56657f';
const MAP_RE = /^\[\[map:([\w-]+)\]\]$/m;

/** The pages that show a map, with the map each one shows. */
export function mapPages(pages) {
  return Object.values(pages).map((p) => ({ p, m: String(p.body ?? '').match(MAP_RE)?.[1] })).filter((x) => x.m);
}

/** The address another site frames: the map alone, on the org's own site. */
export function mapEmbedUrl(origin, siteId, mapId = 'place') {
  return `${origin}/site.html?${new URLSearchParams({ site: siteId, map: mapId, embed: '1' })}`;
}

export function MapAdmin({ org, place, pages, siteUrl, newMapPage }) {
  const publicSites = Object.values(org.sites ?? {}).filter((s) => s.visibility !== 'private');
  const layers = Object.values(place?.data ?? {}).filter((l) => l.public);
  const on = !!place?.publicMap;
  const head = h('header', { class: 'wm-head' },
    h('h2', {}, t('web.map.title')),
    h('p', { class: 'muted' }, t('web.map.intro')));

  const status = h('section', { class: 'wm-card' },
    h('div', { class: 'wm-status' },
      h('span', { class: `badge ${on ? 'badge-success' : 'badge-ghost'}` }, on ? t('web.map.isPublic') : t('web.map.isOff')),
      h('span', {}, on ? t('web.map.layersPublic', { n: layers.length }) : t('web.map.turnOnInPlace')),
      h('a', { class: 'btn btn-sm btn-ghost', href: linkTo('place', '#map') }, icon('mapTrifold', 14), t('web.map.openPlace'))),
    layers.length > 0 && h('ul', { class: 'wm-layers' }, layers.map((l) => h('li', {},
      h('span', { class: 'wm-swatch', style: `--c:${hex(l.colour)}` }), l.name, h('small', { class: 'muted' }, String(l.features.length))))));

  // Which pages show it, and a quick way to add one.
  const shown = mapPages(pages);
  const where = h('section', { class: 'wm-card' },
    h('h3', {}, t('web.map.onYourSites')),
    shown.length ? h('ul', { class: 'wm-pages' }, shown.map(({ p, m }) => h('li', {},
      h('a', { href: `#${p.id}` }, p.title),
      h('small', { class: 'muted' }, `${org.sites[p.siteId]?.name ?? '?'} · ${m === 'place' ? t('web.map.wholeMap') : (place.data[m]?.name ?? Object.values(place.data ?? {}).find((l) => l.group === m)?.name ?? m)}`),
      p.siteId && h('a', { class: 'btn btn-xs btn-ghost', href: siteUrl(p.siteId, { page: p.slug }), target: '_blank', rel: 'noopener' }, icon('export', 12), t('web.map.view')))))
      : h('p', { class: 'muted' }, t('web.map.noPagesYet')),
    publicSites.length > 0 && h('div', { class: 'wm-actions' }, publicSites.map((s) => h('button', { type: 'button', class: 'btn btn-sm', onclick: () => newMapPage(s.id) }, icon('plus', 14), t('web.map.addMapPage', { site: s.name })))));

  // The code for another website: the same embed view, framed.
  const embed = () => {
    if (!publicSites.length) return h('p', { class: 'muted' }, t('web.map.needPublicSite'));
    const siteSel = h('select', { class: 'select select-sm', 'aria-label': t('web.map.site') }, publicSites.map((s) => h('option', { value: s.id }, s.name)));
    const mapSel = h('select', { class: 'select select-sm', 'aria-label': t('web.map.which') },
      h('option', { value: 'place' }, t('web.map.wholeMap')), layers.map((l) => h('option', { value: l.id }, l.name)));
    const area = h('textarea', { class: 'textarea share-code', readonly: true, rows: 3, 'aria-label': t('web.map.code'), onfocus: (e) => e.target.select() });
    const status = h('span', { class: 'muted', role: 'status' });
    const draw = () => { area.value = embedSnippet(mapEmbedUrl(location.origin, siteSel.value, mapSel.value), `${org.name}: ${t('site.publicMap.mapTitle')}`, { height: 720, maxWidth: 0 }); };
    siteSel.onchange = draw;
    mapSel.onchange = draw;
    draw();
    return h('div', { class: 'wm-embed' },
      h('div', { class: 'wm-row' }, siteSel, mapSel),
      area,
      h('div', { class: 'wm-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => copyText(area.value, status, t('site.auto.share.codeCopied')) }, icon('copy', 14), t('site.auto.share.copyTheCode')), status),
      h('ol', { class: 'wm-howto' }, h('li', {}, t('web.map.hubspot1')), h('li', {}, t('web.map.hubspot2')), h('li', {}, t('web.map.hubspot3'))));
  };
  const elsewhere = h('section', { class: 'wm-card' },
    h('h3', {}, t('web.map.otherSites')),
    h('p', { class: 'muted' }, t('web.map.otherSitesIntro')),
    on ? embed() : h('p', { class: 'muted' }, t('web.map.turnOnInPlace')));

  const preview = on && layers.length > 0 && h('section', { class: 'wm-card wm-preview' },
    h('h3', {}, t('web.map.asVisitorsSee')),
    PublicMap(publicPlace(place), 'place', { link: () => '#' }));

  return h('div', { class: 'wm' }, head, status, where, elsewhere, preview);
}
