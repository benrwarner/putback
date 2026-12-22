import type { InventoryService } from '../../src/core/service';
import type { Category, PartInput } from '../../src/core/types';

type Row = [name: string, category: Category, partNumber: string, maker: string, pkg: string, quantity: number, lowAt: number, shelf: string, bucket: string];
const ROWS: Row[] = [
  ['10k resistor', 'resistor', 'RC0603FR-0710KL', 'Yageo', '0603', 480, 50, '1', '1'], ['4.7k resistor', 'resistor', 'RC0603FR-074K7L', 'Yageo', '0603', 212, 50, '1', '2'],
  ['330 ohm resistor', 'resistor', 'CFR-25JB-52-330R', 'Yageo', 'Axial', 96, 20, '1', '3'], ['100nF capacitor', 'capacitor', 'CL10B104KB8NNNC', 'Samsung', '0603', 640, 100, '1', '4'],
  ['10uF capacitor', 'capacitor', 'CL21A106KAYNNNE', 'Samsung', '0805', 74, 80, '1', '5'], ['470uF electrolytic', 'capacitor', 'EEU-FR1E471', 'Panasonic', 'Radial', 18, 5, '1', '6'],
  ['10uH inductor', 'inductor', 'SRR1260-100M', 'Bourns', 'SMD', 12, 4, '1', '7'], ['1N4148 diode', 'diode', '1N4148', 'onsemi', 'DO-35', 88, 10, '1', '8'],
  ['1N5819 Schottky', 'diode', '1N5819', 'ST', 'DO-41', 31, 10, '1', '9'], ['Red 5mm LED', 'led', 'WP7113ID', 'Kingbright', '5mm', 54, 10, '1', '10'],
  ['WS2812B LED strip, 1 m', 'led', 'WS2812B', 'Worldsemi', '60 per m', 3, 1, '1', '11'],
  ['ESP32 DevKit', 'microcontroller', 'ESP32-DEVKITC-32E', 'Espressif', 'Board', 6, 2, '2', '1'], ['ESP32-C3 SuperMini', 'microcontroller', 'ESP32-C3FH4', 'Espressif', 'Board', 4, 2, '2', '2'],
  ['Raspberry Pi Pico W', 'microcontroller', 'SC0918', 'Raspberry Pi', 'Board', 3, 1, '2', '3'], ['ATtiny85', 'microcontroller', 'ATTINY85-20PU', 'Microchip', 'DIP-8', 5, 2, '2', '4'],
  ['NE555 timer', 'ic', 'NE555P', 'TI', 'DIP-8', 14, 4, '2', '5'], ['LM358 op amp', 'ic', 'LM358P', 'TI', 'DIP-8', 9, 4, '2', '6'], ['74HC595 shift register', 'ic', 'SN74HC595N', 'TI', 'DIP-16', 2, 3, '2', '7'],
  ['AMS1117 3.3 V', 'power', 'AMS1117-3.3', 'AMS', 'SOT-223', 22, 5, '2', '8'], ['LM2596 buck module', 'power', 'LM2596', '', 'Module', 5, 2, '2', '9'], ['IRLZ44N MOSFET', 'transistor', 'IRLZ44N', 'Infineon', 'TO-220', 8, 3, '2', '10'],
  ['2N2222 transistor', 'transistor', '2N2222A', 'onsemi', 'TO-92', 47, 10, '2', '11'],
  ['BME280 sensor', 'sensor', 'BME280', 'Bosch', 'Module', 3, 1, '3', '1'], ['Soil moisture sensor', 'sensor', 'SEN0193', 'DFRobot', 'Module', 4, 1, '3', '2'], ['HC-SR04 distance sensor', 'sensor', 'HC-SR04', '', 'Module', 2, 0, '3', '3'],
  ['BH1750 light sensor', 'sensor', 'BH1750FVI', 'Rohm', 'Module', 2, 1, '3', '4'], ['0.96 in OLED', 'display', 'SSD1306', '', 'I2C module', 3, 1, '3', '5'], ['2.8 in TFT', 'display', 'ILI9341', '', 'SPI module', 1, 0, '3', '6'],
  ['5 V relay module', 'relay', 'SRD-05VDC-SL-C', 'Songle', 'Module', 4, 1, '3', '7'], ['Tactile switch', 'switch', 'B3F-1000', 'Omron', '6x6 mm', 63, 10, '3', '8'], ['Rotary encoder', 'switch', 'EC11E', 'Alps', 'EC11', 2, 1, '3', '9'],
  ['NEMA 17 stepper', 'motor', '17HS4401', '', '42 mm', 4, 1, '4', '1'], ['SG90 servo', 'motor', 'SG90', 'TowerPro', 'Micro', 5, 2, '4', '2'], ['5 V water pump', 'motor', 'JT-DC3W', '', '', 1, 1, '4', '3'],
  ['18650 cell', 'battery', 'INR18650-30Q', 'Samsung', '18650', 8, 2, '4', '4'], ['DuPont jumper, 20 cm', 'cable', '', '', 'F to F', 120, 20, '4', '5'], ['JST-XH 4 pin', 'connector', 'B4B-XH-A', 'JST', '2.5 mm', 26, 5, '4', '6'],
  ['USB-C breakout', 'connector', 'TYPE-C-31-M-12', 'Korean Hroparts', 'Board', 6, 2, '4', '7'], ['Perfboard 5x7', 'board', '', '', '50x70 mm', 9, 2, '4', '8'],
  ['M3 x 8 screw', 'fastener', 'DIN 912', '', 'M3x8', 340, 50, '5', '1'], ['M3 nut', 'fastener', 'DIN 934', '', 'M3', 295, 50, '5', '2'], ['M3 heat-set insert', 'fastener', '', 'Ruthex', 'M3x5.7', 41, 20, '5', '3'],
  ['608 bearing', 'mechanical', '608ZZ', '', '8x22x7', 12, 2, '5', '4'], ['GT2 belt, 6 mm', 'mechanical', 'GT2-6', 'Gates', '2 m', 2, 0, '5', '5'], ['Solder, 0.8 mm', 'material', '', 'Kester', '100 g', 1, 1, '5', '6'],
];
const LONG = ' with an extraordinarily long supplier title, low profile, right angle, RoHS compliant, 1206 replacement for discontinued SKU-99381-XXL';

