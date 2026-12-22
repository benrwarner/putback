import {
  BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshPhongMaterial, Path, Shape, SphereGeometry, TorusGeometry, Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Category } from '../../../src/core/types.js';

const BLACK = 0x2c3135, METAL = 0xc3c8ca, GOLD = 0xd9b45a, PCB = 0x1f6b52, WHITE = 0xe9ebe8, COPPER = 0xb87a4b, BLUE = 0x2f5f9e, STEEL = 0x9aa3a8;
const PLASTIC = 25, SHINY = 90;
type Axis = 'x' | 'y' | 'z';

/** Millimetres, y up, resting on y = 0. Pieces of one colour become one draw call. */
class Kit {
  private pieces = new Map<string, { color: number; shine: number; opacity: number; list: BufferGeometry[] }>();

  add(geometry: BufferGeometry, color: number, x = 0, y = 0, z = 0, shine = color === METAL || color === GOLD || color === STEEL ? SHINY : PLASTIC, opacity = 1) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute('uv');
    g.translate(x, y, z);
    const key = `${color}/${shine}/${opacity}`;
    const piece = this.pieces.get(key) ?? { color, shine, opacity, list: [] };
    piece.list.push(g);
    this.pieces.set(key, piece);
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0) { this.add(new BoxGeometry(w, h, d), color, x, y + h / 2, z); }
  /** y is the bottom for upright cylinders and the centre line for lying ones. */
  cyl(q: number, h: number, color: number, x = 0, y = 0, z = 0, axis: Axis = 'y', q2 = q, sides = 40) {
    const g = new CylinderGeometry(q2, q, h, sides);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    this.add(g, color, x, axis === 'y' ? y + h / 2 : y, z);
  }
  /** Moulded body: widest in the middle, like a real chip package. */
  mould(w: number, h: number, d: number, color: number, y = 0, x = 0, z = 0, inset = Math.min(w, d, h * 4) * 0.05) {
    for (const top of [true, false]) {
      const g = new BoxGeometry(w, h / 2, d), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) > 0 !== top) continue;
        p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * inset);
        p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * inset);
      }
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      this.add(flat, color, x, y + h * (top ? 0.75 : 0.25), z);
    }
  }
  slab(shape: Shape, depth: number, color: number, y = 0, bevel = 0) {
    const g = new ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 20 });
    g.rotateX(-Math.PI / 2);
    this.add(g, color, 0, y + bevel, 0);
  }
  lathe(points: [number, number][], color: number, x = 0, y = 0, z = 0, sides = 40, shine?: number, opacity?: number) {
    this.add(new LatheGeometry(points.map(([a, b]) => new Vector2(a, b)), sides), color, x, y, z, shine, opacity);
  }
  done() {
    const group = new Group();
    for (const { color, shine, opacity, list } of this.pieces.values()) {
      const material = new MeshPhongMaterial({ color, shininess: shine, specular: shine === SHINY ? 0x666666 : 0x1c1c1c, transparent: opacity < 1, opacity });
      group.add(new Mesh(mergeGeometries(list)!, material));
      list.forEach((g) => g.dispose());
    }
    return group;
  }
}

const num = (text: string, pattern: RegExp) => { const m = pattern.exec(text); return m ? Number(m[1]) : undefined; };
const pins = (count: number | undefined, fallback: number, max = 256) => Math.min(max, Math.max(2, count || fallback));
const spread = (count: number, pitch: number) => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch);

/** Imperial code: length, width, height in mm. */
const CHIPS: Record<string, [number, number, number]> = {
  '01005': [0.4, 0.2, 0.13], '0201': [0.6, 0.3, 0.25], '0402': [1, 0.5, 0.35], '0603': [1.6, 0.8, 0.45], '0805': [2, 1.25, 0.55], '1206': [3.2, 1.6, 0.6],
  '1210': [3.2, 2.5, 0.7], '1812': [4.5, 3.2, 0.9], '2010': [5, 2.5, 0.6], '2512': [6.3, 3.2, 0.6],
};
function chip(k: Kit, size: string, category: Category) {
  const [l, w, thin] = CHIPS[size]!;
  const h = category === 'capacitor' || category === 'inductor' ? w * 0.85 : thin;
  const cap = l * 0.2;
  if (category === 'led') {
    k.box(l, h * 0.45, w, WHITE);
    k.mould(l * 0.62, h * 0.8, w * 0.92, 0xf2dc7c, h * 0.45, 0, 0, l * 0.03);
    for (const s of [-1, 1]) k.box(cap * 0.8, h * 0.47, w * 1.02, GOLD, s * (l / 2 - cap * 0.38));
    return;
  }
  k.box(l - cap * 2, h, w * 0.98, category === 'capacitor' ? 0xb99a72 : category === 'resistor' ? WHITE : BLACK);
  if (category === 'resistor') k.box(l - cap * 2, h * 0.06, w * 0.9, BLACK, 0, h);
  for (const s of [-1, 1]) k.add(new BoxGeometry(cap, h * 1.06, w), METAL, s * (l / 2 - cap / 2), h * 0.53);
}

