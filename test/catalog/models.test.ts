import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetEasyeda } from '../../src/catalog/easyeda.js';
import type { ModelProvider } from '../../src/core/adapters.js';
import type { Category } from '../../src/core/types.js';
import { findModel, MODEL_PROVIDERS } from '../../src/models/index.js';
import { allKicadFiles, kicadFile } from '../../src/models/kicad-map.js';
import { C2040 } from '../fixtures/catalog/easyeda.js';
import { ctx, fakeWeb } from './fake.js';

afterEach(() => { vi.unstubAllGlobals(); forgetEasyeda(); });
const file = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url));
const make = (id: string, options = {}) => MODEL_PROVIDERS.find((m) => m.id === id)!.create(options, ctx());
const soic = { partNumber: 'NE555DR', package: 'SOIC-8', category: 'ic' as Category };

describe('KiCad mapping', () => {
  it('names only files that were checked over HTTP', () => {
    const verified = new Set(file('kicad-verified.txt').toString().split('\n'));
    expect(allKicadFiles().filter((f) => !verified.has(f))).toEqual([]);
  });
  it.each<[Category, string, string, string]>([
    ['resistor', '0603', '', 'R_0603_1608Metric'], ['capacitor', '0603 (1608 Metric)', '', 'C_0603_1608Metric'], ['led', 'LED0603-RD', '', 'LED_0603_1608Metric'], ['ic', 'R0805', '', 'R_0805_2012Metric'], ['resistor', '0402x4', '', 'R_Array_Convex_4x0402'],
    ['transistor', 'SOT-23', '', 'SOT-23'], ['transistor', 'TO-236-3, SC-59, SOT-23-3', '', 'SOT-23'], ['ic', 'SOT-23-5', '', 'SOT-23-5'], ['ic', 'SOT-363(SC-70-6)', '', 'SOT-363_SC-70-6'], ['power', 'TO-252-2L', '', 'TO-252-2'],
    ['ic', 'SOIC-8', '', 'SOIC-8_3.9x4.9mm_P1.27mm'], ['ic', 'SOP-8', '', 'SOIC-8_3.9x4.9mm_P1.27mm'], ['ic', '8-SOIC (0.154", 3.90mm Width)', '', 'SOIC-8_3.9x4.9mm_P1.27mm'], ['ic', 'SOIC-16-300mil', '', 'SOIC-16W_7.5x10.3mm_P1.27mm'], ['ic', 'TSSOP-20', '', 'TSSOP-20_4.4x6.5mm_P0.65mm'],
    ['microcontroller', 'LQFP-48(7x7)', '', 'LQFP-48_7x7mm_P0.5mm'], ['microcontroller', 'LQFP-64(7x7)', '', 'LQFP-64_7x7mm_P0.4mm'], ['microcontroller', 'LQFN-56_L7.0-W7.0-P0.4-EP', '', 'QFN-56-1EP_7x7mm_P0.4mm_EP5.6x5.6mm'], ['sensor', 'QFN-24-EP(4x4)', '', 'QFN-24_4x4mm_P0.5mm'],
    ['transistor', 'TO-220', '', 'TO-220-3_Vertical'], ['transistor', 'TO-92-3', '', 'TO-92_Inline'], ['ic', 'DIP-8', '', 'DIP-8_W7.62mm'], ['microcontroller', '28-DIP (0.600", 15.24mm)', '', 'DIP-28_W15.24mm'], ['diode', 'DO-214AC(SMA)', '', 'D_SMA'], ['diode', 'DO-41', '', 'D_DO-41_SOD81_P10.16mm_Horizontal'],
    ['wireless', 'SMD, 25.5x18mm', 'ESP32-WROOM-32E-N4', 'ESP32-WROOM-32'], ['wireless', 'ESP32-WROOM-32', '', 'ESP32-WROOM-32'], ['led', '5mm', '', 'LED_D5.0mm'], ['led', 'SMD5050-4P', 'WS2812B-B', 'LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm'],
    ['connector', '1x04 2.54mm', '', 'PinHeader_1x04_P2.54mm_Vertical'], ['connector', '1x6 female 2.54mm', '', 'PinSocket_1x06_P2.54mm_Vertical'], ['connector', 'JST PH 2-pin', '', 'JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical'], ['connector', '', 'S2B-XH-A', 'JST_XH_S2B-XH-A_1x02_P2.50mm_Horizontal'],
    ['capacitor', 'SMD, D6.3xL5.4mm', '', 'CP_Elec_6.3x5.4'], ['switch', '6x6x5mm', '', 'SW_PUSH_6mm'], ['relay', '', 'SRD-05VDC-SL-C', 'Relay_SPDT_SANYOU_SRD_Series_Form_C'], ['other', 'SMD3225-4P', '', 'Crystal_SMD_3225-4Pin_3.2x2.5mm'],
  ])('%s %s %s is %s', (category, pkg, partNumber, want) => { expect(kicadFile({ category, package: pkg, partNumber })?.split('/')[1]).toBe(want); });
  it.each<[Category, string, string]>([['ic', '0603', ''], ['ic', 'QFN-32', ''], ['ic', 'LQFP-64(9x9)', ''], ['ic', 'BGA-256', ''], ['wireless', '', 'ESP32-S3-WROOM-1-N8'], ['fastener', 'M3x10', ''], ['connector', '1x4 1.27mm', ''], ['connector', 'USB-C', ''], ['tool', '', '']])('no model rather than a wrong one: %s %s %s', (category, pkg, partNumber) => {
    expect(kicadFile({ category, package: pkg, partNumber })).toBeNull();
  });
});

