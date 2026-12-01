/**
 * Idle sign-out in the browser (d, 2026-11-29): after the platform's limit
 * (30 minutes unless the platform admin changes it) with nobody using Dashi
 * in any tab, sign out and go to the sign-in page, which says why. Two
 * minutes before, a quiet bar offers "Stay signed in". While someone is
 * busy (typing a long piece, say) the page tells the server now and then,
 * so the server's own idle check (server/app.js sessionOf) agrees.
 *
 * Activity is shared between tabs through localStorage, so reading in one
 * tab keeps the others signed in.
 */
import { h } from '../ui/dom.js';
import { t } from '../i18n/index.js';

const KEY = 'dashi.active';
const WARN_MS = 2 * 60_000;
const PING_MS = 4 * 60_000;
const read = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const write = (tt) => { try { localStorage.setItem(KEY, String(tt)); } catch { /* private window: this tab only */ } };

/** Where the page is in its idle time: 'ok', 'warn' (with ms left) or 'out'. Pure, so it can be tested. */
export function idleState(now, lastActive, minutes) {
  const limit = minutes * 60_000;
  const idle = now - lastActive;
  if (idle >= limit) return { state: 'out', left: 0 };
  const warnAt = limit - Math.min(WARN_MS, limit / 4);
  return idle >= warnAt ? { state: 'warn', left: limit - idle } : { state: 'ok', left: limit - idle };
}

export function watchIdle(minutes) {
  let mine = Date.now();
  let lastWrite = 0;
  let lastPing = Date.now();
  let leaving = false;
  const last = () => Math.max(mine, read());
  const mark = () => {
    mine = Date.now();
    if (mine - lastWrite > 10_000) { write(mine); lastWrite = mine; }
  };
  mark();
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input']) addEventListener(ev, mark, { passive: true, capture: true });
  addEventListener('scroll', mark, { passive: true, capture: true });

  const left = h('span', {});
  const stay = h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => { mark(); write(mine); ping(true); bar.hidden = true; } }, t('shell.idle.staySignedIn'));
  const bar = h('div', { class: 'idle-warn', role: 'alertdialog', 'aria-live': 'assertive', 'aria-label': t('shell.idle.aboutToSignOut'), hidden: true },
    h('span', {}, t('shell.idle.youllBeSignedOutIn'), left, t('shell.idle.becauseNobodyIsUsingDashi')), stay);
  document.body.append(bar);

  const out = async () => {
    if (leaving) return;
    leaving = true;
    try { await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-toolbox': '1' } }); } catch { /* signed out anyway when the server sees it */ }
    location.assign(`/login.html?idle=1&next=${encodeURIComponent(location.pathname + location.search + location.hash)}`);
  };
  async function ping(force = false) {
    if (!force && (last() <= lastPing || Date.now() - lastPing < PING_MS)) return;
    lastPing = Date.now();
    try {
      const res = await fetch('/api/auth/ping', { method: 'POST', headers: { 'x-toolbox': '1' } });
      if (res.status === 401) out();
    } catch { /* offline: try again next time */ }
  }
  const tick = () => {
    const s = idleState(Date.now(), last(), minutes);
    if (s.state === 'out') return out();
    const showing = !bar.hidden;
    bar.hidden = s.state !== 'warn';
    if (s.state === 'warn') {
      const sec = Math.ceil(s.left / 1000);
      left.textContent = sec > 60 ? t('shell.idle.minutes', { n: Math.ceil(sec / 60) }) : t('shell.idle.seconds', { n: sec });
      if (!showing) stay.focus({ preventScroll: true });
    }
    ping();
  };
  setInterval(tick, 5_000);
  // Back to a tab that slept: check at once.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}
