import type { Part } from './Drawer';

/** The same kind of sample shelf the app starts with. */
export const ESP: Part = { name: 'ESP32 dev board', icon: 'microcontroller', n: 3, of: 5, bucket: '1' };
export const WALL: Part[] = ([
  ['220 ohm resistor', 'resistor', 88, 100], ['1k resistor', 'resistor', 100, 100], ['10k potentiometer', 'potentiometer', 7, 8], ['100 nF capacitor', 'capacitor-ceramic', 94, 100],
  ['1N4007 diode', 'diode', 50, 50], ['5 mm red LED', 'led', 44, 50], ['2N3904 transistor', 'transistor-to92', 25, 28], ['IRLZ44N MOSFET', 'transistor', 7, 10], ['Rotary encoder', 'rotary-encoder', 4, 5], ['470 uF capacitor', 'capacitor', 18, 20],
  ['Coin cell', 'coin-cell', 9, 10], ['NE555 timer', 'ic', 12, 12], ['Motion sensor', 'sensor-motion', 3, 4], ['OLED display', 'oled', 3, 4],
  ['BME280 sensor', 'sensor', 0, 3], ['Distance sensor', 'sensor-distance', 2, 3], ['5 V relay', 'relay', 4, 5], ['NEMA 17 stepper', 'stepper', 3, 6], ['Buzzer', 'buzzer', 11, 12],
  ['SG90 servo', 'servo', 8, 10], ['18650 cell', 'battery-18650', 6, 8], ['Buck converter', 'converter', 4, 5], ['LED strip', 'led-strip', 1, 3, true], ['Tactile button', 'push-button', 46, 50], ['Toggle switch', 'switch', 18, 24], ['USB-C cable', 'usb-cable', 5, 6], ['Terminal block', 'terminal-block', 23, 24], ['Potted magnet', 'magnet', 16, 16], ['Water pump', 'pump', 1, 1],
  ['Jumper wire', 'jumper-wires', 12, 60, true], ['M3 nut', 'nut', 263, 280], ['M3 screw', 'fastener', 150, 200], ['Heat-set insert', 'threaded-insert', 60, 100], ['608 bearing', 'bearing', 2, 10, true], ['PETG filament', 'material', 1, 2, true], ['Solder', 'solder', 1, 1], ['Timing belt', 'belt', 2, 3], ['Fuse', 'fuse', 14, 20], ['Speaker', 'audio', 3, 4],
] as [string, string, number, number, boolean?][]).map(([name, icon, n, of, low], i) => ({ name, icon, n, of, low, bucket: String((i % 12) + 1) }));
