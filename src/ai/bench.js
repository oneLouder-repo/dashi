import { h } from '../ui/dom.js';
import { svg } from '../core/svg.js';
import { icon } from '../ui/icons.js';
import { AskClaude } from './askUi.js';
import { CATALOGUE, SECTOR_PROFILES, indexPack, parseOntology, tagAll, sectorGuard, scopeCheck, drift, groundedPrompt, ontologyPicture } from './ontology.js';
import { locale } from '../i18n/index.js';

/**
 * The ontology bench (NS AI sandbox, testing and dev): plug ontologies in,
 * try a prompt, and see which concepts the prompt and Claude's answer touch.
 * A sector profile (law office, health clinic) adds its guard before the
 * prompt goes and its scope check when the answer comes back.
 *
 *   OntologyBench({ question: () => string, setQuestion(text), profile?: 'law' | 'health' | 'education' | 'small-business' | 'nonprofit' | 'municipal' | '' })  →  element
 *
 * Your own files stay in this browser. Nothing here is legal or medical advice.
 */
const STORE = 'dashi.ns-bench.v1';
const OWN = 'dashi.ns-bench.own.v1';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const COLOURS = { prompt: '#1f8a70', answer: '#7a5cff', both: '#1d1d1f', path: '#c3c3c8' };
const cache = new Map();

async function packOf(id, own) {
  if (cache.has(id)) return cache.get(id);
  const entry = CATALOGUE.find((c) => c.id === id);
  const raw = entry?.load ? await entry.load() : own.find((p) => p.id === id);
  const ix = raw ? indexPack(raw) : null;
  if (ix) cache.set(id, ix);
  return ix;
}

