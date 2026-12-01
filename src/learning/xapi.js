/**
 * xAPI out and cmi5 in (alpha 0.8, stage 3). Pure: the server sends and receives, Teach and Learn read.
 *
 * Out: when Learn saves, each new line in a learner's log becomes an xAPI statement for the org's
 * own Learning Record Store (LRS), if it linked one (Organization plan and up). Learners are named
 * only by their staff id under the org's address, never by name or email.
 *
 *   newLogLines(before, after)                 → [{ staffId, cid, line }] lines in `after` that `before` lacked
 *   statementOf(c, staffId, line, base)        → an xAPI 1.0.3 statement (the same shape Learn downloads)
 *
 * In: a cmi5 block launches a course package hosted somewhere else (an "assignable unit"). Dashi
 * plays the LMS: it hands the package a launch link, a one-time token and a small LRS to report to,
 * and marks the block done when the package says the learner completed or passed it.
 *
 *   MOVE_ON                                    the cmi5 rules for "done"
 *   launchUrl(au, { endpoint, fetch, actor, registration, activityId })  → the address to open
 *   launchData({ moveOn, masteryScore, returnURL })  → the LMS.LaunchData state document
 *   cmi5Done(moveOn, verbs)                    → true when the verbs seen so far meet moveOn
 */
import { toStatement } from './records.js';
import { t } from '../i18n/index.js';

export const XAPI_VERSION = '1.0.3';
export const VERB = {
  launched: 'http://adlnet.gov/expapi/verbs/launched',
  initialized: 'http://adlnet.gov/expapi/verbs/initialized',
  completed: 'http://adlnet.gov/expapi/verbs/completed',
  passed: 'http://adlnet.gov/expapi/verbs/passed',
  failed: 'http://adlnet.gov/expapi/verbs/failed',
  terminated: 'http://adlnet.gov/expapi/verbs/terminated',
};
export const MOVE_ON = [
  { id: 'Completed', label: t('learn.xapi.whenTheyFinishIt') },
  { id: 'Passed', label: t('learn.xapi.whenTheyPassIt') },
  { id: 'CompletedAndPassed', label: t('learn.xapi.whenTheyFinishAndPass') },
  { id: 'CompletedOrPassed', label: t('learn.xapi.whenTheyFinishOrPass') },
  { id: 'NotApplicable', label: t('learn.xapi.asSoonAsTheyOpen') },
];

const lineKey = (l) => `${l.at}|${l.verb}|${l.object}`;
/** Log lines that are new in `after`, person by person, course by course. */
export function newLogLines(before, after) {
  const out = [];
  for (const [staffId, p] of Object.entries(after?.people ?? {})) {
    for (const [cid, e] of Object.entries(p?.enrolments ?? {})) {
      const had = new Set((before?.people?.[staffId]?.enrolments?.[cid]?.log ?? []).map(lineKey));
      for (const line of e?.log ?? []) if (line?.at && line?.verb && !had.has(lineKey(line))) out.push({ staffId, cid, line });
    }
  }
  return out;
}

/** One statement for the org's LRS. `base` is the org's own address. */
export function statementOf(c, staffId, line, base) {
  return { ...toStatement(c, staffId, line, `${String(base).replace(/\/+$/, '')}/xapi`), version: XAPI_VERSION };
}

/** The cmi5 launch link: the package's address with the five launch parameters. */
export function launchUrl(au, { endpoint, fetch, actor, registration, activityId }) {
  const u = new URL(au);
  u.searchParams.set('endpoint', endpoint);
  u.searchParams.set('fetch', fetch);
  u.searchParams.set('actor', JSON.stringify(actor));
  u.searchParams.set('registration', registration);
  u.searchParams.set('activityId', activityId);
  return u.toString();
}

/** The LMS.LaunchData document a package reads first. */
export function launchData({ moveOn = 'CompletedOrPassed', masteryScore = null, returnURL = null, registration, activityId, parent }) {
  return {
    contextTemplate: {
      contextActivities: { grouping: [{ id: parent }] },
      extensions: { 'https://w3id.org/xapi/cmi5/context/extensions/sessionid': registration },
    },
    launchMode: 'Normal',
    moveOn: MOVE_ON.some((m) => m.id === moveOn) ? moveOn : 'CompletedOrPassed',
    ...(masteryScore != null ? { masteryScore: Number(masteryScore) } : {}),
    ...(returnURL ? { returnURL } : {}),
    entitlementKey: { courseStructure: activityId },
  };
}

/** Do the verbs seen so far meet the block's moveOn? */
export function cmi5Done(moveOn, verbs) {
  const seen = new Set(verbs);
  const done = seen.has(VERB.completed);
  const passed = seen.has(VERB.passed);
  switch (moveOn) {
    case 'Completed': return done;
    case 'Passed': return passed;
    case 'CompletedAndPassed': return done && passed;
    case 'NotApplicable': return true;
    default: return done || passed;
  }
}
