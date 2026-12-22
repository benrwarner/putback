import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGS } from '../../src/catalog/index.js';
import { installLibrary, LIBRARY_SOURCES, libraryStatus, removeLibrary, syncLibrary } from '../../src/catalog/library.js';
import { JLC_CSV } from '../fixtures/catalog/jlcpcb-csv.js';
import { ctx, fakeWeb } from './fake.js';

let dir: string;
const drop = (name: string, text: string) => writeFile(join(dir, 'library', name), text);
const open = () => CATALOGS.find((c) => c.id === 'library')!.create({}, ctx(dir));
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'partwall-lib-')); await mkdir(join(dir, 'library')); });
afterEach(async () => { vi.unstubAllGlobals(); vi.useRealTimers(); await rm(dir, { recursive: true, force: true }); });

describe('offline library', () => {
  it('reads the JLCPCB list as it is', async () => {
    await drop('jlc.csv', JLC_CSV);
    const lib = await open();
    const [r] = await lib.lookup('c25804');
    expect(r).toMatchObject({ provider: 'library', id: 'C25804', lcscId: 'C25804', name: '10 kΩ resistor, 0603', manufacturer: 'UNI ROYAL Uniroyal Elec', unitPrice: { amount: 0.0052, currency: 'USD' }, datasheetUrl: expect.stringContaining('8579706381320323072') });
    expect(r!.stock).toBeUndefined();
    expect(r!.specs).toContainEqual({ label: 'Resistance', value: '10 kΩ' });
    expect((await lib.lookup('0402b102k500nt'))[0]).toMatchObject({ id: 'C1523', name: '1 nF capacitor, 0402', specs: expect.arrayContaining([{ label: 'Dielectric', value: 'X7R' }]) });
    expect((await lib.lookup('LM393DR2G'))[0]).toMatchObject({ name: 'LM393DR2G comparator', category: 'ic' });
    expect(await lib.lookup('C2580')).toEqual([]);
    expect((await lib.search!('10k 0603', 5)).map((p) => p.id)).toEqual(['C25804']);
    expect((await lib.search!('compar onsemi', 5)).map((p) => p.id)).toEqual(['C7955']);
    expect(await lib.search!('"; DROP TABLE parts', 5)).toEqual([]);
    expect(await lib.search!('()*', 5)).toEqual([]);
  });
  it('reads your own CSV, JSON and JSONL files', async () => {
    await drop('mine.csv', '\uFEFFPart Number;Name;Category;Package;Specs;Thread\r\nM3X10-SS;"M3 screw; ""long""";fastener;M3x10;Material=Steel;M3\r\n\r\n');
    await drop('more.json', JSON.stringify({ note: '[not this] {', parts: [{ id: 'A-1', mpn: 'BME280', category: 'sensor', manufacturer: 'Bosch', lcsc: 'C92489', specs: { Supply: '1.71V~3.6V' } }, { name: 'no id' }, { id: 'A-2', name: 'Servo {big}', category: 'motor', price: 4.5, currency: 'cad' }] }));
    await drop('lines.jsonl', '{"id":"J1","name":"Knob"}\nnot json\n{"id":"J2","description":"100nF 50V X7R ceramic capacitor","package":"0805"}');
    await drop('ignore.txt', 'x');
    const lib = await open();
    expect((await lib.lookup('m3x10-ss'))[0]).toMatchObject({ name: 'M3 screw; "long"', category: 'fastener', package: 'M3x10', specs: [{ label: 'Material', value: 'Steel' }, { label: 'Thread', value: 'M3' }] });
    expect((await lib.lookup('BME280'))[0]).toMatchObject({ id: 'A-1', name: 'BME280 sensor', lcscId: 'C92489', specs: [{ label: 'Supply', value: '1.71 to 3.6 V' }] });
    expect(await lib.lookup('C92489')).toHaveLength(1);
    expect((await lib.lookup('A-2'))[0]).toMatchObject({ name: 'Servo {big}', unitPrice: { amount: 4.5, currency: 'CAD' } });
    expect((await lib.lookup('J2'))[0]).toMatchObject({ name: '100 nF capacitor, 0805', category: 'capacitor' });
    expect((await libraryStatus(dir)).files).toEqual([{ name: 'lines.jsonl', parts: 2, problem: expect.stringMatching(/^1 row was skipped/) }, { name: 'mine.csv', parts: 1 }, { name: 'more.json', parts: 2, problem: expect.stringMatching(/^1 row/) }]);
  });
  it('reads again only what changed, and forgets deleted files', async () => {
    await drop('a.jsonl', '{"id":"AA1"}'); await drop('b.jsonl', '{"id":"BB1"}');
    expect(await syncLibrary(dir)).toBe(2);
    expect(await syncLibrary(dir)).toBe(0);
    await drop('a.jsonl', '{"id":"AA2"}'); await utimes(join(dir, 'library', 'a.jsonl'), new Date(), new Date(Date.now() + 5000));
    expect(await syncLibrary(dir)).toBe(1);
    const lib = await open();
    expect([await lib.lookup('AA1'), (await lib.lookup('AA2')).length, (await lib.search!('AA', 9)).length]).toEqual([[], 1, 1]);
    await rm(join(dir, 'library', 'b.jsonl'));
    expect(await syncLibrary(dir)).toBe(1);
    expect((await libraryStatus(dir)).parts).toBe(1);
  });
  it('notices a file that is dropped in while running', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const lib = await open();
    expect(await lib.lookup('LATE1')).toEqual([]);
    await drop('late.jsonl', '{"id":"LATE1"}');
    vi.setSystemTime(Date.now() + 11_000);
    expect(await lib.lookup('LATE1')).toHaveLength(1);
  });
  it('a broken file is reported and does not hurt the others', async () => {
    await drop('bad.csv', 'colour,shape\nred,round\n'); await drop('cut.json', '[{"id":"Z1"'); await drop('good.jsonl', '{"id":"G1"}');
    await syncLibrary(dir);
    const s = await libraryStatus(dir);
    expect(s).toMatchObject({ installed: true, parts: 1 });
    expect(s.files.map((f) => f.problem)).toEqual([expect.stringContaining('id or part_number'), expect.stringContaining('ends in the middle'), undefined]);
  });
  it('rebuilds a damaged index', async () => {
    await drop('g.jsonl', '{"id":"G1"}'); await drop('library.db', 'this is not a database, but it is long enough to look at');
    expect(await syncLibrary(dir)).toBe(1);
    expect(await (await open()).lookup('G1')).toHaveLength(1);
  });
  it('installs, reports and removes the download, but keeps your own files', async () => {
    const { id, file } = LIBRARY_SOURCES[0]!;
    expect(await libraryStatus(dir)).toMatchObject({ installed: false, parts: 0, updatedAt: null, files: [] });
    await drop('mine.jsonl', '{"id":"MINE"}');
    fakeWeb({ 'cdfer.github.io': JLC_CSV });
    expect(await installLibrary(id, dir)).toMatchObject({ installed: true, parts: 4, updatedAt: expect.stringMatching(/^\d{4}-/), sources: [{ id, installed: true }] });
    expect(await removeLibrary(dir)).toMatchObject({ parts: 1, sources: [{ id, installed: false }], files: [{ name: 'mine.jsonl' }] });
    expect(existsSync(join(dir, 'library', file))).toBe(false);
  });
  it('a failed or wrong download leaves the old library alone', async () => {
    const { id, file } = LIBRARY_SOURCES[0]!;
    fakeWeb({ 'cdfer.github.io': JLC_CSV }); await installLibrary(id, dir);
    fakeWeb({ 'cdfer.github.io': '<html>moved</html>' });
    await expect(installLibrary(id, dir)).rejects.toThrow(/not the part list/);
    fakeWeb({});
    await expect(installLibrary(id, dir)).rejects.toThrow(/could not be downloaded/);
    await expect(installLibrary('nope', dir)).rejects.toThrow(/no part library called/);
    expect((await libraryStatus(dir)).parts).toBe(3);
    expect(existsSync(join(dir, 'library', `${file}.part`))).toBe(false);
  });
});
