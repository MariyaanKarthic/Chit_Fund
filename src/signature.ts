// Turns a photo or scan of a signature into a clean PNG: paper made transparent, trimmed, resized.
// Used by Settings → Receiver signature. The same steps are in scripts/prepare-signature.cjs.

/** Pixel work on RGBA data: light paper → transparent, ink kept (slightly darkened). Returns the ink box. */
export function inkToAlpha(px: Uint8ClampedArray, width: number, height: number) {
  // Paper brightness: a bright percentile, so a grey photo still works.
  const hist = new Array(256).fill(0);
  for (let i = 0; i < px.length; i += 4) hist[Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2])]++;
  let seen = 0;
  let paper = 255;
  const total = px.length / 4;
  for (let v = 255; v >= 0; v--) {
    seen += hist[v];
    if (seen >= total * 0.4) { paper = v; break; }
  }
  const hi = paper - 25; // lighter than this: paper
  const lo = Math.max(0, paper - 140); // darker than this: full ink
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const t = lum >= hi ? 0 : lum <= lo ? 1 : (hi - lum) / (hi - lo);
      const a = Math.min(1, Math.pow(t, 0.7) * 1.25); // a little bolder, so thin pen lines print well
      px[i] = px[i] * 0.6;
      px[i + 1] = px[i + 1] * 0.6;
      px[i + 2] = px[i + 2] * 0.6;
      px[i + 3] = Math.round(a * 255);
      if (a > 0.25) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** A signature image file → PNG data URL (transparent, trimmed, at most 600×240). */
export async function prepareSignature(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const box = inkToAlpha(img.data, w, h);
  if (!box) throw new Error('No signature found in this image. Use a photo of the signature on white paper.');
  ctx.putImageData(img, 0, 0);
  const pad = 8;
  const sx = Math.max(0, box.x0 - pad);
  const sy = Math.max(0, box.y0 - pad);
  const sw = Math.min(w, box.x1 + pad) - sx;
  const sh = Math.min(h, box.y1 + pad) - sy;
  const fit = Math.min(1, 600 / sw, 240 / sh);
  const out = document.createElement('canvas');
  out.width = Math.round(sw * fit);
  out.height = Math.round(sh * fit);
  out.getContext('2d')!.drawImage(c, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
