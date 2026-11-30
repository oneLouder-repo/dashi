/**
 * The Weave block's editor in Teach (final AI stage 7). Claude is open to the
 * wild here: what learners type leaves the course. So the editor says so
 * first, in plain words, and the block runs only once the author has ticked
 * that they understand, the weave is a version an AI lead signed off, the
 * course's switch is on and it has runs left; an open course needs the AI
 * lead to sign it off again. See src/ai/weaveGate.js.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { isSigned, teachGate, isOpenCourse, courseAi, LEARNER_NOTICE, RUN_CAP_DEFAULT } from '../ai/weaveGate.js';

const asksOf = (w) => (w?.patch?.blocks ?? []).reduce((n, b) => n + (b.type === 'claude' ? 1 : b.type === 'agree' ? Math.min(5, Math.max(2, Number(b.params?.n) || 3)) : 0), 0);

/**
 * @param {any} c the cartridge  @param {any} b the block  @param {(patch: any, note?: string) => void} set
 * @param {{ canEdit: boolean, weaves: any[] | null, lead: boolean, me: string | null, setCourse: (ai: any, note: string) => void, aiHref?: string | null }} o
 */
export function WeaveField(c, b, set, { canEdit, weaves, lead, me, setCourse, aiHref = null }) {
  const s = b.settings ?? {};
  const w = s.weave ?? null;
  const put = (patch, note) => set({ settings: { ...s, ...patch } }, note);
  const signed = (weaves ?? []).filter(isSigned);
  const newer = w && signed.find((x) => x.id === w.id && x.hash !== w.hash);
  const ai = courseAi(c);
  const gate = teachGate(b, c, { runs: 0 });
  const open = isOpenCourse(c);

  return [
    h('section', { class: 'tc-fsec tc-weave-warn', role: 'note' },
      h('h4', {}, icon('warn', 14), 'Claude is open to the wild here'),
      h('p', {}, 'What learners type in this block leaves your course. It goes through the weave below and on to Claude, an AI made by Anthropic, through Dashi’s proxy. Dashi masks personal details first, checks it, and records it; Anthropic does not train on it. But learners can type anything, and Claude can answer anything, so think of it as a door to the outside, not a page in your course.'),
      h('ul', {},
        h('li', {}, 'Learners see a notice before they type (below), and can choose not to use it.'),
        h('li', {}, 'Names, emails, phone numbers and the like are always masked before anything is sent.'),
        h('li', {}, `The whole course has a cap on Claude asks, and an off switch you can use any time.`),
        h('li', {}, 'On an open course, or a cart shared in the Lyceum, an AI lead must sign it off again.'))),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('flow', 14), 'The weave'),
      signed.length || w
        ? h('select', { class: 'select select-sm', disabled: !canEdit, 'aria-label': 'Weave', onchange: (e) => { const pick = signed.find((x) => x.id === e.target.value); put({ weave: pick ? structuredClone(pick) : null, openOk: null }, pick ? `Using “${pick.name}”` : 'No weave'); } },
          h('option', { value: '' }, 'Pick a signed-off weave…'),
          w && !signed.some((x) => x.id === w.id) && h('option', { value: w.id, selected: true }, `${w.name} (the copy in this block)`),
          signed.map((x) => h('option', { value: x.id, selected: w?.id === x.id }, x.name)))
        : h('p', { class: 'small muted' }, weaves == null ? 'You can’t see the AI plugin’s weaves from here. Ask your AI lead to sign one off, or someone with the AI plugin to set this block up.' : 'No signed-off weaves yet. Save a pipe as a weave in AI › Pipes, and ask your AI lead to sign it off in AI › Weaves.', aiHref && [' ', h('a', { href: aiHref }, 'AI › Weaves')]),
      w && h('p', { class: 'small' }, w.purpose || 'No purpose written.', ` Each learner’s turn asks Claude ${asksOf(w) === 1 ? 'once' : `${asksOf(w)} times`}.`,
        isSigned(w) ? ' This block keeps a copy of the signed version, so later changes to the weave don’t reach learners until you pick them up.' : ' This copy is not a signed-off version, so it won’t run.'),
      newer && canEdit && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => put({ weave: structuredClone(newer), openOk: null }, 'Using the newer signed version') }, icon('refresh', 12), 'Use the newer signed version')),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('check', 14), 'You, the author'),
      h('label', { class: 'lx-check tc-weave-ack' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!s.ack, onchange: (e) => put({ ack: e.target.checked, ackBy: e.target.checked ? me : null, ackAt: e.target.checked ? new Date().toISOString() : null }, e.target.checked ? 'Thanks: noted that you understand' : 'Tick taken back: the block won’t run') }),
        h('span', {}, h('b', {}, 'I understand learners’ text goes to Claude'), ', outside this course, and I’ll tell learners how it is used.')),
      h('label', { class: 'lx-field' }, h('span', {}, 'What learners see before they type'),
        h('p', { class: 'tc-weave-notice' }, LEARNER_NOTICE),
        h('textarea', { class: 'textarea textarea-sm', rows: 2, disabled: !canEdit, placeholder: 'Add a line of your own (optional): what it’s for, and what to try.', onchange: (e) => put({ notice: e.target.value }) }, s.notice ?? ''),
        h('small', {}, 'The standard notice always shows; your line goes under it.'))),
    open && h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('globe', 14), 'Open course'),
      w && s.openOk?.hash === w.hash
        ? h('p', { class: 'small' }, icon('seal', 12), ' Signed off for open use by an AI lead.', lead && canEdit ? [' ', h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => put({ openOk: null }, 'Open-use sign-off taken back') }, 'Take back')] : null)
        : h('p', { class: 'small' }, 'This course is open to anyone, so the weave stays off here until an AI lead signs it off again for open use.',
          lead && canEdit && w && isSigned(w) ? [' ', h('button', { type: 'button', class: 'btn btn-xs btn-primary', onclick: () => put({ openOk: { by: me, at: new Date().toISOString(), hash: w.hash } }, 'Signed off for open use') }, icon('seal', 12), 'Sign off for open use')] : null)),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('settings', 14), 'For the whole course'),
      h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', disabled: !canEdit, checked: !ai.off, onchange: (e) => setCourse({ ...ai, off: !e.target.checked }, e.target.checked ? 'Claude is on for this course' : 'Claude is off for this course: every Weave block stops') }),
        h('span', {}, ai.off ? 'Claude is off for this course' : 'Claude is on for this course')),
      h('label', { class: 'lx-field' }, h('span', {}, 'Claude asks for the whole course'),
        h('input', { type: 'number', min: '0', class: 'input input-sm', disabled: !canEdit, value: String(c.ai?.cap ?? RUN_CAP_DEFAULT), onchange: (e) => setCourse({ ...ai, cap: Math.max(0, Number(e.target.value) || 0) }, 'Cap saved') }),
        h('small', {}, 'Dashi’s server counts every ask from this course’s Weave blocks and stops at the cap. It also counts against your organisation’s AI allowance.'))),
    h('section', { class: `tc-fsec tc-weave-gate ${gate.ok ? 'ok' : 'wait'}` },
      h('h4', {}, icon(gate.ok ? 'check' : 'lock', 14), gate.ok ? 'Ready: learners can use it' : 'Not running yet'),
      !gate.ok && h('ul', {}, gate.problems.map((p) => h('li', {}, p.text, p.who === 'lead' ? ' (an AI lead)' : '')))),
  ].filter(Boolean);
}

/** What learners see, in the tray's preview. */
export function WeavePreview(b) {
  return h('div', { class: 'lx-stack' },
    h('p', { class: 'ln-ai-notice' }, icon('info', 13), ' ', LEARNER_NOTICE),
    b.settings?.notice && h('p', {}, b.settings.notice),
    h('textarea', { class: 'textarea textarea-sm', rows: 3, disabled: true, placeholder: 'Learners type here…' }),
    h('button', { type: 'button', class: 'btn btn-sm', disabled: true }, icon('flow', 13), 'Send to Claude'));
}
