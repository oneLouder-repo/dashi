import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { EpisodeArt } from '../site/station.js';
import { FEATURED_MAX, published } from '../platform/podcasts.js';
import { t } from '../i18n/index.js';

/**
 * Featured episodes (alpha 0.3): a managed list of 3 to 7 episodes, each
 * with a short blurb the station writes, shown on the public station's
 * home as "Featured episodes". Kept as station.featuredEpisodes =
 * [{ episodeId, blurb }], in order.
 *
 *   FeaturedEpisodesBox(ctx)  the list in Listen → Design
 *   featureToggle(ctx, e)     the star in an episode's tray
 *
 * ctx = { doc(), store, col }
 */
const listOf = (doc) => doc.station.featuredEpisodes ?? [];
const save = (ctx, list) => ctx.store.apply(ctx.col.set('station', { ...ctx.doc().station, featuredEpisodes: list }));
const label = (doc, e) => `${doc.podcasts[e.podcastId]?.title ?? ''}${e.season ? ` · S${e.season}` : ''}${e.number ? ` E${e.number}` : ''} · ${e.title}`;

export function featureToggle(ctx, e) {
  const on = listOf(ctx.doc()).some((f) => f.episodeId === e.id);
  const full = !on && listOf(ctx.doc()).length >= FEATURED_MAX;
  return h('button', {
    type: 'button', class: `btn btn-sm btn-ghost pc-feature${on ? ' on' : ''}`, 'aria-pressed': String(on), disabled: full,
    title: full ? t('listen.featured.theStationAlreadyFeaturesEpisodes', { FEATURED_MAX }) : on ? t('listen.featured.featuredOnTheStationClick') : t('listen.featured.featureItOnTheStations'),
    onclick: () => save(ctx, on ? listOf(ctx.doc()).filter((f) => f.episodeId !== e.id) : [...listOf(ctx.doc()), { episodeId: e.id, blurb: '' }]),
  }, icon('star', 14), on ? t('listen.featured.featured') : t('listen.featured.feature'));
}

export function FeaturedEpisodesBox(ctx) {
  const { update, after = () => {} } = ctx;
  const box = h('section', { class: 'lk-box fe-box' });
  const today = new Date().toISOString().slice(0, 10);
  const set = (list) => { update(list); draw(); after(); };
  const draw = () => {
    const doc = ctx.doc();
    const list = listOf(doc).filter((f) => doc.episodes[f.episodeId]);
    const live = Object.values(doc.episodes).filter((e) => published(e, today) && doc.podcasts[e.podcastId] && !list.some((f) => f.episodeId === e.id))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const listId = 'fe-eps';
    const pick = h('input', { class: 'input input-sm grow', list: listId, placeholder: list.length >= FEATURED_MAX ? t('listen.featured.fullIsTheMost', { FEATURED_MAX }) : t('listen.featured.findAnEpisodeToFeature2'), disabled: list.length >= FEATURED_MAX, 'aria-label': t('listen.featured.findAnEpisodeToFeature'),
      onchange: (e) => {
        const ep = live.find((x) => label(doc, x) === e.target.value);
        if (ep) set([...list, { episodeId: ep.id, blurb: '' }]);
      } });
    const move = (i, d) => { const next = [...list]; [next[i], next[i + d]] = [next[i + d], next[i]]; set(next); };
    box.replaceChildren(
      h('div', { class: 'lk-box-head' }, h('h2', {}, t('listen.featured.featuredEpisodes')),
        h('span', { class: `muted small${list.length && (list.length < 3) ? ' fe-hint' : ''}` }, t('listen.featured.ofThreeToSevenRead', { n: list.length, FEATURED_MAX }))),
      list.length ? h('ol', { class: 'fe-list' }, list.map((f, i) => {
        const e = doc.episodes[f.episodeId];
        const show = doc.podcasts[e.podcastId];
        const draft = !published(e, today);
        return h('li', { class: 'fe-item' },
          EpisodeArt(e, show, 48),
          h('div', { class: 'fe-text' },
            h('strong', {}, e.title),
            h('small', { class: 'muted' }, [show?.title, e.season && `S${e.season} E${e.number ?? ''}`, draft && 'not published, so hidden'].filter(Boolean).join(' · ')),
            h('textarea', { class: 'textarea textarea-sm fe-blurb', rows: 2, maxlength: 280, placeholder: e.description ? t('listen.featured.whyListenOrItUses', { slice: e.description.slice(0, 60) }) : t('listen.featured.whyListenALineOr'), 'aria-label': t('listen.featured.blurbFor', { title: e.title }), value: f.blurb ?? '',
              onchange: (ev) => update(list.map((x) => (x.episodeId === e.id ? { ...x, blurb: ev.target.value.trim() } : x))) })),
          h('div', { class: 'pc-order' },
            h('button', { type: 'button', disabled: i === 0, 'aria-label': t('listen.featured.moveUp', { title: e.title }), onclick: () => move(i, -1) }, icon('chevronUp', 14)),
            h('button', { type: 'button', disabled: i === list.length - 1, 'aria-label': t('listen.featured.moveDown', { title: e.title }), onclick: () => move(i, 1) }, icon('chevronDown', 14))),
          h('button', { type: 'button', class: 'btn btn-ghost btn-xs btn-square', 'aria-label': t('listen.featured.stopFeaturing', { title: e.title }), title: t('listen.featured.takeItOffTheList'), onclick: () => set(list.filter((x) => x.episodeId !== e.id)) }, icon('x', 14)));
      })) : h('p', { class: 'muted small' }, t('listen.featured.pickAFewEpisodesTo')),
      h('div', { class: 'fe-add' }, icon('plus', 14), pick,
        h('datalist', { id: listId }, live.slice(0, 400).map((e) => h('option', { value: label(doc, e) })))));
  };
  draw();
  return box;
}
