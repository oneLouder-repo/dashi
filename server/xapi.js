/**
 * xAPI out and cmi5 in, on the server (alpha 0.8, stage 3). The pure parts are in src/learning/xapi.js.
 *
 * The LRS link (Organization plan and up, d 2026-11-30): an org's Teach writers name their own
 * Learning Record Store. Its password is sealed under SOCIAL_SECRET_KEY; only its last four show.
 * New lines in Learn's log are queued as statements when Learn saves, and a sweep sends them in
 * batches, retrying a few times. Statement ids come from the line, so a re-send is never a duplicate.
 *
 *   GET    /api/xapi/link            the link: address, user name, last four of the password, how sending is going
 *   PUT    /api/xapi/link            { endpoint, username, password?, enabled }
 *   DELETE /api/xapi/link            forget it
 *   POST   /api/xapi/link/test       ask the LRS for its /about
 *
 * cmi5: a learner opens a cmi5 block; Dashi makes a session with a token and a registration and
 * hands the package the five launch parameters. The package then talks to Dashi's small LRS with
 * that token (cross-origin, so CORS is open on these paths and no cookie is used):
 *
 *   POST   /api/cmi5/launch          { cartridgeId, blockId }  → { url }
 *   POST   /api/cmi5/fetch/<id>      the one-time auth token (cmi5 section 8.2.3)
 *   *      /api/xapi/lrs/about | statements | activities/state | agents/profile
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpError, json, readJson } from './http.js';
import { safeUrl } from './social.js';
import { newLogLines, statementOf, launchUrl, launchData, cmi5Done, VERB, XAPI_VERSION } from '../src/learning/xapi.js';
import { markDone } from '../src/learning/records.js';

export const XAPI_SCHEMA = [
  `CREATE TABLE lrs_links (
     org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
     endpoint TEXT NOT NULL, username TEXT NOT NULL, sealed TEXT NOT NULL, hint TEXT,
     enabled INTEGER NOT NULL DEFAULT 1, set_at TEXT NOT NULL, set_by TEXT,
     last_ok_at TEXT, last_error TEXT);
   CREATE TABLE xapi_queue (
     id TEXT NOT NULL, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     statement TEXT NOT NULL, made_at TEXT NOT NULL, sent_at TEXT, tries INTEGER NOT NULL DEFAULT 0, error TEXT,
     PRIMARY KEY (org_id, id));
   CREATE INDEX xapi_queue_waiting ON xapi_queue (org_id, sent_at);
   CREATE TABLE cmi5_sessions (
     id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
     org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, staff_id TEXT NOT NULL,
     cartridge_id TEXT NOT NULL, block_id TEXT NOT NULL, registration TEXT NOT NULL, activity_id TEXT NOT NULL,
     move_on TEXT NOT NULL, verbs TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT '{}',
     made_at TEXT NOT NULL, fetched INTEGER NOT NULL DEFAULT 0, done_at TEXT, ended_at TEXT);`,
];

const MAX_TRIES = 6;
const BATCH = 50;
/** A UUID made from words, so the same log line always gets the same statement id. */
export const uuidOf = (s) => {
  const h = createHash('sha256').update(String(s)).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const hintOf = (s) => (s ? `…${String(s).slice(-4)}` : null);
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Authorization, Content-Type, X-Experience-API-Version',
  'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'access-control-expose-headers': 'X-Experience-API-Version, ETag',
  'x-experience-api-version': XAPI_VERSION,
};

/**
 * @param {{ q: (sql: string) => any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   writeDoc: (orgId: string, name: string, doc: any, userId?: string|null) => number, announce: (orgId: string, name: string, tag?: any) => void,
 *   orgById: (id: string) => any, originOf: (org: any) => string, platformOrigin: () => string,
 *   sealer: { seal: (o: any) => string, open: (s: string) => any }, mayLink: (org: any) => boolean, mayManage: (a: any) => boolean,
 *   audit: (a: any, action: string, target?: any, detail?: any, req?: any) => void, fetchImpl?: typeof fetch, allowLocal?: boolean }} deps
 */
