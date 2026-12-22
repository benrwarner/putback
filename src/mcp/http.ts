import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { actorFromSession, prettyActor, sessionFor } from './actor.js';
import { createMcpServer, type McpDeps } from './server.js';

/*
 * Stateless: every POST gets its own short-lived server and a plain JSON answer. Nothing is kept, so a restarted
 * Partwall (or a second replica) answers old clients without a new handshake, and memory does not grow with clients.
 * What is given up is server-to-client push, which no tool here needs. That is why GET answers 405, as the spec
 * allows. The tool list follows the feature switches because it is built fresh for each request.
 *
 * Clients of the newer, handshake-free revision (2026-07-28) get a 400 from the SDK for their version header, which
 * is what the spec tells them to take as "older server, use initialize".
 */
export function mcpHandler(deps: McpDeps): (req: Request, actorHint?: string) => Promise<Response> {
  return async (req, actorHint) => {
    if (req.method === 'DELETE') return new Response(null, { status: 204 });
    if (req.method !== 'POST') return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Partwall takes MCP requests as POST.' } }, { status: 405, headers: { Allow: 'POST, DELETE' } });

    const hint = actorHint?.trim() ? prettyActor({ title: actorHint }) : null;
    const server = createMcpServer(deps, () => hint ?? actorFromSession(req.headers.get('mcp-session-id')));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 1_000_000 });
    try {
      await server.connect(transport);
      const res = await transport.handleRequest(req);
      const client = server.server.getClientVersion(); // only set when this very request was `initialize`
      if (client) res.headers.set('mcp-session-id', sessionFor(prettyActor(client)));
      return res;
    } finally {
      await server.close();
    }
  };
}