/** Gull-wing leads down both long sides, at z positions. */
function gull(k: Kit, zs: number[], half: number, span: number, h: number, width: number, turned = false) {
  const t = h * 0.13, foot = (span - half) * 0.45;
  for (const s of [-1, 1]) for (const z of zs) {
    const put = (len: number, tall: number, out: number, y: number) =>
      turned ? k.box(width, tall, len, METAL, z, y, s * out) : k.box(len, tall, width, METAL, s * out, y, z);
    const knee = span - foot;
    put(knee - half + t, t, (knee + half) / 2, h * 0.5);
    put(t, h * 0.5 + t, knee, 0);
    put(foot, t, span - foot / 2, 0);
  }
}
function dual(k: Kit, count: number, pitch: number, bodyW: number, span: number, h: number, bodyL?: number) {
  const side = Math.ceil(count / 2), length = bodyL ?? side * pitch + pitch * 0.25;
  k.mould(bodyW, h * 0.92, length, BLACK, h * 0.08);
  gull(k, spread(side, pitch), bodyW / 2 - 0.05, span / 2, h, pitch * 0.35);
  k.cyl(Math.min(0.4, pitch * 0.35), 0.02, 0x8b9296, -bodyW / 2 + bodyW * 0.18, h, -length / 2 + bodyW * 0.18);
}
function quad(k: Kit, count: number, pitch: number, size: number | undefined, leads: boolean) {
  const side = Math.max(1, Math.round(count / 4));
  const w = size ?? side * pitch + (leads ? 1.6 : 1), h = leads ? 1.5 : 0.85, zs = spread(side, pitch);
  k.mould(w, h * 0.92, w, BLACK, h * 0.08, 0, 0, leads ? undefined : 0.01);
  if (leads) { gull(k, zs, w / 2 - 0.05, w / 2 + 1, h, pitch * 0.42); gull(k, zs, w / 2 - 0.05, w / 2 + 1, h, pitch * 0.42, true); } else {
    for (const s of [-1, 1]) for (const z of zs) {
      k.box(0.4, 0.22, pitch * 0.45, METAL, s * (w / 2 - 0.18), 0, z);
      k.box(pitch * 0.45, 0.22, 0.4, METAL, z, 0, s * (w / 2 - 0.18));
    }
    k.box(w * 0.55, 0.1, w * 0.55, METAL);
  }
  k.cyl(w * 0.05, 0.02, 0x8b9296, -w * 0.36, h, -w * 0.36);
}
function dip(k: Kit, count: number, wide: boolean) {
  const side = Math.ceil(count / 2), row = (wide ? 15.24 : 7.62) / 2, w = wide ? 13.7 : 6.35, l = side * 2.54 - 0.4;
  k.mould(w, 3.3, l, BLACK, 3.7);
  k.cyl(1, 0.03, 0x15191b, 0, 7, -l / 2 + 1.1);
  for (const s of [-1, 1]) for (const z of spread(side, 2.54)) {
    k.box(row - w / 2 + 0.4, 0.25, 1.4, METAL, s * (row + w / 2) / 2, 5.2, z);
    k.box(0.25, 2.2, 1.4, METAL, s * row, 3.2, z);
    k.box(0.25, 3.2, 0.5, METAL, s * row, 0, z);
  }
}
function to220(k: Kit, count: number) {
  const tab = new Shape();
  tab.moveTo(-5, 0).lineTo(5, 0).lineTo(5, 15.5).lineTo(-5, 15.5).lineTo(-5, 0);
  tab.holes.push(new Path().absarc(0, 12.6, 1.85, 0, 2 * Math.PI, true));
  k.add(new ExtrudeGeometry(tab, { depth: 1.3, bevelEnabled: false, curveSegments: 20 }), METAL, 0, 13, -2.3);
  k.mould(10.2, 9, 4.4, BLACK, 13, 0, 0.1, 0.25);
  for (const x of spread(count, count > 3 ? 1.7 : 2.54)) { k.box(1.25, 4, 0.5, METAL, x, 9.5, 0.3); k.box(0.8, 9.8, 0.5, METAL, x, 0, 0.3); }
}
function to92(k: Kit) {
  const body = new Shape();
  body.absarc(0, 0, 2.3, -0.65, Math.PI + 0.65, false);
  k.slab(body, 4.6, BLACK, 12, 0.15);
  for (const x of [-1.27, 0, 1.27]) k.box(0.45, 12.2, 0.4, METAL, x, 0, -0.1);
}

