import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Drawer } from '../ui/drawer.js';
import { toast } from '../ui/Shell.js';
import { loadDoc, saveDoc, canWriteDoc } from '../platform/storage.js';
import { currentUser } from '../platform/session.js';
import { takeSnapshot, addSnapshot, compareMaps, snapDocName, FIELD_WORDS, MAX_SNAPSHOTS } from './snapshots.js';
import { boardNote } from './boardNote.js';
import { locale, t } from '../i18n/index.js';

const when = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : t('mapper.thenNowTray.now'));
const whenLong = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('mapper.thenNowTray.now'));

/** Save a snapshot of the map as it is now. Returns it, or null if it couldn't be kept. */
export function saveSnapshot(ctx, label = '') {
  const name = snapDocName(ctx.mapId);
  if (!canWriteDoc(name)) { toast(t('mapper.thenNowTray.youCanLookAtSnapshots'), 'error'); return null; }
  const snap = takeSnapshot(ctx.store.map, { label, by: currentUser(ctx.org)?.name ?? null });
  saveDoc(name, addSnapshot(loadDoc(name), snap));
  return snap;
}

/**
 * Then and now (alpha 0.9, stage 4), a tray from the side nav's Views:
 * save a dated snapshot of the map, and compare any snapshot with the map
 * now or with another snapshot. "Show on the board" closes the tray and
 * marks what's new and what changed; a note at the top of the board lists
 * what's gone, and Stop (or Escape) clears it.
 */
