import { h, options } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Drawer } from '../ui/drawer.js';
import { initials } from '../platform/org.js';
import { amount } from '../platform/plans.js';
import { CLIENT_STAGES, stageLabel, daysToRenewal, billingLine, BILLING_LABELS } from '../platform/clientRecord.js';
import { uiAlert, uiConfirm } from '../ui/dialog.js';
import { ClientAi } from './aiAdmin.js';
import { locale } from '../i18n/index.js';

/**
 * The client record (alpha 0.6): one drawer per organisation for the
 * platform admin, so nothing needs a page jump. Tabs: Overview, People,
 * Profile (stage, renewal, contacts), Notes and timeline, Billing, and
 * Email and domains (its sender, own sending domain and web domains), and
 * AI (whose Claude key it uses: src/pages/aiAdmin.js).
 * Everything here is the platform admin's own; the org never sees it.
 *
 *   ClientDrawer({ orgId, call, open, onChange, tab })
 *   BillingLog({ call, orgs })    the platform-wide log, for #billing
 */
const TABS = [
  { id: 'overview', label: 'Overview', icon: 'gauge' },
  { id: 'people', label: 'People', icon: 'person' },
  { id: 'profile', label: 'Profile', icon: 'notePencil' },
  { id: 'timeline', label: 'Notes and timeline', icon: 'history' },
  { id: 'billing', label: 'Billing', icon: 'tag' },
  { id: 'mail', label: 'Email and domains', icon: 'mail' },
  { id: 'ai', label: 'AI', icon: 'sparkle' },
];
const NOTE_KINDS = [{ id: 'note', label: 'Note' }, { id: 'call', label: 'Call' }, { id: 'email', label: 'Email' }, { id: 'meeting', label: 'Meeting' }];
const STAGE_BAR = { trial: '#4f86c6', pilot: '#7a5bb5', paying: '#2f7d4f', comp: '#c7902a', paused: '#8a8f98', leaving: '#b5483b', example: '#b9bec7' };

const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const chip = (text, bar = '#c9ced6') => h('span', { class: 'cr-chip', style: `--bar:${bar}` }, text);

/** "Renews in 12 days" / "Renewal was 3 days ago". */
function renewalText(profile) {
  const d = daysToRenewal(profile);
  if (d == null) return null;
  if (d === 0) return 'Renews today';
  return d > 0 ? `Renews in ${d} day${d === 1 ? '' : 's'}` : `Renewal was ${-d} day${d === -1 ? '' : 's'} ago`;
}