const BAND = [0x1b1b1b, 0x7a4526, 0xc0392b, 0xe07b24, 0xe8c53a, 0x3c8a4b, 0x2f5f9e, 0x7c4d99, 0x868c90, 0xf4f4f2];
function bands(text: string): number[] {
  const m = /(?:^|[^\w.])(\d+(?:\.\d+)?)\s*([KM]?)\s*(?:Ω|OHMS?|R)?(?![\w.%])/.exec(text) ?? /(\d+(?:\.\d+)?)\s*([KM])/.exec(text);
  const ohms = m ? Number(m[1]) * ({ K: 1e3, M: 1e6 }[m[2]!] ?? 1) : 1e4;
  if (!(ohms >= 10) || ohms >= 1e11) return [BAND[1]!, BAND[0]!, BAND[3]!, GOLD];
  const power = Math.floor(Math.log10(ohms)) - 1, lead = String(Math.round(ohms / 10 ** power)).slice(0, 2);
  return [BAND[+lead[0]!]!, BAND[+lead[1]!]!, BAND[power]!, GOLD];
}
function axial(k: Kit, text: string, diode: boolean) {
  const y = 1.4;
  k.cyl(0.3, 15, METAL, 0, y, 0, 'x');
  if (diode) { k.cyl(1.35, 5.2, BLACK, 0, y, 0, 'x'); k.cyl(1.37, 0.8, METAL, 1.7, y, 0, 'x'); return; }
  const g = new LatheGeometry([[0, -3.4], [0.8, -3.4], [1.2, -3.1], [1.25, -2.3], [1, -1.7], [1, 1.7], [1.25, 2.3], [1.2, 3.1], [0.8, 3.4], [0, 3.4]].map(([a, b]) => new Vector2(a, b)), 36);
  g.rotateZ(-Math.PI / 2);
  k.add(g, 0xd9bf95, 0, y);
  bands(text).forEach((color, i) => k.cyl(i === 0 || i === 3 ? 1.27 : 1.02, 0.5, color, [-2.6, -1, 0.1, 2.6][i]!, y, 0, 'x'));
}
const LIGHTS: [RegExp, number][] = [[/RED|ROSSO/, 0xd9362b], [/GREEN/, 0x35a854], [/BLUE/, 0x3a78d8], [/YELLOW/, 0xe6bd2e], [/ORANGE|AMBER/, 0xe5862b], [/WHITE|RGB|CLEAR/, 0xe4eaec], [/PURPLE|UV|VIOLET/, 0x8a55c0], [/IR\b|INFRA/, 0x4a3550]];
function led(k: Kit, text: string) {
  const q = /\b3\s*MM|T-?1\b/.test(text) ? 1.5 : /\b10\s*MM/.test(text) ? 5 : 2.5, color = LIGHTS.find(([p]) => p.test(text))?.[1] ?? 0xd9362b;
  const h = q * 2.4, base = 12;
  const dome = Array.from({ length: 11 }, (_, i): [number, number] => [q * Math.cos((i * Math.PI) / 20), h + q * Math.sin((i * Math.PI) / 20)]);
  k.box(0.5, base + h * 0.7, 0.5, METAL, -1.27);
  k.box(0.5, base + h * 0.7, 0.5, METAL, 1.27, 0.001);
  k.box(1.5, q * 0.8, 0.5, METAL, -0.9, base + h * 0.7);
  k.lathe([[0, 0], [q * 1.16, 0], [q * 1.16, q * 0.4], [q, q * 0.4], ...dome.slice(0, -1), [0, h + q]], color, 0, base, 0, 40, SHINY, 0.82);
}
function can(k: Kit, text: string) {
  const m = /(\d+(?:\.\d+)?)\s*[X×]\s*(\d+(?:\.\d+)?)/.exec(text);
  let q = m ? Number(m[1]) / 2 : 3.15, h = m ? Number(m[2]) : 11;
  if (!(q >= 1.5 && q <= 30 && h >= 3 && h <= 100)) { q = 3.15; h = 11; }
  const base = Math.min(6, h * 0.5), sleeve = 0x24425e;
  k.lathe([[q * 0.9, 0], [q, 0.3], [q, h * 0.1], [q * 0.93, h * 0.14], [q, h * 0.18], [q, h - 0.3], [q * 0.86, h]], sleeve, 0, base);
  k.cyl(q * 0.88, h - 0.15, METAL, 0, base);
  const stripe = new CylinderGeometry(q * 1.012, q * 1.012, h * 0.78, 12, 1, true, -0.38, 0.76);
  k.add(stripe, 0xc9d3d8, 0, base + h * 0.58);
  for (const s of [-1, 1]) k.cyl(0.3, base, METAL, s * Math.max(1, q * 0.4), 0, 0, 'y', 0.3, 12);
}
function disc(k: Kit) {
  const g = new SphereGeometry(3.6, 36, 20);
  g.scale(1, 1, 0.38);
  k.add(g, 0xc8863c, 0, 11.4);
  for (const s of [-1, 1]) k.cyl(0.28, 9.5, METAL, s * 2.5, 0, 0, 'y', 0.28, 12);
}
function toroid(k: Kit) {
  const core = new TorusGeometry(6, 2.4, 14, 48);
  k.add(core, 0x6f7a3c, 0, 9.5);
  for (let i = 0; i < 20; i++) {
    const a = (-60 + (i * 300) / 19) * (Math.PI / 180), g = new TorusGeometry(2.75, 0.42, 8, 20);
    g.rotateX(Math.PI / 2).translate(6, 0, 0).rotateZ(a);
    k.add(g, COPPER, 0, 9.5, 0, SHINY);
  }
  for (const s of [-1, 1]) k.cyl(0.42, 3, COPPER, s * 3.2, 0, 0, 'y', 0.42, 12);
}

