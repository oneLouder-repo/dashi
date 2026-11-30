/**
 * Where documents live. Two modes, with the same calls:
 *
 * Hosted (the Node server in server/): the page asks /api/session who is
 * signed in and which org this address belongs to, and gets that org's
 * documents with the answer. Reads come from that copy; saves go back to
 * the server. A visitor who isn't signed in gets only what the org has
 * published (the server filters it), and can't save.
 *
 * Local (no server: opened from a static host or the prototype): the
 * browser's local storage, keyed by org.
 *   org-toolbox:v3:registry              which orgs exist, which is open, who is signed in
 *   org-toolbox:v3:<orgId>/<docName>     one document of one org (org, strategy, data, map/<id>, ...)
 *
 * Every document belongs to an org, so nothing leaks between them.
 */
import { applyRegistry } from '../plugins.js';
import { setLocalMode } from '../ui/netlight.js'; // Wraps fetch first, so the header's save light sees every call.

// Bump the version when the example data changes shape, so everyone starts fresh.
const ROOT = 'org-toolbox:v3:';
export const REGISTRY_KEY = `${ROOT}registry`;

const inBrowser = typeof window !== 'undefined' && typeof location !== 'undefined';

/** The server's answer to "who am I, and where am I?", or null when running locally. */
let hosted = null;
if (inBrowser && location.protocol.startsWith('http')) {
  try {
    const res = await fetch('/api/session', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) hosted = await res.json();
  } catch {
    // No server here: run locally.
  }
}
if (inBrowser) setLocalMode(!hosted);
// The platform admin's plugin registry: names, looks, statuses and installed plugins.
applyRegistry(hosted?.plugins);
export const session = () => hosted;
// Idle sign-out (alpha 0.7.x): every signed-in page watches for a person, and signs out after the platform's limit.
if (inBrowser && hosted?.user && hosted.idleMinutes > 0) import('./idle.js').then((m) => m.watchIdle(hosted.idleMinutes)).catch(() => { /* the server still signs idle sessions out */ });
export const isHosted = () => !!hosted;
/** May this page save a document? Hosted, the server says per document (platform/access.js); local, always. */
export const docModeOf = (name) => hosted?.docModes?.[name] ?? 'write';
export const canWriteDoc = (name) => docModeOf(name) === 'write';
/** The server's limits (largest upload), when hosted. */
export const hostedLimits = () => hosted?.limits ?? null;

// Hosted pages for staff need someone signed in; public site pages don't.
if (hosted && inBrowser) {
  const publicPage = document.body?.classList.contains('site-page');
  const target = !hosted.org ? '/' : !hosted.user && !publicPage ? `/login.html?next=${encodeURIComponent(location.pathname + location.search + location.hash)}` : null;
  if (target && location.pathname !== '/' && location.pathname !== '/platform.html') {
    location.replace(target);
    await new Promise(() => {}); // Stop this page here while the browser moves on.
  }
  // Signed in, but not on this org's staff: staff pages aren't theirs. Point them at their own orgs.
  const staffOnly = !publicPage && !['/', '/login.html', '/platform.html', '/help.html'].includes(location.pathname);
  if (hosted.org && hosted.user && !hosted.member && staffOnly) {
    notAMember(hosted);
    await new Promise(() => {});
  }
}

function notAMember({ org, user, orgs }) {
  const box = document.createElement('main');
  box.className = 'not-member';
  box.style.cssText = 'max-width:520px;margin:12vh auto;padding:24px;font-family:system-ui,sans-serif;line-height:1.5';
  const title = document.createElement('h1');
  title.textContent = `You’re not on ${org.name}’s staff`;
  const p = document.createElement('p');
  p.textContent = `You’re signed in as ${user.email}. Ask ${org.name}’s admin to add you under Organisation → People, or open one of your own organisations.`;
  const list = document.createElement('ul');
  for (const o of orgs ?? []) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `/auth/switch?org=${encodeURIComponent(o.id)}&next=/`;
    a.textContent = o.name;
    li.append(a);
    list.append(li);
  }
  const site = document.createElement('p');
  const back = document.createElement('a');
  back.href = '/';
  back.textContent = `See ${org.name}’s public site`;
  site.append(back);
  box.append(title, p, ...(orgs?.length ? [list] : []), site);
  document.body.replaceChildren(box);
}

export function readKey(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeKey(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Storage can be unavailable (private mode, quota). The tool still works in memory.
    return false;
  }
}

/** The org whose documents are read and written; set by session.js. */
let activeOrgId = hosted?.org?.id ?? (inBrowser ? readKey(REGISTRY_KEY)?.currentOrgId : null) ?? 'org-example';
export const setActiveOrg = (id) => { if (!hosted) activeOrgId = id; };
export const activeOrg = () => activeOrgId;

