import type { Category, Spec } from '../core/types.js';

/** "10kOhms" -> "10 kΩ", "-55℃~+155℃" -> "-55 to 155 °C", "10Ω@5V" -> "10 Ω at 5 V" */
export function tidy(v: string): string {
  let s = v.trim().replace(/℃/g, '°C').replace(/\s*Ohms?\b/gi, 'Ω').replace(/[μu](?=(F|H|A|V|W|s|m)(?![A-Za-z]))/g, 'µ').replace(/K(?=Ω)/g, 'k');
  s = s.replace(/([+-]?[\d.]+)\s*(°C|[pnµmkMG]?[A-ZΩ][a-z]?)\s*~\s*\+?([+-]?[\d.]+)\s*\2(?![A-Za-z])/g, '$1 to $3 $2').replace(/\s*~\s*\+?/g, ' to ').replace(/\s*@\s*/g, ' at ');
  return s.replace(/(?<![A-Za-z\d.])(\d+(?:\.\d+)?)\s*((?:[pnµmkMG]?(?:Ω|F|H|A|V|W|Hz|cd|lm|C|m|s))|°C|[kKMG]B|[mM]?Ah|bit|bits|dBm|ppm)(?![A-Za-z])/g, '$1 $2').replace(/\s+/g, ' ');
}