export async function ClientDrawer({ orgId, call, open = (o) => o.url, onChange = () => {}, tab = 'overview' }) {
  let rec = null;
  let current = TABS.some((t) => t.id === tab) ? tab : 'overview';
  const drawer = Drawer({ title: 'Client record', sub: 'Loading…', body: h('p', { class: 'muted' }, 'Loading the record…'), wide: /** @type {any} */ ('xl') });

  const load = async () => {
    try { rec = await call('GET', `/api/admin/orgs/${orgId}/record`); } catch (err) { drawer.setBody(h('p', { class: 'alert alert-error' }, err.message)); return; }
    drawer.setTitle(rec.org.name, `${rec.org.url.replace(/^https?:\/\//, '').replace(/\/$/, '')} · ${rec.plan.label} plan · ${rec.org.status}`);
    draw();
  };
  const save = async (fn, after = load) => { try { await fn(); onChange(); await after(); } catch (err) { uiAlert(err.message); } };

  const tabs = () => h('div', { class: 'cr-tabs', role: 'tablist', 'aria-label': 'Client record' }, TABS.map((t) => h('button', {
    type: 'button', role: 'tab', class: current === t.id ? 'on' : '', 'aria-selected': String(current === t.id),
    onclick: () => { current = t.id; draw(); },
  }, icon(t.icon, 14), t.label, t.id === 'timeline' && rec.notes.length ? h('span', { class: 'cr-count' }, String(rec.notes.length)) : null)));

  function Overview() {
    const o = rec.org;
    const b = rec.billing;
    const renew = renewalText(rec.profile);
    const admins = rec.people.filter((p) => p.role === 'admin');
    const lastSeen = rec.people.map((p) => p.last_seen).filter(Boolean).sort().pop();
    return h('div', { class: 'cr-section' },
      h('div', { class: 'cr-head' },
        h('span', { class: 'logo-initials cr-logo' }, initials(o.name)),
        h('div', {},
          h('div', { class: 'cr-chips' },
            chip(stageLabel(rec.profile.stage), STAGE_BAR[rec.profile.stage]),
            chip(`${rec.plan.label} plan`, '#3d6b8f'),
            chip(o.status === 'active' ? 'Active' : 'Suspended', o.status === 'active' ? '#2f7d4f' : '#b5483b'),
            b.comp ? chip(`Free account${b.compUntil ? ` until ${fmtDay(b.compUntil)}` : ''}`, '#c7902a') : null,
            b.alphaSupporter ? chip('Alpha supporter', '#7a5bb5') : null,
            b.status ? chip(`Stripe: ${b.status}`, b.status === 'active' ? '#2f7d4f' : '#b5483b') : null,
            o.network ? chip('In a network', '#4f86c6') : null,
            ...rec.profile.tags.map((t) => chip(t))),
          renew ? h('p', { class: 'small cr-renew' }, icon('calendar', 13), `${renew} (${fmtDay(rec.profile.renewal)})`) : null)),
      h('div', { class: 'cr-facts' },
        fact('Address', h('a', { href: open(o), target: '_blank', rel: 'noopener' }, o.url.replace(/^https?:\/\//, ''))),
        fact('Joined', fmtDay(o.created_at)),
        fact('People', `${rec.people.length} (${admins.length} admin${admins.length === 1 ? '' : 's'})`),
        fact('Last sign-in', lastSeen ? fmtWhen(lastSeen) : 'Nobody yet'),
        fact('Own domains', o.domains?.length ? o.domains.map((d) => `${d.host} (${d.status})`).join(', ') : 'None'),
        fact('Main contact', rec.profile.contacts[0] ? [rec.profile.contacts[0].name, rec.profile.contacts[0].email].filter(Boolean).join(' · ') : admins[0] ? `${admins[0].name || admins[0].email} (admin)` : '—')),
      rec.profile.about ? h('p', { class: 'cr-about' }, rec.profile.about) : null,
      h('h3', {}, 'Use against the plan'),
      h('div', { class: 'cr-usage' }, rec.limits.filter((l) => l.used != null).map((l) => {
        const pct = l.max ? Math.min(100, Math.round((l.used / l.max) * 100)) : l.max === 0 ? 100 : 0;
        const over = l.max != null && l.used > l.max;
        return h('div', { class: `cr-meter${over ? ' over' : pct >= 80 ? ' near' : ''}` },
          h('span', {}, l.label),
          h('span', { class: 'cr-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(l.max ?? l.used), 'aria-valuenow': String(l.used), 'aria-label': l.label }, h('i', { style: `width:${l.max == null ? 0 : pct}%` })),
          h('small', {}, `${amount(l.used, l)} of ${amount(l.max, l)}`));
      })),
      h('h3', {}, 'Lately'),
      TimelineList(rec.timeline.slice(0, 6)),
      rec.timeline.length > 6 ? h('button', { type: 'button', class: 'link-button small', onclick: () => { current = 'timeline'; draw(); } }, `See all ${rec.timeline.length}`) : null);
  }
  const fact = (k, v) => h('div', { class: 'cr-fact' }, h('span', {}, k), h('strong', {}, v));

  function People() {
    if (!rec.people.length) return h('p', { class: 'muted' }, 'Nobody can sign in to this organisation yet.');
    return h('div', { class: 'cr-section' },
      h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm' },
        h('thead', {}, h('tr', {}, ['Name', 'Email', 'Role', 'Last sign-in'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rec.people.map((p) => h('tr', {},
          h('td', {}, p.name || '—'), h('td', {}, p.email), h('td', {}, p.role), h('td', { class: 'small' }, p.last_seen ? fmtWhen(p.last_seen) : 'not yet')))))),
      h('p', { class: 'muted small' }, 'Passwords and two-step resets are under People who can sign in.'));
  }

  function Profile() {
    const p = structuredClone(rec.profile);
    const stage = h('select', { class: 'select select-sm', 'aria-label': 'Stage' }, options([{ id: '', label: 'Not set' }, ...CLIENT_STAGES], p.stage ?? ''));
    const renewal = h('input', { class: 'input input-sm', type: 'date', value: p.renewal ?? '', 'aria-label': 'Renewal date' });
    const source = h('input', { class: 'input input-sm', value: p.source, placeholder: 'How they found us', 'aria-label': 'Source' });
    const tags = h('input', { class: 'input input-sm', value: p.tags.join(', '), placeholder: 'Comma separated', 'aria-label': 'Tags' });
    const about = h('textarea', { class: 'textarea textarea-sm', rows: 3, placeholder: 'Who they are and what they need from Dashi', 'aria-label': 'About' }, p.about);
    const rows = h('div', { class: 'cr-contacts' });
    const contactRow = (c = { name: '', role: '', email: '', phone: '' }) => {
      const row = h('div', { class: 'cr-contact' },
        ...['name', 'role', 'email', 'phone'].map((k) => h('input', { class: 'input input-sm', 'data-k': k, value: c[k], placeholder: { name: 'Name', role: 'Role', email: 'Email', phone: 'Phone' }[k], type: k === 'email' ? 'email' : 'text', 'aria-label': `Contact ${k}` })),
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': 'Remove this contact', onclick: () => row.remove() }, icon('close', 13)));
      rows.append(row);
    };
    (p.contacts.length ? p.contacts : [undefined]).forEach((c) => contactRow(c));
    const label = (t, el) => h('label', { class: 'cr-field' }, h('span', {}, t), el);
    return h('form', { class: 'cr-section cr-form', onsubmit: (e) => {
      e.preventDefault();
      const contacts = [...rows.querySelectorAll('.cr-contact')].map((r) => Object.fromEntries([...r.querySelectorAll('input')].map((i) => [i.dataset.k, i.value])));
      save(() => call('PUT', `/api/admin/orgs/${orgId}/profile`, { stage: stage.value || null, renewal: renewal.value || null, source: source.value, about: about.value, tags: tags.value.split(','), contacts }));
    } },
      h('div', { class: 'cr-form-grid' }, label('Stage', stage), label('Renewal date', renewal), label('Source', source), label('Tags', tags)),
      label('About them', about),
      h('h3', {}, 'Contacts'),
      h('p', { class: 'muted small' }, 'The people you deal with, who may not sign in to Dashi at all (a treasurer, an executive director).'),
      rows,
      h('div', { class: 'cr-form-actions' },
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => contactRow() }, icon('plus', 13), 'Add a contact'),
        h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('check', 14), 'Save the profile')),
      h('p', { class: 'muted small' }, 'Only platform admins see this. The organisation never does.'));
  }

  function TimelineList(items, { canDelete = false } = {}) {
    if (!items.length) return h('p', { class: 'muted small' }, 'Nothing yet.');
    return h('ol', { class: 'cr-timeline' }, items.map((e) => h('li', { class: `cr-ev ${e.kind}` },
      h('time', { datetime: e.at }, fmtWhen(e.at)),
      h('div', {},
        h('strong', {}, e.title),
        e.detail ? h('p', {}, e.detail) : null,
        e.by ? h('small', { class: 'muted' }, e.by) : null),
      canDelete && e.id ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', 'aria-label': 'Delete this note', onclick: async () => {
        if (await uiConfirm('Delete this note?', { ok: 'Delete' })) save(() => call('DELETE', `/api/admin/orgs/${orgId}/notes/${e.id}`));
      } }, icon('trash', 12)) : null)));
  }

  function Timeline() {
    const kind = h('select', { class: 'select select-sm', 'aria-label': 'Kind of note' }, options(NOTE_KINDS, 'note'));
    const text = h('textarea', { class: 'textarea textarea-sm', rows: 3, placeholder: 'What happened, what was agreed, what to do next', 'aria-label': 'Note' });
    return h('div', { class: 'cr-section' },
      h('form', { class: 'cr-note-form', onsubmit: (e) => {
        e.preventDefault();
        if (!text.value.trim()) return;
        save(() => call('POST', `/api/admin/orgs/${orgId}/notes`, { kind: kind.value, text: text.value }));
      } }, text, h('div', { class: 'cr-form-actions' }, kind, h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('plus', 13), 'Add to the record'))),
      TimelineList(rec.timeline, { canDelete: true }));
  }

  function Billing() {
    const b = rec.billing;
    return h('div', { class: 'cr-section' },
      h('div', { class: 'cr-facts' },
        fact('Plan', rec.plan.label),
        fact('Free account', b.comp ? `Yes${b.compUntil ? `, until ${fmtDay(b.compUntil)}` : ''}${b.compNote ? `: ${b.compNote}` : ''}` : 'No'),
        fact('Alpha supporter', b.alphaSupporter ? 'Yes, half price for the first year' : 'No'),
        fact('Stripe customer', b.customerId ?? 'Not yet'),
        fact('Subscription', b.status ?? 'None')),
      h('h3', {}, 'Billing log'),
      rec.billingLog.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm' },
        h('thead', {}, h('tr', {}, ['When', 'What', 'Note', 'By'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rec.billingLog.map((r) => h('tr', {}, h('td', { class: 'small' }, fmtWhen(r.at)), h('td', {}, billingLine(r)), h('td', { class: 'small' }, r.note ?? ''), h('td', { class: 'small' }, r.by_name ?? 'Stripe or the system')))))) : h('p', { class: 'muted small' }, 'No changes logged yet. Plan, status, limit, free-account and payment changes show here from now on.'),
      h('p', { class: 'small' }, h('a', { href: '#billing' }, 'The whole platform’s billing log'), ' · ', h('a', { href: '#payments' }, 'Stripe settings')));
  }

  /** Email and domains: loaded when the tab opens, since it asks the server and DNS. */
  function Mail() {
    const holder = h('div', { class: 'cr-section' }, h('p', { class: 'muted small' }, 'Loading…'));
    let checked = null;
    const show = async (fn) => {
      try {
        const [mail, web] = await Promise.all([fn ? fn() : call('GET', `/api/admin/orgs/${orgId}/mail`), call('GET', `/api/admin/orgs/${orgId}/domains`)]);
        if (mail.records) checked = mail.records;
        holder.replaceChildren(...MailView(mail, web));
      } catch (err) { uiAlert(err.message); }
    };
    function MailView(mail, web) {
      const s = mail.settings;
      const fromName = h('input', { class: 'input input-sm', value: s.fromName, placeholder: rec.org.name, 'aria-label': 'Sender name' });
      const replyTo = h('input', { class: 'input input-sm', type: 'email', value: s.replyTo, placeholder: 'office@theirorg.ca', 'aria-label': 'Reply-to address' });
      const mode = h('select', { class: 'select select-sm', 'aria-label': 'Send from' }, options([{ id: 'dashi', label: `Dashi’s address, as “${s.fromName || rec.org.name} via Dashi”` }, { id: 'own', label: 'Their own domain' }], s.mode));
      const local = h('input', { class: 'input input-sm cr-local', value: s.local || 'hello', 'aria-label': 'Address before the @' });
      const domain = h('input', { class: 'input input-sm', value: s.domain, placeholder: 'theirorg.ca', 'aria-label': 'Sending domain' });
      const rows = h('div', { class: 'cr-records' });
      const recRow = (r = { type: 'TXT', name: '', value: '' }) => {
        const row = h('div', { class: 'cr-record' },
          h('select', { class: 'select select-xs', 'data-k': 'type', 'aria-label': 'Record type' }, options(['TXT', 'CNAME', 'MX'].map((x) => ({ id: x, label: x })), r.type)),
          h('input', { class: 'input input-xs', 'data-k': 'name', value: r.name, placeholder: 'Host, like 2024pm._domainkey.theirorg.ca', 'aria-label': 'Record host' }),
          h('input', { class: 'input input-xs', 'data-k': 'value', value: r.value, placeholder: 'Value', 'aria-label': 'Record value' }),
          h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': 'Remove this record', onclick: () => row.remove() }, icon('close', 12)));
        rows.append(row);
      };
      (s.records.length ? s.records : [undefined]).forEach((r) => recRow(r));
      const own = h('div', { class: 'cr-own' },
        h('div', { class: 'cr-form-grid' }, h('label', { class: 'cr-field' }, h('span', {}, 'Address'), h('span', { class: 'cr-addr' }, local, '@', domain))),
        h('h3', {}, 'DNS records for sending'),
        h('p', { class: 'muted small' }, mail.postmarkApi
          ? 'Save, then Get the records from Postmark. They add these at their registrar; then Check.'
          : 'Copy the DKIM and Return-Path records from the email service (Postmark: Sender signatures → Domains) into these rows, save, and Check once they’re added at the registrar. Setting POSTMARK_ACCOUNT_TOKEN lets Dashi fetch them for you.'),
        rows,
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => recRow() }, icon('plus', 12), 'Add a record'),
        checked ? h('ul', { class: 'cr-checks' }, checked.map((r) => h('li', { class: r.ok ? 'ok' : 'no' }, icon(r.ok ? 'check' : 'close', 12), `${r.type} ${r.name}`, r.ok ? '' : h('small', {}, r.found?.length ? ` found ${r.found.join(', ')}` : ' not found yet')))) : null);
      const syncOwn = () => { own.hidden = mode.value !== 'own'; };
      mode.addEventListener('change', syncOwn);
      syncOwn();
      const body = () => ({ fromName: fromName.value, replyTo: replyTo.value, mode: mode.value, local: local.value, domain: domain.value,
        records: [...rows.querySelectorAll('.cr-record')].map((r) => Object.fromEntries([...r.querySelectorAll('[data-k]')].map((i) => [i.dataset.k, i.value]))) });
      const statusChip = { none: chip('Dashi’s address', '#c9ced6'), pending: chip('Own domain: waiting on DNS', '#c7902a'), verified: chip('Own domain: verified', '#2f7d4f') }[s.status] ?? null;
      return [
        h('form', { class: 'cr-form', onsubmit: (e) => { e.preventDefault(); checked = null; show(() => call('PUT', `/api/admin/orgs/${orgId}/mail`, body())); } },
          h('h3', {}, 'How their email reads'),
          h('p', { class: 'muted small' }, 'Invitations to this organisation’s people go out under its name. Dashi’s own notices (passwords, billing) stay from Dashi.'),
          h('div', { class: 'cr-form-grid' }, h('label', { class: 'cr-field' }, h('span', {}, 'Sender name'), fromName), h('label', { class: 'cr-field' }, h('span', {}, 'Replies go to'), replyTo), h('label', { class: 'cr-field' }, h('span', {}, 'Send from'), mode)),
          own,
          h('div', { class: 'cr-mail-now' }, statusChip, h('span', { class: 'small' }, 'Now: ', h('code', {}, mail.sender.from), mail.sender.replyTo ? [' · reply-to ', h('code', {}, mail.sender.replyTo)] : null)),
          s.note ? h('p', { class: 'small muted' }, s.note) : null,
          mail.sending ? null : h('p', { class: 'small muted' }, 'No email service is set up on this server, so emails are written to the server log instead.'),
          h('div', { class: 'cr-form-actions' },
            s.mode === 'own' && mail.postmarkApi ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => show(() => call('POST', `/api/admin/orgs/${orgId}/mail/setup`)) }, icon('download', 13), 'Get the records from Postmark') : null,
            s.mode === 'own' && s.records.length ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => show(() => call('POST', `/api/admin/orgs/${orgId}/mail/check`)) }, icon('search', 13), 'Check DNS') : null,
            h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: async () => {
              try { const r = await call('POST', `/api/admin/orgs/${orgId}/mail/test`); uiAlert(r.logged ? `Written to the server log as from ${r.sender.from} (no email service here).` : `Sent to ${r.to} from ${r.sender.from}.`); } catch (err) { uiAlert(err.message); }
            } }, icon('mail', 13), 'Send me a test'),
            h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('check', 14), 'Save'))),
        WebDomains(web),
      ];
    }
    /** The custom domain workflow for one domain: what Dashi sees ticks itself, the rest you tick (the runbook's twelve steps). */
    function Checklist(d) {
      const c = d.checklist;
      if (!c) return null;
      return h('details', { class: 'cr-steps', open: !c.finished },
        h('summary', {}, `Checklist: ${c.done} of ${c.of}`, c.finished ? ' ✓' : ''),
        h('ol', {}, c.steps.map((s) => h('li', { class: `${s.done ? 'done' : ''}${s.optional ? ' optional' : ''}${c.next === s.id ? ' next' : ''}` },
          h('label', { title: s.help ?? '' },
            h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: s.done, disabled: !!s.auto,
              'aria-label': s.label, onchange: (e) => save(() => call('POST', `/api/admin/domains/${d.host}/steps`, { step: s.id, done: e.target.checked }), () => show()) }),
            h('span', {}, s.label, s.optional ? h('em', {}, ' (if needed)') : null)),
          h('small', { class: 'muted' }, s.auto ? 'Dashi' : s.done ? [s.by, s.at ? new Date(s.at).toLocaleDateString(locale()) : ''].filter(Boolean).join(' · ') : s.who),
          s.help && c.next === s.id ? h('p', { class: 'small muted' }, s.help) : null))));
    }
    function WebDomains(web) {
      const host = h('input', { class: 'input input-sm', placeholder: 'www.theirorg.ca', 'aria-label': 'A domain for their site' });
      return h('div', { class: 'cr-section' },
        h('h3', {}, 'Web domains'),
        h('p', { class: 'muted small' }, web.allowed ? `Their own addresses for Dashi. Each points at ${web.target}.` : `Their plan doesn’t include their own domain. You can still add one for a custom client; it points at ${web.target}.`),
        web.domains.length ? h('ul', { class: 'cr-domains' }, web.domains.map((d) => h('li', {},
          h('div', {}, h('strong', {}, d.host), ' ', chip(d.status, d.status === 'active' ? '#2f7d4f' : '#c7902a'), d.primary ? chip(d.status === 'active' ? 'main address' : 'main address, once live', '#3d6b8f') : null,
            d.status === 'active' ? chip(d.httpsAt ? 'HTTPS ✓' : d.cert === 'requested' || d.cert === 'pending' ? 'certificate pending' : 'HTTPS not checked', d.httpsAt ? '#2f7d4f' : '#c7902a') : null,
            d.note ? h('p', { class: 'small muted' }, d.note) : null,
            d.httpsNote ? h('p', { class: 'small muted' }, d.httpsNote) : null,
            d.records.length ? h('table', { class: 'table table-xs cr-dns' }, h('tbody', {}, d.records.map((r) => h('tr', {}, h('td', {}, r.type), h('td', {}, h('code', {}, r.name)), h('td', {}, h('code', {}, r.value)))))) : null,
            Checklist(d)),
          h('div', { class: 'row-actions' },
            d.status === 'active' ? h('button', { type: 'button', class: 'btn btn-xs', title: 'Visit the domain over HTTPS and check the certificate', onclick: () => save(() => call('POST', `/api/admin/domains/${d.host}/https`), () => show()) }, 'Check HTTPS') : null,
            d.status === 'active' && !d.primary ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => save(() => call('POST', `/api/admin/domains/${d.host}/primary`), () => show()) }, 'Make main') : null,
            d.status !== 'active' ? h('button', { type: 'button', class: 'btn btn-xs', onclick: () => show(() => call('POST', `/api/admin/domains/${d.host}/check`).then(() => call('GET', `/api/admin/orgs/${orgId}/mail`))) }, 'Check') : null,
            d.status !== 'active' ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: 'Switch it on without the DNS check', onclick: () => save(() => call('POST', `/api/admin/domains/${d.host}/activate`), () => show()) }, 'Switch on') : null,
            h('button', { type: 'button', class: 'btn btn-xs btn-ghost btn-error', onclick: async () => {
              if (await uiConfirm(`Remove ${d.host} from ${rec.org.name}? Visitors to it stop reaching Dashi.`, { ok: 'Remove' })) save(() => call('DELETE', `/api/admin/domains/${d.host}`), () => show());
            } }, 'Remove'))))) : h('p', { class: 'small muted' }, 'None yet.'),
        h('form', { class: 'cr-form-actions cr-add-domain', onsubmit: (e) => { e.preventDefault(); if (host.value.trim()) save(() => call('POST', `/api/admin/orgs/${orgId}/domains`, { host: host.value }), () => show()); } },
          host, h('button', { type: 'submit', class: 'btn btn-sm' }, icon('plus', 13), 'Add a domain')));
    }
    show();
    return holder;
  }

  function draw() {
    const view = { overview: Overview, people: People, profile: Profile, timeline: Timeline, billing: Billing, mail: Mail, ai: () => ClientAi({ orgId, call, plan: rec.plan.id, onChange }) }[current]();
    drawer.setBody(h('div', { class: 'cr' }, tabs(), view));
    drawer.setActions([
      h('a', { class: 'btn btn-sm btn-ghost', href: open(rec.org), target: '_blank', rel: 'noopener' }, icon('globe', 14), 'Open the organisation'),
      h('a', { class: 'btn btn-sm btn-ghost', href: `/api/admin/orgs/${orgId}/export` }, icon('download', 14), 'Export its data'),
    ]);
  }
  await load();
  return drawer;
}

