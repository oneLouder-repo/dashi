import { t } from '../i18n/index.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { WHEEL } from '../ui/wheel.js';
import { baseStyle } from '../place/basemaps.js';
import { layersFor, featureName, boundsOf } from '../place/model.js';
import { ShareBar } from './share.js';

/**
 * The org's shared Place map on a public site (the example coalition's members
 * site, alpha 0.4): `[[map:place]]` shows every public layer, `[[map:<layer or group>]]`
 * just those. One dot per member community, its colours the networks it's in;
 * click one for its networks and a link to its community page. Under the map,
 * a key you can filter by and every community as a plain list, so the map is
 * never the only way in (screen readers, slow phones, no WebGL).
 *
 * MapLibre loads only when a page has a map, from the same vendor build as
 * Place (CSP-safe, its worker served from this site).
 */
const hex = (id) => WHEEL.find((w) => w.id === id)?.hex ?? '#56657f';

let loading = null;
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  loading ??= new Promise((resolve, reject) => {
    const css = h('link', { rel: 'stylesheet', href: 'vendor/maplibre/maplibre-gl.css' });
    const js = h('script', { src: 'vendor/maplibre/maplibre-gl-csp.js' });
    js.onload = () => { window.maplibregl.setWorkerUrl('vendor/maplibre/maplibre-gl-csp-worker.js'); resolve(window.maplibregl); };
    js.onerror = () => { loading = null; reject(new Error('map library did not load')); };
    document.head.append(css, js);
  });
  return loading;
}

/** Member communities: one entry per place (or per unmatched feature), with every layer it's in. */
export function membersOf(pub, layers) {
  const out = new Map();
  for (const l of layers) {
    for (const f of l.features) {
      if (!/Point/.test(f.geometry?.type ?? '')) continue;
      const [lng, lat] = f.geometry.coordinates;
      const name = featureName(f, l.nameCol);
      const key = f.properties?.placeId ?? `${name}@${lat},${lng}`;
      const m = out.get(key) ?? { key, placeId: f.properties?.placeId ?? null, name: pub.places[f.properties?.placeId]?.name ?? name, lat, lng, province: f.properties?.province ?? '', layers: [] };
      if (!m.layers.some((x) => x.layer.id === l.id)) m.layers.push({ layer: l, props: f.properties ?? {} });
      out.set(key, m);
    }
  }
  return [...out.values()];
}

/**
 * @param pub    publicPlace(doc): what visitors may see
 * @param id     'place', a layer id or a layer group
 * @param link   the site's link maker: link({ place: id }) opens a community page
 * @param focus  a place id to mark (its own community page)
 * @param share  a share bar under the map ({ url, embed }), with the code to show it on another site (a HubSpot page)
 */
