import {
  AmbientLight, Box3, DirectionalLight, Group, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial,
  Vector3, WebGLRenderer, type Material, type MeshStandardMaterial, type Object3D, type Texture,
} from 'three';

const HOME = { yaw: 0.65, pitch: 0.5 };
const TURN_SECONDS = 14;

export function disposeTree(root: Object3D) {
  root.traverse((node) => {
    const mesh = node as Mesh;
    mesh.geometry?.dispose();
    for (const material of ([] as Material[]).concat(mesh.material ?? [])) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
      material.dispose();
    }
  });
}

/** Draws only when something changed. There is no running loop outside autoRotate. */
export class Viewer {
  /** Frames drawn so far. */
  frames = 0;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(28, 1, 0.01, 50);
  private headlight = new DirectionalLight(0xffffff, 1.1);
  private floor = new Mesh(new PlaneGeometry(8, 8), new ShadowMaterial({ opacity: 0.22 }));
  private model: Object3D | null = null;
  private radius = 0.5;
  private height = 1;
  private yaw = HOME.yaw;
  private pitch = HOME.pitch;
  private zoom = 1;
  private frame = 0;
  private turn = 0;
  private last = 0;
  private visible = true;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private off = new AbortController();
  private resizer: ResizeObserver;
  private watcher: IntersectionObserver;

  constructor(private box: HTMLElement, private canvas: HTMLCanvasElement, context: WebGL2RenderingContext, private onMoved: (moved: boolean) => void) {
    this.renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    const key = new DirectionalLight(0xffffff, 1.5);
    key.position.set(-1.2, 3, 1.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.5, far: 7 });
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.camera.add(this.headlight);
    this.headlight.position.set(0.6, 0.5, 1);
    this.scene.add(new HemisphereLight(0xffffff, 0xaab4ba, 1.5), new AmbientLight(0xffffff, 0.35), key, this.camera, this.floor);