function header(k: Kit, text: string) {
  const m = /(?:^|[^\d.])(\d{1,2})\s*[X×]\s*(\d{1,2})(?![\d.])/.exec(text);
  let across = m ? Number(m[1]) : 1, along = m ? Number(m[2]) : pins(num(text, /(\d+)[\s-]*(?:PIN|P\b|WAY|POS)/), 6, 60);
  if (across > along) [across, along] = [along, across];
  across = Math.min(4, Math.max(1, across)); along = Math.min(60, Math.max(1, along));
  const pitch = /2\s?MM|2\.0/.test(text) ? 2 : 2.54, female = /FEMALE|SOCKET|RECEPTACLE/.test(text);
  for (const x of spread(along, pitch)) for (const z of spread(across, pitch)) {
    if (female) { k.box(pitch * 0.98, 8.5, pitch, BLACK, x, 3, z); k.box(0.9, 0.05, 0.9, 0x0e1112, x, 11.5, z); k.box(0.6, 3, 0.4, METAL, x, 0, z); } else {
      k.mould(pitch, 2.5, pitch, BLACK, 3, x, z, 0.3); k.box(0.64, 11.6, 0.64, GOLD, x, 0, z);
    }
  }
}
function terminal(k: Kit, count: number) {
  for (const x of spread(count, 5.08)) {
    k.box(5.08, 10, 8, 0x2d7f54, x, 3.5); k.cyl(1.8, 0.3, METAL, x, 13.4, 0.2); k.box(3, 0.1, 0.5, 0x5d666b, x, 13.7, 0.2);
    k.box(3.4, 3.6, 0.1, 0x16201b, x, 5, 4); k.box(1, 3.6, 0.8, METAL, x);
  }
}

