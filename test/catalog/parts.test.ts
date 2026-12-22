import { afterEach, describe, expect, it, vi } from 'vitest';
import { classify } from '../../src/catalog/categories.js';
import { createDigikey } from '../../src/catalog/digikey.js';
import { forgetEasyeda, onEasyedaSite, parseEasyeda } from '../../src/catalog/easyeda.js';
import { firstPrice, fromJlcRow } from '../../src/catalog/jlc.js';
import { createLcsc, parseJlcsearch } from '../../src/catalog/lcsc.js';
import { createMouser, money, parseMouser } from '../../src/catalog/mouser.js';
import { partName } from '../../src/catalog/naming.js';
import { specsFromFields, specsFromText, tidy } from '../../src/catalog/specs.js';
import { C2040, C88224 } from '../fixtures/catalog/easyeda.js';
import { LED_ATTRIBUTES, MOSFET_TEXT } from '../fixtures/catalog/jlcpcb-csv.js';
import { LIST_C25804, LIST_ESP32, LIST_NE555DR, SEARCH_C2040, SEARCH_C25804 } from '../fixtures/catalog/jlcsearch.js';
import { DIGIKEY_DETAILS, MOUSER_ANSWER } from '../fixtures/catalog/suppliers.js';
import { fakeWeb } from './fake.js';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); forgetEasyeda(); });
const specs = (p: { specs: { label: string; value: string }[] }) => Object.fromEntries(p.specs.map((s) => [s.label, s.value]));

describe('categories', () => {
  // Names as used by JLCPCB, LCSC, DigiKey and Mouser
  it.each([
    ['Chip Resistor - Surface Mount', 'resistor'], ['Resistor Networks, Arrays', 'resistor'], ['Multilayer Ceramic Capacitors MLCC - SMD/SMT', 'capacitor'], ['Aluminum Electrolytic Capacitors (Can - Screw Terminals)', 'capacitor'],
    ['Ferrite Beads', 'inductor'], ['Zener Diodes', 'diode'], ['ESD And Surge Protection (TVS/ESD)', 'diode'], ['LED Indication - Discrete', 'led'], ['Light Emitting Diodes (LED)', 'led'], ['LED Drivers', 'ic'],
    ['Bipolar (BJT)', 'transistor'], ['MOSFETs', 'transistor'], ['Transistor, Photovoltaic Output Optoisolators', 'ic'], ['Microcontrollers (MCU/MPU/SOC)', 'microcontroller'], ['WiFi Modules', 'wireless'], ['Accelerometers', 'sensor'],
    ['Timers / Counters', 'ic'], ['Comparators', 'ic'], ['74 Series', 'ic'], ['Voltage Regulators (LDO)', 'power'], ['Tactile Switches', 'switch'], ['Analog Switches, Multiplexers', 'ic'], ['Relays', 'relay'], ['Buzzers', 'audio'],
    ['Battery Holders, Clips & Contacts', 'battery'], ['E-Ink Display', 'display'], ['Brushed DC Motor Drivers', 'ic'], ['Pin Headers', 'connector'], ['BV Terminal', 'connector'], ['Between Series Adapter Cables', 'cable'], ['6-Lobe Pan Head Machine Screws', 'fastener'],
    ['Heat Shrink Tubing', 'material'], ['Automotive Fuses', 'power'], ['Crystals', 'other'], ['Development Boards & Kits', 'board'], ['Digital Isolators', 'ic'], ['Old Batch', 'other'],
  ])('%s is %s', (name, category) => { expect(classify(name).category).toBe(category); });
  it('falls back from subcategory to category to description', () => {
    expect(classify('', 'Old Batch', 'NPN transistor').category).toBe('transistor');
  });
});