/** The platform-wide billing log, with filters and a CSV download. */
export function BillingLog({ call, orgs }) {
  const org = h('select', { class: 'select select-sm', 'aria-label': 'Organisation' }, options([{ id: '', label: 'Every organisation' }, ...orgs.map((o) => ({ id: o.id, label: o.name }))], ''));
  const kind = h('select', { class: 'select select-sm', 'aria-label': 'What changed' }, options([{ id: '', label: 'Every change' }, ...Object.entries(BILLING_LABELS).map(([id, label]) => ({ id, label }))], ''));
  const csv = h('a', { class: 'btn btn-sm', href: '/api/admin/billing-log?format=csv' }, icon('download', 14), 'Download CSV');
  const body = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  const load = async () => {
    const qs = new URLSearchParams({ ...(org.value && { org: org.value }), ...(kind.value && { kind: kind.value }) });
    csv.href = `/api/admin/billing-log?${new URLSearchParams({ ...Object.fromEntries(qs), format: 'csv' })}`;
    try {
      const { rows } = await call('GET', `/api/admin/billing-log?${qs}`);
      body.replaceChildren(rows.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'table table-sm' },
        h('thead', {}, h('tr', {}, ['When', 'Organisation', 'What', 'Note', 'By'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', { class: 'small' }, fmtWhen(r.at)),
          h('td', {}, r.org_id ? h('a', { href: `#client/${r.org_id}` }, r.org_name ?? r.org_id) : (r.org_name ?? '—')),
          h('td', {}, billingLine(r)), h('td', { class: 'small' }, r.note ?? ''), h('td', { class: 'small' }, r.by_name ?? 'Stripe or the system')))))) : h('p', { class: 'muted' }, 'Nothing logged yet for this choice.'));
    } catch (err) { body.replaceChildren(h('p', { class: 'alert alert-error' }, err.message)); }
  };
  org.addEventListener('change', load);
  kind.addEventListener('change', load);
  load();
  return h('div', {},
    h('h2', {}, 'Billing log'),
    h('p', { class: 'muted small cc-lede' }, 'Every plan, status, own-limit, free-account and payment change, newest first. Changes you make here and payments from Stripe both land in it.'),
    h('div', { class: 'op-tools' }, org, kind, csv),
    body);
}
