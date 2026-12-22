import { describe, expect, it, vi } from 'vitest';
import { CATALOGS, Lookup } from '../../src/catalog/index.js';
import { parseScan } from '../../src/catalog/scan.js';
import type { CatalogDef, CatalogPart, CatalogProvider } from '../../src/core/adapters.js';
import { AppError } from '../../src/core/types.js';
import * as L from '../fixtures/catalog/labels.js';

describe('bag labels', () => {
  it('reads real labels', () => {
    expect(parseScan(L.LCSC)).toEqual({ label: 'lcsc', ids: ['C312270', 'ST-1-102-A01-T000-RS'], partNumber: 'ST-1-102-A01-T000-RS', quantity: 2 });
    expect(parseScan(L.DIGIKEY)).toEqual({ label: 'ecia', ids: ['296-LM358BIDDFRCT-ND', 'LM358BIDDFR'], partNumber: 'LM358BIDDFR', quantity: 10 });
    expect(parseScan(L.DIGIKEY_30P)).toEqual({ label: 'ecia', ids: ['296-LM358BIDDFRCT-ND'], quantity: 10 });
    expect(parseScan(L.MOUSER)).toEqual({ label: 'ecia', ids: ['MC34063ADR'], partNumber: 'MC34063ADR', quantity: 3 });
    expect(parseScan(L.MOUSER_OLD)).toEqual({ label: 'ecia', ids: ['LDK320ADU33R'], partNumber: 'LDK320ADU33R', quantity: 32 });
  });
  it('reads part numbers with commas, and qc for the quantity', () => {
    expect(parseScan('{pbn:PICK1,on:SO1,pc:C88224,pm:TB6612FNG(O,C,8,EL,qc:100,mc:,cc:1,pdi:1}')).toEqual({ label: 'lcsc', ids: ['C88224', 'TB6612FNG(O,C,8,EL'], partNumber: 'TB6612FNG(O,C,8,EL', quantity: 100 });
  });
  it('does not mistake the buyer’s own reference for a DigiKey number', () => {
    expect(parseScan('[)>\x1e06\x1dPC1, C3\x1d1P860010672008\x1d30P732-8660-1-ND\x1dQ5\x1e\x04')).toMatchObject({ ids: ['732-8660-1-ND', '860010672008'], quantity: 5 });
  });
  it('accepts separators shown as symbols or names', () => {
    const want = parseScan(L.DIGIKEY);
    expect(parseScan(L.DIGIKEY.replaceAll('\x1d', '\u241d').replaceAll('\x1e', '\u241e'))).toEqual(want);
    expect(parseScan(L.DIGIKEY.replaceAll('\x1d', '<GS>').replaceAll('\x1e', '<RS>'))).toEqual(want);
  });
  it('reads labels without separators only when there is one way to read them', () => {
    const bare = (s: string) => s.replace(/[\x1d\x1e\x04]/g, '');
    expect(parseScan(bare(L.DIGIKEY_NEW))).toEqual(parseScan(L.DIGIKEY_NEW));
    expect(parseScan(bare(L.MOUSER))).toEqual(parseScan(L.MOUSER));
    // No 30P field to hold on to: where the DigiKey number stops is a guess
    expect(parseScan(bare(L.DIGIKEY))).toBeNull();
    // The maker's number contains "30P" itself
    expect(parseScan('[)>06P296-X-ND1PTS30PX30P296-X-NDK1K1')).toBeNull();
    // The buyer's reference contains "1P": the DigiKey number is certain, the maker's is not
    expect(parseScan('[)>06PREF1PX1PLM35830P296-LM358-NDK1K1')).toEqual({ label: 'ecia', ids: ['296-LM358-ND'] });
  });
  it('takes the number out of an LCSC or JLCPCB link', () => {
    expect(parseScan('https://www.lcsc.com/product-detail/C25804.html')?.ids).toEqual(['C25804']);
    expect(parseScan('https://jlcpcb.com/partdetail/LCSC-5050QRC/C42899')?.ids).toEqual(['C42899']);
  });
  it('leaves ordinary numbers alone', () => { for (const s of ['C25804', 'LM358', '{not a label}', '[1]', '']) expect(parseScan(s)).toBeNull(); });
});

const part = (o: Partial<CatalogPart>): CatalogPart => ({ provider: 'x', id: '1', name: 'n', partNumber: '', manufacturer: '', description: '', category: 'ic', package: '', specs: [], datasheetUrl: '', ...o });
function entry(id: string, answers: Record<string, CatalogPart[]>, more: Partial<CatalogProvider> = {}) {
  const def = CATALOGS.find((c) => c.id === id) as CatalogDef;
  const lookup = vi.fn(async (q: string) => (answers[q] ?? []).map((p) => ({ ...p, provider: id })));
  return { def, provider: { lookup, ...more }, lookup };
}

describe('id shapes', () => {
  it.each([['C25804', ['library', 'lcsc']], ['603-RC0603FR-0710KL', ['mouser']], ['296-LM358BIDDFRCT-ND', ['digikey']], ['P5555-ND', ['digikey']], ['NE555DR', []], ['7805', []], ['C1', []]])('%s', (id, who) => {
    expect(CATALOGS.filter((c) => c.matches(id)).map((c) => c.id)).toEqual(who);
  });
});

