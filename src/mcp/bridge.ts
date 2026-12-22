import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';

const log = (msg: string) => { process.stderr.write(`partwall: ${msg}\n`); };

/** "http://pi:8480" and "http://pi:8480/mcp" both mean the same thing to the person typing it. */
function endpoint(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error(`"${raw}" is not an address. Use something like http://partwall.local:8480/mcp.`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('The Partwall address must start with http:// or https://.');
  if (u.pathname === '/') u.pathname = '/mcp';
  return u;
}

function explain(e: unknown, url: URL): string {
  if (e instanceof StreamableHTTPError) {
    if (e.code === 401) return `Partwall at ${url.origin} did not accept the token. Check PARTWALL_TOKEN.`;
    if (e.code === 403) return `Partwall at ${url.origin} refused the request. Check that agent access is switched on in its settings.`;
    if (e.code === 404) return `There is no MCP endpoint at ${url.href}. Check the address, and that agent access is switched on in Partwall's settings.`;
    if (e.code === -1) return `${url.href} answered with a web page, not with MCP. Check the address, and that no login page (such as Cloudflare Access) sits in front of it.`;
    if (e.code && e.code >= 500) return `${url.origin} answered with error ${e.code}. Partwall may be starting up or stopped.`;
    return `Partwall at ${url.origin} answered with an error: ${e.message}`;
  }
  const err = e as { message?: string; cause?: { code?: string; message?: string } };
  return `Could not reach Partwall at ${url.href} (${err.cause?.code ?? err.cause?.message ?? err.message ?? 'unknown error'}). Check that it is running and that this computer can reach that address.`;
}

/**
 * For clients that only speak stdio: copies messages between this process and a remote Partwall, unchanged. The
 * client's own `initialize` goes through, so the wall names the real client. stdout belongs to the protocol; every
 * word for people goes to stderr. Stays up when Partwall is away: each request is answered with the reason, and the
 * next one tries again. Resolves when the client closes stdin.
 */
export async function runStdioBridge({ url, token }: { url: string; token?: string }): Promise<void> {
  const target = endpoint(url);
  const http = new StreamableHTTPClientTransport(target, { requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : {} });
  const stdio = new StdioServerTransport();
  const inFlight = new Set<Promise<void>>();
  let initId: string | number | undefined;

  http.onmessage = (m: JSONRPCMessage) => {
    if ('result' in m && m.id === initId && initId !== undefined) {
      http.setProtocolVersion(String((m.result as { protocolVersion?: string }).protocolVersion));
      initId = undefined;
      log(`connected to ${target.origin}`);
    }
    void stdio.send(m);
  };
  stdio.onerror = (e) => log(`ignored a message that is not MCP (${e.message.split('\n')[0]})`);

  stdio.onmessage = (m: JSONRPCMessage) => {
    if ('method' in m && 'id' in m && m.method === 'initialize') initId = m.id;
    const p = http.send(m).catch(async (e) => {
      const message = explain(e, target);
      log(message);
      if ('method' in m && 'id' in m && m.id !== undefined) await stdio.send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message } });
    }).finally(() => { inFlight.delete(p); });
    inFlight.add(p);
  };

  const ended = new Promise<void>((resolve) => { process.stdin.once('end', resolve); process.stdin.once('close', resolve); });
  await http.start();
  await stdio.start();
  await ended;
  await Promise.allSettled(inFlight); // a client may close stdin right after its last request
  await http.close();
}
