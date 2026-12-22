/** The bench at the top of the page: a weather station on a cutting mat, and the drawers it came out of.
 *  One number, `away`, runs the whole scene: 0 is built, 1 is every part back in its drawer. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { esp32 } from './esp32';
import { canvasTexture, mat, rounded, slab } from './kit3d';

export interface Bench { set(away: number): void; dispose(): void }

const MAT = 0x15392e;
const FONT = "'Archivo Variable', system-ui, sans-serif";
const DRAWERS: [string, number][] = [
  ['10k resistor', 94], ['Capacitor', 88], ['5 mm LED', 41], ['M3 screw', 146], ['M3 nut', 259], ['Jumper wire', 34],
  ['ESP32 board', 2], ['OLED display', 3], ['BME280', 2], ['18650 cell', 6], ['SG90 servo', 7], ['Breadboard', 1],
  ['5 V relay', 4], ['Buzzer', 11], ['Encoder', 4], ['NE555', 12], ['USB-C cable', 5], ['1N4007', 50],
];
const COLS = 6, DW = 2.7, DH = 1.55, DD = 2.6, BACK = -6.4;

const smooth = (a: number, b: number, v: number) => { const t = THREE.MathUtils.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function mountBench(canvas: HTMLCanvasElement, { onReady }: { onReady: () => void }): Bench {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env; scene.environmentIntensity = 0.34;
  scene.background = new THREE.Color(MAT);

  // a warm lamp from the upper left
  const lamp = new THREE.DirectionalLight(0xffe4bd, 2.9);
  lamp.position.set(-11, 17, 7); lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.radius = 5; lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.02;
  Object.assign(lamp.shadow.camera, { left: -17, right: 17, top: 14, bottom: -14, far: 60 });
  const fill = new THREE.DirectionalLight(0x9fc8ff, 0.7); fill.position.set(10, 6, -4);
  scene.add(lamp, fill, new THREE.HemisphereLight(0xfff4e0, 0x123027, 0.3));

  const shade = <T extends THREE.Object3D>(o: T) => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true; }); return o; };
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, into: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; into.add(o); return o;
  };
  const flat = (w: number, d: number, map: THREE.Texture, x: number, y: number, z: number, into: THREE.Object3D) => {
    const o = mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.75, depthWrite: false }), x, y, z, into);
    o.rotation.x = -Math.PI / 2; o.castShadow = false; return o;
  };

  // ---------- the cutting mat ----------
  const MW = 44, MD = 30, PX = 70;
  const matMap = canvasTexture(MW * PX, MD * PX, (c) => {
    c.fillStyle = '#15392e'; c.fillRect(0, 0, MW * PX, MD * PX);
    for (let i = 0; i <= MW * 2; i++) { c.fillStyle = i % 2 ? 'rgba(214,236,224,.06)' : 'rgba(214,236,224,.17)'; c.fillRect(i * PX / 2, 0, 2, MD * PX); }
    for (let i = 0; i <= MD * 2; i++) { c.fillStyle = i % 2 ? 'rgba(214,236,224,.06)' : 'rgba(214,236,224,.17)'; c.fillRect(0, i * PX / 2, MW * PX, 2); }
    // a ruler along the front
    const y = (MD / 2 + 7.4) * PX;
    c.fillStyle = 'rgba(228,244,234,.55)'; c.font = `600 34px ${FONT}`; c.textAlign = 'center';
    for (let i = 0; i <= MW * 4; i++) { const x = i * PX / 4; c.fillRect(x, y, 3, i % 4 ? 14 : 34); if (i % 4 === 0) c.fillText(String(Math.abs(i / 4 - MW / 2)), x, y + 74); }
    c.strokeStyle = 'rgba(228,244,234,.35)'; c.lineWidth = 3;
    for (const r of [2, 4]) { c.beginPath(); c.arc((MW / 2 - 9.5) * PX, (MD / 2 + 6.6) * PX, r * PX, Math.PI, Math.PI * 1.5); c.stroke(); }
  });
  const ground = mesh(new THREE.PlaneGeometry(MW, MD), mat(0xffffff, 0.92, 0, { map: matMap }));
  ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
  const beyond = mesh(new THREE.PlaneGeometry(200, 200), mat(MAT, 0.95), 0, -0.01, 0); beyond.rotation.x = -Math.PI / 2; beyond.castShadow = false;

  // ---------- the cabinet ----------
  const steel = mat(0x252b2e, 0.42, 0.65), plastic = mat(0xe9e4d8, 0.5), tray = mat(0xcfc9bb, 0.6), chrome = mat(0xd5dde2, 0.25, 1);
  const rows = DRAWERS.length / COLS, cw = COLS * DW + 0.35, ch = rows * DH + 0.35;
  mesh(slab(cw, 0.2, DD + 0.1, 0.05), steel, 0, 0, BACK);
  mesh(slab(cw, 0.2, DD + 0.1, 0.05), steel, 0, ch - 0.2, BACK);
  for (let i = 0; i <= COLS; i++) mesh(new THREE.BoxGeometry(i % COLS ? 0.08 : 0.2, ch - 0.2, DD), steel, -COLS * DW / 2 + i * DW + (i === 0 ? -0.07 : i === COLS ? 0.07 : 0), ch / 2, BACK);
  for (let i = 1; i < rows; i++) mesh(new THREE.BoxGeometry(cw - 0.2, 0.08, DD), steel, 0, 0.18 + i * DH, BACK);
  mesh(new THREE.BoxGeometry(cw, ch, 0.1), steel, 0, ch / 2, BACK - DD / 2);

  const drawers = DRAWERS.map(([name, count], i) => {
    const x = -COLS * DW / 2 + DW * ((i % COLS) + 0.5), y = 0.22 + (rows - 1 - Math.floor(i / COLS)) * DH;
    const g = new THREE.Group(); g.position.set(x, y, BACK); scene.add(g);
    const w = DW - 0.16, h = DH - 0.16, d = DD - 0.15;
    mesh(new THREE.BoxGeometry(w - 0.1, 0.06, d), tray, 0, 0.05, 0, g);
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.05, h * 0.62, d), tray, s * (w / 2 - 0.08), h * 0.33, 0, g);
    mesh(new THREE.BoxGeometry(w - 0.1, h * 0.62, 0.05), tray, 0, h * 0.33, -d / 2, g);
    mesh(new THREE.BoxGeometry(w, h, 0.14), plastic, 0, h / 2, d / 2 + 0.03, g);
    mesh(new THREE.BoxGeometry(w * 0.34, 0.1, 0.16), chrome, 0, h * 0.14, d / 2 + 0.14, g);
    const label = document.createElement('canvas'); label.width = 480; label.height = 200;
    const map = new THREE.CanvasTexture(label); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    let shown = -1;
    const paint = (n: number) => {
      if (n === shown) return; shown = n;
      const c = label.getContext('2d')!;
      c.fillStyle = '#fbfaf5'; c.fillRect(0, 0, 480, 200);
      c.fillStyle = n > count ? '#f2b705' : '#fbfaf5'; c.fillRect(0, 0, 480, 200);
      c.fillStyle = '#15201c'; c.textAlign = 'left'; c.font = `800 108px ${FONT}`; c.fillText(String(n), 24, 112);
      c.font = `700 62px ${FONT}`; c.fillText(name, 24, 180, 440);
      map.needsUpdate = true;
    };
    paint(count);
    const face = mesh(new THREE.PlaneGeometry(w * 0.86, h * 0.7), new THREE.MeshStandardMaterial({ map, roughness: 0.7 }), 0, h * 0.6, d / 2 + 0.105, g);
    face.castShadow = false;
    return { g, x, y, count, paint };
  });

  // ---------- what's on the bench ----------
  interface Item { o: THREE.Object3D; drawer: number; n: number; at: THREE.Vector3; turn: THREE.Quaternion; size: number; small: number; from: number }
  const items: Item[] = [];
  const put = (o: THREE.Object3D, drawer: number, x: number, y: number, z: number, ry = 0, { n = 1, small = 0.3, size = 1 } = {}) => {
    o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(size); shade(o); scene.add(o);
    items.push({ o, drawer, n, at: o.position.clone(), turn: o.quaternion.clone(), size, small, from: 0 });
    return o;
  };
  const group = () => new THREE.Group();

  // the board itself, standing on its pins in a breadboard
  put(esp32(), 6, -0.9, 1.33, 2.1, 0, { small: 0.34 });
  {
    const b = group(); const white = mat(0xf1eee4, 0.55);
    mesh(slab(9.4, 0.5, 4.6, 0.14, 0.04), white, 0, 0, 0, b);
    flat(9.4, 4.6, canvasTexture(1880, 920, (c) => {
      c.fillStyle = '#b9b4a6'; c.fillRect(60, 440, 1760, 40);
      for (const [y, colour] of [[52, '#c6362c'], [128, '#2b62b8'], [792, '#c6362c'], [868, '#2b62b8']] as const) { c.fillStyle = colour; c.fillRect(90, y, 1700, 7); }
      c.fillStyle = '#33322e';
      for (let x = 110; x < 1790; x += 46) for (const y of [90, 210, 256, 302, 348, 394, 526, 572, 618, 664, 710, 830]) c.fillRect(x, y - 8, 17, 17);
    }), 0, 0.503, 0, b);
    put(b, 11, 0, 0, 2.1, 0, { small: 0.24 });
  }
  { // the display
    const g = group();
    mesh(slab(3.0, 0.16, 2.6, 0.12), mat(0x14539a, 0.4, 0.1), 0, 0, 0, g);
    mesh(slab(2.75, 0.2, 1.75, 0.05), mat(0x05080a, 0.12, 0.2), 0, 0.14, 0.16, g);
    const screen = canvasTexture(512, 300, (c) => {
      c.fillStyle = '#04070b'; c.fillRect(0, 0, 512, 300);
      c.fillStyle = '#7fe3ff'; c.font = `800 150px ${FONT}`; c.fillText('21.4°', 36, 165);
      c.font = `600 50px ${FONT}`; c.fillText('48 % · balcony', 40, 250);
    });
    const glass = mesh(new THREE.PlaneGeometry(2.55, 1.5), new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }), 0, 0.345, 0.16, g); glass.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 16), mat(0xf2c14e, 0.3, 1), -0.45 + i * 0.3, 0.12, -1.05, g);
    put(g, 7, 6.6, 0.02, 0.1, -0.2, { small: 0.55 });
  }
  { // temperature and pressure
    const g = group();
    mesh(slab(1.9, 0.14, 1.5, 0.1), mat(0x55307f, 0.45, 0.1), 0, 0, 0, g);
    mesh(slab(0.62, 0.26, 0.62, 0.05), chrome, -0.2, 0.12, 0.1, g);
    mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16), steel, -0.05, 0.39, 0.0, g);
    for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 20), mat(0xf2c14e, 0.3, 1), -0.6 + i * 0.4, 0.14, -0.52, g);
    put(g, 8, -7.3, 0.02, 0.9, 0.25, { small: 0.7 });
  }
  for (const [i, dz] of [0, 1.05].entries()) { // two cells
    const g = group(); const wrap = mat(i ? 0x1f8a57 : 0x1f8a57, 0.35, 0.1);
    const body = mesh(new THREE.CylinderGeometry(0.47, 0.47, 3.1, 40), wrap, 0, 0, 0, g); body.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) { const end = mesh(new THREE.CylinderGeometry(s > 0 ? 0.2 : 0.4, s > 0 ? 0.2 : 0.4, 0.14, 32), chrome, s * 1.6, 0, 0, g); end.rotation.z = Math.PI / 2; }
    flat(2.3, 0.3, canvasTexture(460, 60, (c) => { c.fillStyle = '#eaf7ef'; c.font = `700 40px ${FONT}`; c.fillText('18650  3000 mAh', 40, 44); }), 0, 0.475, 0, g);
    put(g, 9, -6.9 + dz * 0.2, 0.48, 3.5 + dz, 0.12, { small: 0.55 });
  }
  { // servo
    const g = group(); const blue = mat(0x2174d4, 0.25, 0.05, { transparent: true, opacity: 0.93 }), white = mat(0xf4f2ea, 0.45);
    mesh(slab(2.3, 1.15, 1.2, 0.12, 0.04), blue, 0, 0, 0, g);
    mesh(slab(3.0, 0.22, 1.2, 0.08), blue, 0, 0.72, 0, g);
    mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.4, 32), blue, 0.55, 1.3, 0, g);
    mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 20), white, 0.55, 1.6, 0, g);
    mesh(slab(2.1, 0.14, 0.34, 0.16, 0.02), white, 0.55, 1.72, 0, g).rotation.y = -0.55;
    put(g, 10, 7.3, 0.02, 4.6, -0.35, { small: 0.45 });
  }
  { // wires, each a loop from the board to something
    const tip = mat(0x1a1d1f, 0.5);
    const wire = (colour: number, a: [number, number, number], b: [number, number, number], lift: number, sway: number) => {
      const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), mid = p.clone().add(q).multiplyScalar(0.5);
      const curve = new THREE.CatmullRomCurve3([p, p.clone().add(new THREE.Vector3(0, lift * 0.8, 0)), mid.clone().add(new THREE.Vector3(0, lift, sway)), q.clone().add(new THREE.Vector3(0, lift * 0.8, 0)), q]);
      const g = group();
      mesh(new THREE.TubeGeometry(curve, 64, 0.085, 10).translate(-mid.x, -mid.y, -mid.z), mat(colour, 0.35), 0, 0, 0, g);
      for (const e of [p, q]) mesh(new THREE.BoxGeometry(0.24, 0.55, 0.24), tip, e.x - mid.x, e.y - mid.y + 0.16, e.z - mid.z, g);
      put(g, 5, mid.x, mid.y, mid.z, 0, { small: 0.28 });
    };
    wire(0xe0463a, [-2.9, 0.6, 0.9], [-7.6, 0.25, 0.45], 1.5, -0.6);
    wire(0xf2b705, [-2.3, 0.6, 0.9], [-7.2, 0.25, 0.3], 1.9, -0.9);
    wire(0x2f7de1, [0.9, 0.6, 0.9], [6.3, 0.25, -0.95], 1.8, -0.7);
    wire(0xf4f2ea, [1.4, 0.6, 0.9], [6.7, 0.25, -0.9], 2.3, -0.9);
    wire(0x23282b, [-2.6, 0.6, 3.6], [-5.2, 0.5, 3.6], 1.2, 0.7);
    wire(0xf08a24, [1.6, 0.6, 3.6], [6.1, 0.5, 4.8], 1.6, 0.9);
  }
  // loose bits
  const lead = mat(0xc8ced2, 0.3, 1);
  const resistor = () => {
    const g = group();
    const body = mesh(new THREE.CapsuleGeometry(0.17, 0.55, 6, 20), mat(0xd9b98a, 0.5), 0, 0, 0, g); body.rotation.z = Math.PI / 2;
    [0x6b3f22, 0x16181a, 0xd9651e, 0xc9a227].forEach((c, i) => { const band = mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.07, 20), mat(c, 0.4), -0.26 + i * 0.15 + (i === 3 ? 0.08 : 0), 0, 0, g); band.rotation.z = Math.PI / 2; });
    for (const s of [-1, 1]) { const l = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 8), lead, s * 0.78, 0, 0, g); l.rotation.z = Math.PI / 2; }
    return g;
  };
  ([[-3.9, 5.4, 0.3], [-3.3, 5.9, 0.1], [-2.6, 5.5, -0.35]] as const).forEach(([x, z, r]) => put(resistor(), 0, x, 0.18, z, r, { small: 0.7 }));
  const capacitor = () => {
    const g = group();
    mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.95, 32), mat(0x1c2733, 0.35, 0.2), 0, 0.55, 0, g);
    mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 32), chrome, 0, 1.04, 0, g);
    mesh(new THREE.BoxGeometry(0.2, 0.9, 0.03), mat(0xdfe6ea, 0.5), 0, 0.55, 0.4, g);
    return g;
  };
  put(capacitor(), 1, -0.7, 0.02, 5.6, 0.2, { small: 0.7 }); put(capacitor(), 1, 0.35, 0.02, 5.95, -0.3, { small: 0.7, size: 0.8 });
  const led = (colour: number) => {
    const g = group(); const glass = mat(colour, 0.1, 0, { transparent: true, opacity: 0.88, emissive: colour, emissiveIntensity: 0.35 });
    mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.34, 24), glass, 0.1, 0, 0, g).rotation.z = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.28, 24, 16), glass, 0.27, 0, 0, g);
    for (const z of [-0.1, 0.1]) mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 8), lead, -0.55, 0, z, g).rotation.z = Math.PI / 2;
    return g;
  };
  ([[0xff4a3d, 2.0, 5.5, -0.5], [0x3ddc6a, 2.7, 6.0, 0.4], [0xffc21f, 3.5, 5.4, 1.2]] as const).forEach(([c, x, z, r]) => put(led(c), 2, x, 0.29, z, r, { small: 0.8 }));
  const zinc = mat(0x9aa4aa, 0.35, 1);
  ([[4.4, 5.9], [4.9, 5.4], [5.2, 6.1]] as const).forEach(([x, z], i) => {
    const g = group();
    mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.8, 16), zinc, 0, 0, 0, g).rotation.z = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 24), zinc, 0.45, 0, 0, g).rotation.z = Math.PI / 2;
    put(g, 3, x, 0.22, z, i * 1.7, { small: 0.8 });
  });
  ([[-5.4, 5.9], [-5.9, 5.3]] as const).forEach(([x, z]) => {
    const ring = rounded(0.6, 0.6, 0.12) as THREE.Shape; const hole = new THREE.Path(); hole.absarc(0, 0, 0.14, 0, Math.PI * 2, true); ring.holes.push(hole);
    const g = group(); mesh(new THREE.ExtrudeGeometry(ring, { depth: 0.2, bevelEnabled: false }).rotateX(-Math.PI / 2), zinc, 0, 0, 0, g);
    put(g, 4, x, 0.02, z, x, { small: 0.9 });
  });
  // Wires go home first, then the small things, the board last of all
  const order = items.map((_, i) => i).sort((a, b) => rank(items[a]!.drawer) - rank(items[b]!.drawer));
  function rank(d: number) { return [5, 0, 1, 2, 3, 4, 8, 7, 10, 9, 6, 11].indexOf(d); }
  order.forEach((i, k) => { items[i]!.from = 0.03 + (k / (order.length - 1)) * 0.5; });

  const DUR = 0.28;
  const mouth = new THREE.Vector3(), lying = new THREE.Quaternion();
  const pose = (away: number) => {
    const open = new Array<number>(drawers.length).fill(0), got = new Array<number>(drawers.length).fill(0);
    for (const it of items) {
      const raw = (away - it.from) / DUR, t = smooth(0, 1, raw), d = drawers[it.drawer]!;
      mouth.set(d.x, d.y + DH * 0.42, BACK + DD * 0.5 + 0.35);
      const over = smooth(0, 0.82, t), drop = smooth(0.82, 1, t);
      it.o.position.lerpVectors(it.at, mouth, over);
      it.o.position.y += Math.sin(Math.PI * over) * 3.2 + (1 - drop) * over * 1.3 - drop * 0.55;
      it.o.position.z -= drop * 0.3;
      it.o.quaternion.slerpQuaternions(it.turn, lying, t);
      it.o.rotateX(Math.sin(Math.PI * t) * 0.6);
      it.o.scale.setScalar(THREE.MathUtils.lerp(it.size, it.small * it.size, smooth(0.25, 0.9, t)));
      it.o.visible = raw < 1.12;
      open[it.drawer] = Math.max(open[it.drawer]!, smooth(0.15, 0.6, raw) * (1 - smooth(1.05, 1.4, raw)));
      if (raw >= 1) got[it.drawer] = got[it.drawer]! + it.n;
    }
    drawers.forEach((d, i) => { d.g.position.z = BACK + open[i]! * 1.7; d.paint(d.count + got[i]!); });
  };

  // ---------- the view ----------
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 300);
  let width = 1, height = 1, away = 0, aimX = 0, aimY = 0, raf = 0, ready = false;
  const draw = () => {
    raf = 0;
    pose(away);
    const tall = height > width * 1.05, k = smooth(0, 0.75, away);
    // Wide screens keep the words on the left of the bench; tall ones keep them above it
    const freeW = tall ? 1 : width < 1100 ? 0.6 : 0.63, freeH = tall ? 0.52 : 0.86;
    camera.aspect = width / height;
    camera.setViewOffset(width, height, -width * (1 - freeW) / 2 * (tall ? 0 : 1), -height * (tall ? 0.22 : 0.02), width, height);
    const up = THREE.MathUtils.lerp(tall ? 0.82 : 0.66, 0.42, k) + aimY * 0.05, round = THREE.MathUtils.lerp(-0.2, 0, k) + aimX * 0.12;
    const target = new THREE.Vector3(0, THREE.MathUtils.lerp(0.9, 2.2, k), THREE.MathUtils.lerp(-0.4, -2.4, k));
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max((tall ? 9.3 : 10.9) / (half * camera.aspect * freeW), THREE.MathUtils.lerp(7.4, 6, k) / (half * freeH));
    camera.position.set(Math.sin(round) * Math.cos(up) * dist, Math.sin(up) * dist, Math.cos(round) * Math.cos(up) * dist).add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (!ready) { ready = true; onReady(); }
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const size = () => { width = canvas.clientWidth || 1; height = canvas.clientHeight || 1; renderer.setSize(width, height, false); wake(); };
  const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || scrollY > innerHeight * 3) return; aimX = e.clientX / innerWidth - 0.5; aimY = e.clientY / innerHeight - 0.5; wake(); };
  addEventListener('pointermove', move);
  const sizes = new ResizeObserver(size); sizes.observe(canvas);
  size();
  // The labels are painted onto the drawers, so paint them again once the page font is in
  void document.fonts?.ready.then(() => { drawers.forEach((d) => { d.paint(-2); }); wake(); });

  return {
    set(v) { if (v !== away) { away = v; wake(); } },
    dispose() {
      cancelAnimationFrame(raf); sizes.disconnect(); removeEventListener('pointermove', move);
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const x = m.material as THREE.MeshStandardMaterial; x.map?.dispose(); x.dispose(); } });
      env.dispose(); pmrem.dispose(); renderer.dispose();
    },
  };
}