describe('values', () => {
  it.each([['10kΩ', '10 kΩ'], ['10 kOhms', '10 kΩ'], ['-55℃~+155℃', '-55 to 155 °C'], ['1.8V~2.4V', '1.8 to 2.4 V'], ['1uF', '1 µF'], ['10Ω@5V', '10 Ω at 5 V'], ['±1%', '±1%'], ['100mW', '100 mW'], ['4.7uH', '4.7 µH'], ['0.1W, 1/10W', '0.1 W, 1/10 W'], ['I2C', 'I2C'], ['2.4GHz', '2.4 GHz'], ['Red', 'Red']])('%s reads as %s', (a, b) => { expect(tidy(a)).toBe(b); });
  it('reads every price shape that was seen', () => {
    expect([firstPrice(0.0052), firstPrice('0.02'), firstPrice('1-999:0.0041,1000-:0.0032'), firstPrice('[{"qFrom":1,"price":0.0041}]'), firstPrice(null), firstPrice('')]).toEqual([0.0052, 0.02, 0.0041, 0.0041, undefined, undefined]);
    expect([money('$0.10'), money('$1,234.50'), money('0,102 €'), money('1.234,50 €'), money('')]).toEqual([0.1, 1234.5, 0.102, 1234.5, undefined]);
  });
  it('labels only what a sentence makes certain', () => {
    const m = Object.fromEntries(specsFromText(MOSFET_TEXT, 'transistor').map((s) => [s.label, s.value]));
    expect(m).toEqual({ Type: 'P-Channel', Voltage: '50 V', Current: '130 mA', Power: '225 mW', Temperature: '-55 to 150 °C' });
    expect(specsFromText('40V 5A 125A 550mV@5A Schottky', 'diode').map((s) => s.label)).toEqual(['Voltage']);
  });
  it('turns supplier fields into at most 8 short specs', () => {
    const s = specsFromFields(Object.entries(LED_ATTRIBUTES).map(([label, value]) => ({ label, value })), 'led');
    expect(s.length).toBeLessThanOrEqual(8);
    expect(s[0]).toEqual({ label: 'Color', value: 'Red' });
    expect(s).toContainEqual({ label: 'Forward voltage', value: '1.8 to 2.4 V' });
    expect(partName({ category: 'led', noun: 'LED', partNumber: 'KT-0603R', package: '0603', specs: s, description: '' })).toBe('Red LED, 0603');
  });
});

