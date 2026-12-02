import { HttpError, json, readJson } from './http.js';
import { PROVIDERS, SEED_PRICES, isProvider } from '../src/ai/providers.js';

/**
 * The daily AI rates check (alpha 0.10). None of the providers publishes a
 * price API, so once a day Dashi reads LiteLLM's open, community-kept price
 * list, keeps the models orgs can pick, and saves a dated row per model. A
 * platform admin can set any rate by hand, with a source link; a hand-set
 * rate wins and is labelled. Nothing here is hardcoded from memory: the seed
 * prices in src/ai/providers.js only stand in until a check has worked.
 *
 * Sanity guard: a model missing from the list, or a price that moves more
 * than 5x in a day, is not applied. The old rate stays and the run says
 * "needs a look".
 *
 * Optional: the Bank of Canada's daily USD/CAD rate, so screens can show an
 * estimate in Canadian dollars beside US dollars.
 *
 *   GET  /api/ai/rates                       today's rates for every model, the last check, recent changes
 *   GET  /api/admin/ai/rates                 the same, plus hand-set rates and the last 14 runs
 *   PUT  /api/admin/ai/rates  { model, in, out, sourceUrl, note } | { model, clear: true }
 *   POST /api/admin/ai/rates/check           run the check now
 */
export const RATES_URL = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
export const RATES_SOURCE = 'LiteLLM open price list';
export const FX_URL = 'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1';
const MAX_JUMP = 5;
const MAX_BYTES = 20_000_000;

export const RATES_SCHEMA = [
  `CREATE TABLE ai_rates (day TEXT NOT NULL, model TEXT NOT NULL, provider TEXT NOT NULL, in_usd REAL NOT NULL, out_usd REAL NOT NULL,
     cached_usd REAL, PRIMARY KEY (day, model));
   CREATE TABLE ai_rate_overrides (model TEXT PRIMARY KEY, provider TEXT NOT NULL, in_usd REAL NOT NULL, out_usd REAL NOT NULL,
     source_url TEXT, note TEXT, set_at TEXT NOT NULL, set_by TEXT);
   CREATE TABLE ai_rate_runs (day TEXT PRIMARY KEY, at TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, note TEXT,
     changes TEXT NOT NULL DEFAULT '[]', needs_look TEXT NOT NULL DEFAULT '[]', usd_cad REAL)`,
];

/** The models orgs can pick, with their provider: the ones the check keeps. */
export const RATED_MODELS = Object.values(PROVIDERS).flatMap((p) => p.models.map((m) => ({ model: m.id, provider: p.id })));

const perM = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 1e6 * 10_000) / 10_000 : null);

/**
 * The prices for Dashi's models out of the LiteLLM list, in US$ per million tokens.
 * Gemini models are listed under "gemini/<id>"; the bare id is a fallback.
 * @returns {Record<string, { provider: string, in: number, out: number, cached: number | null }>}
 */
export function pickRates(list, models = RATED_MODELS) {
  /** @type {Record<string, { provider: string, in: number, out: number, cached: number | null }>} */
  const out = {};
  for (const { model, provider } of models) {
    const row = (provider === 'google' ? list?.[`gemini/${model}`] ?? list?.[model] : list?.[model]) ?? null;
    const i = perM(row?.input_cost_per_token), o = perM(row?.output_cost_per_token);
    if (i == null || o == null) continue;
    out[model] = { provider, in: i, out: o, cached: perM(row?.cache_read_input_token_cost) };
  }
  return out;
}

/**
 * Which new rates may be applied, against the last good ones. A price that moves
 * more than 5x either way, or a model that vanished, keeps its old rate.
 */
export function guardRates(prev = {}, next = {}) {
  const apply = {}, changes = [], needsLook = [];
  const jump = (a, b) => (a > 0 && b > 0 ? Math.max(a / b, b / a) : a === b ? 1 : Infinity);
  for (const model of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const p = prev[model], n = next[model];
    if (!n) { if (p) needsLook.push({ model, why: 'missing from the list' }); continue; }
    if (p && (jump(p.in, n.in) > MAX_JUMP || jump(p.out, n.out) > MAX_JUMP)) { needsLook.push({ model, why: 'moved more than 5x in a day', from: { in: p.in, out: p.out }, to: { in: n.in, out: n.out } }); continue; }
    apply[model] = n;
    if (p && (p.in !== n.in || p.out !== n.out)) changes.push({ model, from: { in: p.in, out: p.out }, to: { in: n.in, out: n.out } });
  }
  return { apply, changes, needsLook };
}

