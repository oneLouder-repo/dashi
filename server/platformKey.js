/**
 * A platform signing key, by name (alpha 0.8): an RSA key made the first time it's needed, sealed in
 * platform_secrets under SOCIAL_SECRET_KEY like the Stripe keys. A PEM private key in an env var wins
 * over the saved one. Only the public half ever leaves the server. Badges use 'badge_signing_key',
 * LTI uses 'lti_signing_key'.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { HttpError } from './http.js';

/**
 * @param {{ q: (sql: string) => any, now: () => string, sealer: { seal: (o: any) => string, open: (s: string) => any },
 *   name: string, envKey?: string|null, what?: string }} deps
 * @returns {() => { privateKey: import('node:crypto').KeyObject, publicKey: import('node:crypto').KeyObject, jwk: any, thumb: string }}
 */
export function platformKey({ q, now, sealer, name, envKey = null, what = 'signing' }) {
  let cached = null;
  return function key() {
    if (cached) return cached;
    let pem = envKey || null;
    if (!pem) {
      const row = q('SELECT sealed FROM platform_secrets WHERE name = ?').get(name);
      // A saved key that won't open (SOCIAL_SECRET_KEY changed) is never replaced: everything already
      // signed with it would stop checking out. Put the old SOCIAL_SECRET_KEY back, or set the env key.
      if (row) {
        try { pem = sealer.open(row.sealed).v ?? null; } catch { pem = null; }
        if (!pem) throw new HttpError(503, `The ${what} key can’t be opened. Nothing can be signed or checked with it until it can.`);
      }
    }
    if (!pem) {
      pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      q("INSERT INTO platform_secrets (name, sealed, hint, set_at, set_by) VALUES (?, ?, ?, ?, 'platform')").run(name, sealer.seal({ v: pem }), null, now());
    }
    const privateKey = createPrivateKey(pem);
    const publicKey = createPublicKey(privateKey);
    const jwk = /** @type {any} */ (publicKey.export({ format: 'jwk' }));
    const thumb = createHash('sha256').update(JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n })).digest('base64url');
    cached = { privateKey, publicKey, jwk: { ...jwk, kid: thumb, use: 'sig', alg: 'RS256' }, thumb };
    return cached;
  };
}
