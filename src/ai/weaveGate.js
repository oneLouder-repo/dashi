import { t } from '../i18n/index.js';
/**
 * The weave rules that need no pipes: fingerprints, sign-off and the Teach
 * gate. Kept free of other imports so the server (server/ai.js) and the
 * Lyceum can use them too. See src/ai/weaves.js for what a weave is.
 */

/** A short fingerprint of a text (djb2, as the rack's hashOf). */
const hashText = (tt) => { let x = 5381; for (const c of String(tt)) x = ((x << 5) + x + c.charCodeAt(0)) | 0; return (x >>> 0).toString(36); };

/** The parts of a patch that change what it does: block types, params and pipes. Not positions, the scenario or what a box has explored. */
function shapeOf(patch) {
  const blocks = (patch?.blocks ?? []).map((b) => {
    const params = { ...(b.params ?? {}) };
    if (b.type === 'box') delete params.explored;
    if (b.type === 'note') return null;
    return { id: b.id, type: b.type, params };
  }).filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
  const pipes = (patch?.pipes ?? []).map((p) => `${p.from}>${p.to}`).sort();
  return JSON.stringify({ blocks, pipes });
}
export const weaveHash = (patch) => hashText(shapeOf(patch));

export const isSigned = (w) => !!(w?.signedBy && w.signedHash && w.signedHash === w.hash && w.hash === weaveHash(w.patch));


/* ------------------------------------------------------------ Teach */

export const RUN_CAP_DEFAULT = 200;
export const LEARNER_NOTICE = 'What you type here goes to Claude, an AI made by Anthropic, through Dashi. Personal details are masked first, and your words are recorded with the course. Please don’t share anything private about yourself or anyone else. A person reads and owns what comes back; check it before you rely on it.';

/** A course on the open web: an Open offering, or a cart that came from the Lyceum. */
export const isOpenCourse = (c) => c?.kind === 'open' || !!c?.adaptedFrom?.lyceumId || !!c?.lyceum?.shared;

/** The course's AI settings. A cartridge keeps { ai: { off, cap } }. */
export const courseAi = (c) => ({ off: !!c?.ai?.off, cap: Math.max(0, Number(c?.ai?.cap ?? RUN_CAP_DEFAULT)) });

/**
 * Can this Weave block run? → { ok, problems: [{ id, text, who }] }
 * who is the person who can fix it: 'author', 'lead' (an AI lead) or 'course'.
 */
export function teachGate(block, course, { runs = 0 } = {}) {
  const s = block?.settings ?? {};
  const w = s.weave;
  const problems = [];
  const add = (id, text, who) => problems.push({ id, text, who });
  const ai = courseAi(course);
  if (!w) add('pick', 'Pick a weave for this block.', 'author');
  else if (!isSigned(w)) add('signed', 'This version of the weave isn’t signed off by an AI lead.', 'lead');
  if (!s.ack) add('ack', 'The author hasn’t ticked “I understand learners’ text goes to Claude”.', 'author');
  if (ai.off) add('off', 'Claude is switched off for this course.', 'course');
  if (runs >= ai.cap) add('cap', `This course has used all ${ai.cap} of its Claude runs.`, 'course');
  if (w && isOpenCourse(course) && s.openOk?.hash !== w.hash) add('open', 'This is an open course: an AI lead must sign the weave off again for open use.', 'lead');
  return { ok: problems.length === 0, problems };
}

/** The issues Teach's checks show for a Weave block (all but the run cap stop publishing). */
export function weaveIssues(block, course) {
  return teachGate(block, course, { runs: 0 }).problems.filter((p) => p.id !== 'off');
}

/** How a Weave block travels to the Lyceum: the weave goes only with an open-use sign-off, and the author's tick never does. */
export function weaveForLyceum(settings = {}) {
  const w = settings.weave;
  const ok = w && settings.openOk?.hash === w.hash && isSigned(w);
  return ok ? { weave: w, openOk: settings.openOk, notice: settings.notice } : { notice: settings.notice };
}

/* ------------------------------------------------------------ command box and rack */

/** A weave the command box can offer: "weave <name>: your words". → { id, name, words: [..], purpose } */
export const helperOf = (w) => ({ id: w.id, name: w.name, purpose: w.purpose, words: String(w.name).toLowerCase().split(/\s+/).filter((x) => x.length > 2) });

/** Which helpers a command line asks for. → { weave, text } or null. Matches "weave <name>: text" or "<name>: text". */
export function matchHelper(line, weaves) {
  const m = String(line ?? '').match(/^\s*(?:weave\s+)?(.+?)\s*[:—–-]\s+(.+)$/i);
  if (!m) return null;
  const key = m[1].toLowerCase().replace(/^weave\s+/, '').trim();
  const w = weaves.find((x) => x.name.toLowerCase() === key) ?? (/^weave\s/i.test(line) ? weaves.find((x) => x.name.toLowerCase().startsWith(key)) : null);
  return w ? { weave: w, text: m[2].trim() } : null;
}

/** The weaves that may be used: signed, and switched on for that use. */
export const usable = (weaves, use) => Object.values(weaves ?? {}).filter((w) => isSigned(w) && (use === 'teach' || w[use]));

/**
 * The command box's helper packs: an intent per call, for the weaves an org
 * switched on for it. It doesn't send anything: it opens the weave on the
 * Pipes canvas with what was typed, and a person presses Play.
 * @param {() => any} weavesNow  @param {(text: string, w: any) => string} hrefFor
 */
export function weaveIntents(weavesNow, hrefFor) {
  return [{ id: 'weave', label: t('ai.weaveGate.weave'), icon: 'flow',
    test: (_f, q) => matchHelper(q, usable(weavesNow(), 'helper')),
    run: (_c, { weave, text }) => [{ type: 'list', title: t('ai.auto.weaveGate.weave', { name: weave.name }), action: true,
      items: [{ label: t('ai.weaveGate.openWithYourWords', { name: weave.name }), sub: `${weave.purpose ? `${weave.purpose} ` : ''}Opens on the Pipes canvas; nothing goes to Claude until you press Play.`, icon: 'flow', href: hrefFor(text, weave) }],
      note: t('ai.tpl.yourWords', { text: text.length > 90 ? `${text.slice(0, 90)}…` : text }) }] }];
}
