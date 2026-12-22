import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CatalogPart } from '../../src/core/adapters.js';
import { PRESETS, type Features } from '../../src/core/features.js';
import { InventoryService } from '../../src/core/service.js';
import { createMcpServer, type McpDeps } from '../../src/mcp/index.js';
import { MemoryStore } from '../../src/storage/memory.js';

export const you = { actor: 'You' };

export const catalogPart = (o: Partial<CatalogPart> = {}): CatalogPart => ({
  provider: 'lcsc', id: 'C25804', name: '10k resistor 0603', partNumber: '0603WAF1002T5E', manufacturer: 'UNI-ROYAL', description: 'Thick film resistor',
  category: 'resistor', package: '0603', specs: [{ label: 'Resistance', value: '10k' }], datasheetUrl: 'https://example.com/r.pdf', ...o,
});

/** Stands in for the catalog agent's Lookup class. */
export const fakeLookup = {
  async lookup(id: string) {
    const all: Record<string, CatalogPart[]> = {
      C25804: [catalogPart()],
      BOTH: [catalogPart({ id: 'A1', partNumber: 'AAA', name: 'Chip A' }), catalogPart({ id: 'B1', partNumber: 'BBB', name: 'Chip B', provider: 'mouser' })],
      'scan:C8734': [catalogPart({ id: 'C8734', name: 'STM32F103C8T6', partNumber: 'STM32F103C8T6', category: 'microcontroller', package: 'LQFP-48' })],
    };
    return { query: id, ...(id.startsWith('scan:') && { scanned: { quantity: 5 } }), results: all[id] ?? [], failures: id === 'DOWN' ? [{ provider: 'mouser', message: 'timed out' }] : [] };
  },
  async search(q: string) { return q.includes('resistor') ? [catalogPart()] : []; },
};

export async function setup(o: { features?: Partial<Features> } = {}) {
  const service = new InventoryService(new MemoryStore());
  const features: Features = { ...PRESETS.balanced.features, ...o.features };
  const deps: McpDeps = {
    service, features: () => features, lookup: () => fakeLookup, publicUrl: () => 'http://partwall.test', appName: () => 'Partwall',
    addFromCatalog: (p, extra, who) => service.createPart({ name: p.name, category: p.category, partNumber: p.partNumber, manufacturer: p.manufacturer, package: p.package, specs: p.specs, catalog: { provider: p.provider, id: p.id }, ...extra }, who),
  };
  return { service, features, deps };
}

export async function seed(service: InventoryService) {
  const add = (p: Parameters<InventoryService['createPart']>[0]) => service.createPart(p, you);
  const parts = {
    r10k: await add({ name: '10k resistor', category: 'resistor', package: '0603', quantity: 48, shelf: '2', bucket: '14', lowAt: 5 }),
    r100k: await add({ name: '100k resistor', category: 'resistor', package: '0603', quantity: 30, shelf: '2', bucket: '15' }),
    esp: await add({ name: 'ESP32-WROOM-32 dev board', category: 'microcontroller', partNumber: 'ESP32-DEVKITC-32E', quantity: 5, shelf: '1', bucket: '3' }),
    sg90: await add({ name: 'SG90 servo', category: 'motor', quantity: 4, shelf: '1', bucket: '7' }),
    mg996: await add({ name: 'MG996R servo', category: 'motor', quantity: 2, shelf: '1', bucket: '8' }),
    m3x10: await add({ name: 'M3x10 screw', category: 'fastener', quantity: 100, shelf: '3', bucket: '1' }),
    m3x16: await add({ name: 'M3x16 screw', category: 'fastener', quantity: 60, shelf: '3', bucket: '2' }),
  };
  const weather = await service.createProject({ name: 'Weather station' });
  const robot = await service.createProject({ name: 'Robot arm' });
  return { parts, weather, robot };
}

export async function connect(deps: McpDeps, clientInfo: { name: string; version: string; title?: string } = { name: 'claude-ai', version: '1' }) {
  const server = createMcpServer(deps);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client(clientInfo);
  await server.connect(a);
  await client.connect(b);
  return client;
}

/** Text, error flag and structured content in a shape that is easy to assert on. */
export async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { text: (r.content as { text: string }[]).map((c) => c.text).join('\n'), isError: r.isError === true, data: r.structuredContent as any };
}
