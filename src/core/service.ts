import { randomUUID } from 'node:crypto';
import type { Store, StoreTx } from './adapters.js';
import {
  AppError, CATEGORIES,
  type Allocation, type AppEvent, type Category, type Facets, type MapSpot, type MapUnit, type MapUnitInput, type ModelRef, type Movement, type MovementKind,
  type Part, type PartDetail, type PartInput, type PartPatch, type PartQuery, type PartView, type Project,
  type ProjectDetail, type ProjectInput, type ProjectView, type Reservation, type Snapshot, type Summary,
} from './types.js';
import { matches, type Existing, type Receipt, type Received, type ShipmentLine } from './shipments.js';

const MAX_UNITS = 60, MAX_SPOTS = 200;

export interface Who { actor: string }
export interface MoveArgs { quantity?: number; projectId?: string | null; note?: string }

const now = () => new Date().toISOString();
const text = (v: unknown, max = 500) => (v == null ? '' : String(v)).trim().slice(0, max);

/** All inventory rules live here. HTTP, MCP and connections are thin layers over this class. */
export class InventoryService {
  private listeners = new Set<(e: AppEvent) => void>();
  constructor(private store: Store) {}

  /** Used when the person switches storage while running */
  useStore(store: Store) { this.store = store; this.emit({ type: 'reset' }); }
  getStore() { return this.store; }
  on(fn: (e: AppEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  /** For changes made somewhere else, such as in putback cloud, and copied into the store. */
  announce(e: AppEvent) { this.emit(e); }
  private emit(e: AppEvent) { for (const l of this.listeners) { try { l(e); } catch { /* listeners own their errors */ } } }

  /* ---- views ---- */
  private view(p: Part, allocs: Allocation[], holds: Reservation[]): PartView {
    const mine = allocs.filter((a) => a.partId === p.id);
    const inUse = mine.reduce((n, a) => n + a.quantity, 0);
    const reserved = holds.reduce((n, r) => (r.partId === p.id ? n + r.quantity : n), 0);
    const available = p.quantity - inUse - reserved;
    const status = available <= 0 ? 'out' : p.lowAt > 0 && available <= p.lowAt ? 'low' : 'ok';
    return { ...p, inUse, reserved, available, status, projectIds: mine.flatMap((a) => (a.projectId ? [a.projectId] : [])) };
  }
  private async views(t: StoreTx): Promise<PartView[]> {
    const [parts, allocs] = [await t.listParts(), await t.listAllocations()];
    const by = new Map<string, Allocation[]>();
    for (const a of allocs) by.set(a.partId, [...(by.get(a.partId) ?? []), a]);
    const held = new Map<string, Reservation[]>();
    for (const r of await t.listReservations()) held.set(r.partId, [...(held.get(r.partId) ?? []), r]);
    return parts.map((p) => this.view(p, by.get(p.id) ?? [], held.get(p.id) ?? []));
  }

  listParts(query: PartQuery = {}): Promise<PartView[]> {
    return this.store.tx(async (t) => {
      let rows = await this.views(t);
      const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      if (words.length) rows = rows.filter((p) => {
        const hay = [p.name, p.partNumber, p.manufacturer, p.description, p.package, p.category, p.notes, p.shelf && `shelf ${p.shelf}`, p.bucket && `bucket ${p.bucket}`, p.catalog?.id, ...p.specs.flatMap((s) => [s.label, s.value])].join(' ').toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      if (query.category) rows = rows.filter((p) => p.category === query.category);
      if (query.shelf !== undefined) rows = rows.filter((p) => p.shelf === query.shelf);
      if (query.bucket !== undefined) rows = rows.filter((p) => p.bucket === query.bucket);
      if (query.projectId) rows = rows.filter((p) => p.projectIds.includes(query.projectId!));
      if (query.status === 'available') rows = rows.filter((p) => p.available > 0);
      if (query.status === 'low') rows = rows.filter((p) => p.status === 'low');
      if (query.status === 'out') rows = rows.filter((p) => p.status === 'out');
      if (query.status === 'in_use') rows = rows.filter((p) => p.inUse > 0);
      const nat = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
      const last = (s: string) => s || '\uffff';
      const cmp: Record<NonNullable<PartQuery['sort']>, (a: PartView, b: PartView) => number> = {
        name: (a, b) => nat(a.name, b.name),
        available: (a, b) => a.available - b.available || nat(a.name, b.name),
        quantity: (a, b) => b.quantity - a.quantity || nat(a.name, b.name),
        updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
        location: (a, b) => nat(last(a.shelf), last(b.shelf)) || nat(last(a.bucket), last(b.bucket)) || nat(a.name, b.name),
      };
      return rows.sort(cmp[query.sort ?? 'name']);
    }, { readonly: true });
  }

  getPart(id: string): Promise<PartDetail> {
    return this.store.tx(async (t) => {
      const p = await this.mustPart(t, id);
      const allocs = await t.listAllocations({ partId: id });
      const holds = await t.listReservations({ partId: id });
      const names = new Map((await t.listProjects()).map((x) => [x.id, x.name]));
      return {
        ...this.view(p, allocs, holds),
        reservedFor: holds.map((r) => ({ projectId: r.projectId, projectName: names.get(r.projectId) ?? null, quantity: r.quantity, actor: r.actor })),
        usedIn: allocs.map((a) => ({ projectId: a.projectId, projectName: a.projectId ? names.get(a.projectId) ?? null : null, quantity: a.quantity })),
        recent: await t.listMovements({ partId: id, limit: 12 }),
      };
    }, { readonly: true });
  }

  summary(): Promise<Summary> {
    return this.store.tx(async (t) => {
      const rows = await this.views(t);
      const projects = await t.listProjects();
      const onBench = (await t.listAllocations({ projectId: null })).reduce((n, a) => n + a.quantity, 0);
      const sum = (f: (p: PartView) => number, r = rows) => r.reduce((n, p) => n + f(p), 0);
      const byCategory = CATEGORIES.map((category) => {
        const r = rows.filter((p) => p.category === category);
        return { category, types: r.length, units: sum((p) => p.quantity, r), available: sum((p) => p.available, r) };
      }).filter((c) => c.types > 0).sort((a, b) => b.units - a.units);
      return {
        partTypes: rows.length, units: sum((p) => p.quantity), available: sum((p) => p.available),
        inProjects: sum((p) => p.inUse) - onBench, onBench, reserved: sum((p) => p.reserved),
        low: rows.filter((p) => p.status === 'low').length, out: rows.filter((p) => p.status === 'out').length,
        projects: projects.length, activeProjects: projects.filter((p) => p.status === 'active').length, byCategory,
      };
    }, { readonly: true });
  }

  facets(): Promise<Facets> {
    return this.store.tx(async (t) => {
      const parts = await t.listParts();
      const count = <K extends string>(f: (p: Part) => K) => {
        const m = new Map<K, number>();
        for (const p of parts) { const k = f(p); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
        const nat = new Intl.Collator('en', { numeric: true }).compare;
        return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => nat(a.value, b.value));
      };
      return { categories: count((p) => p.category), shelves: count((p) => p.shelf), buckets: count((p) => p.bucket) };
    }, { readonly: true });
  }

  movements(f: { partId?: string; projectId?: string; limit?: number } = {}) {
    return this.store.tx((t) => t.listMovements({ ...f, limit: Math.min(f.limit ?? 50, 500) }), { readonly: true });
  }

  /* ---- parts ---- */
  private async mustPart(t: StoreTx, id: string, lock = false) {
    const p = await t.getPart(id, { lock });
    if (!p) throw new AppError('not_found', 'That part does not exist. It may have been deleted.');
    return p;
  }
  private async mustProject(t: StoreTx, id: string) {
    const p = await t.getProject(id);
    if (!p) throw new AppError('not_found', 'That project does not exist. It may have been deleted.');
    return p;
  }
  private whole(n: unknown, what: string, min: number) {
    const v = Number(n);
    if (!Number.isInteger(v) || v < min || v > 1_000_000_000) throw new AppError('invalid', `${what} must be a whole number of at least ${min}.`);
    return v;
  }
  private clean(i: PartPatch): Partial<Part> {
    const o: Partial<Part> = {};
    if (i.name !== undefined) { o.name = text(i.name, 120); if (!o.name) throw new AppError('invalid', 'Give the part a name.'); }
    if (i.category !== undefined) { if (!CATEGORIES.includes(i.category as Category)) throw new AppError('invalid', `Unknown category "${i.category}". Use one of: ${CATEGORIES.join(', ')}.`); o.category = i.category; }
    for (const k of ['partNumber', 'manufacturer', 'package', 'shelf', 'bucket'] as const) if (i[k] !== undefined) o[k] = text(i[k], 80);
    if (i.description !== undefined) o.description = text(i.description, 500);
    if (i.notes !== undefined) o.notes = text(i.notes, 4000);
    if (i.datasheetUrl !== undefined) { const u = text(i.datasheetUrl, 1000); if (u && !/^https?:\/\//i.test(u)) throw new AppError('invalid', 'The datasheet link must start with http:// or https://.'); o.datasheetUrl = u; }
    if (i.lowAt !== undefined) o.lowAt = this.whole(i.lowAt, 'The low-stock level', 0);
    if (i.icon !== undefined) o.icon = i.icon ? text(i.icon, 40) : null;
    if (i.catalog !== undefined) o.catalog = i.catalog;
    if (i.specs !== undefined) {
      if (i.specs.length > 8) throw new AppError('invalid', 'A part can have up to 8 extra fields.');
      o.specs = i.specs.map((s) => ({ label: text(s.label, 40), value: text(s.value, 120) })).filter((s) => s.label || s.value);
    }
    return o;
  }
  private movement(kind: MovementKind, part: Part, who: Who, quantity: number, project: Project | null, note?: string): Movement {
    return { id: randomUUID(), at: now(), kind, partId: part.id, partName: part.name, projectId: project?.id ?? null, projectName: project?.name ?? null, quantity, actor: text(who.actor, 60) || 'You', note: text(note, 500) };
  }

  private newPart(input: PartInput): Part {
    const quantity = this.whole(input.quantity ?? 0, 'Quantity', 0);
    const c = this.clean({ ...input, name: input.name ?? '' });
    const at = now();
    const part: Part = {
      id: randomUUID(), name: '', category: 'other', partNumber: '', manufacturer: '', description: '', package: '', specs: [], notes: '', datasheetUrl: '',
      lowAt: 0, shelf: '', bucket: '', icon: null, imageKey: null, model: null, catalog: null, ...c, quantity, createdAt: at, updatedAt: at,
    };
    return part;
  }

  async createPart(input: PartInput, who: Who): Promise<PartView> {
    const part = this.newPart(input), { quantity } = part;
    const m = quantity > 0 ? this.movement('added', part, who, quantity, null) : null;
    await this.store.tx(async (t) => { await t.putPart(part); if (m) await t.addMovement(m); });
    const v = this.view(part, [], []);
    this.emit({ type: 'part.created', part: v });
    if (m) this.emit({ type: 'movement', movement: m, part: v });
    return v;
  }

  /**
   * Parts that arrived together, saved all at once. A part that is already here gets more stock instead of a
   * second drawer. A line that can't be saved is reported and the rest go ahead.
   */
  async receive(lines: ShipmentLine[], who: Who, existing: Existing = 'restock'): Promise<Receipt> {
    const skipped: Receipt['skipped'] = [], events: AppEvent[] = [], stock: [PartView, PartView][] = [];
    const received = new Map<string, Received>();
    await this.store.tx(async (t) => {
      const parts = await t.listParts(), allocs = await t.listAllocations(), holds = await t.listReservations();
      // Only drawers that were here before count as "already here" when a person asked to skip or separate them
      const before = new Set(parts.map((p) => p.id));
      for (const { partId, ...input } of lines) {
        let n: number, fresh: Part;
        try { fresh = this.newPart(input); n = fresh.quantity; }
        catch (e) { if (!(e instanceof AppError)) throw e; skipped.push({ name: String(input.name), reason: e.message }); continue; }
        const found = matches(existing === 'separate' ? parts.filter((p) => !before.has(p.id)) : parts, { ...input, partId });
        const old = found[0];
        if (partId && !old) { skipped.push({ name: fresh.name, reason: 'That part is not in the inventory any more.' }); continue; }
        if (old && (n === 0 || (existing === 'skip' && before.has(old.id)))) { skipped.push({ name: fresh.name, reason: 'You already have it.' }); continue; }
        const part = old ? { ...old, quantity: old.quantity + n, updatedAt: fresh.updatedAt } : fresh;
        if (old) this.whole(part.quantity, 'Quantity', 0);
        const m = n > 0 ? this.movement('added', part, who, n, null) : null;
        await t.putPart(part);
        if (m) await t.addMovement(m);
        if (old) parts[parts.indexOf(old)] = part; else parts.push(part);
        const entry = received.get(part.id) ?? { partId: part.id, name: part.name, quantity: 0, created: !old, movementId: null };
        received.set(part.id, { ...entry, quantity: entry.quantity + n, movementId: m?.id ?? entry.movementId });
        const view = this.view(part, allocs, holds);
        if (!old) events.push({ type: 'part.created', part: view });
        if (m) events.push({ type: 'movement', movement: m, part: view });
        if (old) stock.push([this.view(old, allocs, holds), view]);
      }
    });
    for (const e of events) this.emit(e);
    for (const [a, b] of stock) this.stockEvents(a, b);
    return { received: [...received.values()], skipped };
  }

  /** Takes a shipment back out. A part whose stock has changed since is left alone. Returns files to delete. */
  async undoReceive(received: Received[], who: Who): Promise<{ undone: number; kept: Receipt['skipped']; orphans: string[] }> {
    const kept: Receipt['skipped'] = [], events: AppEvent[] = [], stock: [PartView, PartView][] = [], orphans: string[] = [];
    let undone = 0;
    await this.store.tx(async (t) => {
      for (const r of received) {
        const old = await t.getPart(r.partId, { lock: true });
        if (!old) { kept.push({ name: r.name, reason: 'It has been deleted already.' }); continue; }
        const [last] = await t.listMovements({ partId: r.partId, limit: 1 });
        const allocs = await t.listAllocations({ partId: r.partId });
        const out = allocs.reduce((n, a) => n + a.quantity, 0);
        if ((last?.id ?? null) !== r.movementId || old.quantity - r.quantity < out) { kept.push({ name: old.name, reason: 'Its stock has changed since.' }); continue; }
        const holds = await t.listReservations({ partId: r.partId });
        if (r.created && holds.length) { kept.push({ name: old.name, reason: 'It is reserved for a project.' }); continue; }
        if (r.created) {
          await t.deletePart(old.id);
          orphans.push(...[old.imageKey, old.model?.key].filter((k): k is string => !!k));
          events.push({ type: 'part.deleted', partId: old.id, name: old.name });
        } else {
          const part = { ...old, quantity: old.quantity - r.quantity };
          const m = this.movement('counted', part, who, part.quantity, null, 'Undid a shipment');
          await t.putPart({ ...part, updatedAt: m.at });
          await t.addMovement(m);
          const now = this.view(part, allocs, await this.trim(t, part, allocs, holds));
          events.push({ type: 'movement', movement: m, part: now });
          stock.push([this.view(old, allocs, holds), now]);
        }
        undone++;
      }
    });
    for (const e of events) this.emit(e);
    for (const [a, b] of stock) this.stockEvents(a, b);
    return { undone, kept, orphans };
  }

  async updatePart(id: string, patch: PartPatch, who: Who): Promise<PartView> {
    const c = this.clean(patch);
    const r = await this.store.tx(async (t) => {
      const old = await this.mustPart(t, id, true);
      const part: Part = { ...old, ...c, updatedAt: now() };
      await t.putPart(part);
      let m: Movement | null = null;
      if (part.shelf !== old.shelf || part.bucket !== old.bucket) {
        const loc = (p: Part) => [p.shelf && `shelf ${p.shelf}`, p.bucket && `bucket ${p.bucket}`].filter(Boolean).join(', ') || 'no location';
        m = this.movement('moved', part, who, 0, null, `${loc(old)} to ${loc(part)}`);
        await t.addMovement(m);
      }
      const allocs = await t.listAllocations({ partId: id }), holds = await t.listReservations({ partId: id });
      return { before: this.view(old, allocs, holds), after: this.view(part, allocs, holds), m };
    });
    this.emit({ type: 'part.updated', part: r.after });
    if (r.m) this.emit({ type: 'movement', movement: r.m, part: r.after });
    this.stockEvents(r.before, r.after);
    return r.after;
  }

  /** Set or clear the photo / 3D model. Returns the blob key that is no longer used, if any. */
  async setFile(id: string, f: { imageKey?: string | null; model?: ModelRef | null }): Promise<{ part: PartView; orphan: string[] }> {
    const r = await this.store.tx(async (t) => {
      const old = await this.mustPart(t, id, true);
      const part: Part = { ...old, ...(f.imageKey !== undefined && { imageKey: f.imageKey }), ...(f.model !== undefined && { model: f.model }), updatedAt: now() };
      await t.putPart(part);
      const orphan = [f.imageKey !== undefined && old.imageKey !== part.imageKey ? old.imageKey : null, f.model !== undefined && old.model?.key !== part.model?.key ? old.model?.key : null].filter((k): k is string => !!k);
      return { part: this.view(part, await t.listAllocations({ partId: id }), await t.listReservations({ partId: id })), orphan };
    });
    this.emit({ type: 'part.updated', part: r.part });
    return r;
  }

  /** Returns blob keys to delete */
  async deletePart(id: string): Promise<string[]> {
    const p = await this.store.tx(async (t) => {
      const p = await this.mustPart(t, id, true);
      const used = (await t.listAllocations({ partId: id })).reduce((n, a) => n + a.quantity, 0);
      if (used) throw new AppError('conflict', `${used} of these ${used === 1 ? 'is' : 'are'} still out. Put them back or mark them used up first.`);
      const held = (await t.listReservations({ partId: id })).reduce((n, r) => n + r.quantity, 0);
      if (held) throw new AppError('conflict', `${held} of these ${held === 1 ? 'is' : 'are'} reserved for a project. Release ${held === 1 ? 'it' : 'them'} first.`);
      await t.deletePart(id);
      return p;
    });
    this.emit({ type: 'part.deleted', partId: id, name: p.name });
    return [p.imageKey, p.model?.key].filter((k): k is string => !!k);
  }

  /* ---- stock movements ---- */
  private stockEvents(before: PartView, after: PartView) {
    if (before.status !== after.status && after.status === 'low' && before.status === 'ok') this.emit({ type: 'stock.low', part: after });
    if (before.status !== after.status && after.status === 'out') this.emit({ type: 'stock.out', part: after });
  }
  private async change(partId: string, who: Who, fn: (t: StoreTx, part: Part, allocs: Allocation[]) => Promise<{ part?: Part; m: Movement }>) {
    const r = await this.store.tx(async (t) => {
      const old = await this.mustPart(t, partId, true);
      const allocs = await t.listAllocations({ partId });
      const holds = await t.listReservations({ partId });
      const before = this.view(old, allocs, holds);
      const { part = old, m } = await fn(t, old, allocs);
      const saved = { ...part, updatedAt: m.at };
      await t.putPart(saved);
      await t.addMovement(m);
      const out = await t.listAllocations({ partId });
      return { before, after: this.view(saved, out, await this.trim(t, saved, out, await t.listReservations({ partId }))), m };
    });
    this.emit({ type: 'movement', movement: r.m, part: r.after });
    this.stockEvents(r.before, r.after);
    return { part: r.after, movement: r.m };
  }

  /** Take units out of the drawer, into a project or onto the bench. They can be put back. */
  usePart(partId: string, a: MoveArgs, who: Who) {
    const n = this.whole(a.quantity ?? 1, 'Quantity', 1);
    return this.change(partId, who, async (t, part, allocs) => {
      const holds = await t.listReservations({ partId });
      const project = a.projectId ? await this.mustProject(t, a.projectId) : null;
      // A project may take what was reserved for it; nobody else may
      const own = project ? holds.find((r) => r.projectId === project.id) : undefined;
      const avail = this.view(part, allocs, holds).available + (own?.quantity ?? 0);
      const elsewhere = holds.reduce((s, r) => s + r.quantity, 0) - (own?.quantity ?? 0);
      if (n > avail) throw new AppError('not_enough', `${avail > 0 ? `Only ${avail} of ${part.name} ${avail === 1 ? 'is' : 'are'} available, not ${n}.` : `No ${part.name} available.`}${elsewhere ? ` ${elsewhere} more ${elsewhere === 1 ? 'is' : 'are'} reserved for ${own ? 'other projects' : 'a project'}.` : ''}`, { available: avail, requested: n });
      const cur = allocs.find((x) => x.projectId === (project?.id ?? null));
      const m = this.movement('used', part, who, n, project, a.note);
      await t.putAllocation({ id: cur?.id ?? randomUUID(), partId, projectId: project?.id ?? null, quantity: (cur?.quantity ?? 0) + n, updatedAt: m.at });
      if (own) { if (n >= own.quantity) await t.deleteReservation(own.id); else await t.putReservation({ ...own, quantity: own.quantity - n, updatedAt: m.at }); }
      return { m };
    });
  }

  /** Where to take from when the caller did not say: the only place it is out, else it is ambiguous. */
  private async pick(t: StoreTx, part: Part, allocs: Allocation[], projectId: string | null | undefined) {
    if (projectId === undefined) {
      if (allocs.length === 1) return allocs[0]!;
      if (!allocs.length) throw new AppError('conflict', `No ${part.name} is out, so there is nothing to put back. To add new stock, restock it.`);
      const names = new Map((await t.listProjects()).map((p) => [p.id, p.name]));
      throw new AppError('conflict', `${part.name} is out in more than one place. Say which project it comes from.`, { outIn: allocs.map((x) => ({ projectId: x.projectId, project: x.projectId ? names.get(x.projectId) : 'On the bench', quantity: x.quantity })) });
    }
    const hit = allocs.find((x) => x.projectId === projectId);
    if (!hit) throw new AppError('conflict', `No ${part.name} is out ${projectId ? 'in that project' : 'on the bench'}.`);
    return hit;
  }
  private async reduce(t: StoreTx, al: Allocation, n: number, part: Part) {
    if (n > al.quantity) throw new AppError('not_enough', `Only ${al.quantity} of ${part.name} ${al.quantity === 1 ? 'is' : 'are'} out there, not ${n}.`, { out: al.quantity, requested: n });
    if (n === al.quantity) await t.deleteAllocation(al.id); else await t.putAllocation({ ...al, quantity: al.quantity - n, updatedAt: now() });
  }

  /** Put units back in the drawer. */
  returnPart(partId: string, a: MoveArgs, who: Who) {
    return this.change(partId, who, async (t, part, allocs) => {
      const al = await this.pick(t, part, allocs, a.projectId);
      const n = this.whole(a.quantity ?? 1, 'Quantity', 1);
      await this.reduce(t, al, n, part);
      return { m: this.movement('returned', part, who, n, al.projectId ? await t.getProject(al.projectId) : null, a.note) };
    });
  }

  /** New stock arrived. */
  restock(partId: string, a: MoveArgs, who: Who) {
    const n = this.whole(a.quantity ?? 1, 'Quantity', 1);
    return this.change(partId, who, async (_t, part) => ({ part: { ...part, quantity: part.quantity + n }, m: this.movement('added', part, who, n, null, a.note) }));
  }

  /** Gone for good (soldered in, broken, lost). From the drawer, or from a project/bench when projectId is given (null = bench). */
  consume(partId: string, a: MoveArgs, who: Who) {
    const n = this.whole(a.quantity ?? 1, 'Quantity', 1);
    return this.change(partId, who, async (t, part, allocs) => {
      let project: Project | null = null;
      if (a.projectId !== undefined) {
        const al = await this.pick(t, part, allocs, a.projectId);
        await this.reduce(t, al, n, part);
        project = al.projectId ? await t.getProject(al.projectId) : null;
      } else {
        // Gone is gone, even if a plan had claimed it: change() then trims the reservations
        const avail = part.quantity - this.view(part, allocs, []).inUse;
        if (n > avail) throw new AppError('not_enough', `Only ${avail} of ${part.name} ${avail === 1 ? 'is' : 'are'} in the drawer, not ${n}.`, { available: avail, requested: n });
      }
      return { part: { ...part, quantity: part.quantity - n }, m: this.movement('consumed', part, who, n, project, a.note) };
    });
  }

  /** You counted the drawer: set what is actually in it. Units out in projects are untouched. */
  count(partId: string, a: { inDrawer: number; note?: string }, who: Who) {
    const n = this.whole(a.inDrawer, 'The count', 0);
    return this.change(partId, who, async (_t, part, allocs) => {
      const quantity = n + this.view(part, allocs, []).inUse;
      return { part: { ...part, quantity }, m: this.movement('counted', part, who, quantity, null, a.note) };
    });
  }

  /* ---- reservations ---- */
  /** Never leave more reserved than the drawer holds. The newest claims give way first. Returns what is still held. */
  private async trim(t: StoreTx, part: Part, allocs: Allocation[], holds: Reservation[]): Promise<Reservation[]> {
    let over = holds.reduce((n, r) => n + r.quantity, 0) - (part.quantity - this.view(part, allocs, []).inUse);
    if (over <= 0) return holds;
    const left = new Map(holds.map((r) => [r.id, r]));
    for (const r of [...holds].reverse()) {
      if (over <= 0) break;
      const cut = Math.min(over, r.quantity);
      over -= cut;
      if (cut === r.quantity) { await t.deleteReservation(r.id); left.delete(r.id); }
      else { const next = { ...r, quantity: r.quantity - cut }; await t.putReservation(next); left.set(r.id, next); }
    }
    return [...left.values()];
  }

  /**
   * Hold units for a project without taking them out of the drawer. `quantity` is the new total held for that
   * project, so asking twice is harmless; 0 releases it.
   */
  async reserve(partId: string, a: { projectId: string; quantity: number }, who: Who): Promise<{ part: PartView; project: Project; quantity: number; previous: number }> {
    const n = this.whole(a.quantity, 'Quantity', 0);
    const r = await this.store.tx(async (t) => {
      const part = await this.mustPart(t, partId, true);
      const project = await this.mustProject(t, a.projectId);
      const allocs = await t.listAllocations({ partId }), holds = await t.listReservations({ partId });
      const own = holds.find((x) => x.projectId === project.id);
      const before = this.view(part, allocs, holds), previous = own?.quantity ?? 0;
      if (n > previous) {
        if (project.status === 'done') throw new AppError('conflict', `${project.name} is finished. Reopen it to reserve parts for it.`);
        const free = before.available + previous;
        if (n > free) throw new AppError('not_enough', free > 0 ? `Only ${free} of ${part.name} ${free === 1 ? 'is' : 'are'} free to reserve, not ${n}.` : `No ${part.name} is free to reserve.`, { available: free, requested: n });
      }
      if (n !== previous) {
        if (n === 0) await t.deleteReservation(own!.id);
        else await t.putReservation({ id: own?.id ?? randomUUID(), partId, projectId: project.id, quantity: n, actor: text(who.actor, 60) || 'You', updatedAt: now() });
      }
      return { before, after: this.view(part, allocs, await t.listReservations({ partId })), project, previous };
    });
    if (r.previous !== n) {
      this.emit({ type: 'part.updated', part: r.after });
      this.emit({ type: 'project.updated', project: r.project });
      this.stockEvents(r.before, r.after);
    }
    return { part: r.after, project: r.project, quantity: n, previous: r.previous };
  }

  /** Building starts: everything reserved for the project comes out of the drawers, and a planned project goes active. */
  async startBuild(projectId: string, who: Who): Promise<{ project: Project; taken: { part: PartView; quantity: number }[] }> {
    const r = await this.store.tx(async (t) => {
      const old = await this.mustProject(t, projectId);
      const holds = await t.listReservations({ projectId });
      if (!holds.length) throw new AppError('conflict', `Nothing is reserved for ${old.name}.`);
      const moved: { part: PartView; movement: Movement; quantity: number }[] = [];
      for (const h of holds) {
        const part = await this.mustPart(t, h.partId, true);
        const allocs = await t.listAllocations({ partId: h.partId });
        const cur = allocs.find((x) => x.projectId === projectId);
        const m = this.movement('used', part, who, h.quantity, old);
        await t.putAllocation({ id: cur?.id ?? randomUUID(), partId: part.id, projectId, quantity: (cur?.quantity ?? 0) + h.quantity, updatedAt: m.at });
        await t.deleteReservation(h.id);
        const saved = { ...part, updatedAt: m.at };
        await t.putPart(saved);
        await t.addMovement(m);
        moved.push({ part: this.view(saved, await t.listAllocations({ partId: part.id }), await t.listReservations({ partId: part.id })), movement: m, quantity: h.quantity });
      }
      const project: Project = old.status === 'active' ? old : { ...old, status: 'active', updatedAt: now() };
      if (project !== old) await t.putProject(project);
      return { project, moved };
    });
    for (const x of r.moved) this.emit({ type: 'movement', movement: x.movement, part: x.part });
    this.emit({ type: 'project.updated', project: r.project });
    return { project: r.project, taken: r.moved.map(({ part, quantity }) => ({ part, quantity })) };
  }

  /** Drops every reservation a project holds, inside the caller's transaction. Returns the parts that are free again. */
  private async releaseAll(t: StoreTx, projectId: string): Promise<PartView[]> {
    const freed: PartView[] = [];
    for (const h of await t.listReservations({ projectId })) {
      await t.deleteReservation(h.id);
      const part = await t.getPart(h.partId);
      if (part) freed.push(this.view(part, await t.listAllocations({ partId: part.id }), await t.listReservations({ partId: part.id })));
    }
    return freed;
  }

  /* ---- projects ---- */
  listProjects(): Promise<ProjectView[]> {
    return this.store.tx(async (t) => {
      const allocs = await t.listAllocations(), holds = await t.listReservations();
      const order = { active: 0, planned: 1, done: 2 };
      return (await t.listProjects()).map((p) => {
        const mine = allocs.filter((a) => a.projectId === p.id), held = holds.filter((r) => r.projectId === p.id);
        return { ...p, partCount: mine.length, unitCount: mine.reduce((n, a) => n + a.quantity, 0), reservedCount: held.reduce((n, r) => n + r.quantity, 0), holds: mine.map((a) => ({ partId: a.partId, quantity: a.quantity })), reserved: held.map((r) => ({ partId: r.partId, quantity: r.quantity })) };
      }).sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
    }, { readonly: true });
  }
  getProject(id: string): Promise<ProjectDetail> {
    return this.store.tx(async (t) => {
      const p = await this.mustProject(t, id);
      const rows = new Map((await this.views(t)).map((v) => [v.id, v]));
      const mine = await t.listAllocations({ projectId: id });
      const parts = mine.flatMap((a) => { const part = rows.get(a.partId); return part ? [{ part, quantity: a.quantity }] : []; }).sort((a, b) => a.part.name.localeCompare(b.part.name));
      const held = await t.listReservations({ projectId: id });
      const reservedParts = held.flatMap((r) => { const part = rows.get(r.partId); return part ? [{ part, quantity: r.quantity, actor: r.actor }] : []; }).sort((a, b) => a.part.name.localeCompare(b.part.name));
      return { ...p, partCount: parts.length, unitCount: parts.reduce((n, x) => n + x.quantity, 0), reservedCount: held.reduce((n, r) => n + r.quantity, 0), holds: mine.map((a) => ({ partId: a.partId, quantity: a.quantity })), reserved: held.map((r) => ({ partId: r.partId, quantity: r.quantity })), parts, reservedParts, recent: await t.listMovements({ projectId: id, limit: 12 }) };
    }, { readonly: true });
  }
  private async uniqueName(t: StoreTx, name: string, except?: string) {
    if ((await t.listProjects()).some((p) => p.id !== except && p.name.toLowerCase() === name.toLowerCase())) throw new AppError('conflict', `There is already a project called "${name}".`);
  }
  async createProject(i: ProjectInput): Promise<Project> {
    const name = text(i.name, 80); if (!name) throw new AppError('invalid', 'Give the project a name.');
    const status = this.projectStatus(i.status ?? 'active');
    const at = now();
    const p: Project = { id: randomUUID(), name, description: text(i.description, 2000), status, imageKey: null, createdAt: at, updatedAt: at };
    await this.store.tx(async (t) => { await this.uniqueName(t, name); await t.putProject(p); });
    this.emit({ type: 'project.created', project: p });
    return p;
  }
  private projectStatus(s: string) { if (!['planned', 'active', 'done'].includes(s)) throw new AppError('invalid', 'Project status must be planned, active or done.'); return s as Project['status']; }
  async updateProject(id: string, i: Partial<ProjectInput>): Promise<Project> {
    const { p, freed } = await this.store.tx(async (t) => {
      const old = await this.mustProject(t, id);
      const p: Project = { ...old, updatedAt: now() };
      if (i.name !== undefined) { p.name = text(i.name, 80); if (!p.name) throw new AppError('invalid', 'Give the project a name.'); await this.uniqueName(t, p.name, id); }
      if (i.description !== undefined) p.description = text(i.description, 2000);
      if (i.status !== undefined) p.status = this.projectStatus(i.status);
      await t.putProject(p);
      // A finished project has no plans left to hold parts for
      return { p, freed: p.status === 'done' ? await this.releaseAll(t, id) : [] };
    });
    for (const part of freed) this.emit({ type: 'part.updated', part });
    this.emit({ type: 'project.updated', project: p });
    return p;
  }
  /** Refuses while parts are out in it, unless returnParts puts them all back first. */
  async deleteProject(id: string, o: { returnParts?: boolean }, who: Who) {
    const detail = await this.getProject(id);
    if (detail.parts.length && !o.returnParts) throw new AppError('conflict', `${detail.name} still holds ${detail.unitCount} part${detail.unitCount === 1 ? '' : 's'}. Put them back first, or delete the project and put everything back.`);
    for (const x of detail.parts) await this.returnPart(x.part.id, { projectId: id, quantity: x.quantity, note: 'Project deleted' }, who);
    const freed = await this.store.tx(async (t) => {
      if ((await t.listAllocations({ projectId: id })).length) throw new AppError('conflict', 'A part was added to this project just now. Try again.');
      const freed = await this.releaseAll(t, id);
      await t.deleteProject(id);
      return freed;
    });
    for (const part of freed) this.emit({ type: 'part.updated', part });
    this.emit({ type: 'project.deleted', projectId: id, name: detail.name });
  }

  /* ---- shop map ---- */
  mapUnits(): Promise<MapUnit[]> { return this.store.tx((t) => t.listMapUnits(), { readonly: true }); }
  private spots(list: NonNullable<MapUnitInput['spots']>): MapSpot[] {
    if (list.length > MAX_SPOTS) throw new AppError('invalid', `One unit can hold ${MAX_SPOTS} shelves. Add another unit for the rest.`);
    const unit = (n: number, min = 0) => Math.min(1, Math.max(min, Math.round((Number(n) || 0) * 10_000) / 10_000));
    const seen = new Set<string>();
    return list.map((s) => {
      const shelf = text(s.shelf, 80), bucket = text(s.bucket, 80);
      if (!shelf && !bucket) throw new AppError('invalid', 'Every box on the map needs a shelf or a bucket name.');
      const w = unit(s.w, 0.02), h = unit(s.h, 0.02);
      const id = s.id && !seen.has(s.id) ? s.id : randomUUID();
      seen.add(id);
      return { id, shelf, bucket, w, h, x: Math.min(unit(s.x), 1 - w), y: Math.min(unit(s.y), 1 - h) };
    });
  }
  private unitName(v: unknown) {
    const name = text(v, 80);
    if (!name) throw new AppError('invalid', 'Give it a name, such as "Garage rack".');
    return name;
  }
  private aspect(v: number) { return Math.min(4, Math.max(0.25, Number(v) || 1)); }
  private async mustUnit(t: StoreTx, id: string) {
    const u = (await t.listMapUnits()).find((x) => x.id === id);
    if (!u) throw new AppError('not_found', 'That part of the map is gone.');
    return u;
  }
  async createMapUnit(i: MapUnitInput): Promise<MapUnit> {
    const at = now();
    const u: MapUnit = { id: randomUUID(), name: this.unitName(i.name), imageKey: null, aspect: this.aspect(i.aspect ?? 1), spots: this.spots(i.spots ?? []), createdAt: at, updatedAt: at };
    await this.store.tx(async (t) => {
      if ((await t.listMapUnits()).length >= MAX_UNITS) throw new AppError('invalid', `The map can hold ${MAX_UNITS} units.`);
      await t.putMapUnit(u);
    });
    this.emit({ type: 'map.updated' });
    return u;
  }
  async updateMapUnit(id: string, patch: Partial<MapUnitInput>): Promise<MapUnit> {
    const u = await this.store.tx(async (t) => {
      const old = await this.mustUnit(t, id);
      const u: MapUnit = { ...old, ...(patch.name !== undefined && { name: this.unitName(patch.name) }), ...(patch.aspect !== undefined && { aspect: this.aspect(patch.aspect) }), ...(patch.spots && { spots: this.spots(patch.spots) }), updatedAt: now() };
      await t.putMapUnit(u);
      return u;
    });
    this.emit({ type: 'map.updated' });
    return u;
  }
  /** Returns the photo that is no longer used, if any. */
  async setMapImage(id: string, imageKey: string | null): Promise<{ unit: MapUnit; orphan: string[] }> {
    const r = await this.store.tx(async (t) => {
      const old = await this.mustUnit(t, id);
      const unit: MapUnit = { ...old, imageKey, updatedAt: now() };
      await t.putMapUnit(unit);
      return { unit, orphan: old.imageKey && old.imageKey !== imageKey ? [old.imageKey] : [] };
    });
    this.emit({ type: 'map.updated' });
    return r;
  }
  /** Returns blob keys to delete. Parts keep their shelf names. */
  async deleteMapUnit(id: string): Promise<string[]> {
    const u = await this.store.tx(async (t) => { const u = await this.mustUnit(t, id); await t.deleteMapUnit(id); return u; });
    this.emit({ type: 'map.updated' });
    return u.imageKey ? [u.imageKey] : [];
  }

  /* ---- backup ---- */
  exportAll(): Promise<Snapshot> {
    return this.store.tx(async (t) => ({ format: 'putback' as const, version: 1 as const, exportedAt: now(), parts: await t.listParts(), projects: await t.listProjects(), allocations: await t.listAllocations(), reservations: await t.listReservations(), movements: (await t.listMovements({ limit: 1_000_000 })).reverse(), ...(await t.listMapUnits().then((u) => u.length ? { mapUnits: u } : {})) }), { readonly: true });
  }
  /** Replaces everything. */
  async restore(s: Snapshot) {
    if (s?.format !== 'putback' || s.version !== 1 || !Array.isArray(s.parts)) throw new AppError('invalid', 'That file is not a putback backup.');
    await writeSnapshot(this.store, s);
    this.emit({ type: 'reset' });
  }
}

export async function writeSnapshot(store: Store, s: Snapshot) {
  await store.tx(async (t) => {
    await t.clear();
    for (const p of s.projects) await t.putProject(p);
    for (const p of s.parts) await t.putPart(p);
    for (const a of s.allocations) await t.putAllocation(a);
    for (const r of s.reservations ?? []) await t.putReservation(r);
    for (const u of s.mapUnits ?? []) await t.putMapUnit(u);
    for (const m of s.movements) await t.addMovement(m);
  });
}
