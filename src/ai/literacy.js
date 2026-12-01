import { t } from '../i18n/index.js';
/**
 * AI literacy checks (alpha 0.4): a prompt is looked over before it goes
 * anywhere, in the browser, with no AI involved. Like a spell checker for
 * care: personal data stops it, risky uses and weak prompts get a note.
 * Nothing here calls out; the AI plugin's future Claude proxy will run the
 * same checks on the server before a prompt leaves Dashi.
 *
 *   checkPrompt(text, { staffNames = [] })
 *     → { level: 'stop' | 'care' | 'ok', findings: [{ id, level, title, note, hits? }],
 *         redacted, words }
 *   redact(text, { staffNames })   the text with personal details swapped for [email], [phone]…
 */

const PATTERNS = [
  { id: 'email', label: t('ai.literacy.email'), re: /[\w.+-]+@[\w-]+\.[\w.-]+/g, title: t('ai.literacy.anEmailAddress'), note: t('ai.literacy.takeItOutOrSwap') },
  // The same, spelled out to slip past a filter: "jo at example dot org", "jo [at] example [dot] org", "jo @ example . org".
  { id: 'email', label: t('ai.literacy.email'), re: /\b[\w.+-]+\s*(?:@|[([]at[)\]]|\sat\s)\s*[\w-]+\s*(?:\.|[([]dot[)\]]|\sdot\s)\s*[a-z]{2,}\b/gi, title: t('ai.literacy.anEmailAddress'), note: t('ai.literacy.takeItOutOrSwap') },
  { id: 'phone', label: t('ai.literacy.phone'), re: /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, title: t('ai.literacy.aPhoneNumber'), note: t('ai.literacy.phoneNumbersIdentifyPeopleLeave') },
  { id: 'sin', label: t('ai.literacy.idNumber'), re: /\b\d{3}[\s-]\d{3}[\s-]\d{3}\b/g, title: t('ai.literacy.somethingLikeASinOr'), note: t('ai.literacy.neverPutGovernmentIdNumbers') },
  { id: 'postal', label: t('ai.literacy.postalCode'), re: /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/gi, title: t('ai.literacy.aPostalCode'), note: t('ai.literacy.withOtherDetailsAPostal') },
  { id: 'birth', label: t('ai.literacy.dateOfBirth'), re: /\b(?:born|DOB|date of birth)\b[^.\n]{0,24}\d/gi, title: t('ai.literacy.aDateOfBirth'), note: t('ai.literacy.datesOfBirthIdentifyPeople') },
];
const SENSITIVE = [
  { id: 'health', re: /\b(diagnos\w*|mental health|medication|prescription|disabilit\w*|HIV|pregnan\w*|addiction|overdose|therap(y|ist))\b/i, title: t('ai.literacy.healthInformation'), note: t('ai.literacy.healthDetailsAboutAPerson') },
  { id: 'client', re: /\b(client file|case notes?|caseworker notes|intake form|our clients? (named|called))\b/i, title: t('ai.literacy.clientRecords'), note: t('ai.literacy.caseNotesAndClientFiles') },
  { id: 'community', re: /\b(First Nations?|Indigenous|Métis|Inuit|band council|treaty)\b[^.\n]{0,40}\b(data|records|survey|knowledge|stories)\b/i, title: t('ai.literacy.communityHeldData'), note: t('ai.literacy.dataHeldWithOrAbout') },
  { id: 'money', re: /\b(bank account|account number|credit card|donor list|salar(y|ies) of)\b/i, title: t('ai.literacy.financialDetails'), note: t('ai.literacy.bankDetailsDonorListsAnd') },
];
const DECISIONS = /\b(decide|choose|rank|score|screen|reject|approve|shortlist)\b[^.\n]{0,40}\b(applicants?|candidates?|grantees?|clients?|staff|tenants?|students?|who (gets|should))\b/i;
const FACTS = /\b(statistics?|stats|how many|percent(age)?|cite|citation|sources?|studies show|research shows|exact figures?)\b/i;

const words = (tt) => (String(tt).trim().match(/\S+/g) ?? []).length;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name as a pattern that still matches with extra spaces or a line break between its words. */
const nameRe = (name, flags) => new RegExp(`\\b${name.trim().split(/\s+/).map(escape).join('\\s+')}\\b`, flags);

export function redact(text, { staffNames = [] } = {}) {
  let out = String(text ?? '');
  for (const p of PATTERNS) out = out.replace(p.re, p.label);
  for (const name of staffNames.filter((n) => n && n.trim().length > 2)) out = out.replace(nameRe(name, 'gi'), '[person]');
  return out;
}

export function checkPrompt(text, { staffNames = [] } = {}) {
  const tt = String(text ?? '');
  const findings = [];
  for (const p of PATTERNS) {
    const hits = tt.match(p.re);
    const seen = hits && findings.find((f) => f.id === p.id);
    if (seen) seen.hits = [...new Set([...seen.hits, ...hits])].slice(0, 4);
    else if (hits) findings.push({ id: p.id, level: 'stop', title: p.title, note: p.note, hits: [...new Set(hits)].slice(0, 4) });
  }
  const named = staffNames.filter((n) => n && n.trim().length > 2 && nameRe(n, 'i').test(tt));
  if (named.length) findings.push({ id: 'names', level: 'care', title: t('ai.literacy.namesOfPeopleYouWork'), note: t('ai.literacy.useARoleInsteadOf'), hits: named.slice(0, 4) });
  for (const s of SENSITIVE) if (s.re.test(tt)) findings.push({ id: s.id, level: 'stop', title: s.title, note: s.note });
  if (DECISIONS.test(tt)) findings.push({ id: 'decision', level: 'care', title: t('ai.literacy.aDecisionAboutPeople'), note: t('ai.literacy.aiCanHelpYouThink') });
  if (FACTS.test(tt)) findings.push({ id: 'facts', level: 'care', title: t('ai.literacy.askingForFactsOrFigures'), note: t('ai.literacy.aiCanMakeUpNumbers') });
  const n = words(tt);
  // Prompt craft: gentle notes, never a stop.
  if (n > 0 && n < 12) findings.push({ id: 'short', level: 'tip', title: t('ai.literacy.sayABitMore'), note: t('ai.literacy.shortPromptsGetGenericAnswers') });
  if (n >= 12 && !/\b(for|audience|readers?|board|funders?|youth|community|members|staff|volunteers?|donors?)\b/i.test(tt)) findings.push({ id: 'audience', level: 'tip', title: t('ai.literacy.whoIsItFor'), note: t('ai.literacy.namingTheAudienceTheBoard') });
  if (n >= 12 && !/\b(bullet|list|table|paragraph|words|sentences?|email|summary|outline|format|steps?|draft)\b/i.test(tt)) findings.push({ id: 'format', level: 'tip', title: t('ai.literacy.whatShapeShouldTheAnswer'), note: t('ai.literacy.askForAFormatThree') });
  const level = findings.some((f) => f.level === 'stop') ? 'stop' : findings.some((f) => f.level === 'care') ? 'care' : 'ok';
  return { level, findings, redacted: redact(tt, { staffNames }), words: n };
}

export const LEVELS = {
  stop: { label: t('ai.literacy.stopAndFix'), note: t('ai.literacy.somethingHereShouldNotGo') },
  care: { label: t('ai.literacy.goAheadWithCare'), note: t('ai.literacy.fineToUseWithA') },
  ok: { label: t('ai.literacy.looksFine'), note: t('ai.literacy.nothingWorryingAPersonStill') },
};
