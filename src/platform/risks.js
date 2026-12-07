import { t } from '../i18n/index.js';

/**
 * The risk register: risks a plan could run into, kept in the studio
 * document (collection `risks`) beside the plan's cards and results.
 *
 *   risk = { id, planId, title, detail, category, likelihood 1-5, impact 1-5,
 *            owner (staff id) | null, response, mitigation, status,
 *            from, to (the stretch of road it hangs over, ISO dates or null),
 *            review (next review date) | null, cardId (the Threat card it came from) | null,
 *            assets: [asset refs it involves: a funder, a partner on the map…], at }
 *
 * The score is likelihood × impact on the usual 5 × 5 grid. Its band gives
 * the colour everywhere: the register, the roadmap's warning signs, the graph.
 * Dated risks show on the roadmap as warning signs over their stretch of road.
 */
export const RISK_CATEGORIES = [
  { id: 'financial', label: t('plan.risk.cat.financial') },
  { id: 'operational', label: t('plan.risk.cat.operational') },
  { id: 'people', label: t('plan.risk.cat.people') },
  { id: 'reputation', label: t('plan.risk.cat.reputation') },
  { id: 'compliance', label: t('plan.risk.cat.compliance') },
  { id: 'strategic', label: t('plan.risk.cat.strategic') },
  { id: 'external', label: t('plan.risk.cat.external') },
];

export const RISK_RESPONSES = [
  { id: 'reduce', label: t('plan.risk.resp.reduce') },
  { id: 'avoid', label: t('plan.risk.resp.avoid') },
  { id: 'share', label: t('plan.risk.resp.share') },
  { id: 'accept', label: t('plan.risk.resp.accept') },
];

export const RISK_STATUSES = [
  { id: 'open', label: t('plan.risk.status.open') },
  { id: 'watching', label: t('plan.risk.status.watching') },
  { id: 'closed', label: t('plan.risk.status.closed') },
];

/** 1 to 5, with words, for the likelihood and impact pickers. */
export const LIKELIHOOD = [1, 2, 3, 4, 5].map((n) => ({ id: n, label: t(`plan.risk.l${n}`) }));
export const IMPACT = [1, 2, 3, 4, 5].map((n) => ({ id: n, label: t(`plan.risk.i${n}`) }));

/** Score bands on the 5 × 5 grid: low 1-4, moderate 5-9, high 10-16, severe 20-25. */
export const RISK_BANDS = [
  { id: 'low', min: 1, label: t('plan.risk.band.low'), color: '#4da65c' },
  { id: 'moderate', min: 5, label: t('plan.risk.band.moderate'), color: '#e0b324' },
  { id: 'high', min: 10, label: t('plan.risk.band.high'), color: '#ef7f2d' },
  { id: 'severe', min: 20, label: t('plan.risk.band.severe'), color: '#c8432f' },
];

const clamp = (n) => Math.max(1, Math.min(5, Math.round(Number(n) || 1)));
export const riskScore = (r) => clamp(r?.likelihood) * clamp(r?.impact);
export const bandFor = (score) => [...RISK_BANDS].reverse().find((b) => score >= b.min) ?? RISK_BANDS[0];
export const riskBand = (r) => bandFor(riskScore(r));

/** A new risk, with sensible blanks. */
export const blankRisk = (planId, patch = {}) => ({
  planId, title: '', detail: '', category: 'external', likelihood: 3, impact: 3, owner: null,
  response: 'reduce', mitigation: '', status: 'open', from: null, to: null, review: null, cardId: null, assets: [], ...patch,
});

/** A risk made from a Threat card: its words, its plan, a link back to it. */
export const riskFromCard = (card) => blankRisk(card.planId, { title: card.text, detail: card.detail ?? '', cardId: card.id, assets: structuredClone(card.assets ?? []) });

/** The register for one plan, worst first (then soonest to review). Closed risks last. */
export function registerOf(doc, planId) {
  return Object.values(doc?.risks ?? {}).filter((r) => r.planId === planId)
    .sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') || riskScore(b) - riskScore(a) || (a.review ?? '9').localeCompare(b.review ?? '9'));
}

/** How many risks sit in each cell of the 5 × 5 grid: grid[impact - 1][likelihood - 1]. Closed ones don't count. */
export function heat(risks) {
  const grid = [0, 1, 2, 3, 4].map(() => [0, 0, 0, 0, 0]);
  for (const r of risks) if (r.status !== 'closed') grid[clamp(r.impact) - 1][clamp(r.likelihood) - 1]++;
  return grid;
}

/** Is a risk due for review by `now`? */
export const reviewDue = (r, now) => !!r.review && r.status !== 'closed' && r.review <= now;

/**
 * Risks as the roadmap draws them: every open or watched risk with a date,
 * in date order. A risk with only a review date stands at that date.
 *   [{ id, risk, from, to, review, score, band, title }]
 */
export function roadRisks(doc, planIds = null) {
  const keep = planIds ? new Set(planIds) : null;
  return Object.values(doc?.risks ?? {})
    .filter((r) => r.status !== 'closed' && (!keep || keep.has(r.planId)) && (r.from || r.to || r.review))
    .map((r) => {
      const from = r.from ?? r.to ?? r.review;
      const to = r.to && r.to >= from ? r.to : from;
      return { id: `risk:${r.id}`, risk: r, from, to, review: r.review ?? null, score: riskScore(r), band: riskBand(r), title: r.title || t('plan.risk.untitled') };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || b.score - a.score);
}

/** Threat cards on a plan's board that aren't in the register yet. */
export function threatsNotInRegister(doc, planId) {
  const done = new Set(Object.values(doc?.risks ?? {}).map((r) => r.cardId).filter(Boolean));
  return Object.values(doc?.cards ?? {}).filter((c) => c.planId === planId && c.quadrant === 'r' && c.text && !done.has(c.id));
}