export function PublicMap(pub, id, { link, focus = null, share = null }) {
  const layers = layersFor(pub, id);
  if (!pub || !layers.length) return null;
  const off = new Set();
  const members = membersOf(pub, layers);
  const mapEl = h('div', { class: 'pub-map-canvas', role: 'region', 'aria-label': t('site.auto.publicMap.mapOfMemberCommunitiesThe') });
  const note = h('p', { class: 'pub-map-note', hidden: true });
  const shown = () => members.filter((m) => m.layers.some((x) => !off.has(x.layer.id)));

  // The key: each layer, with how many communities are in it. Click one to show just that one; click it
  // again, or "All", to show every layer again. One rule, so a click never empties the map by surprise.
  const key = h('div', { class: 'pub-map-key', role: 'group', 'aria-label': t('site.auto.publicMap.networksOnTheMap') });
  const solo = () => (off.size === layers.length - 1 ? layers.find((l) => !off.has(l.id))?.id : null);
  const pick = (id) => {
    off.clear();
    if (id && solo() !== id) for (const l of layers) if (l.id !== id) off.add(l.id);
    drawKey(); drawList(); drawMarkers();
  };
  const drawKey = () => {
    const only = off.size ? solo() : null;
    key.replaceChildren(
      layers.length > 1 && h('button', { type: 'button', class: `pub-map-chip pub-map-all${off.size ? ' off' : ''}`, 'aria-pressed': String(!off.size), onclick: () => { off.clear(); drawKey(); drawList(); drawMarkers(); } }, t('site.publicMap.all')),
      ...layers.map((l) => h('button', {
        type: 'button', class: `pub-map-chip${off.has(l.id) ? ' off' : ''}${only === l.id ? ' on' : ''}`, 'aria-pressed': String(only === l.id), style: `--c:${hex(l.colour)}`,
        title: only === l.id ? t('site.publicMap.showAll') : t('site.publicMap.showOnly', { name: l.name }),
        onclick: () => (layers.length > 1 ? pick(l.id) : null),
      }, h('span', { class: 'pub-map-swatch' }), l.name, h('small', {}, String(members.filter((m) => m.layers.some((x) => x.layer.id === l.id)).length)))));
  };

  // Every community, by province: the map's text twin.
  const list = h('div', { class: 'pub-map-list' });
  const drawList = () => {
    const byProv = {};
    for (const m of shown()) (byProv[m.province || 'Elsewhere'] ??= []).push(m);
    list.replaceChildren(h('details', {},
      h('summary', {}, icon('listBullets', 15), t('site.auto.publicMap.everyCommunityOnTheMap', { length: shown().length })),
      h('div', { class: 'pub-map-provs' }, Object.entries(byProv).sort(([a], [b]) => a.localeCompare(b)).map(([prov, ms]) => h('section', {},
        h('h4', {}, prov),
        h('ul', {}, ms.sort((a, b) => a.name.localeCompare(b.name)).map((m) => h('li', {},
          m.placeId ? h('a', { href: link({ place: m.placeId }) }, m.name) : h('span', {}, m.name),
          h('span', { class: 'pub-map-dots' }, m.layers.map((x) => h('span', { class: 'pub-map-swatch', style: `--c:${hex(x.layer.colour)}`, title: x.layer.name })))))))))));
  };

  let map = null;
  let markers = [];
  // Satellite photos by default; "Map" switches to the org's own base (its drawn map, say). If the photos
  // don't load (offline, a blocked tile host), the org's base takes over once, quietly.
  const ownBase = pub.basemap && pub.basemap !== 'satellite' ? pub.basemap : 'drawn';
  let base = pub.publicBase ?? 'satellite';
  const baseBtns = h('div', { class: 'pub-map-bases', role: 'group', 'aria-label': t('site.publicMap.baseChoice') });
  const setBase = (b) => {
    if (b === base) return;
    base = b;
    if (map) map.setStyle(baseStyle(base, { drawn: pub.drawn }));
    drawBases();
  };
  const drawBases = () => baseBtns.replaceChildren(...[['satellite', t('site.publicMap.baseSatellite')], [ownBase, t('site.publicMap.baseMap')]]
    .map(([b, label]) => h('button', { type: 'button', class: base === b ? 'on' : '', 'aria-pressed': String(base === b), onclick: () => setBase(b) }, label)));
  drawBases();

  // Find a member: by name, town, province, network or community of practice. Picking one shows it.
  const fold = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const haystack = (m) => fold([m.name, m.province, ...m.layers.flatMap((x) => [x.layer.name, x.props.place, x.props.cops])].join(' '));
  const findIn = h('input', { type: 'search', class: 'pub-map-find-input', placeholder: t('site.publicMap.find'), 'aria-label': t('site.publicMap.find'), autocomplete: 'off' });
  const findList = h('ul', { class: 'pub-map-find-list', hidden: true });
  const reveal = (m) => {
    findList.hidden = true;
    findIn.value = '';
    if (!shown().includes(m)) { off.clear(); drawKey(); drawList(); drawMarkers(); }
    if (!map) return;
    // Open the pop-up once the map has stopped, so it picks the side with room (it can be tall).
    map.once('moveend', () => { const mk = markerOf.get(m.key); if (mk && !mk.getPopup().isOpen()) mk.togglePopup(); });
    map.easeTo({ center: [m.lng, m.lat], zoom: Math.max(map.getZoom(), 5.5), offset: [0, 140], duration: 700 });
  };
  findIn.addEventListener('input', () => {
    const words = fold(findIn.value).split(/\s+/).filter(Boolean);
    const hits = words.length ? members.filter((m) => words.every((w) => haystack(m).includes(w))).slice(0, 8) : [];
    findList.hidden = !words.length;
    findList.replaceChildren(...(hits.length
      ? hits.map((m) => h('li', {}, h('button', { type: 'button', onclick: () => reveal(m) }, h('b', {}, m.name), h('small', {}, [m.layers[0]?.props.place, m.layers.map((x) => x.layer.name).join(', ')].filter(Boolean).join(' · ')))))
      : [h('li', { class: 'pub-map-find-none' }, t('site.publicMap.noMatch'))]));
  });
  findIn.addEventListener('keydown', (e) => { if (e.key === 'Escape') { findList.hidden = true; findIn.blur(); } if (e.key === 'Enter') findList.querySelector('button')?.click(); });
  const finder = h('div', { class: 'pub-map-find', role: 'search' }, icon('search', 14), findIn, findList);
  const dot = (m) => {
    const cols = m.layers.filter((x) => !off.has(x.layer.id)).map((x) => hex(x.layer.colour));
    const fill = cols.length > 1 ? `conic-gradient(${cols.map((c, i) => `${c} ${(i / cols.length) * 360}deg ${((i + 1) / cols.length) * 360}deg`).join(', ')})` : cols[0];
    return h('button', { type: 'button', class: `pub-map-dot${focus && m.placeId === focus ? ' on' : ''}`, style: `--fill:${fill}`, 'aria-label': `${m.name}: ${m.layers.map((x) => x.layer.name).join(', ')}` },
      h('span', { class: 'pub-map-label' }, m.name));
  };
  // A member org's own words and where its listing comes from (Place features may carry `about`, `cops` and `url`).
  const first = (m, k) => m.layers.map((x) => x.props[k]).find((v) => typeof v === 'string' && v.trim());
  const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
  const popup = (m) => h('div', { class: 'pub-map-pop' },
    h('strong', {}, m.name), m.province && h('small', {}, m.province),
    h('ul', {}, m.layers.map((x) => h('li', {}, h('span', { class: 'pub-map-swatch', style: `--c:${hex(x.layer.colour)}` }), x.layer.name,
      x.props.basis && h('em', {}, x.props.basis),
      x.props.cops && h('span', { class: 'pub-map-cops' }, x.props.cops)))),
    first(m, 'about') && h('p', { class: 'pub-map-about' }, first(m, 'about')),
    safeUrl(first(m, 'url')) && h('a', { href: safeUrl(first(m, 'url')), target: '_blank', rel: 'noopener' }, t('site.publicMap.source')),
    m.placeId && h('a', { href: link({ place: m.placeId }) }, t('site.auto.publicMap.seeThisCommunity')));
  const markerOf = new Map();
  function drawMarkers() {
    if (!map) return;
    markers.forEach((mk) => mk.remove());
    markerOf.clear();
    markers = shown().map((m) => {
      const el = dot(m);
      const mk = new window.maplibregl.Marker({ element: el }).setLngLat([m.lng, m.lat])
        .setPopup(new window.maplibregl.Popup({ offset: 10, closeButton: true, maxWidth: '280px', className: 'pub-map-popup' }).setDOMContent(popup(m)))
        .addTo(map);
      markerOf.set(m.key, mk);
      return mk;
    });
  }

  const start = async () => {
    try {
      const gl = await loadMapLibre();
      const v = pub.view;
      map = new gl.Map({
        container: mapEl,
        style: baseStyle(base, { drawn: pub.drawn }),
        center: v ? [v.lng, v.lat] : [-96, 56], zoom: v?.zoom ?? 3,
        attributionControl: { compact: true }, dragRotate: false, cooperativeGestures: true, renderWorldCopies: false,
      });
      map.addControl(new gl.NavigationControl({ showCompass: false }), 'bottom-right');
      let fellBack = false;
      map.on('error', (e) => {
        if (base === 'satellite' && !fellBack && /tile|fetch|Failed|load|Forbidden|40\d|AJAX/i.test(String(e?.error?.message ?? ''))) { fellBack = true; setBase(ownBase); }
      });
      const zoomClass = () => mapEl.classList.toggle('distant', map.getZoom() < (v?.labelZoom ?? 6));
      map.on('zoom', zoomClass);
      zoomClass();
      map.once('load', () => {
        // A layer or group map frames its own communities.
        if (id !== 'place' && members.length > 1) {
          const b = boundsOf(members);
          if (b) map.fitBounds(b, { padding: 40, maxZoom: v?.regionZoom ?? 6, duration: 0 });
        }
      });
      drawMarkers();
      // Keep the canvas the size of its box (a page that reflows, a phone turned).
      new ResizeObserver(() => map.resize()).observe(mapEl);
    } catch {
      note.hidden = false;
      note.textContent = t('site.auto.publicMap.theMapCouldntLoadIn');
      mapEl.hidden = true;
    }
  };
  // Start once the page has put the map in place (MapLibre needs its size).
  requestAnimationFrame(() => { if (mapEl.isConnected) start(); else setTimeout(start, 50); });

  drawKey();
  drawList();
  const bar = share ? ShareBar({ url: share.url, title: t('site.publicMap.mapTitle'), embed: share.embed, height: 720, maxWidth: 0 }) : null;
  return h('figure', { class: 'pub-map' }, key, h('div', { class: 'pub-map-frame' }, mapEl, finder, baseBtns), note, list, bar);
}
