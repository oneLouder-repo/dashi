/**
 * A client record for the platform admin (alpha 0.6): the pure parts, shared
 * by the server (server/clients.js) and the drawer (src/pages/clientDrawer.js).
 *
 *   profile  { stage, renewal, source, tags[], contacts[{ name, role, email, phone }], about }
 *   timeline [{ at, kind, title, detail, by }]  newest first, from notes, the
 *            billing log, the audit log, requests, tickets and payments
 */

/** Where a client is with us. The admin's own words, not shown to the org. */
export const CLIENT_STAGES = [
  { id: 'trial', label: 'Trying it' },
  { id: 'pilot', label: 'Pilot partner' },
  { id: 'paying', label: 'Paying' },
  { id: 'comp', label: 'Free account' },
  { id: 'paused', label: 'Paused' },
  { id: 'leaving', label: 'Leaving' },
  { id: 'example', label: 'Example or test' },
];
export const stageLabel = (id) => CLIENT_STAGES.find((s) => s.id === id)?.label ?? 'Not set';

/** What the billing log records. */
export const BILLING_KINDS = ['plan', 'status', 'comp', 'supporter', 'limits', 'payment', 'payment_failed', 'subscription', 'ai', 'domain', 'note'];
export const BILLING_LABELS = {
  plan: 'Plan', status: 'Status', comp: 'Free account', supporter: 'Alpha supporter', limits: 'Own limits',
  payment: 'Payment', payment_failed: 'Payment failed', subscription: 'Subscription', ai: 'AI key', domain: 'Domain', note: 'Note',
};

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const day = (v) => (/^\d{4}-\d\d-\d\d$/.test(v ?? '') ? v : null);

/** A profile with only known fields, trimmed. */
export function cleanProfile(p = {}) {
  return {
    stage: CLIENT_STAGES.some((s) => s.id === p?.stage) ? p.stage : null,
    renewal: day(p?.renewal),
    source: str(p?.source, 120),
    about: str(p?.about, 2000),
    tags: [...new Set((Array.isArray(p?.tags) ? p.tags : []).map((t) => str(t, 30).toLowerCase()).filter(Boolean))].slice(0, 12),
    contacts: (Array.isArray(p?.contacts) ? p.contacts : []).slice(0, 12)
      .map((c) => ({ name: str(c?.name, 120), role: str(c?.role, 120), email: str(c?.email, 200), phone: str(c?.phone, 40) }))
      .filter((c) => c.name || c.email),
  };
}

/** Days until the renewal date (negative once it has passed), or null. */
export function daysToRenewal(profile, today = new Date().toISOString().slice(0, 10)) {
  if (!profile?.renewal) return null;
  return Math.round((Date.parse(profile.renewal) - Date.parse(today)) / 864e5);
}

const money = (cents, currency) => (cents == null ? '' : `${(cents / 100).toFixed(2)}${currency ? ` ${currency}` : ''}`);

/** One billing-log row in words: "Plan: Seed → Organization". */
export function billingLine(r) {
  const label = BILLING_LABELS[r.kind] ?? r.kind;
  const change = r.from_value != null || r.to_value != null ? `${r.from_value ?? '—'} → ${r.to_value ?? '—'}` : '';
  return [label, [change, money(r.amount_cents, r.currency)].filter(Boolean).join(' · ')].filter(Boolean).join(': ');
}

/** Admin paths in words, for the timeline. */
function auditWords(action) {
  const a = String(action);
  if (/\/plugins$/.test(a)) return 'Plugins changed';
  if (/\/billing$/.test(a)) return 'Billing settings changed';
  if (/\/profile$/.test(a)) return 'Client profile edited';
  if (/\/notes(\/|$)/.test(a)) return null; // the note itself is on the timeline
  if (/\/export$/.test(a)) return 'Exported';
  if (/^PATCH \/api\/admin\/orgs\/[\w-]+$/.test(a)) return 'Organisation edited';
  if (/^DELETE /.test(a)) return 'Deleted';
  return a.replace(/^(GET|POST|PUT|PATCH|DELETE) \/api\/admin\//, '').replace(/\//g, ' › ');
}

/** Everything that happened to one org, newest first. */
export function timelineOf({ org = null, notes = [], billingLog = [], audit = [], requests = [], tickets = [], payments = [] }) {
  const out = [];
  if (org?.created_at) out.push({ at: org.created_at, kind: 'created', title: 'Joined Dashi', detail: '', by: null });
  for (const n of notes) out.push({ at: n.at, kind: `note-${n.kind}`, title: { note: 'Note', call: 'Call', email: 'Email', meeting: 'Meeting' }[n.kind] ?? 'Note', detail: n.text, by: n.by_name ?? null, id: n.id });
  for (const r of billingLog) out.push({ at: r.at, kind: 'billing', title: billingLine(r), detail: r.note ?? '', by: r.by_name ?? null });
  // Billing changes have their own clearer line; skip the bare audit line for the same edit (same second).
  const billed = new Set(billingLog.map((r) => String(r.at).slice(0, 19)));
  for (const x of audit) {
    const title = /\/billing$|^PATCH \/api\/admin\/orgs\/[\w-]+$/.test(x.action) && billed.has(String(x.at).slice(0, 19)) ? null : auditWords(x.action);
    if (title) out.push({ at: x.at, kind: 'admin', title, detail: '', by: x.email ?? null });
  }
  for (const r of requests) out.push({ at: r.created_at, kind: 'request', title: `Request: ${String(r.kind).replace(/_/g, ' ')}`, detail: r.status, by: null });
  for (const t of tickets) out.push({ at: t.created_at, kind: 'ticket', title: `Ticket #${t.n}: ${t.title}`, detail: t.status, by: null });
  for (const p of payments) out.push({ at: p.at, kind: 'payment', title: `Stripe: ${p.type}`, detail: '', by: null });
  return out.filter((e) => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 300);
}

/** The billing log as CSV, for a spreadsheet or the accountant. */
export function billingCsv(rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    // Quote everything that needs it; a leading = + - @ can't start a formula in a spreadsheet.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ['When', 'Organisation', 'What', 'From', 'To', 'Amount', 'Currency', 'Note', 'By'];
  const lines = rows.map((r) => [r.at, r.org_name, BILLING_LABELS[r.kind] ?? r.kind, r.from_value, r.to_value, r.amount_cents == null ? '' : (r.amount_cents / 100).toFixed(2), r.currency, r.note, r.by_name].map(cell).join(','));
  return [head.join(','), ...lines].join('\r\n') + '\r\n';
}

/** An org's own limits in a few words, for the billing log: "3 own limits: users 50, storageMb 20480, AI off". */
export function limitsNote(own = {}) {
  const parts = [
    ...Object.entries(own.limits ?? {}).map(([k, v]) => `${k} ${v == null ? 'no limit' : v}`),
    ...Object.entries(own.features ?? {}).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`),
    ...Object.entries(own.plugins ?? {}).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`),
  ];
  return parts.length ? `${parts.length} own limit${parts.length === 1 ? '' : 's'}: ${parts.join(', ')}` : 'Back to the plan’s limits';
}
