/**
 * Answers of https://jlcsearch.tscircuit.com, read from the live service on 2026-12-21.
 * SEARCH_* are the complete bodies of /api/search?q=...&limit=3&full=true.
 * LIST_* are from /components/list.json?search=...&full=true. The reader reported those field by field, so field names, ids, part
 * numbers, packages, categories and prices are as served; descriptions of C701341 and C82899 are rebuilt from the values it listed.
 */
export const SEARCH_C25804 = { components: [{ lcsc: 25804, mfr: '0603WAF1002T5E', package: '0603', description: '-55℃~+155℃ 100mW 10kΩ 75V Thick Film Resistor ±1% ±100ppm/℃ 0603 Chip Resistor - Surface Mount ROHS', is_basic: true, is_preferred: false, is_standard_only: false, stock: null, price: 0.0052, stock_checked_at: '2026-12-14T01:44:14.000Z' }] };
export const SEARCH_C2040 = { components: [{ lcsc: 2040, mfr: 'RP2040', package: 'LQFN-56(7x7)', description: '12bit 133MHz 30 LQFN-56(7x7) Microcontrollers (MCU/MPU/SOC) ROHS', is_basic: false, is_preferred: false, stock: 64389, price: 0.9966, stock_checked_at: '2026-12-21T03:35:12.000Z' }] };

const row = (lcsc: number, mfr: string, pkg: string, category: string, subcategory: string, price: string, description: string, stock: number | null) =>
  ({ lcsc, mfr, package: pkg, description, stock, price, price_source: 'JLCPCB website', price_checked_at: '2026-12-21T10:31:12.000Z', category, subcategory, is_basic: false, is_preferred: false });

export const LIST_C25804 = { components: [{ ...row(25804, '0603WAF1002T5E', '0603', 'Resistors', 'Chip Resistor - Surface Mount', '1-999:0.0052,1000-4999:0.0043,5000-9999:0.004,10000-49999:0.0037,50000-99999:0.0035,100000-:0.0035', SEARCH_C25804.components[0]!.description, null), is_basic: true }] };
export const LIST_ESP32 = { components: [row(701341, 'ESP32-WROOM-32E-N4', 'SMD,25.5x18mm', 'IoT/Communication Modules', 'WiFi Modules', '1-9:3.7651,10-29:3.2832,30-99:3.0389', '-40℃~+85℃ 3V~3.6V Bluetooth 4.2 On-board PCB antenna SMD,25.5x18mm WiFi Modules ROHS', 35029)] };
export const LIST_NE555DR = { components: ([
  [7593, 'NE555DR', 'SOIC-8', 'Clock/Timing', 'Timers / Counters'], [695838, 'NE555DR', 'SOP-8', 'Clock/Timing', 'Timers / Counters'], [7529466, 'NE555DR-JSM', 'SOP-8', 'Clock/Timing', 'Timers / Counters'],
  [41431778, 'NE555DR', 'SOP-8', 'Clock/Timing', '555 Timers / Counters'], [53049645, 'NE555DR/HG', 'SOP-8', '', ''], [53284310, 'NE555DR-HX', 'SOP-8', '', ''], [7434189, 'NE555DR-MS', 'SOP-8', '', ''],
] as const).map(([id, mfr, pkg, c, s]) => row(id, mfr, pkg, c, s, '1-9:0.1204', '', 1000)) };
