import { describe, expect, it } from 'vitest';
import type { PartInput, PartView } from '../../src/core/types.js';
import { parseCsv, renderMetrics, toCsv } from '../../src/integrations/index.js';
import { shelfAndBucket } from '../../src/integrations/guess.js';
import { claude, context, you } from './helpers.js';

const NASTY: PartInput[] = [
  { name: '=HYPERLINK("http://evil","x")', category: 'ic', quantity: 3, notes: '+1\n-2, "three"\r\nfour', partNumber: '-12V', manufacturer: "'=already guarded", description: "''@twice", shelf: '@home', bucket: '0014' },
  { name: '10 kΩ, 1%', category: 'other', quantity: 1_000_000, lowAt: 5, package: '0603', specs: [{ label: 'Voltage', value: '=5' }, { label: 'a:b;c\\d', value: 'x; y: z\\' }, { label: '', value: 'only value' }, { label: 'only label', value: '' }], datasheetUrl: 'https://example.com/a?b=1,2' },
  { name: "O'Reilly's; kit\tA", category: 'battery', quantity: 0, notes: "'quoted' text" },
  { name: '１＋１', category: 'led', quantity: 7, notes: '＝1+1' },
];

async function parts(inputs: PartInput[]): Promise<PartView[]> {
  const { service } = context();
  for (const i of inputs) await service.createPart(i, you);
  return service.listParts();
}

