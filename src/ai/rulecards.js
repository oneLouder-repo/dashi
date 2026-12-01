import { t } from '../i18n/index.js';
/**
 * Rule cards (AI governance, stage 2): no machine rule without a plain
 * sentence and an owner. Every rule that can stop or hold a prompt, Dashi's
 * own checks and the org's AI policy, becomes a card with who looks after
 * it and when it is next reviewed; people can say "this was wrong" about a
 * rule that stopped them, and the owner sees it. Pure: shared by the AI
 * page, the server's monthly digest and the tests.
 *
 * Kept in the AI plugin's document `ai`:
 *   settings.leads = [staffId]                    AI leads: sign off packs, own rules by default, get the digest
 *   cards[ruleId]  = { owner, reviewBy, sentence } what people set on a card (all optional)
 *   flags[id]      = { id, at, by, ruleId, title, note, prompt, status: 'open' | 'done', reply, doneBy, doneAt }
 *   nearMisses[id] = { id, at, by, what, ruleId | null, caught: 'checks' | 'person' | 'nobody', harm: 'none' | 'small' | 'real',
 *                      status: 'open' | 'done', reply, doneBy, doneAt }   (stage 7: something that nearly went wrong, or did)
 *
 * Rule ids: a policy rule's own id; a built-in check's id prefixed 'check:'.
 * A proxy finding names its rule: 'policy-<id>' for policy rules, the check id otherwise.
 */

/** Dashi's own checks that stop or hold a prompt (src/ai/literacy.js), as rules people can see and own. */
export const BUILT_IN = [
  { id: 'email', level: 'stop', title: t('ai.rulecards.emailAddresses'), sentence: 'Take email addresses out of every prompt, and log only the safer copy.' },
  { id: 'phone', level: 'stop', title: t('ai.rulecards.phoneNumbers'), sentence: 'Take phone numbers out of every prompt.' },
  { id: 'sin', level: 'stop', title: t('ai.rulecards.idNumbers'), sentence: 'Stop prompts with something like a SIN or another government ID number.' },
  { id: 'postal', level: 'stop', title: t('ai.rulecards.postalCodes'), sentence: 'Take postal codes out, since with other details they can point to a household.' },
  { id: 'birth', level: 'stop', title: t('ai.rulecards.datesOfBirth'), sentence: 'Stop prompts with a date of birth.' },
  { id: 'health', level: 'stop', title: t('ai.literacy.healthInformation'), sentence: 'Stop prompts with health details about a person until the policy says otherwise.' },
  { id: 'client', level: 'stop', title: t('ai.literacy.clientRecords'), sentence: 'Stop prompts with case notes or client files unless the policy and consent allow it.' },
  { id: 'community', level: 'stop', title: t('ai.literacy.communityHeldData'), sentence: 'Stop prompts with data held with or about Indigenous communities; their rules (OCAP, CARE) come first.' },
  { id: 'money', level: 'stop', title: t('ai.literacy.financialDetails'), sentence: 'Stop prompts with bank details, donor lists or salaries.' },
  { id: 'names', level: 'care', title: t('ai.rulecards.colleaguesNames'), sentence: 'Swap colleagues’ names for [person] before anything is sent or logged.' },
  { id: 'decision', level: 'care', title: t('ai.rulecards.decisionsAboutPeople'), sentence: 'Hold prompts that ask AI to choose, rank or screen people, so a person decides.' },
  { id: 'facts', level: 'care', title: t('ai.rulecards.factsAndFigures'), sentence: 'Remind people to check every figure and source AI gives back.' },
  { id: 'held', level: 'block', title: t('ai.rulecards.heldCommunityKnowledge'), sentence: 'Never send knowledge shared on its holders’ terms (Mobilize); only the holders can say yes.' },
];

export const REVIEW_MONTHS = 12;
const DAY = 864e5;

/** The rule a proxy finding came from. */
export const ruleOfFinding = (findingId) => (String(findingId).startsWith('policy-') ? String(findingId).slice(7) : `check:${findingId}`);

