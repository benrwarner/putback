import type { FoundModel, ModelDef, ModelProvider } from '../core/adapters.js';
import { AppError, type Category } from '../core/types.js';

export const MODEL_PROVIDERS: ModelDef[] = [
  {
    id: 'easyeda', label: 'EasyEDA', description: 'The model of this very part, for parts with an LCSC number.', runs: 'cloud', options: [],
    create: async () => (await import('./easyeda.js')).createEasyedaModels(),
  },
  {
    id: 'kicad', label: 'KiCad library', description: 'A model of the package, such as SOIC-8 or a 5 mm LED.', runs: 'cloud',
    options: [{ key: 'format', label: 'File type', type: 'select', default: 'wrl', choices: [{ value: 'wrl', label: 'WRL, smaller and lighter to show' }, { value: 'step', label: 'STEP, for CAD' }] }],
    create: async (o) => (await import('./kicad.js')).createKicadModels(o),
  },
];

/**
 * A model of the very part if there is one, else one of its package. null when nobody has one.
 * Throws only when nothing was found and a provider could not be reached, so "none exists" is never claimed by mistake.
 */
export async function findModel(providers: ModelProvider[], part: { lcscId?: string; partNumber: string; package: string; category: Category }): Promise<FoundModel | null> {
  const found: FoundModel[] = [];
  let failed: unknown;
  for (const p of providers) {
    try {
      const m = await p.find(part);
      if (m?.match === 'exact') return m;
      if (m) found.push(m);
    } catch (e) { failed ??= e; }
  }
  if (found[0]) return found[0];
  if (failed) throw failed instanceof AppError ? failed : new AppError('unavailable', 'The 3D model services could not be reached. Try again later.');
  return null;
}
