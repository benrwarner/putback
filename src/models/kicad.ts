import type { ModelProvider, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { fetchBytes } from '../catalog/http.js';
import { kicadFile } from './kicad-map.js';

const GITLAB = 'https://gitlab.com/kicad/libraries/kicad-packages3D/-/raw/master/';
const MIRROR = 'https://raw.githubusercontent.com/KiCad/kicad-packages3D/master/'; // frozen in 2020, but it does not move
export const KICAD_LICENSE = 'CC-BY-SA 4.0 with the KiCad library exception, by the KiCad library contributors';

const looksRight = (d: Uint8Array, format: string) => { const head = new TextDecoder().decode(d.subarray(0, 64)).trimStart(); return format === 'step' ? head.startsWith('ISO-10303-21') : head.startsWith('#VRML'); };

export function createKicadModels(options: Options): ModelProvider {
  // WRL is a quarter of the size and needs no 3D engine to unpack; STEP covers files that have no WRL
  const formats = options['format'] === 'step' ? ['step', 'wrl'] as const : ['wrl', 'step'] as const;
  return {
    async find(p) {
      const name = kicadFile(p);
      if (!name) return null;
      let failed: unknown;
      for (const [format, base] of formats.flatMap((f) => [[f, GITLAB], [f, MIRROR]] as const)) {
        const sourceUrl = `${base}${name.split('/').map(encodeURIComponent).join('/')}.${format}`;
        try {
          const r = await fetchBytes(sourceUrl, { label: 'The KiCad library', maxBytes: 40_000_000, timeoutMs: 15_000 });
          if (r.status === 200 && looksRight(r.data, format)) return { format, match: 'package', source: 'KiCad', sourceUrl, license: KICAD_LICENSE, fetch: async () => r.data };
        } catch (e) { failed = e; }
      }
      if (failed) throw failed instanceof AppError ? failed : new AppError('unavailable', 'The KiCad library could not be reached. Try again later.');
      return null;
    },
  };
}