    const { signal } = this.off;
    const on = <K extends keyof HTMLElementEventMap>(type: K, run: (e: HTMLElementEventMap[K]) => void, options = {}) =>
      box.addEventListener(type, run, { signal, ...options });
    on('pointerdown', this.down);
    on('pointermove', this.move);
    on('pointerup', this.up);
    on('pointercancel', this.up);
    on('keydown', this.key);
    on('dblclick', () => this.reset());
    // Plain scrolling belongs to the panel around us until the model has focus.
    on('wheel', (e) => {
      if (!e.ctrlKey && document.activeElement !== box) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    }, { passive: false });
    canvas.addEventListener('webglcontextrestored', () => { this.renderer.shadowMap.needsUpdate = true; this.invalidate(); }, { signal });
    document.addEventListener('visibilitychange', () => this.resume(), { signal });
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(box);
    this.watcher = new IntersectionObserver(([entry]) => { this.visible = !!entry?.isIntersecting; this.resume(); });
    this.watcher.observe(box);
  }

  show(object: Object3D, autoRotate: boolean) {
    const bounds = new Box3().setFromObject(object, true);
    const size = bounds.getSize(new Vector3());
    if (bounds.isEmpty() || !Number.isFinite(size.length()) || size.length() === 0) {
      disposeTree(object);
      throw new Error('The 3D file is empty.');
    }
    this.clear();
    const middle = bounds.getCenter(new Vector3());
    const holder = new Group();
    holder.add(object);
    object.position.sub(new Vector3(middle.x, bounds.min.y, middle.z));
    const scale = 1 / Math.max(size.x, size.y, size.z);
    holder.scale.setScalar(scale);
    this.radius = (Math.hypot(size.x, size.z) / 2) * scale;
    this.height = size.y * scale;
    holder.traverse((node) => {
      const mesh = node as Mesh;
      mesh.castShadow = true;
      for (const material of ([] as Material[]).concat(mesh.material ?? [])) {
        // There is no environment map to reflect, so full metal would be black.
        const standard = material as MeshStandardMaterial;
        if (standard.isMeshStandardMaterial) { standard.metalness = Math.min(standard.metalness, 0.25); standard.roughness = Math.max(standard.roughness, 0.4); }
      }
    });
    this.model = holder;
    this.scene.add(holder);
    this.renderer.shadowMap.needsUpdate = true;
    this.reset();
    this.setAutoRotate(autoRotate);
  }

  setAutoRotate(on: boolean) {
    this.turn = on && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 2 * Math.PI : 0;
    this.last = 0;
    this.invalidate();
  }

  reset() {
    Object.assign(this, HOME);
    this.zoom = 1;
    this.turn = 0;
    this.onMoved(false);
    this.invalidate();
  }

  invalidate() {
    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  }

  dispose() {
    this.off.abort();
    this.resizer.disconnect();
    this.watcher.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.clear();
    disposeTree(this.scene);
    this.scene.traverse((node) => (node as DirectionalLight).shadow?.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private clear() {
    if (!this.model) return;
    this.scene.remove(this.model);
    disposeTree(this.model);
    this.model = null;
  }

  private resume() {
    this.last = 0;
    if (this.turn > 0) this.invalidate();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.box;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Drawn at once, because resizing clears the canvas.
    cancelAnimationFrame(this.frame);
    this.draw(performance.now());
  }

  private draw = (now: number) => {
    this.frame = 0;
    if (!this.model) return;
    if (this.turn > 0) {
      if (document.hidden || !this.visible) return;
      const step = Math.min(this.turn, this.last ? (Math.min(now - this.last, 100) / 1000) * ((2 * Math.PI) / TURN_SECONDS) : 0);
      this.last = now;
      this.yaw += step;
      this.turn -= step;
      if (this.turn > 1e-6) this.invalidate();
      else this.turn = 0;
    }
    this.place();
    this.renderer.render(this.scene, this.camera);
    this.frames++;
  };

  /** Puts the camera as close as it can be while a full turn of the part still fits. */
  private place() {
    const back = new Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const sin = Math.sin(HOME.pitch), cos = Math.cos(HOME.pitch);
    let distance = 0;
    for (const y of [-this.height / 2, this.height / 2]) {
      for (let i = 0; i < 16; i++) {
        const side = Math.cos((i * Math.PI) / 8) * this.radius, front = Math.sin((i * Math.PI) / 8) * this.radius;
        const near = y * sin + front * cos, up = y * cos - front * sin;
        distance = Math.max(distance, near + Math.max(Math.abs(up) / tan, Math.abs(side) / (tan * this.camera.aspect)));
      }
    }
    const middle = new Vector3(0, this.height / 2, 0);
    this.camera.position.copy(middle).addScaledVector(back, (distance * 1.12) / this.zoom);
    this.camera.lookAt(middle);
  }

  private orbit(yaw: number, pitch: number) {
    this.turn = 0;
    this.yaw += yaw;
    this.pitch = Math.min(1.5, Math.max(-1.3, this.pitch + pitch));
    this.onMoved(true);
    this.invalidate();
  }

  private zoomBy(factor: number) {
    this.turn = 0;
    this.zoom = Math.min(6, Math.max(0.6, this.zoom * factor));
    this.onMoved(true);
    this.invalidate();
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.box.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.pinch = this.spread();
  };

  private move = (e: PointerEvent) => {
    const from = this.pointers.get(e.pointerId);
    if (!from) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    from.x = e.clientX;
    from.y = e.clientY;
    if (this.pointers.size === 1) { if (dx || dy) this.orbit(-dx * 0.01, dy * 0.01); return; }
    const spread = this.spread();
    if (this.pinch && spread) this.zoomBy(spread / this.pinch);
    this.pinch = spread;
  };

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.pinch = this.spread();
  };

  private spread() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private key = (e: KeyboardEvent) => {
    if (e.target !== this.box || e.altKey || e.ctrlKey || e.metaKey) return;
    const step = Math.PI / 12;
    const act = ({
      ArrowLeft: () => this.orbit(-step, 0), ArrowRight: () => this.orbit(step, 0),
      ArrowUp: () => this.orbit(0, step), ArrowDown: () => this.orbit(0, -step),
      '+': () => this.zoomBy(1.2), '=': () => this.zoomBy(1.2), '-': () => this.zoomBy(1 / 1.2),
      Home: () => this.reset(), 0: () => this.reset(),
    } as Record<string, () => void>)[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };
}
