/**
 * Graph health (AI governance, stage 5): the NS AI tools ground Claude in
 * the org's own facts (Rhizome's fact layer), so those facts need weeding
 * like a garden. Four checks and one score, in plain words, each finding
 * with what to do about it. Pure: the AI page and the tests share it.
 *
 *   graphHealth(facts, { today, held, g }) → {
 *     score: 0..100, grade: 'good' | 'fair' | 'poor',
 *     checks: [{ id, label, about, weight, score, checked, findings: [{ id, name, type, why, fix }] }],
 *     fixes: [the first findings across checks, worst first],
 *   }
 *
 * `facts` is { entities: { [id]: { id, type, name, source, attrs } }, relations: [{ from, rel, to, source, kind }] }.
 * `held` is Mobilize's held knowledge ([{ id, title, holders }], src/ai/proxy.js heldOf).
 *
 *   shape       facts that don't fit what the org says a fact should be (SHACL-style shapes)
 *   integrity   duplicates, dates that end before they start, ties to things that aren't there, loose ends
 *   provenance  facts with no record behind them, and facts nobody has touched in a year
 *   leak        held knowledge, or restricted assets, sitting where an answer could give them away
 */
import { checkShapes, SHAPES } from '../rhizome/labAlgo.js';
import { graphOf } from '../rhizome/rackGraph.js';
import { typeLabel } from '../rhizome/facts.js';
import { t } from '../i18n/index.js';

export const STALE_DAYS = 365;
const DAY = 864e5;
/** Types that are fine on their own: a person, a map or a framework needn't be tied to anything to be right. */
const LONE_OK = new Set(['person', 'map', 'framework', 'place', 'collection', 'asset']);
/** Rhizome's shapes, less "every asset is used somewhere": an asset nobody has used yet isn't a broken fact. */
const HEALTH_SHAPES = SHAPES.filter((s) => s.id !== 'asset-tied');
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pct = (bad, of) => (of ? Math.max(0, Math.round(100 * (1 - bad / of))) : 100);

export const CHECKS = [
  { id: 'shape', label: t('ai.graphHealth.shape'), weight: 30, about: 'Facts that don’t fit what a fact here should look like: an actor tied to nothing, a task with no workplan, a person with no title.' },
  { id: 'integrity', label: t('ai.graphHealth.integrity'), weight: 30, about: 'The same thing twice, dates that end before they start, ties to things that aren’t there, loose ends.' },
  { id: 'provenance', label: t('ai.graphHealth.provenanceAndFreshness'), weight: 25, about: 'Facts with no record behind them, and facts nobody has looked at in a year.' },
  { id: 'leak', label: t('ai.graphHealth.leakCheck'), weight: 15, about: 'Held knowledge, or restricted assets, sitting where an answer could give them away by inference.' },
];

