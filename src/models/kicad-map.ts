import type { Category } from '../core/types.js';
import { SIZED_FILES, type SizedFile } from './kicad-files.js';

/*
 * From the way people and suppliers write a package to a file in KiCad's 3D library (without extension).
 * No match is better than a wrong shape, so anything unclear gives null.
 */

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const two = (n: number) => String(n).padStart(2, '0');

/* ---- chip parts: the same "0603" is a different body for a resistor, a capacitor and an LED ---- */
const METRIC: Record<string, string> = { '0201': '0603', '0402': '1005', '0603': '1608', '0805': '2012', '1008': '2520', '1206': '3216', '1210': '3225', '1806': '4516', '1812': '4532', '2010': '5025', '2512': '6332' };
const CHIP: Record<string, { dir: string; sizes: string[] }> = {
  R: { dir: 'Resistor_SMD', sizes: ['0201', '0402', '0603', '0805', '1206', '1210', '1806', '1812', '2010', '2512'] },
  C: { dir: 'Capacitor_SMD', sizes: ['0201', '0402', '0603', '0805', '1206', '1210', '1806', '1812', '2010', '2512'] },
  L: { dir: 'Inductor_SMD', sizes: ['0201', '0402', '0603', '0805', '1008', '1206', '1210', '1806', '1812', '2010', '2512'] },
  LED: { dir: 'LED_SMD', sizes: ['0201', '0402', '0603', '0805', '1206', '1210', '1806', '1812', '2010', '2512'] },
  D: { dir: 'Diode_SMD', sizes: ['0603', '0805', '1206', '2010'] },
  Fuse: { dir: 'Fuse', sizes: ['0402', '0603', '0805', '1206', '1210'] },
};
const CHIP_FOR: Partial<Record<Category, string>> = { resistor: 'R', capacitor: 'C', inductor: 'L', led: 'LED', diode: 'D', power: 'Fuse' };
const chip = (kind: string, size: string) => (CHIP[kind]?.sizes.includes(size) ? `${CHIP[kind]!.dir}.3dshapes/${kind}_${size}_${METRIC[size]}Metric` : null);

