import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { uiAlert, uiConfirm, uiForm } from '../ui/dialog.js';
import { KEY_MODES, mayHaveOwnKey, mayHaveTurnkey } from '../ai/proxy.js';

/**
 * The platform admin's AI controls (alpha 0.7, stage 2): whose Claude key
 * each client uses, and Dashi's own platform key. Keys go in here and are
 * sealed on the server; only their last four characters ever come back.
 *
 *   ClientAi({ orgId, call, plan, onChange })   the AI tab of a client record
 *   PlatformAi({ call, openClient })            Platform admin › AI
 *   AiRates({ call })                           the daily rates check and hand-set rates (alpha 0.10)
 */

const ENGINE_BAR = { anthropic: '#c96f4a', openai: '#2f7d6b', google: '#3d6bc4' };
const MODE_BAR = { platform: '#5a54c4', turnkey: '#2f7d4f', own: '#3d6b8f', off: '#8a8f98' };
const chip = (text, bar = '#c9ced6') => h('span', { class: 'cr-chip', style: `--bar:${bar}` }, text);
const keyInput = (label) => h('input', { class: 'input input-sm', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', 'aria-label': label });
const k = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n));

/** One client's key mode, key and permission to add their own. */
export function ClientAi({ orgId, call, plan, onChange = () => {} }) {
  const holder = h('div', { class: 'cr-section' }, h('p', { class: 'muted small' }, 'Loading…'));
  const show = async (fn) => {
    try { holder.replaceChildren(View(await (fn ? fn() : call('GET', `/api/admin/orgs/${orgId}/ai`)))); } catch (err) { uiAlert(err.message); }
  };
  const put = (body) => show(async () => { const r = await call('PUT', `/api/admin/orgs/${orgId}/ai`, body); onChange(); return r; });
  function View(s) {
    const eligible = mayHaveOwnKey(plan);
    const turnkeyOk = mayHaveTurnkey(plan);
    const mode = h('select', { class: 'select select-sm', 'aria-label': 'Whose key' },
      KEY_MODES.map((m) => h('option', { value: m.id, selected: m.id === s.mode, disabled: (m.id === 'turnkey' && !turnkeyOk) || (m.id === 'own' && !eligible) }, m.label)));
    const about = h('p', { class: 'muted small' });
    const sync = () => { about.textContent = KEY_MODES.find((m) => m.id === mode.value)?.about ?? ''; keyBox.hidden = !['turnkey', 'own'].includes(mode.value); };
    const key = keyInput('Their Claude key');
    const keyBox = h('div', { class: 'cr-form-grid' },
      h('label', { class: 'cr-field' }, h('span', {}, s.hasKey ? `Replace the key ending …${s.hint}` : 'Their Claude key'), key),
      h('p', { class: 'muted small' }, s.mode === 'turnkey' || mode.value === 'turnkey'
        ? 'Turnkey: make a workspace for them in your Anthropic Console, with its own key and monthly spend limit, and paste the key here.'
        : 'Their own key, from their Anthropic Console. You can also let them add it themselves.'));
    mode.addEventListener('change', sync);
    const allow = h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', checked: s.allowOwn, disabled: !eligible });
    queueMicrotask(sync);
    return h('div', {},
      h('form', { class: 'cr-form', onsubmit: (e) => { e.preventDefault(); put({ mode: mode.value, key: key.value.trim() || undefined, allowOwn: allow.checked }); } },
        h('h3', {}, 'Whose Claude key they use'),
        h('div', { class: 'cr-chips' }, chip(s.label, MODE_BAR[s.mode]), chip(`${s.providerName ?? 'Claude'} · ${s.model ?? ''}`, ENGINE_BAR[s.provider] ?? ENGINE_BAR.anthropic), s.hasKey ? chip(`Key …${s.hint}`, '#2f7d4f') : null,
          !s.key.ok ? chip('No AI now', '#b5483b') : chip('Mock answers for now', '#c7902a')),
        (s.key.why || !s.key.ok) && h('p', { class: 'small muted' }, s.key.why),
        h('div', { class: 'cr-form-grid' }, h('label', { class: 'cr-field' }, h('span', {}, 'Key mode'), mode)),
        about,
        keyBox,
        h('label', { class: 'cr-check' }, allow, h('span', {}, eligible ? 'Let their admin add their own keys and switch engine (Claude, Gemini or ChatGPT)' : 'Own keys and other engines are for Organization, Network and Custom plans')),
        s.usage && h('p', { class: 'small' }, `This month: ${s.usage.prompts} prompts, ${k(s.usage.used)} tokens`, s.usage.capped ? (s.usage.allowance ? ` of ${k(s.usage.allowance)} (${s.usage.pct}%)` : ', and the plan has no AI allowance') : ', no Dashi cap', ` · about US$${s.usage.cost.toFixed(2)} at list prices`, s.capUsd != null ? `, their own cap US$${s.capUsd.toFixed(2)}.` : '.'),
        h('p', { class: 'muted small' }, 'Their admin sees which key mode they use and their usage, never a key. Every change goes in the billing log. Gemini and ChatGPT run only on the organisation’s own key, which they add themselves; turnkey stays Claude.'),
        h('div', { class: 'cr-form-actions' },
          s.hasKey && h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-error', onclick: async () => {
            if (await uiConfirm('Remove this organisation’s key? It goes back to the platform key.', { ok: 'Remove' })) put({ clearKey: true, mode: 'platform' });
          } }, 'Remove the key'),
          h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('check', 14), 'Save'))));
  }
  show();
  return holder;
}

