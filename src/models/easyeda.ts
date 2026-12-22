import type { ModelProvider } from '../core/adapters.js';
import { easyedaPart } from '../catalog/easyeda.js';
import { fetchBytes } from '../catalog/http.js';
import { lcscUrl } from '../catalog/jlc.js';

const MB40 = 40_000_000;
const text = (d: Uint8Array) => new TextDecoder().decode(d.subarray(0, 20_000));

/** The model EasyEDA shows for this LCSC number. Downloaded while looking, so a broken link still leaves room for the next provider. */
export function createEasyedaModels(): ModelProvider {
  return {
    async find({ lcscId }) {
      if (!lcscId) return null;
      const id = lcscId.toUpperCase(), uuid = (await easyedaPart(id))?.modelId;
      if (!uuid) return null;
      const info = { match: 'exact' as const, source: 'EasyEDA', sourceUrl: lcscUrl(id), license: 'Copyright LCSC/EasyEDA, used under the EasyEDA terms of service. For your own use; do not redistribute.' };
      const obj = await fetchBytes(`https://modules.easyeda.com/3dmodel/${uuid}`, { label: 'EasyEDA 3D models', maxBytes: MB40, timeoutMs: 20_000 });
      if (obj.status === 200 && /^(v|newmtl)\s/m.test(text(obj.data))) return { ...info, format: 'obj', fetch: async () => obj.data };
      const step = await fetchBytes(`https://modules.easyeda.com/qAxj6KHrDKw4blvCG8QJPs7Y/${uuid}`, { label: 'EasyEDA 3D models', maxBytes: MB40, timeoutMs: 20_000 });
      if (step.status === 200 && text(step.data).trimStart().startsWith('ISO-10303-21')) return { ...info, format: 'step', fetch: async () => step.data };
      return null;
    },
  };
}