describe('KiCad provider', () => {
  const step = file('models/SOIC-8_3.9x4.9mm_P1.27mm.step');
  it('tries GitLab, then the GitHub mirror, and calls it a package match', async () => {
    const calls = fakeWeb({ 'gitlab.com': () => new Response('version https://git-lfs.github.com/spec/v1'), 'raw.githubusercontent.com': () => new Response(step) });
    const m = await (await make('kicad', { format: 'step' })).find(soic);
    expect(m).toMatchObject({ format: 'step', match: 'package', source: 'KiCad', license: expect.stringMatching(/^CC-BY-SA 4\.0 with the KiCad library exception/), sourceUrl: 'https://raw.githubusercontent.com/KiCad/kicad-packages3D/master/Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm.step' });
    expect((await m!.fetch()).length).toBe(step.length);
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['gitlab.com', 'raw.githubusercontent.com']);
  });
  it('can fetch the lighter WRL file', async () => {
    fakeWeb({ 'R_0603_1608Metric.wrl': () => new Response(file('models/R_0603_1608Metric.wrl')) });
    expect(await (await make('kicad', { format: 'wrl' })).find({ partNumber: '', package: '0603', category: 'resistor' })).toMatchObject({ format: 'wrl' });
  });
  it('prefers WRL and falls back to STEP', async () => {
    fakeWeb({ '.wrl': () => new Response('', { status: 404 }), '.step': () => new Response(step) });
    expect(await (await make('kicad')).find(soic)).toMatchObject({ format: 'step' });
  });
  it('null when it has no such package, an error when it cannot be reached', async () => {
    fakeWeb({});
    const k = await make('kicad');
    expect(await k.find({ ...soic, package: 'BGA-256' })).toBeNull();
    await expect(k.find(soic)).rejects.toThrow(/did not answer/);
    fakeWeb({ 'gitlab.com': () => new Response('', { status: 404 }), 'raw.githubusercontent.com': () => new Response('', { status: 404 }) });
    expect(await k.find(soic)).toBeNull();
  });
});

describe('EasyEDA provider', () => {
  const uuid = '76b360a9d4c54384a4e47d7e5af156df', rp = { lcscId: 'C2040', partNumber: 'RP2040', package: 'LQFN-56(7x7)', category: 'microcontroller' as Category };
  it('gets the exact model by LCSC number', async () => {
    fakeWeb({ 'easyeda.com/api/products/C2040/': C2040, [`3dmodel/${uuid}`]: 'newmtl 1\nKd 0.2 0.2 0.2\nendmtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl 1\nf 1// 2// 3//\n' });
    const m = await (await make('easyeda')).find(rp);
    expect(m).toMatchObject({ format: 'obj', match: 'exact', source: 'EasyEDA' });
    expect(new TextDecoder().decode(await m!.fetch())).toContain('v 0 0 0');
  });
  it('uses the STEP file when there is no OBJ', async () => {
    fakeWeb({ 'easyeda.com/api/products/C2040/': C2040, [`3dmodel/${uuid}`]: () => new Response('', { status: 404 }), [`qAxj6KHrDKw4blvCG8QJPs7Y/${uuid}`]: 'ISO-10303-21;\nHEADER;' });
    expect(await (await make('easyeda')).find(rp)).toMatchObject({ format: 'step', match: 'exact' });
  });
  it('asks nothing without an LCSC number', async () => {
    const calls = fakeWeb({});
    expect(await (await make('easyeda')).find(soic)).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('findModel', () => {
  const p = (match: 'exact' | 'package' | null | 'fail'): ModelProvider => ({ find: async () => { if (match === 'fail') throw new Error('x'); return match && { format: 'obj', match, source: match, fetch: async () => new Uint8Array() }; } });
  it('prefers exact, survives a failing provider, and never says "none" when it could not look', async () => {
    expect((await findModel([p('package'), p('exact')], soic))!.match).toBe('exact');
    expect((await findModel([p('fail'), p('package')], soic))!.match).toBe('package');
    expect(await findModel([p(null)], soic)).toBeNull();
    await expect(findModel([p('fail'), p(null)], soic)).rejects.toThrow(/could not be reached/);
  });
});