/** Dashi's own key, AI on or off across the platform, and every client's mode and use this month. */
/** @param {{ call: Function, openClient?: (id: string) => void }} p */
export function PlatformAi({ call, openClient = () => {} }) {
  const holder = h('div', {}, h('h2', {}, 'AI and keys'), h('p', { class: 'muted small' }, 'Loading…'));
  const show = async (fn) => {
    try { if (fn) await fn(); holder.replaceChildren(...View(await call('GET', '/api/admin/ai'))); } catch (err) { uiAlert(err.message); }
  };
  function View({ platform: p, orgs }) {
    const key = keyInput('The platform Claude key');
    const totals = orgs.reduce((t, o) => ({ n: t.n + o.month.n, tok: t.tok + o.month.tok, cost: t.cost + o.usage.cost }), { n: 0, tok: 0, cost: 0 });
    return [
      h('h2', {}, 'AI and keys'),
      h('p', { class: 'muted small cc-lede' }, 'Every organisation uses Dashi’s platform key unless you give it a turnkey or its own key in its client record. Prompts go through the Claude proxy, which checks and records them first. You see counts here, never what people wrote.'),
      h('div', { class: 'cc-grid' },
        h('form', { class: 'card cr-form', onsubmit: (e) => { e.preventDefault(); if (key.value.trim()) show(() => call('PUT', '/api/admin/ai', { key: key.value.trim() })); } },
          h('h3', {}, 'The platform key'),
          h('div', { class: 'cr-chips' }, p.hasKey ? chip(`Key …${p.hint}`, '#2f7d4f') : chip('No key yet', '#c7902a'), p.source === 'env' ? chip('From ANTHROPIC_API_KEY', '#3d6b8f') : null, p.enabled ? chip('AI on', '#2f7d4f') : chip('AI paused', '#b5483b')),
          h('label', { class: 'cr-field' }, h('span', {}, p.hasKey ? 'Replace it' : 'Paste a key from your Anthropic Console'), key),
          h('p', { class: 'muted small' }, 'Sealed on the server and never shown again. Set a monthly spend limit for it in the Anthropic Console too.'),
          h('div', { class: 'cr-form-actions' },
            p.source === 'saved' && h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-error', onclick: async () => { if (await uiConfirm('Remove the saved platform key?', { ok: 'Remove' })) show(() => call('PUT', '/api/admin/ai', { clearKey: true })); } }, 'Remove'),
            h('button', { type: 'button', class: `btn btn-sm ${p.enabled ? 'btn-ghost' : ''}`, onclick: async () => {
              if (!p.enabled || await uiConfirm('Pause AI for every organisation on the platform key? Turnkey and own-key clients carry on.', { ok: 'Pause' })) show(() => call('PUT', '/api/admin/ai', { enabled: !p.enabled }));
            } }, icon(p.enabled ? 'pause' : 'play', 13), p.enabled ? 'Pause AI' : 'Switch AI back on'),
            h('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, icon('check', 14), 'Save'))),
        h('div', { class: 'card' }, h('h3', {}, 'This month'),
          h('p', { class: 'ai-big' }, h('strong', {}, String(totals.n)), ' prompts · ', h('strong', {}, k(totals.tok)), ' tokens'),
          h('p', { class: 'muted small' }, `About US$${totals.cost.toFixed(2)} at list prices, all key modes and engines. On the platform key, each plan’s AI allowance warns its admin at 80% and stops at 100%; turnkey and own keys rely on their Anthropic spend limits.`))),
      h('table', { class: 'table table-sm cc-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Organisation'), h('th', {}, 'Plan'), h('th', {}, 'Key'), h('th', {}, 'Engine'), h('th', { class: 'num' }, 'Prompts'), h('th', { class: 'num' }, 'Tokens'), h('th', { class: 'num' }, 'Allowance'))),
        h('tbody', {}, orgs.map((o) => h('tr', {},
          h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => openClient(o.id) }, o.name)),
          h('td', {}, o.plan),
          h('td', {}, chip(o.label, MODE_BAR[o.mode]), o.hasKey ? ` …${o.hint}` : ''),
          h('td', {}, chip(o.providerName ?? 'Claude', ENGINE_BAR[o.provider] ?? ENGINE_BAR.anthropic)),
          h('td', { class: 'num' }, String(o.month.n)),
          h('td', { class: 'num' }, k(o.month.tok)),
          h('td', { class: 'num' }, !o.usage.capped ? '—' : o.usage.allowance ? chip(`${o.usage.pct}%`, o.usage.level === 'stop' ? '#b5483b' : o.usage.level === 'warn' ? '#c7902a' : '#2f7d4f') : 'none'))))),
      AiRates({ call }),
    ];
  }
  show();
  return holder;
}

