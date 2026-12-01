import { t } from '../i18n/index.js';
/**
 * The board briefing (AI governance, stage 7): one page a board can read in
 * five minutes. What AI tools are in use, the rules, what happened this
 * month, near misses, how far people have got with AI literacy, and the
 * health of the facts Claude is grounded in. Counts and plain sentences
 * only: no prompt text and no names. Pure: the AI page and the tests share it.
 *
 *   briefingOf({ org, register, cards, digest, nearMisses, literacy, health, month })
 *     → { title, month, headline: [{ value, label }], sections: [{ id, title, lines: [string], empty }] }
 */

const s = (n, one, _many = null) => t(`ai.count.${one.replace(/ (\w)/g, (_, c) => c.toUpperCase())}`, { n });
const MONTHS = [t('ai.briefing.january'), t('ai.briefing.february'), t('ai.briefing.march'), t('ai.briefing.april'), t('ai.briefing.may'), t('ai.briefing.june'), t('ai.briefing.july'), t('ai.briefing.august'), t('ai.briefing.september'), t('ai.briefing.october'), t('ai.briefing.november'), t('ai.briefing.december')];
export const monthName = (ym) => `${MONTHS[Number(String(ym).slice(5, 7)) - 1] ?? ''} ${String(ym).slice(0, 4)}`.trim();

/**
 * @param {{ org?: string, register?: any, cards?: any[], digest?: any, nearMisses?: any[], literacy?: any, health?: any, month: string }} p
 */