/* ---- packages with one usual shape. Keys are upper case without spaces, dashes or underscores ---- */
const SMD = 'Package_TO_SOT_SMD.3dshapes/', THT = 'Package_TO_SOT_THT.3dshapes/', DS = 'Diode_SMD.3dshapes/', DT = 'Diode_THT.3dshapes/';
const NAMED: Record<string, string[]> = {
  [`${SMD}SOT-23`]: ['SOT23', 'SOT233', 'SOT233L', 'TO236', 'TO2363', 'TO236AB'],
  [`${SMD}SC-59`]: ['SC59', 'SC593', 'SOT346'],
  [`${SMD}SOT-23-5`]: ['SOT235', 'SOT235L', 'SOT25', 'SC74A', 'SOT753'], [`${SMD}SOT-23-6`]: ['SOT236', 'SOT236L', 'SOT26', 'SC74', 'SOT457'], [`${SMD}SOT-23-8`]: ['SOT238', 'SOT28'],
  [`${SMD}TSOT-23`]: ['TSOT23', 'TSOT233'], [`${SMD}TSOT-23-5`]: ['TSOT235', 'TSOT25'], [`${SMD}TSOT-23-6`]: ['TSOT236', 'TSOT26'], [`${SMD}TSOT-23-8`]: ['TSOT238', 'TSOT28'],
  [`${SMD}SOT-223`]: ['SOT223', 'SOT2233', 'SOT2233L', 'SOT2234', 'TO261', 'TO2614', 'TO261AA'], [`${SMD}SOT-89-3`]: ['SOT89', 'SOT893', 'SOT893L', 'TO243AA'],
  [`${SMD}SOT-323_SC-70`]: ['SOT323', 'SOT3233', 'SC70', 'SC703'], [`${SMD}SOT-343_SC-70-4`]: ['SOT343', 'SC704', 'SC82A'],
  [`${SMD}SOT-353_SC-70-5`]: ['SOT353', 'SC705', 'SC88A', 'SOT3535'], [`${SMD}SOT-363_SC-70-6`]: ['SOT363', 'SC706', 'SC88', 'SOT3636'],
  [`${SMD}SOT-143`]: ['SOT143', 'SOT1434'], [`${SMD}SOT-553`]: ['SOT553', 'SOT5535'], [`${SMD}SOT-563`]: ['SOT563', 'SOT5636'], [`${SMD}SOT-666`]: ['SOT666', 'SOT6666'], [`${SMD}SOT-963`]: ['SOT963'],
  [`${SMD}TO-252-2`]: ['TO252', 'TO2522', 'TO2522L', 'TO2523', 'TO2523L', 'DPAK', 'TO252AA'], [`${SMD}TO-252-5_TabPin3`]: ['TO2525', 'TO2525L'],
  [`${SMD}TO-263-2`]: ['TO263', 'TO2632', 'TO2632L', 'TO2633', 'D2PAK', 'TO263AB'], [`${SMD}TO-263-5_TabPin3`]: ['TO2635', 'TO2635L'], [`${SMD}TO-263-7_TabPin4`]: ['TO2637', 'TO2637L'],
  [`${SMD}TO-277A`]: ['TO277A'], [`${SMD}TO-277B`]: ['TO277B', 'TO277'], [`${SMD}LFPAK56`]: ['LFPAK56'], [`${SMD}LFPAK33`]: ['LFPAK33'],
  [`${THT}TO-92_Inline`]: ['TO92', 'TO923', 'TO923L', 'TO226', 'TO226AA'], [`${THT}TO-92L_Inline`]: ['TO92L'], [`${THT}TO-92S`]: ['TO92S', 'TO923S', 'TO92UA'],
  [`${THT}TO-220-3_Vertical`]: ['TO220', 'TO2203', 'TO2203L', 'TO220AB', 'TO220ABSCH', 'TO220C'], [`${THT}TO-220-2_Vertical`]: ['TO2202', 'TO2202L', 'TO220AC'], [`${THT}TO-220-5_Vertical`]: ['TO2205', 'TO2205L'],
  [`${THT}TO-220F-3_Vertical`]: ['TO220F', 'TO220F3', 'TO220F3L', 'TO220FP', 'ITO220AB', 'TO220FAB'], [`${THT}TO-220F-2_Vertical`]: ['TO220F2', 'TO220F2L', 'ITO220AC'],
  [`${THT}TO-247-3_Vertical`]: ['TO247', 'TO2473', 'TO2473L', 'TO247AC', 'TO247AD'], [`${THT}TO-247-4_Vertical`]: ['TO2474', 'TO2474L'], [`${THT}TO-247-2_Vertical`]: ['TO2472', 'TO2472L'],
  [`${THT}TO-126-3_Vertical`]: ['TO126', 'TO1263', 'TO1263L', 'TO225AA'], [`${THT}TO-251-3_Vertical`]: ['TO251', 'TO2513', 'TO2513L', 'IPAK', 'TO251AA'], [`${THT}TO-262-3_Vertical`]: ['TO262', 'TO2623', 'I2PAK'],
  [`${THT}TO-3P-3_Vertical`]: ['TO3P', 'TO3P3', 'TO3PN'], [`${THT}TO-18-3`]: ['TO18', 'TO183', 'TO206AA'], [`${THT}TO-39-3`]: ['TO39', 'TO393', 'TO205AD'], [`${THT}TO-5-3`]: ['TO5', 'TO53'], [`${THT}TO-264-3_Vertical`]: ['TO264', 'TO2643'],
  [`${DS}D_SOD-123`]: ['SOD123'], [`${DS}D_SOD-123F`]: ['SOD123F', 'SOD123FL', 'SOD123FA'], [`${DS}D_SOD-323`]: ['SOD323', 'SC76'], [`${DS}D_SOD-323F`]: ['SOD323F', 'SC90'], [`${DS}D_SOD-523`]: ['SOD523', 'SC79'], [`${DS}D_SOD-923`]: ['SOD923'],
  [`${DS}D_SMA`]: ['SMA', 'DO214AC', 'DO214ACSMA', 'SMADO214AC'], [`${DS}D_SMB`]: ['SMB', 'DO214AA', 'DO214AASMB', 'SMBDO214AA'], [`${DS}D_SMC`]: ['SMC', 'DO214AB', 'DO214ABSMC', 'SMCDO214AB'],
  [`${DS}D_MELF`]: ['MELF', 'DO213AB', 'LL41'], [`${DS}D_MiniMELF`]: ['MINIMELF', 'LL34', 'SOD80', 'SOD80C', 'DO213AA'], [`${DS}D_MicroMELF`]: ['MICROMELF'], [`${DS}D_PowerDI-123`]: ['POWERDI123'],
  [`${DT}D_DO-35_SOD27_P7.62mm_Horizontal`]: ['DO35', 'DO204AH', 'SOD27'], [`${DT}D_DO-41_SOD81_P10.16mm_Horizontal`]: ['DO41', 'DO204AL', 'SOD81'], [`${DT}D_DO-15_P10.16mm_Horizontal`]: ['DO15', 'DO204AC'],
  [`${DT}D_DO-201AD_P15.24mm_Horizontal`]: ['DO201AD', 'DO201'], [`${DT}D_DO-27_P15.24mm_Horizontal`]: ['DO27'],
  'Resistor_SMD.3dshapes/R_Array_Convex_4x0402': ['0402X4', '4X0402'], 'Resistor_SMD.3dshapes/R_Array_Convex_4x0603': ['0603X4', '4X0603'],
  'Capacitor_Tantalum_SMD.3dshapes/CP_EIA-3216-18_Kemet-A': ['CASEA3216', 'CASEA321618', 'CASEA', '321618', '1206(3216METRIC)A', 'EIA321618'], 'Capacitor_Tantalum_SMD.3dshapes/CP_EIA-3528-21_Kemet-B': ['CASEB3528', 'CASEB352821', 'CASEB', '352821', 'EIA352821'],
  'Capacitor_Tantalum_SMD.3dshapes/CP_EIA-6032-28_Kemet-C': ['CASEC6032', 'CASEC603228', 'CASEC', '603228', 'EIA603228'], 'Capacitor_Tantalum_SMD.3dshapes/CP_EIA-7343-31_Kemet-D': ['CASED7343', 'CASED734331', 'CASED', '734331', 'EIA734331'],
  'Crystal.3dshapes/Crystal_HC49-U_Vertical': ['HC49U', 'HC49/U'], 'Crystal.3dshapes/Crystal_HC49-4H_Vertical': ['HC49S', 'HC49US', 'HC494H', 'HC49/S', 'HC49/US'], 'Crystal.3dshapes/Crystal_SMD_HC49-SD': ['HC49SMD', 'HC49SSMD', 'HC49SD'],
  'Crystal.3dshapes/Crystal_SMD_3225-4Pin_3.2x2.5mm': ['SMD32254P', '32254PIN', '32254P'],
  'LED_SMD.3dshapes/LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm': ['SMD50504P', '50504P', 'PLCC45050', 'WS2812B'], 'LED_SMD.3dshapes/LED_RGB_5050-6': ['SMD50506P', '50506P', 'PLCC65050'],
};
const BY_NAME = new Map(Object.entries(NAMED).flatMap(([path, keys]) => keys.map((k) => [k, path] as const)));

