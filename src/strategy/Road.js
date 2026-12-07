import { h } from '../ui/dom.js';
import { EmptyState } from '../ui/EmptyState.js';
import { icon } from '../ui/icons.js';
import { svg } from '../core/svg.js';
import { descendants, rootOf, withoutDrafts } from '../platform/strategy.js';
import { workplanProgress, PROGRESS_STATES, LIGHTS } from '../platform/strategyReports.js';
import { objectiveHue } from '../ui/strategyLook.js';
import { addDays, daysBetween, short, today, parse, monthStarts, monthShort } from './dates.js';
import { keyDates } from '../mobilize/academic.js';
import { linkTo } from '../plugins.js';
import { roadRisks, RISK_BANDS } from '../platform/risks.js';
import { fmt, t } from '../i18n/index.js';

/**
 * The roadmap as a road: time runs left to right along a gently winding
 * road. Workplans end at traffic lights (green when done or on track,
 * amber when behind, red when still ahead or missed), tasks are small
 * lights at the roadside, milestones are pennants, and each goal has a road
 * sign with one light per workplan where its work ends. A beacon marks
 * today; the road behind it is darker, the road travelled.
 *
 * Mobilize's key dates (major deliverables, call deadlines) stand below the
 * road as yellow signs with black rims and black type. Dated risks from the
 * Planning Studio's risk register are traffic warnings: the stretch of road
 * they hang over is tinted in the risk's band colour, a warning triangle
 * stands at its start, and a small ring marks the next review. A sign key switches
 * each kind of sign on and off, and a road book lists what is on the road,
 * in order, beside it or under it.
 *
 *   RoadSvg(doc, planId, { compact: true })   a thumbnail: the landing page, a dashboard widget
 *   RoadmapRoad(ctx)                          the full roadmap page, which slides sideways
 */
const DAY_PX = { fit: null, year: 0.9, quarter: 2.2, month: 5 };
// Alpha 0.3 PR 17: the road opens at "Fit", a zoom worked out for the screen (see fitWindow).
let zoom = 'fit';
let fitW = null; // the road's width on screen, once measured
let planPick = null;

/** The plan we are in now: the shortest one whose dates hold today (else the first). */
export function currentPlan(doc, now = today()) {
  const plans = Object.values(doc.nodes).filter((n) => n.type === 'plan').sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.order - b.order);
  return plans.filter((p) => p.start && p.end && p.start <= now && now <= p.end).sort((a, b) => daysBetween(a.start, a.end) - daysBetween(b.start, b.end))[0] ?? plans[0] ?? null;
}

/** A workplan's light: how it went if it has ended, how it is going if it is under way, red if it hasn't begun. */
export function lightFor(doc, wp, now = today()) {
  const p = workplanProgress(doc, wp.id, now);
  if (wp.end < now) return p.state === 'complete' || p.state === 'on-track' ? 'green' : p.done ? 'amber' : 'red';
  if (wp.start > now) return 'red';
  return PROGRESS_STATES[p.state].light;
}

/** Everything on the road under a plan (or the whole framework). */
export function roadModel(doc, planId, now = today(), { objective = null } = {}) {
  const top = doc.nodes[planId] ?? rootOf(doc);
  if (!top) return null;
  let all = [top, ...descendants(doc, top.id)];
  // One objective's road: its own work, and the plans it runs through.
  if (objective && doc.nodes[objective]) {
    const keep = new Set([objective, ...descendants(doc, objective).map((n) => n.id)]);
    all = all.filter((n) => n === top || n.type === 'plan' || keep.has(n.id));
  }
  const workplans = all.filter((n) => n.type === 'workplan' && n.start && n.end);
  const goals = all.filter((n) => n.type === 'goal');
  const dated = all.filter((n) => n.start && n.end);
  if (!dated.length) return null;
  const from = dated.map((n) => n.start).sort()[0];
  const to = [...dated.map((n) => n.end), now].sort().at(-1);
  const posts = workplans.map((wp) => ({ node: wp, date: wp.end, light: lightFor(doc, wp, now), progress: workplanProgress(doc, wp.id, now), hue: objectiveHue(doc, wp) }));
  const tasks = workplans.flatMap((wp) => descendants(doc, wp.id).filter((tt) => tt.type === 'task' && tt.end)
    .map((tt) => ({ node: tt, date: tt.end, light: tt.status === 'done' ? 'green' : tt.end < now ? 'amber' : tt.status === 'active' || tt.status === 'blocked' ? 'amber' : 'red' })));
  const milestones = [
    ...all.flatMap((n) => (n.milestones ?? []).map((m) => ({ ...m, node: n }))),
    ...all.filter((n) => n.type === 'task').flatMap((tt) => (tt.events ?? []).filter((e) => e.kind === 'milestone').map((e) => ({ id: e.id, date: e.date, title: e.text, node: tt }))),
  ].filter((m) => m.date).sort((a, b) => a.date.localeCompare(b.date));
  const signs = goals.map((g) => {
    const wps = workplans.filter((wp) => descendants(doc, g.id).includes(wp));
    if (!wps.length) return null;
    return { node: g, date: wps.map((w) => w.end).sort().at(-1), lights: wps.map((w) => posts.find((p) => p.node === w).light), hue: objectiveHue(doc, g) };
  }).filter(Boolean);
  // Objective signposts: green, like a freeway sign, numbered in plan order.
  // Numbered in plan order, whichever objective is shown.
  const order = [top, ...descendants(doc, top.id)].filter((n) => n.type === 'objective');
  const objectives = all.filter((n) => n.type === 'objective');
  const objSigns = objectives.map((o) => {
    const i = order.indexOf(o);
    const wps = workplans.filter((wp) => descendants(doc, o.id).includes(wp));
    if (!wps.length) return null;
    return { node: o, n: i + 1, date: wps.map((w) => w.end).sort().at(-1), start: wps.map((w) => w.start).sort()[0], hue: objectiveHue(doc, o) };
  }).filter(Boolean);
  const plans = all.filter((n) => n.type === 'plan' && n.end);
  return { top, from: addDays(from, -20), to: addDays(to, 40), now, posts, tasks, milestones, signs, objSigns, plans };
}

export const LIGHT_COLOR = { green: LIGHTS.green.color, amber: LIGHTS.amber.color, red: LIGHTS.red.color };
let gradientN = 0;

/**
 * The road as SVG. `compact` drops labels and signs and fits a small box;
 * `links: false` draws it without anchors (a public dashboard).
 * Returns { el, nowX, width, model, xOf }.
 */
