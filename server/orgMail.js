import { promises as dnsp } from 'node:dns';
import { HttpError, json, readJson } from './http.js';
import { config } from './config.js';
import { cleanMail, recordMatches, postmarkRecords, senderFor } from '../src/platform/orgMail.js';
import { mailText, currentLang } from './i18n.js';

/**
 * Email for custom clients (alpha 0.6): each org's sender name, reply-to and
 * own sending domain. Only the platform admin sets these (under /api/admin/).
 *
 *   GET  /api/admin/orgs/<id>/mail          settings, and whether Postmark can set up domains for us
 *   PUT  /api/admin/orgs/<id>/mail          sender name, reply-to, mode, domain, records
 *   POST /api/admin/orgs/<id>/mail/setup    ask Postmark for the domain's records (POSTMARK_ACCOUNT_TOKEN)
 *   POST /api/admin/orgs/<id>/mail/check    look the records up; verified once all match (and Postmark agrees)
 *   POST /api/admin/orgs/<id>/mail/test     send a test, as the org, to the signed-in admin
 *
 * Without an account token the admin copies the records from their email
 * service (Postmark, Resend…) into the form, and Dashi checks DNS for them.
 */
export const ORG_MAIL_SCHEMA = [
  `CREATE TABLE org_mail (
     org_id TEXT PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE, json TEXT NOT NULL DEFAULT '{}',
     status TEXT NOT NULL DEFAULT 'none', provider_id TEXT, checked_at TEXT, note TEXT, updated_at TEXT NOT NULL)`,
];

const PM = 'https://api.postmarkapp.com';

