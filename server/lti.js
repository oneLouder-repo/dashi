/**
 * LTI 1.3 on the server (alpha 0.8, stage 5): Dashi as a tool inside an org's own LMS. Organization
 * plan and up (d, 2026-11-30). The pure parts are in src/learning/lti.js.
 *
 * Everything happens on the org's own address, so one LMS registration belongs to one org.
 *
 *   GET|POST /lti/login                     OIDC login start: → the LMS's auth address with state and nonce
 *   POST     /lti/launch                    the LMS posts the signed id_token here (redirect URI and target link)
 *   GET      /api/lti/jwks                  Dashi's public key, for deep-linking answers and grade requests (public)
 *   GET      /api/lti/session/<token>       the launched course, or the courses to pick from (the token is the key)
 *   POST     /api/lti/session/<token>/done  { blockId, done }  mark a part done, and send the score back
 *   POST     /api/lti/session/<token>/pick  { cartridgeId }  the signed deep-linking answer for the LMS
 *   GET      /api/lti/setup                 Teach: the addresses to paste into the LMS, and the registered LMSs
 *   POST     /api/lti/platforms             Teach: register or change an LMS
 *   DELETE   /api/lti/platforms/<id>        Teach: forget an LMS
 *   POST     /api/lti/platforms/<id>/test   Teach: fetch the LMS's public keys
 *
 * Learners are known only by the LMS's opaque `sub`. The launch state lives on the server, not in a
 * cookie, because LMSs frame tools and browsers drop third-party cookies.
 */
import { createPublicKey, randomBytes } from 'node:crypto';
import { HttpError, json, page, readBody, readJson, redirect, CSP } from './http.js';
import { safeUrl } from './social.js';
import { signJwt, verifyJwt } from './badges.js';
import { decodeJwt } from '../src/learning/badges.js';
import { snapshotOf } from '../src/learning/lyceum.js';
import { CLAIM, SCOPE_SCORE, checkLaunch, courseOf, isTeacherRole, deepLinkClaims, clientAssertion, requiredOf, scoreOf, scoresUrl } from '../src/learning/lti.js';

export const LTI_SCHEMA = [
  `CREATE TABLE lti_platforms (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     name TEXT NOT NULL, issuer TEXT NOT NULL, client_id TEXT NOT NULL, deployment_ids TEXT NOT NULL DEFAULT '[]',
     auth_url TEXT NOT NULL, token_url TEXT, jwks_url TEXT NOT NULL, site_url TEXT,
     made_at TEXT NOT NULL, made_by TEXT, last_launch_at TEXT, last_error TEXT,
     UNIQUE (org_id, issuer, client_id));
   CREATE TABLE lti_states (
     state TEXT PRIMARY KEY, nonce TEXT NOT NULL, platform_id TEXT NOT NULL REFERENCES lti_platforms(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL);
   CREATE TABLE lti_launches (
     token TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     platform_id TEXT NOT NULL REFERENCES lti_platforms(id) ON DELETE CASCADE,
     kind TEXT NOT NULL, sub TEXT NOT NULL, deployment_id TEXT NOT NULL, cartridge_id TEXT, teacher INTEGER NOT NULL DEFAULT 0,
     lineitem TEXT, scopes TEXT NOT NULL DEFAULT '[]', return_url TEXT, dl_return TEXT, dl_data TEXT,
     made_at TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at TEXT);
   CREATE TABLE lti_progress (
     platform_id TEXT NOT NULL REFERENCES lti_platforms(id) ON DELETE CASCADE, sub TEXT NOT NULL, cartridge_id TEXT NOT NULL,
     done TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL, grade_sent_at TEXT, grade_error TEXT,
     PRIMARY KEY (platform_id, sub, cartridge_id));`,
];

