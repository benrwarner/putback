const MAX = 1400;
/** Phone photos are 4 to 12 MB. The wall never shows more than 1400 px, so shrink before sending. */
export async function shrink(file: Blob): Promise<Blob> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('This browser cannot open that picture. Use a JPEG, PNG or WebP file.'); }
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const as = (type: string) => new Promise<Blob | null>((r) => c.toBlob(r, type, 0.85));
  // WebP keeps transparency; Safari silently falls back to PNG, which can be huge, so then use JPEG
  const webp = await as('image/webp');
  const out = webp?.type === 'image/webp' ? webp : await as('image/jpeg');
  if (!out) throw new Error('This browser could not prepare that picture. Try another one.');
  return out;
}
export const firstImage = (d: DataTransfer | null) => [...(d?.files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;
