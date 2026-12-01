import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/Shell.js';
import { uiPrompt } from '../ui/dialog.js';
import { session, isHosted, onServerEvent, refetchDoc } from '../platform/storage.js';
import { mapDocName } from '../platform/maps.js';
import { saveSnapshot } from './ThenNowTray.js';
import { locale, t } from '../i18n/index.js';

const SVG = 'http://www.w3.org/2000/svg';
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify(body ?? {}) });
const MOVES = new Set(['moveActor']);
/** The ids an op touches (a batch: all of its steps'). */
const idsOf = (op) => (op.op === 'batch' ? op.ops.flatMap(idsOf) : op.id ? [op.id] : []);
const movedBy = (op) => (op.op === 'batch' ? op.ops.flatMap(movedBy) : MOVES.has(op.op) ? [op.id] : []);

/**
 * Facilitation mode, the page's side (alpha 0.9, stage 5). See server/live.js.
 *
 * Joining a session: the page takes the map as the session holds it and
 * stops saving the whole map. Each change made here goes to the server as a
 * small op; changes from others arrive on the event stream and are applied
 * on top, with this page's own unconfirmed changes laid over them again, so
 * everyone ends up where the server's order says (the last change wins).
 *
 * Kept light: no locks and no prompts. Someone else's move glides into
 * place; a card you're holding never moves under you (their change waits
 * until you let go, then yours lands after it); a refused change (say, to a
 * card someone just deleted) brings the map back in line with a short note.
 */
