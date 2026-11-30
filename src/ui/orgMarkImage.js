/**
 * The org's logo (or drawn mark) as pixels for files Dashi writes itself,
 * like the library's PDFs (core/pdf.js draws it on the back page). Any image
 * works: SVG, PNG or JPEG. Transparency is kept, so the mark sits straight on
 * the page with no white box behind it.
 *
 *   await logoImage(url, 240)
 *     -> { rgb: Uint8Array, alpha: Uint8Array, w, h, flate: true|false } or null
 *   rgb and alpha are zlib-compressed (FlateDecode) when the browser can.
 */
async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

export function logoImage(url, px = 240) {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(null);
    img.onload = async () => {
      try {
        const iw = img.naturalWidth || px, ih = img.naturalHeight || px;
        const k = px / Math.max(iw, ih);
        const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const g = canvas.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, w, h);
        const px4 = g.getImageData(0, 0, w, h).data;
        const rgb = new Uint8Array(w * h * 3);
        const alpha = new Uint8Array(w * h);
        for (let i = 0, j = 0; i < w * h; i++, j += 4) {
          rgb[i * 3] = px4[j]; rgb[i * 3 + 1] = px4[j + 1]; rgb[i * 3 + 2] = px4[j + 2];
          alpha[i] = px4[j + 3];
        }
        const [zr, za] = await Promise.all([deflate(rgb), deflate(alpha)]);
        resolve(zr && za ? { rgb: zr, alpha: za, w, h, flate: true } : { rgb, alpha, w, h, flate: false });
      } catch { resolve(null); }
    };
    img.src = url;
  });
}
