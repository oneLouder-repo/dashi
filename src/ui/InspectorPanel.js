import { h, options } from './dom.js';
import { icon } from './icons.js';
import { ItemDetails } from './Inspector.js';
import { whereIs, linksOf, endName, groupsOf } from './mapInfo.js';
import { ROLES } from '../systems/roles.js';
import { whatIf } from '../systems/whatIf.js';
import { boardNote, stopBoardNote } from '../systems/boardNote.js';

/**
 * The Inspector section of the mapper's panel: edit whatever is selected
 * without leaving the board. An actor or agent shows its name and short
 * description (both show on its sticky note), its category and layer;
 * the longer details, links and the rest are in the larger details window
 * (More details, Enter, or double-click). With nothing selected it shows
 * the map itself.
 */
export function InspectorPanel(el, ctx) {
  const { store, ops, mapView } = ctx;
  el.classList.add('inspector-panel');

  const field = (label, control, hint) => h('label', { class: 'ip-field' }, h('span', { class: 'ip-label' }, label), control, hint && h('small', { class: 'ip-hint' }, hint));
  const input = (value, onchange, extra = {}) => h('input', { class: 'input input-sm w-full', value: value ?? '', onchange: (e) => onchange(e.target.value), ...extra });
  const area = (value, onchange, extra = {}) => h('textarea', { class: 'textarea textarea-sm w-full', rows: 3, value: value ?? '', onchange: (e) => onchange(e.target.value), ...extra });
  const select = (opts, value, onchange) => h('select', { class: 'select select-sm w-full', onchange: (e) => onchange(e.target.value) }, options(opts, value));
  const layerOpts = () => store.map.layers.map((l) => ({ id: l.id, label: l.name }));
  const more = () => h('button', { type: 'button', class: 'btn btn-sm btn-ghost ip-more', onclick: () => ItemDetails(ctx) }, icon('notePencil', 15), 'More details', h('kbd', { class: 'kbd kbd-xs' }, '↵'));

  function actor(a) {
    const lens = mapView.lens;
    const kind = a.kind ?? 'actor';
    const cats = lens.actorCategories.map((c) => ({ id: c.id, label: c.label }));
    if (!lens.categoryById[a.category]) cats.push({ id: a.category, label: `Unmapped (${a.category})` });
    const links = linksOf(store.map, lens, a.id);
    const groups = groupsOf(store.map, a.id);
    return [
      h('div', { class: 'ip-kind' },
        h('span', { class: `ip-swatch${kind === 'agent' ? ' agent' : ''}`, style: `background:${lens.categoryById[a.category]?.color ?? '#fff'}` }),
        h('div', { class: 'segmented ip-seg', role: 'group', 'aria-label': 'Actor or agent' },
          [['actor', 'Actor'], ['agent', 'Agent']].map(([id, label]) => h('button', { type: 'button', class: id === kind ? 'on' : '', 'aria-pressed': String(id === kind), onclick: () => id !== kind && store.apply(ops.updateActor(a.id, { kind: id })) }, label)))),
      field('Name', input(a.label, (v) => store.apply(ops.updateActor(a.id, { label: v.trim() })), { 'data-focus': 'name' })),
      field('Description', area(a.meta?.description, (v) => store.apply(ops.updateActor(a.id, { meta: { ...a.meta, description: v.trim() } })), { rows: 3, placeholder: 'A line or two: who they are, what they do', maxlength: 280 }), 'Shows on the sticky note.'),
      field('Category', select(cats, a.category, (v) => store.apply(ops.updateActor(a.id, { category: v })))),
      h('div', { class: 'ip-field' }, h('span', { class: 'ip-label', id: 'ip-roles' }, 'Roles'),
        h('div', { class: 'role-toggles', role: 'group', 'aria-labelledby': 'ip-roles' }, ROLES.map((r) => {
          const on = (a.roles ?? []).includes(r.id);
          return h('button', { type: 'button', class: 'chip role-chip', style: `--bar:${r.color}`, 'aria-pressed': String(on), title: r.hint,
            onclick: () => store.apply(ops.updateActor(a.id, { roles: on ? a.roles.filter((x) => x !== r.id) : [...(a.roles ?? []), r.id] })) }, r.label);
        }))),
      field('Layer', select(layerOpts(), a.layerId ?? store.map.layers[0]?.id, (v) => store.apply(ops.batch(ctx.actions.actorsToLayerOps([a.id], v))))),
      h('dl', { class: 'ip-facts' },
        h('dt', {}, 'Zone'), h('dd', {}, whereIs(lens, a)),
        h('dt', {}, 'Links'), h('dd', {}, links.length ? `${links.length} · ${links.slice(0, 3).map((l) => l.other?.label || 'floating').join(', ')}${links.length > 3 ? '…' : ''}` : 'None yet'),
        groups.length ? [h('dt', {}, 'Groups'), h('dd', {}, groups.map((g) => g.label).join(', '))] : null,
        a.meta?.notes ? [h('dt', {}, 'Details'), h('dd', { class: 'ip-clip' }, a.meta.notes)] : null),
      whatIfPart({ actorIds: [a.id] }, 'What if they left?'),
      more(),
    ];
  }

  function connector(c) {
    const lens = mapView.lens;
    const types = lens.connectorTypes.map((t) => ({ id: t.id, label: t.label }));
    if (!lens.typeById[c.type]) types.push({ id: c.type, label: `Unmapped (${c.type})` });
    return [
      h('p', { class: 'ip-title' }, icon('connect', 15), h('span', {}, endName(store.map, c.from), ' → ', endName(store.map, c.to))),
      field('Label', input(c.label, (v) => store.apply(ops.updateConnector(c.id, { label: v })), { 'data-focus': 'name' })),
      field('Type', select(types, c.type, (v) => store.apply(ops.updateConnector(c.id, { type: v })))),
      field('Strength', h('div', { class: 'ip-strength', role: 'radiogroup', 'aria-label': 'Strength, 1 to 5' }, [1, 2, 3, 4, 5].map((n) =>
        h('button', { type: 'button', role: 'radio', class: n === (c.strength ?? 3) ? 'on' : '', 'aria-checked': String(n === (c.strength ?? 3)), title: `Strength ${n}`, onclick: () => store.apply(ops.updateConnector(c.id, { strength: n })) }, String(n))))),
      field('Effect', h('div', { class: 'segmented ip-seg ip-effect', role: 'radiogroup', 'aria-label': 'Effect along this link' },
        [['', 'Not set'], ['+', '+ Same'], ['-', '− Opposite']].map(([id, label]) => {
          const on = (c.polarity ?? '') === id;
          return h('button', { type: 'button', role: 'radio', class: on ? 'on' : '', 'aria-checked': String(on), onclick: () => !on && store.apply(ops.updateConnector(c.id, { polarity: id || null })) }, label);
        })), c.polarity === '-' ? 'More here means less there. Loops use this sign.' : c.polarity === '+' ? 'More here means more there. Loops use this sign.' : 'For loops: does more here mean more there (+), or less (−)?'),
      field('Layer', select(layerOpts(), c.layerId ?? store.map.layers[0]?.id, (v) => store.apply(ops.updateConnector(c.id, { layerId: v })))),
      c.from?.actorId && c.to?.actorId && whatIfPart({ connectorIds: [c.id] }, 'What if this link broke?'),
      more(),
    ];
  }

  /*
   * What if… (alpha 0.9, stage 4): a preview of what the network loses if
   * this actor left or this link broke. The board marks it; nothing is deleted.
   */
  let asked = null; // the item whose what-if is showing
  function whatIfPart(drop, label) {
    const id = drop.actorIds?.[0] ?? drop.connectorIds[0];
    if (asked !== id) return h('button', { type: 'button', class: 'btn btn-sm btn-ghost ip-whatif-go', onclick: () => { showWhatIf(drop); asked = id; render(); } }, icon('eyeOff', 15), label);
    const r = whatIf(store.map, drop);
    const name = (x) => store.map.actors[x]?.label || 'Untitled';
    const cut = r.cutOff.flat();
    return h('div', { class: 'ip-whatif', role: 'status' },
      h('p', { class: 'ip-title' }, label),
      h('small', { class: 'ip-hint' }, 'A preview on the board. Nothing is deleted.'),
      h('ul', {},
        r.share != null && h('li', {}, r.share >= 0.05 ? h('span', {}, 'Sits on ', h('b', {}, `${Math.round(r.share * 100)}%`), ' of the shortest ways between others: a broker.') : 'Few others go through them to reach each other.'),
        h('li', {}, cut.length ? h('span', {}, h('b', {}, `${cut.length} cut off`), `: ${cut.slice(0, 6).map(name).join(', ')}${cut.length > 6 ? '…' : ''}`) : 'No one would be cut off from the rest.'),
        r.pairsLost > 0 && h('li', {}, `${r.pairsLost} pairs could no longer reach each other.`),
        drop.actorIds && h('li', {}, `${r.linksLost.length} links would go with them.`),
        r.carriers.length > 0 && h('li', {}, 'More would go through ', r.carriers.map((x) => name(x.id)).join(', '), '.')),
      h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => stopBoardNote() }, 'Stop the preview'));
  }
  function showWhatIf(drop) {
    const r = whatIf(store.map, drop);
    const marks = {};
    for (const x of [...(drop.actorIds ?? []), ...(drop.connectorIds ?? []), ...r.linksLost]) marks[x] = 'gone';
    for (const x of r.cutOff.flat()) marks[x] = 'cut';
    for (const x of r.carriers) marks[x.id] = 'carry';
    mapView.mark(marks);
    boardNote({ text: 'What if: a preview, nothing is deleted', key: [['gone', 'Gone'], ['cut', 'Cut off'], ['carry', 'Carries more']], onStop: () => { asked = null; mapView.mark(null); render(); } });
  }

  function group(g) {
    return [
      field('Group name', input(g.label, (v) => store.apply(ops.updateGroup(g.id, { label: v })), { 'data-focus': 'name' })),
      field('Description', area(g.description, (v) => store.apply(ops.updateGroup(g.id, { description: v })), { placeholder: 'Who they are and why they belong together' })),
      h('p', { class: 'ip-hint' }, `${g.memberIds.length} members: ${g.memberIds.map((id) => store.map.actors[id]?.label || 'Untitled').join(', ')}`),
      h('div', { class: 'ip-actions' },
        h('button', { type: 'button', class: 'btn btn-sm', title: 'Move the group, its actors and their connectors onto a new layer', onclick: () => ctx.actions.groupToLayer(g.id) }, 'Move to its own layer')),
      more(),
    ];
  }

  function several({ actorIds, connectorIds, groupIds }) {
    const n = actorIds.length + connectorIds.length + groupIds.length;
    return [
      h('p', { class: 'ip-title' }, `${n} selected`),
      h('p', { class: 'ip-hint' }, [actorIds.length && `${actorIds.length} actors`, connectorIds.length && `${connectorIds.length} connectors`, groupIds.length && `${groupIds.length} groups`].filter(Boolean).join(' · ')),
      actorIds.length > 1 && field('Move to layer', select([{ id: '', label: 'Choose a layer…' }, ...layerOpts()], '', (v) => v && store.apply(ops.batch(ctx.actions.actorsToLayerOps(actorIds, v))))),
      h('div', { class: 'ip-actions' },
        actorIds.length > 1 && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => ctx.actions.groupSelection() }, 'Group them'),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => ctx.actions.deleteSelection() }, icon('trash', 14), 'Delete')),
    ];
  }

  function nothing() {
    const entry = ctx.index.maps[ctx.mapId] ?? {};
    const map = store.map;
    const actors = Object.values(map.actors);
    return [
      h('p', { class: 'ip-title' }, icon('mapTrifold', 15), h('span', {}, entry.title || 'This map')),
      field('Map description', area(entry.description, (v) => ctx.actions.updateEntry({ description: v }), { rows: 3, placeholder: 'What this map is for, and who it is with' })),
      h('dl', { class: 'ip-facts' },
        h('dt', {}, 'Map type'), h('dd', {}, mapView.lens.name),
        h('dt', {}, 'On the map'), h('dd', {}, `${actors.filter((a) => a.kind !== 'agent').length} actors · ${actors.filter((a) => a.kind === 'agent').length} agents · ${Object.keys(map.connectors).length} links`),
        h('dt', {}, 'Layout'), h('dd', {}, ctx.actions.isTidied() ? 'Tidied for this map type' : 'As placed by hand')),
      h('p', { class: 'ip-hint' }, 'Select a sticky note, link or group to edit it here. Rest the pointer on one for a moment to see its card.'),
    ];
  }

  function render() {
    // Don't redraw under someone typing.
    if (el.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const sel = mapView.selectedItems();
    const n = sel.actorIds.length + sel.connectorIds.length + sel.groupIds.length;
    const parts = n > 1 ? several(sel)
      : sel.actorIds.length ? actor(store.map.actors[sel.actorIds[0]])
        : sel.connectorIds.length ? connector(store.map.connectors[sel.connectorIds[0]])
          : sel.groupIds.length ? group(store.map.groups[sel.groupIds[0]])
            : nothing();
    el.replaceChildren(...parts.flat(Infinity).filter(Boolean));
  }

  mapView.addEventListener('selection', () => { if (asked && !mapView.selection.has(asked)) stopBoardNote(); render(); });
  store.addEventListener('change', render);
  el.addEventListener('focusout', () => setTimeout(render));
  render();
  return { render, focusName: () => el.querySelector('[data-focus="name"]')?.focus() };
}
