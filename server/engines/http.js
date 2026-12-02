/**
 * The plain-fetch call the OpenAI and Gemini engines share (alpha 0.10): no SDK,
 * so the Docker image and npm ci stay as they are. A 90 s timeout, two retries on
 * a busy or unreachable provider, and errors that carry a status but never the key.
 */
export const TIMEOUT_MS = 90_000;
const RETRY = new Set([408, 409, 500, 502, 503, 504, 529]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {string} url @param {Record<string, string>} headers @param {any} body
 * @param {{ fetch?: typeof fetch, retries?: number, timeoutMs?: number, pause?: number }} [opts]
 */
export async function postJson(url, headers, body, { fetch: f = globalThis.fetch, retries = 2, timeoutMs = TIMEOUT_MS, pause = 800 } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      const err = new Error(e?.name === 'TimeoutError' ? 'timed out' : 'network');
      err.name = e?.name === 'TimeoutError' ? 'APIConnectionTimeoutError' : 'APIConnectionError';
      if (attempt < retries && err.name === 'APIConnectionError') { await wait(pause * (attempt + 1)); continue; }
      throw err;
    }
    if (res.ok) return res.json();
    if (attempt < retries && RETRY.has(res.status)) { await wait(pause * (attempt + 1)); continue; }
    let message = '';
    try { const j = await res.json(); message = String(j?.error?.message ?? j?.error?.status ?? ''); } catch { /* no body */ }
    throw Object.assign(new Error(message.slice(0, 300)), { status: res.status });
  }
}