const hexagon = (across: number) => {
  const s = new Shape();
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, q = across / Math.sqrt(3); s[i ? 'lineTo' : 'moveTo'](q * Math.cos(a), q * Math.sin(a)); }
  return s.closePath() as Shape;
};
const PITCH: Record<string, number> = { 2: 0.4, 2.5: 0.45, 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75 };
const threadPitch = (d: number) => PITCH[d] ?? d * 0.17;
function thread(k: Kit, d: number, from: number, length: number, color: number) {
  const step = Math.max(threadPitch(d) * 1.3, length / 60), depth = step * 0.6, points: [number, number][] = [[0, 0], [d / 2 - depth, 0]];
  for (let y = 0; y + step <= length + 1e-6; y += step) points.push([d / 2, y + step * 0.5], [d / 2 - depth, y + step]);
  points.push([d / 2 - depth, length], [0, length]);
  const g = new LatheGeometry(points.map(([a, b]) => new Vector2(a, b)), 28).toNonIndexed();
  g.computeVertexNormals();
  k.add(g, color, 0, from, 0, PLASTIC);
}
function screw(k: Kit, text: string, d: number, length: number) {
  const dark = /BLACK|12\.9|NYLON/.test(text) ? 0x3a4045 : STEEL;
  thread(k, d, 0, length, dark);
  const slot = (y: number, size = d * 0.86) => k.slab(hexagon(size), 0.02 * d, 0x23292d, y);
  if (/COUNTERSUNK|FLAT|CSK|FHCS/.test(text)) { k.cyl(d * 0.45, d * 0.55, dark, 0, length - d * 0.55, 0, 'y', d * 0.95); slot(length); }
  else if (/HEX (HEAD|BOLT)|\bBOLT\b/.test(text)) k.slab(hexagon(d * 1.75), d * 0.68, dark, length, d * 0.06);
  else if (/BUTTON|PAN|DOME|PHILLIPS/.test(text)) {
    k.lathe([[0, 0], [d * 0.95, 0], [d * 0.93, d * 0.12], [d * 0.8, d * 0.36], [d * 0.55, d * 0.52], [0, d * 0.54]], dark, 0, length);
    if (/PAN|PHILLIPS/.test(text)) { k.box(d * 0.95, d * 0.02, d * 0.18, 0x23292d, 0, length + d * 0.54); k.box(d * 0.18, d * 0.021, d * 0.95, 0x23292d, 0, length + d * 0.54); } else slot(length + d * 0.535, d * 0.7);
  } else { k.lathe([[0, 0], [d * 0.9, 0], [d * 0.92, d * 0.05], [d * 0.92, d * 0.9], [d * 0.84, d], [0, d]], dark, 0, length); slot(length + d); }
}
function ring(k: Kit, outer: number, inner: number, h: number, color: number, y = 0) {
  k.lathe([[inner, 0], [outer, 0], [outer, h], [inner, h], [inner, 0]], color, 0, y, 0, 48);
}
function fastener(k: Kit, text: string) {
  const d = Math.min(30, Math.max(1, num(text, /\bM\s?(\d+(?:\.\d+)?)/) ?? 3)), long = num(text, /\bM\s?\d+(?:\.\d+)?\s*[X×*-]\s*(\d+(?:\.\d+)?)/) ?? num(text, /(\d+(?:\.\d+)?)\s*MM/);
  if (/WASHER/.test(text)) return ring(k, d * 1.08, d * 0.54, d * 0.17, STEEL);
  if (/\bNUTS?\b/.test(text)) {
    const s = hexagon(d * 1.8);
    s.holes.push(new Path().absarc(0, 0, d / 2, 0, 2 * Math.PI, true));
    k.slab(s, d * 0.8, STEEL, 0, 0);
    if (/LOCK|NYLO/.test(text)) ring(k, d * 0.75, d * 0.48, d * 0.3, BLUE, d * 0.8);
    return;
  }
  if (/STAND-?OFF|SPACER/.test(text)) {
    const color = /NYLON|PLASTIC/.test(text) ? WHITE : GOLD, h = Math.min(100, long ?? 10);
    thread(k, d, 0, d * 2, color);
    const s = hexagon(d * 1.75);
    s.holes.push(new Path().absarc(0, 0, d / 2, 0, 2 * Math.PI, true));
    return k.slab(s, h, color, d * 2);
  }
  if (/INSERT/.test(text)) {
    for (const y of [0, d * 1.1]) { ring(k, d * 0.75, d / 2, d * 0.8, GOLD, y); for (let i = 0; i < 24; i++) k.box(d * 0.06, d * 0.8, d * 0.06, GOLD, Math.cos((i * Math.PI) / 12) * d * 0.76, y, Math.sin((i * Math.PI) / 12) * d * 0.76); }
    return ring(k, d * 0.64, d / 2, d * 0.4, GOLD, d * 0.76);
  }
  screw(k, text, d, Math.min(200, Math.max(d, long ?? d * 4)));
}
function bearing(k: Kit) {
  for (const [a, b] of [[11, 9.3], [6, 4]] as const) ring(k, a, b, 7, STEEL);
  ring(k, 9.3, 6, 5.8, 0x3a4045, 0.6);
}