/* ---- through-hole DIP: pins and row spacing ---- */
const DIP_NARROW = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28], DIP_WIDE = [24, 28, 32, 40, 42, 48, 64];
function dip(pkg: string): string | null {
  const m = /(?:^|[^A-Z])[PC]?DIP-?(\d+)(?!\d)/.exec(pkg) ?? /^(\d+)-?[PC]?DIP/.exec(pkg);
  if (!m) return null;
  const pins = Number(m[1]), wide = /600MIL|15\.24|0\.600/.test(pkg) || (!/300MIL|7\.62|0\.300/.test(pkg) && !(DIP_NARROW.includes(pins) && pins !== 24));
  return (wide ? DIP_WIDE : DIP_NARROW).includes(pins) ? `Package_DIP.3dshapes/DIP-${pins}_W${wide ? '15.24' : '7.62'}mm` : null;
}

/* ---- packages that need a pin count and often a body size ---- */
const FAMILY: Record<string, string[]> = {
  SOIC: ['SOIC', 'SO', 'SOP'], SOP: ['SOIC', 'SOP', 'SO'], SO: ['SOIC', 'SO', 'SOP'], ESOP: ['HSOP'], HSOP: ['HSOP'], HSOIC: ['HSOP'], TSSOP: ['TSSOP'], HTSSOP: ['HTSSOP'], ETSSOP: ['HTSSOP'], MSOP: ['MSOP', 'VSSOP'], VSSOP: ['VSSOP', 'MSOP'],
  SSOP: ['SSOP', 'QSOP'], QSOP: ['QSOP', 'SSOP'], LQFP: ['LQFP', 'TQFP'], TQFP: ['TQFP', 'LQFP'], QFP: ['LQFP', 'TQFP', 'PQFP'], VQFP: ['TQFP', 'LQFP'], PQFP: ['PQFP'],
};
const QFN = ['QFN', 'VQFN', 'WQFN', 'TQFN', 'UQFN'], DFN = ['DFN', 'WSON', 'VSON', 'TDFN', 'WDFN', 'UDFN', 'USON'];
for (const f of [...QFN, 'LQFN', 'HVQFN', 'HWQFN']) FAMILY[f] = [f, ...QFN];
for (const f of [...DFN, 'SON', 'VDFN']) FAMILY[f] = [f, ...DFN];
/** Body in mm when only the name and pin count are given. Families that are not here need the size. */
const USUAL: Record<string, string> = {
  SOIC8: '3.9x4.9', SOIC14: '3.9x8.7', SOIC16: '3.9x9.9', SOIC18: '7.5x11.6', SOIC20: '7.5x12.8', SOIC24: '7.5x15.4', SOIC28: '7.5x17.9', HSOP8: '3.9x4.9',
  TSSOP8: '3x4.4', TSSOP14: '4.4x5', TSSOP16: '4.4x5', TSSOP20: '4.4x6.5', TSSOP24: '4.4x7.8', TSSOP28: '4.4x9.7', HTSSOP20: '4.4x6.5', HTSSOP28: '4.4x9.7',
  MSOP8: '3x3', MSOP10: '3x3', VSSOP8: '3x3', VSSOP10: '3x3', SSOP16: '5.3x6.2', SSOP20: '5.3x7.2', SSOP24: '5.3x8.2', SSOP28: '5.3x10.2', QSOP16: '3.9x4.9', QSOP20: '3.9x8.7', QSOP24: '3.9x8.7',
  LQFP32: '7x7', LQFP44: '10x10', LQFP48: '7x7', LQFP64: '10x10', LQFP80: '12x12', LQFP100: '14x14', LQFP144: '20x20', LQFP176: '24x24', LQFP208: '28x28',
  TQFP32: '7x7', TQFP44: '10x10', TQFP48: '7x7', TQFP64: '10x10', TQFP80: '12x12', TQFP100: '14x14', TQFP144: '20x20', PQFP44: '10x10', PQFP100: '14x20',
};
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

