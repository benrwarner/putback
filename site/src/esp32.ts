/** A small ESP32 dev board, modelled from boxes and cylinders. */
import * as THREE from 'three';
import { canvasTexture, mat, rounded, slab } from './kit3d';

const L = 5.4, W = 2.7, T = 0.12;

export function esp32() {
  const gold = mat(0xf2c14e, 0.26, 1), silver = mat(0xd5dde2, 0.28, 1), steel = mat(0xb9c3c9, 0.42, 1), black = mat(0x14171a, 0.55), mask = mat(0x0f3a52, 0.38, 0.15), tan = mat(0xb98f5d, 0.6);

  const board = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; board.add(o); return o;
  };
  const decal = (w: number, d: number, map: THREE.Texture, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6, depthWrite: false }));
    o.rotation.x = -Math.PI / 2; o.position.set(x, y, z); o.receiveShadow = true; board.add(o); return o;
  };

  // the circuit board, with four mounting holes
  const shape = rounded(L, W, 0.16) as THREE.Shape;
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { const h = new THREE.Path(); h.absarc(x * (L / 2 - 0.17), y * (W / 2 - 0.17), 0.085, 0, Math.PI * 2, true); shape.holes.push(h); }
  const pcb = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 16 });
  pcb.rotateX(-Math.PI / 2); pcb.translate(0, -T, 0);
  add(pcb, mask, 0, 0, 0);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(new THREE.TorusGeometry(0.105, 0.022, 8, 32).rotateX(Math.PI / 2), gold, x * (L / 2 - 0.17), 0, z * (W / 2 - 0.17));

  // header pins down both long edges
  const PINS = 15, pinX = (i: number) => -L / 2 + 0.55 + i * ((L - 1.1) / (PINS - 1));
  for (const z of [-1, 1]) {
    for (let i = 0; i < PINS; i++) {
      add(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 24), gold, pinX(i), 0.01, z * (W / 2 - 0.19));
      add(new THREE.ConeGeometry(0.07, 0.09, 20), silver, pinX(i), 0.06, z * (W / 2 - 0.19));
      add(new THREE.BoxGeometry(0.055, 0.55, 0.055), gold, pinX(i), -0.55, z * (W / 2 - 0.19));
    }
    add(slab(L - 0.9, 0.24, 0.24), black, 0, -T - 0.24, z * (W / 2 - 0.19));
  }

  // traces and lettering, painted on
  const PX = 260;
  const silk = canvasTexture(L * PX, W * PX, (c) => {
    const X = (x: number) => (x + L / 2) * PX, Z = (z: number) => (z + W / 2) * PX;
    c.strokeStyle = 'rgba(110,190,225,.30)'; c.lineWidth = 6; c.lineJoin = 'round'; c.lineCap = 'round';
    for (let i = 0; i < PINS; i++) for (const s of [-1, 1]) {
      const x = pinX(i), z = s * (W / 2 - 0.3), bend = ((i % 4) - 1.5) * 0.09;
      c.beginPath(); c.moveTo(X(x), Z(z)); c.lineTo(X(x), Z(z - s * (0.16 + (i % 3) * 0.07))); c.lineTo(X(x + bend), Z(z - s * (0.3 + (i % 3) * 0.07))); c.lineTo(X(x + bend), Z(s * 0.12)); c.stroke();
    }
    c.fillStyle = '#eef6f9'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 26px ui-monospace, Menlo, monospace';
    const top = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', 'GND', '13'];
    const bottom = ['VIN', 'GND', '23', '22', 'TX', 'RX', '21', '19', '18', '5', '17', '16', '4', '2', '15'];
    top.forEach((t, i) => c.fillText(t, X(pinX(i)), Z(-W / 2 + 0.38)));
    bottom.forEach((t, i) => c.fillText(t, X(pinX(i)), Z(W / 2 - 0.38)));
    c.font = '800 70px system-ui, sans-serif'; c.fillText('putback', X(-0.12), Z(0.55));
    c.font = '700 26px ui-monospace, Menlo, monospace'; c.fillText('SHELF 2 · BUCKET 1', X(-0.12), Z(0.76));
    c.fillText('BOOT', X(-1.9), Z(-0.64)); c.fillText('EN', X(-1.93), Z(0.66));
  });
  decal(L, W, silk, 0, 0.002, 0);

  // radio module: its own little board, a metal can and the aerial
  add(slab(2.0, 0.07, 1.5, 0.05), black, 1.5, 0, 0);
  add(slab(1.34, 0.24, 1.28, 0.09, 0.03), steel, 1.21, 0.07, 0);
  decal(1.2, 1.14, canvasTexture(480, 456, (c) => {
    c.fillStyle = '#2a353c'; c.textAlign = 'center';
    c.font = '800 104px system-ui, sans-serif'; c.fillText('ESP32', 240, 196);
    c.font = '600 40px ui-monospace, Menlo, monospace'; c.fillText('Wi-Fi · BLE', 240, 270); c.fillText('4 MB', 240, 326);
    c.beginPath(); c.arc(62, 62, 13, 0, Math.PI * 2); c.fill();
  }), 1.21, 0.312, 0);
  const aerial: [number, number][] = [[1.99, 0.55], [2.38, 0.55], [2.38, 0.33], [2.08, 0.33], [2.08, 0.11], [2.38, 0.11], [2.38, -0.11], [2.08, -0.11], [2.08, -0.33], [2.38, -0.33], [2.38, -0.55], [1.99, -0.55]];
  for (let i = 1; i < aerial.length; i++) {
    const [ax, az] = aerial[i - 1]!, [bx, bz] = aerial[i]!;
    add(new THREE.BoxGeometry(Math.abs(bx - ax) + 0.055, 0.012, Math.abs(bz - az) + 0.055), gold, (ax + bx) / 2, 0.076, (az + bz) / 2);
  }

  // USB-C socket
  add(slab(0.66, 0.2, 0.74, 0.09, 0.03), silver, -L / 2 + 0.2, 0, 0);
  add(slab(0.04, 0.1, 0.56, 0.008, 0.004), black, -L / 2 - 0.135, 0.05, 0);
  for (const z of [-0.19, 0.19]) add(slab(0.16, 0.008, 0.07, 0.02, 0.002), black, -L / 2 + 0.14, 0.2, z);
  // the two buttons
  for (const z of [-0.62, 0.62]) {
    add(slab(0.4, 0.13, 0.4, 0.05), silver, -2.2, 0, z);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 32), black, -2.2, 0.17, z);
  }
  // chips
  const chip = (x: number, z: number, w: number, d: number, legs: number) => {
    add(slab(w, 0.13, d, 0.02), black, x, 0.015, z);
    for (let i = 0; i < legs; i++) for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.045, 0.03, 0.11), silver, x - w / 2 + (w / legs) * (i + 0.5), 0.02, z + s * (d / 2 + 0.04));
    add(new THREE.CircleGeometry(0.03, 16).rotateX(-Math.PI / 2), steel, x - w / 2 + 0.09, 0.147, z + d / 2 - 0.09);
  };
  chip(-1.25, -0.25, 0.56, 0.56, 6);
  chip(-0.3, -0.3, 0.6, 0.36, 4);
  // little passives
  const part = (x: number, z: number, body: THREE.Material, turn = false) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); if (turn) g.rotation.y = Math.PI / 2; board.add(g);
    for (const [dx, m, w] of [[0, body, 0.11], [-0.08, silver, 0.055], [0.08, silver, 0.055]] as const) { const o = new THREE.Mesh(slab(w, 0.075, 0.11, 0.008, 0.008), m); o.position.x = dx; o.castShadow = o.receiveShadow = true; g.add(o); }
  };
  [[-1.72, -0.55], [-1.72, -0.34], [-1.72, 0.34], [-0.78, -0.62], [-0.78, -0.42], [0.2, -0.62]].forEach(([x, z], i) => part(x!, z!, i % 2 ? black : tan));
  [[-1.55, 0.2], [-1.3, 0.2], [-1.05, 0.2], [0.28, -0.15], [0.28, 0.08]].forEach(([x, z], i) => part(x!, z!, i % 2 ? tan : black, true));
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.26, 32), silver, -0.95, 0.13, 0.55);
  add(new THREE.CircleGeometry(0.16, 32, 0, Math.PI).rotateX(-Math.PI / 2), black, -0.95, 0.262, 0.55);
  // lights
  const led = (x: number, z: number, color: number) => { add(slab(0.16, 0.08, 0.1, 0.015), mat(color, 0.3, 0, { emissive: color, emissiveIntensity: 2.2 }), x, 0, z); const p = new THREE.PointLight(color, 0.25, 0.9); p.position.set(x, 0.16, z); board.add(p); };
  led(-1.72, 0.62, 0xff4d3d); led(0.25, 0.4, 0x39a8ff);

  return board;
}