export function LiveClient(ctx) {
  const { store, mapView, stage } = ctx;
  const mapId = ctx.mapId;
  const base = `/api/live/maps/${encodeURIComponent(mapId)}`;
  const me = session()?.sessionTag ?? null;
  const api = {
    active: false, info: null, people: new Map(), following: false,
    get isFacilitator() { return !!this.info && this.info.facilitator.tag === me; },
    start, end, control, follow, onChange: null,
  };
  if (!isHosted()) return api;

  let seq = 0, cidN = 0, queued = [], timer = null, sending = false;
  const pending = []; // { cid, ops } sent or about to be, not yet heard back on the stream
  const held = new Set(); // ids this page is dragging right now
  let waiting = []; // others' changes held back until the drag ends
  const changed = () => { api.onChange?.(); bar.render(); };

  /* ---- Sending this page's changes ---- */
  store.addEventListener('change', (e) => {
    if (!api.active || e.remote) return;
    if (e.preview) { for (const id of idsOf(e.op)) held.add(id); return; }
    if (e.op?.op === 'load') return;
    queued.push(e.op);
    clearTimeout(timer);
    timer = setTimeout(flush, 60);
  });
  document.addEventListener('pointerup', () => setTimeout(release), true);

  async function flush() {
    if (sending || !queued.length || !api.active) return;
    const entry = { cid: `${me}.${Date.now().toString(36)}.${++cidN}`, ops: queued };
    queued = [];
    pending.push(entry);
    sending = true;
    try {
      const res = await post(`${base}/ops`, { cid: entry.cid, ops: entry.ops });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        drop(entry.cid);
        toast(out.error ?? t('mapper.live.thatChangeDidntReachThe'), 'error');
        await rejoin();
      } else if (out.rejected?.length) {
        if (out.seq == null) drop(entry.cid);
        toast(t('mapper.live.someoneElseChangedOrRemoved'), 'info');
        await rejoin();
      }
    } catch {
      // The network dropped: try again shortly, in order.
      drop(entry.cid);
      queued = [...entry.ops, ...queued];
      setTimeout(flush, 1500);
    } finally {
      sending = false;
      if (queued.length) flush();
    }
  }
  const drop = (cid) => { const i = pending.findIndex((p) => p.cid === cid); if (i >= 0) pending.splice(i, 1); };

  /* ---- Others' changes ---- */
  onServerEvent('op', (msg) => {
    if (msg.mapId !== mapId || !api.active) return;
    if (msg.seq <= seq) return;
    if (msg.seq > seq + 1) { catchUp(); return; }
    if (waiting.length || msg.ops.some((op) => idsOf(op).some((id) => held.has(id)))) { waiting.push(msg); seq = msg.seq; return; }
    take(msg);
    seq = msg.seq;
  });

  function take(msg) {
    if (pending.some((p) => p.cid === msg.cid)) { drop(msg.cid); return; } // our own, already shown
    mapView.glide(msg.ops.flatMap(movedBy));
    for (const op of msg.ops) { try { store.apply(op, { history: false, remote: true }); } catch { /* already gone here */ } }
    // Our changes the server hasn't confirmed yet come after these in its order: lay them over again.
    for (const p of [...pending, { ops: queued }]) for (const op of p.ops) { try { store.apply(op, { history: false, remote: true }); } catch { /* it lost: the server will say */ } }
    if (msg.by?.tag && msg.by.tag !== me) seen(msg.by.tag, { name: msg.by.name });
  }

  function release() {
    if (!held.size) return;
    held.clear();
    const list = waiting;
    waiting = [];
    for (const msg of list) take(msg);
  }

  async function catchUp() {
    const res = await fetch(`${base}/ops?since=${seq}`);
    const out = await res.json().catch(() => null);
    if (!res.ok || !out || out.reset) return rejoin();
    for (const msg of out.ops) { if (msg.seq > seq) { take(msg); seq = msg.seq; } }
  }

  /* ---- Joining and leaving ---- */
  async function rejoin() {
    const res = await fetch(`${base}?doc=1`);
    const out = await res.json().catch(() => null);
    if (!res.ok || !out?.session) return leave(false);
    api.info = out.session;
    seq = out.seq;
    pending.length = 0;
    queued = [];
    waiting = [];
    store.saveHold = true;
    store.load(ctx.actions.migrate(out.doc));
    if (!api.active) { api.active = true; ping(); }
    applyState();
    changed();
  }

  async function leave(fetchMap = true) {
    const was = api.active;
    api.active = false;
    api.info = null;
    api.people.clear();
    clearInterval(beat);
    mapView.focus(null);
    document.body.classList.remove('live-frozen');
    // The session saved the map: take it as saved, without saving it again from every page.
    if (was && fetchMap) {
      const doc = await refetchDoc(mapDocName(mapId));
      if (doc) store.load(ctx.actions.migrate(doc));
    }
    store.saveHold = false;
    drawPresence();
    changed();
  }

  onServerEvent('live', (msg) => {
    if (msg.mapId !== mapId) return;
    if (msg.kind === 'state') {
      if (!msg.session) { if (api.active) { leave(); if (!msg.ended) return; toast(api.isFacilitator ? t('mapper.live.sessionEnded') : t('mapper.live.theFacilitatorEndedTheSession')); } return; }
      if (!api.active) { rejoin(); return; }
      api.info = msg.session;
      applyState();
      changed();
    } else if (msg.kind === 'presence' && msg.who?.tag !== me) {
      seen(msg.who.tag, { name: msg.who.name, colour: msg.who.colour, editing: msg.editing });
    } else if (msg.kind === 'camera' && api.active && api.following && !api.isFacilitator) {
      const { x, y, scale } = msg.camera;
      const r = stage.svgEl.getBoundingClientRect();
      stage.scale = scale;
      stage.moveTo(r.width / 2 - x * scale, r.height / 2 - y * scale);
      following = true;
      stage.dispatchEvent('camera');
    }
  });

  let shownSpot = null;
  function applyState() {
    const s = api.info;
    document.body.classList.toggle('live-frozen', !!s?.frozen && !api.isFacilitator);
    const spot = s?.spotlight?.join() ?? null;
    if (spot !== shownSpot) { shownSpot = spot; mapView.focus(s?.spotlight ?? null); }
    if (!s?.follow) api.following = false;
    else if (!api.isFacilitator && !followAsked) { followAsked = true; api.following = true; }
    if (!s?.follow) followAsked = false;
  }
  let followAsked = false;

  /* ---- Presence: soft outlines, no locks ---- */
  const presence = document.createElementNS(SVG, 'g');
  presence.setAttribute('class', 'live-presence');
  stage.overlayLayer.node.append(presence);
  function seen(tag, info) {
    const was = api.people.get(tag) ?? {};
    api.people.set(tag, { ...was, ...Object.fromEntries(Object.entries(info).filter(([, v]) => v !== undefined)), at: Date.now() });
    drawPresence();
    bar.render();
  }
  function drawPresence() {
    const now = Date.now();
    presence.replaceChildren();
    if (!api.active) return;
    for (const [tag, p] of api.people) {
      if (now - p.at > 40_000) { api.people.delete(tag); continue; }
      if (now - p.at > 20_000) continue; // quiet for a while: the outline fades away
      for (const id of p.editing ?? []) {
        const a = mapView.world.actors[id];
        if (!a) continue;
        const g = document.createElementNS(SVG, 'g');
        g.innerHTML = `<rect x="${a.x - a.w / 2 - 11}" y="${a.y - a.h / 2 - 11}" width="${a.w + 22}" height="${a.h + 22}" rx="12"/>`;
        g.setAttribute('style', `--who:${p.colour ?? '#1f6fd6'}`);
        if (p.name) { const tt = document.createElementNS(SVG, 'text'); tt.setAttribute('x', String(a.x - a.w / 2 - 8)); tt.setAttribute('y', String(a.y - a.h / 2 - 17)); tt.textContent = p.name; g.append(tt); }
        presence.append(g);
      }
    }
  }
  store.addEventListener('change', () => { if (api.active && api.people.size) drawPresence(); });
  setInterval(() => { if (api.active) { drawPresence(); bar.render(); } }, 5000);

  let pingTimer = null, beat = null;
  function ping() {
    clearTimeout(pingTimer);
    pingTimer = setTimeout(() => {
      if (!api.active) return;
      const body = { editing: [...mapView.selection].filter((id) => store.map.actors[id]) };
      if (api.isFacilitator && api.info?.follow) body.camera = cameraNow();
      post(`${base}/presence`, body).catch(() => {});
    }, 250);
    clearInterval(beat);
    beat = setInterval(() => { if (api.active) ping(); }, 15_000);
  }
  mapView.addEventListener('selection', () => { if (api.active) ping(); });

  /* ---- Follow me ---- */
  const cameraNow = () => { const r = stage.svgEl.getBoundingClientRect(); return { x: (r.width / 2 - stage.x) / stage.scale, y: (r.height / 2 - stage.y) / stage.scale, scale: stage.scale }; };
  let following = false;
  stage.addEventListener('camera', () => {
    if (!api.active) return;
    if (api.isFacilitator && api.info?.follow) ping();
    if (following) { following = false; return; } // our own move to follow them
  });
  // Anyone following can step out by moving the board themselves.
  for (const type of ['wheel', 'pointerdown']) stage.svgEl.addEventListener(type, () => { if (api.following && !api.isFacilitator) { api.following = false; bar.render(); } }, { passive: true });
  function follow(on) { api.following = on; bar.render(); }

  /* ---- The facilitator's controls ---- */
  async function start() {
    store.flush?.();
    const res = await post(`${base}/start`);
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { toast(out.error ?? t('mapper.live.couldntStartASession'), 'error'); return; }
    await rejoin();
  }
  async function control(action, extra = {}) {
    const res = await post(`${base}/control`, { action, ...extra });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { toast(out.error ?? t('mapper.live.thatDidntWork'), 'error'); return null; }
    if (action !== 'end') { api.info = out.session; applyState(); changed(); }
    return out;
  }
  async function end() {
    if (!(await control('end'))) return;
    await leave();
    const label = await uiPrompt(t('mapper.mapper.name'), t('mapper.live.liveSession', { date: new Date().toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) }), { title: t('mapper.live.saveASnapshotOfHow'), ok: t('mapper.live.saveSnapshot'), help: t('mapper.live.youCanCompareItLater') });
    if (label != null) { if (saveSnapshot(ctx, label)) toast(t('mapper.thenNowTray.snapshotSaved')); }
  }

  /* ---- The bar at the top of the board while live ---- */
  const bar = LiveBar(api);
  (async () => {
    const res = await fetch(base).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (out?.session) rejoin();
  })();
  return api;
}