export const docKey = (name, orgId = activeOrgId) => `${ROOT}${orgId}/${name}`;

/* Hosted: documents come with the session; saves are sent, one at a time per document. */
const cache = hosted?.docs ?? {};
const sending = {};
/**
 * The version of each document this page last loaded or saved. Saves send
 * it, and the server refuses one that started from an older version than
 * it holds (someone else saved in between), instead of overwriting.
 */
const versions = { ...(hosted?.versions ?? {}) };
const conflicted = new Set();
async function send(name) {
  const job = sending[name];
  if (!job || job.busy) return;
  job.busy = true;
  while (job.next) {
    const doc = job.next;
    job.next = null;
    try {
      // No keepalive here: browsers cap keepalive requests at 64 KB in total, so
      // a big document (a map) or a few saves in a row would fail outright.
      const res = await fetch(`/api/docs/${encodeURIComponent(name)}`, {
        method: 'PUT', headers: versionHeaders(name), body: JSON.stringify(doc),
      });
      if (res.status === 409) {
        conflicted.add(name);
        job.next = null;
        const why = (await res.json().catch(() => ({}))).error;
        window.dispatchEvent(new CustomEvent('toolbox:save-conflict', { detail: { name, why } }));
        saveProblem(name, why ?? 'Someone else saved changes here. Reload to see them.');
        break;
      }
      if (res.ok) {
        const answer = await res.clone().json().catch(() => ({}));
        if (answer.version != null) versions[name] = answer.version;
      }
      if (!res.ok) {
        const why = (await res.json().catch(() => ({}))).error;
        saveProblem(name, why ?? (res.status === 403 ? 'You can’t change this here.' : `The server said ${res.status}.`));
      }
      else if (job.loud && !job.next) { job.loud = false; saved(name); }
      job.retries = 0;
    } catch (err) {
      console.warn(`Saving ${name}: the request failed`, err);
      job.next ??= doc;
      // Try again shortly (2s, 4s, 8s… up to a minute); the next change also retries.
      job.retries = (job.retries ?? 0) + 1;
      if (job.retries > 2) saveProblem(name, 'The server could not be reached. Your changes will be saved when it’s back.');
      clearTimeout(job.timer);
      job.timer = setTimeout(() => send(name), Math.min(60000, 1000 * 2 ** job.retries));
      break;
    }
  }
  job.busy = false;
}
// Leaving the page: send whatever is still waiting, if it's small enough to go with keepalive.
if (hosted) window.addEventListener('pagehide', () => {
  for (const [name, job] of Object.entries(sending)) {
    if (!job.next) continue;
    const body = JSON.stringify(job.next);
    if (new Blob([body]).size > 60000) continue;
    fetch(`/api/docs/${encodeURIComponent(name)}`, { method: 'PUT', keepalive: true, headers: versionHeaders(name), body }).catch(() => {});
  }
});
function versionHeaders(name) {
  const headers = { 'content-type': 'application/json', 'x-toolbox': '1' };
  if (versions[name] != null) headers['x-doc-version'] = String(versions[name]);
  return headers;
}
/** Tell the page a change was saved (the header shows a short note). */
function saved(name) {
  window.dispatchEvent(new CustomEvent('toolbox:saved', { detail: { name } }));
}
function saveProblem(name, why) {
  console.warn(`Saving ${name} failed: ${why}`);
  window.dispatchEvent(new CustomEvent('toolbox:save-failed', { detail: { name, why } }));
}

export function loadDoc(name, orgId) {
  if (hosted) return orgId && orgId !== activeOrgId ? null : (cache[name] ? structuredClone(cache[name]) : null);
  return readKey(docKey(name, orgId));
}

/**
 * Save a document. Pages hear 'toolbox:saved' once it's stored, or
 * 'toolbox:save-failed' if it can't be; `quiet` saves (first-time seeds)
 * don't announce themselves.
 */
export function saveDoc(name, doc, orgId, { quiet = false } = {}) {
  if (inBrowser) window.dispatchEvent(new CustomEvent('toolbox:save-sent', { detail: { name } }));
  if (hosted) {
    if (orgId && orgId !== activeOrgId) return false;
    cache[name] = structuredClone(doc);
    if (!hosted.canEdit) return false;
    // A document whose plugin this person can't use (or only reads): the server would refuse it.
    if (!canWriteDoc(name)) { if (!quiet) saveProblem(name, 'This belongs to a plugin that isn’t switched on for you, so it can’t be changed here.'); return false; }
    if (conflicted.has(name)) { saveProblem(name, 'Someone else saved changes here. Reload the page to see them before you go on.'); return false; }
    const job = (sending[name] ??= {});
    job.next = cache[name];
    if (!quiet) job.loud = true;
    send(name);
    return true;
  }
  const ok = writeKey(docKey(name, orgId), doc);
  if (!quiet && inBrowser) {
    if (ok) saved(name);
    else saveProblem(name, 'This browser wouldn’t store it (private window, or storage is full). It is kept until you close the page.');
  }
  return ok;
}

