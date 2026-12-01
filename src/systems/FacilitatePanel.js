import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { isHosted, canWriteDoc } from '../platform/storage.js';
import { mapDocName } from '../platform/maps.js';
import { locale } from '../i18n/index.js';

/**
 * The Facilitate section of the mapper's side nav (alpha 0.9, stage 5).
 * Start a live session on this map; while it runs, the facilitator has
 * Follow me, Spotlight, Pause, timed rounds (add only, anonymous) and End.
 * Everyone else sees who's facilitating and can follow along or step out.
 */
export function FacilitatePanel(el, ctx, live) {
  el.classList.add('facilitate-panel');
  const at = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  let minutes = 5, addOnly = false, anonymous = false;

  function render() {
    if (!isHosted()) { el.replaceChildren(h('p', { class: 'ip-hint' }, 'Live sessions work on a Dashi server, where several people can have the map open at once.')); return; }
    const s = live.info;
    if (!live.active || !s) {
      const may = canWriteDoc(mapDocName(ctx.mapId)) && ctx.org && !document.body.classList.contains('read-only');
      el.replaceChildren(
        h('p', { class: 'ip-hint' }, 'Run a live session: everyone with this map open works on it together, and each change shows for the others within a second. No locks and no reloading.'),
        may && h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => live.start() }, icon('play', 14), 'Start a live session'));
      return;
    }
    if (!live.isFacilitator) {
      el.replaceChildren(
        h('p', { class: 'ip-title' }, h('span', { class: 'live-dot', 'aria-hidden': 'true' }), `Live with ${s.facilitator.name}`),
        h('p', { class: 'ip-hint' }, `Since ${at(s.startedAt)}. Your changes show for everyone straight away.`),
        s.follow && h('button', { type: 'button', class: 'btn btn-sm', 'aria-pressed': String(live.following), onclick: () => live.follow(!live.following) }, live.following ? 'Stop following' : 'Follow the facilitator'));
      return;
    }
    const sel = [...ctx.mapView.selection];
    const toggle = (on, label, onLabel, action, offAction, extra) => h('button', { type: 'button', class: `btn btn-sm${on ? ' btn-active' : ''}`, 'aria-pressed': String(!!on), onclick: () => live.control(on ? offAction : action, extra) }, on ? onLabel : label);
    const left = s.round ? Math.max(0, s.round.endsAt - Date.now()) : 0;
    el.replaceChildren(
      h('p', { class: 'ip-title' }, h('span', { class: 'live-dot', 'aria-hidden': 'true' }), `You’re facilitating · since ${at(s.startedAt)}`),
      h('div', { class: 'fac-grid' },
        toggle(s.follow, 'Follow me', 'Stop follow me', 'follow', 'unfollow'),
        s.spotlight
          ? h('button', { type: 'button', class: 'btn btn-sm btn-active', onclick: () => live.control('spotlight', { ids: [] }) }, 'Clear spotlight')
          : h('button', { type: 'button', class: 'btn btn-sm', disabled: !sel.length, title: sel.length ? 'Dim everything else for everyone' : 'Choose a note, link or group first', onclick: () => live.control('spotlight', { ids: spotIds(sel) }) }, 'Spotlight the selection'),
        toggle(s.frozen, 'Pause changes', 'Let changes in', 'freeze', 'thaw')),
      h('fieldset', { class: 'fac-round' },
        h('legend', {}, 'Timed round'),
        s.round && left > 0
          ? [h('p', { class: 'ip-hint' }, `Running${s.round.addOnly ? ', add only' : ''}${s.round.anonymous ? ', anonymous' : ''}. The timer is at the top of the board.`), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => live.control('endRound') }, 'End the round')]
          : [
            h('label', { class: 'fac-row' }, 'Minutes', h('select', { class: 'select select-xs', onchange: (e) => { minutes = Number(e.target.value); } }, [3, 5, 10, 15, 20, 30].map((m) => h('option', { value: m, selected: m === minutes }, String(m))))),
            h('label', { class: 'fac-row' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: addOnly, onchange: (e) => { addOnly = e.target.checked; } }), 'Add only (no moving or deleting others’ notes)'),
            h('label', { class: 'fac-row' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: anonymous, onchange: (e) => { anonymous = e.target.checked; } }), 'Anonymous (no one sees who added what, you included)'),
            h('button', { type: 'button', class: 'btn btn-sm', onclick: () => live.control('round', { minutes, addOnly, anonymous }) }, icon('timeline', 14), 'Start the round')]),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost fac-end', onclick: () => live.end() }, icon('close', 14), 'End the session'));
  }
  // A link or group spotlights its actors too.
  function spotIds(sel) {
    const m = ctx.store.map, out = new Set(sel);
    for (const id of sel) {
      const c = m.connectors[id];
      if (c) { if (c.from?.actorId) out.add(c.from.actorId); if (c.to?.actorId) out.add(c.to.actorId); }
      for (const a of m.groups?.[id]?.memberIds ?? []) out.add(a);
    }
    return [...out];
  }
  live.onChange = render;
  ctx.mapView.addEventListener('selection', () => { if (live.isFacilitator) render(); });
  render();
  return { render };
}
