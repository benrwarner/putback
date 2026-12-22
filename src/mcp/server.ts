import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { ErrorCode, McpError, type CallToolResult, type ServerNotification, type ServerRequest } from '@modelcontextprotocol/sdk/types.js';
import type { CatalogPart } from '../core/adapters.js';
import type { Features } from '../core/features.js';
import type { InventoryService, Who } from '../core/service.js';
import { AppError, type PartInput, type PartView } from '../core/types.js';
import { prettyActor } from './actor.js';
import { NeedsAnswer } from './resolve.js';
import { toPartDetail, toProjectDetail } from './shapes.js';
import { catalogTools } from './tools-catalog.js';
import { partTools } from './tools-parts.js';
import { projectTools } from './tools-projects.js';
import { shipmentTools } from './tools-shipment.js';
import { stockTools } from './tools-stock.js';

/** The part of the catalog's Lookup class used here. */
export interface LookupLike {
  lookup(idOrScan: string): Promise<{ query: string; scanned?: { quantity?: number }; results: CatalogPart[]; failures: { provider: string; message: string }[] }>;
  search(q: string, limit?: number): Promise<CatalogPart[] | { results: CatalogPart[]; failures?: { provider: string; message: string }[] }>;
}
export interface McpDeps {
  service: InventoryService;
  features: () => Features;
  lookup?: () => LookupLike | null;
  addFromCatalog?: (p: CatalogPart, extra: Partial<PartInput>, who: Who) => Promise<PartView>;
  publicUrl: () => string;
  appName: () => string;
}

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;
/** What the tool files get to work with */
export interface Tools {
  server: McpServer; service: InventoryService; deps: McpDeps;
  who(extra: Extra): Who;
  /** Runs a tool: its `message` becomes the text, and errors become plain sentences marked as errors. */
  run<T extends { message: string }>(fn: () => Promise<T>): Promise<CallToolResult>;
}

const INSTRUCTIONS = `putback keeps a person's physical parts: what they own, which drawer it is in, and which project it is in. People will talk casually ("grabbing two ESP32s for the weather station"); your job is to record exactly that.

Words
- owned: every unit, wherever it is. available: in the drawer right now, free to take. owned = available + reserved + in use.
- reserved: still in the drawer, but held for a project that is being planned.
- in use: out of the drawer, either in a project or on the bench (taken, no project given). Still owned, and can be put back.
- shelf and bucket: where the drawer is. Say "shelf 2, bucket 14". Either may be empty.

Which tool
- Planning or designing a build with the person: hold each part you settle on with reserve_parts (make the project with create_project, status planned), and tell them what is short so they can buy it. Do not use use_part for a plan.
- They start building what was reserved: start_build.
- A plan changes or is dropped: release_parts.
- Taking parts, "grabbing", "using", "putting them in the robot": use_part. Give the project if they named one.
- Putting parts back in the drawer: return_part.
- Gone for good, "used up", "broke", "lost", "threw out": consume_part.
- Bought or received more of something already here: restock_part. Something new: add_part.
- Several things at once (a delivery, a packing slip, a photo of bags): receive_shipment, which shows the plan before changing anything.
- "There are actually 12 in the drawer": count_part.
- "Where is", "do I have", "how many": find_parts.

Rules
- Pass names as the person said them; ids also work. Do not look a part up first just to get its id.
- If a tool says several things match, ask the person. Do not pick one yourself.
- If there are not enough, say so. Do not take a smaller number unless they agree.
- After a change, tell the person the result, including the shelf and bucket when they need to go there.
- Each call to use_part, return_part, restock_part, consume_part or a confirmed receive_shipment moves stock again. If a call timed out, check recent_activity before repeating it.
- Parts and projects can only be deleted in the putback web page.`;

/** `actor` is how the HTTP handler passes on a name; otherwise it comes from the client's own introduction. */
export function createMcpServer(deps: McpDeps, actor?: () => string): McpServer {
  const url = deps.publicUrl();
  const server = new McpServer(
    { name: 'putback', title: deps.appName(), version: '0.1.0', ...(url && { websiteUrl: url }) },
    { instructions: INSTRUCTIONS, maxToolInputElements: 200 },
  );
  const { service } = deps;
  const t: Tools = {
    server, service, deps,
    who(extra) {
      if (actor) { const name = actor(); if (name !== 'Agent') return { actor: name }; }
      // Newer clients introduce themselves on every call
      const meta = extra._meta?.['io.modelcontextprotocol/clientInfo'] as { name?: unknown } | undefined;
      return { actor: prettyActor(meta ?? server.server.getClientVersion()) };
    },
    async run(fn) {
      try {
        const out = await fn();
        return { content: [{ type: 'text', text: out.message }], structuredContent: out };
      } catch (e) {
        // No structuredContent on errors: clients check it against the success schema
        const say = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] });
        if (e instanceof AppError || e instanceof NeedsAnswer) return say(e.message);
        console.error('[mcp] tool failed', e);
        return say('putback ran into an unexpected problem. Check recent_activity to see whether the change was made; details are in the putback log.');
      }
    },
  };
  partTools(t);
  stockTools(t);
  shipmentTools(t);
  projectTools(t);
  if (deps.features().lookup && deps.lookup?.()) catalogTools(t);
  resources(t);
  // The SDK promises list-changed notices by default; over stateless HTTP they could never arrive
  server.server.registerCapabilities({ tools: { listChanged: false }, resources: { listChanged: false } });
  return server;
}

function resources({ server, service }: Tools) {
  const json = (uri: URL, data: unknown) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] });
  const found = async <T>(p: Promise<T>): Promise<T> => {
    try { return await p; } catch (e) { throw e instanceof AppError ? new McpError(ErrorCode.InvalidParams, e.message) : e; }
  };
  server.registerResource('summary', 'putback://summary', { title: 'Inventory summary', description: 'Totals for the whole inventory', mimeType: 'application/json' }, async (uri) => json(uri, await service.summary()));
  server.registerResource('part', new ResourceTemplate('putback://part/{id}', { list: undefined }), { title: 'Part', description: 'One part: stock, place, details and history', mimeType: 'application/json' }, async (uri, v) => json(uri, toPartDetail(await found(service.getPart(String(v.id))))));
  server.registerResource('project', new ResourceTemplate('putback://project/{id}', { list: undefined }), { title: 'Project', description: 'One project and the parts in it', mimeType: 'application/json' }, async (uri, v) => json(uri, toProjectDetail(await found(service.getProject(String(v.id))))));
}
