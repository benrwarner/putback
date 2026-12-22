/**
 * Writes tools.json, the list behind the MCP tools page, from the real server so the page cannot drift.
 *   npx tsx docs-site/tools.ts          (from the repository root, after `npm ci`)
 *   npx tsx docs-site/tools.ts --check  fails when tools.json is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, type McpDeps } from '../src/mcp/server.js';

// Listing tools calls nothing, so stand-ins are enough. Lookup is on so its two tools are listed.
const deps = { service: {}, features: () => ({ lookup: true }), lookup: () => ({}), addFromCatalog: async () => ({}), publicUrl: () => '', appName: () => 'putback' } as unknown as McpDeps;
const [mine, theirs] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'docs', version: '1' });
await Promise.all([createMcpServer(deps).connect(theirs), client.connect(mine)]);
const { tools } = await client.listTools();
await client.close();

type Schema = { type?: string | string[]; enum?: string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]; description?: string; default?: unknown; anyOf?: Schema[] };
const kind = (s: Schema): string => s.enum ? s.enum.join(' | ')
  : s.type === 'array' ? `list of ${s.items?.properties ? `{ ${Object.keys(s.items.properties).join(', ')} }` : kind(s.items ?? {})}`
  : s.anyOf ? s.anyOf.map(kind).join(' or ')
  : s.type === 'integer' ? 'whole number' : s.type === 'string' ? 'text' : s.type === 'boolean' ? 'true or false' : String(s.type ?? 'value');
const inputs = (s: Schema) => Object.entries(s.properties ?? {}).map(([name, p]) => ({
  name, type: kind(p), required: !!s.required?.includes(name) && p.default === undefined,
  ...(p.default !== undefined && { default: p.default }), description: p.description ?? '',
}));
const out = `${JSON.stringify(tools.map((t) => ({
  name: t.name, title: t.title ?? t.name, description: t.description ?? '', readOnly: !!t.annotations?.readOnlyHint,
  inputs: inputs(t.inputSchema as Schema),
})), null, 1)}\n`;

const file = fileURLToPath(new URL('tools.json', import.meta.url));
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== out) { console.error('docs-site/tools.json is out of date. Run: npx tsx docs-site/tools.ts'); process.exit(1); }
} else writeFileSync(file, out);
console.log(`${tools.length} tools`);