function nema(k: Kit, size: number) {
  const [w, l, shaft, boss] = ({ 8: [20.3, 30, 4, 7.5], 11: [28.2, 32, 5, 11], 14: [35.2, 34, 5, 11], 17: [42.3, 40, 5, 11], 23: [56.4, 56, 6.35, 19], 34: [86, 80, 14, 36.5] } as Record<number, [number, number, number, number]>)[size] ?? [42.3, 40, 5, 11];
  const c = w * 0.1, h = w / 2, s = new Shape();
  s.moveTo(-h + c, -h).lineTo(h - c, -h).lineTo(h, -h + c).lineTo(h, h - c).lineTo(h - c, h).lineTo(-h + c, h).lineTo(-h, h - c).lineTo(-h, -h + c).closePath();
  k.slab(s, l * 0.24, 0xb4babd, 0); k.slab(s, l * 0.52, BLACK, l * 0.24); k.slab(s, l * 0.24, 0xb4babd, l * 0.76);
  k.cyl(boss, 2, 0xc6cbce, 0, l); k.cyl(shaft / 2, w * 0.5, STEEL, 0, l);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.cyl(w * 0.036, 0.05, 0x1d2225, x * w * 0.367, l, z * w * 0.367, 'y', w * 0.036, 16);
  k.box(w * 0.4, l * 0.18, w * 0.12, WHITE, 0, l * 0.04, h + w * 0.05);
}
function servo(k: Kit) {
  k.box(22.7, 22.5, 12, BLUE); k.box(32.3, 2.5, 12, BLUE, 0, 16);
  k.cyl(5.9, 4, BLUE, 5.4, 22.5); k.cyl(2.4, 6.5, WHITE, 5.4, 22.5);
  k.box(20, 1.6, 4.5, WHITE, 1, 28); k.cyl(3.4, 2.8, WHITE, 5.4, 27.4);
}
function dcMotor(k: Kit) {
  k.cyl(10, 25, STEEL, 0, 10, 0, 'x'); k.cyl(8.5, 2.4, WHITE, -13.4, 10, 0, 'x'); k.cyl(3, 2, STEEL, 13.3, 10, 0, 'x'); k.cyl(1, 10, METAL, 18, 10, 0, 'x');
  for (const s of [-1, 1]) k.box(3, 0.4, 2, GOLD, -15.6, 10, s * 5);
}

function cell(k: Kit, text: string) {
  if (/COIN|\b[CL]R\s?\d{4}\b|LR44/.test(text)) { const q = (num(text, /[CL]R\s?(\d\d)/) ?? 20) / 2; k.cyl(q, 2.4, METAL, 0, 0.6, 0, 'y', q, 60); k.cyl(q * 0.88, 0.6, STEEL, 0, 0, 0, 'y', q, 60);
    ring(k, q * 0.9, q * 0.87, 0.04, 0x7d868b, 3); k.box(q * 0.5, 0.04, q * 0.1, 0x7d868b, 0, 3); k.box(q * 0.1, 0.05, q * 0.5, 0x7d868b, 0, 3); return; }
  if (/LI-?PO|POUCH/.test(text)) { k.mould(50, 6, 34, 0xb9c0c4, 0, 0, 0, 1); k.box(4, 1, 32, 0xd8b24a, 26, 2.5); for (const s of [-1, 1]) k.cyl(0.7, 16, s > 0 ? 0xc0392b : BLACK, 35, 3, s * 3, 'x', 0.7, 12); return; }
  const [q, h, color] = /18650/.test(text) ? [9.2, 65, 0x2f7f8c] : /21700/.test(text) ? [10.6, 70, 0x2f7f8c] : /AAA/.test(text) ? [5.2, 43, BLACK] : [7.2, 49, BLACK];
  k.cyl(q, h * 0.72, color); k.cyl(q, h * 0.28, /1865|2170/.test(text) ? color : COPPER, 0, h * 0.72); k.cyl(q * 0.9, 0.3, METAL, 0, h); k.cyl(q * 0.38, 1.6, METAL, 0, h);
}

