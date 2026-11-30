/**
 * Signed Open Badges on the server (alpha 0.8, stage 2).
 *
 * One platform key signs every badge for now (d, 2026-11-30): an RSA key, made the first time a
 * badge is issued, sealed in platform_secrets under SOCIAL_SECRET_KEY like the Stripe keys. A
 * BADGE_SIGNING_KEY Fly secret (a PEM private key) wins over the saved one. Only the public half
 * ever leaves the server. Badges are VC-JWTs (Open Badges 3.0, section 8.2), RS256.
 *
 *   GET  /api/badges/issuer                the issuer profile (public)
 *   GET  /api/badges/key                   the public key as a JWK; the `kid` in every badge points here (public)
 *   GET  /api/badges/achievements/<cid>    a stub so the achievement id resolves (public)
 *   GET  /api/badges/<id>                  one badge: the credential, the JWT, and whether it checks out (public, by its unguessable id)
 *   GET  /api/badges/mine                  my badges in this org
 *   POST /api/badges/claim                 { cartridgeId }  issue my badge for a finished course (once)
 *   POST /api/badges/<id>/revoke           { reason }  the org's teachers take a badge back
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';
import { HttpError, json, readJson } from './http.js';
import { credentialFor, jwtClaims, decodeJwt, earnedOf, issuerProfile } from '../src/learning/badges.js';

export const BADGES_SCHEMA = [
  `CREATE TABLE badges (
     id TEXT PRIMARY KEY,
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     staff_id TEXT NOT NULL,
     user_id TEXT,
     cartridge_id TEXT NOT NULL,
     name TEXT NOT NULL,
     jwt TEXT NOT NULL,
     issued_at TEXT NOT NULL,
     revoked_at TEXT,
     revoked_reason TEXT);
   CREATE INDEX badges_person ON badges (org_id, staff_id);`,
];

const b64url = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/** Sign a payload as a JWT, RS256. */
export function signJwt(payload, privateKey, kid) {
  const head = b64url({ alg: 'RS256', typ: 'JWT', kid });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url');
  return `${head}.${body}.${sig}`;
}

/** Check a JWT against a public key. → { ok, payload, why } */
export function verifyJwt(jwt, publicKey) {
  const parts = String(jwt ?? '').split('.');
  if (parts.length !== 3) return { ok: false, payload: null, why: 'Not a signed badge' };
  const read = decodeJwt(jwt);
  if (!read) return { ok: false, payload: null, why: 'The badge can’t be read' };
  if (read.header.alg !== 'RS256') return { ok: false, payload: read.payload, why: 'Signed in a way Dashi doesn’t use' };
  let good;
  try { good = verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], 'base64url')); } catch { good = false; }
  return good ? { ok: true, payload: read.payload, why: '' } : { ok: false, payload: read.payload, why: 'The signature doesn’t match: the badge was changed, or signed by someone else' };
}

/**
 * @param {{ q: (sql: string) => any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   orgById: (id: string) => any, origin: () => string, sealer: { seal: (o: any) => string, open: (s: string) => any },
 *   mayRevoke: (a: any) => boolean, audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void,
 *   envKey?: string }} deps
 */
