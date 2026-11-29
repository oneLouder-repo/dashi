import { HttpError, json, readJson } from './http.js';
import { scanPrompt, decide, heldOf, engineFor, REVIEW_DEFAULT, KEEP_DAYS_DEFAULT, MAX_PROMPT } from '../src/ai/proxy.js';

/**
 * The Claude proxy on the server (alpha 0.7): every prompt sent to an AI
 * through Dashi comes here. It is checked and scanned (src/ai/proxy.js),
 * recorded, held for a person when the org's review setting says so, and
 * only then given to the engine. Only the safer copy is kept or sent.
 *
 *   POST /api/ai/ask                     { prompt, purpose?, task?, plugin? }
 *        → { request }  status 'answered' (with the reply), 'held' or 'blocked'
 *   GET  /api/ai/requests[?status=]      reviewers see the org's; everyone else their own
 *   GET  /api/ai/requests/<id>
 *   POST /api/ai/requests/<id>/review    { decision: 'send' | 'decline', note? }  reviewers only
 *
 * Requests older than the org's keepDays (90 by default) are deleted.
 */
export const AI_SCHEMA = [
  `CREATE TABLE ai_requests (
     id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
     user_id TEXT, by_name TEXT, at TEXT NOT NULL, plugin TEXT NOT NULL DEFAULT 'ai', task TEXT NOT NULL DEFAULT 'ask',
     purpose TEXT, text TEXT NOT NULL, level TEXT NOT NULL, findings TEXT NOT NULL DEFAULT '[]',
     status TEXT NOT NULL, engine TEXT, reply TEXT, in_tok INTEGER NOT NULL DEFAULT 0, out_tok INTEGER NOT NULL DEFAULT 0,
     reviewer TEXT, reviewed_at TEXT, note TEXT, answered_at TEXT);
   CREATE INDEX ai_requests_org ON ai_requests (org_id, at);
   CREATE INDEX ai_requests_status ON ai_requests (org_id, status)`,
];

const word = (v, n) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, n);

/**
 * @param {{ q: any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   mayAsk: (a: any) => boolean, mayReview: (a: any) => boolean, bump: (key: string, max: number) => void, audit?: Function }} deps
 */
