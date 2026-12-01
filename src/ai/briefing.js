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

const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (ym) => `${MONTHS[Number(String(ym).slice(5, 7)) - 1] ?? ''} ${String(ym).slice(0, 4)}`.trim();

/**
 * @param {{ org?: string, register?: any, cards?: any[], digest?: any, nearMisses?: any[], literacy?: any, health?: any, month: string }} p
 */
export function briefingOf({ org = 'Our organisation', register = null, cards = [], digest = null, nearMisses = [], literacy = null, health = null, month }) {
  const tools = Object.values(register?.collections?.tools ?? {}).filter((tt) => tt && tt.name);
  const status = (st) => tools.filter((tt) => (tt.status || 'Trial') === st);
  const policy = cards.filter((c) => c.kind === 'policy');
  const byLevel = (lv) => policy.filter((c) => c.level === lv);
  const misses = nearMisses.filter((x) => String(x.at ?? '').startsWith(month));
  const people = literacy?.people ?? 0;
  const earnedPct = people ? Math.round((100 * (literacy?.earnedAny ?? 0)) / people) : 0;

  const headline = [
    { value: String(status('Approved').length), label: t('ai.briefing.aiToolsApproved') },
    { value: String(policy.length), label: t('ai.briefing.aiRules') },
    { value: String(digest?.prompts ?? 0), label: t('ai.briefing.promptsThisMonth') },
    { value: String(misses.length), label: t('ai.briefing.nearMisses') },
    { value: literacy?.there ? `${earnedPct}%` : '–', label: t('ai.briefing.ofStaffWithAnAi') },
    { value: health ? String(health.score) : '–', label: t('ai.briefing.graphHealth') },
  ];

  const sections = [];
  sections.push({ id: 'tools', title: t('ai.briefing.aiToolsInUse'), empty: !tools.length, lines: tools.length ? [
    `${s(status('Approved').length, 'tool')} approved, ${status('Trial').length} on trial, ${status('Not approved').length} not approved.`,
    ...tools.filter((tt) => tt.status !== 'Not approved').slice(0, 8).map((tt) => `${tt.name}${tt.vendor ? ` (${tt.vendor})` : ''}: ${tt.status || 'Trial'}; data goes to ${tt.dataHome || 'somewhere not yet recorded'}.`),
    ...(tools.some((tt) => !tt.dataHome || tt.dataHome === 'Not sure') ? ['For some tools we don’t yet know where the data goes. That is the first thing to find out.'] : []),
  ] : ['No tools are in the AI Use Register yet.'] });

  sections.push({ id: 'rules', title: t('ai.briefing.ourAiRules'), empty: !policy.length, lines: policy.length ? [
    `${s(byLevel('block').length, 'thing')} we don’t do, ${s(byLevel('stop').length, 'use')} that wait${byLevel('stop').length === 1 ? 's' : ''} for a person, ${s(byLevel('go').length, 'use')} that can go ahead with care.`,
    ...[...byLevel('block'), ...byLevel('stop')].slice(0, 6).map((c) => String(c.sentence).replace(/\s+(Dashi spots it|No flag words yet).*$/, '')),
    ...(policy.filter((c) => c.level !== 'go' && !c.owner).length ? [`${s(policy.filter((c) => c.level !== 'go' && !c.owner).length, 'rule')} that can stop a prompt ${policy.filter((c) => c.level !== 'go' && !c.owner).length === 1 ? 'has' : 'have'} nobody looking after ${policy.filter((c) => c.level !== 'go' && !c.owner).length === 1 ? 'it' : 'them'}.`] : []),
    ...(cards.filter((c) => c.due).length ? [`${s(cards.filter((c) => c.due).length, 'rule')} ${cards.filter((c) => c.due).length === 1 ? 'is' : 'are'} due for review.`] : []),
  ] : ['No AI rules yet. A sector profile or AI Policy Studio is the place to start.'] });

  const fired = digest?.fired ?? [];
  sections.push({ id: 'month', title: `What happened in ${monthName(month)}`, empty: !digest?.prompts && !digest?.flagged, lines: [
    digest?.prompts ? `${s(digest.prompts, 'prompt')} went through Dashi’s checks.` : 'No prompts went through Dashi this month.',
    ...(fired.length ? [`The rules that stopped or held prompts most: ${fired.slice(0, 4).map((f) => `${f.title} (${f.n})`).join(', ')}.`] : []),
    ...(digest?.flagged ? [`People said a rule got it wrong ${s(digest.flagged, 'time')}; ${digest.open} still open.`] : []),
  ] });

  const real = misses.filter((x) => x.harm === 'real').length;
  const nobody = misses.filter((x) => x.caught === 'nobody').length;
  sections.push({ id: 'misses', title: t('ai.briefing.nearMisses2'), empty: !misses.length, lines: misses.length ? [
    `${s(misses.length, 'near miss', 'near misses')} reported: ${misses.filter((x) => x.caught === 'checks').length} caught by Dashi’s checks, ${misses.filter((x) => x.caught === 'person').length} by a person${nobody ? `, and ${nobody} that nobody caught in time` : ', and none slipped through'}.`,
    real ? `${s(real, 'one', 'ones')} did real harm. The board may want to hear what changed.` : 'None did real harm.',
    `${misses.filter((x) => x.status === 'done').length} of ${misses.length} looked at and answered.`,
  ] : ['No near misses were reported this month. A quiet month is good, but so is a team that feels safe to report.'] });

  const cs = literacy?.courses ?? [];
  sections.push({ id: 'literacy', title: t('ai.briefing.aiLiteracy'), empty: !literacy?.there, lines: literacy?.there ? [
    `${literacy.earnedAny} of ${s(people, 'person', 'people')} on staff (${earnedPct}%) have earned at least one AI literacy badge.`,
    ...cs.filter((c) => c.there).map((c) => `${c.title}: ${c.joined} joined, ${c.earned} earned the badge.`),
  ] : ['The AI literacy courses aren’t in Teach yet.'] });

  sections.push({ id: 'health', title: t('ai.briefing.theFactsAiIsGrounded'), empty: !health, lines: health ? [
    `Graph health is ${health.score} out of 100 (${health.grade === 'good' ? 'in good shape' : health.grade === 'fair' ? 'some weeding to do' : 'needs attention'}), across ${s(health.entities, 'fact')}.`,
    ...((health.checks ?? []).find((c) => c.id === 'leak')?.findings.length ? [`${s(health.checks.find((c) => c.id === 'leak').findings.length, 'possible leak')} of held or restricted knowledge to look at first.`] : []),
  ] : ['Graph health needs Rhizome switched on.'] });

  return { title: `AI at ${org}: board briefing`, month, headline, sections };
}
