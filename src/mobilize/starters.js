/**
 * Output starters (Mobilize stage 3): a first draft of an output, built from
 * the knowledge object, for a person to finish in the plugin that makes it.
 * Mobilize keeps the draft on the output (`output.draft`); it never writes
 * another plugin's document. Copy it across, or open that plugin.
 *
 * Starters are plain Markdown, written to be cut, not padded: the object's
 * own words, laid out the way each kind of output usually runs.
 */
import { audienceLabel, outputById } from './model.js';

const firstSentence = (t) => (t ?? '').split(/(?<=[.!?])\s/)[0] ?? '';
const lines = (...xs) => xs.flat().filter((x) => x != null && x !== false).join('\n');

/**
 * @param {any} o  the knowledge object
 * @param {any} x  the output
 * @param {{ sourceTitle?: (id: string) => string, staffName?: (id: string) => string | null, org?: string }} [ctx]
 */
export function starterFor(o, x, ctx = {}) {
  const auds = (x.audienceIds ?? []).map((id) => o.audiences.find((a) => a.id === id)).filter(Boolean);
  const forWho = auds.length ? auds : o.audiences;
  const who = forWho.map((a) => a.who || audienceLabel(a.group));
  const uses = forWho.map((a) => a.use).filter(Boolean);
  const sources = o.evidence.sources.map((id) => ctx.sourceTitle?.(id)).filter(Boolean);
  const from = [o.evidence.from, ...sources].filter(Boolean);
  const voice = o.messengers.filter((m) => !auds.length || (m.for ?? []).some((f) => auds.some((a) => a.id === f))).map((m) => (m.staffId && ctx.staffName?.(m.staffId)) || m.name);
  const title = x.title || o.title;
  const ask = uses[0] ?? 'Tell us what you do with this.';
  const held = o.consent.share === 'held' || o.consent.ocap;
  const care = held ? '> Held knowledge: check every line with its holders before it goes anywhere.' : o.consent.share === 'internal' ? '> Internal: for our own staff only.' : null;
  switch (x.kind) {
    case 'brief': return lines(`# ${title}`, '', care, care && '', `**${o.message}**`, '', '## Why it matters', o.summary || '_Two or three sentences of context._', '',
      '## What you can do', ...uses.map((u) => `- ${u}`), uses.length ? null : '- _One concrete next step._', '', '## Where this comes from', ...from.map((f) => `- ${f}`), from.length ? null : '- _The study, project or practice behind it._', '',
      `_For ${who.join(', ').toLowerCase() || 'our partners'}. ${o.effect.signs ? `We'll know it helped if ${o.effect.signs.replace(/^./, (c) => c.toLowerCase())}` : ''}_`);
    case 'posts': return lines(`# ${title}: three posts`, '', care, care && '',
      `1/ ${o.message}`, '', `2/ ${firstSentence(o.summary) || 'Why it matters, in one line.'}`, '', `3/ ${ask} ${o.effect.hoped ? `We're hoping for: ${o.effect.hoped.replace(/^./, (c) => c.toLowerCase())}` : ''}`.trim(), '',
      '_Keep each under 280 characters. Add one image or chart, with alt text._');
    case 'episode': return lines(`# ${title}: episode outline`, '', care, care && '', `**Voices:** ${voice.join(', ') || '_who carries this best_'}`, `**For:** ${who.join(', ') || '_listeners_'}`, '',
      '1. **Cold open (30 s):** a moment from the work that shows the finding, in someone’s own words.', `2. **The idea (2 min):** ${o.message}`, `3. **The story (8 min):** ${o.summary || 'how this came to be known'}`,
      `4. **What it means for you (4 min):** ${uses.join('; ') || 'what a listener could do'}`, '5. **Close (1 min):** one question for listeners to send back.', '', '_Record the answers that come back as stories of use._');
    case 'talk': return lines(`# ${title}`, '', care, care && '', '_Conference talk, about 12 minutes._', '', `**Abstract (150 words):** ${o.message} ${o.summary}`.trim(), '',
      '1. The problem, and who it matters to', `2. What we found: ${o.message}`, `3. How we know: ${from.join('; ') || 'methods and sources'}`, `4. What it changes: ${o.effect.hoped || 'implications'}`, '5. What we are still learning', '',
      `**Strength of evidence:** ${o.strength}. Say so plainly on the slide.`);
    case 'poster': return lines(`# ${title}`, '', care, care && '', '| Panel | Content |', '|---|---|', `| The question | ${o.title} |`, `| What we found | ${o.message} |`, `| How | ${from.join('; ') || '_methods_'} |`, `| So what | ${o.effect.hoped || '_implications_'} |`, `| Get involved | ${ask} |`);
    case 'paper': return lines(`# ${title}`, '', care, care && '', '## Abstract', `${o.message} ${o.summary}`.trim(), '', '## Introduction', '_The gap this addresses._', '', '## Context and methods', ...from.map((f) => `- ${f}`), '', '## Findings', o.message, '', '## Discussion', o.effect.hoped || '_What this means, and its limits._', '', '## References', ...sources.map((s) => `- ${s}`));
    case 'module': return lines(`# ${title}: module outline`, '', care, care && '', `**Learners:** ${who.join(', ') || '_who_'}`, `**By the end, they can:** ${uses[0] ?? '_one thing they can do_'}`, '',
      '1. **Notice (experience):** start from what learners already do. A short prompt or activity.', `2. **Make sense (reflect):** ${o.message}`, `3. **Connect (conceptualize):** ${o.summary || 'the idea behind it'}`, '4. **Try it (experiment):** a small task to use it this week.', '',
      '_Four beats, after Kolb. Gather behaviour and results as stories of use, not quizzes._');
    case 'story': return lines(`# ${title}`, '', care, care && '', '**Before:** _what things were like_', `**What happened:** ${o.message}`, '**After:** _what changed, in their words_', '', '_Ask permission before naming anyone. Children and families: first names or none._');
    case 'report': return lines(`## ${title}`, '', care, care && '', `**What we learned:** ${o.message}`, '', `**Who it reached:** ${o.audiences.map((a) => a.who || audienceLabel(a.group)).join(', ')}.`, '',
      `**What came back:** ${o.uptake.length ? o.uptake.slice(-3).map((u) => u.text).join(' ') : '_Nothing logged yet._'}`, '', `**What we will do next:** ${o.reviews.at(-1)?.change || '_From the last review._'}`);
    case 'session': return lines(`# ${title}: session plan`, '', care, care && '', `**For:** ${who.join(', ') || '_who_'} · **Led by:** ${voice.join(', ') || '_who_'} · **60 minutes**`, '',
      '- 0–10: Welcome, and what people already do', `- 10–25: The idea: ${o.message}`, '- 25–45: Try it, in small groups', '- 45–55: What would you do differently on Monday?', '- 55–60: One thing to send back to us', '', '_Log what comes back on the object, under Listening._');
    default: return lines(`# ${title}`, '', o.message);
  }
}

/** The plugin and label an output's draft is finished in. */
export const finishIn = (x) => outputById[x.kind] ?? null;