function sized(pkg: string): string | null {
  const m = /(?:^|[^A-Z])([A-Z]*(?:SOIC|SOP|SO|QFP|QFN|DFN|SON))-?(\d+)(W?)(?!\d)/.exec(pkg) ?? (() => { const x = /^(\d+)-?([A-Z]*(?:SOIC|SOP|SO|QFP|QFN|DFN|SON))(?![A-Z])/.exec(pkg); return x && [x[0], x[2], x[1], '']; })();
  const families = m && FAMILY[m[1]!];
  if (!families) return null;
  const pins = Number(m[2]), exposed = /-EP\b|1EP/.test(pkg) && families[0] === 'SOIC';
  const files = SIZED_FILES.filter((f) => f.pins === pins && (exposed ? ['HSOP'] : families).includes(f.family));
  if (!files.length) return null;
  const box = /(\d+(?:\.\d+)?)(?:MM)?X(\d+(?:\.\d+)?)/.exec(pkg.replace(/EP[\d.]+X[\d.]+/g, '')) ?? (() => { const l = /L(\d+(?:\.\d+)?)-W(\d+(?:\.\d+)?)/.exec(pkg); return l; })();
  const width = m[3] || /300MIL|7\.50?MM/.test(pkg) ? 7.5 : /208MIL|209MIL|5\.30?MM/.test(pkg) ? 5.3 : /150MIL|3\.90?MM/.test(pkg) ? 3.9 : 0;
  const pitch = Number(/P(\d\.\d+)/.exec(pkg)?.[1] ?? 0);
  let fit: SizedFile[];
  const usual = families.map((f) => USUAL[`${f}${pins}`]).find(Boolean);
  if (box || (!width && usual)) {
    const [a, b] = (box ? [Number(box[1]), Number(box[2])] : usual!.split('x').map(Number)).sort((x, y) => x - y) as [number, number];
    fit = files.filter((f) => near(f.size[0], a, 0.21) && near(f.size[1], b, 0.31));
  } else fit = width ? files.filter((f) => near(f.size[0], width, 0.2)) : [];
  if (pitch) fit = fit.filter((f) => near(f.pitch, pitch, 0.03));
  const order = (f: SizedFile) => families.indexOf(f.family);
  return fit.sort((x, y) => order(x) - order(y) || x.path.length - y.path.length)[0]?.path ?? null;
}

