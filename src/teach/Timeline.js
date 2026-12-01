/**
 * Teach's timeline (eLearning stage 1): a DAW turned towards a calendar.
 * Track headers on the left, a ruler of real dates across the top (weeks,
 * today marked), the phases shaded behind, a load meter and a pace lane,
 * and blocks as coloured clips. Drag a clip to move it to another day or
 * track, drag its right edge to stretch it, click it to edit it. Block
 * types dropped from the palette land where they're dropped.
 *
 *   Timeline({ cartridge, issues, ppd, today, selected, picked, onChange, onOpen, onAdd, onPace, onTrack, onPick, onStream, onAddStream })
 *
 * There's always ROOM days of space before the pre-start and after the
 * post-end. Linked blocks (a stream) move together; Alt-drag moves one on its
 * own. Shift-click picks blocks to link into a new stream.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { AiMark } from '../learning/aiMark.js';
import { phases, dateOf, dayOf, shortDate, weekLoad, blockType, isAiBlock, trackKind, moveBlock, resizeBlock, blockEnd, ROOM, streamSpan, streamBlocks, moveStream } from '../learning/cartridge.js';
import { bestInk, issuesFor } from '../learning/checks.js';
import { t } from '../i18n/index.js';

export const HEAD_WIDTH = 224;
export const ZOOMS = [{ id: 'fit', label: t('learn.timeline.fit'), ppd: null }, { id: 'term', label: t('learn.timeline.term'), ppd: 12 }, { id: 'month', label: t('learn.timeline.month'), ppd: 20 }, { id: 'week', label: t('learn.timeline.week'), ppd: 34 }, { id: 'day', label: t('learn.timeline.day'), ppd: 56 }];
const ROW = 30;       // one row of clips
const PAD = 7;        // above and below the clips in a track
const HEAD = 224;     // the track headers' width

/** Rows for a track's blocks, so overlapping ones stack instead of hiding each other. */
function stack(blocks) {
  const ends = [];
  const rowOf = {};
  for (const b of [...blocks].sort((x, y) => x.start - y.start || y.length - x.length)) {
    let r = ends.findIndex((e) => e <= b.start);
    if (r < 0) { r = ends.length; ends.push(0); }
    ends[r] = blockEnd(b);
    rowOf[b.id] = r;
  }
  return { rowOf, rows: Math.max(1, ends.length) };
}