/** The USD→CAD rate out of a Bank of Canada Valet answer, or null. */
export function usdCadOf(j) {
  const v = Number(j?.observations?.at(-1)?.FXUSDCAD?.v);
  return Number.isFinite(v) && v > 0.5 && v < 3 ? v : null;
}

/**
 * @param {{ q: any, now: () => string, fetchImpl?: typeof fetch, audit?: Function, log?: (m: string) => void }} deps
 */
export function rateRoutes({ q, now, fetchImpl = fetch, audit = () => {}, log = () => {} }) {
  const today = () => now().slice(0, 10);
  /** The newest checked rate for each model. */
  const lastChecked = () => {
    const rows = q(`SELECT r.* FROM ai_rates r JOIN (SELECT model, MAX(day) AS day FROM ai_rates GROUP BY model) m ON m.model = r.model AND m.day = r.day`).all();
    return Object.fromEntries(rows.map((r) => [r.model, { provider: r.provider, in: r.in_usd, out: r.out_usd, cached: r.cached_usd, day: r.day }]));
  };
  /**
   * Today's rate for every model: hand-set first, then the newest check, then the seed.
   * @returns {Record<string, { provider: string, label: string, in: number, out: number, cached: number | null, source: 'hand' | 'checked' | 'seed', day: string | null, sourceUrl: string | null, note?: string | null }>}
   */
  function ratesNow() {
    const checked = lastChecked();
    const hand = Object.fromEntries(q('SELECT * FROM ai_rate_overrides').all().map((r) => [r.model, r]));
    return Object.fromEntries(RATED_MODELS.map(({ model, provider }) => {
      const seed = SEED_PRICES[model], h = hand[model], c = checked[model];
      const base = { provider, label: seed?.label ?? model };
      if (h) return [model, { ...base, in: h.in_usd, out: h.out_usd, cached: null, source: 'hand', day: h.set_at.slice(0, 10), sourceUrl: h.source_url, note: h.note }];
      if (c) return [model, { ...base, in: c.in, out: c.out, cached: c.cached, source: 'checked', day: c.day, sourceUrl: RATES_URL }];
      return [model, { ...base, in: seed.in, out: seed.out, cached: null, source: 'seed', day: '2026-12-02', sourceUrl: RATES_URL }];
    }));
  }
  /** { model: { in, out } } for costOf(). */
  const pricesNow = () => Object.fromEntries(Object.entries(ratesNow()).map(([m, r]) => [m, { in: r.in, out: r.out }]));

  const lastRun = () => q('SELECT * FROM ai_rate_runs ORDER BY day DESC LIMIT 1').get() ?? null;
  const runView = (r) => r && ({ day: r.day, at: r.at, ok: !!r.ok, note: r.note, changes: JSON.parse(r.changes || '[]'), needsLook: JSON.parse(r.needs_look || '[]'), usdCad: r.usd_cad ?? null });
  /** Changes in the last 14 days, newest first. */
  const recentChanges = () => q('SELECT day, changes FROM ai_rate_runs WHERE day >= ? ORDER BY day DESC').all(new Date(Date.parse(today()) - 14 * 864e5).toISOString().slice(0, 10))
    .flatMap((r) => JSON.parse(r.changes || '[]').map((c) => ({ ...c, day: r.day, label: SEED_PRICES[c.model]?.label ?? c.model })));
  const usdCad = () => q('SELECT usd_cad FROM ai_rate_runs WHERE usd_cad IS NOT NULL ORDER BY day DESC LIMIT 1').get()?.usd_cad ?? null;

  async function getJson(url) {
    const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'DashiRates/0.10 (daily AI price check)' }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('the list is larger than expected');
    return JSON.parse(text);
  }

  /**
   * One check. Once a day: the run row for today is claimed first, so two machines never both run it.
   * @param {{ force?: boolean }} [opts]
   */
  async function check({ force = false } = {}) {
    const day = today();
    if (force) q('DELETE FROM ai_rate_runs WHERE day = ?').run(day);
    const claimed = q('INSERT OR IGNORE INTO ai_rate_runs (day, at, ok, note) VALUES (?, ?, 0, ?)').run(day, now(), 'running').changes;
    if (!claimed) return runView(q('SELECT * FROM ai_rate_runs WHERE day = ?').get(day));
    let fx = null;
    try { fx = usdCadOf(await getJson(FX_URL)); } catch { /* optional: no CAD estimate today */ }
    try {
      const next = pickRates(await getJson(RATES_URL));
      if (!Object.keys(next).length) throw new Error('none of Dashi’s models were in the list');
      const { apply, changes, needsLook } = guardRates(lastChecked(), next);
      const put = q('INSERT OR REPLACE INTO ai_rates (day, model, provider, in_usd, out_usd, cached_usd) VALUES (?, ?, ?, ?, ?, ?)');
      for (const [model, r] of Object.entries(apply)) put.run(day, model, r.provider, r.in, r.out, r.cached);
      q('UPDATE ai_rate_runs SET at = ?, ok = 1, note = ?, changes = ?, needs_look = ?, usd_cad = ? WHERE day = ?')
        .run(now(), `${Object.keys(apply).length} models checked`, JSON.stringify(changes), JSON.stringify(needsLook), fx, day);
      if (changes.length || needsLook.length) log(`AI rates: ${changes.length} changed, ${needsLook.length} need a look`);
    } catch (err) {
      q('UPDATE ai_rate_runs SET at = ?, ok = 0, note = ?, usd_cad = ? WHERE day = ?').run(now(), `Couldn’t read the price list: ${String(err?.message ?? err).slice(0, 200)}`, fx, day);
      log(`AI rates: check failed (${err?.message ?? err})`);
    }
    return runView(q('SELECT * FROM ai_rate_runs WHERE day = ?').get(day));
  }

  /** Runs the check shortly after start, then looks each hour whether today's has run. */
  function schedule({ firstMs = 30_000, everyMs = 3600_000 } = {}) {
    const tick = () => { if (!q('SELECT 1 FROM ai_rate_runs WHERE day = ?').get(today())) check().catch(() => {}); };
    const first = setTimeout(tick, firstMs); first.unref?.();
    const every = setInterval(tick, everyMs); every.unref?.();
    return () => { clearTimeout(first); clearInterval(every); };
  }

  const view = () => ({ rates: ratesNow(), lastRun: runView(lastRun()), changes: recentChanges(), usdCad: usdCad(), source: { name: RATES_SOURCE, url: RATES_URL },
    providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, name: p.name, pricing: p.pricing })) });

  /** GET /api/ai/rates, for any member of an org: public prices, nothing private. */
  async function handle(req, res, a, path) {
    if (path !== '/api/ai/rates' || req.method !== 'GET') return false;
    if (!a.org || !a.member) throw new HttpError(403, 'Sign in to your organisation first');
    return json(res, 200, view());
  }

  /** The platform admin's side, under /api/admin/ after needSuper(). */
  async function admin(req, res, a, path) {
    if (path === '/api/admin/ai/rates' && req.method === 'GET') {
      return json(res, 200, { ...view(), overrides: q('SELECT * FROM ai_rate_overrides ORDER BY model').all(), runs: q('SELECT * FROM ai_rate_runs ORDER BY day DESC LIMIT 14').all().map(runView) });
    }
    if (path === '/api/admin/ai/rates' && req.method === 'PUT') {
      const b = await readJson(req, 10_000);
      const known = RATED_MODELS.find((m) => m.model === b?.model);
      if (!known) throw new HttpError(400, 'Pick one of the models Dashi offers.');
      if (b.clear) {
        q('DELETE FROM ai_rate_overrides WHERE model = ?').run(known.model);
        audit(a, 'ai rate cleared', known.model);
        return json(res, 200, view());
      }
      const i = Number(b.in), o = Number(b.out);
      if (!(Number.isFinite(i) && i >= 0 && i < 10_000 && Number.isFinite(o) && o >= 0 && o < 10_000)) throw new HttpError(400, 'Give both prices in US dollars per million tokens.');
      const src = String(b.sourceUrl ?? '').trim();
      if (!/^https:\/\/[^\s]{4,300}$/.test(src)) throw new HttpError(400, 'Add the https link where this price is published.');
      if (!isProvider(known.provider)) throw new HttpError(400, 'Unknown provider');
      q(`INSERT INTO ai_rate_overrides (model, provider, in_usd, out_usd, source_url, note, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (model) DO UPDATE SET in_usd = excluded.in_usd, out_usd = excluded.out_usd, source_url = excluded.source_url, note = excluded.note, set_at = excluded.set_at, set_by = excluded.set_by`)
        .run(known.model, known.provider, i, o, src, String(b.note ?? '').trim().slice(0, 300) || null, now(), a.user ? a.user.name || a.user.email : null);
      audit(a, 'ai rate set by hand', known.model);
      return json(res, 200, view());
    }
    if (path === '/api/admin/ai/rates/check' && req.method === 'POST') {
      const run = await check({ force: true });
      audit(a, 'ai rates checked', run?.ok ? 'ok' : 'failed');
      return json(res, 200, { ...view(), run });
    }
    return false;
  }

  return { handle, admin, check, schedule, ratesNow, pricesNow, usdCad };
}
