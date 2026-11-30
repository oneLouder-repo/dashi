/**
 * Graph slice (final AI stage 4, d 2026-11-30): send Claude only the part of
 * the organisation's graph that a prompt is about, not the whole of it.
 *
 * The things a prompt names (and the concepts an ontology found in it) are
 * the seeds. A personalised PageRank walks out from them along the facts'
 * ties, coming back to a seed now and then, so what scores high is what sits
 * close to the question, through many paths. The top few, and the ties
 * between them, go on as context: fewer tokens, and less said that wasn't
 * asked about.
 *
 * Hidden things are taken out of the graph before the walk, so they can't be
 * sent and can't be reached through: knowledge held on its holders' terms
 * (Mobilize, src/ai/proxy.js heldOf) and anything marked restricted. This is
 * the same line graph health's leak check draws.
 *
 *   graphSlice(facts, text, { max, held, concepts }) →
 *     { seeds: [{ id, name }], nodes: [{ id, name, type, score }], ties: [{ from, rel, to }],
 *       hidden: n, total: n, lines: [string] }
 * Pure.
 */

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = (name) => new RegExp(`(?<![\\w])${escapeRe(String(name).trim()).replace(/\s+/g, '\\s+')}(?![\\w])`, 'i');

/** What may never go to Claude: held knowledge by name, and restricted things. → Set of entity ids. */
export function hiddenOf(facts, held = []) {
  const out = new Set();
  const res = held.filter((k) => String(k.title ?? '').trim().length > 3).map((k) => named(k.title));
  for (const e of Object.values(facts?.entities ?? {})) {
    if (e.attrs?.sensitivity === 'restricted' || res.some((re) => re.test(e.name))) out.add(e.id);
  }
  return out;
}

/** Personalised PageRank from seeds over an undirected graph. → Map id → score. */
export function personalRank(adj, seeds, { alpha = 0.15, iters = 40 } = {}) {
  const ids = [...adj.keys()];
  const start = new Map(seeds.map((s) => [s, 1 / seeds.length]));
  let r = new Map(ids.map((id) => [id, start.get(id) ?? 0]));
  for (let k = 0; k < iters; k++) {
    const next = new Map(ids.map((id) => [id, alpha * (start.get(id) ?? 0)]));
    for (const [id, score] of r) {
      if (!score) continue;
      const nb = adj.get(id);
      if (!nb.size) { for (const [s, w] of start) next.set(s, next.get(s) + (1 - alpha) * score * w); continue; }
      const share = ((1 - alpha) * score) / nb.size;
      for (const n of nb) next.set(n, next.get(n) + share);
    }
    r = next;
  }
  return r;
}

export function graphSlice(facts, text, { max = 30, held = [], concepts = [] } = {}) {
  const hidden = hiddenOf(facts, held);
  const ents = Object.values(facts?.entities ?? {}).filter((e) => !hidden.has(e.id));
  const E = new Map(ents.map((e) => [e.id, e]));
  const adj = new Map(ents.map((e) => [e.id, new Set()]));
  for (const r of facts?.relations ?? []) {
    if (!E.has(r.from) || !E.has(r.to)) continue;
    adj.get(r.from).add(r.to); adj.get(r.to).add(r.from);
  }
  const t = String(text ?? '');
  const words = concepts.flatMap((c) => [c.label, ...(c.alt ?? [])]).filter(Boolean).map((w) => String(w).toLowerCase());
  const seeds = ents.filter((e) => e.name.length >= 3 && e.name !== 'Untitled' && (named(e.name).test(t) || words.includes(e.name.toLowerCase())));
  const base = { seeds: seeds.map((e) => ({ id: e.id, name: e.name })), hidden: hidden.size, total: Object.keys(facts?.entities ?? {}).length };
  if (!seeds.length) return { ...base, nodes: [], ties: [], lines: [] };
  const score = personalRank(adj, seeds.map((e) => e.id));
  const isSeed = new Set(seeds.map((e) => e.id));
  // What the prompt named comes first, then what scores highest around it.
  const nodes = [...score].filter(([, s]) => s > 0).sort((a, b) => Number(isSeed.has(b[0])) - Number(isSeed.has(a[0])) || b[1] - a[1]).slice(0, Math.max(1, max))
    .map(([id, s]) => ({ id, name: E.get(id).name, type: E.get(id).type, score: Math.round(s * 1000) / 1000 }));
  const keep = new Set(nodes.map((n) => n.id));
  const seen = new Set();
  const ties = (facts.relations ?? []).filter((r) => keep.has(r.from) && keep.has(r.to)).filter((r) => {
    const k = `${r.from}|${r.rel}|${r.to}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((r) => ({ from: r.from, rel: r.rel, to: r.to }));
  const name = (id) => E.get(id).name;
  const lines = [
    ...nodes.map((n) => `${n.name} (${n.type})`),
    ...ties.slice(0, max * 2).map((r) => `${name(r.from)} | ${r.rel} | ${name(r.to)}`),
  ];
  return { ...base, nodes, ties, lines };
}