const LAUNCH_HOURS = 8;
const STATE_MINUTES = 10;
const originOfUrl = (u) => { try { return new URL(u).origin; } catch { return null; } };
const listOf = (raw) => [...new Set(String(Array.isArray(raw) ? raw.join(' ') : raw ?? '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 20);

/**
 * @param {{ q: (sql: string) => any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   orgById: (id: string) => any, originOf: (org: any) => string, key: () => { privateKey: any, publicKey: any, jwk: any, thumb: string },
 *   mayLink: (org: any) => boolean, mayManage: (a: any) => boolean, audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void,
 *   fetchImpl?: typeof fetch, allowLocal?: boolean, nowMs?: () => number }} deps
 */
export function ltiRoutes({ q, now, newId, readDoc, orgById, originOf, key, mayLink, mayManage, audit, fetchImpl = fetch, allowLocal = false, nowMs = Date.now }) {
  const nowSec = () => Math.floor(nowMs() / 1000);
  const toolUrls = (org) => {
    const site = originOf(org);
    return { loginUrl: `${site}/lti/login`, launchUrl: `${site}/lti/launch`, deepLinkUrl: `${site}/lti/launch`, jwksUrl: `${site}/api/lti/jwks`, domain: new URL(site).host };
  };

  /* -------------------------------------------------------------- framing */

  /** The LMS addresses that may frame Dashi's LTI pages: each registered LMS's own origins. */
  const frameOrigins = (orgId, extra = []) => {
    const out = new Set(extra.filter(Boolean));
    for (const p of q('SELECT issuer, auth_url, site_url FROM lti_platforms WHERE org_id = ?').all(orgId)) {
      for (const u of [p.issuer, p.auth_url, p.site_url]) { const o = originOfUrl(u); if (o && /^https?:\/\//.test(o)) out.add(o); }
    }
    return [...out];
  };
  /** Let the org's LMSs frame this response, and let its form post back to them (deep linking). */
  function frameable(res, org, token = null) {
    if (!org) return;
    const launch = token ? q('SELECT dl_return FROM lti_launches WHERE token = ? AND org_id = ?').get(token, org.id) : null;
    const origins = frameOrigins(org.id, [originOfUrl(launch?.dl_return)]).join(' ');
    res.removeHeader('x-frame-options');
    res.setHeader('content-security-policy', CSP.replace("frame-ancestors 'self'", `frame-ancestors 'self' ${origins}`).replace("form-action 'self'", `form-action 'self' ${origins}`));
  }

  /* ------------------------------------------------------------ LMS keys */

  const jwksCache = new Map();
  /** The LMS's public key for this `kid`, fetched from its JWKS address (and fetched again once if the kid is new). */
  async function platformKey(p, kid) {
    for (let fresh = 0; fresh < 2; fresh++) {
      let c = jwksCache.get(p.id);
      if (!c || fresh || c.at < nowMs() - 3600_000) {
        if (c && fresh && c.at > nowMs() - 60_000) break;
        await safeUrl(p.jwks_url, { allowLocal });
        const res = await fetchImpl(p.jwks_url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new HttpError(502, `The LMS’s key address said ${res.status}`);
        const body = await res.json().catch(() => null);
        c = { at: nowMs(), keys: Array.isArray(body?.keys) ? body.keys : [] };
        jwksCache.set(p.id, c);
      }
      const jwk = c.keys.find((k) => (kid ? k.kid === kid : true) && k.kty === 'RSA');
      if (jwk) return createPublicKey({ key: jwk, format: 'jwk' });
    }
    throw new HttpError(400, 'The LMS signed the launch with a key it doesn’t publish');
  }

  /* --------------------------------------------------------------- login */

  async function paramsOf(req, url) {
    if (req.method === 'GET') return url.searchParams;
    return new URLSearchParams((await readBody(req, 20_000)).toString('utf8'));
  }

  async function login(req, res, a, url) {
    const p = await paramsOf(req, url);
    const iss = p.get('iss') ?? '';
    const clientId = p.get('client_id');
    if (!iss || !p.get('login_hint')) return page(res, 400, 'This isn’t an LTI launch', 'Open Dashi from a course in your LMS.');
    const rows = q('SELECT * FROM lti_platforms WHERE org_id = ? AND issuer = ?').all(a.org.id, iss).filter((r) => !clientId || r.client_id === clientId);
    if (!rows.length) return page(res, 400, 'This LMS isn’t registered', `Ask a teacher at ${a.org.name} to register it in Teach, under Records.`);
    if (rows.length > 1) return page(res, 400, 'Which registration?', 'This LMS is registered more than once here. Its launch has to name its client id.');
    const plat = rows[0];
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    q('DELETE FROM lti_states WHERE expires_at < ?').run(nowMs());
    q('INSERT INTO lti_states (state, nonce, platform_id, expires_at) VALUES (?, ?, ?, ?)').run(state, nonce, plat.id, nowMs() + STATE_MINUTES * 60_000);
    const to = new URL(plat.auth_url);
    const add = { scope: 'openid', response_type: 'id_token', response_mode: 'form_post', prompt: 'none', client_id: plat.client_id,
      redirect_uri: toolUrls(a.org).launchUrl, login_hint: p.get('login_hint'), state, nonce };
    for (const [k, v] of Object.entries(add)) to.searchParams.set(k, v);
    if (p.get('lti_message_hint')) to.searchParams.set('lti_message_hint', p.get('lti_message_hint'));
    return redirect(res, to.toString());
  }

  /* -------------------------------------------------------------- launch */

  async function launch(req, res, a) {
    const p = new URLSearchParams((await readBody(req, 200_000)).toString('utf8'));
    if (p.get('error')) return page(res, 400, 'The LMS didn’t sign you in', String(p.get('error_description') || p.get('error')).slice(0, 300));
    const st = q('SELECT * FROM lti_states WHERE state = ?').get(p.get('state') ?? '');
    if (st) q('DELETE FROM lti_states WHERE state = ?').run(st.state);
    if (!st || st.expires_at < nowMs()) return page(res, 400, 'This launch has expired', 'Open it again from your LMS.');
    const plat = q('SELECT * FROM lti_platforms WHERE id = ? AND org_id = ?').get(st.platform_id, a.org.id);
    if (!plat) return page(res, 400, 'This LMS isn’t registered', 'Ask a teacher to register it in Teach, under Records.');
    const jwt = p.get('id_token') ?? '';
    const read = decodeJwt(jwt);
    const fail = (why) => { q('UPDATE lti_platforms SET last_error = ? WHERE id = ?').run(why, plat.id); return page(res, 400, 'Dashi couldn’t open this', why); };
    if (!read) return fail('The launch can’t be read');
    let sig = { ok: false, payload: null };
    // Twice at most: an LMS that changed its key under the same kid gets its keys fetched again.
    for (let i = 0; i < 2 && !sig.ok; i++) {
      if (i) { const c = jwksCache.get(plat.id); if (!c || c.at > nowMs() - 60_000) break; jwksCache.delete(plat.id); }
      try { sig = verifyJwt(jwt, await platformKey(plat, read.header.kid)); } catch (e) { return fail(e instanceof HttpError ? e.message : `Couldn’t fetch the LMS’s keys (${e.message})`); }
    }
    if (!sig.ok) return fail('The launch’s signature doesn’t match the keys the LMS publishes');
    const claims = sig.payload;
    const check = checkLaunch(claims, { issuer: plat.issuer, clientId: plat.client_id, deploymentIds: JSON.parse(plat.deployment_ids), nonce: st.nonce, nowSec: nowSec() });
    if (!check.ok) return fail(check.why);
    const token = randomBytes(24).toString('base64url');
    const base = { token, org: a.org.id, plat: plat.id, kind: check.kind, sub: String(claims.sub).slice(0, 255), dep: String(claims[CLAIM.deploymentId]), teacher: isTeacherRole(claims) ? 1 : 0 };
    const returnUrl = claims[CLAIM.launchPresentation]?.return_url ?? null;
    if (check.kind === 'resource') {
      const cid = courseOf(claims);
      const c = readDoc(a.org.id, 'teach')?.cartridges?.[cid];
      if (!c || c.status !== 'published') return fail(cid ? 'That course isn’t published in Dashi any more' : 'The link doesn’t say which Dashi course to open. Add it again with the LMS’s content picker');
      const ags = claims[CLAIM.ags] ?? {};
      q(`INSERT INTO lti_launches (token, org_id, platform_id, kind, sub, deployment_id, cartridge_id, teacher, lineitem, scopes, return_url, made_at, expires_at)
         VALUES (?, ?, ?, 'resource', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(token, base.org, base.plat, base.sub, base.dep, cid, base.teacher, ags.lineitem ?? null, JSON.stringify(ags.scope ?? []), returnUrl, now(), nowMs() + LAUNCH_HOURS * 3600_000);
    } else {
      if (!base.teacher) return fail('Only teachers can pick a Dashi course for the LMS');
      const dl = claims[CLAIM.dlSettings];
      q(`INSERT INTO lti_launches (token, org_id, platform_id, kind, sub, deployment_id, teacher, dl_return, dl_data, return_url, made_at, expires_at)
         VALUES (?, ?, ?, 'deeplink', ?, ?, 1, ?, ?, ?, ?, ?)`)
        .run(token, base.org, base.plat, base.sub, base.dep, dl.deep_link_return_url, dl.data ?? null, returnUrl, now(), nowMs() + 3600_000);
    }
    q('UPDATE lti_platforms SET last_launch_at = ?, last_error = NULL WHERE id = ?').run(now(), plat.id);
    q('DELETE FROM lti_launches WHERE expires_at < ?').run(nowMs());
    return redirect(res, `/lti.html?s=${token}`);
  }

  /* ---------------------------------------------------- the launched page */

  const launchOf = (a, token) => {
    const l = q('SELECT * FROM lti_launches WHERE token = ? AND org_id = ?').get(token, a.org?.id ?? '');
    if (!l || l.expires_at < nowMs()) throw new HttpError(404, 'This launch has ended. Open it again from your LMS.');
    return l;
  };
  const progressOf = (l) => JSON.parse(q('SELECT done FROM lti_progress WHERE platform_id = ? AND sub = ? AND cartridge_id = ?').get(l.platform_id, l.sub, l.cartridge_id)?.done ?? '[]');
  const courseFor = (l) => {
    const c = readDoc(l.org_id, 'teach')?.cartridges?.[l.cartridge_id];
    if (!c || c.status !== 'published') throw new HttpError(404, 'That course isn’t published any more');
    return c;
  };

  const tokens = new Map();
  /** An AGS access token for this LMS (client_credentials, signed with Dashi's key). */
  async function agsToken(plat) {
    const t = tokens.get(plat.id);
    if (t && t.until > nowMs() + 30_000) return t.token;
    if (!plat.token_url) throw new HttpError(400, 'The LMS’s token address isn’t registered');
    await safeUrl(plat.token_url, { allowLocal });
    const assertion = signJwt(clientAssertion({ clientId: plat.client_id, tokenUrl: plat.token_url, nowSec: nowSec(), jti: randomBytes(16).toString('hex') }), key().privateKey, key().thumb);
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion, scope: SCOPE_SCORE });
    const res = await fetchImpl(plat.token_url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString(), signal: AbortSignal.timeout(10_000) });
    const r = await res.json().catch(() => null);
    if (!res.ok || !r?.access_token) throw new HttpError(502, `The LMS wouldn’t give a grade token (${res.status})`);
    tokens.set(plat.id, { token: r.access_token, until: nowMs() + Math.max(60, Number(r.expires_in) || 3600) * 1000 });
    return r.access_token;
  }
  /** Send this learner's score to the LMS's grade column. → { sent, note } */
  async function sendScore(l, snap, done) {
    if (!l.lineitem || !JSON.parse(l.scopes).includes(SCOPE_SCORE)) return { sent: false, note: '' };
    const plat = q('SELECT * FROM lti_platforms WHERE id = ?').get(l.platform_id);
    let note = '';
    try {
      const target = scoresUrl(l.lineitem);
      await safeUrl(target, { allowLocal });
      const tok = await agsToken(plat);
      const res = await fetchImpl(target, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/vnd.ims.lis.v1.score+json' }, body: JSON.stringify(scoreOf(snap, done, l.sub, now())), signal: AbortSignal.timeout(10_000) });
      if (!res.ok) note = `The LMS said ${res.status} to the score`;
    } catch (e) { note = e instanceof HttpError ? e.message : `Couldn’t reach the LMS (${e.message})`; }
    q('UPDATE lti_progress SET grade_sent_at = COALESCE(?, grade_sent_at), grade_error = ? WHERE platform_id = ? AND sub = ? AND cartridge_id = ?').run(note ? null : now(), note || null, l.platform_id, l.sub, l.cartridge_id);
    return { sent: !note, note };
  }

  async function session(req, res, a, path) {
    const m = path.match(/^\/api\/lti\/session\/([\w-]{20,64})(\/done|\/pick)?$/);
    if (!m) return false;
    const l = launchOf(a, m[1]);
    const org = orgById(l.org_id);
    if (!mayLink(org)) throw new HttpError(403, 'LTI is on the Organization plan and up');
    if (!m[2] && req.method === 'GET') {
      if (l.kind === 'deeplink') {
        const carts = Object.values(readDoc(l.org_id, 'teach')?.cartridges ?? {}).filter((c) => c.status === 'published')
          .map((c) => ({ id: c.id, title: c.title, summary: c.summary ?? '', parts: requiredOf(snapshotOf(c)).length })).sort((x, y) => x.title.localeCompare(y.title));
        return json(res, 200, { kind: 'deeplink', org: { name: org.name }, courses: carts, used: !!l.used_at });
      }
      const c = courseFor(l);
      return json(res, 200, { kind: 'resource', org: { name: org.name }, course: { id: c.id, ...snapshotOf(c) }, done: progressOf(l), counts: requiredOf(snapshotOf(c)),
        grades: !!l.lineitem && JSON.parse(l.scopes).includes(SCOPE_SCORE), teacher: !!l.teacher, returnUrl: l.return_url });
    }
    if (req.method !== 'POST') throw new HttpError(405, 'Use POST');
    if (m[2] === '/done') {
      if (l.kind !== 'resource') throw new HttpError(400, 'Nothing to mark here');
      const body = await readJson(req, 2_000);
      const c = courseFor(l);
      const snap = snapshotOf(c);
      const bid = String(body?.blockId ?? '');
      if (!snap.blocks.some((b) => b.id === bid)) throw new HttpError(404, 'No such part');
      const done = new Set(progressOf(l));
      if (body?.done === false) done.delete(bid); else done.add(bid);
      q(`INSERT INTO lti_progress (platform_id, sub, cartridge_id, done, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(platform_id, sub, cartridge_id) DO UPDATE SET done = excluded.done, updated_at = excluded.updated_at`)
        .run(l.platform_id, l.sub, l.cartridge_id, JSON.stringify([...done]), now());
      const grade = await sendScore(l, snap, [...done]);
      return json(res, 200, { done: [...done], grade });
    }
    if (m[2] === '/pick') {
      if (l.kind !== 'deeplink') throw new HttpError(400, 'This launch isn’t a course picker');
      if (l.used_at) throw new HttpError(400, 'A course was already picked in this window. Start again from the LMS to add another.');
      const body = await readJson(req, 2_000);
      const c = readDoc(l.org_id, 'teach')?.cartridges?.[String(body?.cartridgeId ?? '')];
      if (!c || c.status !== 'published') throw new HttpError(404, 'No such published course');
      const plat = q('SELECT * FROM lti_platforms WHERE id = ?').get(l.platform_id);
      const claims = deepLinkClaims({ clientId: plat.client_id, issuer: plat.issuer, deploymentId: l.deployment_id, nowSec: nowSec(), nonce: randomBytes(16).toString('hex'),
        launchUrl: toolUrls(org).launchUrl, course: { id: c.id, title: c.title, summary: c.summary ?? '', required: requiredOf(snapshotOf(c)).length }, data: l.dl_data });
      q('UPDATE lti_launches SET used_at = ? WHERE token = ?').run(now(), l.token);
      return json(res, 200, { returnUrl: l.dl_return, jwt: signJwt(claims, key().privateKey, key().thumb) });
    }
    return false;
  }

  /* ---------------------------------------------------------------- Teach */

  const platformView = (r) => {
    const n = q('SELECT COUNT(*) AS learners, SUM(grade_error IS NOT NULL) AS gradeErrors FROM lti_progress WHERE platform_id = ?').get(r.id) ?? {};
    return { id: r.id, name: r.name, issuer: r.issuer, clientId: r.client_id, deploymentIds: JSON.parse(r.deployment_ids), authUrl: r.auth_url, tokenUrl: r.token_url,
      jwksUrl: r.jwks_url, siteUrl: r.site_url, madeAt: r.made_at, lastLaunchAt: r.last_launch_at, lastError: r.last_error, learners: n.learners ?? 0, gradeErrors: n.gradeErrors ?? 0 };
  };
  const setup = (org) => ({ tool: toolUrls(org), platforms: q('SELECT * FROM lti_platforms WHERE org_id = ? ORDER BY made_at').all(org.id).map(platformView) });

  async function teach(req, res, a, path) {
    if (!a.user) throw new HttpError(401, 'Sign in first');
    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');
    if (!mayManage(a)) throw new HttpError(403, 'LTI needs Teach, with permission to change it');
    if (!mayLink(a.org)) throw new HttpError(403, 'LTI is on the Organization plan and up');
    const method = req.method;
    let m;
    if (path === '/api/lti/setup' && method === 'GET') return json(res, 200, setup(a.org));
    if (path === '/api/lti/platforms' && method === 'POST') {
      const b = await readJson(req, 8_000);
      const name = String(b?.name ?? '').trim().slice(0, 80) || 'LMS';
      const issuer = String(b?.issuer ?? '').trim().slice(0, 300);
      const clientId = String(b?.clientId ?? '').trim().slice(0, 200);
      if (!issuer || !clientId) throw new HttpError(400, 'The LMS shows an issuer (platform id) and a client id when you add Dashi as a tool: both are needed');
      const url = async (raw, label, need = true) => {
        if (!String(raw ?? '').trim()) { if (need) throw new HttpError(400, `Paste the LMS’s ${label}`); return null; }
        try { return (await safeUrl(raw, { allowLocal })).toString(); } catch (e) { throw new HttpError(400, `${label}: ${e.message}`); }
      };
      const row = { authUrl: await url(b.authUrl, 'authentication request address'), tokenUrl: await url(b.tokenUrl, 'access token address', false),
        jwksUrl: await url(b.jwksUrl, 'public keyset address'), siteUrl: await url(b.siteUrl, 'web address', false) };
      const deps = JSON.stringify(listOf(b.deploymentIds));
      const old = b?.id ? q('SELECT * FROM lti_platforms WHERE id = ? AND org_id = ?').get(String(b.id), a.org.id) : null;
      const clash = q('SELECT id FROM lti_platforms WHERE org_id = ? AND issuer = ? AND client_id = ?').get(a.org.id, issuer, clientId);
      if (clash && clash.id !== old?.id) throw new HttpError(400, 'That LMS and client id are registered already');
      if (old) {
        q('UPDATE lti_platforms SET name = ?, issuer = ?, client_id = ?, deployment_ids = ?, auth_url = ?, token_url = ?, jwks_url = ?, site_url = ?, last_error = NULL WHERE id = ?')
          .run(name, issuer, clientId, deps, row.authUrl, row.tokenUrl, row.jwksUrl, row.siteUrl, old.id);
        jwksCache.delete(old.id); tokens.delete(old.id);
      } else {
        q('INSERT INTO lti_platforms (id, org_id, name, issuer, client_id, deployment_ids, auth_url, token_url, jwks_url, site_url, made_at, made_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(newId('lti'), a.org.id, name, issuer, clientId, deps, row.authUrl, row.tokenUrl, row.jwksUrl, row.siteUrl, now(), a.user.id);
      }
      audit(a, old ? 'lti.change' : 'lti.register', name, { issuer }, req);
      return json(res, 200, setup(a.org));
    }
    if ((m = path.match(/^\/api\/lti\/platforms\/(lti_[\w-]+)(\/test)?$/))) {
      const r = q('SELECT * FROM lti_platforms WHERE id = ? AND org_id = ?').get(m[1], a.org.id);
      if (!r) throw new HttpError(404, 'No such LMS');
      if (!m[2] && method === 'DELETE') {
        q('DELETE FROM lti_platforms WHERE id = ?').run(r.id);
        jwksCache.delete(r.id); tokens.delete(r.id);
        audit(a, 'lti.forget', r.name, { issuer: r.issuer }, req);
        return json(res, 200, setup(a.org));
      }
      if (m[2] && method === 'POST') {
        jwksCache.delete(r.id);
        try {
          await platformKey(r, null);
          const n = jwksCache.get(r.id)?.keys.length ?? 0;
          return json(res, 200, { ok: true, note: `The LMS publishes ${n} key${n === 1 ? '' : 's'}. Launches can be checked.` });
        } catch (e) { return json(res, 200, { ok: false, note: e instanceof HttpError ? e.message : `Couldn’t reach it (${e.message}).` }); }
      }
    }
    return false;
  }

  /** /api/lti/* : the public key, the launched page's calls (by token), and Teach's setup. */
  async function api(req, res, a, path) {
    if (path === '/api/lti/jwks' && req.method === 'GET') return json(res, 200, { keys: [key().jwk] }, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' });
    if (path.startsWith('/api/lti/session/')) return session(req, res, a, path);
    return teach(req, res, a, path);
  }

  /** /lti/login and /lti/launch, on an org's address, framed by its LMS. */
  async function pages(req, res, a, path, url) {
    if (!a.org) return page(res, 404, 'No organisation here', 'LTI links go to an organisation’s own Dashi address.');
    frameable(res, a.org);
    if (!mayLink(a.org)) return page(res, 403, 'Not on this plan', 'LTI is on the Organization plan and up.');
    if (path === '/lti/login' && (req.method === 'GET' || req.method === 'POST')) return login(req, res, a, url);
    if (path === '/lti/launch' && req.method === 'POST') return launch(req, res, a);
    return page(res, 404, 'Not found', 'Open Dashi from a course in your LMS.');
  }

  return { api, pages, frameable };
}
