import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openAssetChooser } from '../ui/AssetChooser.js';
import { ASSET_KINDS, kindById, resolveAsset, assetsUnder, groupAssets } from '../platform/assets.js';
import { NODE_TYPES, strategyOps } from '../platform/strategy.js';
import { t } from '../i18n/index.js';

/**
 * The asset toolbox for a task or workplan, and the roll-up of every asset
 * used beneath a workplan, goal, objective or plan. Assets show as small
 * tiles with a floating tooltip, or as a list (the choice is remembered).
 */
const VIEW_KEY = 'org-toolbox:asset-view';
const getView = () => { try { return localStorage.getItem(VIEW_KEY) ?? 'tiles'; } catch { return 'tiles'; } };
const setView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* per-viewer nicety only */ } };
let tipCount = 0;
export function AssetsPanel(ctx, n) {
  const { store } = ctx;
  const own = n.assets ?? [];
  const docs = { ...ctx.docs, strategy: store.doc };
  const add = () => openAssetChooser({
    docs,
    node: n,
    current: () => store.doc.nodes[n.id]?.assets ?? [],
    onPick: (asset) => store.apply(strategyOps.update(n.id, { assets: [...(store.doc.nodes[n.id].assets ?? []), asset] })),
  });
  const remove = (id) => store.apply(strategyOps.update(n.id, { assets: own.filter((a) => a.id !== id) }));

  const holdsOwn = n.type === 'task' || n.type === 'workplan';
  const below = n.type === 'task' ? [] : groupAssets(assetsUnder(store.doc, n.id).filter((u) => u.from.id !== n.id));

  const view = getView();
  const item = view === 'tiles' ? tile : row;
  const list = (children) => h('ul', { class: view === 'tiles' ? 'asset-tiles' : 'asset-list' }, children);

  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('h2', {}, n.type === 'task' ? t('plan.assets.toolbox') : holdsOwn ? t('plan.assets.forWorkplan') : t('plan.assets.usedInThis', { what: NODE_TYPES[n.type].label.toLowerCase() })),
      h('div', { class: 'panel-tools' },
        h('div', { class: 'join' }, [['tiles', t('plan.assets.tiles')], ['list', t('plan.blockEditor.list')]].map(([v, label]) =>
          h('button', { class: `btn btn-xs join-item${view === v ? ' btn-active' : ''}`, 'aria-pressed': String(view === v), onclick: () => { setView(v); ctx.render(); } }, label))),
        holdsOwn && h('button', { class: 'btn btn-sm', onclick: add }, icon('plus', 16), t('plan.assets.addAsset')))),
    holdsOwn && (own.length
      ? list(own.map((a) => item(a, docs, { remove: () => remove(a.id) })))
      : h('p', { class: 'muted' }, n.type === 'task'
        ? t('plan.assets.nothingYetAddTheActors')
        : t('plan.assets.nothingAtTheWorkplanLevel'))),
    below.length > 0 && h('div', { class: 'asset-groups' },
      n.type === 'workplan' && h('h2', {}, t('plan.assets.usedByTasksInThis')),
      ASSET_KINDS.map((k) => {
        const items = below.filter((g) => g.asset.kind === k.id);
        return items.length > 0 && [
          h('h3', {}, icon(k.icon, 16), `${k.label} (${items.length})`),
          list(items.map((g) => item(g.asset, docs, { from: g.from, select: ctx.select }))),
        ];
      })),
    !holdsOwn && !below.length && h('p', { class: 'muted' }, t('plan.assets.noAssetsYetAddThem')),
  );
}

