import { randomUUID } from 'node:crypto';
import { AppError, type Allocation, type Category, type Movement, type Part, type Project, type ProjectStatus, type Snapshot } from '../core/types.js';
import type { Runtime } from './runtime.js';

interface P { cat: Category; pn?: string; by?: string; pkg?: string; specs?: string; about?: string; at: [shelf: number, bucket: number]; low?: number; start: number }
/** `specs` is "Label: value; Label: value" */
const PARTS: Record<string, P> = {
  // Shelf 1: small electronics
  '220 ohm resistor': { cat: 'resistor', pkg: 'Axial 1/4 W', specs: 'Resistance: 220 ohm; Tolerance: 1%', at: [1, 1], low: 20, start: 100 },
  '1k resistor': { cat: 'resistor', pkg: 'Axial 1/4 W', specs: 'Resistance: 1 kohm; Tolerance: 1%', at: [1, 2], low: 20, start: 100 },
  '4.7k resistor': { cat: 'resistor', pkg: 'Axial 1/4 W', specs: 'Resistance: 4.7 kohm; Tolerance: 1%', about: 'Pull-ups for I2C', at: [1, 3], low: 20, start: 50 },
  '10k resistor': { cat: 'resistor', pkg: 'Axial 1/4 W', specs: 'Resistance: 10 kohm; Tolerance: 1%', at: [1, 4], low: 20, start: 100 },
  '10k potentiometer': { cat: 'resistor', pkg: '9 mm panel', specs: 'Resistance: 10 kohm; Taper: Linear', at: [1, 5], low: 2, start: 8 },
  '100 nF ceramic capacitor': { cat: 'capacitor', pkg: 'Radial 5 mm', specs: 'Capacitance: 100 nF; Voltage: 50 V', about: 'Decoupling, one per chip', at: [1, 6], low: 20, start: 100 },
  '10 uF electrolytic capacitor': { cat: 'capacitor', pkg: 'Radial 2 mm', specs: 'Capacitance: 10 uF; Voltage: 25 V', at: [1, 7], low: 10, start: 40 },
  '1000 uF electrolytic capacitor': { cat: 'capacitor', pkg: 'Radial 5 mm', specs: 'Capacitance: 1000 uF; Voltage: 25 V', about: 'Across the supply for servos and LED strips', at: [1, 8], low: 3, start: 10 },
  '1N4007 diode': { cat: 'diode', pn: '1N4007', pkg: 'DO-41', specs: 'Current: 1 A; Voltage: 1000 V', at: [1, 9], low: 10, start: 50 },
  '1N4148 diode': { cat: 'diode', pn: '1N4148', pkg: 'DO-35', specs: 'Current: 200 mA; Voltage: 100 V', about: 'Key matrix diodes', at: [1, 10], low: 10, start: 50 },
  '5 mm red LED': { cat: 'led', pkg: '5 mm', specs: 'Color: Red; Forward voltage: 2 V', at: [1, 11], low: 10, start: 50 },
  '5 mm green LED': { cat: 'led', pkg: '5 mm', specs: 'Color: Green; Forward voltage: 2.2 V', at: [1, 12], low: 10, start: 30 },
  '2N3904 transistor': { cat: 'transistor', pn: '2N3904', pkg: 'TO-92', specs: 'Type: NPN; Current: 200 mA', at: [1, 13], low: 5, start: 25 },
  'IRLZ44N MOSFET': { cat: 'transistor', pn: 'IRLZ44N', by: 'Infineon', pkg: 'TO-220', specs: 'Type: N-channel; Voltage: 55 V; Drive: Logic level', at: [1, 14], low: 3, start: 10 },
  // Shelf 2: chips, boards, sensors
  'ESP32 dev board': { cat: 'microcontroller', pn: 'ESP32-DevKitC', by: 'Espressif', pkg: '38-pin module', specs: 'Radio: Wi-Fi and Bluetooth; Logic: 3.3 V', at: [2, 1], low: 1, start: 5 },
  'Raspberry Pi Pico': { cat: 'microcontroller', pn: 'Pico', by: 'Raspberry Pi', pkg: '40-pin module', specs: 'Chip: RP2040; Logic: 3.3 V', at: [2, 2], low: 1, start: 4 },
  'Arduino Nano': { cat: 'microcontroller', pn: 'Nano', by: 'Arduino', pkg: '30-pin module', specs: 'Chip: ATmega328; Logic: 5 V', at: [2, 3], low: 1, start: 3 },
  'BME280 sensor board': { cat: 'sensor', pn: 'BME280', by: 'Bosch Sensortec', pkg: 'Breakout', specs: 'Measures: Temperature, humidity, pressure; Bus: I2C or SPI', at: [2, 4], low: 1, start: 3 },
  'BH1750 light sensor board': { cat: 'sensor', pn: 'BH1750FVI', by: 'ROHM', pkg: 'Breakout', specs: 'Measures: Light level; Bus: I2C', at: [2, 5], start: 2 },
  'Hall effect sensor': { cat: 'sensor', pn: 'A3144', by: 'Allegro', pkg: 'TO-92UA', specs: 'Output: Open collector; Supply: 4.5 to 24 V', about: 'Counts turns of the anemometer', at: [2, 6], low: 2, start: 10 },
  'PIR motion sensor': { cat: 'sensor', pn: 'HC-SR501', pkg: 'Module', specs: 'Supply: 5 to 20 V; Range: About 7 m', at: [2, 7], low: 1, start: 4 },
  '0.96 inch OLED display': { cat: 'display', pn: 'SSD1306', by: 'Solomon Systech', pkg: '0.96 inch module', specs: 'Pixels: 128 x 64; Bus: I2C', at: [2, 8], low: 1, start: 4 },
  'PCA9685 servo driver board': { cat: 'board', pn: 'PCA9685', by: 'NXP', pkg: 'Breakout', specs: 'Channels: 16; Bus: I2C', at: [2, 9], start: 2 },
  'NE555 timer': { cat: 'ic', pn: 'NE555P', by: 'Texas Instruments', pkg: 'DIP-8', specs: 'Supply: 4.5 to 16 V', at: [2, 10], low: 3, start: 12 },
  '74HC595 shift register': { cat: 'ic', pn: 'SN74HC595N', by: 'Texas Instruments', pkg: 'DIP-16', specs: 'Outputs: 8; Supply: 2 to 6 V', at: [2, 11], low: 3, start: 10 },
  'LoRa radio module': { cat: 'wireless', pn: 'RFM95W', by: 'HopeRF', pkg: '16 x 16 mm module', specs: 'Bus: SPI; Logic: 3.3 V', at: [2, 12], start: 2 },
  // Shelf 3: power and things that move
  'L7805 regulator': { cat: 'power', pn: 'L7805CV', by: 'STMicroelectronics', pkg: 'TO-220', specs: 'Output: 5 V; Current: 1.5 A', at: [3, 1], low: 3, start: 10 },
  'LM2596 buck converter board': { cat: 'power', pn: 'LM2596', pkg: 'Module', specs: 'Output: Adjustable; Current: 2 A', at: [3, 2], low: 2, start: 6 },
  '12 V 5 A power supply': { cat: 'power', pkg: 'Desktop brick', specs: 'Output: 12 V, 5 A; Plug: 5.5 x 2.1 mm', at: [3, 3], start: 2 },
  '18650 cell': { cat: 'battery', pkg: '18650', specs: 'Chemistry: Li-ion; Voltage: 3.7 V', about: 'Keep in the fire-safe box', at: [3, 4], low: 2, start: 8 },
  'TP4056 charger board': { cat: 'power', pn: 'TP4056', pkg: 'Module', specs: 'Charge current: 1 A; Input: USB-C', at: [3, 5], low: 2, start: 5 },
  'MG996R servo': { cat: 'motor', pn: 'MG996R', by: 'TowerPro', pkg: 'Standard servo', specs: 'Gears: Metal; Supply: 4.8 to 7.2 V', at: [3, 6], low: 1, start: 5 },
  'SG90 micro servo': { cat: 'motor', pn: 'SG90', by: 'TowerPro', pkg: 'Micro servo', specs: 'Gears: Plastic; Supply: 4.8 to 6 V', at: [3, 7], low: 2, start: 6 },
  'NEMA 17 stepper motor': { cat: 'motor', pkg: 'NEMA 17', specs: 'Step: 1.8 degrees; Shaft: 5 mm', at: [3, 8], start: 3 },
  '5 V relay module': { cat: 'relay', pkg: '1-channel module', specs: 'Coil: 5 V; Contacts: 10 A', at: [3, 9], low: 1, start: 4 },
  '12 V LED strip, warm white': { cat: 'led', pkg: '5 m reel', specs: 'Supply: 12 V; Color: 3000 K', at: [3, 10], low: 1, start: 3 },
  // Shelf 4: switches, wire, hardware
  'Mechanical key switch, brown': { cat: 'switch', by: 'Cherry', pkg: 'MX', specs: 'Feel: Tactile; Pins: 3', at: [4, 1], low: 10, start: 30 },
  'Rotary encoder with button': { cat: 'switch', pn: 'EC11', pkg: '6 mm shaft', specs: 'Detents: 20', at: [4, 2], low: 1, start: 5 },
  'Tactile push button': { cat: 'switch', pkg: '6 x 6 mm', specs: 'Height: 5 mm', at: [4, 3], low: 10, start: 50 },
  'USB-C breakout board': { cat: 'connector', pkg: 'Breakout', specs: 'Lines: Power and USB 2.0', at: [4, 4], low: 2, start: 5 },
  'JST-XH 3-pin connector set': { cat: 'connector', by: 'JST', pkg: 'XH 2.5 mm', specs: 'Pins: 3', at: [4, 5], low: 10, start: 40 },
  'Jumper wire, male to female': { cat: 'cable', pkg: '20 cm', specs: 'Pitch: 2.54 mm', at: [4, 6], low: 15, start: 80 },
  'M3 x 10 mm screw': { cat: 'fastener', pkg: 'M3 x 10', specs: 'Head: Socket cap; Material: Stainless steel', at: [4, 7], low: 30, start: 200 },
  'M3 heat-set insert': { cat: 'fastener', pkg: 'M3 x 5', specs: 'Material: Brass; For: 3D prints', at: [4, 8], low: 20, start: 100 },
  '608 ball bearing': { cat: 'mechanical', pn: '608-2RS', pkg: '8 x 22 x 7 mm', specs: 'Seals: Rubber', at: [4, 9], low: 2, start: 10 },
  '1.75 mm PETG filament, black': { cat: 'material', pkg: '1 kg spool', specs: 'Diameter: 1.75 mm', at: [4, 10], low: 1, start: 3 },
};
const PROJECTS: Record<string, { about: string; status: ProjectStatus; since: number }> = {
  'Weather station': { about: 'Solar-powered sensor mast in the back yard, reporting over LoRa.', status: 'active', since: 33 },
  'Robot arm': { about: 'Four-joint desktop arm, printed in PETG.', status: 'active', since: 24 },
  'Macro pad': { about: 'Twelve keys and a volume knob for the desk.', status: 'done', since: 38 },
  'Shop lights': { about: 'LED strips over the bench that come on when someone walks in.', status: 'planned', since: 6 },
};
const BENCH = null, DRAWER = undefined;
type Step = [daysAgo: number, kind: 'used' | 'returned' | 'consumed' | 'added' | 'counted', part: string, n: number, where: string | null | undefined, actor: 'You' | 'Claude', note?: string];
const STEPS: Step[] = [
  [37.4, 'used', 'Raspberry Pi Pico', 1, 'Macro pad', 'You'], [37.4, 'used', 'Mechanical key switch, brown', 12, 'Macro pad', 'You'], [37.3, 'used', '1N4148 diode', 12, 'Macro pad', 'You'],
  [37.2, 'used', 'Rotary encoder with button', 1, 'Macro pad', 'You'], [35.1, 'used', 'USB-C breakout board', 1, 'Macro pad', 'Claude'], [35.1, 'used', 'M3 heat-set insert', 8, 'Macro pad', 'Claude'],
  [35.0, 'used', 'M3 x 10 mm screw', 8, 'Macro pad', 'Claude'], [34.2, 'consumed', '1.75 mm PETG filament, black', 1, DRAWER, 'You', 'Two failed prints'],
  [32.3, 'used', 'ESP32 dev board', 1, 'Weather station', 'You'], [32.3, 'used', 'BME280 sensor board', 2, 'Weather station', 'You'], [32.2, 'used', '4.7k resistor', 4, 'Weather station', 'You'],
  [31.0, 'used', 'LoRa radio module', 2, 'Weather station', 'Claude'], [30.9, 'used', 'Hall effect sensor', 2, 'Weather station', 'Claude'], [30.9, 'used', '608 ball bearing', 2, 'Weather station', 'Claude'],
  [28.4, 'used', '18650 cell', 2, 'Weather station', 'You'], [28.4, 'used', 'TP4056 charger board', 1, 'Weather station', 'You'], [27.2, 'used', '100 nF ceramic capacitor', 6, 'Weather station', 'Claude'],
  [26.1, 'consumed', 'Hall effect sensor', 1, 'Weather station', 'You', 'Wired it backwards'], [26.0, 'used', 'Hall effect sensor', 1, 'Weather station', 'You'],
  [23.5, 'used', 'MG996R servo', 4, 'Robot arm', 'You'], [23.5, 'used', 'PCA9685 servo driver board', 1, 'Robot arm', 'You'], [23.4, 'used', 'SG90 micro servo', 1, 'Robot arm', 'You'],
  [22.0, 'used', 'M3 x 10 mm screw', 48, 'Robot arm', 'Claude'], [22.0, 'used', 'M3 heat-set insert', 32, 'Robot arm', 'Claude'], [21.9, 'used', '608 ball bearing', 6, 'Robot arm', 'Claude'],
  [20.2, 'used', '1000 uF electrolytic capacitor', 2, 'Robot arm', 'You'], [19.3, 'used', 'Arduino Nano', 1, 'Robot arm', 'You'], [18.1, 'returned', 'Arduino Nano', 1, 'Robot arm', 'You', 'Went with an ESP32 instead'],
  [18.1, 'used', 'ESP32 dev board', 1, 'Robot arm', 'You'], [17.6, 'consumed', 'MG996R servo', 1, 'Robot arm', 'You', 'Stripped gear'], [17.5, 'used', 'MG996R servo', 1, 'Robot arm', 'You'],
  [16.2, 'consumed', '1.75 mm PETG filament, black', 1, DRAWER, 'You', 'Arm segments'], [15.0, 'used', '0.96 inch OLED display', 1, 'Weather station', 'Claude'],
  [14.4, 'counted', 'Jumper wire, male to female', 34, DRAWER, 'You', 'Many went missing'], [13.2, 'used', 'Jumper wire, male to female', 14, 'Robot arm', 'You'], [13.1, 'used', 'Jumper wire, male to female', 8, 'Weather station', 'Claude'],
  [12.0, 'consumed', '5 mm red LED', 6, DRAWER, 'You', 'Workshop with the kids'], [12.0, 'consumed', '220 ohm resistor', 12, DRAWER, 'You', 'Workshop with the kids'], [12.0, 'consumed', '5 mm green LED', 6, DRAWER, 'You', 'Workshop with the kids'],
  [10.3, 'added', '10k resistor', 100, DRAWER, 'You', 'New pack'], [10.1, 'used', '10k resistor', 6, 'Weather station', 'Claude'], [9.2, 'used', '10k resistor', 4, 'Robot arm', 'Claude'],
  [8.4, 'used', 'NE555 timer', 1, BENCH, 'You', 'Trying a blinker'], [8.0, 'returned', 'NE555 timer', 1, BENCH, 'You'], [7.2, 'used', 'LM2596 buck converter board', 1, 'Robot arm', 'You'],
  [6.1, 'used', 'L7805 regulator', 1, 'Weather station', 'Claude'], [5.6, 'used', '12 V LED strip, warm white', 2, 'Shop lights', 'You'], [5.6, 'used', 'IRLZ44N MOSFET', 2, 'Shop lights', 'Claude'],
  [5.5, 'used', 'PIR motion sensor', 1, 'Shop lights', 'Claude'], [5.5, 'used', '12 V 5 A power supply', 1, 'Shop lights', 'Claude'], [4.3, 'consumed', 'IRLZ44N MOSFET', 1, DRAWER, 'You', 'Let the smoke out'],
  [4.1, 'consumed', 'LM2596 buck converter board', 1, DRAWER, 'You', 'Shorted'], [3.4, 'used', 'BH1750 light sensor board', 1, 'Shop lights', 'Claude'], [3.2, 'used', 'BH1750 light sensor board', 1, 'Weather station', 'You'],
  [2.9, 'added', 'SG90 micro servo', 4, DRAWER, 'You'], [2.2, 'used', '10k potentiometer', 1, BENCH, 'You'], [1.9, 'used', 'Tactile push button', 4, BENCH, 'Claude'], [1.4, 'used', 'Arduino Nano', 1, BENCH, 'You', 'Testing the arm limits'],
  [1.1, 'used', 'SG90 micro servo', 1, 'Robot arm', 'Claude'], [0.9, 'used', 'JST-XH 3-pin connector set', 6, 'Robot arm', 'You'], [0.35, 'returned', 'M3 x 10 mm screw', 6, 'Robot arm', 'Claude'],
  [0.2, 'used', '74HC595 shift register', 2, BENCH, 'You'], [0.08, 'used', 'BME280 sensor board', 1, BENCH, 'Claude', 'Checking a spare'],
];

