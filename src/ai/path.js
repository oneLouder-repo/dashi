/**
 * The AI literacy path (AI governance, stage 7): a short self-check by role
 * leads to the courses that fill the gaps. The courses are Teach cartridges,
 * each ending in a credential whose description is shaped as an Open Badges
 * 3.0 Achievement (signing and issuing come later). Pure: the AI page, Teach
 * and the tests share it.
 *
 *   ROLES, COMPETENCIES, SELF_CHECK, COURSES
 *   pathFor(role, answers)                    → { needed, gaps, strong, courses, ready }
 *   aiLiteracyCartridges(by, { rules })       → [cartridge] (four, the last built from the org's own rules)
 *   achievementOf(cartridge, { issuer })      → an Open Badges 3.0 Achievement object
 *   withAiLiteracy(teach, org, { rules, by }) → teach with the courses added and offered to everyone, once
 *   literacyOf(teach, learn, org)             → { people, there, joined, earnedAny, courses: [{ id, title, there, joined, earned }] }
 *
 * Answers are { [statementId]: 'yes' | 'some' | 'no' }; an unanswered statement counts as a gap.
 */
import { publish } from '../learning/cartridge.js';
import { build } from '../learning/seed.js';
import { progress } from '../learning/records.js';
import { addOffer } from '../learning/distribution.js';
import { sentenceOf } from './rulecards.js';

export const LITERACY_PACK = 'ai-literacy-1';
const FW = 'Dashi AI literacy (Example)';

export const COMPETENCIES = [
  { id: 'cmp_ai_ask', name: 'Asking well' },
  { id: 'cmp_ai_data', name: 'Keeping people’s data out' },
  { id: 'cmp_ai_check', name: 'Checking what comes back' },
  { id: 'cmp_ai_rules', name: 'Knowing our AI rules' },
  { id: 'cmp_ai_people', name: 'People decide' },
  { id: 'cmp_ai_say', name: 'Saying when AI helped' },
  { id: 'cmp_ai_bias', name: 'Spotting bias and gaps' },
  { id: 'cmp_ai_community', name: 'Community and held knowledge' },
];
const nameOf = (cid) => COMPETENCIES.find((c) => c.id === cid)?.name ?? cid;

export const ROLES = [
  { id: 'staff', label: 'Staff or volunteer', needs: ['cmp_ai_ask', 'cmp_ai_data', 'cmp_ai_check', 'cmp_ai_rules', 'cmp_ai_say'] },
  { id: 'lead', label: 'Team lead or manager', needs: ['cmp_ai_ask', 'cmp_ai_data', 'cmp_ai_check', 'cmp_ai_rules', 'cmp_ai_say', 'cmp_ai_people', 'cmp_ai_bias'] },
  { id: 'board', label: 'Board member', needs: ['cmp_ai_rules', 'cmp_ai_people', 'cmp_ai_bias', 'cmp_ai_say', 'cmp_ai_community'] },
  { id: 'ai-lead', label: 'AI lead', needs: COMPETENCIES.map((c) => c.id) },
];

export const SELF_CHECK = [
  { id: 'ask', cmp: 'cmp_ai_ask', text: 'I can write a prompt that says who it’s for, what I need and what to leave out.' },
  { id: 'data', cmp: 'cmp_ai_data', text: 'I know which details never go into an AI tool, and how to take them out.' },
  { id: 'check', cmp: 'cmp_ai_check', text: 'I check every figure, name and source an AI answer gives me before I use it.' },
  { id: 'rules', cmp: 'cmp_ai_rules', text: 'I know our AI rules: what’s fine, what needs a person to look, and what we don’t do.' },
  { id: 'people', cmp: 'cmp_ai_people', text: 'I know which decisions a person must make, and I don’t let AI rank or screen people.' },
  { id: 'say', cmp: 'cmp_ai_say', text: 'I say when AI helped with something I share, in a way people understand.' },
  { id: 'bias', cmp: 'cmp_ai_bias', text: 'I can spot when an answer leaves people out or leans one way, and I know what to do.' },
  { id: 'community', cmp: 'cmp_ai_community', text: 'I know that knowledge held with communities follows their rules, and only the holders can say yes.' },
];
export const ANSWERS = [{ id: 'yes', label: 'Yes' }, { id: 'some', label: 'Partly' }, { id: 'no', label: 'Not yet' }];