describe('Lookup', () => {
  it('asks the owner of the number first and nobody else when it knows', async () => {
    const lcsc = entry('lcsc', { C25804: [part({ id: 'C25804' })] }), mouser = entry('mouser', {});
    const r = await new Lookup([mouser, lcsc]).lookup(' C25804 ');
    expect(r).toMatchObject({ query: 'C25804', failures: [] });
    expect(r.scanned).toBeUndefined();
    expect(r.results).toHaveLength(1);
    expect(mouser.lookup).not.toHaveBeenCalled();
  });
  it('asks everyone for a plain part number', async () => {
    const a = entry('lcsc', { NE555DR: [part({ id: 'C7593', partNumber: 'NE555DR', lcscId: 'C7593', manufacturer: 'Texas Instruments' })] });
    const b = entry('mouser', { NE555DR: [part({ id: '595-NE555DR', partNumber: 'NE555DR', manufacturer: 'Texas Instruments', datasheetUrl: 'https://d', stock: 5 })] });
    const r = await new Lookup([a, b]).lookup('NE555DR');
    expect(r.results).toHaveLength(1);
    expect(r.results[0]).toMatchObject({ provider: 'lcsc', id: 'C7593', datasheetUrl: 'https://d', stock: 5, lcscId: 'C7593' });
  });
  it('does not merge the same number from different or unknown makers', async () => {
    const a = entry('lcsc', { NE555DR: [part({ id: 'C1000', partNumber: 'NE555DR', lcscId: 'C1000' }), part({ id: 'C2000', partNumber: 'NE555DR', lcscId: 'C2000', manufacturer: 'HGSEMI' })] });
    const b = entry('mouser', { NE555DR: [part({ id: '595-NE555DR', partNumber: 'NE555DR', manufacturer: 'Texas Instruments' })] });
    expect((await new Lookup([a, b]).lookup('NE555DR')).results).toHaveLength(3);
  });
  it('uses a label: distributor number first, then the maker’s number elsewhere, with the quantity', async () => {
    const lcsc = entry('lcsc', { LM358BIDDFR: [part({ id: 'C9', partNumber: 'LM358BIDDFR' })] }), dk = entry('digikey', {});
    const r = await new Lookup([lcsc, dk]).lookup(L.DIGIKEY);
    expect(r).toMatchObject({ query: '296-LM358BIDDFRCT-ND', scanned: { quantity: 10 }, results: [{ id: 'C9' }] });
    expect(dk.lookup.mock.calls.map((c) => c[0])).toEqual(['296-LM358BIDDFRCT-ND', 'LM358BIDDFR']);
  });
  it('one failing provider never sinks the lookup, and failures are not remembered', async () => {
    let broken = true;
    const bad = entry('mouser', {}, { lookup: async () => { if (broken) throw new AppError('unavailable', 'Mouser is down.'); return []; } });
    const worse = entry('digikey', {}, { lookup: async () => { throw new TypeError('x is undefined'); } });
    const good = entry('lcsc', { ABC: [part({ id: 'C7', partNumber: 'ABC' })] });
    const l = new Lookup([bad, worse, good]), r = await l.lookup('ABC');
    expect(r.results).toHaveLength(1);
    expect(r.failures).toEqual([{ provider: 'mouser', message: 'Mouser is down.' }, { provider: 'digikey', message: 'DigiKey could not be used: x is undefined' }]);
    broken = false;
    expect((await l.lookup('ABC')).failures).toHaveLength(1);
  });
  it('remembers a good answer for 24 hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const a = entry('lcsc', { C25804: [part({ id: 'C25804' })] }), l = new Lookup([a]);
      await Promise.all([l.lookup('C25804'), l.lookup('c25804')]);
      vi.setSystemTime(Date.now() + 23 * 3_600_000); await l.lookup('C25804');
      expect(a.lookup).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 2 * 3_600_000); await l.lookup('C25804');
      expect(a.lookup).toHaveBeenCalledTimes(2);
      await l.lookup('C404040'); await l.lookup('C404040');
      expect(a.lookup).toHaveBeenCalledTimes(4);
    } finally { vi.useRealTimers(); }
  });
  it('the library answers without waiting for a dead connection', async () => {
    vi.useFakeTimers();
    try {
      const lib = entry('library', { C25804: [part({ id: 'C25804', lcscId: 'C25804', manufacturer: 'UNI ROYAL' })] });
      const hung = entry('lcsc', {}, { lookup: () => new Promise(() => {}) });
      const p = new Lookup([lib, hung]).lookup('C25804');
      await vi.advanceTimersByTimeAsync(3100);
      expect(await p).toMatchObject({ results: [{ provider: 'library' }], failures: [{ provider: 'lcsc' }] });
    } finally { vi.useRealTimers(); }
  });
  it('searches with exact numbers on top, and skips providers without search', async () => {
    const a = entry('lcsc', {}, { search: async () => [part({ provider: 'lcsc', id: 'C5', partNumber: 'NE555DR-MS' }), part({ provider: 'lcsc', id: 'C6', partNumber: 'NE555DR' })] });
    const r = await new Lookup([a, entry('mouser', {})]).search('ne555dr', 5);
    expect(r.results.map((p) => p.id)).toEqual(['C6', 'C5']);
  });
  it('refuses empty input and labels it cannot read', async () => {
    const l = new Lookup([]);
    await expect(l.lookup('  ')).rejects.toThrow(/Type or scan/);
    await expect(l.lookup(L.DIGIKEY.replace(/[\x1d\x1e]/g, ''))).rejects.toThrow(/left out the separators/);
    expect(await l.lookup('ABC')).toEqual({ query: 'ABC', results: [], failures: [] });
  });
});
