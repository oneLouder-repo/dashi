import { HttpError, json, readJson } from './http.js';
import { allowanceOf, costOf } from '../src/ai/proxy.js';
import { teachGate } from '../src/ai/weaveGate.js';
import { claudeEngine, realEngineAllowed, whyFailed } from './claude.js';
import { scanPrompt, policyRules, decide, heldOf, engineFor, resolveKey, keyLooksRight, hintOf, mayHaveOwnKey, keyModeLabel, KEY_MODES, REVIEW_DEFAULT, KEEP_DAYS_DEFAULT, MAX_PROMPT } from '../src/ai/proxy.js';

/**
 * The Claude proxy on the server (alpha 0.7): every prompt sent to an AI
 * through Dashi comes here. It is checked and scanned (src/ai/proxy.js),
 * recorded, held for a person when the org's review setting says so, and
 * only then given to the engine. Only the safer copy is kept or sent.
 *
 *   POST /api/ai/ask                     { prompt, purpose?, task?, plugin?, course?, block? }
 *     With course and block (a Weave block in Teach), a learner may ask
 *     without the AI plugin, but only while that block's gate is open
 *     (src/ai/weaveGate.js teachGate: signed weave, author's tick, the
 *     course's switch on, runs left, open-use sign-off). Each ask counts
 *     against the course's cap.
 *        → { request }  status 'answered' (with the reply), 'held' or 'blocked'
 *   GET  /api/ai/requests[?status=]      reviewers see the org's; everyone else their own
 *   GET  /api/ai/requests/<id>
 *   POST /api/ai/requests/<id>/review    { decision: 'send' | 'decline', note? }  reviewers only
 *   DELETE /api/ai/requests/<id>         a person deletes their own prompt
 *
 * The platform admin is not a reader of clients' prompts: outside an org
 * they belong to (or are viewing as someone in), they see their own requests
 * only, and never review. Usage counts reach them in Platform › AI instead.
 * Answers are untrusted text: pages show them as text, and nothing acts on one without a person.
 *
 * Requests older than the org's keepDays (90 by default) are deleted.
 *
 * Keys (stage 2): sealed here, never in a document, never sent back.
 *   GET  /api/ai/settings                which key mode this org uses, and whether a key is in place
 *   PUT  /api/ai/key  { key }            an org admin adds their own key, where the platform admin allows it
 *   DELETE /api/ai/key
 * The platform admin's side (server/app.js puts these under /api/admin/):
 *   GET/PUT /api/admin/ai                 the platform key, AI on or off across Dashi, every org's mode
 *   GET/PUT /api/admin/orgs/<id>/ai       one org's mode (platform, turnkey, own, off), its key, may they add their own
 */
/** Frozen at two entries: server/db.js runs schema entries by position, and more come after these. */
export const AI_SCHEMA = [
  `CREATE TABLE ai_requests (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     user_id TEXT, by_name TEXT, at TEXT NOT NULL, plugin TEXT NOT NULL DEFAULT 'ai', task TEXT NOT NULL DEFAULT 'ask',
     purpose TEXT, text TEXT NOT NULL, level TEXT NOT NULL, findings TEXT NOT NULL DEFAULT '[]',
     status TEXT NOT NULL, engine TEXT, reply TEXT, in_tok INTEGER NOT NULL DEFAULT 0, out_tok INTEGER NOT NULL DEFAULT 0,
     reviewer TEXT, reviewed_at TEXT, note TEXT, answered_at TEXT);
   CREATE INDEX ai_requests_org ON ai_requests (org_id, at);
   CREATE INDEX ai_requests_status ON ai_requests (org_id, status)`,
  // Stage 2: whose key each org uses, and the sealed keys. scope = 'platform' or an org id.
  `ALTER TABLE ai_requests ADD COLUMN key_source TEXT;
   CREATE TABLE ai_keys (scope TEXT PRIMARY KEY, sealed TEXT NOT NULL, hint TEXT, set_at TEXT NOT NULL, set_by TEXT);
   CREATE TABLE ai_orgs (org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE, mode TEXT NOT NULL DEFAULT 'platform',
     allow_own INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, updated_by TEXT);
   CREATE TABLE ai_platform (id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT, updated_by TEXT)`,
];

const word = (v, n) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, n);