describe('lcsc', () => {
  it('reads the live answers', () => {
    const [r] = parseJlcsearch(SEARCH_C25804), [m] = parseJlcsearch(SEARCH_C2040), [e] = parseJlcsearch(LIST_ESP32);
    expect(r).toMatchObject({ id: 'C25804', lcscId: 'C25804', name: '10 kΩ resistor, 0603', partNumber: '0603WAF1002T5E', category: 'resistor', package: '0603', unitPrice: { amount: 0.0052, currency: 'USD' }, url: 'https://www.lcsc.com/product-detail/C25804.html' });
    expect(r!.stock).toBeUndefined();
    expect(specs(r!)).toEqual({ Resistance: '10 kΩ', Voltage: '75 V', Power: '100 mW', Tolerance: '±1%', Temperature: '-55 to 155 °C' });
    expect(m).toMatchObject({ name: 'RP2040 microcontroller', category: 'microcontroller', stock: 64389, specs: [{ label: 'Clock', value: '133 MHz' }] });
    expect(e).toMatchObject({ name: 'ESP32-WROOM-32E-N4 Wi-Fi module', category: 'wireless', unitPrice: { amount: 3.7651 }, stock: 35029 });
  });
  it('keeps only the exact id, and adds the maker from EasyEDA', async () => {
    const calls = fakeWeb({ 'components/list.json': { components: [...LIST_ESP32.components, ...SEARCH_C2040.components] }, 'easyeda.com/api': C2040 });
    const got = await createLcsc({}).lookup('c2040');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: 'C2040', manufacturer: 'Raspberry Pi', partNumber: 'RP2040' });
    expect(calls.map((c) => c.url)).toEqual(['https://jlcsearch.tscircuit.com/components/list.json?search=C2040&full=true', 'https://easyeda.com/api/products/C2040/components?version=6.4.19.5']);
  });
  it('finds a part number, exact spelling only', async () => {
    fakeWeb({ 'components/list.json': LIST_NE555DR });
    expect((await createLcsc({}).lookup('ne555dr')).map((p) => p.id)).toEqual(['C7593', 'C695838', 'C41431778']);
  });
  it('falls back to EasyEDA when jlcsearch is down or does not know it', async () => {
    fakeWeb({ 'easyeda.com/api': C88224 });
    const [p] = await createLcsc({}).lookup('C88224');
    expect(p).toMatchObject({ id: 'C88224', name: 'TB6612FNG', partNumber: 'TB6612FNG(O,C,8,EL', manufacturer: 'TOSHIBA', package: 'SSOP-24', stock: 1349, unitPrice: { amount: 1.1601 } });
    expect(p!.imageUrl).toMatch(/^https:\/\/assets\.lcsc\.com\//);
    forgetEasyeda();
    fakeWeb({ 'components/list.json': { components: [] }, 'easyeda.com/api': C88224 });
    expect(await createLcsc({ details: false }).lookup('C88224')).toHaveLength(1);
  });
  it('says so when nobody answers, and gives [] when the id is unknown', async () => {
    fakeWeb({});
    await expect(createLcsc({}).lookup('C25804')).rejects.toThrow(/did not answer/);
    fakeWeb({ 'components/list.json': { components: [] }, 'easyeda.com/api': { success: false, code: 404 } });
    expect(await createLcsc({}).lookup('C99999999')).toEqual([]);
  });
  it('still answers when EasyEDA fails', async () => {
    fakeWeb({ 'components/list.json': LIST_C25804 });
    expect((await createLcsc({}).lookup('C25804'))[0]).toMatchObject({ id: 'C25804', manufacturer: '' });
  });
  it('never asks EasyEDA when the hosted service switches it off', async () => {
    const calls = fakeWeb({ 'components/list.json': { components: [] }, 'easyeda.com/api': C88224 });
    expect(await createLcsc({ easyeda: false }).lookup('C88224')).toEqual([]);
    expect(calls.map((c) => c.url)).toEqual(['https://jlcsearch.tscircuit.com/components/list.json?search=C88224&full=true']);
  });
  it('knows an EasyEDA or LCSC address', () => {
    for (const u of ['https://assets.lcsc.com/a.jpg', 'https://easyeda.com/x', 'http://image.szlcsc.com./a.png']) expect(onEasyedaSite(u)).toBe(true);
    for (const u of ['https://example.com/lcsc.com.png', 'https://notlcsc.com/a.jpg', 'nonsense']) expect(onEasyedaSite(u)).toBe(false);
  });
  it('finds the 3D outline in the footprint', () => {
    expect(parseEasyeda(C2040.result)!.modelId).toBe('76b360a9d4c54384a4e47d7e5af156df');
    expect(parseEasyeda(C88224.result)!.modelId).toBe('47443b588a77418ba6b4ea51975c36c0');
    expect(parseEasyeda({ title: 'x' })).toBeNull();
  });
  it('survives nonsense', () => {
    for (const x of [null, 5, 'x', [], { components: 'no' }, { components: [null, 1, {}, { lcsc: 'abc', mfr: 'x' }] }]) expect(parseJlcsearch(x)).toEqual([]);
    expect(fromJlcRow({ lcsc: 1, mfr: 'A', attributes: '{broken' }, 'lcsc')).toMatchObject({ id: 'C1', category: 'other' });
  });
});

