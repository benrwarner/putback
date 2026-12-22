import { z } from 'zod';
import { parseScan } from '../catalog/scan.js';
import type { CatalogPart } from '../core/adapters.js';
import { matches, type ShipmentLine } from '../core/shipments.js';
import type { PartView } from '../core/types.js';
import { matchesWords } from './match.js';
import { NeedsAnswer } from './resolve.js';
import type { Tools } from './server.js';
import { message, partOut, toPart, where } from './shapes.js';
import { bucketIn, shelfIn } from './tools-parts.js';

/** A supplier or manufacturer number has a digit in it and no spaces; "10k resistor" is a name. */
const looksLikeNumber = (s: string) => /^\S*\d\S*$/.test(s) && s.length >= 4;

export function shipmentTools(t: Tools) {
  const { server, service, deps } = t;

  /** What one line of a packing slip is: a drawer that has it already, or a new part. */
  async function read(parts: PartView[], item: { part: string; quantity?: number; name?: string; shelf?: string; bucket?: string }) {
    const scan = parseScan(item.part);
    const quantity = item.quantity ?? scan?.quantity;
    if (quantity === undefined) throw new NeedsAnswer(`Nothing was added. How many of "${item.part.slice(0, 60)}" arrived?`);
    const at = { ...(item.shelf && { shelf: item.shelf }), ...(item.bucket && { bucket: item.bucket }) };
    const byId = parts.find((p) => p.id === item.part);
    if (byId) return { line: { name: byId.name, partId: byId.id, quantity }, old: byId };
    const numbers = scan?.ids ?? (looksLikeNumber(item.part) ? [item.part] : []);
    const name = item.name ?? (scan ? scan.partNumber ?? scan.ids[0]! : item.part);
    for (const n of numbers.length ? numbers : ['']) {
      const old = matches(parts, { name: scan ? name : item.part, partNumber: n, quantity, ...at })[0];
      if (old) return { line: { name: old.name, partId: old.id, quantity }, old };
    }
    let found: CatalogPart | undefined;
    const lookup = deps.features().lookup ? deps.lookup?.() : null;
    if (lookup && numbers.length) {
      const hits = (await lookup.lookup(numbers[0]!)).results;
      if (new Set(hits.map((c) => (c.partNumber || c.id).toLowerCase())).size === 1) found = hits[0];
    }
    const line: ShipmentLine = found
      ? {
        name: item.name ?? found.name, category: found.category, partNumber: found.partNumber, manufacturer: found.manufacturer, description: found.description,
        package: found.package, specs: found.specs.slice(0, 8), datasheetUrl: /^https?:\/\//i.test(found.datasheetUrl) ? found.datasheetUrl : '',
        catalog: { provider: found.provider, id: found.id, ...(found.url && { url: found.url }), ...(found.lcscId && { lcscId: found.lcscId }) }, quantity, ...at,
      }
      : { name, ...(numbers.length && { partNumber: scan?.partNumber ?? numbers[0]! }), quantity, ...at };
    const old = matches(parts, line)[0];
    return old ? { line: { name: old.name, partId: old.id, quantity }, old } : { line, old: undefined };
  }

  server.registerTool('receive_shipment', {
    title: 'Receive a shipment',
    description: 'Put away several things that arrived together: from a packing slip, an order, a photo of the bags, or a list the person says. Parts already in the inventory get more stock; the rest become new parts. Call it first with confirm false: it changes nothing and returns what would happen. Show that to the person, and call again with the same items and confirm true once they agree.',
    inputSchema: z.strictObject({
      items: z.array(z.strictObject({
        part: z.string().min(1).max(1000).describe('Part number, supplier number such as "C25804", the text of a scanned bag label, or the name'),
        quantity: z.int().min(1).max(1_000_000).optional().describe('How many arrived. May be left out only when a scanned label states it'),
        name: z.string().min(1).max(120).optional().describe('A friendly name to use if this is a new part'),
        shelf: shelfIn, bucket: bucketIn,
      })).min(1).max(100),
      confirm: z.boolean().default(false).describe('Only true after the person has seen the plan and agreed'),
    }),
    outputSchema: z.object({ message, added: z.boolean(), parts: z.array(partOut) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, (a, extra) => t.run(async () => {
    const have = await service.listParts({ sort: 'location' });
    const items: Awaited<ReturnType<typeof read>>[] = [];
    for (const item of a.items) items.push(await read(have, item));
    if (!a.confirm) {
      const lines = items.map(({ line, old }) => {
        if (old) return `- Add ${line.quantity} to ${old.name} (${where(old) || 'no location set'}, ${old.quantity} owned now)`;
        const like = have.filter((p) => matchesWords(line.name, [p.name, p.partNumber])).slice(0, 3).map((p) => p.name);
        return `- New part: ${line.quantity} x ${line.name}${where({ shelf: line.shelf ?? '', bucket: line.bucket ?? '' }) ? `, ${where({ shelf: line.shelf ?? '', bucket: line.bucket ?? '' })}` : ', no drawer given'}${like.length ? `. Similar ones here already: ${like.join(', ')}` : ''}`;
      });
      return { message: `Nothing has been added yet. This is what would happen:\n${lines.join('\n')}\nCheck it with the person, then call again with confirm set to true.`, added: false, parts: [] };
    }
    const r = await service.receive(items.map((x) => x.line), t.who(extra));
    const now = await service.listParts();
    const done = r.received.map((x) => ({ x, p: now.find((p) => p.id === x.partId)! })).filter((d) => d.p);
    const said = done.map(({ x, p }) => `- ${x.quantity} x ${p.name}${x.created ? ', new' : ''}: ${where(p) || 'no location set'}`);
    const missed = r.skipped.map((s) => `- ${s.name}: ${s.reason}`);
    return {
      message: `${done.length ? `Put away:\n${said.join('\n')}` : 'Nothing was added.'}${missed.length ? `\nNot added:\n${missed.join('\n')}` : ''}`,
      added: done.length > 0, parts: done.map((d) => toPart(d.p)),
    };
  }));
}