export function briefingOf({ org = t('ai.briefing.ourOrganisation'), register = null, cards = [], digest = null, nearMisses = [], literacy = null, health = null, month }) {
  const tools = Object.values(register?.collections?.tools ?? {}).filter((tt) => tt && tt.name);
  const status = (st) => tools.filter((tt) => (tt.status || 'Trial') === st);
  const policy = cards.filter((c) => c.kind === 'policy');
  const byLevel = (lv) => policy.filter((c) => c.level === lv);
  const misses = nearMisses.filter((x) => String(x.at ?? '').startsWith(month));
  const people = literacy?.people ?? 0;
  const earnedPct = people ? Math.round((100 * (literacy?.earnedAny ?? 0)) / people) : 0;

  const headline = [
    { value: String(status(t('ai.briefing.approved')).length), label: t('ai.briefing.aiToolsApproved') },
    { value: String(policy.length), label: t('ai.briefing.aiRules') },
    { value: String(digest?.prompts ?? 0), label: t('ai.briefing.promptsThisMonth') },
    { value: String(misses.length), label: t('ai.briefing.nearMisses') },
    { value: literacy?.there ? `${earnedPct}%` : '–', label: t('ai.briefing.ofStaffWithAnAi') },
    { value: health ? String(health.score) : '–', label: t('ai.briefing.graphHealth') },
  ];

  const sections = [];
  sections.push({ id: 'tools', title: t('ai.briefing.aiToolsInUse'), empty: !tools.length, lines: tools.length ? [
    t('ai.briefing.approvedOnTrialNotApproved', { s: s(status('Approved').length, 'tool'), n: status('Trial').length, n2: status('Not approved').length }),
    ...tools.filter((tt) => tt.status !== 'Not approved').slice(0, 8).map((tt) => `${tt.name}${tt.vendor ? ` (${tt.vendor})` : ''}: ${tt.status || t('ai.briefing.trial')}; data goes to ${tt.dataHome || t('ai.auto.briefing.somewhereNotYetRecorded')}.`),
    ...(tools.some((tt) => !tt.dataHome || tt.dataHome === 'Not sure') ? [t('ai.briefing.forSomeToolsWeDont')] : []),
  ] : [t('ai.briefing.noToolsAreInThe')] });

  sections.push({ id: 'rules', title: t('ai.briefing.ourAiRules'), empty: !policy.length, lines: policy.length ? [
    t('ai.tpl.brief.levels', { block: byLevel('block').length, stop: byLevel('stop').length, go: byLevel('go').length }),
    ...[...byLevel('block'), ...byLevel('stop')].slice(0, 6).map((c) => String(c.sentence).replace(/\s+(Dashi spots it|No flag words yet).*$/, '')),
    ...(policy.filter((c) => c.level !== 'go' && !c.owner).length ? [t('ai.tpl.brief.unowned', { n: policy.filter((c) => c.level !== 'go' && !c.owner).length })] : []),
    ...(cards.filter((c) => c.due).length ? [t('ai.tpl.brief.due', { n: cards.filter((c) => c.due).length })] : []),
  ] : [t('ai.briefing.noAiRulesYetA')] });

  const fired = digest?.fired ?? [];
  sections.push({ id: 'month', title: t('ai.briefing.whatHappenedIn', { monthName: monthName(month) }), empty: !digest?.prompts && !digest?.flagged, lines: [
    digest?.prompts ? t('ai.briefing.wentThroughDashisChecks', { s: s(digest.prompts, 'prompt') }) : t('ai.briefing.noPromptsWentThroughDashi'),
    ...(fired.length ? [t('ai.tpl.brief.fired', { list: fired.slice(0, 4).map((f) => `${f.title} (${f.n})`).join(', ') })] : []),
    ...(digest?.flagged ? [t('ai.tpl.brief.flagged', { times: s(digest.flagged, 'time'), open: digest.open })] : []),
  ] });

  const real = misses.filter((x) => x.harm === 'real').length;
  const nobody = misses.filter((x) => x.caught === 'nobody').length;
  sections.push({ id: 'misses', title: t('ai.briefing.nearMisses2'), empty: !misses.length, lines: misses.length ? [
    t('ai.auto.briefing.reportedCaughtByDashisChecks', { x: s(misses.length, 'near miss', 'near misses'), length: misses.filter((x) => x.caught === 'checks').length, length2: misses.filter((x) => x.caught === 'person').length, x2: nobody ? t('ai.auto.briefing.andThatNobodyCaughtIn', { nobody }) : t('ai.auto.briefing.andNoneSlippedThrough') }),
    real ? t('ai.briefing.didRealHarmTheBoard', { s: s(real, 'one', 'ones') }) : t('ai.briefing.noneDidRealHarm'),
    t('ai.briefing.ofLookedAtAndAnswered', { n: misses.filter((x) => x.status === 'done').length, n2: misses.length }),
  ] : [t('ai.briefing.noNearMissesWereReported')] });

  const cs = literacy?.courses ?? [];
  sections.push({ id: 'literacy', title: t('ai.briefing.aiLiteracy'), empty: !literacy?.there, lines: literacy?.there ? [
    t('ai.briefing.ofOnStaffHaveEarned', { earnedAny: literacy.earnedAny, s: s(people, 'person', 'people'), earnedPct }),
    ...cs.filter((c) => c.there).map((c) => t('ai.briefing.joinedEarnedTheBadge', { title: c.title, joined: c.joined, earned: c.earned })),
  ] : [t('ai.briefing.theAiLiteracyCoursesArent')] });

  sections.push({ id: 'health', title: t('ai.briefing.theFactsAiIsGrounded'), empty: !health, lines: health ? [
    t('ai.tpl.brief.health', { score: health.score, grade: health.grade === 'good' ? t('ai.main.inGoodShape') : health.grade === 'fair' ? t('ai.main.someWeedingToDo') : t('ai.main.needsAttention'), facts: s(health.entities, 'fact') }),
    ...((health.checks ?? []).find((c) => c.id === 'leak')?.findings.length ? [t('ai.briefing.ofHeldOrRestrictedKnowledge', { s: s(health.checks.find((c) => c.id === 'leak').findings.length, 'possible leak') })] : []),
  ] : [t('ai.briefing.graphHealthNeedsRhizomeSwitched')] });

  return { title: t('ai.briefing.aiAtBoardBriefing', { org }), month, headline, sections };
}
