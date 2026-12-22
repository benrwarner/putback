import { z } from 'zod';
import type { CatalogPart } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { NeedsAnswer } from './resolve.js';
import type { LookupLike, Tools } from './server.js';
import { message, partOut, toPart } from './shapes.js';
import { allowDuplicateIn, bucketIn, lowAtIn, refuseTwin, shelfIn } from './tools-parts.js';
import { inDrawer } from './tools-stock.js';

const component = z.object({
  id: z.string(), provider: z.string(), name: z.string(), partNumber: z.string(), manufacturer: z.string(), description: z.string(),
  category: z.string(), package: z.string(), specs: z.array(z.object({ label: z.string(), value: z.string() })), datasheetUrl: z.string(), url: z.string(),
});
const toComponent = (c: CatalogPart): z.infer<typeof component> => ({
  id: c.id, provider: c.provider, name: c.name, partNumber: c.partNumber, manufacturer: c.manufacturer, description: c.description,
  category: c.category, package: c.package, specs: c.specs.map((s) => ({ label: s.label, value: s.value })), datasheetUrl: c.datasheetUrl, url: c.url ?? '',
});
const row = (c: CatalogPart) => `- ${c.name}${c.name === c.partNumber || !c.partNumber ? '' : `, ${c.partNumber}`}${c.manufacturer ? `, ${c.manufacturer}` : ''}${c.package ? `, ${c.package}` : ''} (${c.provider} id ${c.id})`;
type Failures = { provider: string; message: string }[];
const failed = (f: Failures) => (f.length ? ` Could not ask ${f.map((x) => `${x.provider}: ${x.message}`).join('; ')}` : '');

export function catalogTools(t: Tools) {
  const { server, deps } = t;
  // Can be switched off between the tool list and the call
  const catalog = (): LookupLike => {
    const l = deps.features().lookup ? deps.lookup?.() : null;
    if (!l) throw new AppError('feature_off', 'Part lookup is switched off in Partwall\'s settings. Add the part by hand with add_part.');
    return l;
  };

  server.registerTool('lookup_component', {
    title: 'Look up a component in the catalogs',
    description: 'Find an exact electronic component in supplier catalogs (not in the person\'s own drawers, that is find_parts). Takes a supplier id such as "C25804", a manufacturer part number, the text scanned from a bag label, or words to search for. Changes nothing. To keep the component, pass its id to add_component.',
    inputSchema: z.strictObject({ query: z.string().min(2).max(1000).describe('Supplier id, part number, scanned label text, or search words'), limit: z.int().min(1).max(20).default(8) }),
    outputSchema: z.object({ message, components: z.array(component), scannedQuantity: z.number().nullable().describe('Number of units printed on a scanned bag label') }),
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, (a) => t.run(async () => {
    const exact = await catalog().lookup(a.query);
    let { results } = exact;
    let failures: Failures = exact.failures;
    if (!results.length) {
      const s = await catalog().search(a.query, a.limit);
      results = Array.isArray(s) ? s : s.results;
      if (!Array.isArray(s) && s.failures?.length) failures = s.failures;
    }
    results = results.slice(0, a.limit);
    const scannedQuantity = exact.scanned?.quantity ?? null;
    const text = results.length ? `${results.length === 1 ? 'Found 1' : `Found ${results.length}`}:\n${results.map(row).join('\n')}` : `No catalog knows "${a.query}".`;
    return { message: `${text}${scannedQuantity ? `\nThe label says ${scannedQuantity} units.` : ''}${failed(failures)}`, components: results.map(toComponent), scannedQuantity };
  }));

  if (!deps.addFromCatalog) return;
  server.registerTool('add_component', {
    title: 'Add a component from the catalogs',
    description: 'Add a new part to the inventory with its name, values and datasheet filled in from a supplier catalog. Give the exact id or part number, from the person or from lookup_component. For parts no catalog has, use add_part; for more of a part already here, restock_part.',
    inputSchema: z.strictObject({
      id: z.string().min(2).max(1000).describe('Supplier id such as "C25804", exact part number, or scanned label text'),
      provider: z.string().max(40).optional().describe('Which catalog, when lookup_component showed the id in several'),
      quantity: z.int().min(0).max(1_000_000).optional().describe('How many are going in the drawer. May be left out only when a scanned label states it'),
      name: z.string().min(1).max(120).optional().describe('A friendlier name than the catalog\'s, if the person has one'),
      shelf: shelfIn, bucket: bucketIn, lowAt: lowAtIn, notes: z.string().max(4000).optional(), allowDuplicate: allowDuplicateIn,
    }),
    outputSchema: z.object({ message, part: partOut }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, (a, extra) => t.run(async () => {
    const r = await catalog().lookup(a.id);
    const hits = r.results.filter((c) => !a.provider || c.provider.toLowerCase() === a.provider.toLowerCase());
    if (!hits.length) throw new NeedsAnswer(`No catalog has exactly "${a.id}", so nothing was added.${failed(r.failures)} Search with lookup_component, or add it by hand with add_part.`);
    // The same part from two suppliers is no question worth asking; different parts are
    if (new Set(hits.map((c) => (c.partNumber || c.id).toLowerCase())).size > 1) throw new NeedsAnswer(`"${a.id}" is more than one component, so nothing was added. Ask which one, then call again with its id and provider:\n${hits.slice(0, 8).map(row).join('\n')}`);
    const c = hits[0]!;
    const quantity = a.quantity ?? r.scanned?.quantity;
    if (quantity === undefined) throw new NeedsAnswer(`Found ${c.name}. Nothing was added yet. Ask how many there are, then call again with "quantity".`);
    const name = a.name ?? c.name;
    if (!a.allowDuplicate) await refuseTwin(t, { name, partNumber: c.partNumber, catalogId: c.id });
    const p = await deps.addFromCatalog!(c, { ...(a.name && { name: a.name }), quantity, shelf: a.shelf, bucket: a.bucket, lowAt: a.lowAt, notes: a.notes }, t.who(extra));
    return { message: `Added ${p.name} from ${c.provider}. ${inDrawer(p)}`, part: toPart(p) };
  }));
}