export function RoadSvg(doc, planId, { compact = false, dayPx = DAY_PX[zoom] ?? DAY_PX.quarter, onOpen = null, onKey = null, links = true, span = null, crop = null, layers = null, knowledge = [], risks = [], objective = null } = {}) {
  const m0 = roadModel(doc, planId, today(), { objective });
  if (!m0) return null;
  // A span reaches the road out past its own dates (the Fit zoom looks a little past the end);
  // a crop frames just that stretch (the thumbnail centres the plan we are in).
  const m = crop ? { ...m0, from: crop.from, to: crop.to } : span ? { ...m0, from: span.from < m0.from ? span.from : m0.from, to: span.to > m0.to ? span.to : m0.to } : m0;
  /** Is a kind of sign switched on in the sign key? (No key: everything is.) */
  const on = (k) => !layers || layers[k] !== false;
  const days = daysBetween(m.from, m.to);
  const runW = compact ? 640 : Math.max(900, Math.round(days * dayPx));
  const W = compact ? runW : runW + 220; // room past the last date for signs
  const xOf = (d) => (daysBetween(m.from, d) / days) * runW;
  // Mobilize's key dates on this stretch of road: yellow signs on up to two rows.
  const keys = on('knowledge') ? knowledge.filter((k) => k.date >= m.from && k.date <= m.to) : [];
  const KS = { w: 178, h: 38, gap: 8 };
  const keyRows = [[], []];
  const keyPlaced = compact ? [] : keys.map((k) => {
    const x0 = xOf(k.date);
    let x = x0 - 12, tier = -1;
    for (let tries = 0; tries < 30 && tier < 0; tries++) {
      tier = keyRows.findIndex((row) => row.every(([a, b]) => x + KS.w + 6 < a || x - 6 > b));
      if (tier < 0) x += KS.w / 3;
    }
    if (tier < 0) tier = 1;
    keyRows[tier].push([x, x + KS.w]);
    return { k, x0, x, tier };
  });
  const keyTiers = keyPlaced.length ? Math.max(...keyPlaced.map((p) => p.tier)) + 1 : 0;
  // Shorter than it was (PR 10): lights above the road, then a row of green
  // objective signposts and a row of white goal signs below it, then the yellow signs.
  // Alpha 0.3: a clear band across the top holds the Today chip and the
  // finish-line signposts, so neither lands on a traffic light.
  const H = compact ? 168 : 398 + (keyTiers ? 8 + keyTiers * (KS.h + KS.gap) : 0);
  const mid = compact ? 96 : 214;
  const amp = compact ? 10 : 22;
  const period = compact ? 320 : 760;
  const yOf = (x) => mid + Math.sin((x / period) * Math.PI * 2) * amp;
  const roadPath = (x0, x1) => {
    let d = '';
    for (let x = x0; x <= x1; x += 8) d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${yOf(x).toFixed(1)}`;
    return d;
  };
  const el = svg('svg', { class: `road${compact ? ' compact' : ''}`, viewBox: `0 0 ${W} ${H}`, width: compact ? '100%' : W, height: compact ? null : H, role: 'img', 'aria-label': t('plan.road.roadmapFromTo', { date: short(m.from), date2: short(m.to) }) });
  const go = (n) => (e) => { if (onOpen) { e.preventDefault(); onOpen(n); } };
  /** An anchor to a strategy item, or a plain group when the road has no links. */
  const node = (n, cls, parent = el, key = n.id) => {
    if (!links) return svg('g', { class: cls, 'data-rk': key }, parent);
    const a = svg('a', { href: `#${n.id}`, class: cls, 'data-rk': key }, parent);
    a.addEventListener('click', go(n));
    return a;
  };

  // Landscape: a soft sky, a flat ground, a horizon.
  const gid = `road-sky-${++gradientN}`;
  const defs = svg('defs', {}, el);
  const grad = svg('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  svg('stop', { offset: '0', class: 'road-sky-top' }, grad);
  svg('stop', { offset: '1', class: 'road-sky-bottom' }, grad);
  svg('rect', { class: 'road-sky', x: 0, y: 0, width: W, height: H, fill: `url(#${gid})` }, el);
  const horizon = mid + (compact ? 16 : 24);
  svg('rect', { class: 'road-ground', x: 0, y: horizon, width: W, height: H - horizon }, el);
  svg('line', { class: 'road-horizon', x1: 0, x2: W, y1: horizon, y2: horizon }, el);

  // The ruler: years as hairlines with a label, quarters (or months) as ticks along the top.
  const yearY = H - (compact ? 6 : 10);
  for (let y = +m.from.slice(0, 4) + 1; `${y}-01-01` <= m.to; y++) {
    const x = xOf(`${y}-01-01`);
    svg('line', { class: 'road-year-line', x1: x, x2: x, y1: compact ? 22 : 26, y2: H - (compact ? 2 : 22) }, el);
    svg('text', { class: 'road-year', x: x + 5, y: yearY }, el).textContent = String(y);
  }
  if (compact) {
    // The thumbnail: quarters along the top, small, so the road reads as time.
    for (const ms of monthStarts(m.from, m.to)) {
      const mo = +ms.slice(5, 7);
      if ((mo - 1) % 3) continue;
      const x = xOf(ms);
      if (x < 4 || x > W - 24) continue;
      svg('line', { class: 'road-tick', x1: x, x2: x, y1: 14, y2: 19 }, el);
      svg('text', { class: 'road-tick-label', x: x + 3, y: 12 }, el).textContent = mo === 1 ? `Q1 ${ms.slice(2, 4)}` : `Q${Math.ceil(mo / 3)}`;
    }
  } else {
    const step = dayPx >= 4 ? 1 : dayPx >= 0.8 ? 3 : 6;
    for (const ms of monthStarts(m.from, m.to)) {
      const mo = +ms.slice(5, 7);
      if ((mo - 1) % step) continue;
      const x = xOf(ms);
      const label = step === 1 || step === 6 ? monthShort(ms) : `Q${Math.ceil(mo / 3)}`;
      svg('line', { class: 'road-tick', x1: x, x2: x, y1: 14, y2: 20 }, el);
      svg('text', { class: 'road-tick-label', x: x + 4, y: 12 }, el).textContent = mo === 1 ? `${label} ${ms.slice(0, 4)}` : label;
    }
  }

  // The road, then the stretch already travelled.
  const nowX = Math.max(0, Math.min(W, xOf(m.now)));
  svg('path', { class: 'road-edge', d: roadPath(0, W) }, el);
  svg('path', { class: 'road-tar', d: roadPath(0, W) }, el);
  svg('path', { class: 'road-done', d: roadPath(0, nowX) }, el);
  // Risk warnings: the stretch each dated risk hangs over, tinted in its band colour, under the centre line.
  const hazards = on('risks') ? risks.filter((r) => r.to >= m.from && r.from <= m.to) : [];
  for (const r of hazards) {
    const x0 = Math.max(0, xOf(r.from)), x1 = Math.min(W, Math.max(xOf(r.to), x0 + 10));
    svg('path', { class: 'road-hazard', d: roadPath(Math.floor(x0 / 8) * 8, x1), stroke: r.band.color, 'data-rk': r.id }, el);
  }
  svg('path', { class: 'road-line', d: roadPath(0, W) }, el);
  // Finish-line poles stand behind the traffic lights; their boards go on top.
  const poleLayer = svg('g', { class: 'road-finish-poles' }, el);

  // Task lights at the roadside.
  if (!compact && on('tasks')) for (const tt of m.tasks) {
    const x = xOf(tt.date);
    const a = node(tt.node, 'road-task');
    svg('title', {}, a).textContent = `${tt.node.title} · ${short(tt.date)}`;
    svg('circle', { cx: x, cy: yOf(x), r: 3, fill: LIGHT_COLOR[tt.light], class: 'road-cat-eye' }, a);
  }
  // Warning triangles at the start of each risk's stretch, on the verge below the road; a ring on the road at its review date.
  for (const r of hazards) {
    const x = Math.max(8, xOf(r.from));
    const sz = compact ? 11 : 22;
    const base = yOf(x) + (compact ? 20 : 40);
    const a = svg(links && onKey ? 'a' : 'g', { class: `road-risk band-${r.band.id}`, 'data-rk': r.id, ...(links && onKey ? { href: r.href ?? '#', role: 'button' } : {}) }, el);
    if (links && onKey) a.addEventListener('click', (e) => { e.preventDefault(); onKey(r); });
    svg('title', {}, a).textContent = t('plan.risk.roadTip', { title: r.title, band: r.band.label, score: r.score, from: short(r.from), to: short(r.to) });
    if (!compact) svg('line', { class: 'road-risk-post', x1: x, x2: x, y1: yOf(x) + 10, y2: base - sz }, a);
    svg('path', { class: 'road-risk-board', d: `M${x} ${base - sz - 4} L${x + sz * 0.62} ${base} L${x - sz * 0.62} ${base} Z`, stroke: r.band.color }, a);
    if (!compact) svg('text', { class: 'road-risk-bang', x, y: base - 4, 'text-anchor': 'middle' }, a).textContent = '!';
    if (r.review && r.review >= m.from && r.review <= m.to) {
      const rx = xOf(r.review);
      const ring = svg('circle', { class: 'road-risk-review', cx: rx, cy: yOf(rx), r: compact ? 2.5 : 4.5, stroke: r.band.color, 'data-rk': r.id }, el);
      svg('title', {}, ring).textContent = t('plan.risk.reviewTip', { title: r.title, date: short(r.review) });
    }
  }
  // Lanes keep labels and signs from piling up: each tier remembers the
  // stretches of road it already shows, and an item takes the first free tier.
  const tiers = (n) => Array.from({ length: n }, () => []);
  const free = (tier, x0, x1) => tier.every(([a, b]) => x1 < a || x0 > b);
  const claim = (list, x0, x1) => { const i = list.findIndex((tt) => free(tt, x0, x1)); if (i >= 0) list[i].push([x0, x1]); return i; };
  // Workplan traffic lights stand above the road, on up to three tiers.
  const postTiers = tiers(compact ? 2 : 3);
  const labels = [];
  if (on('lights')) m.posts.sort((a, b) => a.date.localeCompare(b.date)).forEach((p, i) => {
    const x = xOf(p.date);
    const title = p.node.title.length > 26 ? `${p.node.title.slice(0, 25)}…` : p.node.title;
    const labelW = compact ? 12 : 24 + title.length * 6.3;
    let tier = claim(postTiers, x - 10, x + labelW);
    const showLabel = !compact && tier >= 0 && on('labels');
    if (tier < 0) tier = i % postTiers.length;
    const base = yOf(x) - 8;
    const len = compact ? 16 + tier * 12 : 22 + tier * 38;
    const top = base - len;
    const a = node(p.node, `road-post light-${p.light}`);
    svg('title', {}, a).textContent = t('plan.road.postTip', { title: p.node.title, done: p.progress.done, n: p.progress.total, date: short(p.date) });
    svg('line', { class: 'road-pole', x1: x, x2: x, y1: base, y2: top }, a);
    const bw = compact ? 8 : 14, bh = compact ? 20 : 36;
    const by = top - bh;
    svg('rect', { class: 'road-lamp-box', x: x - bw / 2, y: by, width: bw, height: bh, rx: bw / 2 }, a);
    ['red', 'amber', 'green'].forEach((c, k) => {
      const cy = by + (bh / 3) * (k + 0.5);
      if (c === p.light) svg('circle', { cx: x, cy, r: bw * 0.5, fill: LIGHT_COLOR[c], class: 'road-halo' }, a);
      svg('circle', { cx: x, cy, r: bw * 0.28, fill: c === p.light ? LIGHT_COLOR[c] : '#3a3f4b', class: c === p.light ? 'lit' : 'unlit' }, a);
    });
    // Labels go on top of every pole, so they are drawn after all the posts.
    if (showLabel) labels.push(() => {
      const la = node(p.node, `road-post light-${p.light}`);
      svg('rect', { class: 'road-label-bg', x: x + 10, y: by + 7, width: labelW - 14, height: 22, rx: 11 }, la);
      svg('circle', { cx: x + 20, cy: by + 18, r: 3.5, fill: p.hue }, la);
      svg('text', { class: 'road-label', x: x + 27, y: by + 22 }, la).textContent = title;
    });
  });
  // Milestones: pennants on the verge.
  if (on('milestones')) for (const ms of m.milestones) {
    const x = xOf(ms.date);
    const hgt = compact ? 14 : 24;
    const y = yOf(x) + (compact ? 8 : 14) + hgt;
    const a = node(ms.node, 'road-flag', el, `ms:${ms.id}`);
    svg('title', {}, a).textContent = t('plan.road.milestone', { title: ms.title, date: short(ms.date) });
    svg('line', { x1: x, x2: x, y1: y, y2: y - hgt, class: 'road-flag-pole' }, a);
    svg('path', { d: `M${x} ${y - hgt} l${compact ? 9 : 14} ${compact ? 3.5 : 5} l-${compact ? 9 : 14} ${compact ? 3.5 : 5} Z`, class: 'road-flag-cloth' }, a);
    svg('circle', { cx: x, cy: y, r: compact ? 1.6 : 2.2, class: 'road-flag-foot' }, a);
  }
  // Mobilize's key dates: yellow boards, black rim, black type, below the
  // goal signs. Each post rises to the road at its date.
  if (keyPlaced.length) {
    const rowTop = horizon + 122;
    const layer = svg('g', { class: 'road-keys' }, el);
    for (const { k, x0, x, tier } of [...keyPlaced].sort((a, b) => b.tier - a.tier)) {
      const top = rowTop + tier * (KS.h + KS.gap);
      const a = svg(links && onKey ? 'a' : 'g', { class: `road-ks road-ks-${k.kind}${k.major ? ' major' : ''}${k.done ? ' done' : ''}`, 'data-rk': k.id, ...(links && onKey ? { href: k.href ?? '#', role: 'button' } : {}) }, layer);
      if (links && onKey) a.addEventListener('click', (e) => { e.preventDefault(); onKey(k); });
      svg('title', {}, a).textContent = `${k.label}: ${k.title} · ${short(k.date)}${k.done ? ' (done)' : ''}`;
      svg('line', { class: 'road-ks-post', x1: x0, x2: x0, y1: yOf(x0) + 12, y2: top + KS.h }, a);
      svg('rect', { class: 'road-ks-board', x, y: top, width: KS.w, height: KS.h, rx: 4 }, a);
      svg('rect', { class: 'road-ks-rim', x: x + 2.5, y: top + 2.5, width: KS.w - 5, height: KS.h - 5, rx: 2.5 }, a);
      const gx = x + 15, gy = top + KS.h / 2;
      if (k.kind === 'call') {
        svg('circle', { class: 'road-ks-glyph-line', cx: gx, cy: gy, r: 6 }, a);
        svg('path', { class: 'road-ks-glyph-line', d: `M${gx} ${gy - 3.5} V${gy} L${gx + 2.6} ${gy + 1.6}` }, a);
      } else if (k.kind === 'output') svg('circle', { class: 'road-ks-glyph', cx: gx, cy: gy, r: 3.2 }, a);
      else svg('path', { class: k.major ? 'road-ks-glyph' : 'road-ks-glyph-line', d: `M${gx} ${gy - 6.5} L${gx + 6.5} ${gy} L${gx} ${gy + 6.5} L${gx - 6.5} ${gy} Z` }, a);
      const room = Math.floor((KS.w - (k.done ? 52 : 36)) / 6.4);
      svg('text', { class: 'road-ks-title', x: x + 28, y: top + 16 }, a).textContent = k.title.length > room ? `${k.title.slice(0, room - 1)}…` : k.title;
      svg('text', { class: 'road-ks-sub', x: x + 28, y: top + 29 }, a).textContent = `${short(k.date)} · ${k.tag ?? k.label}`;
      if (k.done) svg('path', { class: 'road-ks-tick', d: `M${x + KS.w - 20} ${top + 19} l4 4 l7 -8` }, a);
    }
  }
  // The thumbnail's objectives: small green tabs where each one's work ends.
  if (compact && on('objectives')) {
    const row = tiers(2);
    for (const o of [...m.objSigns].sort((a, b) => a.date.localeCompare(b.date))) {
      const x = xOf(o.date) - 11;
      if (x < 2 || x > W - 24) continue;
      const tier = Math.max(0, claim(row, x - 2, x + 24));
      const y = horizon + 18 + tier * 16;
      const g = svg('g', { class: 'road-obj road-obj-mini' }, el);
      svg('title', {}, g).textContent = t('plan.road.strategicObjectiveItsWorkEnds', { n: o.n, title: o.node.title, date: short(o.date) });
      svg('rect', { class: 'road-obj-board', x, y, width: 22, height: 13, rx: 3 }, g);
      svg('text', { class: 'road-obj-mini-text', x: x + 11, y: y + 9.6, 'text-anchor': 'middle' }, g).textContent = `O${o.n}`;
    }
  }
  // The thumbnail marks them as small yellow diamonds at the verge.
  if (compact && keys.length) for (const k of keys) {
    const x = xOf(k.date), y = yOf(x) + 17;
    const g = svg('g', { class: `road-ks-mini${k.major ? ' major' : ''}` }, el);
    svg('title', {}, g).textContent = `${k.label}: ${k.title} · ${short(k.date)}`;
    svg('path', { d: `M${x} ${y - 5.5} L${x + 5.5} ${y} L${x} ${y + 5.5} L${x - 5.5} ${y} Z` }, g);
  }
  // Goal road signs stand below the road, one light per workplan. When the
  // tiers are full at a goal's end date, the sign moves on down the road.
  const signTiers = tiers(1);
  const signDraws = [];
  if (!compact && on('goals')) m.signs.sort((a, b) => a.date.localeCompare(b.date)).forEach((s) => {
    const sw = 176, sh = 50;
    let x = xOf(s.date) + 14, tier = -1;
    for (let tries = 0; tries < 24 && tier < 0; tries++) { tier = claim(signTiers, x - 6, x + sw + 6); if (tier < 0) x += sw / 3; }
    if (tier < 0) tier = 0;
    signDraws.push({ tier, draw: () => {
      const top = horizon + 58 + tier * (sh + 14);
      const a = node(s.node, 'road-sign');
      svg('title', {}, a).textContent = t('plan.road.goalItsWorkEnds', { title: s.node.title, date: short(s.date) });
      svg('line', { class: 'road-sign-post', x1: x + 14, x2: x + 14, y1: yOf(x + 14) + 10, y2: top }, a);
      svg('line', { class: 'road-sign-post', x1: x + sw - 14, x2: x + sw - 14, y1: yOf(x + sw - 14) + 10, y2: top }, a);
      svg('rect', { class: 'road-sign-board', x, y: top, width: sw, height: sh, rx: 8 }, a);
      svg('rect', { x, y: top, width: 5, height: sh, rx: 2.5, fill: s.hue }, a);
      const words = s.node.title.split(/\s+/);
      const lines = [''];
      for (const w of words) { if ((lines.at(-1) + ' ' + w).trim().length > 26) lines.push(w); else lines[lines.length - 1] = `${lines.at(-1)} ${w}`.trim(); }
      lines.slice(0, 2).forEach((l, k) => { svg('text', { class: 'road-sign-text', x: x + 14, y: top + 18 + k * 14 }, a).textContent = k === 1 && lines.length > 2 ? `${l}…` : l; });
      s.lights.forEach((l, k) => svg('circle', { cx: x + 19 + k * 12, cy: top + sh - 11, r: 4, fill: LIGHT_COLOR[l], class: 'road-sign-light' }, a));
      svg('text', { class: 'road-sign-date', x: x + sw - 10, y: top + sh - 7, 'text-anchor': 'end' }, a).textContent = short(s.date);
    } });
  });
  // Lower signs first, so the posts of the lower row pass behind the upper row.
  signDraws.sort((a, b) => b.tier - a.tier).forEach((d) => d.draw());
  // Green objective signposts in front of the goal signs' posts.
  const objTier = tiers(1);
  if (!compact && on('objectives')) m.objSigns.sort((a, b) => a.date.localeCompare(b.date)).forEach((o) => {
    const label = o.node.title.length > 30 ? `${o.node.title.slice(0, 29)}…` : o.node.title;
    const sw = 44 + label.length * 6.4, sh = 28;
    let x = xOf(o.date) - sw - 10;
    for (let tries = 0; tries < 20 && claim(objTier, x - 6, x + sw + 6) < 0; tries++) x += 40;
    const top = horizon + 16;
    const a = node(o.node, 'road-obj');
    svg('title', {}, a).textContent = t('plan.road.strategicObjectiveItsWorkEnds', { n: o.n, title: o.node.title, date: short(o.date) });
    svg('line', { class: 'road-obj-post', x1: x + sw / 2, x2: x + sw / 2, y1: yOf(x + sw / 2) + 12, y2: top }, a);
    svg('rect', { class: 'road-obj-board', x, y: top, width: sw, height: sh, rx: 5 }, a);
    svg('rect', { class: 'road-obj-rim', x: x + 2, y: top + 2, width: sw - 4, height: sh - 4, rx: 4 }, a);
    svg('rect', { class: 'road-obj-shield', x: x + 7, y: top + 6, width: 24, height: 16, rx: 4, fill: '#fff' }, a);
    svg('text', { class: 'road-obj-num', x: x + 19, y: top + 18, 'text-anchor': 'middle', fill: o.hue }, a).textContent = `O${o.n}`;
    svg('text', { class: 'road-obj-text', x: x + 38, y: top + 18.5 }, a).textContent = label;
  });
  // Plan ends: a chequered line across the road and, in the full road, the
  // tallest signpost of all: a white board tipped with checkers, up in the
  // top band at the Today label's level, clear of every traffic light.
  const topBand = tiers(1);
  const todayLabel = t('plan.road.today2', { date: short(m.now) });
  const todayW = 16 + todayLabel.length * 6.4;
  const todayX0 = nowX + todayW / 2 + 8 > W ? nowX - todayW - 8 : nowX < todayW / 2 + 8 ? nowX + 8 : nowX - todayW / 2;
  if (!compact) claim(topBand, todayX0 - 6, todayX0 + todayW + 6);
  const finishes = [];
  if (on('finish')) for (const p of m.plans) {
    const x = xOf(p.end);
    if (x > W - 4) continue;
    const y = yOf(x);
    const g = svg('g', { class: 'road-finish', 'data-rk': `end:${p.id}` }, el);
    svg('title', {}, g).textContent = t('plan.road.ends', { title: p.title, date: short(p.end) });
    // A chequered line across the road, like a finish line.
    const half = compact ? 6 : 12, cell = compact ? 3 : 4;
    for (let k = 0; k < (half * 2) / cell; k++) for (let c = 0; c < 2; c++) svg('rect', { x: x - cell + c * cell, y: y - half + k * cell, width: cell, height: cell, fill: (k + c) % 2 ? '#fff' : '#1d2230' }, g);
    if (!compact) finishes.push({ p, x, y, half });
  }
  const finishSigns = finishes.map(({ p, x, y, half }) => {
    const tt = t('plan.road.ends', { title: p.title.length > 30 ? `${p.title.slice(0, 29)}…` : p.title, date: short(p.end) });
    const chk = 18, sw = chk + 16 + tt.length * 6.2, sh = 22, top = 30;
    // The board hangs to the right of its pole; near the end of the road, to the left.
    let bx = x + sw > W - 4 ? x - sw : x;
    for (let tries = 0; tries < 12 && claim(topBand, bx - 4, bx + sw + 4) < 0; tries++) bx += bx < x ? -24 : 24;
    return () => {
      const g = svg('g', { class: 'road-finish road-finish-post', 'data-rk': `end:${p.id}` }, el);
      svg('title', {}, g).textContent = t('plan.road.finishEnds', { title: p.title, date: short(p.end) });
      svg('line', { class: 'road-finish-pole', x1: x, x2: x, y1: y - half, y2: top + sh / 2 }, poleLayer);
      svg('rect', { class: 'road-finish-board', x: bx, y: top, width: sw, height: sh, rx: 4 }, g);
      // Checkers at the tip next to the pole.
      const cx0 = bx < x ? bx + sw - chk : bx;
      const clip = `road-finish-clip-${gradientN}-${Math.round(x)}`;
      const cp = svg('clipPath', { id: clip }, defs);
      svg('rect', { x: bx, y: top, width: sw, height: sh, rx: 4 }, cp);
      const cg = svg('g', { 'clip-path': `url(#${clip})` }, g);
      const cell = sh / 4;
      for (let r = 0; r < 4; r++) for (let c = 0; c < chk / cell; c++) svg('rect', { x: cx0 + c * cell, y: top + r * cell, width: cell, height: cell, fill: (r + c) % 2 ? '#fff' : '#1d2230' }, cg);
      svg('text', { class: 'road-finish-text', x: (bx < x ? bx : bx + chk) + 8, y: top + 15 }, g).textContent = tt;
    };
  });
  labels.forEach((draw) => draw());
  finishSigns.forEach((draw) => draw());
  // Today: a beacon on the road and a hairline through the whole scene.
  const cy = yOf(nowX);
  const beacon = svg('g', { class: 'road-now', transform: `translate(${nowX} 0)`, 'data-rk': 'now' }, el);
  svg('title', {}, beacon).textContent = `Today, ${short(m.now)}`;
  svg('line', { class: 'road-now-line', x1: 0, x2: 0, y1: compact ? 4 : 28, y2: H - (compact ? 4 : 22) }, beacon);
  svg('circle', { class: 'road-now-ring', cx: 0, cy, r: compact ? 8 : 12 }, beacon);
  svg('circle', { class: 'road-now-dot', cx: 0, cy, r: compact ? 3.5 : 5 }, beacon);
  if (compact) {
    const lw = 44, lx = nowX + lw + 6 > W ? -lw - 6 : 6;
    svg('rect', { class: 'road-now-chip', x: lx, y: 24, width: lw, height: 16, rx: 8 }, beacon);
    svg('text', { class: 'road-now-text small', x: lx + lw / 2, y: 35.5, 'text-anchor': 'middle' }, beacon).textContent = t('plan.road.today');
  } else {
    const label = todayLabel;
    const w = todayW;
    const lx = todayX0 - nowX;
    svg('rect', { class: 'road-now-chip', x: lx, y: 30, width: w, height: 22, rx: 11 }, beacon);
    svg('text', { class: 'road-now-text', x: lx + w / 2, y: 45, 'text-anchor': 'middle' }, beacon).textContent = label;
  }
  return { el, nowX, width: W, model: m, xOf, keys, risks: hazards };
}

/**
 * Alpha 0.3 PR 17: what the Fit zoom takes in. For one plan: the whole plan,
 * with a little either side. For all plans end to end: the newest plan under
 * way today, from a stretch before it began (the end of the plan before) to
 * most of a year past its end.
 */
export function fitWindow(doc, planId, now = today()) {
  const top = doc.nodes[planId];
  const plans = Object.values(doc.nodes).filter((n) => n.type === 'plan' && n.start && n.end);
  const pad = (p, before, after) => ({ from: addDays(p.start, -before), to: addDays(p.end, after) });
  if (top?.type === 'plan' && top.start && top.end) return pad(top, 45, 90);
  const live = plans.filter((p) => p.start <= now && now <= p.end).sort((a, b) => b.start.localeCompare(a.start))[0]
    ?? plans.sort((a, b) => b.start.localeCompare(a.start))[0];
  return live ? pad(live, 200, 460) : null;
}

/* ------------------------------------------------------------ the sign key and the road book */

/**
 * Each kind of sign on the road, as the sign key lists it (d, 2026-11-28):
 * switch one off and the road clears of it, and so does the road book.
 * `knowledge` and `minor` show only when the org has Mobilize.
 */
export const ROAD_LAYERS = [
  { id: 'lights', label: t('plan.road.trafficLights'), sub: t('plan.road.whereEachWorkplanEndsGreen'), glyph: 'lg-light' },
  { id: 'labels', label: t('plan.road.workplanNames'), sub: t('plan.road.theLabelBesideEachLight'), glyph: 'lg-label', under: 'lights' },
  { id: 'tasks', label: t('plan.road.taskLights'), sub: t('plan.road.smallLightsAtTheRoadside'), glyph: 'lg-eye' },
  { id: 'milestones', label: t('plan.road.milestones'), sub: t('plan.road.pennantsOnTheVerge'), glyph: 'lg-flag' },
  { id: 'objectives', label: t('plan.road.objectiveSignposts'), sub: t('plan.road.greenNumberedInPlanOrder'), glyph: 'lg-obj' },
  { id: 'goals', label: t('plan.road.goalSigns'), sub: t('plan.road.oneLightPerWorkplan'), glyph: 'lg-sign' },
  { id: 'knowledge', label: t('plan.road.mobilizeKeyDates'), sub: t('plan.road.yellowSignsMajorDeliverablesAnd'), glyph: 'lg-ks', mobilize: true },
  { id: 'minor', label: t('plan.road.minorDeliverablesAndPlannedOutputs'), sub: t('plan.road.moreYellowSignsSmaller'), glyph: 'lg-ks minor', mobilize: true, under: 'knowledge' },
  { id: 'risks', label: t('plan.risk.layer'), sub: t('plan.risk.layerSub'), glyph: 'lg-risk' },
  { id: 'finish', label: t('plan.road.planEnds'), sub: t('plan.road.aChequeredLineAndIts'), glyph: 'lg-finish' },
];
const DEFAULT_UI = { layers: { minor: false }, key: true, book: true, range: 'ahead' };
const UI_KEY = 'dashi.road.ui';
/** The sign key, the road book and what they show: remembered in this browser, if it lets us. */
function loadUi() {
  try { const v = JSON.parse(localStorage.getItem(UI_KEY) ?? 'null'); return v ? { ...DEFAULT_UI, ...v, layers: { ...DEFAULT_UI.layers, ...(v.layers ?? {}) } } : structuredClone(DEFAULT_UI); } catch { return structuredClone(DEFAULT_UI); }
}
let ui = null;
let objectivePick = '';
const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* private window: it forgets */ } };

