import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Drawer } from '../ui/drawer.js';
import { QUADRANTS, ROLE_BY_ID, placed, suggestFromRoles, toPlace } from './roles.js';
import { t } from '../i18n/index.js';

/**
 * Power and interest (alpha 0.9, stage 3): a tray beside the board with the
 * map's actors on the classic grid, power going up and interest going right.
 * Drag a name to place it; it stays where you put it, for this map, and the
 * board itself doesn't move. Actors not yet placed wait in a row below;
 * "Place from roles" puts those with roles at a first guess.
 *
 * A name in the grid is a button: Enter or a click chooses that actor on the
 * board and closes the tray.
 */
export function PowerTray(ctx) {
  const { store, ops, mapView } = ctx;
  const body = h('div', { class: 'power-tray' });
  const drawer = Drawer({ title: t('mapper.mapper.powerAndInterest'), sub: t('mapper.powerTray.whoCanShapeThisWork'), body, wide: /** @type {any} */ ('xl'), onClose: () => store.removeEventListener('change', render) });

  const pick = (id) => { drawer.close(); mapView.select([id]); ctx.panel?.reveal('inspector'); };

  function chipFor(a, extra = {}) {
    const role = (a.roles ?? []).map((r) => ROLE_BY_ID[r]).find(Boolean);
    return h('button', { type: 'button', class: 'chip pi-chip', style: role ? `--bar:${role.color}` : null, 'data-id': a.id,
      title: t('mapper.power.dragTip', { name: `${a.label || t('mapper.untitled')}${a.roles?.length ? ` · ${a.roles.map((r) => ROLE_BY_ID[r]?.label).filter(Boolean).join(', ')}` : ''}` }),
      onpointerdown: (e) => drag(e, a), onclick: (e) => { if (!e.currentTarget.dataset.moved) pick(a.id); }, ...extra }, a.label || t('mapper.powerTray.untitled'));
  }

  let grid = null;
  function render() {
    const actors = Object.values(store.map.actors);
    const on = actors.filter(placed), off = actors.filter((a) => !placed(a));
    grid = h('div', { class: 'pi-grid', role: 'group', 'aria-label': t('mapper.powerTray.powerGoingUpInterestGoing') },
      QUADRANTS.map((q) => h('div', { class: `pi-quad ${q.id}` }, h('b', {}, q.label), h('small', {}, q.hint))),
      on.map((a) => chipFor(a, { style: `left:${a.interest * 100}%;bottom:${a.power * 100}%;${(a.roles ?? []).map((r) => ROLE_BY_ID[r]).find(Boolean) ? `--bar:${ROLE_BY_ID[a.roles.find((r) => ROLE_BY_ID[r])].color}` : ''}`, class: 'chip pi-chip placed' })));
    const guessable = off.filter((a) => suggestFromRoles(a.roles));
    body.replaceChildren(
      h('div', { class: 'pi-frame' },
        h('span', { class: 'pi-axis y' }, t('mapper.powerTray.power')),
        grid,
        h('span', { class: 'pi-axis x' }, t('mapper.powerTray.interest'))),
      h('section', { class: 'pi-waiting' },
        h('header', {}, h('b', {}, off.length ? t('mapper.powerTray.notPlacedYet', { n: off.length }) : t('mapper.powerTray.everyoneIsPlaced')),
          guessable.length > 0 && h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: placeFromRoles }, icon('spark', 14), t('mapper.powerTray.placeFromRoles', { n: guessable.length }))),
        off.length > 0 && h('div', { class: 'pi-row' }, off.map((a) => chipFor(a))),
        on.length > 0 && h('button', { type: 'button', class: 'btn btn-xs btn-ghost pi-clear', onclick: () => store.apply(ops.batch(on.map((a) => ops.updateActor(a.id, { power: null, interest: null })))) }, t('mapper.powerTray.takeEveryoneOffTheGrid'))),
    );
  }

  function placeFromRoles() {
    const list = Object.values(store.map.actors).filter((a) => !placed(a)).map((a) => [a, suggestFromRoles(a.roles)]).filter(([, g]) => g);
    // Spread the guesses a little, so names placed together don't sit on top of each other.
    store.apply(ops.batch(list.map(([a, g], i) => ops.updateActor(a.id, toPlace(g.power + ((i % 5) - 2) * 0.035, g.interest + ((i % 3) - 1) * 0.06)))));
  }

  function drag(e, a) {
    if (e.button !== 0) return;
    const chip = e.currentTarget;
    const start = { x: e.clientX, y: e.clientY };
    let ghost = null;
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      if (!ghost) {
        chip.dataset.moved = '1';
        ghost = chip.cloneNode(true);
        ghost.classList.add('pi-ghost');
        document.body.append(ghost);
        chip.classList.add('dragging');
      }
      ghost.style.left = `${ev.clientX}px`;
      ghost.style.top = `${ev.clientY}px`;
    };
    const up = (ev) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      if (!ghost) return;
      ghost.remove();
      setTimeout(() => delete chip.dataset.moved);
      const r = grid.getBoundingClientRect();
      const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (inside) store.apply(ops.updateActor(a.id, toPlace(1 - (ev.clientY - r.top) / r.height, (ev.clientX - r.left) / r.width)));
      else if (placed(a)) store.apply(ops.updateActor(a.id, { power: null, interest: null }));
      else chip.classList.remove('dragging');
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }

  // Keyboard: arrow keys nudge a placed name (Shift for bigger steps).
  body.addEventListener('keydown', (e) => {
    const id = e.target.closest?.('.pi-chip.placed')?.dataset.id;
    const a = id && store.map.actors[id];
    if (!a) return;
    const step = e.shiftKey ? 0.1 : 0.03;
    const d = { ArrowUp: [step, 0], ArrowDown: [-step, 0], ArrowRight: [0, step], ArrowLeft: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    store.apply(ops.updateActor(id, toPlace(a.power + d[0], a.interest + d[1])));
    body.querySelector(`.pi-chip.placed[data-id="${CSS.escape(id)}"]`)?.focus();
  });

  store.addEventListener('change', render);
  render();
  return drawer;
}