export function OntologyBench({ question, setQuestion, profile = '' }) {
  const saved = read(STORE, {});
  const own = read(OWN, []);
  const st = { profile: saved.profile ?? profile ?? '', on: saved.on ?? null };
  const defaults = () => new Set([...(SECTOR_PROFILES[st.profile]?.packs ?? ['dpv-pd']), ...own.map((p) => p.id)]);
  let on = new Set(st.on ?? defaults());
  const save = () => write(STORE, { profile: st.profile, on: [...on] });
  let last = null;

  const packsBox = h('div', { class: 'nsx-packs' });
  const examplesBox = h('div', { class: 'nsx-examples' });
  const readOut = h('div', { class: 'nsx-bench-out', 'aria-live': 'polite' });
  const answerOut = h('div', { class: 'nsx-bench-answer' });
  const fileNote = h('p', { class: 'nsx-note' });

  const profileSel = h('select', { class: 'select select-xs', 'aria-label': 'Sector profile', onchange: (e) => { st.profile = e.target.value; on = defaults(); save(); draw(); } },
    h('option', { value: '', selected: !st.profile }, 'No sector profile'),
    Object.values(SECTOR_PROFILES).map((p) => h('option', { value: p.id, selected: st.profile === p.id }, p.label)));

  const fileIn = h('input', { type: 'file', class: 'sr-only', accept: '.owl,.rdf,.xml,.csv,.tsv,.txt,.json', onchange: async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const pack = parseOntology(await f.text(), f.name);
      const i = own.findIndex((p) => p.id === pack.id);
      if (i >= 0) own.splice(i, 1, pack); else own.push(pack);
      cache.delete(pack.id);
      on.add(pack.id);
      const kept = write(OWN, own);
      fileNote.textContent = `${pack.name}: ${pack.concepts.length.toLocaleString(locale())} concepts loaded${kept ? ', kept in this browser' : ' for now (too big to keep in this browser)'}.`;
      save(); draw();
    } catch (err) { fileNote.textContent = err.message; }
    e.target.value = '';
  } });

  function draw() {
    const prof = SECTOR_PROFILES[st.profile];
    const bundled = CATALOGUE.filter((c) => c.bundled);
    packsBox.replaceChildren(
      ...bundled.map((c) => PackToggle(c.id, c.sector, null)),
      ...own.map((p) => PackToggle(p.id, 'own', p)),
      h('div', { class: 'nsx-pack-actions' },
        h('button', { type: 'button', class: 'btn btn-xs', onclick: () => fileIn.click() }, icon('upload', 12), 'Load your own ontology'),
        fileIn),
      fileNote,
      h('details', { class: 'nsx-more' }, h('summary', {}, 'Where to get the others'),
        h('ul', {}, CATALOGUE.filter((c) => !c.bundled).map((c) => h('li', {}, h('a', { href: c.source, target: '_blank', rel: 'noopener' }, c.name), h('small', {}, ` · ${c.licence}. ${c.how}`))))));
    examplesBox.replaceChildren(...(prof?.examples ?? []).map((q) => h('button', { type: 'button', class: 'cb-chip', onclick: () => { setQuestion(q); readPrompt(); } }, q.length > 70 ? `${q.slice(0, 68)}…` : q)));
  }

  function PackToggle(id, sector, ownPack) {
    const meta = ownPack ?? null;
    const label = h('span', {}, meta?.short ?? id);
    // Bundled packs name themselves once loaded; show the id until then.
    if (!meta) packOf(id, own).then((ix) => { if (ix) { label.textContent = ix.short; label.title = `${ix.name} · ${ix.licence}`; } });
    return h('label', { class: `nsx-pack${on.has(id) ? ' on' : ''}`, 'data-sector': sector },
      h('input', { type: 'checkbox', class: 'checkbox checkbox-xs', checked: on.has(id), onchange: (e) => { if (e.target.checked) on.add(id); else on.delete(id); save(); draw(); } }),
      label, h('small', {}, sector === 'own' ? 'yours' : sector === 'any' ? 'all sectors' : sector));
  }

  async function activePacks() { return (await Promise.all([...on].map((id) => packOf(id, own)))).filter(Boolean); }

  async function readPrompt() {
    const text = question().trim();
    if (!text) { readOut.replaceChildren(h('p', { class: 'nsx-note' }, 'Write a prompt above, or pick an example.')); return; }
    const packs = await activePacks();
    const prof = SECTOR_PROFILES[st.profile] ?? null;
    const tags = tagAll(text, packs);
    const guard = sectorGuard(text, prof, tags);
    last = { text, packs, prof, tags, guard };
    answerOut.replaceChildren();
    readOut.replaceChildren(
      Guard(guard, prof),
      h('section', { class: 'nsx-out' }, h('h4', {}, 'Concepts the prompt touches'), Concepts(tags, 'prompt')),
      Pictures(packs, tags, []),
      ClaudeStep());
  }

  function Guard(g, prof) {
    if (!prof && !g.hits.length) return h('p', { class: 'nsx-note' }, 'Pick a sector profile to guard the prompt before it goes.');
    const tone = g.stopped ? 'flag' : g.hits.length ? 'mask' : 'ok';
    return h('section', { class: `nsx-out nsx-guard ${tone}` },
      h('h4', {}, prof ? `${prof.label} guard` : 'Guard'),
      g.hits.length ? h('ul', {}, g.hits.map((x) => h('li', { class: x.level }, h('b', {}, x.level === 'mask' ? 'Taken out' : x.level === 'stop' ? 'Stops here' : 'Note'), ` ${x.why}`, typeof x.found === 'string' ? h('small', {}, ` (${x.found})`) : null))) : h('p', { class: 'nsx-note' }, 'Nothing to take out or stop.'),
      g.safer !== last.text ? h('details', {}, h('summary', {}, 'The safer copy'), h('pre', { class: 'nsx-prompt' }, g.safer)) : null);
  }

  function Concepts(tags, from) {
    const any = tags.some((t) => t.tags.length);
    if (!any) return h('p', { class: 'nsx-note' }, 'No concepts from these ontologies. Try another pack, or load your own.');
    return h('div', {}, tags.filter((t) => t.tags.length).map(({ pack, tags: ts }) => h('div', { class: 'nsx-tagrow' },
      h('small', { class: 'nsx-tagpack' }, pack.short),
      ts.map((t) => h('span', { class: `nsx-tag ${from}`, title: `${t.path.join(' › ')}${t.via ? ` (via ${t.via})` : ''}\nmatched: ${t.hits.join(', ')}` }, t.label, t.via ? h('i', {}, ' ⇢') : null)))));
  }

  function Pictures(packs, promptTags, answerTags) {
    const blocks = packs.map((ix) => {
      const p = promptTags.find((t) => t.pack.id === ix.id)?.tags.map((t) => t.id) ?? [];
      const a = answerTags.find((t) => t.pack.id === ix.id)?.tags.map((t) => t.id) ?? [];
      return { ix, pic: ontologyPicture(ix, p, a, { radius: 120 }) };
    }).filter((b) => b.pic.nodes.length);
    if (!blocks.length) return null;
    return h('section', { class: 'nsx-out nsx-pics' },
      h('h4', {}, 'Where it lands in each ontology'),
      h('p', { class: 'nsx-legend' }, Object.entries({ prompt: 'prompt', answer: 'answer', both: 'both', path: 'on the way' }).map(([k, l]) => h('span', {}, h('i', { style: `background:${COLOURS[k]}` }), l))),
      h('div', { class: 'nsx-pic-grid' }, blocks.map(({ ix, pic }) => h('figure', {}, Radial(pic), h('figcaption', {}, ix.short)))));
  }

  function Radial(pic) {
    const S = 300, c = S / 2;
    const el = svg('svg', { viewBox: `0 0 ${S} ${S}`, width: '100%', role: 'img', 'aria-label': `${pic.nodes.filter((n) => n.from !== 'path').length} concepts and the branches above them` });
    el.append(svg('circle', { cx: c, cy: c, r: 3, fill: COLOURS.path }));
    for (const [i, j] of pic.edges) el.append(svg('line', { x1: c + pic.nodes[i].x, y1: c + pic.nodes[i].y, x2: c + pic.nodes[j].x, y2: c + pic.nodes[j].y, stroke: '#d6d6db', 'stroke-width': 1 }));
    for (const n of pic.nodes.filter((x) => x.depth === 1)) el.append(svg('line', { x1: c, y1: c, x2: c + n.x, y2: c + n.y, stroke: '#e4e4e8', 'stroke-dasharray': '2 3' }));
    for (const n of pic.nodes) {
      const g = svg('g', {});
      const t = svg('title', {}); t.textContent = n.label; g.append(t);
      g.append(svg('circle', { cx: c + n.x, cy: c + n.y, r: n.from === 'path' ? 3 : 5.5, fill: COLOURS[n.from], stroke: '#fff', 'stroke-width': 1.5 }));
      if (n.from !== 'path' || n.depth === 1) {
        const right = n.x >= 0;
        const lab = svg('text', { x: c + n.x + (right ? 8 : -8), y: c + n.y + 3, 'text-anchor': right ? 'start' : 'end', 'font-size': n.from === 'path' ? 8 : 9, fill: n.from === 'path' ? '#8a8a90' : '#1d1d1f' });
        lab.textContent = n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label;
        g.append(lab);
      }
      el.append(g);
    }
    return el;
  }

  function ClaudeStep() {
    const { guard, prof, tags } = last;
    if (guard.stopped) return h('section', { class: 'nsx-claude' }, h('h4', {}, 'Claude'), h('p', { class: 'nsx-note' }, 'The guard stopped this prompt, so it isn’t offered to Claude. Rewrite it without the details above, with placeholders, and read it again.'));
    const prompt = groundedPrompt(guard.safer, tags, { profile: prof });
    return h('section', { class: 'nsx-claude' },
      h('h4', {}, 'Claude, grounded in your ontologies'),
      h('details', {}, h('summary', {}, 'The prompt Claude gets'), h('pre', { class: 'nsx-prompt' }, prompt)),
      AskClaude({ prompt, purpose: `Ontology bench${prof ? ` (${prof.label})` : ''}: ${last.text.slice(0, 60)}`, plugin: 'sandbox', task: 'ontology', label: 'Ask Claude', onAnswer: (text) => readAnswer(text) }),
      answerOut);
  }

  function readAnswer(text) {
    const { packs, prof, tags } = last;
    const atags = tagAll(text, packs);
    const moved = drift(tags, atags);
    const lines = scopeCheck(text, prof);
    const flagged = lines.filter((l) => l.flags.length);
    const added = moved.flatMap((m) => m.added.map((t) => ({ ...t, pack: m.pack.short })));
    answerOut.replaceChildren(
      h('section', { class: 'nsx-out' }, h('h4', {}, 'Concepts in the answer'), Concepts(atags, 'answer'),
        added.length ? h('p', { class: 'nsx-note' }, `New in the answer, not in the prompt: ${added.slice(0, 12).map((t) => t.label).join('; ')}. Check these were meant.`) : h('p', { class: 'nsx-note' }, 'The answer stayed with the prompt’s concepts.')),
      Pictures(packs, tags, atags),
      prof ? h('section', { class: `nsx-out nsx-guard ${flagged.length ? 'flag' : 'ok'}` }, h('h4', {}, `${prof.label} scope check`),
        flagged.length ? h('ol', { class: 'nsx-checked' }, flagged.map((l) => h('li', { class: 'flag' }, l.line, h('small', {}, ` · ${l.flags.map((f) => f.why).join(' ')}`)))) : h('p', { class: 'nsx-note' }, 'Nothing in the answer reads as advice to a particular person.')) : null);
  }

  draw();
  return h('div', { class: 'nsx-bench' },
    h('div', { class: 'nsx-bench-head' }, profileSel, h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => readPrompt() }, icon('play', 13), 'Read the prompt')),
    h('details', { class: 'nsx-tools-wrap', open: true }, h('summary', {}, 'Ontologies'), packsBox),
    examplesBox,
    readOut);
}
