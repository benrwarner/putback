import type { ConnectionDef, ImporterDef } from '../core/adapters.js';
import { csvImporter } from './csv.js';
import { discord } from './discord.js';
import { gotify } from './gotify.js';
import { homeboxImporter } from './homebox.js';
import { inventreeImporter } from './inventree.js';
import { mqtt } from './mqtt.js';
import { ntfy } from './ntfy.js';
import { webhook } from './webhook.js';

export const CONNECTIONS: ConnectionDef[] = [mqtt, webhook, ntfy, gotify, discord];
export const IMPORTERS: ImporterDef[] = [csvImporter, homeboxImporter, inventreeImporter];

export { parseCsv, toCsv } from './csv.js';
export { renderMetrics } from './metrics.js';
export { ConnectionManager, type ConnectionConfig, type ConnectionStatus } from './manager.js';