export function aiRoutes({ q, now, newId, readDoc, mayAsk, mayReview, bump, audit = () => {} }) {
  const settingsOf = (orgId) => {
    const s = readDoc(orgId, 'ai')?.settings ?? {};
    return { review: ['stop', 'care', 'all'].includes(s.review) ? s.review : REVIEW_DEFAULT, keepDays: Number(s.keepDays) > 0 ? Math.min(Number(s.keepDays), 3650) : KEEP_DAYS_DEFAULT };
  };
  const staffNames = (orgId) => Object.values(readDoc(orgId, 'org')?.staff ?? {}).map((s) => s?.name).filter(Boolean);
  const view = (r) => r && ({
    id: r.id, at: r.at, by: r.by_name, plugin: r.plugin, task: r.task, purpose: r.purpose, text: r.text, level: r.level,
    findings: JSON.parse(r.findings || '[]'), status: r.status, engine: r.engine, reply: r.reply,
    usage: { inTok: r.in_tok, outTok: r.out_tok }, reviewer: r.reviewer, reviewedAt: r.reviewed_at, note: r.note, answeredAt: r.answered_at,
  });
  const get = (orgId, id) => q('SELECT * FROM ai_requests WHERE id = ? AND org_id = ?').get(id, orgId);

  /** Give a request to the engine and keep the answer. */
  async function answer(row) {
    const engine = engineFor();
    const out = await engine.reply(row.text, { task: row.task, purpose: row.purpose ?? '' });
    q('UPDATE ai_requests SET status = ?, engine = ?, reply = ?, in_tok = ?, out_tok = ?, answered_at = ? WHERE id = ?').run(
      'answered', engine.label, String(out.text).slice(0, 40_000), out.inTok | 0, out.outTok | 0, now(), row.id);
  }

  function prune(orgId, keepDays) {
    q('DELETE FROM ai_requests WHERE org_id = ? AND at < ?').run(orgId, new Date(Date.now() - keepDays * 864e5).toISOString());
  }

  async function handle(req, res, a, path, url) {
    if (!path.startsWith('/api/ai/')) return false;
    if (!a.org || !a.member) throw new HttpError(403, 'Sign in to your organisation first');
    if (!mayAsk(a)) throw new HttpError(403, 'The AI plugin isn’t switched on for you here');
    const method = req.method;
    const orgId = a.org.id;
    let m;

    if (path === '/api/ai/ask' && method === 'POST') {
      bump(`ai:${a.user?.id ?? a.tag}`, 60);
      const body = await readJson(req, 60_000);
      const prompt = String(body?.prompt ?? '').trim();
      if (!prompt) throw new HttpError(400, 'Write the prompt first');
      if (prompt.length > MAX_PROMPT) throw new HttpError(400, `Keep a prompt under ${MAX_PROMPT.toLocaleString('en')} characters`);
      const settings = settingsOf(orgId);
      prune(orgId, settings.keepDays);
      const scan = scanPrompt(prompt, { staffNames: staffNames(orgId), held: heldOf(readDoc(orgId, 'mobilize')) });
      const step = decide(scan, settings.review);
      const id = newId('air');
      q(`INSERT INTO ai_requests (id, org_id, user_id, by_name, at, plugin, task, purpose, text, level, findings, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, orgId, a.user?.id ?? null, a.user ? (a.user.name || a.user.email) : null, now(), word(body?.plugin, 30) || 'ai', word(body?.task, 30) || 'ask',
        String(body?.purpose ?? '').trim().slice(0, 200) || null, scan.redacted, scan.level,
        JSON.stringify(scan.findings.map(({ id: fid, level, title, note }) => ({ id: fid, level, title, note }))),
        step === 'send' ? 'sending' : step === 'hold' ? 'held' : 'blocked');
      if (step === 'send') await answer(get(orgId, id));
      return json(res, step === 'send' ? 200 : 202, { request: view(get(orgId, id)), review: settings.review });
    }

    if (path === '/api/ai/requests' && method === 'GET') {
      const status = word(url?.searchParams.get('status'), 20);
      const all = mayReview(a);
      const rows = q(`SELECT * FROM ai_requests WHERE org_id = ? AND (? OR user_id = ?) AND (? = '' OR status = ?) ORDER BY at DESC LIMIT 500`)
        .all(orgId, all ? 1 : 0, a.user?.id ?? '', status, status);
      return json(res, 200, { requests: rows.map(view), canReview: all, settings: settingsOf(orgId) });
    }

    if ((m = path.match(/^\/api\/ai\/requests\/([\w-]+)$/)) && method === 'GET') {
      const row = get(orgId, m[1]);
      if (!row || (!mayReview(a) && row.user_id !== a.user?.id)) throw new HttpError(404, 'No such request');
      return json(res, 200, { request: view(row) });
    }

    if ((m = path.match(/^\/api\/ai\/requests\/([\w-]+)\/review$/)) && method === 'POST') {
      if (!mayReview(a)) throw new HttpError(403, 'Only people who look after AI here can review prompts');
      const row = get(orgId, m[1]);
      if (!row) throw new HttpError(404, 'No such request');
      if (row.status !== 'held') throw new HttpError(409, row.status === 'blocked' ? 'Held knowledge can’t be cleared here: only its holders can say yes.' : 'This prompt isn’t waiting for review');
      const body = await readJson(req, 10_000);
      const decision = body?.decision === 'send' ? 'send' : body?.decision === 'decline' ? 'decline' : null;
      if (!decision) throw new HttpError(400, 'Choose send or decline');
      q('UPDATE ai_requests SET status = ?, reviewer = ?, reviewed_at = ?, note = ? WHERE id = ?').run(
        decision === 'send' ? 'sending' : 'declined', a.user ? (a.user.name || a.user.email) : null, now(), String(body?.note ?? '').trim().slice(0, 1000) || null, row.id);
      if (decision === 'send') await answer(get(orgId, row.id));
      audit(a, `ai review ${decision}`, row.id);
      return json(res, 200, { request: view(get(orgId, row.id)) });
    }
    return false;
  }
  return { handle, settingsOf };
}