function board(k: Kit, category: Category, text: string) {
  const big = /RASPBERRY|\bRPI\b|MEGA|UNO/.test(text), small = category === 'sensor' || category === 'wireless';
  const [w, d] = big ? [85, 56] : small ? [26, 18] : category === 'display' ? [36, 28] : [52, 26], y = 8;
  const s = new Shape(), c = 2, a = w / 2, b = d / 2;
  s.moveTo(-a + c, -b).lineTo(a - c, -b).absarc(a - c, -b + c, c, -Math.PI / 2, 0, false).lineTo(a, b - c).absarc(a - c, b - c, c, 0, Math.PI / 2, false)
    .lineTo(-a + c, b).absarc(-a + c, b - c, c, Math.PI / 2, Math.PI, false).lineTo(-a, -b + c).absarc(-a + c, -b + c, c, Math.PI, 1.5 * Math.PI, false);
  k.slab(s, 1.6, PCB, y);
  const top = y + 1.6, row = (count: number, z: number) => { for (const x of spread(count, 2.54)) { k.box(2.5, 2.5, 2.5, BLACK, x, y - 2.5, z); k.box(0.64, 11, 0.64, GOLD, x, 0, z); } };
  if (category === 'display') { k.box(w * 0.94, 2.2, d * 0.72, BLACK, 0, top, 2.5); k.box(w * 0.82, 0.1, d * 0.5, 0x274a78, 0, top + 2.2, 2.5); row(4, -b + 1.8); return; }
  if (small) { k.box(9, 2.4, 9, category === 'sensor' ? METAL : BLACK, -3, top, -1); k.cyl(1.6, 0.1, 0x15191b, -3, top + 2.4, -1); k.mould(3, 1, 3, BLACK, top, 7, -3); row(4, b - 1.6); return; }
  if (big) {
    k.mould(15, 2, 15, BLACK, top, -12, -4); k.box(50, 8.5, 5, BLACK, -8, top, -b + 4); k.mould(10, 1.4, 14, BLACK, top, 6, -2);
    for (const z of [-18, 0, 18]) k.box(18, 14, 14, METAL, a - 7, top, z);
    k.box(9, 3.2, 7, METAL, -a + 12, top, b - 3); k.box(14, 5.5, 10, METAL, -8, top, b - 4);
    return;
  }
  k.box(18, 3.2, 17, METAL, 12, top); k.box(5.5, 0.6, 17, 0x23282b, 23.3, top); k.box(8, 3.2, 9, METAL, -a + 3, top);
  k.mould(6, 1.4, 6, BLACK, top, -10, 0); for (const z of [-7.5, 7.5]) { k.box(3.5, 1.6, 3.5, METAL, -a + 4, top, z); k.cyl(0.9, 0.6, BLACK, -a + 4, top + 1.6, z, 'y', 0.9, 16); }
  row(17, -b + 1.6); row(17, b - 1.6);
}

function plainBox(k: Kit) {
  k.box(30, 20, 24, 0xc9a77c); k.box(30.1, 0.1, 5, 0xe3cfae, 0, 20); for (const s of [-1, 1]) k.box(0.1, 6, 5, 0xe3cfae, s * 15, 14);
}

/** A generic drawing of the kind of part, from its package text. */
export function typicalShape(category: Category, pkg: string, name: string): Group {
  const k = new Kit(), text = `${pkg} ${name}`.toUpperCase().replaceAll(',', '.').replaceAll('_', ' ');
  build(k, category, pkg.toUpperCase(), text);
  return k.done();
}

