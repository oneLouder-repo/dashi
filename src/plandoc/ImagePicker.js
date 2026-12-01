import { h } from '../ui/dom.js';
import { ART_STYLES, artUrl } from '../ui/art.js';
import { readImage } from '../ui/images.js';
import { paletteColours } from './render.js';
import { PHOTOS, photoUrl, photoThumb, photoCredit } from '../platform/photos.js';
import { t } from '../i18n/index.js';

/**
 * Choose a picture for a plan document: art made in your colours, an
 * openly licensed photo from Openverse (with its credit kept), your own
 * upload, or a web address.
 *
 *   ImagePicker({ current, seed, palette, slotLabel, onPick(image) })
 */
export function ImagePicker({ current, seed = 1, palette, slotLabel = 'this picture', onPick }) {
  const colours = paletteColours(palette);
  const body = h('div', { class: 'ip-body' });
  const tabs = [['art', t('plan.imagePicker.madeForYou')], ['library', t('plan.imagePicker.photoLibrary')], ['open', t('plan.imagePicker.openPhotos')], ['upload', t('plan.imagePicker.upload')], ['url', t('plan.imagePicker.webAddress')]];
  let tab = current?.kind === 'url' ? 'open' : 'art';
  const tabBar = h('div', { role: 'tablist', class: 'tabs tabs-border ip-tabs' });
  const pick = (img) => { onPick(img); dialog.close(); };

  function show(tt) {
    tab = tt;
    tabBar.replaceChildren(...tabs.map(([id, label]) => h('button', { role: 'tab', type: 'button', class: `tab${id === tab ? ' tab-active' : ''}`, onclick: () => show(id) }, label)));
    if (tt === 'art') {
      body.replaceChildren(
        h('p', { class: 'muted' }, t('plan.imagePicker.abstractPicturesDrawnInThis')),
        h('div', { class: 'ip-grid' }, ART_STYLES.map((a) => h('button', { type: 'button', class: `ip-tile${current?.kind !== 'url' && current?.art === a.id ? ' on' : ''}`, onclick: () => pick({ kind: 'art', art: a.id }) },
          h('img', { src: artUrl(a.id, colours, seed + 1, 600, 400), alt: '' }), h('span', {}, a.label)))));
    } else if (tt === 'library') {
      const abs = (u) => new URL(u, location.origin).href;
      body.replaceChildren(
        h('p', { class: 'muted' }, t('plan.imagePicker.photosChosenForDashiFree')),
        h('div', { class: 'ip-grid' }, PHOTOS.map((p) => h('button', { type: 'button', class: `ip-tile${current?.url === abs(photoUrl(p)) ? ' on' : ''}`, title: photoCredit(p), onclick: () => pick({ kind: 'url', url: abs(photoUrl(p)), alt: p.title, credit: photoCredit(p), license: 'Unsplash', source: 'library' }) },
          h('img', { src: photoThumb(p), alt: '', loading: 'lazy' }), h('span', {}, p.title)))));
    } else if (tt === 'open') {
      const q = h('input', { class: 'input input-sm grow', name: 'ip-q', placeholder: t('plan.imagePicker.searchCommunityGardenRiverYouth'), value: '' });
      const results = h('div', { class: 'ip-grid' });
      const status = h('p', { class: 'muted small' }, t('plan.imagePicker.openlyLicensedPhotosFromOpenverse'));
      const search = async () => {
        if (!q.value.trim()) return;
        status.textContent = t('plan.imagePicker.searching');
        results.replaceChildren();
        try {
          const res = await fetch(`/api/images?q=${encodeURIComponent(q.value.trim())}`, { headers: { 'x-toolbox': '1' } });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || t('plan.imagePicker.theSearchDidntWork'));
          status.textContent = data.results.length ? t('plan.imagePicker.picturesPickOne', { n: data.results.length }) : t('plan.imagePicker.nothingFoundTryOtherWords');
          results.replaceChildren(...data.results.map((r) => h('button', { type: 'button', class: 'ip-tile', title: r.title, onclick: () => pick({ kind: 'url', url: r.url, alt: r.title, credit: t('plan.imagePicker.by', { title: r.title, value: r.creator || 'unknown', license: r.license }), license: r.license, source: r.source }) },
            h('img', { src: r.thumbnail || r.url, alt: r.title, loading: 'lazy' }), h('span', {}, r.creator || r.title))));
        } catch (err) {
          status.textContent = `${err.message}. You can still upload a picture or paste a web address.`;
        }
      };
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
      body.replaceChildren(h('div', { class: 'join w-full' }, q, h('button', { type: 'button', class: 'btn btn-sm btn-primary join-item', onclick: search }, t('plan.imagePicker.search'))), status, results);
      setTimeout(() => q.focus());
    } else if (tt === 'upload') {
      const status = h('p', { class: 'muted small' }, t('plan.imagePicker.aJpegOrPngBig'));
      body.replaceChildren(
        h('input', { type: 'file', accept: 'image/*', class: 'file-input file-input-sm', onchange: async (e) => {
          try { pick({ kind: 'url', url: await readImage(e.target.files[0], 1800), alt: '', credit: '' }); } catch (err) { status.textContent = err.message; }
        } }), status);
    } else {
      const url = h('input', { class: 'input input-sm w-full', placeholder: t('plan.imagePicker.urlPlaceholder'), value: current?.kind === 'url' && !current.url.startsWith('data:') ? current.url : '' });
      const credit = h('input', { class: 'input input-sm w-full', placeholder: t('plan.imagePicker.photoByLicence'), value: current?.credit ?? '' });
      body.replaceChildren(
        h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('plan.imagePicker.pictureAddress')), url),
        h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('plan.imagePicker.creditShownOnThePicture')), credit),
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => url.value.startsWith('https://') && pick({ kind: 'url', url: url.value, credit: credit.value }) }, t('plan.imagePicker.useThisPicture')));
    }
  }

  const dialog = h('dialog', { class: 'modal' },
    h('div', { class: 'modal-box ip-box' },
      h('h3', { class: 'text-lg font-bold' }, t('plan.imagePicker.aPictureFor', { slotLabel })),
      tabBar, body,
      h('div', { class: 'modal-action' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => dialog.close() }, t('plan.change.cancel')))),
    h('form', { method: 'dialog', class: 'modal-backdrop' }, h('button', {}, t('plan.imagePicker.close'))));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  show(tab);
  dialog.showModal();
}