/**
 * @param {{ q: any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   mayAsk: (a: any) => boolean, mayReview: (a: any) => boolean, bump: (key: string, max: number) => void, audit?: Function,
 *   box: { seal: (v: any) => string, open: (s: string) => any }, envKey?: string, orgById: (id: string) => any,
 *   billingLog?: (entry: any) => void, orgPlan?: (org: any) => any }} deps
 */
export function aiRoutes({ q, now, newId, readDoc, mayAsk, mayReview, bump, audit = () => {}, box, envKey = '', orgById, billingLog = () => {}, orgPlan = () => ({ limits: {} }) }) {
  /** Tokens this calendar month (UTC), answered requests only. */
  const monthOf = (orgId) => q('SELECT COUNT(*) AS n, COALESCE(SUM(in_tok), 0) AS inTok, COALESCE(SUM(out_tok), 0) AS outTok FROM ai_requests WHERE org_id = ? AND status = ? AND answered_at >= ?').get(orgId, 'answered', `${now().slice(0, 7)}-01`);
  /** One org's month against its allowance. */
  const usageNow = (org, source) => {
    const m = monthOf(org.id);
    const used = m.inTok + m.outTok;
    return { prompts: m.n, inTok: m.inTok, outTok: m.outTok, cost: costOf(m.inTok, m.outTok), ...allowanceOf({ used, allowanceK: orgPlan(org).limits?.aiTokensK, source }) };
  };
  /* ---- keys ---- */
  const keyRow = (scope) => q('SELECT scope, hint, set_at, set_by FROM ai_keys WHERE scope = ?').get(scope);
  const setKey = (scope, key, who) => q(`INSERT INTO ai_keys (scope, sealed, hint, set_at, set_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (scope) DO UPDATE SET sealed = excluded.sealed, hint = excluded.hint, set_at = excluded.set_at, set_by = excluded.set_by`)
    .run(scope, box.seal({ key: String(key).trim() }), hintOf(key), now(), who);
  const dropKey = (scope) => q('DELETE FROM ai_keys WHERE scope = ?').run(scope).changes;
  /** The key itself, for the engine (the Claude integration step). Never sent to a browser. */
  const keyOf = (scope) => { const r = q('SELECT sealed FROM ai_keys WHERE scope = ?').get(scope); try { return r ? box.open(r.sealed).key : scope === 'platform' ? envKey || null : null; } catch { return null; } };
  const platform = () => {
    const r = q('SELECT enabled FROM ai_platform WHERE id = 1').get();
    const k = keyRow('platform');
    return { enabled: r ? !!r.enabled : true, hasKey: !!(k || envKey), hint: k?.hint ?? (envKey ? hintOf(envKey) : null), source: k ? 'saved' : envKey ? 'env' : null, setAt: k?.set_at ?? null };
  };
  const orgAi = (org) => {
    const r = q('SELECT * FROM ai_orgs WHERE org_id = ?').get(org.id);
    const k = keyRow(org.id);
    const mode = KEY_MODES.some((m) => m.id === r?.mode) ? r.mode : 'platform';
    const p = platform();
    return { mode, label: keyModeLabel(mode), allowOwn: !!r?.allow_own, eligible: mayHaveOwnKey(org.plan), hasKey: !!k, hint: k?.hint ?? null, keySetAt: k?.set_at ?? null,
      key: resolveKey({ platformOn: p.enabled, platformKey: p.hasKey, mode, orgKey: !!k }) };
  };
  const who = (a) => (a.user ? a.user.name || a.user.email : null);
  const saveOrgAi = (org, { mode, allowOwn }, a) => q(`INSERT INTO ai_orgs (org_id, mode, allow_own, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (org_id) DO UPDATE SET mode = excluded.mode, allow_own = excluded.allow_own, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(org.id, mode, allowOwn ? 1 : 0, now(), who(a));

  const settingsOf = (orgId) => {
    const s = readDoc(orgId, 'ai')?.settings ?? {};
    return { review: ['stop', 'care', 'all'].includes(s.review) ? s.review : REVIEW_DEFAULT, keepDays: Number(s.keepDays) > 0 ? Math.min(Number(s.keepDays), 3650) : KEEP_DAYS_DEFAULT };
  };
  const staffNames = (orgId) => Object.values(readDoc(orgId, 'org')?.staff ?? {}).map((s) => s?.name).filter(Boolean);
  const view = (r, uid = null) => r && ({
    mine: !!uid && r.user_id === uid,
    id: r.id, at: r.at, by: r.by_name, plugin: r.plugin, task: r.task, purpose: r.purpose, text: r.text, level: r.level,
    findings: JSON.parse(r.findings || '[]'), status: r.status, engine: r.engine, reply: r.reply,
    usage: { inTok: r.in_tok, outTok: r.out_tok }, keySource: r.key_source ?? null, reviewer: r.reviewer, reviewedAt: r.reviewed_at, note: r.note, answeredAt: r.answered_at,
  });
  /** A platform admin in an org they don't belong to, and aren't viewing as someone in. */
  const outsider = (a) => !!(a.isSuper && !a.s?.viewAs?.[a.org.id] && !q('SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ?').get(a.user?.id ?? '', a.org.id));
  const reviewer = (a) => !outsider(a) && mayReview(a);
  const get = (orgId, id) => q('SELECT * FROM ai_requests WHERE id = ? AND org_id = ?').get(id, orgId);

  /** The real engine for a request, when its key resolves and the server may call out; otherwise the mock. */
  function engineOf(row) {
    if (!realEngineAllowed()) return engineFor();
    const key = row.key_source === 'platform' ? keyOf('platform') : row.key_source === 'turnkey' || row.key_source === 'own' ? keyOf(row.org_id) : null;
    return engineFor(key ? claudeEngine(key) : null);
  }
  async function answer(row) {
    const engine = engineOf(row);
    try {
      const out = await engine.reply(row.text, { task: row.task, purpose: row.purpose ?? '' });
      q('UPDATE ai_requests SET status = ?, engine = ?, reply = ?, in_tok = ?, out_tok = ?, answered_at = ? WHERE id = ?').run(
        'answered', engine.label, String(out.text).slice(0, 40_000), out.inTok | 0, out.outTok | 0, now(), row.id);
    } catch (err) {
      // Nothing is charged for a failed call; the request keeps the reason, never the key or the raw error.
      q('UPDATE ai_requests SET status = ?, engine = ?, note = ?, answered_at = ? WHERE id = ?').run('failed', engine.label, whyFailed(err), now(), row.id);
    }
  }

  function prune(orgId, keepDays) {
    q('DELETE FROM ai_requests WHERE org_id = ? AND at < ?').run(orgId, new Date(Date.now() - keepDays * 864e5).toISOString());
  }

  /** A Weave block's gate, read from the org's own Teach document (never from what the browser says). */
  function courseGate(orgId, body) {
    const cid = String(body.course ?? ''), bid = String(body.block ?? '');
    const c = readDoc(orgId, 'teach')?.cartridges?.[cid];
    const b = c?.blocks?.[bid];
    if (!b || b.type !== 'weave') return { ok: false, why: 'That Weave block isn’t in this organisation’s courses' };
    const task = word(`c-${cid}`, 30);
    const runs = q('SELECT COUNT(*) AS n FROM ai_requests WHERE org_id = ? AND plugin = ? AND task = ?').get(orgId, 'teach', task)?.n ?? 0;
    const g = teachGate(b, c, { runs });
    return g.ok ? { ok: true, task } : { ok: false, why: g.problems[0].text };
  }

  async function handle(req, res, a, path, url) {
    if (!path.startsWith('/api/ai/')) return false;
    if (!a.org || !a.member) throw new HttpError(403, 'Sign in to your organisation first');
    const method = req.method;
    const orgId = a.org.id;
    let m;
    const asking = path === '/api/ai/ask' && method === 'POST';
    const body = asking ? await readJson(req, 60_000) : null;
    // A Weave block in a course: its own gate, and its own count.
    const course = asking && body?.course ? courseGate(orgId, body) : null;
    if (course && !course.ok) throw new HttpError(403, course.why);
    if (!course && !mayAsk(a)) throw new HttpError(403, 'The AI plugin isn’t switched on for you here');

    if (asking) {
      bump(`ai:${a.user?.id ?? a.tag}`, 60);
      const prompt = String(body?.prompt ?? '').trim();
      if (!prompt) throw new HttpError(400, 'Write the prompt first');
      if (prompt.length > MAX_PROMPT) throw new HttpError(400, `Keep a prompt under ${MAX_PROMPT.toLocaleString('en')} characters`);
      const keyNow = orgAi(a.org).key;
      if (!keyNow.ok) throw new HttpError(403, keyNow.why);
      const before = usageNow(a.org, keyNow.source);
      if (before.level === 'stop') throw new HttpError(429, before.why);
      const settings = settingsOf(orgId);
      prune(orgId, settings.keepDays);
      const scan = scanPrompt(prompt, { staffNames: staffNames(orgId), held: heldOf(readDoc(orgId, 'mobilize')), policy: policyRules(readDoc(orgId, 'plugin/ai-policy')), purpose: String(body?.purpose ?? '').slice(0, 200) });
      const step = decide(scan, settings.review);
      const id = newId('air');
      q(`INSERT INTO ai_requests (id, org_id, user_id, by_name, at, plugin, task, purpose, text, level, findings, status, key_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, orgId, a.user?.id ?? null, a.user ? (a.user.name || a.user.email) : null, now(), course ? 'teach' : word(body?.plugin, 30) || 'ai', course ? course.task : word(body?.task, 30) || 'ask',
        String(body?.purpose ?? '').trim().slice(0, 200) || null, scan.redacted, scan.level,
        JSON.stringify(scan.findings.map(({ id: fid, level, title, note }) => ({ id: fid, level, title, note }))),
        step === 'send' ? 'sending' : step === 'hold' ? 'held' : 'blocked', keyNow.source);
      if (step === 'send') await answer(get(orgId, id));
      return json(res, step === 'send' ? 200 : 202, { request: view(get(orgId, id), a.user?.id), review: settings.review, usage: usageNow(a.org, keyNow.source) });
    }

    if (path === '/api/ai/requests' && method === 'GET') {
      const status = word(url?.searchParams.get('status'), 20);
      const all = reviewer(a);
      const rows = q(`SELECT * FROM ai_requests WHERE org_id = ? AND (? OR user_id = ?) AND (? = '' OR status = ?) ORDER BY at DESC LIMIT 500`)
        .all(orgId, all ? 1 : 0, a.user?.id ?? '', status, status);
      return json(res, 200, { requests: rows.map((r) => view(r, a.user?.id)), canReview: all, settings: settingsOf(orgId) });
    }

    if ((m = path.match(/^\/api\/ai\/requests\/([\w-]+)$/)) && method === 'GET') {
      const row = get(orgId, m[1]);
      if (!row || (!reviewer(a) && row.user_id !== a.user?.id)) throw new HttpError(404, 'No such request');
      return json(res, 200, { request: view(row, a.user?.id) });
    }

    if ((m = path.match(/^\/api\/ai\/requests\/([\w-]+)\/review$/)) && method === 'POST') {
      if (!reviewer(a)) throw new HttpError(403, 'Only people who look after AI here can review prompts');
      const row = get(orgId, m[1]);
      if (!row) throw new HttpError(404, 'No such request');
      if (row.status !== 'held') throw new HttpError(409, row.status === 'blocked' ? (String(row.findings).includes('"held"') ? 'Held knowledge can’t be cleared here: only its holders can say yes.' : 'Your AI policy says this use is not for AI here. Change the policy in AI Policy Studio first if that’s what your organisation wants.') : 'This prompt isn’t waiting for review');
      const body = await readJson(req, 10_000);
      if (body?.decision === 'send') {
        const k = orgAi(a.org).key;
        if (!k.ok) throw new HttpError(403, k.why);
        const u = usageNow(a.org, k.source);
        if (u.level === 'stop') throw new HttpError(429, u.why);
      }
      const decision = body?.decision === 'send' ? 'send' : body?.decision === 'decline' ? 'decline' : null;
      if (!decision) throw new HttpError(400, 'Choose send or decline');
      q('UPDATE ai_requests SET status = ?, reviewer = ?, reviewed_at = ?, note = ? WHERE id = ?').run(
        decision === 'send' ? 'sending' : 'declined', a.user ? (a.user.name || a.user.email) : null, now(), String(body?.note ?? '').trim().slice(0, 1000) || null, row.id);
      if (decision === 'send') await answer(get(orgId, row.id));
      audit(a, `ai review ${decision}`, row.id);
      return json(res, 200, { request: view(get(orgId, row.id), a.user?.id) });
    }
    if ((m = path.match(/^\/api\/ai\/requests\/([\w-]+)$/)) && method === 'DELETE') {
      const gone = q('DELETE FROM ai_requests WHERE id = ? AND org_id = ? AND user_id = ?').run(m[1], orgId, a.user?.id ?? '').changes;
      if (!gone) throw new HttpError(404, 'No such request of yours');
      audit(a, 'ai request deleted', m[1]);
      return json(res, 200, { ok: true });
    }
    if (path === '/api/ai/settings' && method === 'GET') {
      const s = orgAi(a.org);
      return json(res, 200, { ...s, mayAddOwn: a.canAdmin && s.eligible && s.allowOwn, review: settingsOf(orgId), usage: usageNow(a.org, s.key.source) });
    }
    if (path === '/api/ai/key' && (method === 'PUT' || method === 'DELETE')) {
      const s = orgAi(a.org);
      if (!a.canAdmin || !s.eligible || !s.allowOwn) throw new HttpError(403, 'Ask Dashi to let your organisation add its own key.');
      if (method === 'DELETE') {
        dropKey(orgId);
        saveOrgAi(a.org, { mode: 'platform', allowOwn: s.allowOwn }, a);
        billingLog({ org: a.org, kind: 'ai', from: s.label, to: keyModeLabel('platform'), note: 'Their own key removed by the organisation', who: a.user });
        return json(res, 200, orgAi(a.org));
      }
      const { key } = await readJson(req, 10_000);
      if (!keyLooksRight(key)) throw new HttpError(400, 'That doesn’t look like a Claude API key. They start with sk-ant-.');
      setKey(orgId, key, who(a));
      saveOrgAi(a.org, { mode: 'own', allowOwn: true }, a);
      billingLog({ org: a.org, kind: 'ai', from: s.label, to: keyModeLabel('own'), note: 'Their own key added by the organisation', who: a.user });
      audit(a, 'ai key added', orgId);
      return json(res, 200, orgAi(a.org));
    }
    return false;
  }

  /** The platform admin's side. Only reached under /api/admin/, after needSuper(). */
  async function admin(req, res, a, path) {
    const method = req.method;
    if (path === '/api/admin/ai' && method === 'GET') {
      const orgs = q('SELECT * FROM orgs ORDER BY name').all().map((o) => { const s = orgAi(o); const u = usageNow(o, s.key.source); return { id: o.id, name: o.name, plan: o.plan, ...s, usage: u, month: { n: u.prompts, tok: u.inTok + u.outTok } }; });
      return json(res, 200, { platform: platform(), orgs, modes: KEY_MODES });
    }
    if (path === '/api/admin/ai' && method === 'PUT') {
      const body = await readJson(req, 10_000);
      if (body?.key != null && body.key !== '') {
        if (!keyLooksRight(body.key)) throw new HttpError(400, 'That doesn’t look like a Claude API key. They start with sk-ant-.');
        setKey('platform', body.key, who(a));
      }
      if (body?.clearKey) dropKey('platform');
      if (typeof body?.enabled === 'boolean') {
        q(`INSERT INTO ai_platform (id, enabled, updated_at, updated_by) VALUES (1, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).run(body.enabled ? 1 : 0, now(), who(a));
      }
      return json(res, 200, { platform: platform() });
    }
    const m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/ai$/);
    if (!m) return false;
    const org = orgById(m[1]);
    if (!org) throw new HttpError(404, 'No such organisation');
    if (method === 'GET') { const s = orgAi(org); return json(res, 200, { ...s, usage: usageNow(org, s.key.source), platform: platform(), modes: KEY_MODES }); }
    if (method === 'PUT') {
      const before = orgAi(org);
      const body = await readJson(req, 10_000);
      const mode = KEY_MODES.some((x) => x.id === body?.mode) ? body.mode : before.mode;
      if ((mode === 'turnkey' || mode === 'own') && !before.eligible) throw new HttpError(400, 'Turnkey and own keys are for Network and Custom plans.');
      const allowOwn = typeof body?.allowOwn === 'boolean' ? body.allowOwn && before.eligible : before.allowOwn;
      const notes = [];
      if (body?.key != null && body.key !== '') {
        if (!keyLooksRight(body.key)) throw new HttpError(400, 'That doesn’t look like a Claude API key. They start with sk-ant-.');
        setKey(org.id, body.key, who(a));
        notes.push(`key added, ending ${hintOf(body.key)}`);
      }
      if (body?.clearKey && dropKey(org.id)) notes.push('key removed');
      saveOrgAi(org, { mode, allowOwn }, a);
      if (mode !== before.mode || notes.length) billingLog({ org, kind: 'ai', from: before.label, to: keyModeLabel(mode), note: notes.join('; ') || null, who: a.user });
      return json(res, 200, { ...orgAi(org), platform: platform(), modes: KEY_MODES });
    }
    return false;
  }
  return { handle, admin, settingsOf, keyOf, orgAi };
}
