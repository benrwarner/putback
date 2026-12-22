import type { BlobStore, CatalogPart, Logger, ModelProvider } from '../core/adapters.js';
import type { Features } from '../core/features.js';
import type { InventoryService, Who } from '../core/service.js';
import { AppError, type ModelRef, type PartInput, type PartView } from '../core/types.js';
import { MAX_MODEL, checkModel, fetchImage, newKey, typeOf } from './files.js';
import { message } from './log.js';
import { withTimeout } from './util.js';

/** Photos, 3D models and adding from a catalog. The same for the self-hosted server and the hosted one. */
export abstract class PartMedia {
  abstract readonly log: Logger;
  abstract readonly service: InventoryService;
  abstract features(): Features;
  /** Runs something that writes files. */
  abstract withFiles<T>(fn: (b: BlobStore) => Promise<T>): Promise<T>;
  abstract inBackground(what: string, p: Promise<unknown>): void;
  /** The places 3D models are looked for, made once. */
  protected abstract modelProviders(): Promise<ModelProvider[]>;
  protected allowPrivatePictures = false;
  protected modelSearch() { return import('../models/index.js'); }

  async storeFile(kind: 'images' | 'models', ext: string, data: Uint8Array, partId: string, model?: Omit<ModelRef, 'key'>): Promise<PartView> {
    const key = newKey(kind, ext);
    const r = await this.withFiles(async (b) => {
      await b.put(key, data, typeOf(key));
      try { return await this.service.setFile(partId, model ? { model: { key, ...model } } : { imageKey: key }); } catch (e) { await b.delete(key).catch(() => {}); throw e; }
    });
    await this.removeFiles(r.orphan);
    return r.part;
  }
  async storeMapImage(ext: string, data: Uint8Array, unitId: string) {
    const key = newKey('images', ext);
    const r = await this.withFiles(async (b) => {
      await b.put(key, data, typeOf(key));
      try { return await this.service.setMapImage(unitId, key); } catch (e) { await b.delete(key).catch(() => {}); throw e; }
    });
    await this.removeFiles(r.orphan);
    return r.unit;
  }
  /** Deletes files nothing points at any more. A failure leaves an unused file behind, never a broken part. */
  async removeFiles(keys: string[]) {
    if (!keys.length) return;
    try {
      const used = new Set(await this.fileKeys());
      await this.withFiles(async (b) => { for (const k of keys) if (!used.has(k)) await b.delete(k); });
    } catch (e) { this.log.warn(`An unused file could not be deleted: ${message(e)}`); }
  }
  protected fileKeys(): Promise<string[]> {
    return this.service.getStore().tx(async (t) => [...(await t.listParts()).flatMap((p) => [p.imageKey, p.model?.key]), ...(await t.listProjects()).map((p) => p.imageKey), ...(await t.listMapUnits()).map((u) => u.imageKey)].filter((k): k is string => !!k), { readonly: true });
  }

  /* ---------- catalog and 3D models ---------- */
  async findModel(id: string, lcscId?: string): Promise<{ part: PartView; found: boolean; message: string }> {
    const part = await this.service.getPart(id);
    const known = lcscId ?? part.catalog?.lcscId ?? (part.catalog && /^C\d+$/i.test(part.catalog.id) ? part.catalog.id : undefined);
    if (!known && !part.package && !part.partNumber) return { part, found: false, message: 'Add the package (for example SOIC-8) or a catalog number first, so there is something to search for.' };
    const { findModel } = await this.modelSearch();
    const hit = await findModel(await this.modelProviders(), { ...(known && { lcscId: known }), partNumber: part.partNumber, package: part.package, category: part.category });
    if (!hit) return { part, found: false, message: `No 3D model was found for ${part.name}. You can upload one instead.` };
    const data = await withTimeout(hit.fetch(), 30_000, hit.source);
    if (data.length > MAX_MODEL) throw new AppError('invalid', 'The model that was found is too big to keep.');
    checkModel(data, hit.format);
    const { fetch: _f, ...ref } = hit;
    const next = await this.storeFile('models', hit.format, data, id, ref);
    return { part: next, found: true, message: hit.match === 'exact' ? `Found the exact model on ${hit.source}.` : `Found a model of the ${part.package || 'right'} package on ${hit.source}. It has the right shape but is not this exact part.` };
  }
  /** The photo and model are extras: if they cannot be fetched the part is still added. */
  async addFromCatalog(p: CatalogPart, extra: Partial<PartInput>, who: Who, o: { withModel?: boolean; wait?: boolean } = {}): Promise<PartView> {
    const own = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) as Partial<PartInput>;
    let part = await this.service.createPart({
      name: p.name || p.partNumber || p.id, category: p.category, partNumber: p.partNumber, manufacturer: p.manufacturer, description: p.description, package: p.package,
      specs: p.specs.slice(0, 8), datasheetUrl: /^https?:\/\//i.test(p.datasheetUrl) ? p.datasheetUrl : '',
      catalog: { provider: p.provider, id: p.id, ...(p.url && { url: p.url }), ...(p.lcscId && { lcscId: p.lcscId }) }, ...own,
    }, who);
    const extras = async () => {
      if (p.imageUrl && this.features().photos) try { part = await this.saveImageFrom(part.id, p.imageUrl); } catch (e) { this.log.warn(`No picture for ${part.name}: ${message(e)}`); }
      if (o.withModel && this.features().models3d) try { part = (await this.findModel(part.id, p.lcscId)).part; } catch (e) { this.log.warn(`No 3D model for ${part.name}: ${message(e)}`); }
    };
    if (o.wait) await extras(); else this.inBackground('Catalog extras', extras());
    return this.service.getPart(part.id).then(({ usedIn: _u, recent: _r, ...v }) => v);
  }
  async saveImageFrom(partId: string, url: string, o: { allowPrivate?: boolean } = {}) {
    const { data, ext } = await fetchImage(url, { allowPrivate: this.allowPrivatePictures, ...o });
    return this.storeFile('images', ext, data, partId);
  }
}
