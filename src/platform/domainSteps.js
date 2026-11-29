/**
 * The custom domain workflow as a checklist (the runbook: "Custom domain
 * workflow"). Each domain in a client record carries these steps. Steps
 * Dashi can see for itself tick themselves; the rest a person ticks, and
 * Dashi keeps who and when. Pure, so the server and the page agree.
 */

/** @typedef {{ id: string, label: string, who: string, auto?: boolean, optional?: boolean, help?: string }} DomainStep */

/** @type {DomainStep[]} */
export const DOMAIN_STEPS = [
  { id: 'intake', label: 'Intake written down', who: 'You, with the client', help: 'The domain, its registrar, who can change its DNS, what it serves today (site, email) and the go-live date. Never change its MX records.' },
  { id: 'ttl', label: 'TTL lowered to 300 seconds', who: 'Client', help: 'On the records that will change, 48 hours before the switch, so a rollback takes minutes.' },
  { id: 'added', label: 'Added to Dashi', who: 'Dashi', auto: true },
  { id: 'verified', label: 'Ownership proved (TXT record)', who: 'Dashi', auto: true, help: 'The _dashi TXT record can go in days ahead: it changes nothing for visitors.' },
  { id: 'active', label: 'Pointing at Dashi and live', who: 'Dashi', auto: true, help: 'The CNAME, or A and AAAA records for a bare domain. Dashi then asks for a certificate.' },
  { id: 'https', label: 'HTTPS confirmed', who: 'Dashi', auto: true, help: 'Press Check HTTPS: Dashi visits the domain and makes sure it reaches this platform with a valid certificate.' },
  { id: 'primary', label: 'Made the main address', who: 'Dashi', auto: true },
  { id: 'email', label: 'Email from their domain', who: 'Client', optional: true, help: 'Only if Dashi sends mail as them: the Postmark records, under Email above.' },
  { id: 'redirects', label: 'Old links redirect', who: 'You', optional: true, help: 'Only when a site moves to Dashi: its old addresses land on the new pages.' },
  { id: 'closed', label: 'Watched a week, TTL raised, closed out', who: 'You' },
];

const AUTO = {
  added: () => true,
  verified: (d) => d.status === 'verified' || d.status === 'active',
  active: (d) => d.status === 'active',
  https: (d) => d.status === 'active' && !!d.httpsAt,
  primary: (d) => d.status === 'active' && !!d.primary,
};

/** May a person tick this step by hand? */
export const manualStep = (id) => DOMAIN_STEPS.some((s) => s.id === id && !s.auto);

/**
 * The checklist for one domain: every step with done, when and by whom.
 * @param {{ status: string, primary?: boolean, httpsAt?: number | null, createdAt?: number | null }} d
 * @param {Record<string, { at: number, by?: string }>} ticks  the steps people ticked
 */
export function stepsFor(d, ticks = {}) {
  const steps = DOMAIN_STEPS.map((s) => {
    const t = ticks?.[s.id];
    const done = s.auto ? !!AUTO[s.id]?.(d) : !!t;
    return { ...s, done, at: s.auto ? (s.id === 'added' ? d.createdAt ?? null : s.id === 'https' ? d.httpsAt ?? null : null) : t?.at ?? null, by: s.auto ? null : t?.by ?? null };
  });
  const needed = steps.filter((s) => !s.optional);
  const next = steps.find((s) => !s.done && !s.optional) ?? null;
  return { steps, done: needed.filter((s) => s.done).length, of: needed.length, next: next?.id ?? null, finished: !next };
}

/** Read a stored ticks column safely. */
export function ticksOf(json) {
  try {
    const v = JSON.parse(json || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
