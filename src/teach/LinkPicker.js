import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { gatherAssets, blankAssets } from '../platform/assetHub.js';
import { linkTo } from '../plugins.js';
import { LAB_EXPERIMENTS } from '../rhizome/labList.js';
import { t } from '../i18n/index.js';

/**
 * Linking things into a cartridge block (d, 2026-11-27): one picker over what the org already has,
 * the same things the Asset manager shows (stories, files, links, notes, ecosystem maps and actors,
 * library documents, podcast episodes and studio audio), plus slideshows, the strategy (plans,
 * objectives, work) and Rhizome Lab: its experiments and the org's saved console patches, so a course
 * can teach with them. A block keeps what's linked as its manifest, `b.assets`:
 *
 *   b.assets = [{ key, title, kind, icon, href }]   key = the Asset manager's key (assetHub keyOf),
 *                                                    'node:<id>' for strategy, title kept in case it goes
 *
 *   linkables(docs, plugins)  → [{ key, title, kind, icon, href, sub, group }]
 *   openLinkPicker({ items, current: () => Set(keys), onPick(item), only: [groups], single, start: group, title })
 */
export const GROUPS = [
  { id: 'show', label: t('learn.linkPicker.slideshowsAndEpisodes'), icon: 'music' },
  { id: 'asset', label: t('learn.linkPicker.assets'), icon: 'sec-assets' },
  { id: 'doc', label: t('learn.linkPicker.documents'), icon: 'book' },
  { id: 'map', label: t('learn.linkPicker.ecosystemMaps'), icon: 'sec-mapper' },
  { id: 'plan', label: t('learn.linkPicker.strategyAndWork'), icon: 'strategy' },
  { id: 'lab', label: t('learn.linkPicker.rhizomeLab'), icon: 'flask' },
];
const NODE_WORD = { framework: t('learn.linkPicker.framework'), plan: t('learn.linkPicker.plan'), goal: t('learn.linkPicker.goal'), objective: t('learn.linkPicker.objective'), strategy: t('learn.linkPicker.strategy'), workplan: t('learn.linkPicker.workPlan'), task: t('learn.linkPicker.task'), activity: t('learn.linkPicker.activity'), outcome: t('learn.linkPicker.outcome') };

export function linkables(docs, plugins) {
  const cards = gatherAssets(docs.assets ?? blankAssets(), docs, { plugins });
  const out = [];
  for (const c of cards) {
    if (c.missing || c.source === 'staff') continue;
    const slides = c.source === 'episode' && docs.podcasts?.episodes?.[c.ref?.id]?.slides?.length;
    const group = c.source === 'episode' || c.source === 'audio' ? 'show' : c.source === 'map' || c.source === 'actor' ? 'map' : c.source === 'library' ? 'doc' : 'asset';
    out.push({ key: c.key, title: c.title, kind: slides ? t('learn.cartridge.slideshow') : c.kindLabel, icon: slides ? 'image' : c.icon, href: c.href ?? null, sub: c.sub ?? c.description?.slice(0, 80) ?? '', group, ref: c.ref ?? null });
  }
  if (!plugins || plugins.has('strategy')) {
    for (const nd of Object.values(docs.strategy?.nodes ?? {})) {
      if (!nd?.title || nd.type === 'framework') continue;
      out.push({ key: `node:${nd.id}`, title: nd.title, kind: NODE_WORD[nd.type] ?? t('learn.linkPicker.strategy'), icon: 'strategy', href: linkTo('strategy', `#${nd.id}`), sub: nd.description?.slice(0, 80) ?? '', group: 'plan' });
    }
  }
  // Rhizome Lab: each experiment, and each saved console patch (it opens in the console, ready to run).
  if ((!plugins || plugins.has('rhizome')) && linkTo('rhizome')) {
    for (const x of LAB_EXPERIMENTS) out.push({ key: `lab:${x.id}`, title: x.name, kind: t('learn.cartridge.labExperiment'), icon: x.icon, href: linkTo('rhizome', x.href ?? `#lab/${x.id}`), sub: x.line, group: 'lab' });
    for (const p of Object.values(docs.rhizome?.labPatches ?? {})) out.push({ key: `labpatch:${p.id}`, title: p.name, kind: t('learn.linkPicker.labPatch'), icon: 'code', href: linkTo('rhizome', `#lab/console?run=${encodeURIComponent(p.cmd)}`), sub: p.note || p.cmd, group: 'lab' });
  }
  return out;
}