/* ---- connectors ---- */
const header = (rows: number, n: number, female: boolean) => (n < 1 || n > 40 ? null : `Connector_Pin${female ? 'Socket' : 'Header'}_2.54mm.3dshapes/Pin${female ? 'Socket' : 'Header'}_${rows}x${two(n)}_P2.54mm_Vertical`);
const JST: Record<string, { most: number; top: (n: number) => string; side: (n: number) => string }> = {
  PH: { most: 16, top: (n) => `JST_PH_B${n}B-PH-K_1x${two(n)}_P2.00mm_Vertical`, side: (n) => `JST_PH_S${n}B-PH-K_1x${two(n)}_P2.00mm_Horizontal` },
  XH: { most: 16, top: (n) => `JST_XH_B${n}B-XH-A_1x${two(n)}_P2.50mm_Vertical`, side: (n) => `JST_XH_S${n}B-XH-A_1x${two(n)}_P2.50mm_Horizontal` },
  EH: { most: 15, top: (n) => `JST_EH_B${n}B-EH-A_1x${two(n)}_P2.50mm_Vertical`, side: (n) => `JST_EH_S${n}B-EH_1x${two(n)}_P2.50mm_Horizontal` },
  GH: { most: 14, top: (n) => `JST_GH_BM${two(n)}B-GHS-TBT_1x${two(n)}-1MP_P1.25mm_Vertical`, side: (n) => `JST_GH_SM${two(n)}B-GHS-TB_1x${two(n)}-1MP_P1.25mm_Horizontal` },
};
const jst = (kind: string, n: number, side: boolean) => (JST[kind] && n >= 2 && n <= JST[kind].most ? `Connector_JST.3dshapes/${side ? JST[kind].side(n) : JST[kind].top(n)}` : null);
const screw = (n: number) => (n >= 2 && n <= 16 ? `TerminalBlock_Phoenix.3dshapes/TerminalBlock_Phoenix_MKDS-1,5-${n}-5.08_1x${two(n)}_P5.08mm_Horizontal` : null);

function connector(pkg: string, pn: string): string | null {
  const own = /^(?:B|S|BM|SM)(\d+)B-(PH|XH|EH|GH)/.exec(pn);
  if (own) return jst(own[2]!, Number(own[1]), /^S/.test(pn));
  const kind = /(?:JST|^)[-_ ]?(PH|XH|EH|GH)(?![A-Z])/.exec(pkg), pins = /(?<![\d.])(\d{1,2})[-_ ]?(?:P|PIN|PINS|WAY)(?![A-Z\d.])/.exec(pkg)?.[1] ?? /1X(\d{1,2})(?!\d)/.exec(pkg)?.[1];
  if (kind) return pins ? jst(kind[1]!, Number(pins), /SIDE|ANGLE|HORIZONTAL/.test(pkg)) : null;
  if (/SCREW|TERMINAL|KF301|MKDS/.test(`${pkg} ${pn}`)) return pins && /5\.08|5\.0|KF301/.test(`${pkg} ${pn}`) ? screw(Number(pins)) : null;
  const grid = /(?<![\d.])([12])X(\d{1,2})(?!\d|\.\d)/.exec(pkg);
  if (!grid || /ANGLE|HORIZONTAL|SMD/.test(pkg) || (/P?(\d\.\d+)(?:MM)?/.test(pkg) && !/2\.54/.test(pkg))) return null;
  return header(Number(grid[1]), Number(grid[2]), /FEMALE|SOCKET|RECEPTACLE/.test(pkg));
}