export function badgeRoutes({ q, now, newId, readDoc, orgById, origin, sealer, mayRevoke, audit, envKey = process.env.BADGE_SIGNING_KEY }) {
  let cached = null;
  /** The platform key: the Fly secret, else the saved one, else a new one saved now. */
  function key() {
    if (cached) return cached;
    let pem = envKey || null;
    if (!pem) {
      const row = q("SELECT sealed FROM platform_secrets WHERE name = 'badge_signing_key'").get();
      // A saved key that won't open (SOCIAL_SECRET_KEY changed) is never replaced: every badge already
      // issued would stop checking out. Put the old SOCIAL_SECRET_KEY back, or set BADGE_SIGNING_KEY.
      if (row) {
        try { pem = sealer.open(row.sealed).v ?? null; } catch { pem = null; }
        if (!pem) throw new HttpError(503, 'The badge signing key can’t be opened. Badges can’t be signed or checked until it can.');
      }
    }
    if (!pem) {
      pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      q("INSERT INTO platform_secrets (name, sealed, hint, set_at, set_by) VALUES ('badge_signing_key', ?, ?, ?, 'platform')")
        .run(sealer.seal({ v: pem }), null, now());
    }
    const privateKey = createPrivateKey(pem);
    const publicKey = createPublicKey(privateKey);
    const jwk = /** @type {any} */ (publicKey.export({ format: 'jwk' }));
    const thumb = createHash('sha256').update(JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n })).digest('base64url');
    cached = { privateKey, publicKey, jwk: { ...jwk, kid: thumb, use: 'sig', alg: 'RS256' }, thumb };
    return cached;
  }
  const kidUrl = () => `${origin()}/api/badges/key`;

  const view = (r, { withJwt = true } = {}) => {
    const { ok, payload, why } = verifyJwt(r.jwt, key().publicKey);
    return {
      id: r.id, name: r.name, cartridgeId: r.cartridge_id, issuedAt: r.issued_at,
      revoked: r.revoked_at ? { at: r.revoked_at, reason: r.revoked_reason ?? '' } : null,
      check: { ok: ok && !r.revoked_at, signed: ok, why: r.revoked_at ? 'Taken back by the organisation that issued it' : why },
      credential: payload?.vc ?? null,
      ...(withJwt ? { jwt: r.jwt } : {}),
    };
  };

  async function handle(req, res, a, path) {
    if (!path.startsWith('/api/badges')) return false;
    const method = req.method;
    let m;

    if (path === '/api/badges/issuer' && method === 'GET') return json(res, 200, issuerProfile(origin()));
    if (path === '/api/badges/key' && method === 'GET') return json(res, 200, key().jwk);
    if (/^\/api\/badges\/achievements\/[\w-]+$/.test(path) && method === 'GET') {
      return json(res, 200, { id: `${origin()}${path}`, type: ['Achievement'], note: 'A course in Dashi. Each badge carries the full achievement.' });
    }
    if (path === '/api/badges/mine' && method === 'GET') {
      if (!a.user || !a.org || !a.member || !a.staffId) throw new HttpError(401, 'Sign in to your organisation first');
      const rows = q('SELECT * FROM badges WHERE org_id = ? AND staff_id = ? ORDER BY issued_at DESC').all(a.org.id, a.staffId);
      return json(res, 200, { badges: rows.map((r) => view(r)) });
    }
    if ((m = path.match(/^\/api\/badges\/(bdg_[\w-]+)$/)) && method === 'GET') {
      const r = q('SELECT * FROM badges WHERE id = ?').get(m[1]);
      if (!r) throw new HttpError(404, 'No badge with that address');
      return json(res, 200, view(r));
    }

    if (!a.user) throw new HttpError(401, 'Sign in first');
    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');

    if (path === '/api/badges/claim' && method === 'POST') {
      if (!a.staffId) throw new HttpError(403, 'Badges go to people on the team');
      const body = await readJson(req, 2_000);
      const cid = String(body?.cartridgeId ?? '');
      const c = readDoc(a.org.id, 'teach')?.cartridges?.[cid];
      if (!c || c.status !== 'published') throw new HttpError(404, 'No such course');
      const e = readDoc(a.org.id, 'learn')?.people?.[a.staffId]?.enrolments?.[cid];
      if (!earnedOf(c, e)) throw new HttpError(400, 'Finish every required part of the course first');
      const had = q('SELECT * FROM badges WHERE org_id = ? AND staff_id = ? AND cartridge_id = ? AND revoked_at IS NULL').get(a.org.id, a.staffId, cid);
      if (had) return json(res, 200, view(had));
      const id = newId('bdg');
      const salt = randomBytes(8).toString('hex');
      const recipientHash = `sha256$${createHash('sha256').update(String(a.user.email ?? '').trim().toLowerCase() + salt).digest('hex')}`;
      const org = orgById(a.org.id);
      const credential = credentialFor({ id, c, org: org?.name ?? a.org.name, origin: origin(), issuer: 'Dashi', recipientHash, salt, issuedOn: now() });
      const jwt = signJwt(jwtClaims(credential), key().privateKey, kidUrl());
      q('INSERT INTO badges (id, org_id, staff_id, user_id, cartridge_id, name, jwt, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, a.org.id, a.staffId, a.user.id, cid, credential.name, jwt, credential.validFrom);
      audit(a, 'badge.issue', credential.name, { badge: id, cartridge: cid }, req);
      return json(res, 200, view(q('SELECT * FROM badges WHERE id = ?').get(id)));
    }
    if ((m = path.match(/^\/api\/badges\/(bdg_[\w-]+)\/revoke$/)) && method === 'POST') {
      const r = q('SELECT * FROM badges WHERE id = ? AND org_id = ?').get(m[1], a.org.id);
      if (!r) throw new HttpError(404, 'No such badge');
      if (!mayRevoke(a)) throw new HttpError(403, 'Only the organisation’s teachers can take a badge back');
      const body = await readJson(req, 2_000);
      q('UPDATE badges SET revoked_at = ?, revoked_reason = ? WHERE id = ?').run(now(), String(body?.reason ?? '').slice(0, 300), r.id);
      audit(a, 'badge.revoke', r.name, { badge: r.id }, req);
      return json(res, 200, view(q('SELECT * FROM badges WHERE id = ?').get(r.id)));
    }
    return false;
  }
  return { handle, key };
}
