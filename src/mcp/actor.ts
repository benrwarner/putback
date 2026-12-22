/** Who gets named on the wall. This is a label the client chooses for itself, never a permission. */

const KNOWN: [RegExp, string][] = [
  [/^claude[-_ ]code\b/i, 'Claude Code'],
  [/^claude([-_ ](ai|desktop))?$/i, 'Claude'],
  [/^cursor\b/i, 'Cursor'],
  [/^codex\b/i, 'Codex'],
  [/^gemini[-_ ]cli\b/i, 'Gemini CLI'],
  [/^visual studio code\b/i, 'VS Code'],
];

export function prettyActor(info: { name?: unknown; title?: unknown } | null | undefined): string {
  const clean = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 60);
  // mcp-remote appends " (via mcp-remote 0.1.x)"
  const name = clean(info?.name).replace(/\s*\(via .*$/i, '');
  for (const [re, label] of KNOWN) if (re.test(name)) return label;
  const title = clean(info?.title);
  const label = title || name.replace(/[-_ ](mcp[-_ ]client|mcp|client)$/i, '').split(/[-_\s]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
  // "You" is the person at the wall
  return !label || /^(you|mcp|client|test|example|unknown)$/i.test(label) ? 'Agent' : label.slice(0, 40);
}

/*
 * The HTTP endpoint keeps nothing between requests (see http.ts), but only `initialize` says who the client is.
 * So the session id we hand out IS the name: "pw1.<base64url name>.<random>". Clients must send it back on every
 * request, which makes it survive a server restart and cost no memory. It is not signed on purpose: a client
 * picks its own name anyway, and nothing is allowed or refused because of it. Access is the bearer token's job.
 */
export const sessionFor = (actor: string) => `pw1.${Buffer.from(actor, 'utf8').toString('base64url')}.${crypto.randomUUID()}`;

export function actorFromSession(id: string | null): string {
  const m = /^pw1\.([A-Za-z0-9_-]{1,240})\.[0-9a-f-]{36}$/.exec(id ?? '');
  return m ? prettyActor({ title: Buffer.from(m[1]!, 'base64url').toString('utf8') }) : 'Agent';
}