export async function seed(s: InventoryService, count: number, long = false) {
  const you = { actor: 'You' }, claude = { actor: 'Claude' };
  const parts = [];
  for (let i = 0; i < count; i++) {
    const r = ROWS[i % ROWS.length]!, extra = i >= ROWS.length;
    const [name, category, partNumber, manufacturer, pkg, quantity, lowAt, shelf, bucket] = r;
    const input: PartInput = {
      name: long && i % 3 === 0 ? (name + LONG).slice(0, 120) : extra ? `${name}, lot ${Math.floor(i / ROWS.length) + 1}` : name,
      category, partNumber, manufacturer, package: pkg, quantity: long && i % 5 === 0 ? quantity * 9871 : quantity, lowAt,
      shelf: long && i % 7 === 0 ? 'Garage cabinet by the back door' : extra ? String(5 + Math.ceil((i - 44) / 14)) : shelf, bucket: long && i % 4 === 0 ? 'Left-hand bin A-14' : extra ? String(((i - 45) % 14) + 1) : bucket,
      ...(i === 0 && { description: 'Thick film chip resistor, 1%, 0.1 W', datasheetUrl: 'https://example.com/rc0603.pdf', specs: [{ label: 'Resistance', value: '10 kΩ' }, { label: 'Tolerance', value: '1%' }, { label: 'Power', value: '0.1 W' }] }),
    };
    parts.push(await s.createPart(input, you));
  }
  if (count < 10) return;
  const p = (name: string) => parts[ROWS.findIndex((r) => r[0] === name)]!;
  const mk = (name: string, status: 'active' | 'planned' | 'done', description = '') => s.createProject({ name, status, description });
  const weather = await mk('Weather station', 'active', 'Outdoor box on the balcony, reports every five minutes');
  const green = await mk(long ? 'Automatic greenhouse with pump, fan, grow light and humidity control, mark 2' : 'Greenhouse', 'active');
  const mount = await mk('Telescope mount', 'active'), radio = await mk('Desk clock', 'planned');
  await mk('Door sensor', 'done');
  const use = (n: string, quantity: number, project: { id: string } | null, who = you) => s.usePart(p(n).id, { quantity, projectId: project?.id ?? null }, who);
  await use('ESP32 DevKit', 1, weather); await use('BME280 sensor', 1, weather); await use('10k resistor', 4, weather, claude); await use('100nF capacitor', 6, weather); await use('18650 cell', 2, weather); await use('JST-XH 4 pin', 3, weather);
  await use('ESP32 DevKit', 1, green); await use('5 V water pump', 1, green); await use('Soil moisture sensor', 3, green, claude); await use('5 V relay module', 2, green); await use('IRLZ44N MOSFET', 2, green); await use('DuPont jumper, 20 cm', 24, green); await use('BH1750 light sensor', 1, green); await use('330 ohm resistor', 3, green); await use('1N5819 Schottky', 2, green);
  await use('NEMA 17 stepper', 2, mount); await use('GT2 belt, 6 mm', 1, mount); await use('608 bearing', 4, mount); await use('M3 x 8 screw', 32, mount); await use('M3 nut', 32, mount); await use('ESP32-C3 SuperMini', 1, mount);
  await use('0.96 in OLED', 1, radio);
  await use('Tactile switch', 6, null); await use('SG90 servo', 1, null); await use('ESP32 DevKit', 3, null); await use('Red 5mm LED', 10, null, claude);
}