export function Timeline({ cartridge: c, issues = [], ppd = 20, today = new Date().toISOString().slice(0, 10), selected = null, picked = new Set(), canEdit = true, onChange, onOpen, onAdd, onPace, onTrack, onPick, onStream, onAddStream }) {
  const ph = phases(c);
  const from = ph[0].from - ROOM;
  const to = ph.at(-1).to + ROOM;
  const days = to - from;
  const width = days * ppd;
  const x = (day) => (day - from) * ppd;
  const t0 = dayOf(c.run.start, today);
  const promise = (Number(c.hoursPerWeek) || 3) * 60;

  // The ruler: weeks from day 0, the pre-start counted back.
  const ticks = [];
  for (let d = Math.ceil(from / 7) * 7; d < to; d += 7) ticks.push(d);
  const ruler = h('div', { class: 'tl-ruler', style: `width:${width}px` },
    [{ id: 'room', label: t('learn.timeline.roomBefore'), from, to: ph[0].from }, ...ph, { id: 'room', label: t('learn.timeline.roomAfter'), from: ph.at(-1).to, to }].map((p) => h('div', { class: `tl-phase-label p-${p.id}`, style: `left:${x(p.from)}px;width:${(p.to - p.from) * ppd}px` }, p.label)),
    ticks.map((d) => h('div', { class: 'tl-tick', style: `left:${x(d)}px` },
      h('b', {}, d < 0 ? t('learn.tpl.weeksBefore', { n: Math.abs(d / 7) }) : d >= c.span.length ? t('learn.tpl.weeksAfter', { n: (d - c.span.length) / 7 + 1 }) : t('learn.tpl.wk', { n: d / 7 + 1 })),
      h('span', {}, shortDate(dateOf(c.run.start, d))))),
    t0 >= from && t0 < to ? h('div', { class: 'tl-today-tag', style: `left:${x(t0) + ppd / 2}px` }, t('learn.timeline.today')) : null);

  // The load meter: a bar per week of learner effort, against the hours promised.
  const loads = weekLoad(c);
  const meter = h('div', { class: 'tl-meter', style: `width:${width}px`, 'aria-label': t('learn.timeline.learnerHoursPerWeek') },
    loads.map((w) => {
      if (w.week === 0) return null;
      const left = x((w.week - 1) * 7);
      if ((w.week - 1) * 7 >= to) return null;
      const pct = Math.min(1, w.minutes / (promise * 1.6));
      const level = w.minutes > promise * 1.5 ? 'hot' : w.minutes > promise * 1.15 ? 'warm' : 'ok';
      return h('div', { class: `tl-load ${level}`, style: `left:${left + 3}px;width:${7 * ppd - 6}px`, title: t('learn.timeline.weekAboutHoursPromised', { week: w.week, num: String(Math.round(w.minutes / 6) / 10), hoursPerWeek: c.hoursPerWeek }) },
        h('i', { style: `width:${Math.max(2, pct * 100)}%` }), h('span', {}, `${Math.round(w.minutes / 6) / 10} h`));
    }));

  // The pace lane: notes on days.
  const pace = h('div', { class: 'tl-pace', style: `width:${width}px` },
    (c.pace ?? []).map((p) => h('button', { type: 'button', class: `tl-flag to-${p.to}`, style: `left:${x(p.day)}px`, title: `${shortDate(dateOf(c.run.start, p.day))}: ${p.text}`, onclick: () => onPace?.(p.id) },
      icon(p.send === 'email' ? 'mail' : 'flag', 12), h('span', {}, p.text))));
  if (canEdit) pace.addEventListener('dblclick', (e) => { if (e.target === pace) onPace?.(null, Math.floor(e.offsetX / ppd) + from); });

  // The streams lane: one bar per stream, from its first block to its last. Drag it to move them all.
  const streams = Object.values(c.streams ?? {});
  const streamLane = h('div', { class: 'tl-streams', style: `width:${width}px` },
    streams.map((st) => {
      const sp = streamSpan(c, st.id);
      if (!sp) return null;
      const n = streamBlocks(c, st.id).length;
      const ai = streamBlocks(c, st.id).filter(isAiBlock).length;
      const bar = h('div', { class: 'tl-stream', 'data-sid': st.id, style: `left:${x(sp.start) + 1}px;width:${(sp.end - sp.start) * ppd - 2}px;--tone:${st.tone}`, tabindex: '0', role: 'button',
        title: t('learn.timeline.linkedBlocksDragToMove', { name: st.name, num: n }), 'aria-label': t('learn.timeline.packBlocks', { name: st.name, num: n }) },
      icon('link', 12), h('span', {}, st.name), ai ? AiMark({ size: 11, count: ai }) : null, h('small', {}, String(n)));
      bar.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onStream?.(st.id); }
        if (canEdit && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); onChange?.(moveStream(c, st.id, e.key === 'ArrowRight' ? 1 : -1), null); }
      });
      bar.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const sx = e.clientX;
        let moved = false;
        bar.setPointerCapture(e.pointerId);
        const members = () => [bar, ...document.querySelectorAll(`.tl-clip[data-stream="${st.id}"]`)];
        const move = (ev) => {
          const dx = ev.clientX - sx;
          if (!moved && Math.abs(dx) < 4) return;
          if (!canEdit) return;
          moved = true;
          for (const el of members()) { el.classList.add('dragging'); el.style.transform = `translateX(${Math.round(dx / ppd) * ppd}px)`; }
        };
        const done = () => {
          bar.removeEventListener('pointermove', move);
          bar.removeEventListener('pointerup', up);
          bar.removeEventListener('pointercancel', cancel);
        };
        const reset = () => { for (const el of members()) { el.classList.remove('dragging'); el.style.transform = ''; } };
        const cancel = () => { done(); reset(); };
        const up = (ev) => {
          done();
          if (!moved) { onStream?.(st.id); return; }
          const dd = Math.round((ev.clientX - sx) / ppd);
          if (dd) onChange?.(moveStream(c, st.id, dd), null); else reset();
        };
        bar.addEventListener('pointermove', move);
        bar.addEventListener('pointerup', up);
        bar.addEventListener('pointercancel', cancel);
      });
      return bar;
    }));

  // The tracks.
  const lanes = c.tracks.map((tt) => {
    const blocks = Object.values(c.blocks).filter((b) => b.trackId === tt.id);
    const { rowOf, rows } = stack(blocks);
    const height = rows * ROW + PAD * 2;
    const lane = h('div', { class: `tl-lane${tt.muted ? ' muted' : ''}`, 'data-track': tt.id, style: `width:${width}px;height:${height}px;--tone:${tt.tone}` });
    for (const b of blocks) lane.append(Clip(b, tt, rowOf[b.id]));
    if (canEdit) {
      lane.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-dashi-block') || e.dataTransfer.types.includes('text/x-dashi-stream')) { e.preventDefault(); lane.classList.add('drop'); } });
      lane.addEventListener('dragleave', () => lane.classList.remove('drop'));
      lane.addEventListener('drop', (e) => {
        lane.classList.remove('drop');
        const r = lane.getBoundingClientRect();
        const tpl = e.dataTransfer.getData('text/x-dashi-stream');
        if (tpl) { e.preventDefault(); onAddStream?.({ tplId: tpl, start: Math.floor((e.clientX - r.left) / ppd) + from }); return; }
        const type = e.dataTransfer.getData('text/x-dashi-block');
        if (!type) return;
        e.preventDefault();
        onAdd?.({ type, trackId: tt.id, start: Math.floor((e.clientX - r.left) / ppd) + from });
      });
    }
    const k = trackKind(tt.kind);
    const head = h('div', { class: 'tl-head', style: `height:${height}px;--tone:${tt.tone}` },
      h('span', { class: 'tl-head-bar', 'aria-hidden': 'true' }),
      h('span', { class: 'tl-head-icon' }, icon(k.icon, 15)),
      h('span', { class: 'tl-head-text' }, h('b', {}, tt.name), h('small', {}, tt.muted ? t('learn.timeline.blocksHidden', { n: blocks.length }) : t('learn.count.block', { n: blocks.length }))),
      canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', title: tt.muted ? t('learn.timeline.showToLearners') : t('learn.timeline.hideFromLearnersWhileYou'), 'aria-label': tt.muted ? t('learn.timeline.showToLearners2', { name: tt.name }) : t('learn.timeline.hideFromLearners', { name: tt.name }), onclick: () => onTrack?.(tt.id, 'mute') }, icon(tt.muted ? 'eyeOff' : 'eye', 14)),
      canEdit && h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', title: t('learn.timeline.trackSettings'), 'aria-label': t('learn.timeline.settingsFor', { name: tt.name }), onclick: () => onTrack?.(tt.id, 'edit') }, icon('dots', 14)));
    return { head, lane };
  });

  function Clip(b, tt, row) {
    const type = blockType(b.type);
    const mine = issuesFor(issues, b.id);
    const worst = mine.find((i) => i.level === 'block') ?? mine.find((i) => i.level === 'warn') ?? mine[0];
    const ink = bestInk(tt.tone);
    const el = h('div', {
      class: `tl-clip${b.id === selected ? ' on' : ''}${b.required ? '' : ' optional'}${b.streamId ? ' linked' : ''}${picked.has(b.id) ? ' picked' : ''}`,
      style: `left:${x(b.start) + 1}px;width:${Math.max(ppd - 2, b.length * ppd - 2)}px;top:${PAD + row * ROW}px;--tone:${tt.tone};--ink:${ink}${b.streamId ? `;--stream:${c.streams?.[b.streamId]?.tone ?? '#16181d'}` : ''}`,
      ...(b.streamId ? { 'data-stream': b.streamId } : {}),
      tabindex: '0', role: 'button',
      'aria-label': `${isAiBlock(b) ? `${t('learn.timeline.usesAi2')} ` : ''}${type.label}: ${b.title}, ${shortDate(dateOf(c.run.start, b.start))}${b.length > 1 ? ` ${t('learn.tpl.toDate', { date: shortDate(dateOf(c.run.start, b.start + b.length - 1)) })}` : ''}${mine.length ? `, ${t('learn.tpl.toLookAt', { n: mine.length })}` : ''}`,
      title: [isAiBlock(b) && t('learn.timeline.usesAi'), t('learn.timeline.typeTitle', { type: type.label, title: b.title }), [b.length > 1 ? t('learn.timeline.dateRange', { from: shortDate(dateOf(c.run.start, b.start)), to: shortDate(dateOf(c.run.start, b.start + b.length - 1)) }) : shortDate(dateOf(c.run.start, b.start)), b.at && t('learn.timeline.atTime', { time: b.at }), t('learn.timeline.minutes', { n: b.minutes })].filter(Boolean).join(' · '), worst?.title].filter(Boolean).join('\n'),
    }, isAiBlock(b) ? AiMark({ size: 12 }) : icon(type.icon, 13), h('span', { class: 'tl-clip-title' }, b.title),
    worst && h('i', { class: `tl-dot l-${worst.level}`, 'aria-hidden': 'true' }),
    canEdit && h('span', { class: 'tl-grip', 'aria-hidden': 'true' }));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(b.id); }
      if (!canEdit) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        onChange?.(e.shiftKey ? resizeBlock(c, b.id, 'right', b.start + b.length - 1 + step) : moveBlock(c, b.id, { start: b.start + step }), b.id);
      }
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.shiftKey && canEdit) { e.preventDefault(); onPick?.(b.id); return; }
      const grip = e.target.closest('.tl-grip');
      const together = !!b.streamId && !e.altKey && !grip;
      const members = () => (together ? [...document.querySelectorAll(`.tl-clip[data-stream="${b.streamId}"]`), ...document.querySelectorAll(`.tl-stream[data-sid="${b.streamId}"]`)] : [el]);
      const sx = e.clientX;
      const sy = e.clientY;
      // The timeline scrolls sideways under a long drag: count that in, so the block stays under the pointer.
      const scrollBox = el.closest('.tl-scroll');
      const sl0 = scrollBox?.scrollLeft ?? 0;
      const dxOf = (ev) => ev.clientX - sx + ((scrollBox?.scrollLeft ?? 0) - sl0);
      let moved = false;
      let last = e;
      let edgeTimer = null;
      el.setPointerCapture(e.pointerId);
      const paint = (ev) => {
        const dx = dxOf(ev);
        const dy = ev.clientY - sy;
        if (grip) el.style.width = `${Math.max(ppd - 2, (b.length + Math.round(dx / ppd)) * ppd - 2)}px`;
        else if (together) for (const m of members()) { m.classList.add('dragging'); m.style.transform = `translateX(${Math.round(dx / ppd) * ppd}px)`; }
        else el.style.transform = `translate(${Math.round(dx / ppd) * ppd}px, ${dy}px)`;
      };
      // Near either edge, the timeline scrolls along with the drag.
      const edge = () => {
        clearInterval(edgeTimer); edgeTimer = null;
        if (!scrollBox) return;
        const r = scrollBox.getBoundingClientRect();
        const step = last.clientX > r.right - 40 ? 12 : last.clientX < r.left + HEAD + 40 ? -12 : 0;
        if (step) edgeTimer = setInterval(() => { scrollBox.scrollLeft += step; paint(last); }, 30);
      };
      const move = (ev) => {
        last = ev;
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        if (!canEdit) return;
        moved = true;
        el.classList.add('dragging');
        paint(ev);
        edge();
      };
      const reset = () => {
        for (const m of members()) { m.classList.remove('dragging'); m.style.transform = ''; m.style.visibility = ''; }
        el.style.width = el.dataset.w ?? el.style.width;
      };
      const finish = () => {
        clearInterval(edgeTimer);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', cancel);
      };
      // A cancelled pointer (the browser took over, a touch scroll) puts everything back as it was.
      const cancel = () => { finish(); reset(); };
      const up = (ev) => {
        finish();
        if (!moved) { onOpen?.(b.id); return; }
        const dd = Math.round(dxOf(ev) / ppd);
        if (grip) { if (dd) onChange?.(resizeBlock(c, b.id, 'right', b.start + b.length - 1 + dd), b.id); else reset(); return; }
        if (together) { if (dd) onChange?.(moveStream(c, b.streamId, dd), b.id); else reset(); return; }
        el.style.visibility = 'hidden';
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track]');
        const trackId = under?.dataset.track ?? b.trackId;
        // Dropped where it started: nothing to save, just put it back (it used to stay hidden).
        if (!dd && trackId === b.trackId) { reset(); return; }
        onChange?.(moveBlock(c, b.id, { start: b.start + dd, trackId }), b.id);
      };
      el.dataset.w = el.style.width;
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', cancel);
    });
    return el;
  }

  // Behind everything: the phase bands, week lines and today.
  const bg = h('div', { class: 'tl-bg', style: `width:${width}px` },
    [{ id: 'room', from, to: ph[0].from }, ...ph, { id: 'room', from: ph.at(-1).to, to }].map((p) => h('div', { class: `tl-band p-${p.id}`, style: `left:${x(p.from)}px;width:${(p.to - p.from) * ppd}px` })),
    ticks.map((d) => h('div', { class: 'tl-week', style: `left:${x(d)}px` })),
    t0 >= from && t0 < to ? h('div', { class: 'tl-today', style: `left:${x(t0) + ppd / 2}px` }) : null);

  const body = h('div', { class: 'tl-body', style: `grid-template-columns:${HEAD}px ${width}px` },
    h('div', { class: 'tl-corner tl-sticky-top' }, h('b', {}, t('learn.timeline.tracks')), h('small', {}, t('learn.timeline.day0', { start: c.run.start }))),
    h('div', { class: 'tl-sticky-top tl-top' }, ruler),
    h('div', { class: 'tl-head tl-head-meta' }, icon('gauge', 14), h('span', { class: 'tl-head-text' }, h('b', {}, t('learn.timeline.load')), h('small', {}, t('learn.timeline.hAWeekPromised', { hoursPerWeek: c.hoursPerWeek })))),
    meter,
    h('div', { class: 'tl-head tl-head-meta' }, icon('flag', 14), h('span', { class: 'tl-head-text' }, h('b', {}, t('learn.timeline.paceNotes')), h('small', {}, canEdit ? t('learn.timeline.doubleClickTheLaneTo') : t('learn.tpl.notes', { n: (c.pace ?? []).length })))),
    pace,
    streams.length > 0 && h('div', { class: 'tl-head tl-head-meta' }, icon('link', 14), h('span', { class: 'tl-head-text' }, h('b', {}, t('learn.timeline.packs')), h('small', {}, t('learn.timeline.dragToMoveTogether', { n: streams.length })))),
    streams.length > 0 && streamLane,
    lanes.flatMap(({ head, lane }) => [head, lane]));
  // The bands sit behind the lanes, outside the grid, so they never push a row out of place.
  bg.style.left = `${HEAD}px`;
  body.prepend(bg);
  const scroller = h('div', { class: 'tl-scroll' }, body);
  // Open with today (or day 0) in view.
  requestAnimationFrame(() => { scroller.scrollLeft = Math.max(0, x(t0 >= from && t0 < to ? t0 : 0) - 3 * 7 * ppd / 2); });
  return scroller;
}
