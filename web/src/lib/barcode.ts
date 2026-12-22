/**
 * Reads the square codes on LCSC, DigiKey and Mouser bags from a photo. Phones can photograph a label over plain
 * http, and iPhones have no reader of their own, so putback brings one. Loaded only when a photo is chosen.
 */
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url';

// The reader is served by putback itself; left alone it would be fetched from a public CDN
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasm : prefix + path) } });

export async function readLabels(photo: Blob): Promise<string[]> {
  const found = await readBarcodes(photo, { formats: ['DataMatrix', 'QRCode'], textMode: 'Plain', tryHarder: true, maxNumberOfSymbols: 20 });
  return found.map((f) => f.text).filter(Boolean);
}