export const COURSES = [
  { id: 'crt_ai1', title: 'AI Literacy 1: Asking well', competencies: ['cmp_ai_ask', 'cmp_ai_say'] },
  { id: 'crt_ai2', title: 'AI Literacy 2: Keeping people safe', competencies: ['cmp_ai_data', 'cmp_ai_people', 'cmp_ai_community'] },
  { id: 'crt_ai3', title: 'AI Literacy 3: Checking what comes back', competencies: ['cmp_ai_check', 'cmp_ai_bias'] },
  { id: 'crt_ai_rules', title: 'Our AI rules', competencies: ['cmp_ai_rules'] },
];

/** The gaps a self-check shows for a role, and the courses that fill them, in order. */
export function pathFor(roleId, answers = {}) {
  const role = ROLES.find((r) => r.id === roleId) ?? ROLES[0];
  const said = (cmp) => SELF_CHECK.filter((s) => s.cmp === cmp).map((s) => answers[s.id] ?? 'no');
  const gaps = role.needs.filter((cmp) => said(cmp).some((a) => a !== 'yes'));
  const strong = role.needs.filter((cmp) => !gaps.includes(cmp));
  const courses = COURSES.filter((c) => c.competencies.some((cmp) => gaps.includes(cmp))).map((c) => ({ ...c, fills: c.competencies.filter((cmp) => gaps.includes(cmp)).map(nameOf) }));
  return { role, needed: role.needs.map(nameOf), gaps: gaps.map(nameOf), strong: strong.map(nameOf), courses, ready: !gaps.length };
}

