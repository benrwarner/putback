/** Shared vocabulary for the whole app. The web client imports types from here too (type-only). */

export const CATEGORIES = [
  'resistor', 'capacitor', 'inductor', 'diode', 'led', 'transistor', 'ic', 'microcontroller',
  'sensor', 'display', 'motor', 'power', 'battery', 'connector', 'cable', 'switch', 'relay',
  'audio', 'wireless', 'board', 'fastener', 'mechanical', 'tool', 'material', 'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Spec { label: string; value: string }

/** Where a part's facts came from, when it was added from a catalog. */
export interface CatalogRef { provider: string; id: string; url?: string; /** kept so an exact 3D model can be found later, whichever catalog the part came from */ lcscId?: string }

export interface ModelRef {
  /** Blob key; served from /api/v1/files/:key */
  key: string;
  format: 'obj' | 'step' | 'wrl' | 'stl' | 'glb' | '3mf';
  /** 'exact' = model of this very part; 'package' = right package/footprint, not this exact part */
  match: 'exact' | 'package' | 'uploaded';
  source: string;
  sourceUrl?: string;
  license?: string;
}

export interface Part {
  id: string;
  name: string;
  category: Category;
  /** Manufacturer part number or the user's own number */
  partNumber: string;
  manufacturer: string;
  description: string;
  /** Electronics package / physical size, e.g. "SOIC-8", "0603", "M3x10" */
  package: string;
  /** Up to 8 free label/value fields */
  specs: Spec[];
  notes: string;
  datasheetUrl: string;
  /** Everything owned, wherever it is (drawer + projects + bench) */
  quantity: number;
  /** Warn when available <= this. 0 = never warn (but still "out" at 0 available) */
  lowAt: number;
  shelf: string;
  bucket: string;
  /** Icon override; null = category default */
  icon: string | null;
  imageKey: string | null;
  model: ModelRef | null;
  catalog: CatalogRef | null;
  createdAt: string;
  updatedAt: string;
}

export type StockStatus = 'ok' | 'low' | 'out';
export interface PartView extends Part {
  /** free to take: quantity - inUse - reserved. The drawer physically holds available + reserved. */
  available: number;
  /** held for projects that are still being planned or built: in the drawer, but spoken for */
  reserved: number;
  /** sum of allocations */
  inUse: number;
  status: StockStatus;
  projectIds: string[];
}

export type ProjectStatus = 'planned' | 'active' | 'done';
export interface Project {
  id: string; name: string; description: string; status: ProjectStatus;
  imageKey: string | null; createdAt: string; updatedAt: string;
}

/** Units of a part that are out of their drawer. projectId null = "on the bench" (taken, no project). */
export interface Allocation { id: string; partId: string; projectId: string | null; quantity: number; updatedAt: string }

/** Units still in their drawer that a project has claimed, usually while it is being planned. One per part and project. */
export interface Reservation { id: string; partId: string; projectId: string; quantity: number; actor: string; updatedAt: string }

export type MovementKind = 'added' | 'used' | 'returned' | 'consumed' | 'counted' | 'moved';
export interface Movement {
  id: string; at: string; kind: MovementKind; partId: string; partName: string;
  projectId: string | null; projectName: string | null;
  /** Always >= 0; for 'counted' it is the new owned total; for 'moved' it is 0 */
  quantity: number;
  /** Who did it: "You", or an agent name such as "Claude" */
  actor: string;
  note: string;
}

export interface ProjectPart { part: PartView; quantity: number }
/** `holds` are out of their drawers; `reserved` are still in them. partCount and unitCount cover holds only. */
export interface ProjectView extends Project { partCount: number; unitCount: number; reservedCount: number; holds: { partId: string; quantity: number }[]; reserved: { partId: string; quantity: number }[] }
export interface ProjectDetail extends ProjectView { parts: ProjectPart[]; reservedParts: (ProjectPart & { actor: string })[]; recent: Movement[] }
export interface PartDetail extends PartView {
  usedIn: { projectId: string | null; projectName: string | null; quantity: number }[];
  reservedFor: { projectId: string; projectName: string | null; quantity: number; actor: string }[];
  recent: Movement[];
}

export interface Summary {
  /** distinct part records */ partTypes: number;
  /** sum(quantity) */ units: number;
  available: number; inProjects: number; onBench: number; reserved: number;
  low: number; out: number;
  projects: number; activeProjects: number;
  byCategory: { category: Category; types: number; units: number; available: number }[];
}
export interface Facets {
  categories: { value: Category; count: number }[];
  shelves: { value: string; count: number }[];
  buckets: { value: string; count: number }[];
}

export interface PartInput {
  name: string; category?: Category; partNumber?: string; manufacturer?: string; description?: string;
  package?: string; specs?: Spec[]; notes?: string; datasheetUrl?: string; quantity?: number; lowAt?: number;
  shelf?: string; bucket?: string; icon?: string | null; catalog?: CatalogRef | null;
}
/** quantity is not patchable: stock only changes through movements, so history always adds up */
export type PartPatch = Partial<Omit<PartInput, 'quantity'>>;
export interface ProjectInput { name: string; description?: string; status?: ProjectStatus }

export interface PartQuery {
  q?: string; category?: Category; shelf?: string; bucket?: string; projectId?: string;
  status?: 'available' | 'low' | 'out' | 'in_use';
  sort?: 'name' | 'available' | 'quantity' | 'updated' | 'location';
}

/* ---- the shop map: where each shelf is, drawn on a photo or a plain shape ---- */
/** A box on a unit that stands for a shelf, or for one bucket on it. Sizes are fractions (0 to 1) of the unit's picture. */
export interface MapSpot { id: string; shelf: string; /** '' = the whole shelf */ bucket: string; x: number; y: number; w: number; h: number }
/** One thing in the room: a rack, a cabinet, a wall. */
export interface MapUnit {
  id: string; name: string;
  /** A photo of it; null = a plain drawing */ imageKey: string | null;
  /** width / height of the drawing, used when there is no photo */ aspect: number;
  spots: MapSpot[]; createdAt: string; updatedAt: string;
}
export interface MapUnitInput { name: string; aspect?: number; spots?: (Omit<MapSpot, 'id'> & { id?: string })[] }

export type AppEvent =
  | { type: 'movement'; movement: Movement; part: PartView }
  | { type: 'part.created' | 'part.updated'; part: PartView }
  | { type: 'part.deleted'; partId: string; name: string }
  | { type: 'project.created' | 'project.updated'; project: Project }
  | { type: 'project.deleted'; projectId: string; name: string }
  /** fires only on the transition into low / out */
  | { type: 'stock.low' | 'stock.out'; part: PartView }
  | { type: 'map.updated' }
  | { type: 'reset' };

export interface Snapshot {
  format: 'putback'; version: 1; exportedAt: string;
  parts: Part[]; projects: Project[]; allocations: Allocation[]; movements: Movement[];
  /** absent in backups made before parts could be reserved */
  reservations?: Reservation[];
  /** the shop map; left out when there is none */
  mapUnits?: MapUnit[];
}

/** Every error a person or agent can cause. `message` must say what happened and what to do. */
export class AppError extends Error {
  constructor(public code: 'not_found' | 'invalid' | 'conflict' | 'not_enough' | 'unavailable' | 'feature_off' | 'unauthorized', message: string, public details?: unknown) { super(message); }
}