describe('CSV', () => {
  it('comes back exactly as it went out', async () => {
    const list = await parts(NASTY);
    const rows = parseCsv(toCsv(list));
    expect(rows).toHaveLength(list.length);
    for (const [i, p] of list.entries()) {
      expect({ partNumber: '', manufacturer: '', description: '', package: '', notes: '', lowAt: 0, shelf: '', bucket: '', datasheetUrl: '', specs: [], ...rows[i] }).toEqual({
        name: p.name, category: p.category, partNumber: p.partNumber, manufacturer: p.manufacturer, description: p.description, package: p.package, notes: p.notes,
        quantity: p.quantity, lowAt: p.lowAt, shelf: p.shelf, bucket: p.bucket, datasheetUrl: p.datasheetUrl, specs: p.specs, externalId: p.id,
      });
    }
    // and an import of the export exports the same again
    const { externalId: _, ...first } = rows[0]!;
    const again = await parts([first]);
    expect(parseCsv(toCsv(again))[0]).toEqual({ ...first, externalId: again[0]!.id });
  });

  it('no cell starts like a formula', async () => {
    const csv = toCsv(await parts(NASTY));
    expect(csv.startsWith('\uFEFFName,Category,')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    const cells = csv.slice(1).split(/\r\n(?=(?:[^"]*"[^"]*")*[^"]*$)/).flatMap((r) => r.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((c) => c.replace(/^"/, ''));
    expect(cells.length).toBeGreaterThan(60);
    expect(cells.filter((c) => /^[=+\-@\t\r\n＝＋－＠]/.test(c))).toEqual([]);
  });

  it('reads what other tools write', () => {
    const kicad = parseCsv('"Reference","Value","Datasheet","Footprint","Qty"\n"R1,R2","10k ohm","~","Resistor_SMD:R_0603_1608Metric","2"\n');
    expect(kicad).toEqual([{ name: '10k ohm', category: 'resistor', package: 'Resistor_SMD:R_0603_1608Metric', quantity: 2 }]);
    const mouser = parseCsv('Mouser No:,Mfr. No:,Manufacturer:,Desc.:,Order Qty.,Price (USD)\n595-NE555P,NE555P,Texas Instruments,Timers IC,"1,000",$0.30\n');
    expect(mouser).toEqual([{ name: 'NE555P', category: 'ic', partNumber: 'NE555P', manufacturer: 'Texas Instruments', description: 'Timers IC', quantity: 1000, specs: [{ label: 'Mouser No:', value: '595-NE555P' }, { label: 'Price (USD)', value: '$0.30' }] }]);
    const homebox = parseCsv('HB.import_ref,HB.location,HB.tags,HB.asset_id,HB.archived,HB.url,HB.name,HB.quantity,HB.description,HB.insured,HB.notes,HB.manufacturer,HB.model_number,HB.field.Voltage\n,Garage / Shelf 2 / Bin 14,relays,000-001,false,http://h/item/1,Relay board,4,,false,,SRD,SRD-05,5 V\n');
    expect(homebox).toEqual([{ name: 'Relay board', category: 'relay', partNumber: 'SRD-05', manufacturer: 'SRD', quantity: 4, shelf: 'Garage / Shelf 2', bucket: '14', specs: [{ label: 'asset_id', value: '000-001' }, { label: 'Voltage', value: '5 V' }] }]);
    expect(parseCsv('name;qty;shelf\r"M3; nut";12 pcs;A\r\r')).toEqual([{ name: 'M3; nut', category: 'fastener', quantity: 12, shelf: 'A' }]);
    expect(parseCsv('Part\tCount\nServo\t')).toEqual([{ name: 'Servo', category: 'motor', quantity: 0 }]);
  });

  it('says what is wrong, and on which line', () => {
    expect(() => parseCsv('')).toThrow(/file is empty/);
    expect(() => parseCsv('Foo,Bar\n1,2')).toThrow(/Call one of them "Name". The file has: Foo, Bar/);
    expect(() => parseCsv('Name,Notes,Qty\nA,"two\nlines",1\nB,,lots')).toThrow('Line 4: "lots" in the column "Qty" is not a whole number.');
    expect(() => parseCsv('Name,Qty\nA,-3')).toThrow(/not a whole number/);
    expect(() => parseCsv('Name,Qty\n,3')).toThrow('Line 2 has no name');
    expect(() => parseCsv('Name,Qty\n"A,3\nB,1')).toThrow(/quote opened on line 2/);
  });

  it('maps places to shelf and bucket', () => {
    expect(shelfAndBucket(['Shelf 2', 'Bucket 14'])).toEqual({ shelf: '2', bucket: '14' });
    expect(shelfAndBucket(['Garage', 'Shelf 2'])).toEqual({ shelf: 'Garage / Shelf 2' });
    expect(shelfAndBucket(['Garage'])).toEqual({ shelf: 'Garage' });
    expect(shelfAndBucket(['Drawer 3'])).toEqual({ bucket: '3' });
    expect(shelfAndBucket(['Lab', 'Blue box'])).toEqual({ shelf: 'Lab', bucket: 'Blue box' });
    expect(shelfAndBucket([])).toEqual({});
    expect(shelfAndBucket(['x'.repeat(70), 'y'.repeat(70), 'Bin 1']).shelf).toBe('y'.repeat(70));
  });
});

describe('metrics', () => {
  it('is valid Prometheus text, escaped, with a bounded number of series', async () => {
    const { service } = context();
    const odd = await service.createPart({ name: 'a "b" \\ c\nd', category: 'ic', quantity: 5, lowAt: 5, shelf: '1' }, you);
    for (let i = 0; i < 150; i++) await service.createPart({ name: `Empty ${i}` }, you);
    for (let i = 0; i < 20; i++) await service.createPart({ name: `Fine ${i}`, quantity: 9, category: 'led' }, you);
    await service.usePart(odd.id, { quantity: 1 }, claude);
    const text = renderMetrics(await service.summary(), await service.listParts());
    expect(text.endsWith('\n')).toBe(true);
    const typed = new Set<string>(), series = new Set<string>();
    for (const l of text.trimEnd().split('\n')) {
      const type = /^# TYPE (\w+) gauge$/.exec(l);
      if (type) { expect(typed.has(type[1]!)).toBe(false); typed.add(type[1]!); continue; }
      if (/^# HELP \w+ \S/.test(l)) continue;
      const m = /^([a-z_]+)(\{(?:[a-z]+="(?:[^"\\\n]|\\[\\n"])*",?)+\})? (-?\d+)$/.exec(l);
      expect(m, l).toBeTruthy();
      expect(typed.has(m![1]!)).toBe(true);
      expect(series.has(m![1]! + m![2])).toBe(false);
      series.add(m![1]! + m![2]);
    }
    expect(text).toContain('partwall_parts_owned 185\n');
    expect(text).toContain('partwall_parts_on_bench 1\n');
    expect(text).toContain('partwall_category_parts_available{category="led"} 180\n');
    expect([...series].filter((s) => s.startsWith('partwall_part_available{'))).toHaveLength(100);
    expect(renderMetrics(await service.summary(), [await service.getPart(odd.id)])).toContain(`partwall_part_available{id="${odd.id}",name="a \\"b\\" \\\\ c\\nd",shelf="1",bucket=""} 4`);
    expect(text).not.toContain('Fine');
  });
  it('works for an empty inventory', async () => {
    const { service } = context();
    expect(renderMetrics(await service.summary(), [])).toContain('partwall_part_types 0\n');
  });
});
