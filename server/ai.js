import { HttpError, json, readJson } from './http.js';
import { allowanceOf, costOf, spendCapOf } from '../src/ai/proxy.js';
import { teachGate } from '../src/ai/weaveGate.js';
import { realEngineAllowed, whyFailed } from './claude.js';
import { realEngine } from './engines/index.js';
import { PROVIDERS, PROVIDER_IDS, DEFAULT_PROVIDER, isProvider, providerOf, modelFor, keyScope, keyLooksRightFor, providerAllowed } from '../src/ai/providers.js';
import { scanPrompt, policyRules, decide, heldOf, engineFor, resolveKey, keyLooksRight, hintOf, mayHaveOwnKey, mayHaveTurnkey, keyModeLabel, KEY_MODES, REVIEW_DEFAULT, KEEP_DAYS_DEFAULT, MAX_PROMPT } from '../src/ai/proxy.js';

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
 *   PUT  /api/ai/key  { key, provider? } an org admin adds their own key, where the platform admin allows it
 *                                        (provider 'anthropic' by default, or 'openai', 'google'; alpha 0.10)
 *   DELETE /api/ai/key[?provider=]
 *   GET  /api/ai/compare                 which engines a Compare run would use, and its rough cost (alpha 0.10)
 *   POST /api/ai/compare { prompt, purpose?, acceptTerms? }
 *                                        one prompt, checked once, then sent to every engine the org has a key
 *                                        for: Claude (its own key or Dashi's), Gemini and ChatGPT (own keys only).
 *                                        Each answer is its own request (task cmp-<run>), with its own cost. A
 *                                        prompt the checks hold or stop goes to no engine at all.
 *   GET  /api/ai/usage                   this month's AI use, for the Usage tab (alpha 0.10): org admins and the
 *                                        people who look after AI. Counts and money only, never what anyone wrote;
 *                                        spend by person for org admins only.
 *   PUT  /api/ai/cap { capUsd }          an org admin's monthly spend cap on its own key (US$, null = none), enforced
 *   PUT  /api/ai/engine { provider, model?, acceptTerms? }
 *                                        the org's engine (alpha 0.10). Claude is the default and the only one on
 *                                        Dashi's key; Gemini and ChatGPT need the org's own key for them and a tick
 *                                        that the org accepts that provider's terms. No fallback between providers.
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

/** Alpha 0.10: the engine per org, the cost per request, and the org's own monthly cap (US$, own key only). */
export const AI_ENGINES_SCHEMA = [
  `ALTER TABLE ai_orgs ADD COLUMN provider TEXT NOT NULL DEFAULT 'anthropic';
   ALTER TABLE ai_orgs ADD COLUMN model TEXT;
   ALTER TABLE ai_orgs ADD COLUMN cap_usd REAL;
   ALTER TABLE ai_orgs ADD COLUMN terms_by TEXT;
   ALTER TABLE ai_orgs ADD COLUMN terms_at TEXT;
   ALTER TABLE ai_requests ADD COLUMN provider TEXT;
   ALTER TABLE ai_requests ADD COLUMN model TEXT;
   ALTER TABLE ai_requests ADD COLUMN cost_usd REAL;`,
];

/** Compare runs a month that may use Dashi's platform key for the Claude lane (a plan can set limits.aiCompareRuns). */
export const COMPARE_RUNS_DEFAULT = 30;

const word = (v, n) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, n);

/**
 * @param {{ q: any, now: () => string, newId: (p: string) => string, readDoc: (orgId: string, name: string) => any,
 *   mayAsk: (a: any) => boolean, mayReview: (a: any) => boolean, bump: (key: string, max: number) => void, audit?: Function,
 *   box: { seal: (v: any) => string, open: (s: string) => any }, envKey?: string, orgById: (id: string) => any,
 *   billingLog?: (entry: any) => void, orgPlan?: (org: any) => any, engineFetch?: typeof fetch, pricesNow?: () => any }} deps
 */
