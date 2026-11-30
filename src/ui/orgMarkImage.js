/**
 * The org's logo (or drawn mark) as a small JPEG for files Dashi writes
 * itself, like the library's PDFs (core/pdf.js draws it on the back page).
 * Any image works: SVG, PNG with transparency (laid on white) or JPEG.
 *
 *   await logoJpeg(url, 240)  -> { bytes: Uint8Array, w, h } or null
 */
export function logoJpeg(url, px = 240) {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const iw = img.naturalWidth || px, ih = img.naturalHeight || px;
        const k = px / Math.max(iw, ih);
        const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        const b64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve({ bytes, w, h });
      } catch { resolve(null); }
    };
    img.src = url;
  });
}
