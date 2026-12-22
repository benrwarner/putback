import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LoadingManager, Mesh, MeshPhongMaterial, type Material, type Object3D } from 'three';
import type { ModelRef } from '../../../src/core/types.js';
import type { StepReply } from './step.worker.js';

/** A model file must be self-contained: never fetch what it points at. */
const manager = new LoadingManager();
manager.setURLModifier((url) => (/^(data|blob):/.test(url) ? url : 'data:,'));

const plain = () => new MeshPhongMaterial({ color: 0x8b98a0, specular: 0x222222, shininess: 30, side: DoubleSide });

function step(data: ArrayBuffer, signal: AbortSignal): Promise<Object3D> {
  return new Promise((resolve, reject) => {
    // One worker per file: ending it is the only way to give the wasm memory back.
    const worker = new Worker(new URL('./step.worker.ts', import.meta.url), { type: 'module' });
    const finish = (act: () => void) => { clearTimeout(timer); worker.terminate(); signal.removeEventListener('abort', abort); act(); };
    const abort = () => finish(() => reject(new DOMException('Aborted', 'AbortError')));
    const fail = () => finish(() => reject(new Error('This STEP file could not be read.')));
    const timer = setTimeout(fail, 90_000);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort);
    worker.onerror = fail;
    worker.onmessage = ({ data: reply }: MessageEvent<StepReply>) => {
      if (!reply.ok) return fail();
      finish(() => {
        const group = new Group();
        for (const part of reply.groups) {
          const geometry = new BufferGeometry();
          geometry.setAttribute('position', new BufferAttribute(part.position, 3));
          if (part.normal.length === part.position.length) geometry.setAttribute('normal', new BufferAttribute(part.normal, 3));
          else geometry.computeVertexNormals();
          const material = plain();
          material.color.setRGB(...part.color);
          group.add(new Mesh(geometry, material));
        }
        resolve(group);
      });
    };
    worker.postMessage(data, [data]);
  });
}

/** EasyEDA writes its materials inside the .obj, which OBJLoader ignores. */
async function obj(text: string): Promise<{ object: Object3D; zUp: boolean }> {
  const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
  const materials = new Map<string, MeshPhongMaterial>();
  let current: MeshPhongMaterial | undefined;
  const geometry: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [word, ...rest] = line.trim().split(/\s+/);
    if (word === 'newmtl') materials.set(rest.join(' '), (current = plain()));
    else if (word === 'endmtl') current = undefined;
    else if (current && word === 'Kd') current.color.copy(new Color().setRGB(+rest[0]!, +rest[1]!, +rest[2]!, 'srgb'));
    else if (current && (word === 'd' || word === 'Tr')) {
      const opacity = word === 'd' ? +rest[0]! : 1 - +rest[0]!;
      if (opacity > 0 && opacity < 1) { current.opacity = opacity; current.transparent = true; }
    } else if (word !== 'mtllib' && !/^(K[ase]|Ns|Ni|illum|map_)/.test(word ?? '')) geometry.push(line);
  }
  const object = new OBJLoader(manager).parse(geometry.join('\n'));
  const fallback = plain();
  object.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: Material) => { const found = materials.get(m.name) ?? fallback; m.dispose(); return found; };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return { object, zUp: materials.size > 0 };
}

export async function loadModel(src: string, format: ModelRef['format'], signal: AbortSignal): Promise<Object3D> {
  const response = await fetch(src, { signal });
  if (!response.ok) throw new Error('The 3D file is missing.');
  const data = await response.arrayBuffer();
  let object: Object3D;
  let zUp = true;
  switch (format) {
    case 'step': object = await step(data, signal); break;
    case 'obj': ({ object, zUp } = await obj(new TextDecoder().decode(data))); break;
    case 'wrl': {
      const { VRMLLoader } = await import('three/examples/jsm/loaders/VRMLLoader.js');
      object = new VRMLLoader(manager).parse(new TextDecoder().decode(data), '');
      break;
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      const geometry = new STLLoader(manager).parse(data);
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      object = new Mesh(geometry, plain());
      break;
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
      object = new ThreeMFLoader(manager).parse(data);
      // Files without a colour come out pure white, which loses every edge.
      object.traverse((node) => {
        for (const m of ([] as MeshPhongMaterial[]).concat(((node as Mesh).material as MeshPhongMaterial) ?? [])) if (m.color?.getHex() === 0xffffff) m.color.set(0x8b98a0);
      });
      break;
    }
    case 'glb': {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      object = (await new GLTFLoader(manager).parseAsync(data, '')).scene;
      zUp = false;
      break;
    }
    default: throw new Error('This kind of 3D file is not supported.');
  }
  const root = new Group();
  root.add(object);
  if (zUp) object.rotation.x = -Math.PI / 2;
  return root;
}