/** Opens a file kept inline (a data: URL) in a new tab, as a real file. */
function openInline(e, asset) {
  if (!asset.dataUrl) return;
  e.preventDefault();
  fetch(asset.dataUrl).then((r) => r.blob()).then((b) => {
    const url = URL.createObjectURL(b);
    const w = window.open(url, '_blank', 'noopener');
    if (!w) { const a = document.createElement('a'); a.href = url; a.download = asset.label; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
}

/** A small icon tile; details float in a tooltip on hover or focus. */
function tile(asset, docs, { remove, from } = {}) {
  const r = resolveAsset(asset, docs);
  const external = r.href && !r.href.includes('.html');
  const tipId = `asset-tip-${++tipCount}`;
  const face = [
    icon(kindById[asset.kind]?.icon ?? 'doc', 22),
    h('span', { class: 'tile-label' }, r.label),
    from?.length > 1 && h('span', { class: 'tile-count', 'aria-hidden': 'true' }, `×${from.length}`),
  ];
  const attrs = { class: 'tile-face', 'aria-describedby': tipId };
  const tip = h('div', { class: 'tile-tip', role: 'tooltip', id: tipId },
    h('strong', {}, r.label),
    h('span', {}, `${kindById[asset.kind]?.label ?? asset.kind} · ${r.sub}`),
    from && h('span', {}, t('plan.assets.usedIn', { list: from.map((f) => f.title).join(', ') })));
  const faceEl = r.href
    ? h('a', { ...attrs, href: r.href, target: external ? '_blank' : null, rel: external ? 'noopener' : null, onclick: r.file ? (e) => openInline(e, asset) : null }, face)
    : h('span', { ...attrs, tabindex: '0' }, face);
  const li = h('li', { class: `asset-tile${r.missing ? ' missing' : ''}` }, faceEl, tip,
    remove && h('button', { class: 'tile-remove', title: t('plan.assets.removeFromToolbox'), 'aria-label': t('plan.assets.remove', { label: r.label }), onclick: remove }, '×'));
  // The tip floats on the page itself, so no panel or scroll box can hide it.
  let watch = null;
  const open = () => {
    document.body.append(tip);
    // Gone with its tile: a re-render can drop the tile while the mouse is on it.
    watch ??= new MutationObserver(() => { if (!li.isConnected) close(); });
    watch.observe(document.body, { childList: true, subtree: true });
    tip.classList.add('open');
    const box = faceEl.getBoundingClientRect();
    const w = tip.offsetWidth;
    const ht = tip.offsetHeight;
    const left = Math.max(8, Math.min(box.left + box.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = box.top - ht - 10 < 8;
    tip.classList.toggle('below', below);
    tip.style.left = `${left}px`;
    tip.style.top = `${below ? box.bottom + 10 : box.top - ht - 10}px`;
    tip.style.setProperty('--arrow-x', `${box.left + box.width / 2 - left}px`);
  };
  const close = () => { tip.classList.remove('open'); watch?.disconnect(); if (li.isConnected) li.append(tip); else tip.remove(); };
  li.addEventListener('mouseenter', open);
  li.addEventListener('mouseleave', close);
  li.addEventListener('focusin', open);
  li.addEventListener('focusout', close);
  li.addEventListener('click', close);
  return li;
}

function row(asset, docs, { remove, from, select } = {}) {
  const r = resolveAsset(asset, docs);
  const external = r.href && !r.href.endsWith('.html') && !r.href.includes('.html#');
  return h('li', { class: `asset${r.missing ? ' missing' : ''}` },
    icon(kindById[asset.kind]?.icon ?? 'doc', 18),
    h('div', { class: 'asset-text' },
      r.href
        ? h('a', { class: 'asset-label', href: r.href, target: external ? '_blank' : null, rel: external ? 'noopener' : null, onclick: r.file ? (e) => openInline(e, asset) : null }, r.label)
        : h('span', { class: 'asset-label' }, r.label),
      h('small', {}, r.sub)),
    from && h('span', { class: 'from' }, t('plan.assets.in'),
      from.map((f, i) => [i ? ', ' : '', h('button', { class: 'link-button', onclick: () => select(f.id) }, f.title)])),
    remove && h('button', { class: 'icon-button', title: t('plan.assets.removeFromToolbox'), 'aria-label': t('plan.assets.remove', { label: r.label }), onclick: remove }, '×'),
  );
}

/** An asset as a tile, for other plugins (the Planning Studio's lists). */
export { tile as assetTile };
