/**
 * The AI visualiser's face: a full-rack-width glass module with a question
 * box, six lane lights that blink in order, a screen that draws one step at
 * a time, the critical lens, and tape-deck controls (back, play, step, speed).
 * The same panel opens big in a tray.
 *
 * VisualiserPanel({ trace, state, canSet, onAsk, onWeights, onExpand, big, mode, pick, onMode, onPick })
 *   mode   'ask' (your question) or 'statements' (the rack's own sentences, from a Say module)
 *   trace  from visualise() in visualiser.js
 *   state  { lane, playing, speed } kept by the caller so a re-render
 *          (a knob turned elsewhere in the rack) doesn't lose your place
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { LANES } from './visualiser.js';
import { plotLayout } from './rackGraph.js';
import { t } from '../i18n/index.js';

const svgNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, parent = null) => {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (parent) parent.append(el);
  return el;
};
export const SPEEDS = { slow: 3600, normal: 2000, fast: 900 };
const KIND_TONE = { name: 'name', measure: 'measure', type: 'type', category: 'cat', zone: 'zone' };

export function VisualiserPanel({ trace, state, canSet, graph, onAsk, onWeights, onExpand = null, big = false, mode = 'ask', pick = 0, onMode = null, onPick = null }) {
  let timer = null;
  const lights = h('div', { class: 'vz-lanes', role: 'tablist', 'aria-label': t('rhizome.visualiserView.theSixSteps') });
  const screen = h('div', { class: 'vz-screen', 'aria-live': 'polite' });
  const lens = h('div', { class: 'vz-lens' });
  const playBtn = h('button', { type: 'button', class: 'vz-btn play', title: t('rhizome.labView.play'), onclick: () => (state.playing ? pause() : play()) });

  const paint = () => {
    lights.replaceChildren(...LANES.map((l, i) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(i === state.lane), class: `vz-lane${i === state.lane ? ' on' : i < state.lane ? ' done' : ''}`,
      title: l.blurb, onclick: () => { pause(); state.lane = i; paint(); },
    }, h('i', {}), h('span', {}, l.label))));
    const lane = LANES[state.lane];
    screen.replaceChildren(
      h('div', { class: 'vz-screen-head' }, h('b', {}, `${state.lane + 1} · ${lane.label}`), h('span', {}, lane.blurb)),
      Lane(lane.id));
    lens.replaceChildren(h('b', {}, t('rhizome.visualiserView.criticalLens')), h('span', {}, trace.lens[lane.id]));
    playBtn.replaceChildren(icon(state.playing ? 'pause' : 'play', big ? 16 : 13));
    playBtn.title = state.playing ? t('rhizome.auto.visualiserView.pause') : t('rhizome.labView.play');
  };
  const tick = () => {
    if (!root.isConnected) return stop();
    if (state.lane >= LANES.length - 1) { state.playing = false; return paint(); }
    state.lane++;
    paint();
    timer = setTimeout(tick, SPEEDS[state.speed] ?? SPEEDS.normal);
  };
  const stop = () => { clearTimeout(timer); timer = null; };
  function play() {
    stop();
    if (state.lane >= LANES.length - 1) state.lane = 0;
    state.playing = true;
    paint();
    timer = setTimeout(tick, SPEEDS[state.speed] ?? SPEEDS.normal);
  }
  function pause() { stop(); state.playing = false; paint(); }
  const step = (d) => { pause(); state.lane = Math.min(LANES.length - 1, Math.max(0, state.lane + d)); paint(); };

  /* ---------------------------------------------------- one lane on the screen */
  function Lane(id) {
    const L = trace.lanes;
    if (id === 'tokens') {
      return h('div', { class: 'vz-chips' }, L.tokens.map((tt, i) => h('span', { class: `vz-chip${tt.filler ? ' filler' : ''}`, style: `--d:${i * 70}ms`, title: tt.filler ? t('rhizome.visualiserView.fillerThrownAway') : t('rhizome.visualiserView.kept') }, tt.text)),
        h('p', { class: 'vz-note' }, t('rhizome.visualiserView.piecesKeptFadedOut', { n: L.tokens.filter((tt) => !tt.filler).length, n2: L.tokens.filter((tt) => tt.filler).length })));
    }
    if (id === 'meaning') {
      return h('ul', { class: 'vz-meaning' }, L.meaning.map((m, i) => h('li', { style: `--d:${i * 90}ms` },
        h('span', { class: `vz-chip${m.kind ? ' lit' : ' grey'}` }, m.text),
        h('i', { class: 'vz-arrow' }, m.kind ? '→' : '·'),
        m.kind ? h('span', { class: `vz-tag ${KIND_TONE[m.kind]}`, title: m.ids ? t('rhizome.auto.visualiserView.thingsShareThisWord', { length: m.ids.length, x: m.more ? ` ${t('rhizome.auto.visualiserView.of', { x: m.ids.length + m.more })}` : '' }) : '' }, m.label) : h('span', { class: 'vz-tag none' }, t('rhizome.visualiserView.noWordForThis')))));
    }
    if (id === 'retrieval') return Retrieval(L.retrieval);
    if (id === 'attention') {
      const W = L.attention.weights;
      return h('div', { class: 'vz-attn' },
        h('ol', { class: 'vz-bars' }, L.attention.facts.slice(0, big ? 10 : 7).map((a, i) => h('li', { style: `--d:${i * 80}ms`, title: t('rhizome.visualiserView.closenessLinksWords', { toFixed: a.parts.near.toFixed(2), toFixed2: a.parts.links.toFixed(2), toFixed3: a.parts.words.toFixed(2) }) },
          h('span', { class: 'vz-bar-name' }, a.name),
          h('span', { class: 'vz-bar' },
            h('i', { class: 'near', style: `width:${(a.parts.near / Math.max(1e-9, a.raw)) * a.weight * 100}%` }),
            h('i', { class: 'links', style: `width:${(a.parts.links / Math.max(1e-9, a.raw)) * a.weight * 100}%` }),
            h('i', { class: 'words', style: `width:${(a.parts.words / Math.max(1e-9, a.raw)) * a.weight * 100}%` })),
          h('b', {}, a.weight.toFixed(2))))),
        h('div', { class: 'vz-sliders' }, [['near', t('rhizome.auto.visualiserView.closeness')], ['links', t('rhizome.auto.outputView.links')], ['words', t('rhizome.auto.visualiserView.wordMatch')]].map(([k, label]) => h('label', { class: `vz-slider ${k}` },
          h('span', {}, label),
          h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: W[k], disabled: !canSet, 'aria-label': t('rhizome.visualiserView.weight', { label }), onchange: (e) => onWeights({ ...W, [k]: Number(e.target.value) }) }),
          h('b', {}, Number(W[k]).toFixed(2))))));
    }
    if (id === 'reasoning') {
      return h('ol', { class: 'vz-chain' }, L.reasoning.length ? L.reasoning.map((r, i) => h('li', { class: `${r.fits === true ? 'fires' : r.fits === false ? 'misses' : 'quiet'}${r.rack ? ' rack' : ''}`, style: `--d:${i * 150}ms`, title: r.rack ? t('rhizome.visualiserView.aStepTheRackReally') : t('rhizome.visualiserView.aStepTheEngineTakes') },
        h('span', { class: 'vz-chain-dot' }), h('b', {}, r.name), h('span', {}, r.text))) : h('li', { class: 'quiet' }, t('rhizome.visualiserView.nothingToReasonAbout')));
    }
    const A = L.answer;
    return h('div', { class: 'vz-answer' },
      h('p', {}, A.phrases.map((p, i) => h('span', { class: `vz-phrase${p.facts.length ? '' : ' bare'}`, style: `--d:${i * 400}ms`, title: p.facts.length ? t('rhizome.auto.visualiserView.fromFact', { n: p.facts.length, x2: p.rule ? ` ${t('rhizome.auto.visualiserView.andTheRule', { rule: p.rule })}` : '' }) : t('rhizome.visualiserView.noFactsBehindThis') }, `${p.text} `))),
      h('div', { class: `vz-confidence ${A.confidence}` }, h('span', {}, t('rhizome.visualiserView.evidence')), h('i', {}), h('i', {}), h('i', {}), h('b', {}, A.confidence)));
  }

  function Retrieval(R) {
    const W = big ? 640 : 340, H = big ? 300 : 150;
    const lay = plotLayout(graph, R.nodes, { max: big ? 48 : 36, iterations: 140, gravity: 0.7 });
    const labelled = new Set();
    const byId = Object.fromEntries(R.nodes.map((n) => [n.id, n]));
    const box = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vz-graph', role: 'img', 'aria-label': `${R.nodes.length} facts lit, from ${R.nodes.filter((n) => n.seed).length} matches` });
    const P = (nd) => [10 + nd.x * (W - 20), 8 + nd.y * (H - 16)];
    for (const [i, j] of lay.edges) {
      const a = lay.nodes[i], b = lay.nodes[j];
      const hop = Math.max(byId[a.id].hop, byId[b.id].hop);
      const [x1, y1] = P(a), [x2, y2] = P(b);
      svg('line', { x1, y1, x2, y2, class: `vz-edge h${hop}`, style: `--d:${hop * 700}ms` }, box);
    }
    lay.nodes.forEach((nd) => {
      const n = byId[nd.id];
      const [x, y] = P(nd);
      const c = svg('circle', { cx: x, cy: y, r: (n.seed ? 4.5 : 3) * (big ? 1.4 : 1), class: `vz-node h${n.hop}${n.seed ? ' seed' : ''}${n.inPatch ? ' patch' : ''}`, style: `--d:${n.hop * 700}ms` }, box);
      svg('title', {}, c).textContent = t('rhizome.auto.visualiserView.glow', { name: n.name, x: n.seed ? t('rhizome.auto.visualiserView.matchedBy', { why: n.why }) : t('rhizome.auto.visualiserView.hopOut', { n: n.hop }), act: n.act });
      // Label each matched name once, and only a few, so the picture stays readable.
      if (n.seed && !labelled.has(n.name) && labelled.size < (big ? 8 : 4)) { labelled.add(n.name); const tt = svg('text', { x: x + 6, y: y - 5, class: 'vz-node-label' }, box); tt.textContent = n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name; }
    });
    return h('div', { class: 'vz-retrieval' }, box,
      h('div', { class: 'vz-legend' }, h('span', { class: 'h0' }, t('rhizome.visualiserView.matched')), h('span', { class: 'h1' }, t('rhizome.visualiserView.n1Hop')), h('span', { class: 'h2' }, t('rhizome.visualiserView.n2Hops')),
        h('small', {}, t('rhizome.visualiserView.ofFactsReached', { reached: R.reached, of: R.of }))));
  }

  /* ---------------------------------------------------- the panel */
  const q = h('input', { class: 'vz-q', value: trace.question, maxlength: 140, disabled: !canSet, 'aria-label': t('rhizome.visualiserView.askTheVisualiserAQuestion'), placeholder: t('rhizome.visualiserView.askAQuestionOfYour'),
    onkeydown: (e) => { if (e.key === 'Enter') ask(); } });
  const ask = () => { const v = q.value.trim(); if (!v) return; state.lane = 0; state.playing = true; onAsk(v); };
  const speed = h('div', { class: 'vz-speed', role: 'radiogroup', 'aria-label': t('rhizome.visualiserView.speed') }, Object.keys(SPEEDS).map((s) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(state.speed === s), class: state.speed === s ? 'on' : '', onclick: (e) => {
      state.speed = s;
      for (const b of speed.children) { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    },
  }, s)));
  // The rack's statements (from a Say module upstream): pick one and watch it read.
  const said = trace.statements ?? [];
  const reading = mode === 'statements' && said.length > 0;
  const modes = said.length && onMode ? h('div', { class: 'vz-modes', role: 'radiogroup', 'aria-label': t('rhizome.visualiserView.whatItReads') },
    [['ask', t('rhizome.auto.visualiserView.askAQuestion')], ['statements', t('rhizome.auto.visualiserView.readTheRacksStatements', { length: said.length })]].map(([id, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String((reading ? 'statements' : 'ask') === id), class: (reading ? 'statements' : 'ask') === id ? 'on' : '', disabled: !canSet,
      onclick: () => { state.lane = 0; state.playing = true; onMode(id); } }, label))) : null;
  const picker = reading ? h('select', { class: 'vz-q vz-pick', disabled: !canSet, 'aria-label': t('rhizome.visualiserView.whichStatementToRead'), onchange: (e) => { state.lane = 0; state.playing = true; onPick(Number(e.target.value)); } },
    said.map((tt, i) => h('option', { value: i, selected: i === Math.min(said.length - 1, pick) }, `${i + 1}. ${tt.length > 110 ? `${tt.slice(0, 109)}…` : tt}`))) : null;
  const root = h('div', { class: `vz-panel${big ? ' big' : ''}${reading ? ' reading' : ''}` },
    modes,
    h('div', { class: 'vz-ask' }, reading ? picker : q, reading ? null : h('button', { type: 'button', class: 'vz-go', disabled: !canSet, onclick: ask, title: t('rhizome.visualiserView.askAndWatchItThink') }, t('rhizome.visualiserView.ask')),
      onExpand ? h('button', { type: 'button', class: 'vz-btn', title: t('rhizome.visualiserView.openBigInATray'), onclick: () => { pause(); onExpand(); } }, icon('fit', 13)) : null),
    lights, screen, lens,
    h('div', { class: 'vz-deck' },
      h('button', { type: 'button', class: 'vz-btn', title: t('rhizome.visualiserView.backToTheStart'), onclick: () => { pause(); state.lane = 0; paint(); } }, icon('skipBack', big ? 16 : 13)),
      h('button', { type: 'button', class: 'vz-btn', title: t('rhizome.visualiserView.stepBack'), onclick: () => step(-1) }, '‹'),
      playBtn,
      h('button', { type: 'button', class: 'vz-btn', title: t('rhizome.visualiserView.stepForward'), onclick: () => step(1) }, '›'),
      h('button', { type: 'button', class: 'vz-btn', title: t('rhizome.visualiserView.straightToTheAnswer'), onclick: () => { pause(); state.lane = LANES.length - 1; paint(); } }, '⏭'),
      speed),
    h('p', { class: 'vz-honest' }, reading
      ? t('rhizome.visualiserView.readingTheRacksOwnSentence')
      : t('rhizome.visualiserView.aToyEngineNotA')));
  paint();
  if (state.playing) timer = setTimeout(tick, SPEEDS[state.speed] ?? SPEEDS.normal);
  return root;
}