function build(k: Kit, category: Category, pkg: string, text: string): void {
  const passive = category === 'resistor' || category === 'capacitor' || category === 'inductor' || category === 'led' || category === 'diode';
  const size = /(?<!\d)(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)(?!\d)/;
  const code = size.exec(pkg)?.[1] ?? (passive ? size.exec(text)?.[1] : undefined);
  if (code && (passive || category === 'other')) return chip(k, code, category);

  const count = (family: string) => num(text, new RegExp(`${family}[\\s-]?(\\d{1,3})(?![\\d.])`));
  const pitch = num(text, /\bP(\d+(?:\.\d+)?)\s?MM/), body = /(\d+(?:\.\d+)?)\s?[X×]\s?(\d+(?:\.\d+)?)\s?MM/.exec(text);
  const bodyW = body ? Number(body[1]) : undefined, bodyL = body ? Number(body[2]) : undefined;
  if (/SOT-?223/.test(text)) { k.mould(3.5, 1.6, 6.5, BLACK, 0.1); for (const z of [-2.3, 0, 2.3]) k.box(1.9, 0.3, 0.7, METAL, -2.6, 0, z); k.box(1.9, 0.3, 3, METAL, 2.6); return; }
  if (/\bS(OT|C)-?(23|323|363|70|89)/.test(text)) {
    const n = pins(count('SOT-?23'), 3, 8);
    k.mould(1.4, 1, 2.9, BLACK, 0.1);
    const left = Math.ceil(n / 2), side = (s: number, zs: number[]) => { for (const z of zs) { k.box(0.45, 0.13, 0.4, METAL, s * 0.85, 0.5, z); k.box(0.13, 0.6, 0.4, METAL, s * 1, 0, z); k.box(0.35, 0.13, 0.4, METAL, s * 1.15, 0, z); } };
    side(-1, spread(left, n > 6 ? 0.65 : left === 2 ? 1.9 : 0.95));
    side(1, spread(n - left, n - left === 2 ? 1.9 : n > 6 ? 0.65 : 0.95));
    return;
  }
  if (/TO-?(220|247|126|218)/.test(text)) return to220(k, pins(count('TO-?(?:220|247|126|218)'), 3, 7));
  if (/TO-?92/.test(text)) return to92(k);
  if (/QFP/.test(text)) { const n = pins(count('QFP'), 32); return quad(k, n, pitch ?? (n > 44 ? 0.5 : 0.8), bodyW, true); }
  if (/QFN|DFN|MLF|BGA|LGA/.test(text)) return quad(k, pins(count('(?:QFN|DFN|MLF|BGA|LGA)'), 32), pitch ?? 0.5, bodyW, false);
  if (/[MT]?SSOP|MSOP|QSOP/.test(text)) { const n = pins(count('(?:SSOP|MSOP|QSOP)'), 16), ms = /MSOP/.test(text), w = bodyW ?? (ms ? 3 : /TSSOP/.test(text) ? 4.4 : 5.3); return dual(k, n, pitch ?? 0.65, w, w + 2, 1.15, bodyL); }
  if (/SOIC|\bSOP|\bSO[\s-]?\d/.test(text)) { const n = pins(count('(?:SOIC|SOP|SO)'), 8), w = bodyW ?? (n > 16 ? 7.5 : 3.9); return dual(k, n, pitch ?? 1.27, w, w + 2.1, 1.75, bodyL); }
  if (/DIP|\bPDIP/.test(text)) { const n = pins(count('DIP'), 8, 64); return dip(k, n, n >= 32 || /WIDE|600|15\.24/.test(text)); }
  if (/NEMA|STEPPER/.test(text) && !/DRIVER/.test(text)) return nema(k, num(text, /NEMA[\s-]?(\d+)/) ?? 17);
  if (/HEADER|PIN STRIP/.test(text)) return header(k, text);
  if (/BEARING|\b6\d\d(ZZ|RS)/.test(text)) return bearing(k);

  switch (category) {
    case 'resistor': return axial(k, text, false);
    case 'diode': return axial(k, text, true);
    case 'capacitor': return /CERAMIC|DISC|\d\s?[NP]F?\b/.test(text) && !/ELECTROLYTIC/.test(text) ? disc(k) : can(k, text);
    case 'inductor': return toroid(k);
    case 'led': return led(k, text);
    case 'transistor': return to92(k);
    case 'ic': return dip(k, 8, false);
    case 'fastener': return fastener(k, text);
    case 'motor': return /SERVO|SG-?90|MG-?99/.test(text) ? servo(k) : dcMotor(k);
    case 'battery': return cell(k, text);
    case 'connector': return /TERMINAL|SCREW/.test(text) ? terminal(k, pins(num(text, /(\d+)[\s-]*(?:PIN|P\b|WAY|POS)/), 2, 12)) : header(k, text);
    case 'microcontroller': case 'board': case 'sensor': case 'display': case 'wireless': return board(k, category, text);
    default: return plainBox(k);
  }
}
