import type { Store, StoreTx } from '../core/adapters.js';
import type { Allocation, MapUnit, Movement, Part, Project, Reservation } from '../core/types.js';

export interface MemoryState { parts: Map<string, Part>; projects: Map<string, Project>; allocations: Map<string, Allocation>; reservations: Map<string, Reservation>; movements: Movement[]; mapUnits: Map<string, MapUnit> }
export const emptyState = (): MemoryState => ({ parts: new Map(), projects: new Map(), allocations: new Map(), reservations: new Map(), movements: [], mapUnits: new Map() });

/** Used by tests, and as the engine behind the JSON file store. Transactions run one at a time. */
export class MemoryStore implements Store {
  protected state = emptyState();
  private queue: Promise<unknown> = Promise.resolve();
  async init() {}
  async close() {}
  async ping() {}
  /** Called inside the queue after a successful write; throwing rolls the write back. */
  protected async commit(_s: MemoryState): Promise<void> {}

  tx<T>(fn: (t: StoreTx) => Promise<T>, opts: { readonly?: boolean } = {}): Promise<T> {
    const run = async () => {
      const s = this.state;
      const draft: MemoryState = opts.readonly ? s : { parts: new Map(s.parts), projects: new Map(s.projects), allocations: new Map(s.allocations), reservations: new Map(s.reservations), movements: s.movements.slice(), mapUnits: new Map(s.mapUnits) };
      const out = await fn(this.view(draft));
      if (!opts.readonly) { await this.commit(draft); this.state = draft; }
      return out;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  private view(s: MemoryState): StoreTx {
    const c = <T>(v: T): T => structuredClone(v);
    return {
      listParts: async () => c([...s.parts.values()]),
      getPart: async (id) => c(s.parts.get(id) ?? null),
      putPart: async (p) => { s.parts.set(p.id, c(p)); },
      deletePart: async (id) => { s.parts.delete(id); },
      listProjects: async () => c([...s.projects.values()]),
      getProject: async (id) => c(s.projects.get(id) ?? null),
      putProject: async (p) => { s.projects.set(p.id, c(p)); },
      deleteProject: async (id) => { s.projects.delete(id); },
      listAllocations: async (f = {}) => c([...s.allocations.values()].filter((a) => (f.partId === undefined || a.partId === f.partId) && (f.projectId === undefined || a.projectId === f.projectId))),
      putAllocation: async (a) => { s.allocations.set(a.id, c(a)); },
      deleteAllocation: async (id) => { s.allocations.delete(id); },
      listReservations: async (f = {}) => c([...s.reservations.values()].filter((r) => (f.partId === undefined || r.partId === f.partId) && (f.projectId === undefined || r.projectId === f.projectId))),
      putReservation: async (r) => { s.reservations.set(r.id, c(r)); },
      deleteReservation: async (id) => { s.reservations.delete(id); },
      listMapUnits: async () => c([...s.mapUnits.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))),
      putMapUnit: async (u) => { s.mapUnits.set(u.id, c(u)); },
      deleteMapUnit: async (id) => { s.mapUnits.delete(id); },
      addMovement: async (m) => { s.movements.push(c(m)); },
      // reversed first, so of two in the same millisecond the later one still comes first
      listMovements: async (f = {}) => c(s.movements.filter((m) => (!f.partId || m.partId === f.partId) && (!f.projectId || m.projectId === f.projectId)).reverse().sort((a, b) => b.at.localeCompare(a.at)).slice(0, f.limit ?? 50)),
      clear: async () => { s.parts.clear(); s.projects.clear(); s.allocations.clear(); s.reservations.clear(); s.movements.length = 0; s.mapUnits.clear(); },
    };
  }
}