function LiveBar(api) {
  const el = h('div', { class: 'live-bar', hidden: true, role: 'status', 'aria-live': 'polite' });
  document.querySelector('main')?.append(el);
  let tick = null;
  function render() {
    el.hidden = !api.active;
    clearInterval(tick);
    if (!api.active) { el.replaceChildren(); return; }
    const s = api.info;
    const here = [...api.people.values()].filter((p) => Date.now() - p.at < 40_000).length + 1;
    const left = s.round ? Math.max(0, s.round.endsAt - Date.now()) : 0;
    const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
    el.replaceChildren(
      h('span', { class: 'live-dot', 'aria-hidden': 'true' }), h('b', {}, t('mapper.live.live')),
      h('span', {}, t('mapper.live.here', { here })),
      s.round && left > 0 && h('span', { class: 'chip live-chip round' }, icon('timeline', 12), clock(left), s.round.addOnly && t('mapper.live.addOnly'), s.round.anonymous && t('mapper.live.anonymous')),
      s.frozen && h('span', { class: 'chip live-chip frozen' }, api.isFacilitator ? t('mapper.live.pausedForEveryoneElse') : t('mapper.live.pausedByTheFacilitator')),
      s.spotlight && h('span', { class: 'chip live-chip spot' }, t('mapper.live.spotlight')),
      s.follow && !api.isFacilitator && (api.following
        ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => api.follow(false) }, t('mapper.live.followingTheFacilitatorStop'))
        : h('button', { type: 'button', class: 'btn btn-xs', onclick: () => api.follow(true) }, t('mapper.facilitatePanel.followTheFacilitator'))),
      s.follow && api.isFacilitator && h('span', { class: 'chip live-chip spot' }, t('mapper.live.othersFollowYou')));
    if (s.round && left > 0) tick = setInterval(() => { if (Math.max(0, s.round.endsAt - Date.now()) <= 0) { clearInterval(tick); render(); } else el.querySelector('.round')?.replaceChildren(icon('timeline', 12), clock(Math.max(0, s.round.endsAt - Date.now())), s.round.addOnly ? ' · add only' : '', s.round.anonymous ? ' · anonymous' : ''); }, 1000);
  }
  return { render };
}
