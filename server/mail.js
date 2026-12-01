/**
 * Email: password resets, invitations, and support-ticket notes. Sent
 * through a transactional email service's HTTP API, so there is nothing to
 * install:
 *
 *   MAIL_PROVIDER=postmark  MAIL_API_KEY=<server token>   (postmarkapp.com)
 *   MAIL_PROVIDER=resend    MAIL_API_KEY=<api key>        (resend.com)
 *   MAIL_FROM="Dashi <hello@yourdomain.ca>"               a sender the service has verified
 *   POSTMARK_ACCOUNT_TOKEN=<account token>                 optional: set up clients' own sending domains
 *
 * With no key, messages are printed to the server log instead (and kept in
 * `outbox` for tests), so sign-in links still work on a test server: copy
 * them from `fly logs` or the terminal.
 *
 * Sending never throws: a failed send is logged and reported as { ok: false }.
 */
import { config, urlFor } from './config.js';

/** Messages "sent" without a provider, newest last (tests read these). */
export const outbox = [];

export const mailEnabled = () => !!(config.mail.provider && config.mail.apiKey);

/**
 * @param {{ to: string, subject: string, text: string, html?: string, replyTo?: string, from?: string }} msg
 * @returns {Promise<{ ok: boolean, logged?: boolean, error?: string }>}
 */
export async function sendMail({ to, subject, text, html, replyTo, from }) {
  // `from` is an org's own sender (server/orgMail.js); everything else goes from MAIL_FROM.
  const msg = { to: String(to), subject: String(subject), text: String(text), html, replyTo, from: from || config.mail.from };
  if (!mailEnabled()) {
    outbox.push(msg);
    if (outbox.length > 50) outbox.shift();
    if (!config.quietMail) console.log(`\n[mail, not sent: no MAIL_API_KEY] From: ${msg.from}\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n`);
    return { ok: true, logged: true };
  }
  try {
    const res = config.mail.provider === 'resend'
      ? await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${config.mail.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from: msg.from, to: [msg.to], subject: msg.subject, text: msg.text, ...(html && { html }), ...(replyTo && { reply_to: replyTo }) }),
          signal: AbortSignal.timeout(10_000),
        })
      : await fetch('https://api.postmarkapp.com/email', {
          method: 'POST',
          headers: { 'x-postmark-server-token': config.mail.apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ From: msg.from, To: msg.to, Subject: msg.subject, TextBody: msg.text, ...(html && { HtmlBody: html }), ...(replyTo && { ReplyTo: replyTo }), MessageStream: 'outbound' }),
          signal: AbortSignal.timeout(10_000),
        });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    return { ok: true };
  } catch (err) {
    console.error(`Email to ${msg.to} (“${msg.subject}”) failed:`, err.message);
    return { ok: false, error: err.message };
  }
}

/** Dashi's colour wheel (src/ui/wheel.js), drawn as a thin band across the top of each email. */
const WHEEL = ['#f7c744', '#f4a93b', '#ef7f2d', '#e35a2c', '#c8432f', '#ef8a7e', '#c77deb', '#7b2fe8', '#2c4fa3', '#3e8fa6', '#4da65c', '#b2dfc4'];
const INK = '#16181d';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * A readable email in Dashi's look: the colour-wheel band, the Ripple mark and
 * name (with the org's name when it is about one), a heading, a few lines, one
 * black button, and the address to paste. Tables and inline styles, so it holds
 * together in Gmail, Outlook and Apple Mail; the text part says the same.
 * @param {{ greeting: string, lines?: string[], link?: string, linkLabel?: string, footer?: string,
 *   heading?: string, org?: string, lang?: string, pasteLink?: string, signoff?: string, preheader?: string }} parts
 */
export function letter({ greeting, lines = [], link, linkLabel, footer, heading = null, org = null, lang = 'en', pasteLink = 'Or paste this address into your browser:', signoff = '— Dashi', preheader = null }) {
  const text = [...(heading ? [heading, ''] : []), greeting, '', ...lines, ...(link ? ['', `${linkLabel}: ${link}`] : []), '', footer ?? signoff].join('\n');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const logo = urlFor(config.baseDomain, '/media/brand/dashi-mark-email.png');
  const band = WHEEL.map((c) => `<td style="height:6px;line-height:6px;font-size:0;background:${c}" bgcolor="${c}">&nbsp;</td>`).join('');
  const p = (l) => `<p style="margin:0 0 14px;font:16px/1.55 ${FONT};color:#2b2f38">${esc(l)}</p>`;
  const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(heading ?? greeting)}</title></head>
<body style="margin:0;padding:0;background:#f3f1ec">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f1ec"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td style="padding:0 4px 14px">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="vertical-align:middle;padding-right:8px"><img src="${esc(logo)}" width="28" height="28" alt="" style="display:block;border:0"></td>
    <td style="vertical-align:middle;font:700 21px/1 ${FONT};color:${INK};letter-spacing:-0.3px">dashi</td>
    ${org ? `<td style="vertical-align:middle;padding-left:10px;font:15px/1 ${FONT};color:#6b6f78">/&nbsp;&nbsp;${esc(org)}</td>` : ''}
  </tr></table>
</td></tr>
<tr><td style="background:#ffffff;border:1.5px solid ${INK};border-radius:14px;overflow:hidden" bgcolor="#ffffff">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${band}</tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:28px 32px 26px">
    ${heading ? `<h1 style="margin:0 0 18px;font:700 24px/1.25 ${FONT};color:${INK};letter-spacing:-0.3px">${esc(heading)}</h1>` : ''}
    ${p(greeting)}${lines.map(p).join('')}
    ${link ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 8px"><tr><td style="border-radius:10px;background:${INK}" bgcolor="${INK}">
      <a href="${esc(link)}" style="display:inline-block;padding:13px 22px;font:600 16px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:10px">${esc(linkLabel)}&nbsp;&rarr;</a>
    </td></tr></table>
    <p style="margin:16px 0 0;font:13px/1.5 ${FONT};color:#6b6f78">${esc(pasteLink)}<br><a href="${esc(link)}" style="color:#2c4fa3;word-break:break-all">${esc(link)}</a></p>` : ''}
  </td></tr></table>
</td></tr>
<tr><td style="padding:16px 6px 0;font:13px/1.5 ${FONT};color:#6b6f78">${esc(footer ?? signoff)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { text, html };
}