/** Remove every document of an org (local only; the server deletes hosted orgs). */
export function clearOrg(orgId) {
  if (hosted) return;
  const prefix = `${ROOT}${orgId}/`;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
  } catch {
    // Nothing stored, nothing to clear.
  }
}

/** Save a store's document shortly after each change. */
export function autosaveDoc(name, store, delay = 400) {
  let timer;
  const orgId = activeOrgId;
  store.addEventListener('change', () => {
    // A live session (the mapper's facilitation mode) saves through the server instead.
    if (store.saveHold) return;
    if (inBrowser) window.dispatchEvent(new CustomEvent('toolbox:save-pending', { detail: { name } }));
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; saveDoc(name, store.doc, orgId); }, delay);
  });
  // Leaving the page (another plugin, a reload) inside the wait would drop the last change: send it now.
  if (inBrowser) {
    const flush = () => { if (!timer) return; clearTimeout(timer); timer = null; saveDoc(name, store.doc, orgId); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    store.flush = flush;
  }
}

/** Load a document, or create it from a seed function the first time. */
export function loadOrSeed(name, seed, orgId) {
  const doc = loadDoc(name, orgId);
  if (doc) return doc;
  const fresh = seed();
  saveDoc(name, fresh, orgId, { quiet: true });
  return fresh;
}

/**
 * Call fn(doc) when someone else saves this document: another tab, or
 * (hosted) another person. A public site uses it to update live while
 * staff edit dashboards or program data.
 */
const listeners = {};
let events = null;
export function onDocChange(name, fn) {
  if (hosted) {
    (listeners[name] ??= []).push(fn);
    // A preview inside another Dashi page doesn't listen for itself: the page
    // around it sends it changes (postMessage). Browsers allow only six open
    // connections to a server, so a page full of previews, each holding an
    // event stream open, left nothing for following a link.
    if (framed()) return;
    events ??= listen();
    return;
  }
  window.addEventListener('storage', (e) => {
    if (e.key !== docKey(name) || !e.newValue) return;
    try {
      fn(JSON.parse(e.newValue));
    } catch {
      // Ignore a half-written value; the next save brings a whole one.
    }
  });
}

/**
 * Hosted: listen for another kind of server event on the page's one event
 * stream (the mapper's facilitation mode uses `op` and `live`). Returns a
 * function that stops listening.
 */
export function onServerEvent(type, fn) {
  if (!hosted || framed()) return () => {};
  events ??= listen();
  const handler = (e) => { try { fn(JSON.parse(e.data)); } catch (err) { console.warn(`Server event ${type}:`, err); } };
  events.addEventListener(type, handler);
  return () => events?.removeEventListener(type, handler);
}

/** Hosted: fetch a document fresh from the server (its version too), as if it had just changed. */
export async function refetchDoc(name) {
  if (!hosted) return loadDoc(name);
  const res = await fetch(`/api/docs/${encodeURIComponent(name)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) return null;
  const doc = await res.json();
  const v = res.headers.get('x-doc-version');
  if (v != null) versions[name] = Number(v);
  conflicted.delete(name);
  cache[name] = doc;
  return structuredClone(doc);
}

const framed = () => { try { return window.self !== window.top; } catch { return true; } };

/** Hosted: the server announces which documents changed; fetch the ones someone is listening for. */
function listen() {
  const source = new EventSource('/api/events');
  // Let go of the stream when leaving the page, so the next page's requests aren't kept waiting.
  addEventListener('pagehide', () => {
    source.close();
    // Back on this page from the browser's cache: listen again.
    addEventListener('pageshow', (e) => { if (e.persisted) events = listen(); }, { once: true });
  }, { once: true });
  source.addEventListener('doc', async (e) => {
    const { name, by } = JSON.parse(e.data);
    if (by && by === hosted.sessionTag) return; // Our own save coming back.
    if (!listeners[name]) return;
    try {
      const res = await fetch(`/api/docs/${encodeURIComponent(name)}`, { headers: { accept: 'application/json' } });
      if (!res.ok) return;
      const doc = await res.json();
      const v = res.headers.get('x-doc-version');
      if (v != null) versions[name] = Number(v);
      conflicted.delete(name);
      cache[name] = doc;
      for (const fn of listeners[name]) fn(structuredClone(doc));
    } catch {
      // Missed one; the next change brings it.
    }
  });
  return source;
}
