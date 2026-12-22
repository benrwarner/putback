import { CATEGORIES, type Category } from '../core/types.js';

/** First match wins, so the narrow words come before the broad ones ("relay board" is a relay). */
const HINTS: [Category, RegExp][] = [
  ['resistor', /resistor|potentiometer|trimpot|thermistor|\d\s*(k|m)?\s*(ohms?\b|Ω|Ω)/i],
  ['capacitor', /capacitor|\bcaps?\b|\d\s*(p|n|u|µ|μ)f\b/i],
  ['inductor', /inductor|\bcoil\b|ferrite|\d\s*(n|u|µ|μ)h\b/i],
  ['microcontroller', /microcontroller|\bmcu\b|esp32|esp8266|arduino|\bpico\b|stm32|atmega|attiny|rp2040|rp2350|teensy/i],
  ['display', /display|\be-?ink\b|oled|\blcd\b|\btft\b|segment/i],
  ['relay', /relay/i],
  ['sensor', /sensor|accelerometer|gyro|\bimu\b|thermocouple|photoresistor|\bldr\b/i],
  ['led', /\bleds?\b|neopixel|ws2812|sk6812/i],
  ['transistor', /transistor|mosfet|\bbjt\b|\bigbt\b/i],
  ['diode', /diode|rectifier|zener|schottky/i],
  ['battery', /batter(y|ies)|\b18650\b|lipo\b/i],
  ['power', /power suppl|\bpsu\b|buck|boost|regulator|\bldo\b|converter|charger|adapter/i],
  ['cable', /cable|\bwires?\b|jumper|ribbon/i],
  ['connector', /connector|header|socket|terminal|\bjst\b|\busb\b|\bplug\b|\bjack\b|crimp/i],
  ['switch', /switch|button|encoder|keypad/i],
  ['motor', /motor|servo|stepper|\bpump\b|\bfan\b|solenoid/i],
  ['audio', /speaker|buzzer|microphone|audio|amplifier/i],
  ['wireless', /antenna|\brf\b|lora|zigbee|bluetooth|wi-?fi|nrf24|\brfid\b|\bnfc\b/i],
  ['fastener', /screw|\bbolts?\b|\bnuts?\b|washer|standoff|rivet|threaded insert|\bm\d(\.\d)?\s*x\s*\d/i],
  ['mechanical', /bearing|gear|pulley|\bbelt\b|bracket|spring|\brod\b|shaft|enclosure/i],
  ['tool', /\btools?\b|plier|screwdriver|soldering iron|multimeter|drill/i],
  ['material', /filament|solder|\btape\b|\bglue\b|epoxy|heat ?shrink|sheet|\bpla\b|petg/i],
  ['ic', /\bics?\b|integrated circuit|op-?amp|logic gate|shift register|\bchips?\b|\b74h?c/i],
  ['board', /\bboards?\b|raspberry pi|\bpcb\b|breakout|module|shield|breadboard/i],
];

/** Tries each text in turn, exact category names first. */
export function guessCategory(...texts: (string | undefined)[]): Category | undefined {
  for (const t of texts) {
    const word = t?.trim().toLowerCase();
    if (!word) continue;
    const exact = CATEGORIES.find((c) => c === word || `${c}s` === word || (word.endsWith('ies') && `${word.slice(0, -3)}y` === c) || `${c}es` === word);
    if (exact) return exact;
    const hint = HINTS.find(([, re]) => re.test(word));
    if (hint) return hint[0];
  }
  return undefined;
}

const SHELF = /^(shelf|shelves|shelve)\s*[#:.-]?\s*(\S.*)$/i;
const BUCKET = /^(bucket|bin|drawer)\s*[#:.-]?\s*(\S.*)$/i;
const FIELD = 80;

/**
 * Other apps nest places as deep as you like; Partwall has a shelf and a bucket. The innermost place becomes the bucket
 * and everything around it the shelf: Garage / Shelf 2 / Bin 14 is shelf "Garage / Shelf 2", bucket "14".
 */
export function shelfAndBucket(path: string[]): { shelf?: string; bucket?: string } {
  const steps = path.map((p) => p.trim()).filter(Boolean);
  const inner = steps.at(-1);
  if (!inner) return {};
  const bucket = BUCKET.exec(inner)?.[2];
  const outer = bucket || (steps.length > 1 && !SHELF.test(inner)) ? steps.slice(0, -1) : steps;
  while (outer.length > 1 && outer.join(' / ').length > FIELD) outer.shift();
  const shelf = outer.length === 1 ? SHELF.exec(outer[0]!)?.[2] ?? outer[0]! : outer.join(' / ');
  return { ...(shelf && { shelf: shelf.slice(0, FIELD) }), ...(outer.length < steps.length && { bucket: (bucket ?? inner).slice(0, FIELD) }) };
}