/** A credential's description, shaped as an Open Badges 3.0 Achievement (unsigned: issuing comes later). */
export function achievementOf(c, { issuer = null } = {}) {
  return {
    '@context': ['https://www.w3.org/ns/credentials/v2', 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json'],
    id: `urn:dashi:achievement:${c.id}`,
    type: ['Achievement'],
    achievementType: 'Competency',
    name: c.credential?.name || c.title,
    description: c.summary ?? '',
    criteria: { narrative: `Finish every required part of “${c.title}”: the lessons, the self-checks and the one thing to make.` },
    alignment: (c.competencies ?? []).map((cmp) => ({ type: ['Alignment'], targetName: cmp.name, targetCode: cmp.id, targetFramework: cmp.framework ?? FW })),
    ...(issuer ? { creator: { type: ['Profile'], name: issuer } } : {}),
  };
}

const SELF = [['content', 'Learning content'], ['assess', 'Practice'], ['support', 'Reflection and care']];
function course(by, { id, title, subtitle, summary, weeks = 1 }, blocks, { issuer = null } = {}) {
  const spec = COURSES.find((x) => x.id === id);
  const c = build(
    { id, title, subtitle, summary, kind: 'self', pacing: 'self', by, series: 'AI literacy',
      span: { pre: 0, length: weeks * 7, post: 7 }, run: { start: '2026-12-01', tz: 'America/Halifax' }, hoursPerWeek: 1,
      competencies: (spec?.competencies ?? []).map((cmp) => ({ id: cmp, name: nameOf(cmp), framework: FW, level: 'foundation' })),
      credential: { name: title, rule: 'required-done' }, cover: { tone: '#7a4fb0' } },
    SELF, blocks,
  );
  c.credential = { ...c.credential, badge: achievementOf(c, { issuer }) };
  return publish(c, by);
}

const LEVEL_ANSWER = { block: 2, stop: 1, go: 0 };
const lightOf = (r) => (String(r?.light ?? '').startsWith('Red') ? 'block' : String(r?.light ?? '').startsWith('Amber') ? 'stop' : 'go');

/**
 * The four AI literacy courses. The last is built from the org's own rules (policy `rules` records):
 * a lesson with each rule in a plain sentence, and a quiz from up to four of them.
 * @param {string | null} by @param {{ rules?: any[], issuer?: string | null }} [opts]
 */
export function aiLiteracyCartridges(by, { rules = [], issuer = null } = {}) {
  const b = (cid, k) => `blk_${cid}_${k}`;
  const mine = rules.filter((r) => r && r.useCase).sort((x, y) => LEVEL_ANSWER[lightOf(y)] - LEVEL_ANSWER[lightOf(x)]);
  const quiz = mine.slice(0, 4).map((r) => ({ q: `Someone wants AI for: ${String(r.useCase).trim()}. What happens?`, options: ['Go ahead, with care', 'It waits for a person to look', 'We don’t send it'], answer: LEVEL_ANSWER[lightOf(r)] }));
  const o = { issuer };
  return [
    course(by, { id: 'crt_ai1', title: 'AI Literacy 1: Asking well', subtitle: 'Prompts that say who, what and what to leave out', summary: 'A short course on asking AI for help well: saying who it’s for and what you need, giving it your own facts, and saying when AI helped.' }, [
      ['content', 'lesson', 0, 'Who, what and what to leave out', { id: b('ai1', 'who'), body: 'A good prompt says **who it’s for**, **what you need** (and how long), and **what to leave out**. Give it your own facts to work from, not a blank page.', competencies: ['cmp_ai_ask'] }],
      ['assess', 'quiz', 1, 'Check yourself: which prompt is better?', { id: b('ai1', 'quiz'), settings: { questions: [
        { q: 'Which prompt will get a better answer?', options: ['Write about our program.', 'Write three sentences for parents about our after-school program, in plain language, from the facts below.'], answer: 1 },
        { q: 'You used AI to draft a funder update. What do you do?', options: ['Say nothing', 'Say that AI helped draft it and a person checked it'], answer: 1 },
      ] } }],
      ['assess', 'assignment', 2, 'Rewrite one prompt you use', { id: b('ai1', 'make'), length: 3, body: 'Take a prompt you’ve used and rewrite it with who, what and what to leave out. Try it in Check a prompt, then keep the better one in Prompt Commons.', settings: { handIn: 'doc', formats: ['doc'] }, competencies: ['cmp_ai_ask', 'cmp_ai_say'] }],
      ['support', 'reflection', 5, 'What will you ask differently?', { id: b('ai1', 'reflect') }],
    ], o),
    course(by, { id: 'crt_ai2', title: 'AI Literacy 2: Keeping people safe', subtitle: 'Personal details, decisions about people, and held knowledge', summary: 'What never goes into an AI tool, which decisions stay with people, and why knowledge held with communities follows their rules.' }, [
      ['content', 'lesson', 0, 'What never goes in', { id: b('ai2', 'data'), body: 'Names, emails, phone numbers, ID numbers, health details and case notes stay out. Swap a person for a role (“a parent”, “the client”). Dashi’s checks catch many of these, but not all.', competencies: ['cmp_ai_data'] }],
      ['content', 'lesson', 1, 'People decide', { id: b('ai2', 'people'), body: 'AI can sort ideas, but it doesn’t choose, rank or screen people: grants, jobs, places, services. A person decides, and can say why.', competencies: ['cmp_ai_people'] }],
      ['content', 'reading', 2, 'Knowledge held with communities', { id: b('ai2', 'held'), body: 'Some knowledge is shared on its holders’ terms (OCAP® and the CARE principles for First Nations, Inuit and Métis data). It doesn’t go into AI tools unless the holders say yes.', competencies: ['cmp_ai_community'] }],
      ['assess', 'quiz', 3, 'Check yourself: can this go in?', { id: b('ai2', 'quiz'), settings: { questions: [
        { q: 'A case note with a client’s first name and diagnosis', options: ['Fine to paste in', 'Take it out, or don’t use AI for this'], answer: 1 },
        { q: 'Ask AI to rank this year’s grant applicants', options: ['Fine, it saves time', 'No: AI can summarise, a person decides'], answer: 1 },
      ] } }],
      ['support', 'reflection', 5, 'Where could a slip happen in your work?', { id: b('ai2', 'reflect') }],
    ], o),
    course(by, { id: 'crt_ai3', title: 'AI Literacy 3: Checking what comes back', subtitle: 'Figures, sources, and who is left out', summary: 'AI answers sound sure even when they’re wrong. How to check figures and sources, and how to notice when an answer leaves people out.' }, [
      ['content', 'lesson', 0, 'Sure-sounding isn’t the same as right', { id: b('ai3', 'check'), body: 'Check every figure, name, date and source against something you trust. If you can’t find it, take it out.', competencies: ['cmp_ai_check'] }],
      ['content', 'lesson', 1, 'Who is missing?', { id: b('ai3', 'bias'), body: 'Read the answer as the people it’s about. Who is described, who isn’t, and whose words are used? Ask for what’s missing, or write it yourself.', competencies: ['cmp_ai_bias'] }],
      ['assess', 'quiz', 2, 'Check yourself: what do you do?', { id: b('ai3', 'quiz'), settings: { questions: [
        { q: 'The answer cites a study you can’t find', options: ['Keep it, it sounds right', 'Take it out until you find the study'], answer: 1 },
      ] } }],
      ['support', 'reflection', 4, 'What will you check from now on?', { id: b('ai3', 'reflect') }],
    ], o),
    course(by, { id: 'crt_ai_rules', title: 'Our AI rules', subtitle: 'What’s fine here, what waits for a person, and what we don’t do', summary: 'Your organisation’s own AI rules, each in one plain sentence, and a short check to make them stick.' }, [
      ['content', 'lesson', 0, 'Our rules, in plain words', { id: b('rules', 'list'), body: mine.length ? mine.map((r) => `- ${sentenceOf(r)}`).join('\n') : 'Your AI rules will appear here once they are written in AI Policy Studio, or a profile is installed.', competencies: ['cmp_ai_rules'] }],
      ...(quiz.length ? [['assess', 'quiz', 1, 'Check yourself: what happens?', { id: b('rules', 'quiz'), settings: { questions: quiz }, competencies: ['cmp_ai_rules'] }]] : []),
      ['support', 'reflection', 2, 'Is there a rule we’re missing?', { id: b('rules', 'reflect'), body: 'If a rule got in your way or let something slip, say so on the rule card, or report a near miss.' }],
    ], o),
  ];
}

/** Teach with the AI literacy courses added and offered to everyone, once (refreshes "Our AI rules" when asked again). */
export function withAiLiteracy(teach, org, { rules = [], by = null, at = new Date().toISOString() } = {}) {
  let x = { ...teach, cartridges: { ...(teach.cartridges ?? {}) }, offers: { ...(teach.offers ?? {}) }, packs: [...new Set([...(teach.packs ?? []), LITERACY_PACK])] };
  for (const c of aiLiteracyCartridges(by, { rules, issuer: org?.name ?? null })) {
    if (!x.cartridges[c.id] || c.id === 'crt_ai_rules') x.cartridges[c.id] = c;
    if (!x.offers[`off_${c.id}_everyone`]) x = addOffer(x, { id: `off_${c.id}_everyone`, cid: c.id, to: { kind: 'everyone' }, mode: 'offered', note: 'Part of the AI literacy path.', by, at });
  }
  return x;
}

/** How far the organisation has got: who joined each course, and who earned its credential. */
export function literacyOf(teach, learn, org) {
  const staff = Object.values(org?.staff ?? {}).filter((s) => !['guest', 'viewer'].includes(s.roleId));
  const courses = COURSES.map((spec) => {
    const c = teach?.cartridges?.[spec.id];
    if (!c) return { id: spec.id, title: spec.title, there: false, joined: 0, earned: 0 };
    let joined = 0; let earned = 0;
    for (const s of staff) {
      const e = learn?.people?.[s.id]?.enrolments?.[spec.id];
      if (!e) continue;
      joined += 1;
      if (progress(c, e).pct === 100) earned += 1;
    }
    return { id: spec.id, title: c.title, there: true, joined, earned };
  });
  const earnedAny = staff.filter((s) => COURSES.some((spec) => teach?.cartridges?.[spec.id] && progress(teach.cartridges[spec.id], learn?.people?.[s.id]?.enrolments?.[spec.id]).pct === 100 && learn?.people?.[s.id]?.enrolments?.[spec.id])).length;
  return { people: staff.length, there: courses.some((c) => c.there), joined: courses.reduce((n, c) => n + c.joined, 0), earnedAny, courses };
}