/** @param {any} facts @param {{ today?: string, held?: { id: string, title: string, holders?: string }[], g?: Map<string, Set<string>> }} [opts] */
export function graphHealth(facts, { today = new Date().toISOString().slice(0, 10), held = [], g = null } = {}) {
  const E = facts?.entities ?? {};
  const R = facts?.relations ?? [];
  const ents = Object.values(E);
  const graph = g ?? graphOf(facts);
  const ties = (id) => graph.get(id)?.size ?? 0;
  const out = Object.fromEntries(CHECKS.map((c) => [c.id, []]));
  const add = (check, e, why, fix) => out[check].push({ id: e?.id ?? null, name: e?.name ?? '', type: e?.type ?? '', why, fix });

  // Shape: Rhizome's own shapes.
  const shapes = checkShapes(facts, graph, HEALTH_SHAPES);
  let shapeChecked = 0;
  const failingShape = new Set();
  for (const r of shapes) {
    shapeChecked += r.checked;
    for (const id of r.failing) {
      failingShape.add(id);
      add('shape', E[id], `Doesn’t fit: ${r.shape.label.charAt(0).toLowerCase()}${r.shape.label.slice(1)}.`, r.shape.attr ? `Fill in the ${r.shape.attr}.` : `Tie it to ${r.shape.tieTo ? `a ${typeLabel(r.shape.tieTo).toLowerCase()}` : 'what it belongs with'}, or take it out if it’s done with.`);
    }
  }

  // Integrity.
  const byName = new Map();
  const parent = new Map(R.filter((r) => r.rel === 'part of').map((r) => [r.from, r.to]));
  for (const e of ents) {
    const k = norm(e.name);
    if (!k || k === 'untitled') continue;
    // Actors and groups are per map: the same council on two maps is two views of one actor, not a
    // duplicate. Assets are per kind (an episode and a reading can share a title), and a plan's
    // parts per parent (the same task in two workplans is a habit, not a mistake).
    const scope = ['actor', 'group'].includes(e.type) ? String(e.id).split('/')[0] : e.type === 'asset' ? String(e.attrs?.assetSource ?? '') : String(parent.get(e.id) ?? '');
    const key = `${e.type}|${scope}|${k}`;
    byName.set(key, [...(byName.get(key) ?? []), e]);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    add('integrity', group[1], `Looks like the same ${typeLabel(group[0].type).toLowerCase()} twice (${group.length} called “${group[0].name}”).`, 'Merge them, or rename one so people and Claude can tell them apart.');
  }
  for (const e of ents) {
    const { start, end } = e.attrs ?? {};
    if (start && end && String(end) < String(start)) add('integrity', e, `Ends (${end}) before it starts (${start}).`, 'Fix the dates.');
  }
  const dangling = R.filter((r) => !E[r.from] || !E[r.to]);
  for (const r of dangling.slice(0, 20)) add('integrity', E[r.from] ?? E[r.to] ?? { id: r.from, name: r.from, type: '' }, `Tied (“${r.rel}”) to something that isn’t there any more.`, 'Take the tie out, or put back what it points to.');
  for (const e of ents) {
    if (LONE_OK.has(e.type) || failingShape.has(e.id) || ties(e.id)) continue;
    add('integrity', e, 'A loose end: nothing is tied to it.', 'Tie it to what it belongs with, or take it out.');
  }

  // Provenance and freshness.
  let provChecked = 0;
  for (const e of ents) {
    const a = e.attrs ?? {};
    const dated = a.updatedAt ? Date.parse(a.updatedAt) : NaN;
    if (e.type === 'asset' || Number.isFinite(dated)) provChecked += 1;
    if (e.type === 'asset' && e.source === 'strategy' && !String(a.detail ?? '').trim()) {
      add('provenance', e, 'Written in by hand on a plan, with no record behind it.', 'Link it to the asset or document it stands for, or add where it comes from.');
    } else if (Number.isFinite(dated) && (Date.parse(today) - dated) / DAY > STALE_DAYS) {
      add('provenance', e, `Nobody has touched it since ${String(a.updatedAt).slice(0, 10)}.`, 'Check it still holds, and save it again (or take it out).');
    }
  }

  // Leak check: held knowledge named in the facts, and what sits next to it; restricted assets tied into the plan.
  let leakPenalty = 0;
  for (const k of held) {
    const re = new RegExp(`(?<![\\w])${escape(k.title).replace(/\s+/g, '\\s+')}(?![\\w])`, 'i');
    for (const e of ents.filter((x) => re.test(x.name))) {
      const near = ties(e.id);
      add('leak', e, `Named after held knowledge (“${k.title}”)${near ? `, with ${near} thing${near === 1 ? '' : 's'} tied to it that could point to it` : ''}. The NS AI tools could put it in front of Claude.`, `Rename or take it out of the facts${k.holders ? `, and ask ${k.holders}` : ''}: only the holders can say yes.`);
      leakPenalty += 40;
    }
  }
  for (const e of ents) {
    if (e.attrs?.sensitivity !== 'restricted') continue;
    const nb = [...(graph.get(e.id) ?? [])].map((id) => E[id]).filter((x) => x && ['plan', 'objective', 'goal', 'workplan', 'task', 'outcome', 'result'].includes(x.type));
    if (!nb.length) continue;
    add('leak', e, `Restricted, but tied to ${nb.length === 1 ? `“${nb[0].name}”` : `${nb.length} parts of a plan`}: an answer about the plan could give it away.`, 'Keep the tie, but leave it out of answers for people who can’t see it, or loosen the tie.');
    leakPenalty += 10;
  }

  const scoreOf = {
    shape: pct(out.shape.length, shapeChecked),
    integrity: pct(out.integrity.length, ents.length),
    provenance: pct(out.provenance.length, provChecked),
    leak: Math.max(0, 100 - leakPenalty),
  };
  const checks = CHECKS.map((c) => ({ ...c, score: scoreOf[c.id], checked: c.id === 'shape' ? shapeChecked : c.id === 'provenance' ? provChecked : ents.length, findings: out[c.id] }));
  const total = CHECKS.reduce((s, c) => s + c.weight, 0);
  const score = ents.length ? Math.round(checks.reduce((s, c) => s + c.score * c.weight, 0) / total) : 100;
  // The fix list: leaks first, then integrity, shape, provenance.
  const order = ['leak', 'integrity', 'shape', 'provenance'];
  const fixes = order.flatMap((id) => out[id].map((f) => ({ ...f, check: id }))).slice(0, 12);
  return { score, grade: score >= 85 ? 'good' : score >= 65 ? 'fair' : 'poor', checks, fixes, entities: ents.length };
}

/** A one-line summary: "82: three stale facts, one loose end". */
export function healthLine(h) {
  if (!h.entities) return 'No facts yet.';
  const words = h.checks.filter((c) => c.findings.length).map((c) => `${c.findings.length} ${c.label.toLowerCase()}`);
  return `${h.score} out of 100${words.length ? `: ${words.join(', ')}` : ', nothing to fix'}.`;
}
