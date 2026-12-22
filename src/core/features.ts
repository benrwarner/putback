/** Everything that can be switched off. A feature that is off must not import its modules, open sockets or start timers. */
export const FEATURE_IDS = ['mcp', 'live', 'photos', 'lookup', 'library', 'models3d', 'connections', 'metrics', 'motion'] as const;
export type FeatureId = (typeof FEATURE_IDS)[number];
export type Features = Record<FeatureId, boolean>;
export type PresetId = 'light' | 'balanced' | 'full';

export const PRESETS: Record<PresetId, { label: string; description: string; features: Features }> = {
  light: { label: 'Light', description: 'Inventory, projects and your agent. Nothing else runs.', features: { mcp: true, live: false, photos: false, lookup: false, library: false, models3d: false, connections: false, metrics: false, motion: false } },
  balanced: { label: 'Balanced', description: 'Adds photos, live updates and part lookup.', features: { mcp: true, live: true, photos: true, lookup: true, library: false, models3d: false, connections: true, metrics: false, motion: true } },
  full: { label: 'Full', description: 'Adds 3D models, drawn by the device you view on, plus an offline part library and metrics.', features: { mcp: true, live: true, photos: true, lookup: true, library: true, models3d: true, connections: true, metrics: true, motion: true } },
};

export type CostLevel = 'none' | 'low' | 'medium' | 'high';
export interface FeatureInfo { id: FeatureId; label: string; description: string; needs?: FeatureId[] }
export const FEATURES: FeatureInfo[] = [
  { id: 'mcp', label: 'Agent access', description: 'Your AI agent can find, use and put back parts.' },
  { id: 'live', label: 'Live updates', description: 'The wall changes the moment a part moves.' },
  { id: 'photos', label: 'Photos', description: 'Add your own picture to a part.' },
  { id: 'lookup', label: 'Part lookup', description: 'Fill in a part from its catalog number.' },
  { id: 'library', label: 'Offline library', description: 'Look up common parts without internet.', needs: ['lookup'] },
  { id: 'models3d', label: '3D models', description: 'Turn a part around in 3D.' },
  { id: 'connections', label: 'Connected apps', description: 'Home Assistant, n8n, ntfy and more.' },
  { id: 'metrics', label: 'Metrics', description: 'A Prometheus endpoint for Grafana.' },
  { id: 'motion', label: 'Motion', description: 'Drawers slide when stock changes.' },
];
/** Measured by scripts/measure-costs.ts and written to src/core/costs.json. The UI shows these, never guesses. */
export interface FeatureCost {
  level: CostLevel;
  /** extra resident memory on the server, MB */ serverMemoryMb: number;
  /** one plain sentence: what it uses and when */ summary: string;
  diskNote?: string; networkNote?: string;
  /** cost on the phone/laptop viewing the page */ browserNote?: string;
}
export interface CostReport { measuredOn: string; baseMemoryMb: number; features: Record<FeatureId, FeatureCost> }