export function xapiRoutes({ q, now, newId, readDoc, writeDoc, announce, orgById, originOf, platformOrigin, sealer, mayLink, mayManage, audit, fetchImpl = fetch, allowLocal = false }) {
  const linkOf = (orgId) => q('SELECT * FROM lrs_links WHERE org_id = ?').get(orgId);
  const linkView = (orgId) => {
    const r = linkOf(orgId);
    const counts = q('SELECT SUM(sent_at IS NULL AND tries < ?) AS waiting, SUM(sent_at IS NOT NULL) AS sent, SUM(sent_at IS NULL AND tries >= ?) AS failed FROM xapi_queue WHERE org_id = ?').get(MAX_TRIES, MAX_TRIES, orgId) ?? {};
    return r ? { endpoint: r.endpoint, username: r.username, hint: r.hint, enabled: !!r.enabled, setAt: r.set_at, lastOkAt: r.last_ok_at, lastError: r.last_error,
      waiting: counts.waiting ?? 0, sent: counts.sent ?? 0, failed: counts.failed ?? 0 } : null;
  };
  const authOf = (r) => `Basic ${Buffer.from(`${r.username}:${sealer.open(r.sealed).v ?? ''}`).toString('base64')}`;
  const base = (r) => (r.endpoint.endsWith('/') ? r.endpoint : `${r.endpoint}/`);

  /** Learn saved: queue a statement for each new log line, if the org has a link switched on. */
  function learnSaved(orgId, before, after) {
    const r = linkOf(orgId);
    if (!r?.enabled) return 0;
    const teach = readDoc(orgId, 'teach');
    const site = originOf(orgById(orgId));
    let n = 0;
    for (const { staffId, cid, line } of newLogLines(before, after)) {
      const c = teach?.cartridges?.[cid];
      if (!c) continue;
      const id = uuidOf(`${orgId}|${staffId}|${cid}|${line.at}|${line.verb}|${line.object}`);
      q('INSERT OR IGNORE INTO xapi_queue (id, org_id, statement, made_at) VALUES (?, ?, ?, ?)').run(id, orgId, JSON.stringify({ id, ...statementOf(c, staffId, line, site) }), now());
      n++;
    }
    return n;
  }

  /** Send what's waiting, org by org, a batch each. */
  async function sweep() {
    for (const r of q('SELECT * FROM lrs_links WHERE enabled = 1').all()) {
      const rows = q('SELECT id, statement, tries FROM xapi_queue WHERE org_id = ? AND sent_at IS NULL AND tries < ? ORDER BY made_at LIMIT ?').all(r.org_id, MAX_TRIES, BATCH);
      if (!rows.length) continue;
      let error = null;
      try {
        await safeUrl(r.endpoint, { allowLocal });
        const res = await fetchImpl(`${base(r)}statements`, { method: 'POST', headers: { authorization: authOf(r), 'content-type': 'application/json', 'x-experience-api-version': XAPI_VERSION }, body: `[${rows.map((x) => x.statement).join(',')}]`, signal: AbortSignal.timeout(15_000) });
        // 409: some of these were sent before (same ids); the LRS already has them.
        if (!res.ok && res.status !== 409) error = `The LRS said ${res.status}`;
      } catch (e) { error = e instanceof HttpError ? e.message : `Couldn’t reach the LRS (${e.message})`; }
      const at = now();
      for (const x of rows) {
        if (error) q('UPDATE xapi_queue SET tries = tries + 1, error = ? WHERE org_id = ? AND id = ?').run(error, r.org_id, x.id);
        else q('UPDATE xapi_queue SET sent_at = ?, error = NULL WHERE org_id = ? AND id = ?').run(at, r.org_id, x.id);
      }
      q('UPDATE lrs_links SET last_ok_at = COALESCE(?, last_ok_at), last_error = ? WHERE org_id = ?').run(error ? null : at, error, r.org_id);
    }
  }

  /* ---------------------------------------------------------- cmi5 */

  const sessionOf = (req) => {
    // Plain string work, no regular expression: the header is the caller's to fill.
    const raw = String(req.headers.authorization ?? '').slice(0, 1000);
    if (raw.slice(0, 6).toLowerCase() !== 'basic ') return null;
    const cred = raw.slice(6).trim();
    if (!cred) return null;
    const [, token] = Buffer.from(cred, 'base64').toString('utf8').split(':');
    return token ? q('SELECT * FROM cmi5_sessions WHERE token = ?').get(token) : null;
  };
  /** A statement from a package: keep its verb, and mark the block done once moveOn is met. */
  function cmi5Statement(s, st) {
    const verb = String(st?.verb?.id ?? '');
    const verbs = [...new Set([...JSON.parse(s.verbs), verb])];
    q('UPDATE cmi5_sessions SET verbs = ? WHERE id = ?').run(JSON.stringify(verbs), s.id);
    if (verb === VERB.terminated) q('UPDATE cmi5_sessions SET ended_at = ? WHERE id = ?').run(now(), s.id);
    if (!s.done_at && cmi5Done(s.move_on, verbs)) {
      const learn = readDoc(s.org_id, 'learn');
      if (learn?.people?.[s.staff_id]?.enrolments?.[s.cartridge_id]) {
        const before = structuredClone(learn);
        const next = markDone(learn, s.staff_id, s.cartridge_id, s.block_id);
        writeDoc(s.org_id, 'learn', next, null);
        announce(s.org_id, 'learn', null);
        learnSaved(s.org_id, before, next);
      }
      q('UPDATE cmi5_sessions SET done_at = ? WHERE id = ?').run(now(), s.id);
    }
  }

  /** Dashi's small LRS for packages. Answers with CORS open: packages live on other sites. */
  async function lrs(req, res, path, url) {
    const method = req.method;
    if (method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    const send = (status, body) => { res.writeHead(status, { ...CORS, 'content-type': 'application/json' }); res.end(body == null ? '' : JSON.stringify(body)); };
    const rest = path.slice('/api/xapi/lrs/'.length);
    if (rest === 'about') return send(200, { version: [XAPI_VERSION] });
    const s = sessionOf(req);
    if (!s || s.ended_at) return send(401, { error: 'This session has ended or its token is wrong' });
    if (rest === 'statements' && (method === 'POST' || method === 'PUT')) {
      const body = await readJson(req, 200_000);
      const list = Array.isArray(body) ? body : [body];
      const ids = [];
      for (const st of list) {
        if (st?.context?.registration && st.context.registration !== s.registration) return send(400, { error: 'Wrong registration' });
        cmi5Statement(q('SELECT * FROM cmi5_sessions WHERE id = ?').get(s.id), st);
        ids.push(st?.id ?? (method === 'PUT' ? url.searchParams.get('statementId') : randomUUID()));
      }
      return method === 'PUT' ? send(204, null) : send(200, ids);
    }
    if (rest === 'statements' && method === 'GET') return send(200, { statements: [], more: '' });
    if (rest === 'activities/state') {
      const sid = url.searchParams.get('stateId') ?? '';
      const state = JSON.parse(s.state);
      if (method === 'GET') {
        if (sid === 'LMS.LaunchData') return send(200, launchData({ moveOn: s.move_on, registration: s.registration, activityId: s.activity_id, parent: s.activity_id.replace(/\/au$/, '') }));
        return sid in state ? send(200, state[sid]) : send(404, { error: 'No such state' });
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readJson(req, 50_000).catch(() => null);
        state[sid] = method === 'POST' && state[sid] && typeof state[sid] === 'object' ? { ...state[sid], ...body } : body;
        if (JSON.stringify(state).length > 100_000) return send(413, { error: 'Too much state' });
        q('UPDATE cmi5_sessions SET state = ? WHERE id = ?').run(JSON.stringify(state), s.id);
        return send(204, null);
      }
      if (method === 'DELETE') { delete state[sid]; q('UPDATE cmi5_sessions SET state = ? WHERE id = ?').run(JSON.stringify(state), s.id); return send(204, null); }
    }
    if (rest === 'agents/profile' && method === 'GET') {
      // cmi5 packages may read the learner's language and audio preferences here.
      return url.searchParams.get('profileId') === 'cmi5LearnerPreferences' ? send(200, { languagePreference: 'en-CA', audioPreference: 'on' }) : send(404, { error: 'No such profile' });
    }
    return send(404, { error: 'Not part of Dashi’s small LRS' });
  }

  /** Paths that skip the x-toolbox header: packages call them from other sites, with a token. */
  const open = (path) => path.startsWith('/api/xapi/lrs/') || path.startsWith('/api/cmi5/fetch/');

  async function handle(req, res, a, path, url) {
    const method = req.method;
    let m;
    if (path.startsWith('/api/xapi/lrs/')) return lrs(req, res, path, url);
    if ((m = path.match(/^\/api\/cmi5\/fetch\/(cmi_[\w-]+)$/))) {
      if (method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
      if (method !== 'POST') throw new HttpError(405, 'Use POST');
      const s = q('SELECT * FROM cmi5_sessions WHERE id = ?').get(m[1]);
      res.setHeader('access-control-allow-origin', '*');
      // The token goes out once; asking again is an error, in the shape cmi5 asks for.
      if (!s || s.fetched) return json(res, 200, { 'error-code': '1', 'error-text': 'This launch has already been used' });
      q('UPDATE cmi5_sessions SET fetched = 1 WHERE id = ?').run(s.id);
      return json(res, 200, { 'auth-token': Buffer.from(`cmi5:${s.token}`).toString('base64') });
    }
    if (!path.startsWith('/api/xapi/') && !path.startsWith('/api/cmi5/')) return false;
    if (!a.user) throw new HttpError(401, 'Sign in first');
    if (!a.org || !a.member) throw new HttpError(401, 'Sign in to your organisation first');

    if (path === '/api/cmi5/launch' && method === 'POST') {
      if (!a.staffId) throw new HttpError(403, 'Only people on the team can open this');
      const body = await readJson(req, 2_000);
      const cid = String(body?.cartridgeId ?? '');
      const bid = String(body?.blockId ?? '');
      const c = readDoc(a.org.id, 'teach')?.cartridges?.[cid];
      const b = c?.blocks?.[bid];
      if (!b || b.type !== 'cmi5' || !b.settings?.url) throw new HttpError(404, 'No such activity');
      if (!readDoc(a.org.id, 'learn')?.people?.[a.staffId]?.enrolments?.[cid]) throw new HttpError(403, 'Join the course first');
      const au = await safeUrl(b.settings.url, { allowLocal });
      const site = originOf(orgById(a.org.id));
      const id = newId('cmi');
      const token = randomBytes(24).toString('base64url');
      const registration = randomUUID();
      const activityId = b.settings.activityId || `${site}/xapi/cartridges/${cid}/blocks/${bid}/au`;
      q('INSERT INTO cmi5_sessions (id, token, org_id, staff_id, cartridge_id, block_id, registration, activity_id, move_on, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, token, a.org.id, a.staffId, cid, bid, registration, activityId, b.settings.moveOn || 'CompletedOrPassed', now());
      const origin = platformOrigin();
      return json(res, 200, { url: launchUrl(au.toString(), {
        endpoint: `${origin}/api/xapi/lrs/`, fetch: `${origin}/api/cmi5/fetch/${id}`,
        actor: { objectType: 'Agent', account: { homePage: site, name: a.staffId } }, registration, activityId,
      }) });
    }

    if (!path.startsWith('/api/xapi/link')) return false;
    if (!mayManage(a)) throw new HttpError(403, 'The LRS link needs Teach, with permission to change it');
    if (!mayLink(a.org)) throw new HttpError(403, 'Linking an LRS is on the Organization plan and up');
    if (path === '/api/xapi/link' && method === 'GET') return json(res, 200, { link: linkView(a.org.id) });
    if (path === '/api/xapi/link' && method === 'PUT') {
      const body = await readJson(req, 4_000);
      const endpoint = (await safeUrl(body?.endpoint, { allowLocal })).toString();
      const username = String(body?.username ?? '').trim().slice(0, 200);
      if (!username) throw new HttpError(400, 'The LRS gives you a key (user name) and a secret: both are needed');
      const old = linkOf(a.org.id);
      const password = body?.password ? String(body.password).slice(0, 500) : null;
      if (!password && !old) throw new HttpError(400, 'Paste the LRS secret too');
      q(`INSERT INTO lrs_links (org_id, endpoint, username, sealed, hint, enabled, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(org_id) DO UPDATE SET endpoint = excluded.endpoint, username = excluded.username, sealed = excluded.sealed, hint = excluded.hint,
           enabled = excluded.enabled, set_at = excluded.set_at, set_by = excluded.set_by, last_error = NULL`)
        .run(a.org.id, endpoint, username, password ? sealer.seal({ v: password }) : old.sealed, password ? hintOf(password) : old.hint, body?.enabled === false ? 0 : 1, now(), a.user.id);
      audit(a, 'xapi.link', endpoint, {}, req);
      return json(res, 200, { link: linkView(a.org.id) });
    }
    if (path === '/api/xapi/link' && method === 'DELETE') {
      q('DELETE FROM lrs_links WHERE org_id = ?').run(a.org.id);
      q('DELETE FROM xapi_queue WHERE org_id = ? AND sent_at IS NULL').run(a.org.id);
      audit(a, 'xapi.unlink', null, {}, req);
      return json(res, 200, { link: null });
    }
    if (path === '/api/xapi/link/test' && method === 'POST') {
      const r = linkOf(a.org.id);
      if (!r) throw new HttpError(400, 'Link an LRS first');
      let ok = false;
      let note;
      try {
        await safeUrl(r.endpoint, { allowLocal });
        const res2 = await fetchImpl(`${base(r)}about`, { headers: { authorization: authOf(r), 'x-experience-api-version': XAPI_VERSION }, signal: AbortSignal.timeout(10_000) });
        const about = await res2.json().catch(() => null);
        ok = res2.ok;
        note = ok ? `The LRS answered${about?.version ? `: xAPI ${[].concat(about.version).join(', ')}` : ''}.` : `The LRS said ${res2.status}.`;
      } catch (e) { note = e instanceof HttpError ? e.message : `Couldn’t reach it (${e.message}).`; }
      return json(res, 200, { ok, note });
    }
    return false;
  }
  return { handle, sweep, learnSaved, open };
}