export function ThenNowTray(ctx) {
  const name = snapDocName(ctx.mapId);
  const body = h('div', { class: 'thennow' });
  const drawer = Drawer({ title: t('mapper.mapper.thenAndNow'), sub: t('mapper.thenNowTray.datedSnapshotsOfThisMap'), body, wide: true });
  let from = null, to = 'now';
  const list = () => loadDoc(name)?.list ?? [];
  const byId = (id) => (id === 'now' ? ctx.store.map : list().find((s) => s.id === id));

  function render() {
    const snaps = list();
    from ??= snaps[0]?.id ?? null;
    const labelIn = h('input', { class: 'input input-sm', placeholder: t('mapper.thenNowTray.whatsThisMomentOptional'), maxlength: 120, 'aria-label': t('mapper.thenNowTray.snapshotName') });
    const choice = (value, onchange, withNow) => h('select', { class: 'select select-sm', onchange: (e) => { onchange(e.target.value); render(); } },
      withNow && h('option', { value: 'now', selected: value === 'now' }, t('mapper.thenNowTray.theMapNow')),
      snaps.map((s) => h('option', { value: s.id, selected: s.id === value }, `${when(s.at)}${s.label ? ` · ${s.label}` : ''}`)));
    const parts = [
      h('section', { class: 'tn-save' },
        h('h3', {}, t('mapper.thenNowTray.saveASnapshot')),
        h('div', { class: 'tn-row' }, labelIn,
          h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !canWriteDoc(name), onclick: () => { const s = saveSnapshot(ctx, labelIn.value); if (s) { from = s.id; to = 'now'; toast(t('mapper.thenNowTray.snapshotSaved')); render(); } } }, icon('plus', 14), t('mapper.thenNowTray.save'))),
        h('small', { class: 'ip-hint' }, t('mapper.thenNowTray.keepsTheNamesPlacesRoles', { max: MAX_SNAPSHOTS }))),
    ];
    if (!snaps.length) {
      parts.push(h('p', { class: 'ip-hint' }, t('mapper.thenNowTray.noSnapshotsYetSaveOne')));
    } else {
      const older = byId(from), newer = byId(to);
      const d = older && newer ? compareMaps(older, newer) : null;
      const nameIn = (m, kind, id) => (kind === 'actor' ? m.actors[id]?.label : linkName(m, m.connectors[id])) || t('mapper.untitled');
      parts.push(
        h('section', { class: 'tn-compare' },
          h('h3', {}, t('mapper.thenNowTray.compare')),
          h('div', { class: 'tn-row' }, h('label', {}, t('mapper.thenNowTray.from'), choice(from, (v) => { from = v; }, false)), h('label', {}, t('mapper.thenNowTray.to'), choice(to, (v) => { to = v; }, true))),
          d && h('p', { class: 'tn-sum' }, h('b', {}, t('mapper.thenNowTray.new', { added: d.counts.added })), ' · ', h('b', {}, t('mapper.thenNowTray.changed', { changed: d.counts.changed })), ' · ', h('b', {}, t('mapper.thenNowTray.gone', { removed: d.counts.removed }))),
          d && h('div', { class: 'tn-lists' },
            group(t('mapper.thenNowTray.new2'), 'added', [...d.actors.added.map((id) => nameIn(d.after, 'actor', id)), ...d.connectors.added.map((id) => nameIn(d.after, 'link', id))]),
            group(t('mapper.thenNowTray.changed2'), 'changed', [...d.actors.changed.map((c) => `${nameIn(d.after, 'actor', c.id)} (${c.fields.map((f) => FIELD_WORDS[f]).join(', ')})`), ...d.connectors.changed.map((c) => `${nameIn(d.after, 'link', c.id)} (${c.fields.map((f) => FIELD_WORDS[f]).join(', ')})`)]),
            group(t('mapper.thenNowTray.gone2'), 'gone', [...d.actors.removed.map((id) => nameIn(d.before, 'actor', id)), ...d.connectors.removed.map((id) => nameIn(d.before, 'link', id))])),
          d && to === 'now' && h('button', { type: 'button', class: 'btn btn-sm', onclick: () => show(d, older) }, icon('eye', 14), t('mapper.thenNowTray.showOnTheBoard'))),
        h('section', { class: 'tn-list' }, h('h3', {}, t('mapper.thenNowTray.snapshots')),
          h('ul', {}, snaps.map((s) => h('li', {}, h('span', { class: 'chip tn-date' }, when(s.at)), h('span', {}, s.label || t('mapper.thenNowTray.untitledSnapshot'), h('small', {}, ` ${whenLong(s.at)}${s.by ? ` · ${s.by}` : ''} · ${t('mapper.snap.counts', { actors: t('mapper.count.actors', { n: Object.keys(s.actors).length }), links: t('mapper.count.links', { n: Object.keys(s.connectors).length }) })}`)))))));
    }
    body.replaceChildren(...parts);
  }

  function group(title, mark, names) {
    if (!names.length) return null;
    return h('div', { class: `tn-group ${mark}` }, h('h4', {}, h('span', { class: `mark-key ${mark}` }, title), ` ${names.length}`),
      h('ul', {}, names.slice(0, 40).map((n) => h('li', {}, n)), names.length > 40 && h('li', { class: 'ip-hint' }, t('mapper.thenNowTray.andMore', { num: String(names.length - 40) }))));
  }

  function show(d, older) {
    const marks = {};
    for (const id of [...d.actors.added, ...d.connectors.added]) marks[id] = 'added';
    for (const { id } of [...d.actors.changed, ...d.connectors.changed]) marks[id] = 'changed';
    drawer.close();
    ctx.mapView.mark(marks);
    const gone = d.actors.removed.map((id) => d.before.actors[id]?.label || t('mapper.untitled'));
    boardNote({
      text: [t('mapper.snap.since', { date: `${when(older.at)}${older.label ? ` (${older.label})` : ''}` }), gone.length && t(gone.length > 4 ? 'mapper.snap.goneMore' : 'mapper.snap.gone', { list: gone.slice(0, 4).join(', '), n: gone.length - 4 })].filter(Boolean).join('. '),
      key: [['added', t('mapper.thenNowTray.new2')], ['changed', t('mapper.thenNowTray.changed2')]],
      onStop: () => ctx.mapView.mark(null),
    });
  }

  render();
  return drawer;
}

function linkName(m, c) {
  if (!c) return null;
  const end = (dock) => (dock?.actorId ? m.actors[dock.actorId]?.label || t('mapper.untitled') : 'a floating end');
  return `${end(c.from)} → ${end(c.to)}${c.label ? ` “${c.label}”` : ''}`;
}
