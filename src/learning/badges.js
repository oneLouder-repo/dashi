/**
 * Open Badges 3.0 for Dashi courses (alpha 0.8, stage 2). Pure: the server signs, Learn and the
 * public check page read. A badge is an OpenBadgeCredential (a W3C Verifiable Credential) about one
 * Achievement (the course's credential), signed by the platform as a VC-JWT (RS256), the way the
 * Open Badges 3.0 spec describes it. One platform key signs for every org for now (d, 2026-11-30).
 *
 *   earnedOf(c, e)                          → true when every required block of a course is done
 *   badgeName(c)                            → what the badge is called
 *   achievementFor(c, { org, origin })      → an OB 3.0 Achievement
 *   credentialFor({ id, c, org, origin, issuer, recipientHash, salt, issuedOn })  → an unsigned OpenBadgeCredential
 *   jwtClaims(credential)                   → the JWT payload around it (iss, sub, jti, nbf, vc)
 *   decodeJwt(jwt)                          → { header, payload } (no check: the server checks)
 *   summaryOf(credential)                   → plain facts for a card: name, course, issuer, when, skills
 *
 * The person is named in the badge only by a salted hash of their email, so the public check page
 * says what was earned and who vouched for it, never who earned it, unless they share it themselves.
 */
import { progress } from './records.js';

export const OB_CONTEXT = ['https://www.w3.org/ns/credentials/v2', 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json'];
const strip = (s) => String(s ?? '').replace(/\/+$/, '');

/** Every required block done. A course with nothing required can't be earned. */
export function earnedOf(c, e) {
  if (!c || !e) return false;
  const p = progress(c, e);
  return p.of > 0 && p.done >= p.of;
}

export const badgeName = (c) => c?.credential?.name || c?.title || 'A Dashi course';

/** The Achievement: what the badge says someone did, with the skills it builds. */
export function achievementFor(c, { org = null, origin = '' } = {}) {
  return {
    id: `${strip(origin)}/api/badges/achievements/${encodeURIComponent(c.id)}`,
    type: ['Achievement'],
    achievementType: 'Competency',
    name: badgeName(c),
    description: c.summary || c.subtitle || `Finished “${c.title}”.`,
    criteria: { narrative: `Finish every required part of “${c.title}”${org ? `, a course from ${org}` : ''}.` },
    ...(c.competencies?.length ? { alignment: c.competencies.map((x) => ({ type: ['Alignment'], targetName: x.name, targetCode: x.id, ...(x.framework ? { targetFramework: x.framework } : {}) })) } : {}),
    ...(org ? { creator: { id: `${strip(origin)}/api/badges/issuer`, type: ['Profile'], name: org } } : {}),
  };
}

/** The issuer profile: the platform signs, on behalf of the org that made the course. */
export const issuerProfile = (origin, name = 'Dashi') => ({
  '@context': OB_CONTEXT, id: `${strip(origin)}/api/badges/issuer`, type: ['Profile'], name, url: strip(origin) || undefined,
});

/** An unsigned OpenBadgeCredential. `recipientHash` is 'sha256$<hex>' of the email plus `salt`. */
export function credentialFor({ id, c, org = null, origin = '', issuer = 'Dashi', recipientHash, salt, issuedOn = new Date().toISOString() }) {
  const at = String(issuedOn).replace(/\.\d+Z$/, 'Z');
  return {
    '@context': OB_CONTEXT,
    id: `${strip(origin)}/api/badges/${id}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name: badgeName(c),
    issuer: { id: `${strip(origin)}/api/badges/issuer`, type: ['Profile'], name: issuer, ...(origin ? { url: strip(origin) } : {}) },
    validFrom: at,
    credentialSubject: {
      type: ['AchievementSubject'],
      identifier: [{ type: ['IdentityObject'], identityHash: recipientHash, identityType: 'emailAddress', hashed: true, salt }],
      achievement: achievementFor(c, { org, origin }),
    },
  };
}

/** The VC-JWT payload (Open Badges 3.0, section 8.2): the credential rides in `vc`. */
export function jwtClaims(credential) {
  const nbf = Math.floor(Date.parse(credential.validFrom) / 1000);
  return { iss: credential.issuer.id, jti: credential.id, sub: credential.credentialSubject.identifier?.[0]?.identityHash ?? '', nbf, vc: credential };
}

const b64urlJson = (s) => {
  const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const pad = t + '='.repeat((4 - (t.length % 4)) % 4);
  const bin = atob(pad);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
};
/** Read a JWT's two JSON parts. Does not check the signature. */
export function decodeJwt(jwt) {
  const [h, p] = String(jwt ?? '').split('.');
  try { return { header: b64urlJson(h), payload: b64urlJson(p) }; } catch { return null; }
}

/** Plain facts for a badge card. */
export function summaryOf(credential) {
  const a = credential?.credentialSubject?.achievement ?? {};
  return {
    name: credential?.name ?? a.name ?? 'Badge',
    description: a.description ?? '',
    criteria: a.criteria?.narrative ?? '',
    from: a.creator?.name ?? '',
    issuer: credential?.issuer?.name ?? '',
    issuedOn: String(credential?.validFrom ?? '').slice(0, 10),
    skills: (a.alignment ?? []).map((x) => x.targetName),
  };
}
