/**
 * The server's answer to "who am I, and where am I?" (/api/session), fetched
 * once per page and shared: platform/storage.js and i18n/index.js both wait
 * on it, so a page asks only once. null when there is no server (the local
 * prototype) or it doesn't answer in 5 seconds.
 */
const inBrowser = typeof window !== 'undefined' && typeof location !== 'undefined';

export const sessionReady = inBrowser && location.protocol.startsWith('http')
  ? fetch('/api/session', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
    .then(async (res) => (res.ok && res.headers.get('content-type')?.includes('application/json') ? res.json() : null))
    .catch(() => null)
  : Promise.resolve(null);