export function orgMailRoutes({ q, now, orgById, sendMail, letter, resolver = dnsp, fetcher = fetch }) {
  const row = (orgId) => q('SELECT * FROM org_mail WHERE org_id = ?').get(orgId);
  /** One org's settings, as senderFor() and the drawer read them. */
  function settingsOf(orgId) {
    const r = row(orgId);
    if (!r) return null;
    return { ...cleanMail(JSON.parse(r.json || '{}')), status: r.status, providerId: r.provider_id, checkedAt: r.checked_at, note: r.note };
  }
  /** @param {string} orgId @param {any} s @param {{ status?: string, providerId?: string | null, note?: string | null, checked?: boolean }} [opts] */
  const save = (orgId, s, { status, providerId, note, checked = false } = {}) => {
    const cur = row(orgId);
    q(`INSERT INTO org_mail (org_id, json, status, provider_id, checked_at, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (org_id) DO UPDATE SET json = excluded.json, status = excluded.status, provider_id = excluded.provider_id,
       checked_at = excluded.checked_at, note = excluded.note, updated_at = excluded.updated_at`).run(
      orgId, JSON.stringify(cleanMail(s)), status ?? cur?.status ?? 'none', providerId === undefined ? cur?.provider_id ?? null : providerId,
      checked ? now() : cur?.checked_at ?? null, note === undefined ? cur?.note ?? null : note, now());
  };
  const accountToken = () => config.mail.accountToken;
  const postmark = async (method, path, body) => {
    const res = await fetcher(`${PM}${path}`, {
      method, headers: { 'x-postmark-account-token': accountToken(), accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(502, `Postmark: ${out.Message ?? res.status}`);
    return out;
  };

  /** Who this org's mail comes from now. */
  const senderOf = (org) => senderFor({ platformFrom: config.mail.from, settings: org ? settingsOf(org.id) : null, orgName: org?.name ?? '' });

  async function lookup(r) {
    if (r.type === 'CNAME') return resolver.resolveCname(r.name).catch(() => []);
    if (r.type === 'MX') return (await resolver.resolveMx(r.name).catch(() => [])).map((x) => x.exchange);
    return (await resolver.resolveTxt(r.name).catch(() => [])).map((parts) => parts.join(''));
  }

  async function handle(req, res, a, path) {
    const m = path.match(/^\/api\/admin\/orgs\/([\w-]+)\/mail(?:\/(setup|check|test))?$/);
    if (!m) return false;
    const org = orgById(m[1]);
    if (!org) throw new HttpError(404, 'No such organisation');
    const method = req.method;
    const step = m[2];
    const view = () => ({ settings: settingsOf(org.id) ?? { ...cleanMail({}), status: 'none' }, sender: senderOf(org), platformFrom: config.mail.from, postmarkApi: !!accountToken(), sending: !!(config.mail.provider && config.mail.apiKey) });

    if (!step && method === 'GET') return json(res, 200, view());
    if (!step && method === 'PUT') {
      const body = cleanMail(await readJson(req, 20_000));
      const cur = settingsOf(org.id);
      // A new domain starts again: nothing about the old one carries over.
      const sameDomain = cur && cur.domain === body.domain;
      const status = body.mode !== 'own' || !body.domain ? 'none' : sameDomain && cur.status === 'verified' && JSON.stringify(cur.records) === JSON.stringify(body.records) ? 'verified' : 'pending';
      save(org.id, body, { status, ...(sameDomain ? {} : { providerId: null, note: null }) });
      return json(res, 200, view());
    }
    if (step === 'setup' && method === 'POST') {
      const s = settingsOf(org.id);
      if (!s?.domain || s.mode !== 'own') throw new HttpError(400, 'Save the organisation’s own sending domain first.');
      if (!accountToken()) throw new HttpError(400, 'Set POSTMARK_ACCOUNT_TOKEN to let Dashi set domains up in Postmark, or copy the records in by hand.');
      const pm = s.providerId ? await postmark('GET', `/domains/${encodeURIComponent(s.providerId)}`) : await postmark('POST', '/domains', { Name: s.domain, ReturnPathDomain: `pm-bounces.${s.domain}` });
      save(org.id, { ...s, records: postmarkRecords(pm) }, { status: 'pending', providerId: String(pm.ID), note: 'Postmark gave these records. Add them at the domain’s registrar, then check.' });
      return json(res, 200, view());
    }
    if (step === 'check' && method === 'POST') {
      const s = settingsOf(org.id);
      if (!s?.domain || s.mode !== 'own') throw new HttpError(400, 'There’s no own sending domain to check.');
      if (!s.records.length) throw new HttpError(400, 'Add the records from the email service first.');
      const records = [];
      for (const r of s.records) {
        const found = await lookup(r);
        records.push({ ...r, ok: recordMatches(r, found), found: found.slice(0, 3) });
      }
      let allOk = records.every((r) => r.ok);
      let note = allOk ? 'Every record is in place.' : `Still waiting on ${records.filter((r) => !r.ok).length} of ${records.length}. DNS changes can take an hour or two to show.`;
      // With Postmark's API, Postmark has the last word: it won't send from a domain it hasn't verified.
      if (allOk && accountToken() && s.providerId) {
        const dk = await postmark('PUT', `/domains/${encodeURIComponent(s.providerId)}/verifyDkim`);
        const rp = await postmark('PUT', `/domains/${encodeURIComponent(s.providerId)}/verifyReturnPath`).catch(() => ({}));
        allOk = !!dk.DKIMVerified;
        note = allOk ? `Verified with Postmark${rp.ReturnPathDomainVerified ? '' : ' (Return-Path still checking)'}.` : 'DNS looks right, but Postmark hasn’t verified it yet. Try again in a few minutes.';
      } else if (allOk && !accountToken()) {
        note += ' Make sure the domain shows as verified in your email service too.';
      }
      save(org.id, s, { status: allOk ? 'verified' : 'pending', note, checked: true });
      return json(res, 200, { ...view(), records });
    }
    if (step === 'test' && method === 'POST') {
      const sender = senderOf(org);
      const lang = a.user.lang ?? currentLang();
      const tx = mailText(lang);
      const r = await sendMail({ to: a.user.email, from: sender.from, replyTo: sender.replyTo, subject: tx('mail.orgTest.subject', { org: org.name }),
        ...letter({ heading: tx('mail.orgTest.heading'), org: org.name, lang, greeting: tx('mail.hello'), pasteLink: tx('mail.pasteLink'), signoff: tx('mail.signoff'), footer: tx('mail.sentFor', { org: org.name }),
          lines: [tx('mail.orgTest.line', { org: org.name }), tx('mail.orgTest.from', { from: sender.from }), tx('mail.orgTest.replyTo', { replyTo: sender.replyTo ?? tx('mail.orgTest.notSet') })] }) });
      if (!r.ok) throw new HttpError(502, `The email service said: ${r.error}`);
      return json(res, 200, { ok: true, to: a.user.email, logged: !!r.logged, sender });
    }
    return false;
  }
  return { handle, senderOf, settingsOf };
}
