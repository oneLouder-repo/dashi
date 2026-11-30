/**
 * LTI 1.3 (alpha 0.8, stage 5). Pure: the server signs, checks and sends; Teach and the LTI page read.
 *
 * Dashi is the tool. An LMS (Moodle, Canvas, Brightspace, Blackboard: the "platform") is registered
 * once per org in Teach with its issuer, client id, deployment ids and three addresses. Then:
 *
 *   1. The LMS opens /lti/login on the org's address (OIDC third-party login). Dashi answers with a
 *      redirect to the LMS's auth address, carrying a one-time state and nonce.
 *   2. The LMS posts a signed id_token to /lti/launch. Dashi checks it against the LMS's own keys.
 *   3. A resource link opens one Dashi course in the LMS's frame; a deep-linking request lets the
 *      teacher pick which course, and Dashi signs the answer with its own key (/api/lti/jwks).
 *   4. When the learner marks parts done, Dashi sends the score back (Assignment and Grade Services).
 *
 * Learners are known only by the LMS's opaque `sub`: no name, no email.
 *
 *   CLAIM                                       the claim names
 *   checkLaunch(payload, { issuer, clientId, deploymentIds, nonce, nowSec })  → { ok, why, kind }
 *   courseOf(payload)                           → the cartridge id a resource link asks for
 *   deepLinkClaims({ ... })                     → the LtiDeepLinkingResponse payload, unsigned
 *   clientAssertion({ clientId, tokenUrl, nowSec, jti })   → the payload for the AGS token request
 *   requiredOf(snapshot)                        → the block ids that count for the grade
 *   scoreOf(snapshot, done, sub, at)            → the AGS score body
 *   scoresUrl(lineitem)                         → lineitem + /scores, query kept
 */
export const LTI_VERSION = '1.3.0';
const L = 'https://purl.imsglobal.org/spec/lti/claim/';
const DL = 'https://purl.imsglobal.org/spec/lti-dl/claim/';
export const CLAIM = {
  messageType: `${L}message_type`,
  version: `${L}version`,
  deploymentId: `${L}deployment_id`,
  targetLinkUri: `${L}target_link_uri`,
  resourceLink: `${L}resource_link`,
  roles: `${L}roles`,
  context: `${L}context`,
  custom: `${L}custom`,
  launchPresentation: `${L}launch_presentation`,
  dlSettings: `${DL}deep_linking_settings`,
  dlContentItems: `${DL}content_items`,
  dlData: `${DL}data`,
  dlMsg: `${DL}msg`,
  ags: 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint',
};
export const SCOPE_SCORE = 'https://purl.imsglobal.org/spec/lti-ags/scope/score';
export const KINDS = { LtiResourceLinkRequest: 'resource', LtiDeepLinkingRequest: 'deeplink' };
/** Five minutes of clock difference between Dashi and the LMS is allowed. */
const SKEW = 300;

/**
 * Check a launch's claims (the signature is checked first, on the server).
 * @param {any} p @param {{ issuer: string, clientId: string, deploymentIds?: string[], nonce: string, nowSec: number }} want
 */
export function checkLaunch(p, { issuer, clientId, deploymentIds = [], nonce, nowSec }) {
  const no = (why) => ({ ok: false, why, kind: null });
  if (!p || typeof p !== 'object') return no('The launch can’t be read');
  if (p.iss !== issuer) return no('The launch came from a different LMS than the one registered');
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes(clientId)) return no('The launch was meant for a different tool (client id)');
  if (aud.length > 1 && p.azp !== clientId) return no('The launch names several tools and not this one as the party it’s for');
  if (typeof p.exp !== 'number' || p.exp + SKEW < nowSec) return no('The launch has expired. Open it again from the LMS');
  if (typeof p.iat !== 'number' || p.iat - SKEW > nowSec) return no('The launch is dated in the future. Check the LMS server’s clock');
  if (!nonce || p.nonce !== nonce) return no('The launch doesn’t match the sign-in that started it');
  if (!p.sub) return no('The launch doesn’t say who the learner is');
  if (p[CLAIM.version] !== LTI_VERSION) return no('Only LTI 1.3 launches are accepted');
  const dep = p[CLAIM.deploymentId];
  if (!dep) return no('The launch has no deployment id');
  if (deploymentIds.length && !deploymentIds.includes(dep)) return no('This deployment of Dashi isn’t registered in Teach');
  const kind = KINDS[p[CLAIM.messageType]];
  if (!kind) return no('Dashi opens course links and deep-linking requests only');
  if (kind === 'resource' && !p[CLAIM.resourceLink]?.id) return no('The launch has no resource link');
  if (kind === 'deeplink' && !p[CLAIM.dlSettings]?.deep_link_return_url) return no('The deep-linking request has no return address');
  return { ok: true, why: '', kind };
}