const levelOfLight = (light) => (String(light ?? '').startsWith('Red') ? 'block' : String(light ?? '').startsWith('Amber') ? 'stop' : 'go');
const addMonths = (iso, n) => { const d = new Date(iso); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const quote = (words) => words.slice(0, 4).map((w) => `“${w}”`).join(', ');

/** A policy rule in one plain sentence. */
export function sentenceOf(rule) {
  const use = String(rule?.useCase ?? 'this use').trim();
  const words = (Array.isArray(rule?.words) ? rule.words : String(rule?.words ?? '').split(',')).map((w) => String(w).trim()).filter(Boolean);
  const looks = words.length ? ` Dashi spots it by words like ${quote(words)}.` : ' No flag words yet, so Dashi can’t spot it in a prompt.';
  const lv = levelOfLight(rule?.light);
  if (lv === 'block') return `Don’t send prompts for ${use.charAt(0).toLowerCase()}${use.slice(1)}.${looks}`;
  if (lv === 'stop') return `Hold prompts for ${use.charAt(0).toLowerCase()}${use.slice(1)} until a person reviews them.${looks}`;
  return `${use} is fine to go ahead${rule?.safeguards ? `, with this care: ${String(rule.safeguards).trim().replace(/\.$/, '')}` : ''}.`;
}

/**
 * Every card, policy rules first (red, amber, then green), then Dashi's own checks.
 * @param {{ policy?: any, ai?: any, today?: string }} p
 */
export function cardsOf({ policy = null, ai = null, today = new Date().toISOString().slice(0, 10) } = {}) {
  const meta = ai?.cards ?? {};
  const leads = ai?.settings?.leads ?? [];
  const flags = Object.values(ai?.flags ?? {});
  const order = { block: 0, stop: 1, care: 2, go: 3 };
  const card = (base) => {
    const m = meta[base.ruleId] ?? {};
    const reviewBy = m.reviewBy || addMonths(base.since ?? today, REVIEW_MONTHS);
    const mine = flags.filter((f) => f.ruleId === base.ruleId);
    const misses = Object.values(ai?.nearMisses ?? {}).filter((x) => x.ruleId === base.ruleId);
    return {
      ...base,
      sentence: String(m.sentence || base.sentence),
      owner: m.owner || base.owner || leads[0] || null,
      reviewBy, due: reviewBy <= today, soon: reviewBy > today && (Date.parse(reviewBy) - Date.parse(today)) <= 30 * DAY,
      flags: mine.length, open: mine.filter((f) => f.status !== 'done').length,
      nearMisses: misses.length, missesOpen: misses.filter((x) => x.status !== 'done').length,
    };
  };
  const rules = Object.values(policy?.collections?.rules ?? {}).filter((r) => r && r.id).map((r) => card({
    ruleId: String(r.id), kind: 'policy', level: levelOfLight(r.light), title: String(r.useCase ?? 'A use rule'), sentence: sentenceOf(r),
    owner: r.owner || null, since: String(r.createdAt ?? today).slice(0, 10), pack: r.fromPack?.id ?? null,
  }));
  const checks = BUILT_IN.map((b) => card({ ruleId: `check:${b.id}`, kind: 'check', level: b.level, title: b.title, sentence: b.sentence, owner: null, since: ai?.settings?.cardsSince ?? today, pack: null }));
  return [...rules.sort((a, b) => order[a.level] - order[b.level] || a.title.localeCompare(b.title)), ...checks];
}

/** May this person sign off packs and look after rules: the org admin, or someone named an AI lead. */
export const mayLead = ({ isAdmin = false, staffId = null, ai = null } = {}) => !!isAdmin || (!!staffId && (ai?.settings?.leads ?? []).includes(staffId));

/** A "this was wrong" flag, ready to store. The prompt itself is kept only when the person chose to share it. */
export function newFlag({ id, at = new Date().toISOString(), by = null, findingId, title = '', note = '', prompt = null }) {
  return { id, at, by, ruleId: ruleOfFinding(findingId), title: String(title).slice(0, 200), note: String(note ?? '').trim().slice(0, 1000), prompt: prompt ? String(prompt).slice(0, 4000) : null, status: 'open', reply: '' };
}

export const CAUGHT = [{ id: 'checks', label: t('ai.rulecards.dashisChecksCaughtIt') }, { id: 'person', label: t('ai.rulecards.aPersonCaughtIt') }, { id: 'nobody', label: t('ai.rulecards.nobodyCaughtItInTime') }];
export const HARM = [{ id: 'none', label: t('ai.rulecards.noHarmDone') }, { id: 'small', label: t('ai.rulecards.aLittleHarm') }, { id: 'real', label: t('ai.rulecards.realHarm') }];

/**
 * A near miss, ready to store: something that nearly went wrong with AI (or did), told in the reporter's words.
 * It goes to the owner of the rule it names, or to the AI leads when it names none. No prompt text is kept.
 */
export function newNearMiss({ id, at = new Date().toISOString(), by = null, what = '', ruleId = null, caught = 'person', harm = 'none' }) {
  return {
    id, at, by, what: String(what ?? '').trim().slice(0, 2000), ruleId: ruleId || null,
    caught: CAUGHT.some((c) => c.id === caught) ? caught : 'person', harm: HARM.some((x) => x.id === harm) ? harm : 'none',
    status: 'open', reply: '',
  };
}

/**
 * The monthly digest for the AI leads: what fired, what people flagged, which reviews are due.
 * `requests` are the month's proxy requests ({ findings: [{ id }] }); only counts leave here, never prompt text.
 */
export function digestOf({ policy = null, ai = null, requests = [], month, today = new Date().toISOString().slice(0, 10) }) {
  const cards = cardsOf({ policy, ai, today });
  const byRule = new Map(cards.map((c) => [c.ruleId, c]));
  const fired = new Map();
  for (const r of requests) for (const f of r.findings ?? []) {
    const id = ruleOfFinding(f.id);
    if (!byRule.has(id)) continue;
    fired.set(id, (fired.get(id) ?? 0) + 1);
  }
  const flags = Object.values(ai?.flags ?? {}).filter((f) => String(f.at ?? '').startsWith(month));
  const misses = Object.values(ai?.nearMisses ?? {}).filter((x) => String(x.at ?? '').startsWith(month));
  return {
    month,
    prompts: requests.length,
    fired: [...fired].map(([ruleId, n]) => ({ ruleId, title: byRule.get(ruleId).title, n })).sort((a, b) => b.n - a.n),
    flagged: flags.length,
    open: Object.values(ai?.flags ?? {}).filter((f) => f.status !== 'done').length,
    due: cards.filter((c) => c.due || c.soon).map((c) => ({ ruleId: c.ruleId, title: c.title, reviewBy: c.reviewBy, due: c.due })),
    unowned: cards.filter((c) => c.kind === 'policy' && c.level !== 'go' && !c.owner).length,
    nearMisses: misses.length,
    missedByAll: misses.filter((x) => x.caught === 'nobody').length,
  };
}

/** The digest as lines for an email: plain words, counts only. */
export function digestLines(d, { org = 'your organisation' } = {}) {
  const lines = [`Here is how AI rules worked at ${org} in ${d.month}.`];
  lines.push(d.prompts ? `${d.prompts} prompt${d.prompts === 1 ? '' : 's'} went through Dashi.` : 'No prompts went through Dashi.');
  if (d.fired.length) lines.push(`Rules that stopped or held prompts: ${d.fired.slice(0, 6).map((f) => `${f.title} (${f.n})`).join(', ')}.`);
  if (d.flagged || d.open) lines.push(`People said a rule got it wrong ${d.flagged} time${d.flagged === 1 ? '' : 's'} this month; ${d.open} flag${d.open === 1 ? ' is' : 's are'} still open.`);
  if (d.due.length) lines.push(`Reviews due: ${d.due.slice(0, 6).map((c) => `${c.title} (${c.due ? 'overdue' : `by ${c.reviewBy}`})`).join(', ')}.`);
  if (d.nearMisses) lines.push(`${d.nearMisses} near miss${d.nearMisses === 1 ? ' was' : 'es were'} reported${d.missedByAll ? `, ${d.missedByAll} that nobody caught in time` : ''}.`);
  if (d.unowned) lines.push(`${d.unowned} policy rule${d.unowned === 1 ? ' has' : 's have'} no owner yet.`);
  return lines;
}

/** The month a digest covers when sent on `today`: the one before. */
export const lastMonth = (today) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
