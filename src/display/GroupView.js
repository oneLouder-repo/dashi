import { Sprite } from '../core/Sprite.js';
import { t } from '../i18n/index.js';

const PAD = 22;

/** A labelled frame around a group's member actors. Click the frame or its tab to select the group. */
export class GroupView extends Sprite {
  interactive = true;
  kind = 'group';
  #selected = false;

  constructor(id) {
    super();
    this.id = id;
    this.node.classList.add('group');
    this.frame = this.draw('rect', { class: 'group-frame' });
    // Alpha 0.9 touch-up: the name is a Dashi chip, a small card with a colour bar on the right.
    this.tab = this.draw('rect', { class: 'group-tab', height: 22, rx: 4 });
    this.bar = this.draw('rect', { class: 'group-bar', width: 4, height: 14, rx: 1.5 });
    this.text = this.draw('text', { class: 'group-label' });
  }

  update(group, world) {
    const members = group.memberIds.map((id) => world.actors[id]).filter(Boolean);
    this.node.style.display = members.length ? '' : 'none';
    if (!members.length) return;
    const x0 = Math.min(...members.map((a) => a.x - a.w / 2)) - PAD;
    const y0 = Math.min(...members.map((a) => a.y - a.h / 2)) - PAD;
    const x1 = Math.max(...members.map((a) => a.x + a.w / 2)) + PAD;
    const y1 = Math.max(...members.map((a) => a.y + a.h / 2)) + PAD;
    for (const [k, v] of Object.entries({ x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 12 })) this.frame.setAttribute(k, v);
    const name = group.label || t('mapper.hoverCard.group');
    const tw = Math.max(60, name.length * 7.2 + 26);
    this.text.textContent = name;
    this.text.setAttribute('x', x0 + 9);
    this.text.setAttribute('y', y0 - 12);
    this.tab.setAttribute('x', x0);
    this.tab.setAttribute('y', y0 - 27);
    this.tab.setAttribute('width', tw);
    this.bar.setAttribute('x', x0 + tw - 9);
    this.bar.setAttribute('y', y0 - 23);
    this.bar.style.fill = group.color ?? '';
  }

  get selected() { return this.#selected; }
  set selected(v) {
    this.#selected = v;
    this.node.classList.toggle('selected', v);
  }
}