/** Which course a resource link opens: its custom `cartridge`, else ?course= on the target link. */
export function courseOf(p) {
  const custom = p?.[CLAIM.custom]?.cartridge;
  if (custom) return String(custom);
  try { return new URL(String(p?.[CLAIM.targetLinkUri] ?? '')).searchParams.get('course') ?? ''; } catch { return ''; }
}

/** May this launch's learner see teacher things? (Instructors and admins, by LIS role.) */
export const isTeacherRole = (p) => (p?.[CLAIM.roles] ?? []).some((r) => /#(Instructor|Administrator|ContentDeveloper|TeachingAssistant)$/.test(String(r)));

/**
 * The deep-linking answer: one Dashi course as an LTI resource link, with a grade column if the LMS takes them.
 * @param {{ clientId: string, issuer: string, deploymentId: string, nowSec: number, nonce: string, launchUrl: string,
 *   course: { id: string, title: string, summary?: string, required: number }, data?: string|null, lineItem?: boolean }} o
 */
export function deepLinkClaims({ clientId, issuer, deploymentId, nowSec, nonce, launchUrl, course, data = null, lineItem = true }) {
  const item = {
    type: 'ltiResourceLink', title: course.title, text: course.summary ?? '', url: launchUrl,
    custom: { cartridge: course.id },
    ...(lineItem && course.required ? { lineItem: { scoreMaximum: course.required, label: course.title, resourceId: course.id } } : {}),
  };
  return {
    iss: clientId, aud: issuer, iat: nowSec, exp: nowSec + 600, nonce,
    [CLAIM.messageType]: 'LtiDeepLinkingResponse', [CLAIM.version]: LTI_VERSION, [CLAIM.deploymentId]: deploymentId,
    [CLAIM.dlContentItems]: [item],
    [CLAIM.dlMsg]: `Added “${course.title}” from Dashi`,
    ...(data ? { [CLAIM.dlData]: data } : {}),
  };
}

/** The signed request for an AGS access token (client_credentials with a JWT, RFC 7523). */
export const clientAssertion = ({ clientId, tokenUrl, nowSec, jti }) => ({ iss: clientId, sub: clientId, aud: tokenUrl, iat: nowSec, exp: nowSec + 300, jti });

/** The parts that count for the grade: the required ones, or every part if none is required. */
export function requiredOf(snapshot) {
  const blocks = snapshot?.blocks ?? [];
  const req = blocks.filter((b) => b.required);
  return (req.length ? req : blocks).map((b) => b.id);
}

/** The score Dashi sends back: one point per part that counts. */
export function scoreOf(snapshot, done, sub, at) {
  const need = requiredOf(snapshot);
  const have = new Set(done ?? []);
  const n = need.filter((id) => have.has(id)).length;
  const all = need.length > 0 && n === need.length;
  return {
    userId: sub, scoreGiven: n, scoreMaximum: Math.max(1, need.length), timestamp: at,
    activityProgress: all ? 'Completed' : n ? 'InProgress' : 'Initialized',
    gradingProgress: all ? 'FullyGraded' : 'Pending',
  };
}

/** The scores address for a line item: /scores goes on the path, before any query. */
export function scoresUrl(lineitem) {
  const u = new URL(lineitem);
  u.pathname = `${u.pathname.replace(/\/+$/, '')}/scores`;
  return u.toString();
}