/* ---- parts known by their own number ---- */
const NUMBERS: [RegExp, string][] = [
  // The D and E versions have the same 18 x 25.5 mm outline as the original
  [/^ESP32-WROOM-32(D|E)?(?![A-Z])/, 'RF_Module.3dshapes/ESP32-WROOM-32'], [/^ESP32-WROOM-32U(E)?(?![A-Z])/, 'RF_Module.3dshapes/ESP32-WROOM-32U'],
  [/^(ESP8266[- ])?ESP-?12[EF](?![A-Z\d])/, 'RF_Module.3dshapes/ESP-12E'], [/^ESP-WROOM-02(?![A-Z\d])/, 'RF_Module.3dshapes/ESP-WROOM-02'],
  [/^WS2812B/, 'LED_SMD.3dshapes/LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm'], [/^SK6812(?!.*(MINI|SIDE|EC\d|2020|3535))/, 'LED_SMD.3dshapes/LED_SK6812_PLCC4_5.0x5.0mm_P3.2mm'],
  [/^DHT11(?!\d)/, 'Sensor.3dshapes/Aosong_DHT11_5.5x12.0_P2.54mm'], [/^SRD-\d+VDC-S[LH]-C/, 'Relay_THT.3dshapes/Relay_SPDT_SANYOU_SRD_Series_Form_C'], [/^SRD-\d+VDC-S[LH]-A/, 'Relay_THT.3dshapes/Relay_SPST_SANYOU_SRD_Series_Form_A'],
  [/^3296P/, 'Potentiometer_THT.3dshapes/Potentiometer_Bourns_3296P_Horizontal'], [/^3296W/, 'Potentiometer_THT.3dshapes/Potentiometer_Bourns_3296W_Vertical'], [/^3296X/, 'Potentiometer_THT.3dshapes/Potentiometer_Bourns_3296X_Horizontal'],
  [/^XT60-?F/, 'Connector_AMASS.3dshapes/AMASS_XT60-F_1x02_P7.2mm_Vertical'], [/^XT60-?M/, 'Connector_AMASS.3dshapes/AMASS_XT60-M_1x02_P7.2mm_Vertical'],
];

const ELEC_SMD = ['4x5.3', '4x5.4', '5x5.3', '5x5.4', '6.3x5.4', '6.3x5.8', '6.3x7.7', '8x6.5', '8x10', '8x10.5', '10x10', '10x10.5'];
const ELEC_THT: Record<string, string> = { 4: '4.0mm_P1.50', 5: '5.0mm_P2.00', 6.3: '6.3mm_P2.50', 8: '8.0mm_P3.50', 10: '10.0mm_P5.00', 12.5: '12.5mm_P5.00', 13: '13.0mm_P5.00', 16: '16.0mm_P7.50', 18: '18.0mm_P7.50' };
function electrolytic(pkg: string): string | null {
  const m = /D[=X]?(\d+(?:\.\d+)?)(?:MM)?[X*-]{1,2}[LH]?(\d+(?:\.\d+)?)/.exec(pkg);
  if (!m) return null;
  const d = Number(m[1]), l = Number(m[2]);
  if (!/SMD/.test(pkg)) return ELEC_THT[d] ? `Capacitor_THT.3dshapes/CP_Radial_D${ELEC_THT[d]}mm` : null;
  const best = ELEC_SMD.map((s) => ({ s, x: s.split('x').map(Number) })).filter(({ x }) => x[0] === d && near(x[1]!, l, 0.4)).sort((a, b) => Math.abs(a.x[1]! - l) - Math.abs(b.x[1]! - l))[0];
  return best ? `Capacitor_SMD.3dshapes/CP_Elec_${best.s}` : null;
}