/** What a manifest entry keeps: enough to show it even if the thing is later removed. */
export const manifestEntry = (it) => ({ key: it.key, title: it.title, kind: it.kind, icon: it.icon, href: it.href ?? null });

export function openLinkPicker({ items, current = () => new Set(), onPick, only = null, single = false, start = null, title = t('learn.linkPicker.linkThingsToThisBlock') }) {
  const pool = only ? items.filter((it) => only.includes(it.group)) : items;
  const groups = GROUPS.filter((g) => pool.some((it) => it.group === g.id));
  let group = (groups.some((g) => g.id === start) ? start : groups[0]?.id) ?? null;
  let query = '';
  const dialog = h('dialog', { class: 'chooser tc-linker', 'aria-label': title });
  const list = h('div', { class: 'tc-linker-list', role: 'list' });
  const status = h('span', { class: 'chooser-status', role: 'status' });
  const tabs = h('div', { class: 'tc-linker-tabs', role: 'tablist' });
  const find = h('input', { type: 'search', class: 'input input-sm', placeholder: t('learn.linkPicker.searchEverything'), 'aria-label': t('learn.linkPicker.search'), oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } });
  const draw = () => {
    tabs.replaceChildren(...groups.map((g) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(!query && g.id === group), class: !query && g.id === group ? 'on' : '', onclick: () => { group = g.id; query = ''; find.value = ''; draw(); } },
      icon(g.icon, 15), h('span', {}, g.label), h('small', {}, String(pool.filter((it) => it.group === g.id).length)))));
    const used = current();
    const shown = (query ? pool.filter((it) => `${it.title} ${it.kind} ${it.sub ?? ''}`.toLowerCase().includes(query)) : pool.filter((it) => it.group === group)).slice(0, 300);
    list.replaceChildren(...(shown.length ? shown.map((it) => {
      const on = used.has(it.key);
      return h('div', { class: `tc-linker-row${on ? ' on' : ''}`, role: 'listitem' },
        h('span', { class: 'tc-linker-ic' }, icon(it.icon ?? 'file', 16)),
        h('span', { class: 'tc-linker-text' }, h('b', {}, it.title), h('small', {}, [it.kind, it.sub].filter(Boolean).join(' · '))),
        h('button', { type: 'button', class: `btn btn-xs${on ? ' btn-ghost' : ' btn-primary'}`, disabled: on && !single, onclick: () => {
          onPick(it);
          if (single) { dialog.close(); return; }
          status.textContent = t('learn.linkPicker.linked', { title: it.title });
          draw();
        } }, on ? (single ? t('learn.linkPicker.linkedNow') : t('learn.linkPicker.linked2')) : single ? t('learn.linkPicker.useThis') : t('learn.main.link')));
    }) : [h('p', { class: 'empty' }, query ? t('learn.linkPicker.nothingMatches') : t('learn.linkPicker.nothingHereYet'))]));
  };
  dialog.append(
    h('div', { class: 'chooser-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-square', 'aria-label': t('learn.linkPicker.close'), onclick: () => dialog.close() }, icon('close', 16))),
    h('div', { class: 'tc-linker-body' }, h('div', { class: 'tc-linker-side' }, find, tabs), h('div', { class: 'tc-linker-main' }, list)),
    h('div', { class: 'chooser-foot' }, status, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => dialog.close() }, t('learn.linkPicker.done'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  draw();
  dialog.showModal();
  find.focus();
}
