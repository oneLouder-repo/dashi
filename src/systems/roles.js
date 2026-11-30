/**
 * Roles an actor plays in the ecosystem (alpha 0.9, stage 3), shown as
 * Dashi chips hanging under its card, and power and interest, for the
 * Power and interest view. Stored on the actor: `roles: ['funder', …]`,
 * `power` and `interest` (0 to 1, or missing until someone places it).
 */
export const ROLES = [
  { id: 'convener', label: 'Convener', color: '#7c3aed', hint: 'Brings people together and holds the space' },
  { id: 'funder', label: 'Funder', color: '#0f8a5f', hint: 'Moves money or other resources' },
  { id: 'connector', label: 'Connector', color: '#1f6fd6', hint: 'Links people and groups who wouldn’t otherwise meet' },
  { id: 'gatekeeper', label: 'Gatekeeper', color: '#c2410c', hint: 'Controls access: to people, decisions, data or money' },
];
export const ROLE_BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r]));

/** The four quadrants, power going up and interest going right. */
export const QUADRANTS = [
  { id: 'satisfy', label: 'Keep satisfied', hint: 'High power, less interest', power: 1, interest: 0 },
  { id: 'manage', label: 'Manage closely', hint: 'High power, high interest', power: 1, interest: 1 },
  { id: 'monitor', label: 'Monitor', hint: 'Less power, less interest', power: 0, interest: 0 },
  { id: 'inform', label: 'Keep informed', hint: 'Less power, high interest', power: 0, interest: 1 },
];
export const quadrantOf = ({ power, interest }) => QUADRANTS.find((q) => q.power === (power >= 0.5 ? 1 : 0) && q.interest === (interest >= 0.5 ? 1 : 0));

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * A first guess from an actor's roles, for actors not yet placed: funders
 * and gatekeepers hold power, conveners and connectors tend to care. Null
 * when its roles say nothing.
 */
export function suggestFromRoles(roles = []) {
  if (!roles.length) return null;
  const has = (id) => roles.includes(id);
  const power = has('funder') || has('gatekeeper') ? 0.78 : 0.35;
  const interest = has('convener') || has('connector') ? 0.75 : 0.4;
  return { power, interest };
}

export const placed = (a) => Number.isFinite(a.power) && Number.isFinite(a.interest);
export const toPlace = (power, interest) => ({ power: Math.round(clamp01(power) * 100) / 100, interest: Math.round(clamp01(interest) * 100) / 100 });