/**
 * What the road book lists: every sign the key shows, in date order.
 *   [{ key, date, kind, title, sub, glyph, colour?, href? }]
 */
export function roadBook(m, keys, layers = {}, risks = []) {
  const on = (k) => layers[k] !== false;
  const rows = [];
  if (on('lights')) for (const p of m.posts) rows.push({ key: p.node.id, date: p.date, kind: t('plan.road.workplanEnds'), title: p.node.title, sub: t('plan.tasksDone', { done: p.progress.done, n: p.progress.total }), glyph: 'lg-light', colour: LIGHT_COLOR[p.light] });
  if (on('tasks')) for (const tt of m.tasks) rows.push({ key: tt.node.id, date: tt.date, kind: t('plan.road.taskDue'), title: tt.node.title, sub: tt.node.status === 'done' ? t('plan.road.done') : '', glyph: 'lg-eye', colour: LIGHT_COLOR[tt.light] });
  if (on('milestones')) for (const ms of m.milestones) rows.push({ key: `ms:${ms.id}`, date: ms.date, kind: t('plan.timeline.milestone'), title: ms.title, sub: ms.node.title, glyph: 'lg-flag' });
  if (on('objectives')) for (const o of m.objSigns) rows.push({ key: o.node.id, date: o.date, kind: t('plan.road.objectiveItsWorkEnds', { n: o.n }), title: o.node.title, sub: '', glyph: 'lg-obj' });
  if (on('goals')) for (const g of m.signs) rows.push({ key: g.node.id, date: g.date, kind: t('plan.road.goalItsWorkEnds2'), title: g.node.title, sub: t('plan.road.lightsGreen', { green: g.lights.filter((l) => l === 'green').length, n: g.lights.length }), glyph: 'lg-sign' });
  if (on('knowledge')) for (const k of keys) rows.push({ key: k.id, date: k.date, kind: k.label, title: k.title, sub: k.done ? t('plan.road.done') : k.status ? k.status[0].toUpperCase() + k.status.slice(1) : '', glyph: `lg-ks${k.major ? '' : ' minor'}`, href: k.href ?? null });
  if (on('risks')) for (const r of risks) rows.push({ key: r.id, date: r.from, kind: t('plan.risk.bookKind', { band: r.band.label }), title: r.title, sub: r.review ? t('plan.risk.bookReview', { date: short(r.review) }) : '', glyph: 'lg-risk', colour: r.band.color, href: r.href ?? null, open: t('plan.risk.openInRegister') });
  if (on('finish')) for (const p of m.plans) rows.push({ key: `end:${p.id}`, date: p.end, kind: t('plan.road.planEnds'), title: p.title, sub: '', glyph: 'lg-finish' });
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

/** How far down the road, in days: "Today", "in 12 days", "34 days ago". */
const distance = (date, now) => { const d = daysBetween(now, date); return d === 0 ? t('plan.road.today') : fmt.relative(d, 'day'); };

/** The full roadmap page: plan picker, zoom, a road that slides sideways, a strip to move along it, a sign key and a road book. */
export function RoadmapRoad(ctx) {
  const doc = withoutDrafts(ctx.store.doc);
  ui ??= loadUi();
  const plans = Object.values(doc.nodes).filter((n) => n.type === 'plan').sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.order - b.order);
  if (!plans.length) return EmptyState({ compact: true, icon: 'mapTrifold', title: t('plan.road.noRoadToDrawYet'), text: t('plan.road.theRoadmapDrawsEachPlan'), actions: [ctx.newPlan && h('button', { class: 'btn btn-sm btn-primary', onclick: () => ctx.newPlan() }, t('plan.road.startAPlan')), h('a', { class: 'btn btn-sm', href: '#framework' }, t('plan.road.openTheFramework'))] });
  // Start on the whole road: the longest plan whose dates hold today.
  // With plans side by side, it opens on all of them end to end (PR 17), so the one just finished shows too.
  if (!doc.nodes[planPick]) planPick = plans.length > 1 && rootOf(doc) ? rootOf(doc).id : (plans.filter((p) => p.start && p.end && p.start <= today() && today() <= p.end).sort((a, b) => daysBetween(b.start, b.end) - daysBetween(a.start, a.end))[0] ?? plans[0]).id;
  const objectives = [rootOf(doc), ...descendants(doc, rootOf(doc)?.id)].filter((n) => n?.type === 'objective');
  if (objectivePick && !doc.nodes[objectivePick]) objectivePick = '';
  // Mobilize's key dates, when this person can open Mobilize.
  const mobilize = ctx.docs?.mobilize ?? null;
  const knowledge = mobilize ? keyDates(mobilize, { minor: !!ui.layers.minor }).map((k) => ({ ...k, href: linkTo('mobilize', k.hash) })) : [];
  const layers = { ...ui.layers, ...(mobilize ? {} : { knowledge: false }) };
  // Dated risks from the risk register, for the plans on this road.
  const studio = ctx.docs?.studio ?? null;
  const roadPlans = new Set([planPick, ...descendants(doc, planPick).map((n) => n.id)].filter((id) => doc.nodes[id]?.type === 'plan'));
  const risks = studio ? roadRisks(studio, roadPlans.size ? [...roadPlans] : null).map((r) => ({ ...r, href: linkTo('studio', `#${r.risk.planId}/risks`) })) : [];
  const fit = zoom === 'fit' ? fitWindow(doc, planPick) : null;
  // The screen the road has: the main column, less its padding and the arrows.
  // Measured once the road is on screen; until then, a guess from the window.
  const viewW = fitW ?? Math.max(600, innerWidth - 420);
  let book = null;
  const road = RoadSvg(doc, planPick, { onOpen: (n) => ctx.select(n.id), onKey: (k) => book?.pick(k.id, false), layers, knowledge, risks, objective: objectivePick || null,
    ...(fit ? { span: fit, dayPx: viewW / Math.max(30, daysBetween(fit.from, fit.to)) } : {}) });
  if (!road) return h('p', { class: 'empty' }, t('plan.road.giveThePlansWorkplansDates'));
  const m = road.model;
  const scroller = h('div', { class: 'road-scroll', tabindex: 0, 'aria-label': t('plan.road.roadmapScrollSidewaysDragThe') }, road.el);
  let drag = null;
  scroller.addEventListener('pointerdown', (e) => { if (e.target.closest('a')) return; drag = { x: e.clientX, left: scroller.scrollLeft }; scroller.setPointerCapture(e.pointerId); scroller.classList.add('dragging'); });
  scroller.addEventListener('pointermove', (e) => { if (drag) scroller.scrollLeft = drag.left - (e.clientX - drag.x); });
  scroller.addEventListener('pointerup', () => { drag = null; scroller.classList.remove('dragging'); });
  // A mouse wheel moves along the road, as it is the only way the road goes.
  scroller.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.shiftKey) { e.preventDefault(); scroller.scrollLeft += e.deltaY; } }, { passive: false });
  scroller.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -160, ArrowRight: 160, PageUp: -scroller.clientWidth * 0.8, PageDown: scroller.clientWidth * 0.8 }[e.key];
    if (step) { e.preventDefault(); scroller.scrollBy({ left: step, behavior: 'smooth' }); }
    if (e.key === 'Home') scroller.scrollTo({ left: 0, behavior: 'smooth' });
    if (e.key === 'End') scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' });
  });
  const toToday = (smooth = true) => scroller.scrollTo({ left: Math.max(0, road.nowX - scroller.clientWidth * 0.4), behavior: smooth ? 'smooth' : 'auto' });
  const jump = (dir) => scroller.scrollBy({ left: dir * scroller.clientWidth * 0.7, behavior: 'smooth' });
  /** Bring a date to the middle of the road, and make its signs flash. */
  const show = (date, key) => {
    scroller.scrollTo({ left: Math.max(0, road.xOf(date) - scroller.clientWidth / 2), behavior: 'smooth' });
    for (const el of road.el.querySelectorAll('.road-flash')) el.classList.remove('road-flash');
    for (const el of road.el.querySelectorAll(`[data-rk="${CSS.escape(key)}"]`)) { el.classList.add('road-flash'); setTimeout(() => el.classList.remove('road-flash'), 2200); }
  };

  // The strip: the whole road at a glance, with the window you are looking through. Click or drag it to move.
  const win = h('div', { class: 'road-scrub-win', role: 'presentation' });
  const strip = h('div', { class: 'road-scrub', 'aria-hidden': 'true' },
    h('div', { class: 'road-scrub-line' }),
    layers.lights !== false && m.posts.map((p) => h('i', { class: 'road-scrub-dot', style: `left:${(road.xOf(p.date) / road.width) * 100}%;--c:${LIGHT_COLOR[p.light]}` })),
    layers.milestones !== false && m.milestones.map((ms) => h('i', { class: 'road-scrub-flag', style: `left:${(road.xOf(ms.date) / road.width) * 100}%` })),
    road.keys.map((k) => h('i', { class: `road-scrub-ks${k.major ? '' : ' minor'}`, style: `left:${(road.xOf(k.date) / road.width) * 100}%` })),
    road.risks.map((r) => h('i', { class: 'road-scrub-risk', style: `left:${(road.xOf(r.from) / road.width) * 100}%;width:${(Math.max(0, road.xOf(r.to) - road.xOf(r.from)) / road.width) * 100}%;--c:${r.band.color}` })),
    h('i', { class: 'road-scrub-now', style: `left:${(road.nowX / road.width) * 100}%` }),
    win);
  const stage = h('div', { class: 'road-stage' },
    scroller,
    h('button', { class: 'road-nav left', 'aria-label': t('plan.road.earlier'), onclick: () => jump(-1) }, icon('chevronLeft', 18)),
    h('button', { class: 'road-nav right', 'aria-label': t('plan.road.later'), onclick: () => jump(1) }, icon('chevronRight', 18)));
  const sync = () => {
    const frac = scroller.clientWidth / scroller.scrollWidth;
    win.style.width = `${Math.min(100, frac * 100)}%`;
    win.style.left = `${(scroller.scrollLeft / scroller.scrollWidth) * 100}%`;
    stage.classList.toggle('at-start', scroller.scrollLeft <= 2);
    stage.classList.toggle('at-end', scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 2);
  };
  scroller.addEventListener('scroll', sync);
  let scrub = null;
  const scrubTo = (clientX) => {
    const r = strip.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    scroller.scrollLeft = frac * scroller.scrollWidth - scroller.clientWidth / 2;
  };
  strip.addEventListener('pointerdown', (e) => { scrub = true; strip.setPointerCapture(e.pointerId); scrubTo(e.clientX); });
  strip.addEventListener('pointermove', (e) => { if (scrub) scrubTo(e.clientX); });
  strip.addEventListener('pointerup', () => { scrub = null; });
  requestAnimationFrame(() => {
    // The guess was off by more than a little: draw again at the width the road really has.
    if (fit && scroller.clientWidth && Math.abs(scroller.clientWidth - viewW) > 24) { fitW = scroller.clientWidth; ctx.render(); return; }
    if (fit) scroller.scrollLeft = Math.max(0, road.xOf(fit.from)); else toToday(false);
    sync();
  });

  const set = (patch) => { ui = { ...ui, ...patch }; saveUi(); ctx.render(); };
  const setLayer = (id, value) => set({ layers: { ...ui.layers, [id]: value } });
  const counts = { lights: m.posts.length, labels: m.posts.length, tasks: m.tasks.length, milestones: m.milestones.length, objectives: m.objSigns.length, goals: m.signs.length, finish: m.plans.length,
    knowledge: knowledge.filter((k) => k.major && k.date >= m.from && k.date <= m.to).length, risks: road.risks.length, minor: mobilize ? keyDates(mobilize, { minor: true, from: m.from, to: m.to }).filter((k) => !k.major).length : 0 };
  const key = ui.key && h('section', { class: 'road-key', 'aria-label': t('plan.road.signKey') },
    h('header', { class: 'road-panel-head' }, h('h3', {}, icon('mapTrifold', 15), t('plan.road.signKey')), h('span', { class: 'muted small' }, t('plan.road.switchASignOffTo'))),
    h('ul', { class: 'road-key-list' }, ROAD_LAYERS.filter((l) => !l.mobilize || mobilize).map((l) => {
      const parentOff = l.under && ui.layers[l.under] === false;
      const isOn = l.id === 'minor' ? !!ui.layers.minor : ui.layers[l.id] !== false;
      return h('li', { class: `road-key-row${l.under ? ' under' : ''}${parentOff ? ' off' : ''}` },
        h('label', {},
          h('input', { type: 'checkbox', class: 'toggle toggle-xs', checked: isOn, disabled: parentOff, onchange: (e) => setLayer(l.id, e.target.checked) }),
          h('i', { class: l.glyph, style: l.id === 'lights' ? `--c:${LIGHT_COLOR.green}` : null, 'aria-hidden': 'true' }),
          h('span', {}, h('strong', {}, l.label), h('small', { class: 'muted' }, l.sub)),
          h('span', { class: 'road-key-n', title: t('plan.road.onThisStretchOfRoad') }, String(counts[l.id] ?? 0))));
    })),
    h('div', { class: 'road-key-also' },
      h('span', {}, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.green}` }), t('plan.road.doneOrOnTrack')),
      h('span', {}, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.amber}` }), t('plan.road.behind')),
      h('span', {}, h('i', { class: 'lg-light', style: `--c:${LIGHT_COLOR.red}` }), t('plan.road.stillAheadOrMissed')),
      h('span', {}, h('i', { class: 'lg-now' }), t('plan.road.today')),
      mobilize && h('span', {}, h('i', { class: 'lg-ks done' }), t('plan.road.tickedDone')),
      road.risks.length > 0 && RISK_BANDS.map((b) => h('span', {}, h('i', { class: 'lg-risk', style: `--c:${b.color}` }), t('plan.risk.bandRisk', { band: b.label })))));

  // The road book: what is on the road, in order, like a rally driver's notes.
  const rows = roadBook(m, road.keys, layers, road.risks).filter((r) => r.date >= m.from && r.date <= m.to);
  const inRange = rows.filter((r) => (ui.range === 'ahead' ? r.date >= m.now : ui.range === 'passed' ? r.date < m.now : true));
  const list = ui.range === 'passed' ? [...inRange].reverse() : inRange;
  let picked = null;
  const entries = list.map((r, i) => {
    const li = h('li', { class: 'rb-entry', 'data-key': r.key },
      h('button', { type: 'button', class: 'rb-hit', onclick: () => pick(r.key, true), 'aria-label': t('plan.road.showItOnTheRoad', { kind: r.kind, title: r.title, date: short(r.date) }) },
        h('span', { class: 'rb-n' }, String(i + 1)),
        h('span', { class: 'rb-when' }, h('strong', {}, short(r.date)), h('small', {}, distance(r.date, m.now))),
        h('i', { class: r.glyph, style: r.colour ? `--c:${r.colour}` : null, 'aria-hidden': 'true' }),
        h('span', { class: 'rb-text' }, h('small', { class: 'rb-kind' }, r.kind), h('span', { class: 'rb-title' }, r.title), r.sub && h('small', { class: 'muted' }, r.sub))),
      r.href && h('a', { class: 'rb-open', href: r.href }, r.open ?? t('plan.road.openInMobilize')));
    return li;
  });
  const pick = (k, scroll) => {
    const r = rows.find((x) => x.key === k);
    if (!r) return;
    picked?.classList.remove('on');
    picked = entries.find((li) => li.dataset.key === k) ?? null;
    picked?.classList.add('on');
    if (scroll) show(r.date, r.key); else { show(r.date, r.key); picked?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  };
  book = ui.book ? { pick } : null;
  const bookEl = ui.book && h('section', { class: 'road-book', 'aria-label': t('plan.road.roadBook') },
    h('header', { class: 'road-panel-head' },
      h('h3', {}, icon('listNumbers', 15), t('plan.road.roadBook')),
      h('div', { class: 'join', role: 'radiogroup', 'aria-label': t('plan.road.whichStretch') }, [['ahead', t('plan.road.ahead')], ['all', t('plan.road.all')], ['passed', t('plan.road.passed')]].map(([id, label]) =>
        h('button', { class: `btn btn-xs join-item${ui.range === id ? ' btn-active' : ''}`, role: 'radio', 'aria-checked': String(ui.range === id), onclick: () => set({ range: id }) }, label)))),
    entries.length ? h('ol', { class: 'rb-list' }, entries) : h('p', { class: 'muted small' }, ui.range === 'ahead' ? t('plan.road.nothingAheadOnThisStretch') : t('plan.road.nothingHereWithTheseSigns')),
    h('p', { class: 'muted small rb-foot' }, t('plan.road.ofSignsClickOneTo', { n: entries.length, n2: rows.length })));

  const passed = m.posts.filter((p) => p.date < m.now);
  const ahead = m.posts.filter((p) => p.date >= m.now);
  const count = (lst, l) => lst.filter((p) => p.light === l).length;
  return h('div', { class: 'roadmap-road' },
    h('div', { class: 'road-tools' },
      h('label', { class: 'road-plan' }, h('span', { class: 'muted small' }, t('plan.road.plan')),
        h('select', { class: 'select select-sm', onchange: (e) => { planPick = e.target.value; ctx.render(); } },
          // With plans side by side (often overlapping), the whole framework is one road.
          [...(plans.length > 1 && rootOf(doc) ? [{ id: rootOf(doc).id, title: t('plan.road.allPlansEndToEnd') }] : []), ...plans].map((p) => h('option', { value: p.id, selected: p.id === planPick }, p.title)))),
      objectives.length > 1 && h('label', { class: 'road-plan' }, h('span', { class: 'muted small' }, t('plan.road.objective')),
        h('select', { class: 'select select-sm', onchange: (e) => { objectivePick = e.target.value; ctx.render(); } },
          [{ id: '', title: t('plan.road.everyObjective') }, ...objectives.map((o, i) => ({ id: o.id, title: `O${i + 1} · ${o.title}` }))].map((o) => h('option', { value: o.id, selected: o.id === objectivePick }, o.title)))),
      h('div', { class: 'road-tally' },
        h('span', {}, h('strong', {}, String(passed.length)), t('plan.road.lightsPassed'), h('b', { class: 'tg' }, count(passed, 'green')), t('plan.road.green'), h('b', { class: 'ta' }, count(passed, 'amber')), t('plan.road.amber'), h('b', { class: 'tr' }, count(passed, 'red')), t('plan.road.red')),
        h('span', {}, h('strong', {}, String(ahead.length)), t('plan.road.stillAhead')),
        road.keys.length > 0 && h('span', {}, h('strong', {}, String(road.keys.filter((k) => k.date >= m.now).length)), t('plan.road.yellowSignsAhead')),
        road.risks.length > 0 && h('span', {}, h('strong', {}, String(road.risks.filter((r) => r.to >= m.now).length)), t('plan.risk.warningsAhead'))),
      h('span', { class: 'spacer' }),
      h('div', { class: 'join' }, Object.keys(DAY_PX).map((z) => h('button', { class: `btn btn-xs join-item${z === zoom ? ' btn-active' : ''}`, onclick: () => { zoom = z; ctx.render(); } }, z[0].toUpperCase() + z.slice(1)))),
      h('button', { class: 'btn btn-xs', onclick: () => toToday() }, t('plan.road.today')),
      h('button', { class: `btn btn-xs${ui.key ? ' btn-active' : ''}`, 'aria-pressed': String(!!ui.key), onclick: () => set({ key: !ui.key }) }, icon('mapTrifold', 13), t('plan.road.signKey')),
      h('button', { class: `btn btn-xs${ui.book ? ' btn-active' : ''}`, 'aria-pressed': String(!!ui.book), onclick: () => set({ book: !ui.book }) }, icon('listNumbers', 13), t('plan.road.roadBook'))),
    h('div', { class: `road-body${ui.book ? ' with-book' : ''}` },
      h('div', { class: 'road-main' },
        stage,
        strip,
        h('p', { class: 'road-hint muted small' }, icon('pan', 14), t('plan.road.theRoadRunsSidewaysDrag')),
        key),
      bookEl));
}
export { parse };