export function aiRoutes({ q, now, newId, readDoc, mayAsk, mayReview, bump, audit = () => {}, box, envKey = '', orgById, billingLog = () => {}, orgPlan = () => ({ limits: {} }), engineFetch = undefined, pricesNow = () => undefined }) {
  /** Tokens this calendar month (UTC), answered requests only. */
  const monthOf = (orgId) => q(`SELECT COUNT(*) AS n, COALESCE(SUM(in_tok), 0) AS inTok, COALESCE(SUM(out_tok), 0) AS outTok,
      COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(CASE WHEN cost_usd IS NULL THEN in_tok END), 0) AS oldIn, COALESCE(SUM(CASE WHEN cost_usd IS NULL THEN out_tok END), 0) AS oldOut
    FROM ai_requests WHERE org_id = ? AND status = ? AND answered_at >= ?`).get(orgId, 'answered', `${now().slice(0, 7)}-01`);
  /** One org's month against its allowance. */
  const usageNow = (org, source) => {
    const m = monthOf(org.id);
    const used = m.inTok + m.outTok;
    const cost = m.cost + costOf(m.oldIn, m.oldOut);
    const u = { prompts: m.n, inTok: m.inTok, outTok: m.outTok, cost, ...allowanceOf({ used, allowanceK: orgPlan(org).limits?.aiTokensK, source }) };
    // An own key: the org's own spend cap, when it set one, decides instead of Dashi's allowance.
    const c = spendCapOf({ cost, capUsd: q('SELECT cap_usd FROM ai_orgs WHERE org_id = ?').get(org.id)?.cap_usd, source });
    return c.spendCapped ? { ...u, ...c, level: c.capLevel, why: c.capWhy } : { ...u, ...c };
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
  /**
   * One org's engine and keys. The provider the org picked counts only on its own key:
   * the platform and turnkey keys are Claude's, so those modes always answer with Claude.
   */
  const orgAi = (org) => {
    const r = q('SELECT * FROM ai_orgs WHERE org_id = ?').get(org.id);
    const mode = KEY_MODES.some((m) => m.id === r?.mode) ? r.mode : 'platform';
    const picked = isProvider(r?.provider) ? r.provider : DEFAULT_PROVIDER;
    const provider = providerAllowed(picked, mode) ? picked : DEFAULT_PROVIDER;
    const keys = Object.fromEntries(PROVIDER_IDS.map((id) => { const k = keyRow(keyScope(org.id, id)); return [id, k ? { hint: k.hint, setAt: k.set_at } : null]; }));
    const k = keyRow(keyScope(org.id, provider));
    const p = platform();
    return { mode, label: keyModeLabel(mode), allowOwn: !!r?.allow_own, eligible: mayHaveOwnKey(org.plan), turnkeyEligible: mayHaveTurnkey(org.plan),
      provider, providerName: providerOf(provider).name, model: modelFor(provider, r?.model), keys,
      capUsd: r?.cap_usd ?? null, termsBy: r?.terms_by ?? null, termsAt: r?.terms_at ?? null,
      hasKey: !!k, hint: k?.hint ?? null, keySetAt: k?.set_at ?? null,
      key: resolveKey({ platformOn: p.enabled, platformKey: p.hasKey, mode, orgKey: !!k }) };
  };
  /** The provider and model a request goes to, as the org's settings stand now. */
  const engineChoice = (org) => { const s = orgAi(org); return { provider: s.provider, model: s.model }; };
  const who = (a) => (a.user ? a.user.name || a.user.email : null);
  const saveOrgAi = (org, { mode, allowOwn }, a) => q(`INSERT INTO ai_orgs (org_id, mode, allow_own, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (org_id) DO UPDATE SET mode = excluded.mode, allow_own = excluded.allow_own, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(org.id, mode, allowOwn ? 1 : 0, now(), who(a));
  /**
   * The engine an org picked. A row is made first if there isn't one, keeping the mode as it is.
   * @param {any} org @param {{ provider: string, model: string | null, terms?: boolean }} pick @param {any} a
   */
  const saveEngine = (org, { provider, model, terms = false }, a) => {
    const s = orgAi(org);
    saveOrgAi(org, { mode: s.mode, allowOwn: s.allowOwn }, a);
    q('UPDATE ai_orgs SET provider = ?, model = ?, terms_by = COALESCE(?, terms_by), terms_at = COALESCE(?, terms_at), updated_at = ?, updated_by = ? WHERE org_id = ?')
      .run(provider, model, terms ? who(a) : null, terms ? now() : null, now(), who(a), org.id);
  };

  const settingsOf = (orgId) => {
    const s = readDoc(orgId, 'ai')?.settings ?? {};
    return { review: ['stop', 'care', 'all'].includes(s.review) ? s.review : REVIEW_DEFAULT, keepDays: Number(s.keepDays) > 0 ? Math.min(Number(s.keepDays), 3650) : KEEP_DAYS_DEFAULT };
  };
  const staffNames = (orgId) => Object.values(readDoc(orgId, 'org')?.staff ?? {}).map((s) => s?.name).filter(Boolean);
  const view = (r, uid = null) => r && ({
    mine: !!uid && r.user_id === uid,
    id: r.id, at: r.at, by: r.by_name, plugin: r.plugin, task: r.task, purpose: r.purpose, text: r.text, level: r.level,
    findings: JSON.parse(r.findings || '[]'), status: r.status, engine: r.engine, reply: r.reply,
    provider: r.provider ?? null, model: r.model ?? null, cost: r.cost_usd ?? null,
    usage: { inTok: r.in_tok, outTok: r.out_tok }, keySource: r.key_source ?? null, reviewer: r.reviewer, reviewedAt: r.reviewed_at, note: r.note, answeredAt: r.answered_at,
  });
  /** A platform admin in an org they don't belong to, and aren't viewing as someone in. */
  const outsider = (a) => !!(a.isSuper && !a.s?.viewAs?.[a.org.id] && !q('SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ?').get(a.user?.id ?? '', a.org.id));
  const reviewer = (a) => !outsider(a) && mayReview(a);
  const get = (orgId, id) => q('SELECT * FROM ai_requests WHERE id = ? AND org_id = ?').get(id, orgId);

  /**
   * The real engine for a request, when its key resolves and the server may call out; otherwise
   * the mock for the request's provider. Platform and turnkey keys are Claude's; an own key is the
   * one saved for the request's provider. No fallback to another provider, ever.
   */
  function engineOf(row) {
    const provider = row.key_source === 'own' && isProvider(row.provider) ? row.provider : DEFAULT_PROVIDER;
    if (!realEngineAllowed()) return engineFor(null, provider);
    const key = row.key_source === 'platform' ? keyOf('platform')
      : row.key_source === 'turnkey' ? keyOf(row.org_id)
        : row.key_source === 'own' ? keyOf(keyScope(row.org_id, provider)) : null;
    return engineFor(key ? realEngine({ provider, model: row.model, key, fetch: engineFetch }) : null, provider);
  }
  async function answer(row) {
    const engine = engineOf(row);
    const provider = engine.provider ?? DEFAULT_PROVIDER;
    try {
      const out = await engine.reply(row.text, { task: row.task, purpose: row.purpose ?? '' });
      const inTok = out.inTok | 0, outTok = out.outTok | 0;
      // Priced by the model the org picked: a provider's answer may name a dated version of it.
      const priced = modelFor(provider, row.model);
      q('UPDATE ai_requests SET status = ?, engine = ?, reply = ?, in_tok = ?, out_tok = ?, answered_at = ?, provider = ?, model = ?, cost_usd = ? WHERE id = ?').run(
        'answered', engine.label, String(out.text).slice(0, 40_000), inTok, outTok, now(), provider, String(out.model ?? priced).slice(0, 80), costOf(inTok, outTok, priced, pricesNow() ?? undefined), row.id);
    } catch (err) {
      // Nothing is charged for a failed call; the request keeps the reason, never the key or the raw error.
      q('UPDATE ai_requests SET status = ?, engine = ?, note = ?, answered_at = ?, provider = ? WHERE id = ?').run('failed', engine.label, whyFailed(err, provider), now(), provider, row.id);
    }
  }

  /**
   * This calendar month (UTC) for the Usage tab: spend, tokens and prompts, day by day, by plugin and
   * task, by person (admins), where the month lands at this pace, and what the same tokens would cost
   * on the other engines' comparable models at today's list prices.
   * @param {any} org @param {{ people?: boolean }} [opts]
   */
  function usageReport(org, { people = false } = {}) {
    const s = orgAi(org);
    const today = now().slice(0, 10), month = today.slice(0, 7), from = `${month}-01`;
    const usage = usageNow(org, s.key.source);
    const prices = pricesNow() ?? undefined;
    const costExpr = 'COALESCE(cost_usd, 0)';
    const status = Object.fromEntries(q('SELECT status, COUNT(*) AS n FROM ai_requests WHERE org_id = ? AND at >= ? GROUP BY status').all(org.id, from).map((r) => [r.status, r.n]));
    const daily = q(`SELECT substr(answered_at, 1, 10) AS day, COUNT(*) AS n, SUM(in_tok + out_tok) AS tok, SUM(${costExpr}) AS cost
      FROM ai_requests WHERE org_id = ? AND status = 'answered' AND answered_at >= ? GROUP BY day ORDER BY day`).all(org.id, from);
    const byPlugin = q(`SELECT plugin, COUNT(*) AS n, SUM(in_tok + out_tok) AS tok, SUM(${costExpr}) AS cost
      FROM ai_requests WHERE org_id = ? AND status = 'answered' AND answered_at >= ? GROUP BY plugin ORDER BY cost DESC, n DESC`).all(org.id, from);
    const byTask = q(`SELECT plugin, task, COUNT(*) AS n, SUM(${costExpr}) AS cost
      FROM ai_requests WHERE org_id = ? AND status = 'answered' AND answered_at >= ? GROUP BY plugin, task ORDER BY cost DESC, n DESC LIMIT 8`).all(org.id, from);
    const byEngine = q(`SELECT COALESCE(provider, 'anthropic') AS provider, COALESCE(model, '') AS model, COUNT(*) AS n, SUM(${costExpr}) AS cost
      FROM ai_requests WHERE org_id = ? AND status = 'answered' AND answered_at >= ? GROUP BY 1, 2 ORDER BY cost DESC`).all(org.id, from);
    const byPerson = people ? q(`SELECT COALESCE(by_name, '') AS name, COUNT(*) AS n, SUM(${costExpr}) AS cost
      FROM ai_requests WHERE org_id = ? AND status = 'answered' AND answered_at >= ? GROUP BY user_id ORDER BY cost DESC, n DESC LIMIT 12`).all(org.id, from) : null;
    const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    const dayNo = Number(today.slice(8, 10));
    // The same model tier on each engine: first, second or third in its list.
    const tier = Math.max(0, providerOf(s.provider).models.findIndex((m) => m.id === s.model));
    const elsewhere = PROVIDER_IDS.map((id) => {
      const m = providerOf(id).models[Math.min(tier, providerOf(id).models.length - 1)];
      return { provider: id, name: providerOf(id).name, model: m.id, label: m.label, cost: costOf(usage.inTok, usage.outTok, m.id, prices), current: id === s.provider };
    });
    return {
      month, today, days, dayNo,
      engine: { provider: s.provider, name: s.providerName, company: providerOf(s.provider).company, model: s.model, label: providerOf(s.provider).models.find((m) => m.id === s.model)?.label ?? s.model, mode: s.mode, modeLabel: s.label, payer: s.mode === 'platform' ? 'dashi' : s.mode === 'turnkey' ? 'dashi-billed' : s.mode === 'own' ? 'org' : null },
      usage, status, daily, byPlugin, byTask, byEngine, byPerson,
      projected: dayNo > 0 ? (usage.cost / dayNo) * days : 0,
      elsewhere,
      rate: prices?.[s.model] ?? null,
    };
  }

  /**
   * The engines a Compare run uses for this org, and why any can't. Claude uses the org's own
   * Claude key, or Dashi's (inside the allowance, with a monthly run limit); Gemini and ChatGPT
   * only ever use the org's own key. Each lane runs the org's chosen model where it is the org's
   * engine, else the model of the same tier.
   */
  function compareLanes(org, prompt = '') {
    const s = orgAi(org);
    const p = platform();
    const prices = pricesNow() ?? undefined;
    const tier = Math.max(0, providerOf(s.provider).models.findIndex((m) => m.id === s.model));
    const month = `${now().slice(0, 7)}-01`;
    const runsUsed = q("SELECT COUNT(DISTINCT task) AS n FROM ai_requests WHERE org_id = ? AND plugin = 'compare' AND key_source = 'platform' AND at >= ?").get(org.id, month)?.n ?? 0;
    const runLimit = Number(orgPlan(org).limits?.aiCompareRuns ?? COMPARE_RUNS_DEFAULT);
    const inTok = Math.ceil(String(prompt).length / 4) + 120;
    const lanes = PROVIDER_IDS.map((id) => {
      const pr = providerOf(id);
      const model = id === s.provider ? s.model : pr.models[Math.min(tier, pr.models.length - 1)].id;
      const own = !!s.keys[id] && s.eligible;
      let source = null, why = '';
      if (s.mode === 'off') why = 'AI is switched off for your organisation.';
      else if (own) source = 'own';
      else if (id === DEFAULT_PROVIDER && s.mode === 'turnkey') source = 'turnkey';
      else if (id === DEFAULT_PROVIDER) { source = p.enabled ? 'platform' : null; why = p.enabled ? '' : 'AI is paused across Dashi.'; }
      else why = s.eligible ? `Add your ${pr.name} key to compare.` : `${pr.name} runs on your own key, on Organization plans and up.`;
      return { provider: id, name: pr.name, label: pr.label, model, modelLabel: pr.models.find((m) => m.id === model)?.label ?? model, source, ready: !!source, why, current: id === s.provider,
        estimate: costOf(inTok, 600, model, prices) };
    });
    return { lanes, runLimit, runsUsed, runsLeft: lanes.some((l) => l.source === 'platform') ? Math.max(0, runLimit - runsUsed) : null };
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
      // Pipes can ask a named engine (alpha 0.10: a ChatGPT or Gemini block beside Claude). It goes
      // through the same lane rules as Compare: Gemini and ChatGPT only ever on the org's own key.
      let keyNow = orgAi(a.org).key;
      let choice = engineChoice(a.org);
      if (isProvider(body?.provider) && body.provider !== choice.provider) {
        if (course) throw new HttpError(400, 'A weave in a course answers on your organisation’s own engine.');
        const lane = compareLanes(a.org, prompt).lanes.find((l) => l.provider === body.provider);
        if (!lane?.ready) throw new HttpError(403, lane?.why || 'That engine isn’t set up for your organisation.');
        if (lane.provider !== DEFAULT_PROVIDER && body?.acceptTerms !== true) throw new HttpError(400, `Tick that your organisation accepts ${providerOf(lane.provider).company}’s terms first.`);
        keyNow = { ...keyNow, ok: true, source: /** @type {'platform' | 'own' | 'turnkey'} */ (lane.source) };
        choice = { provider: lane.provider, model: lane.model };
      }
      if (!keyNow.ok) throw new HttpError(403, keyNow.why);
      const before = usageNow(a.org, keyNow.source);
      if (before.level === 'stop') throw new HttpError(429, before.why);
      const settings = settingsOf(orgId);
      prune(orgId, settings.keepDays);
      const scan = scanPrompt(prompt, { staffNames: staffNames(orgId), held: heldOf(readDoc(orgId, 'mobilize')), policy: policyRules(readDoc(orgId, 'plugin/ai-policy')), purpose: String(body?.purpose ?? '').slice(0, 200) });
      const step = decide(scan, settings.review);
      const id = newId('air');
      q(`INSERT INTO ai_requests (id, org_id, user_id, by_name, at, plugin, task, purpose, text, level, findings, status, key_source, provider, model)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, orgId, a.user?.id ?? null, a.user ? (a.user.name || a.user.email) : null, now(), course ? 'teach' : word(body?.plugin, 30) || 'ai', course ? course.task : word(body?.task, 30) || 'ask',
        String(body?.purpose ?? '').trim().slice(0, 200) || null, scan.redacted, scan.level,
        JSON.stringify(scan.findings.map(({ id: fid, level, title, note }) => ({ id: fid, level, title, note }))),
        step === 'send' ? 'sending' : step === 'hold' ? 'held' : 'blocked', keyNow.source, choice.provider, choice.model);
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
      // An open "turn on our own keys" request (alpha 0.10), so the Keys tab can say it is waiting.
      const asked = q("SELECT id, n, status FROM tickets WHERE org_id = ? AND kind = 'ai-keys' AND status NOT IN ('resolved', 'closed') ORDER BY created_at DESC LIMIT 1").get(orgId) ?? null;
      return json(res, 200, { ...s, mayAddOwn: a.canAdmin && s.eligible && s.allowOwn, mayAskOwn: a.canAdmin && s.eligible && !s.allowOwn, keyRequest: asked, review: settingsOf(orgId), usage: usageNow(a.org, s.key.source),
        providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, name: p.name, label: p.label, keyHint: p.keyHint, defaultModel: p.defaultModel, models: p.models.map(({ id, label }) => ({ id, label })), console: p.console, pricing: p.pricing, terms: p.terms })) });
    }
    if (path === '/api/ai/key' && (method === 'PUT' || method === 'DELETE')) {
      const s = orgAi(a.org);
      if (!a.canAdmin || !s.eligible || !s.allowOwn) throw new HttpError(403, 'Ask Dashi to let your organisation add its own key.');
      if (method === 'DELETE') {
        const provider = isProvider(url?.searchParams.get('provider')) ? url.searchParams.get('provider') : DEFAULT_PROVIDER;
        dropKey(keyScope(orgId, provider));
        if (provider === DEFAULT_PROVIDER) {
          // Claude's own key gone: back to Dashi's key, and to Claude.
          saveOrgAi(a.org, { mode: 'platform', allowOwn: s.allowOwn }, a);
          if (s.provider !== DEFAULT_PROVIDER) saveEngine(a.org, { provider: DEFAULT_PROVIDER, model: null }, a);
          billingLog({ org: a.org, kind: 'ai', from: s.label, to: keyModeLabel('platform'), note: 'Their own key removed by the organisation', who: a.user });
        } else if (s.provider === provider) {
          // The engine in use lost its key: back to Claude on Dashi's key, never a silent switch while keyless.
          saveEngine(a.org, { provider: DEFAULT_PROVIDER, model: null }, a);
          saveOrgAi(a.org, { mode: s.keys.anthropic ? 'own' : 'platform', allowOwn: s.allowOwn }, a);
          billingLog({ org: a.org, kind: 'ai', from: `${providerOf(provider).name} (${s.label})`, to: `Claude (${keyModeLabel(s.keys.anthropic ? 'own' : 'platform')})`, note: `Their ${providerOf(provider).name} key removed by the organisation`, who: a.user });
        }
        audit(a, 'ai key removed', `${orgId} ${provider}`);
        return json(res, 200, orgAi(a.org));
      }
      const body = await readJson(req, 10_000);
      const provider = body?.provider == null ? DEFAULT_PROVIDER : String(body.provider);
      if (!isProvider(provider)) throw new HttpError(400, 'Choose Claude, Gemini or ChatGPT.');
      if (!keyLooksRightFor(provider, body?.key)) throw new HttpError(400, `That doesn’t look like a ${providerOf(provider).name} API key. They start with ${providerOf(provider).keyHint}.`);
      setKey(keyScope(orgId, provider), body.key, who(a));
      if (provider === DEFAULT_PROVIDER) {
        saveOrgAi(a.org, { mode: 'own', allowOwn: true }, a);
        billingLog({ org: a.org, kind: 'ai', from: s.label, to: keyModeLabel('own'), note: 'Their own key added by the organisation', who: a.user });
      }
      // A Gemini or ChatGPT key alone changes nothing: the org switches engine in /api/ai/engine.
      audit(a, 'ai key added', `${orgId} ${provider}`);
      return json(res, 200, orgAi(a.org));
    }
    if (path === '/api/ai/compare' && method === 'GET') {
      return json(res, 200, compareLanes(a.org, String(url?.searchParams.get('prompt') ?? '')));
    }
    if (path === '/api/ai/compare' && method === 'POST') {
      bump(`ai:${a.user?.id ?? a.tag}`, 60);
      const body = await readJson(req, 60_000);
      const prompt = String(body?.prompt ?? '').trim();
      if (!prompt) throw new HttpError(400, 'Write the prompt first');
      if (prompt.length > MAX_PROMPT) throw new HttpError(400, `Keep a prompt under ${MAX_PROMPT.toLocaleString('en')} characters`);
      const plan = compareLanes(a.org, prompt);
      const lanes = plan.lanes.filter((l) => l.ready);
      if (lanes.length < 2) throw new HttpError(400, 'Compare needs at least two engines. Add a Gemini or ChatGPT key in AI › Keys and engine.');
      if (lanes.some((l) => l.provider !== DEFAULT_PROVIDER) && body?.acceptTerms !== true) throw new HttpError(400, 'Confirm that your organisation accepts each provider’s terms for this prompt.');
      if (plan.runsLeft != null && plan.runsLeft <= 0) throw new HttpError(429, 'This month’s Compare runs on Dashi’s key are used up. Compare with your own keys, or wait for next month.');
      for (const l of lanes) {
        const u = usageNow(a.org, l.source);
        if (u.level === 'stop') throw new HttpError(429, u.why);
      }
      const settings = settingsOf(orgId);
      prune(orgId, settings.keepDays);
      const purpose = String(body?.purpose ?? '').trim().slice(0, 200);
      const scan = scanPrompt(prompt, { staffNames: staffNames(orgId), held: heldOf(readDoc(orgId, 'mobilize')), policy: policyRules(readDoc(orgId, 'plugin/ai-policy')), purpose });
      const step = decide(scan, settings.review);
      const run = newId('cmp').slice(-12);
      const findings = JSON.stringify(scan.findings.map(({ id: fid, level, title, note }) => ({ id: fid, level, title, note })));
      const insert = (l, status) => {
        const id = newId('air');
        q(`INSERT INTO ai_requests (id, org_id, user_id, by_name, at, plugin, task, purpose, text, level, findings, status, key_source, provider, model)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, orgId, a.user?.id ?? null, a.user ? (a.user.name || a.user.email) : null, now(), 'compare', word(`cmp-${run}`, 30),
          purpose || null, scan.redacted, scan.level, findings, status, l.source, l.provider, l.model);
        return id;
      };
      if (step !== 'send') {
        // Held or stopped: one record, on the org's own engine, for the review queue. Nothing goes anywhere.
        const own = plan.lanes.find((l) => l.current) ?? lanes[0];
        const id = insert(own, step === 'hold' ? 'held' : 'blocked');
        return json(res, 202, { run, requests: [view(get(orgId, id), a.user?.id)], held: true, review: settings.review });
      }
      const ids = lanes.map((l) => insert(l, 'sending'));
      await Promise.all(ids.map((id) => answer(get(orgId, id))));
      audit(a, 'ai compare', `${run} ${lanes.map((l) => l.provider).join(',')}`);
      return json(res, 200, { run, requests: ids.map((id) => view(get(orgId, id), a.user?.id)), usage: usageNow(a.org, orgAi(a.org).key.source) });
    }
    if (path === '/api/ai/usage' && method === 'GET') {
      if (!(a.canAdmin || reviewer(a)) || outsider(a)) throw new HttpError(403, 'Usage is for your organisation’s admins and the people who look after AI here.');
      return json(res, 200, usageReport(a.org, { people: !!a.canAdmin }));
    }
    if (path === '/api/ai/cap' && method === 'PUT') {
      if (!a.canAdmin) throw new HttpError(403, 'Only an organisation admin can set the spend cap.');
      const s = orgAi(a.org);
      const body = await readJson(req, 10_000);
      const raw = body?.capUsd;
      const cap = raw == null || raw === '' ? null : Number(raw);
      if (cap != null && !(Number.isFinite(cap) && cap >= 0 && cap <= 1_000_000)) throw new HttpError(400, 'Give the cap in US dollars, or leave it empty for no cap.');
      saveOrgAi(a.org, { mode: s.mode, allowOwn: s.allowOwn }, a);
      q('UPDATE ai_orgs SET cap_usd = ?, updated_at = ?, updated_by = ? WHERE org_id = ?').run(cap == null ? null : Math.round(cap * 100) / 100, now(), who(a), orgId);
      const money = (v) => (v == null ? 'No cap' : `US$${v.toFixed(2)} a month`);
      billingLog({ org: a.org, kind: 'ai', from: money(s.capUsd), to: money(cap), note: 'Own-key spend cap set by the organisation', who: a.user });
      return json(res, 200, { ...orgAi(a.org), usage: usageNow(a.org, s.key.source) });
    }
    if (path === '/api/ai/engine' && method === 'PUT') {
      const s = orgAi(a.org);
      if (!a.canAdmin) throw new HttpError(403, 'Only an organisation admin can change the AI engine.');
      const body = await readJson(req, 10_000);
      const provider = String(body?.provider ?? '');
      if (!isProvider(provider)) throw new HttpError(400, 'Choose Claude, Gemini or ChatGPT.');
      const model = modelFor(provider, body?.model);
      if (provider !== DEFAULT_PROVIDER) {
        if (!s.eligible || !s.allowOwn) throw new HttpError(403, 'Gemini and ChatGPT run on your own key. Ask Dashi to let your organisation add its own key.');
        if (!s.keys[provider]) throw new HttpError(400, `Add your ${providerOf(provider).name} key first.`);
        if (body?.acceptTerms !== true) throw new HttpError(400, `Confirm that your organisation accepts ${providerOf(provider).name}’s terms for the prompts it sends.`);
      }
      const before = `${s.providerName} (${s.label})`;
      saveEngine(a.org, { provider, model, terms: provider !== DEFAULT_PROVIDER }, a);
      // Gemini and ChatGPT are own key only; back on Claude, the org keeps its own Claude key if it has one.
      const mode = provider !== DEFAULT_PROVIDER ? 'own' : s.mode === 'own' && !s.keys.anthropic ? 'platform' : s.mode;
      saveOrgAi(a.org, { mode, allowOwn: s.allowOwn }, a);
      const after = orgAi(a.org);
      if (after.provider !== s.provider || after.model !== s.model || after.mode !== s.mode) {
        billingLog({ org: a.org, kind: 'ai', from: before, to: `${after.providerName} (${after.label})`, note: `Engine set to ${providerOf(provider).models.find((m) => m.id === model)?.label ?? model} by the organisation`, who: a.user });
        audit(a, 'ai engine changed', `${orgId} ${provider} ${model}`);
      }
      return json(res, 200, { ...after, usage: usageNow(a.org, after.key.source) });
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
      if (mode === 'turnkey' && !before.turnkeyEligible) throw new HttpError(400, 'Turnkey keys are for Network and Custom plans.');
      if (mode === 'own' && !before.eligible) throw new HttpError(400, 'Own keys are for Organization, Network and Custom plans.');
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