const LED_SIZES: Record<string, string> = { 3: '3.0mm', 5: '5.0mm', 8: '8.0mm', 10: '10.0mm' };
function led(pkg: string): string | null {
  const mm = /^(?:LED)?[-_]?(?:THT|DIP|PLUGIN|ROUND|RADIAL)?[-_,]*[DΦF]?[=]?(3|5|8|10)(?:\.0)?MM/.exec(pkg)?.[1] ?? (/^T-?1-?3\/4/.test(pkg) ? '5' : /^T-?1$/.test(pkg) ? '3' : '');
  return LED_SIZES[mm] ? `LED_THT.3dshapes/LED_D${LED_SIZES[mm]}${mm === '5' && /RGB/.test(pkg) ? '-4_RGB' : ''}` : null;
}

/** The library file for a part, without extension, or null. */
export function kicadFile(p: { package: string; partNumber: string; category: Category }): string | null {
  const pn = p.partNumber.trim().toUpperCase();
  for (const text of [pn, p.package.trim().toUpperCase()]) { const hit = text && NUMBERS.find(([re]) => re.test(text)); if (hit) return hit[1]; }
  const full = p.package.toUpperCase().replace(/\s+/g, '');
  if (p.category === 'connector') return connector(p.package.toUpperCase(), pn);
  if (!full) return null;
  if (p.category === 'switch') return /6(\.0)?(MM)?[X*]6/.test(full) && !/6[X*]6\.\d*[1-9]/.test(full) ? (/SMD/.test(full) ? 'Button_Switch_SMD.3dshapes/SW_SPST_PTS645' : 'Button_Switch_THT.3dshapes/SW_PUSH_6mm') : null;
  // DigiKey and some makers list several names for one package: "TO-236-3, SC-59, SOT-23-3"
  for (const one of [full, ...full.split(',')]) {
    const prefixed = /^(R|C|L|LED|D|F|FUSE)[-_]?(\d{4})(?!\d)/.exec(one), bare = /^(\d{4})(?:\(\d{4}METRIC\))?(?:[-_](?:RD|R|G|B|Y|W).*)?$/.exec(one);
    const kind = prefixed ? { F: 'Fuse', FUSE: 'Fuse' }[prefixed[1]!] ?? prefixed[1]! : CHIP_FOR[p.category];
    const size = prefixed?.[2] ?? bare?.[1];
    const hit = (size && kind && chip(kind, size)) || BY_NAME.get(one.replace(/[-_]/g, '')) || BY_NAME.get(one.replace(/[(_].*$/, '').replace(/-/g, ''))
      || (p.category === 'led' && led(one)) || (p.category === 'capacitor' && electrolytic(one)) || dip(one) || sized(one);
    if (hit) return hit;
  }
  if (p.category === 'resistor' && /AXIAL|DIN0207|THT|THROUGHHOLE/.test(full)) return 'Resistor_THT.3dshapes/R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal';
  return null;
}

/** Every file the mapping can name. The offline test compares this with the list that was checked over HTTP. */
export function allKicadFiles(): string[] {
  return [...new Set([
    ...Object.entries(CHIP).flatMap(([k, c]) => c.sizes.map((s) => chip(k, s)!)), ...Object.keys(NAMED), ...DIP_NARROW.map((n) => `Package_DIP.3dshapes/DIP-${n}_W7.62mm`), ...DIP_WIDE.map((n) => `Package_DIP.3dshapes/DIP-${n}_W15.24mm`),
    ...SIZED_FILES.map((f) => f.path), ...[1, 2].flatMap((r) => range(1, 40).flatMap((n) => [header(r, n, false)!, header(r, n, true)!])),
    ...Object.entries(JST).flatMap(([k, j]) => range(2, j.most).flatMap((n) => [jst(k, n, false)!, jst(k, n, true)!])), ...range(2, 16).map((n) => screw(n)!), ...NUMBERS.map(([, f]) => f),
    ...ELEC_SMD.map((s) => `Capacitor_SMD.3dshapes/CP_Elec_${s}`), ...Object.values(ELEC_THT).map((s) => `Capacitor_THT.3dshapes/CP_Radial_D${s}mm`), ...Object.values(LED_SIZES).map((s) => `LED_THT.3dshapes/LED_D${s}`), 'LED_THT.3dshapes/LED_D5.0mm-4_RGB',
    'Button_Switch_SMD.3dshapes/SW_SPST_PTS645', 'Button_Switch_THT.3dshapes/SW_PUSH_6mm', 'Resistor_THT.3dshapes/R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal',
  ])];
}