const money = (v) => (v == null ? '—' : `$${v < 1 ? v.toFixed(2) : v.toFixed(2).replace(/\.00$/, '')}`);
const SOURCE_BAR = { checked: '#2f7d4f', hand: '#5a54c4', seed: '#c7902a' };
const SOURCE_LABEL = { checked: 'Checked', hand: 'Set by hand', seed: 'Seed (no check yet)' };

/** The daily rates check: today's price per model, where it came from, and a hand-set rate that wins. */
/** @param {{ call: Function }} p */
export function AiRates({ call }) {
  const holder = h('section', { class: 'card cr-section ai-rates' }, h('h3', {}, 'AI rates'), h('p', { class: 'muted small' }, 'Loading…'));
  const show = async (fn) => { try { holder.replaceChildren(...View(fn ? await fn() : await call('GET', '/api/admin/ai/rates'))); } catch (err) { uiAlert(err.message); } };
  const edit = async (model, r) => {
    const v = await uiForm({ title: `Set ${r.label} by hand`, message: 'A hand-set rate wins over the daily check until you clear it. US dollars per million tokens.', fields: [
      { name: 'in', label: 'Input', type: 'number', value: r.in, required: true, half: true },
      { name: 'out', label: 'Output', type: 'number', value: r.out, required: true, half: true },
      { name: 'sourceUrl', label: 'Where it is published (https link)', value: r.source === 'hand' ? r.sourceUrl ?? '' : '', required: true, placeholder: 'https://…' },
      { name: 'note', label: 'Note (optional)', value: r.note ?? '' },
    ] });
    if (v) show(() => call('PUT', '/api/admin/ai/rates', { model, ...v }));
  };
  function View(d) {
    const run = d.lastRun;
    const look = run?.needsLook ?? [];
    const byProvider = d.providers.map((p) => ({ ...p, rows: Object.entries(d.rates).filter(([, r]) => r.provider === p.id) }));
    return [
      h('div', { class: 'cr-form-actions' }, h('h3', { style: 'margin-right:auto' }, 'AI rates'),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => show(() => call('POST', '/api/admin/ai/rates/check')) }, icon('history', 13), 'Check now')),
      h('p', { class: 'muted small' }, 'Once a day Dashi reads the ', h('a', { href: d.source.url, target: '_blank', rel: 'noopener' }, d.source.name),
        ' (community-kept, updated often) and keeps a dated price for every model orgs can pick. A price that moves more than 5x in a day, or vanishes, is held back for you to look at. Each answer’s cost is worked out with the rate of its day.'),
      h('div', { class: 'cr-chips' },
        run ? chip(run.ok ? `Last check ${run.day}: ${run.note}` : `Last check ${run.day} failed`, run.ok ? '#2f7d4f' : '#b5483b') : chip('Not checked yet', '#c7902a'),
        look.length ? chip(`${look.length} need a look`, '#b5483b') : null,
        d.usdCad ? chip(`US$1 = C$${d.usdCad.toFixed(4)} (Bank of Canada)`, '#3d6b8f') : null),
      run && !run.ok && h('p', { class: 'small ai-err' }, run.note),
      look.length > 0 && h('ul', { class: 'small' }, look.map((x) => h('li', {}, `${x.model}: ${x.why}${x.to ? ` (${money(x.from.in)}/${money(x.from.out)} to ${money(x.to.in)}/${money(x.to.out)})` : ''}`))),
      h('table', { class: 'table table-sm cc-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Model'), h('th', { class: 'num' }, 'Input $/M'), h('th', { class: 'num' }, 'Output $/M'), h('th', {}, 'Source'), h('th', {}, ''))),
        h('tbody', {}, byProvider.flatMap((p) => [
          h('tr', { class: 'cc-group' }, h('th', { colspan: '5' }, p.name, ' · ', h('a', { href: p.pricing, target: '_blank', rel: 'noopener', class: 'small' }, 'official prices'))),
          ...p.rows.map(([model, r]) => h('tr', {},
            h('td', {}, r.label, h('div', { class: 'muted small' }, model)),
            h('td', { class: 'num' }, money(r.in)),
            h('td', { class: 'num' }, money(r.out)),
            h('td', {}, chip(SOURCE_LABEL[r.source], SOURCE_BAR[r.source]), ' ', h('span', { class: 'muted small' }, r.day ?? ''), r.source === 'hand' && r.sourceUrl ? h('div', {}, h('a', { href: r.sourceUrl, target: '_blank', rel: 'noopener', class: 'small' }, 'source')) : null),
            h('td', { class: 'num' },
              h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => edit(model, r) }, 'Set by hand'),
              r.source === 'hand' && h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => show(() => call('PUT', '/api/admin/ai/rates', { model, clear: true })) }, 'Clear')))),
        ]))),
      d.changes.length > 0 && h('div', {}, h('h4', {}, 'Changed in the last 14 days'),
        h('ul', { class: 'small' }, d.changes.map((c) => h('li', {}, `${c.day}: ${c.label} ${money(c.from.in)}/${money(c.from.out)} to ${money(c.to.in)}/${money(c.to.out)}`)))),
    ];
  }
  show();
  return holder;
}