describe('mouser', () => {
  it('sends the key and keeps only the exact number', async () => {
    const calls = fakeWeb({ 'search/partnumber': MOUSER_ANSWER });
    const got = await createMouser({ apiKey: 'k' }).lookup('rc0603fr-0710kl');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: '603-RC0603FR-0710KL', name: '10 kΩ resistor, 0603', manufacturer: 'YAGEO', package: '0603', stock: 1200, unitPrice: { amount: 0.1, currency: 'USD' } });
    expect(specs(got[0]!)).toMatchObject({ Resistance: '10 kΩ', Tolerance: '1%', Power: '100 mW' });
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://api.mouser.com/api/v1/search/partnumber?apiKey=k' });
    expect(JSON.parse(calls[0]!.body)).toEqual({ SearchByPartRequest: { mouserPartNumber: 'rc0603fr-0710kl', partSearchOptions: 'None' } });
  });
  it('passes on what Mouser says is wrong, never the key', async () => {
    expect(() => parseMouser({ Errors: [{ Code: 'Invalid', Message: 'Invalid unique identifier.' }], SearchResults: null })).toThrow(/Invalid unique identifier.*settings/);
    fakeWeb({ 'search/partnumber': () => new Response('', { status: 403 }) });
    const e = await createMouser({ apiKey: 'sekret' }).lookup('ABC123').catch((x: Error) => x);
    expect((e as Error).message).toMatch(/refused/);
    expect(JSON.stringify(e) + (e as Error).message).not.toContain('sekret');
    expect(() => createMouser({})).toThrow(/needs a Search API key/);
  });
  it('stops at 30 a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const calls = fakeWeb({ 'search/partnumber': MOUSER_ANSWER }), m = createMouser({ apiKey: 'k' });
    for (let i = 0; i < 30; i++) await m.lookup('ABC');
    await expect(m.lookup('ABC')).rejects.toThrow(/30 lookups a minute/);
    expect(calls).toHaveLength(30);
    vi.setSystemTime(Date.now() + 61_000);
    await m.lookup('ABC');
    expect(calls).toHaveLength(31);
  });
});

describe('digikey', () => {
  const token = { access_token: 't1', expires_in: 599, token_type: 'Bearer' };
  const make = () => createDigikey({ clientId: 'id', clientSecret: 'secret', site: 'ca', currency: 'cad' });
  it('signs in once and reads the product', async () => {
    const calls = fakeWeb({ 'oauth2/token': token, productdetails: DIGIKEY_DETAILS }), d = make();
    const [p] = await d.lookup('ECA-1VHG102');
    expect(p).toMatchObject({ id: 'P5555-ND', partNumber: 'ECA-1VHG102', manufacturer: 'Panasonic Electronic Components', category: 'capacitor', unitPrice: { amount: 1.03, currency: 'CAD' }, stock: 0, specs: [{ label: 'Tolerance', value: '±20%' }] });
    expect((await d.lookup('p5555tr-nd'))[0]!.id).toBe('P5555TR-ND');
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', body: 'client_id=id&client_secret=secret&grant_type=client_credentials' });
    expect(calls[1]!.url).toBe('https://api.digikey.com/products/v4/search/ECA-1VHG102/productdetails');
    expect(calls[1]!.headers).toMatchObject({ authorization: 'Bearer t1', 'x-digikey-client-id': 'id', 'x-digikey-locale-site': 'CA', 'x-digikey-locale-currency': 'CAD' });
  });
  it('escapes slashes, treats 404 as unknown, and drops a product that is not the one asked for', async () => {
    const calls = fakeWeb({ 'oauth2/token': token, 'MCP2221A-I%2FSL': () => new Response('{}', { status: 404 }), productdetails: DIGIKEY_DETAILS }), d = make();
    expect(await d.lookup('MCP2221A-I/SL')).toEqual([]);
    expect(calls[1]!.url).toContain('MCP2221A-I%2FSL');
    expect(await d.lookup('SOMETHING-ELSE')).toEqual([]);
  });
  it('signs in again when the token was refused, and explains wrong credentials', async () => {
    let n = 0;
    const calls = fakeWeb({ 'oauth2/token': token, productdetails: () => (n++ ? DIGIKEY_DETAILS : new Response('', { status: 401 })) });
    expect(await make().lookup('ECA-1VHG102')).toHaveLength(1);
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(2);
    fakeWeb({ 'oauth2/token': () => new Response('', { status: 401 }) });
    await expect(make().lookup('ECA-1VHG102')).rejects.toThrow(/client ID and secret/);
  });
  it('says how long to wait when it is over its limit', async () => {
    fakeWeb({ 'oauth2/token': token, productdetails: () => new Response('', { status: 429, headers: { 'retry-after': '30' } }) });
    await expect(make().lookup('X-ND')).rejects.toThrow(/Try again in 30 seconds/);
  });
});
