import { h } from '../ui/dom.js';
import { mapLoops, numberLoops, loopName, SIGNS } from './loops.js';
import { t } from '../i18n/index.js';

const SVG = 'http://www.w3.org/2000/svg';
const ARROWS = new Set(['arrow', 'chevron']);
const KIND = { R: t('mapper.loopsPanel.reinforcing'), B: t('mapper.loopsPanel.balancing'), unsigned: t('mapper.loopsPanel.notYetSigned2') };

/**
 * The Loops section of the mapper's side nav (alpha 0.9, stage 2): every
 * feedback loop on the map, reinforcing (R) or balancing (B), shortest
 * first. Choose one to light it on the board (everything else dims, and an
 * R or B badge sits in its middle) and to give it a name and a note.
 *
 * A loop is read from the signs on its links (Inspector → Effect). Links
 * with an arrow but no sign can close a loop too; those loops are listed
 * apart, as not yet signed, so the list says what's still to do.
 */
export function LoopsPanel(el, ctx) {
  const { store, ops, mapView, stage } = ctx;
  el.classList.add('loops-panel');
  let lit = null; // the key of the loop lit on the board
  let loops = [];
  const badge = document.createElementNS(SVG, 'g');
  badge.setAttribute('class', 'loop-badge');
  badge.setAttribute('aria-hidden', 'true');
  stage.overlayLayer.node.append(badge);

  const directed = (c) => c.polarity === '+' || c.polarity === '-' || ARROWS.has(mapView.lens.typeById[c.type]?.end);

  function light(key) {
    lit = key;
    const loop = loops.find((l) => l.key === key);
    if (!loop) { lit = null; mapView.focus(null); badge.replaceChildren(); render(); return; }
    mapView.focus([...loop.actorIds, ...loop.connectorIds]);
    drawBadge(loop);
    render();
  }

  function drawBadge(loop) {
    const pts = loop.actorIds.map((id) => mapView.world.actors[id]).filter(Boolean);
    if (!pts.length || loop.kind === 'unsigned') { badge.replaceChildren(); return; }
    const x = pts.reduce((s, a) => s + a.x, 0) / pts.length, y = pts.reduce((s, a) => s + a.y, 0) / pts.length;
    // About the same size on screen at any zoom.
    const r = Math.min(70, Math.max(22, 20 / stage.scale)), R = r * 1.4, k = r / 26;
    const at = (deg) => [x + R * Math.cos((deg * Math.PI) / 180), y + R * Math.sin((deg * Math.PI) / 180)];
    const [x0, y0] = at(-80), [x1, y1] = at(220);
    // A circling arrow around the letter, the usual mark for a feedback loop.
    const head = at(220);
    const tip = `M ${head[0] - 7 * k} ${head[1] - 6 * k} L ${head[0]} ${head[1]} L ${head[0] + 8 * k} ${head[1] - 3 * k}`;
    badge.setAttribute('class', `loop-badge ${loop.kind}`);
    badge.innerHTML = `<circle cx="${x}" cy="${y}" r="${r}"/><path d="M ${x0} ${y0} A ${R} ${R} 0 1 1 ${x1} ${y1}"/><path d="${tip}"/><text x="${x}" y="${y + k}" style="font-size:${22 * k}px">${loop.kind}</text>`;
  }

  function row(loop) {
    const on = loop.key === lit;
    const name = loopName(store.map, loop);
    const saved = store.map.loops?.[loop.key] ?? {};
    return h('li', { class: `loop-row${on ? ' on' : ''}` },
      h('button', { type: 'button', class: 'loop-pick', 'aria-pressed': String(on), title: on ? t('mapper.loopsPanel.stopLightingIt') : t('mapper.loopsPanel.lightItOnTheBoard'), onclick: () => light(on ? null : loop.key) },
        h('span', { class: `chip loop-chip ${loop.kind}` }, loop.tag),
        h('span', { class: 'loop-text' }, h('span', { class: 'loop-name' }, name), h('small', {}, t('mapper.loopsPanel.actors', { kind: KIND[loop.kind], n: loop.actorIds.length })))),
      on && h('div', { class: 'loop-edit' },
        h('label', { class: 'ip-field' }, h('span', { class: 'ip-label' }, t('mapper.mapper.name')),
          h('input', { class: 'input input-sm w-full', value: saved.name ?? '', placeholder: loop.actorIds.map((id) => store.map.actors[id]?.label || t('mapper.untitled')).join(' → '),
            onchange: (e) => store.apply(ops.setLoop(loop.key, tidy({ ...saved, name: e.target.value.trim() }))) })),
        h('label', { class: 'ip-field' }, h('span', { class: 'ip-label' }, t('mapper.loopsPanel.note')),
          h('textarea', { class: 'textarea textarea-sm w-full', rows: 2, value: saved.note ?? '', placeholder: t('mapper.loopsPanel.whatDrivesItAndWhat'),
            onchange: (e) => store.apply(ops.setLoop(loop.key, tidy({ ...saved, note: e.target.value.trim() }))) })),
        loop.kind === 'unsigned' && h('small', { class: 'ip-hint' }, t('mapper.loopsPanel.giveEachLinkInIt'))),
    );
  }
  const tidy = (data) => (data.name || data.note ? Object.fromEntries(Object.entries(data).filter(([, v]) => v)) : null);

  function render() {
    if (el.contains(document.activeElement) && document.activeElement.matches('input, textarea')) return;
    const signed = loops.filter((l) => l.signed), open = loops.filter((l) => !l.signed);
    const r = signed.filter((l) => l.kind === 'R').length, b = signed.length - r;
    el.replaceChildren(
      !loops.length && h('p', { class: 'ip-hint' }, t('mapper.loopsPanel.noLoopsYetGiveLinks'), h('b', {}, '+'), ' ', SIGNS['+'].toLowerCase(), ', ', h('b', {}, '−'), ' ', SIGNS['-'].toLowerCase(), t('mapper.loopsPanel.whenAChainOfLinks')),
      signed.length > 0 && h('p', { class: 'ip-hint loop-sum' }, t('mapper.loopsPanel.reinforcingBalancing', { r, b })),
      signed.length > 0 && h('ul', { class: 'loop-list' }, signed.map(row)),
      open.length > 0 && h('details', { class: 'loop-open', open: !signed.length || open.some((l) => l.key === lit) },
        h('summary', {}, t('mapper.loopsPanel.notYetSigned', { n: open.length })),
        h('ul', { class: 'loop-list' }, open.map(row))),
      loops.length > 0 && h('p', { class: 'ip-hint' }, t('mapper.loopsPanel.anEvenNumberOfLinks')),
    );
  }

  let queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      loops = numberLoops(mapLoops(store.map, { directed }));
      const still = loops.find((l) => l.key === lit);
      if (lit && !still) light(null);
      else { if (still) drawBadge(still); render(); }
    });
  }
  store.addEventListener('change', refresh);
  stage.addEventListener('camera', () => { const l = lit && loops.find((x) => x.key === lit); if (l) drawBadge(l); });
  el.addEventListener('focusout', () => setTimeout(render));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lit) light(null); });
  refresh();
  return { light, get loops() { return loops; } };
}