/** Supplier field names, in the order they matter to someone looking in a drawer. */
const LABELS: [RegExp, string][] = [
  [/^resistance/, 'Resistance'], [/^capacitance$/, 'Capacitance'], [/^inductance/, 'Inductance'], [/^impedance/, 'Impedance'],
  [/^frequency$|^center frequency/, 'Frequency'], [/^(illumination )?colou?r$/, 'Color'], [/^transistor type|^fet type|^polarity|^type$/, 'Type'],
  [/drain.*(source).*voltage|\bvdss?\b|vceo|collector.*emitter.*(voltage|breakdown)|voltage.*(rated|rating)|^rated voltage|reverse.*(voltage|vr\b)|voltage.*reverse|zener voltage|voltage.*zener|^voltage-supply\(max\)$/, 'Voltage'],
  [/continuous drain|collector.*\bic\b|^current.*(rated|rating|collector|average|output)|^rated current|rectified current|^output current/, 'Current'],
  [/supply voltage|voltage.*supply|operating voltage|voltage.*operating/, 'Supply'], [/^output voltage|voltage.*output/, 'Output'],
  [/^tolerance/, 'Tolerance'], [/^power ?\(watts\)|^power$|power dissipation|^pd\b|^power.*max/, 'Power'],
  [/rds ?\(?on|on.resistance/, 'On resistance'], [/forward voltage|voltage.*forward/, 'Forward voltage'], [/dominant/, 'Wavelength'],
  [/core processor|^cpu core/, 'Core'], [/^speed$|cpu maximum speed|clock (speed|frequency)/, 'Clock'], [/program (memory size|storage size)|flash size/, 'Flash'], [/ram size|sram/, 'RAM'],
  [/^interface/, 'Interface'], [/number of (positions|pins|contacts)|^positions$/, 'Pins'], [/^pitch/, 'Pitch'], [/temperature coefficient/, 'Temperature coefficient'],
  [/operating temperature/, 'Temperature'],
];
const DULL = /rohs|lead.?free|packag|supplier|series|status|mounting|feature|height|size|dimension|qualification|grade|lens|lamp holder|moisture|eccn|htsus|reach|failure rate|termination|unit weight|standard pack/i;

export function specsFromFields(fields: { label: string; value: string }[], category: Category): Spec[] {
  const good = fields.filter((f) => f.label && f.value && !/^[-\s]*$/.test(f.value));
  const known: Spec[] = [], used = new Set<unknown>();
  for (const [re, name] of LABELS) {
    const hit = good.find((f) => !used.has(f) && re.test(f.label.toLowerCase().trim()));
    if (!hit) continue;
    used.add(hit);
    known.push({ label: name === 'Temperature coefficient' && category === 'capacitor' ? 'Dielectric' : name, value: tidy(hit.value).slice(0, 120) });
  }
  const rest = good.filter((f) => !used.has(f) && !DULL.test(f.label)).map((f) => ({ label: f.label.trim().slice(0, 40), value: tidy(f.value).slice(0, 120) }));
  const temp = known.filter((s) => s.label === 'Temperature'), main = known.filter((s) => s.label !== 'Temperature');
  // Unknown fields only fill up short lists, so a comparator does not get a wall of numbers
  return [...main, ...rest.slice(0, Math.max(0, 5 - main.length)), ...temp].slice(0, 8);
}

const number = (v: string) => { const m = /([\d.]+)\s*([pnµmkMG]?)/.exec(v); return m ? Number(m[1]) * ({ p: 1e-12, n: 1e-9, µ: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9 }[m[2]!] ?? 1) : 0; };

/**
 * For suppliers that only send a sentence. Those sentences list values without saying what each one is,
 * so a value is only labelled when there is a single thing it can be.
 */
export function specsFromText(text: string, category: Category): Spec[] {
  const t = ` ${text.replace(/℃/g, '°C').replace(/\s*Ohms?\b/gi, 'Ω')} `;
  const out: Spec[] = [];
  const add = (label: string, v: string | undefined) => { if (v && !out.some((s) => s.label === label)) out.push({ label, value: tidy(v) }); };
  const first = (re: RegExp) => re.exec(t)?.[1];
  // Plain values only: not "at" conditions, not either end of a range
  const plain = (unit: string) => [...new Set([...t.matchAll(new RegExp(`(?<![\\w.@~±+-])(\\d+(?:\\.\\d+)?\\s*[pnuµμmk]?${unit})(?![\\w~@])`, 'g'))].map((m) => m[1]!))];
  const only = (label: string, list: string[]) => { if (list.length === 1) add(label, list[0]); };

  if (category === 'resistor') add('Resistance', first(/(?<![\w.@])(\d+(?:\.\d+)?\s*[mkKMG]?Ω)/));
  if (category === 'capacitor') { add('Capacitance', first(/(?<![\w.])(\d+(?:\.\d+)?\s*[pnuµμm]F)/)); add('Dielectric', first(/\b(X[5-8][RSTUV]|C0G|NP0|Y5V|Z5U)\b/)); }
  if (category === 'inductor') { add('Inductance', first(/(?<![\w.])(\d+(?:\.\d+)?\s*[nuµμm]H)(?![a-z])/)); if (!out.length) add('Impedance', first(/(?<![\w.])(\d+(?:\.\d+)?\s*k?Ω)/)); }
  if (category === 'led') add('Color', first(/\b(red|green|blue|white|warm white|cool white|yellow|amber|orange|purple|pink|infrared|emerald|rgb)\b/i)?.replace(/^./, (c) => c.toUpperCase()));
  if (category === 'transistor') add('Type', first(/\b([NP]-?Channel|NPN|PNP)\b/i));
  if (category === 'other') add('Frequency', first(/(?<![\w.])(\d+(?:\.\d+)?\s*[kM]Hz)/));
  if (category === 'microcontroller') { add('Clock', first(/(?<![\w.])(\d+(?:\.\d+)?\s*MHz)/)); only('Flash', plain('[KM]?B')); }

  if (['resistor', 'capacitor', 'inductor', 'led'].includes(category)) { only('Voltage', plain('V')); only('Current', plain('A')); }
  // Small voltages on these are thresholds or forward drops, not the rating
  if (category === 'transistor') { only('Voltage', plain('V').filter((v) => number(v) > 5)); only('Current', plain('A')); }
  if (category === 'diode') { only('Voltage', plain('V').filter((v) => number(v) > 1.5)); only('Current', plain('A').filter((v) => number(v) >= 0.05)); }
  if (['resistor', 'transistor', 'diode'].includes(category)) only('Power', plain('W'));
  if (['ic', 'microcontroller', 'power', 'sensor', 'wireless', 'audio', 'display', 'relay', 'motor'].includes(category)) {
    const ranges = [...t.matchAll(/(?<![\w.~-])(\d+(?:\.\d+)?V~\d+(?:\.\d+)?V)/g)].map((m) => m[1]!);
    only('Supply', [...new Set(ranges)]);
  }
  if (['resistor', 'capacitor', 'inductor', 'other'].includes(category)) add('Tolerance', first(/(±\s*[\d.]+\s*%)/) ?? first(/(?<![\w.±])([\d.]+\s*%)/));
  add('Temperature', first(/(-\d+\s*°C\s*~\s*\+?\d+\s*°C)/));
  return out.slice(0, 8);
}

/** Pick the package out of a sentence, for suppliers that have no field for it. */
export function findPackage(text: string): string {
  const m = /\b((?:HT?S?|T|M|V|Q|L|P|W|U|X|C)*(?:SOIC|SOP|SSOP|QFP|QFN|DFN|DIP|SON|BGA|LGA|PLCC)-?\d+[A-Z]?|\d+-?(?:SOIC|TSSOP|SSOP|SOP|MSOP|LQFP|TQFP|QFN|VQFN|WQFN|DFN|PDIP|DIP)|T?SOT-?\d+(?:-\d+)?[A-Z]*|TO-?\d+[A-Z]*(?:-\d+)?|SOD-?\d+[A-Z]*|SC-?\d+(?:-\d+)?|DO-?\d+[A-Z]*|SM[ABC])\b/i.exec(text) ?? /(?<![\d.])(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)(?![\d.])/.exec(text);
  return m ? m[1]!.toUpperCase() : '';
}
