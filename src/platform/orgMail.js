/**
 * Email for custom clients (alpha 0.6): the pure parts. Each organisation can
 * have its own sender name and reply-to address, and, once the platform admin
 * has verified it with the email service, its own sending domain.
 *
 *   settings { fromName, replyTo, mode: 'dashi' | 'own', domain, local, status: 'none' | 'pending' | 'verified',
 *              records: [{ type, name, value, why?, ok? }], checkedAt, note }
 *
 * Until the domain is verified, mail goes from Dashi's own address as
 * "Riverbend Club via Dashi", so it is never sent from an address the email
 * service would refuse or that spam filters would flag.
 */

const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const LOCAL = /^[a-z0-9][a-z0-9._+-]{0,40}$/i;

/** A display name that can't break the From header. */
export const safeName = (s) => String(s ?? '').replace(/[\r\n"<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** "Dashi <hello@dashiapp.ca>" → { name: 'Dashi', address: 'hello@dashiapp.ca' }. */
export function parseFrom(from) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(String(from ?? ''));
  return m ? { name: m[1].trim(), address: m[2].trim() } : { name: '', address: String(from ?? '').trim() };
}

/** Only the fields we keep, checked. */
export function cleanMail(s = {}) {
  const domain = String(s?.domain ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  const replyTo = String(s?.replyTo ?? '').trim();
  const local = String(s?.local ?? '').trim();
  return {
    fromName: safeName(s?.fromName),
    replyTo: EMAIL.test(replyTo) ? replyTo.slice(0, 200) : '',
    mode: s?.mode === 'own' && HOST.test(domain) ? 'own' : 'dashi',
    domain: HOST.test(domain) ? domain : '',
    local: LOCAL.test(local) ? local.toLowerCase() : 'hello',
    records: (Array.isArray(s?.records) ? s.records : []).slice(0, 8)
      .map((r) => ({ type: ['TXT', 'CNAME', 'MX'].includes(String(r?.type).toUpperCase()) ? String(r.type).toUpperCase() : 'TXT', name: String(r?.name ?? '').trim().toLowerCase().replace(/\.$/, '').slice(0, 253), value: String(r?.value ?? '').trim().slice(0, 2000), why: String(r?.why ?? '').slice(0, 200) }))
      .filter((r) => r.name && r.value),
  };
}

/**
 * Who an org's email comes from: its own domain once verified, otherwise
 * Dashi's address with the org's name. Reply-to goes to the org when set.
 */
export function senderFor({ platformFrom, settings = null, orgName = '' }) {
  const base = parseFrom(platformFrom);
  const name = safeName(settings?.fromName || orgName);
  const replyTo = settings?.replyTo || undefined;
  if (!name) return { from: platformFrom, replyTo };
  if (settings?.mode === 'own' && settings?.status === 'verified' && settings?.domain) {
    return { from: `"${name}" <${settings.local || 'hello'}@${settings.domain}>`, replyTo };
  }
  return { from: `"${name} via ${safeName(base.name) || 'Dashi'}" <${base.address}>`, replyTo };
}

/** Does what DNS returned match the record? TXT values compare without spaces or quotes; CNAMEs without the trailing dot. */
export function recordMatches(record, found = []) {
  const norm = (v) => String(v).replace(/["\s]/g, '').replace(/\.$/, '').toLowerCase();
  return found.some((f) => norm(f) === norm(record.value));
}

/** Postmark's domain (from its Account API) as the records to add. */
export function postmarkRecords(pm) {
  const out = [];
  const dkimHost = pm?.DKIMPendingHost || pm?.DKIMHost;
  const dkimValue = pm?.DKIMPendingTextValue || pm?.DKIMTextValue;
  if (dkimHost && dkimValue) out.push({ type: 'TXT', name: dkimHost.toLowerCase(), value: dkimValue, why: 'DKIM: proves mail from this domain really comes from it.' });
  if (pm?.ReturnPathDomain && pm?.ReturnPathDomainCNAMEValue) out.push({ type: 'CNAME', name: pm.ReturnPathDomain.toLowerCase(), value: pm.ReturnPathDomainCNAMEValue, why: 'Return-Path: bounces come back to the email service.' });
  return out;
}