/** Plays the steps in order, so stock, history and what is out always agree. */
export function sampleSnapshot(now = new Date()): Snapshot {
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
  const projects = new Map<string, Project>(Object.entries(PROJECTS).map(([name, p]) => [name, { id: randomUUID(), name, description: p.about, status: p.status, imageKey: null, createdAt: at(p.since), updatedAt: at(p.since) }]));
  const parts = new Map<string, Part>(), out = new Map<string, Allocation>(), movements: Movement[] = [];
  const log = (when: string, kind: Movement['kind'], part: Part, quantity: number, project: Project | null, actor: string, note = '') =>
    movements.push({ id: randomUUID(), at: when, kind, partId: part.id, partName: part.name, projectId: project?.id ?? null, projectName: project?.name ?? null, quantity, actor, note });

  let i = 0;
  for (const [name, p] of Object.entries(PARTS)) {
    const when = at(41 - i++ * 0.004);
    const part: Part = {
      id: randomUUID(), name, category: p.cat, partNumber: p.pn ?? '', manufacturer: p.by ?? '', description: p.about ?? '', package: p.pkg ?? '',
      specs: (p.specs ?? '').split('; ').filter(Boolean).map((s) => { const k = s.indexOf(': '); return { label: s.slice(0, k), value: s.slice(k + 2) }; }),
      notes: '', datasheetUrl: '', quantity: p.start, lowAt: p.low ?? 0, shelf: String(p.at[0]), bucket: String(p.at[1]), icon: null, imageKey: null, model: null, catalog: null, createdAt: when, updatedAt: when,
    };
    parts.set(name, part); log(when, 'added', part, p.start, null, 'You');
  }
  for (const [days, kind, name, n, where, actor, note] of STEPS) {
    const part = parts.get(name)!, project = where ? projects.get(where)! : null, when = at(days), k = `${part.id} ${project?.id ?? ''}`, a = out.get(k);
    const inUse = [...out.values()].filter((x) => x.partId === part.id).reduce((s, x) => s + x.quantity, 0);
    if (kind === 'used') out.set(k, { id: a?.id ?? randomUUID(), partId: part.id, projectId: project?.id ?? null, quantity: (a?.quantity ?? 0) + n, updatedAt: when });
    if (kind === 'returned' || (kind === 'consumed' && where !== DRAWER)) { if (a!.quantity === n) out.delete(k); else out.set(k, { ...a!, quantity: a!.quantity - n, updatedAt: when }); }
    if (kind === 'consumed') part.quantity -= n;
    if (kind === 'added') part.quantity += n;
    if (kind === 'counted') part.quantity = n + inUse;
    part.updatedAt = when;
    log(when, kind, part, kind === 'counted' ? part.quantity : n, project, actor, note);
  }
  return { format: 'partwall', version: 1, exportedAt: now.toISOString(), parts: [...parts.values()], projects: [...projects.values()], allocations: [...out.values()], movements };
}

export async function loadSample(rt: Runtime) {
  const s = sampleSnapshot();
  await rt.db.tx(async (t) => {
    if ((await t.listParts()).length || (await t.listProjects()).length) throw new AppError('conflict', 'Sample data can only be loaded into an empty inventory. Yours already has something in it.');
    for (const p of s.projects) await t.putProject(p);
    for (const p of s.parts) await t.putPart(p);
    for (const a of s.allocations) await t.putAllocation(a);
    for (const m of s.movements) await t.addMovement(m);
  });
  rt.service.useStore(rt.db); // tells every open page to reload
  return { parts: s.parts.length, projects: s.projects.length };
}
