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
import { t } from '../i18n/index.js';

const asksOf = (w) => (w?.patch?.blocks ?? []).reduce((n, b) => n + (['claude', 'chatgpt', 'gemini'].includes(b.type) ? 1 : b.type === 'agree' ? Math.min(5, Math.max(2, Number(b.params?.n) || 3)) : 0), 0);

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
      h('h4', {}, icon('warn', 14), t('learn.weaveField.claudeIsOpenToThe')),
      h('p', {}, t('learn.weaveField.whatLearnersTypeInThis')),
      h('ul', {},
        h('li', {}, t('learn.weaveField.learnersSeeANoticeBefore')),
        h('li', {}, t('learn.weaveField.namesEmailsPhoneNumbersAnd')),
        h('li', {}, t('learn.weaveField.theWholeCourseHasA')),
        h('li', {}, t('learn.weaveField.onAnOpenCourseOr')))),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('flow', 14), t('learn.weaveField.theWeave')),
      signed.length || w
        ? h('select', { class: 'select select-sm', disabled: !canEdit, 'aria-label': t('learn.weaveField.weave'), onchange: (e) => { const pick = signed.find((x) => x.id === e.target.value); put({ weave: pick ? structuredClone(pick) : null, openOk: null }, pick ? t('learn.weaveField.using', { name: pick.name }) : t('learn.weaveField.noWeave')); } },
          h('option', { value: '' }, t('learn.weaveField.pickASignedOffWeave')),
          w && !signed.some((x) => x.id === w.id) && h('option', { value: w.id, selected: true }, t('learn.weaveField.theCopyInThisBlock', { name: w.name })),
          signed.map((x) => h('option', { value: x.id, selected: w?.id === x.id }, x.name)))
        : h('p', { class: 'small muted' }, weaves == null ? t('learn.weaveField.youCantSeeTheAi') : t('learn.weaveField.noSignedOffWeavesYet'), aiHref && [' ', h('a', { href: aiHref }, t('learn.weaveField.aiWeaves'))]),
      w && h('p', { class: 'small' }, w.purpose || t('learn.weaveField.noPurposeWritten'), ' ', t('learn.weaveField.eachTurnAsks', { n: asksOf(w) }),
        isSigned(w) ? t('learn.weaveField.thisBlockKeepsACopy') : t('learn.weaveField.thisCopyIsNotA')),
      newer && canEdit && h('button', { type: 'button', class: 'btn btn-xs', onclick: () => put({ weave: structuredClone(newer), openOk: null }, t('learn.weaveField.usingTheNewerSignedVersion')) }, icon('refresh', 12), t('learn.weaveField.useTheNewerSignedVersion'))),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('check', 14), t('learn.weaveField.youTheAuthor')),
      h('label', { class: 'lx-check tc-weave-ack' }, h('input', { type: 'checkbox', class: 'checkbox checkbox-sm', disabled: !canEdit, checked: !!s.ack, onchange: (e) => put({ ack: e.target.checked, ackBy: e.target.checked ? me : null, ackAt: e.target.checked ? new Date().toISOString() : null }, e.target.checked ? t('learn.weaveField.thanksNotedThatYouUnderstand') : t('learn.weaveField.tickTakenBackTheBlock')) }),
        h('span', {}, h('b', {}, t('learn.weaveField.iUnderstandLearnersTextGoes')), t('learn.weaveField.outsideThisCourseAndIll'))),
      h('label', { class: 'lx-field' }, h('span', {}, t('learn.weaveField.whatLearnersSeeBeforeThey')),
        h('p', { class: 'tc-weave-notice' }, LEARNER_NOTICE),
        h('textarea', { class: 'textarea textarea-sm', rows: 2, disabled: !canEdit, placeholder: t('learn.weaveField.addALineOfYour'), onchange: (e) => put({ notice: e.target.value }) }, s.notice ?? ''),
        h('small', {}, t('learn.weaveField.theStandardNoticeAlwaysShows')))),
    open && h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('globe', 14), t('learn.weaveField.openCourse')),
      w && s.openOk?.hash === w.hash
        ? h('p', { class: 'small' }, icon('seal', 12), t('learn.weaveField.signedOffForOpenUse'), lead && canEdit ? [' ', h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onclick: () => put({ openOk: null }, t('learn.weaveField.openUseSignOffTaken')) }, t('learn.weaveField.takeBack'))] : null)
        : h('p', { class: 'small' }, t('learn.weaveField.thisCourseIsOpenTo'),
          lead && canEdit && w && isSigned(w) ? [' ', h('button', { type: 'button', class: 'btn btn-xs btn-primary', onclick: () => put({ openOk: { by: me, at: new Date().toISOString(), hash: w.hash } }, t('learn.weaveField.signedOffForOpenUse2')) }, icon('seal', 12), t('learn.weaveField.signOffForOpenUse'))] : null)),
    h('section', { class: 'tc-fsec' },
      h('h4', {}, icon('settings', 14), t('learn.weaveField.forTheWholeCourse')),
      h('label', { class: 'lx-check' }, h('input', { type: 'checkbox', class: 'toggle toggle-sm', disabled: !canEdit, checked: !ai.off, onchange: (e) => setCourse({ ...ai, off: !e.target.checked }, e.target.checked ? t('learn.weaveField.claudeIsOnForThis') : t('learn.weaveField.claudeIsOffForThis2')) }),
        h('span', {}, ai.off ? t('learn.weaveField.claudeIsOffForThis') : t('learn.weaveField.claudeIsOnForThis'))),
      h('label', { class: 'lx-field' }, h('span', {}, t('learn.weaveField.claudeAsksForTheWhole')),
        h('input', { type: 'number', min: '0', class: 'input input-sm', disabled: !canEdit, value: String(c.ai?.cap ?? RUN_CAP_DEFAULT), onchange: (e) => setCourse({ ...ai, cap: Math.max(0, Number(e.target.value) || 0) }, t('learn.weaveField.capSaved')) }),
        h('small', {}, t('learn.weaveField.dashisServerCountsEveryAsk')))),
    h('section', { class: `tc-fsec tc-weave-gate ${gate.ok ? 'ok' : 'wait'}` },
      h('h4', {}, icon(gate.ok ? 'check' : 'lock', 14), gate.ok ? t('learn.weaveField.readyLearnersCanUseIt') : t('learn.weaveField.notRunningYet')),
      !gate.ok && h('ul', {}, gate.problems.map((p) => h('li', {}, p.text, p.who === 'lead' ? t('learn.weaveField.anAiLead') : '')))),
  ].filter(Boolean);
}

/** What learners see, in the tray's preview. */
export function WeavePreview(b) {
  return h('div', { class: 'lx-stack' },
    h('p', { class: 'ln-ai-notice' }, icon('info', 13), ' ', LEARNER_NOTICE),
    b.settings?.notice && h('p', {}, b.settings.notice),
    h('textarea', { class: 'textarea textarea-sm', rows: 3, disabled: true, placeholder: t('learn.weaveField.learnersTypeHere') }),
    h('button', { type: 'button', class: 'btn btn-sm', disabled: true }, icon('flow', 13), t('learn.weaveField.sendToClaude')));
}
