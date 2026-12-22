import type { Category } from '../../../src/core/types.js';
import { GLYPHS } from './glyphs.js';

const CATEGORY_OF = new Map(GLYPHS.map((g) => [g.id, g.category]));
const CHIP_SIZE = /\b(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)\b|\bsm[dt]\b/;

/** [icon, words, true if the word is telling enough to win over the category] */
const RULES: [string, RegExp, boolean?][] = [
  ['potentiometer', /potentiom|\bpots?\b|trimpot|trimmer/, true],
  ['resistor-smd', CHIP_SIZE],
  ['capacitor', /electrolytic|radial/],
  ['capacitor-smd', CHIP_SIZE],
  ['capacitor-ceramic', /ceramic|disc|mlcc|\bfilm\b/],
  ['led-strip', /strip|neopixel|ws28\d\d|sk6812|\btape\b/],
  ['transistor-to92', /\bto-?92/, true],
  ['transistor-sot23', /\bsot-?\d+|\bsc-?70/, true],
  ['transistor', /\bto-?(220|247|252|263)/, true],
  ['crystal', /crystal|oscillator|resonator|\bhc-?49/, true],
  ['ic-smd', /\b\w?(soic|sop|ssop|tssop|msop|qfn|dfn|qfp|lqfp|tqfp|bga|so)-?\d*\b|\bsm[dt]\b/],
  ['single-board-computer', /raspberry|\brpi\b|\bpi ?(zero|[2-5])\b|jetson|orange ?pi|banana ?pi|beaglebone|single.board/, true],
  ['sensor-distance', /distance|ultrasonic|hc-?sr04|\btof\b|vl53|lidar|range ?finder/],
  ['sensor-temperature', /temp|humid|\bdht ?\d|\baht\d|\bsht\d|thermo/],
  ['sensor-motion', /motion|\bpir\b|hc-?sr50|presence/],
  ['sensor-moisture', /moisture|soil/],
  ['sensor-light', /\bldr\b|photo|light|\blux\b/],
  ['camera', /camera|\bcam\b|ov\d{4}/, true],
  ['oled', /oled|ssd1306|sh1106|e-?paper|e-?ink/, true],
  ['seven-segment', /(7|seven).?seg|tm1637/, true],
  ['stepper', /stepper|\bnema\b|28byj/, true],
  ['servo', /servo|\bsg-?90|\bmg-?99/, true],
  ['fan', /\bfans?\b|blower/, true],
  ['pump', /\bpumps?\b/, true],
  ['fuse', /\bfuses?\b|polyfuse|\bptc\b/, true],
  ['heatsink', /heat ?sink/, true],
  ['converter', /buck|boost|step.?(up|down)|dc.?dc|converter|lm2596|mp1584|charger|tp4056/],
  ['coin-cell', /coin|button cell|\b[cl]r ?\d{4}\b|\blr44\b/, true],
  ['battery-18650', /18650|21700|li-?ion/, true],
  ['battery-lipo', /li-?po|pouch/, true],
  ['header', /header|pin ?strip|dupont/, true],
  ['terminal-block', /terminal|screw block/, true],
  ['dc-jack', /barrel|dc ?jack|power jack|\bjack\b/],
  ['usb-cable', /\busb\b|lightning/],
  ['jumper-wires', /jumper|dupont/],
  ['push-button', /button|tactile|tact\b|momentary/],
  ['rotary-encoder', /encoder/, true],
  ['buzzer', /buzzer|piezo|beeper/, true],
  ['microphone', /\bmic(s|rophones?)?\b|electret|inmp441|max9814/, true],
  ['antenna', /antenna|aerial/, true],
  ['breadboard', /breadboard|protoboard/, true],
  ['microcontroller', /esp32|esp8266|arduino|nodemcu|\bpico\b|teensy|stm32|feather|d1 mini/],
  ['threaded-insert', /insert|heat.?set/, true],
  ['standoff', /stand-?off|spacer/, true],
  ['washer', /washer/, true],
  ['nut', /\bnuts?\b|nyloc/, true],
  ['fastener', /\bscrews?\b|\bbolts?\b/],
  ['bearing', /bearing|\b6\d\dzz|\b608\b|\blm\d+uu/, true],
  ['belt', /\bbelt\b|pulley|\bgt2\b/, true],
  ['spring', /\bsprings?\b/, true],
  ['magnet', /magnet(?!o|ic)|neodymium/, true],
  ['mechanical', /\bgears?\b/, true],
  ['soldering-iron', /solder(ing)? (iron|station)|\bts100\b|pinecil/, true],
  ['multimeter', /multi-?meter/, true],
  ['tool', /screw ?driver/, true],
  ['solder', /\bsolder\b/],
  ['material', /filament|\bpla\b|petg|\babs\b/],
];
/** "Stepper driver" is not a stepper. */
const ABOUT_SOMETHING = /driver(?! bit)|controller|shield|holder|mount|module|adapter|\bkit\b|\bfor\b/;

export function guessIcon(category: Category, name = '', pkg = ''): string {
  const text = `${name} ${pkg}`.toLowerCase();
  if (!text.trim()) return category;
  const hits = RULES.filter(([, words]) => words.test(text));
  const own = hits.find(([id]) => CATEGORY_OF.get(id) === category);
  if (own) return own[0];
  if (category === 'other') return hits[0]?.[0] ?? category;
  if (ABOUT_SOMETHING.test(text)) return category;
  return hits.find(([, , strong]) => strong)?.[0] ?? category;
}
