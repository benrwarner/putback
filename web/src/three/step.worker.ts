import occt from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';

/** One draw call per colour, however many faces the file has. Colours are linear RGB. */
export interface StepGroup { color: [number, number, number]; position: Float32Array; normal: Float32Array }
export type StepReply = { ok: true; groups: StepGroup[] } | { ok: false };

const post = (reply: StepReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const reader = await occt({ locateFile: () => wasmUrl });
    const result = reader.ReadStepFile(new Uint8Array(event.data), {
      linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.003, angularDeflection: 0.6,
    });
    if (!result.success || !result.meshes.length) return post({ ok: false });
    const groups = new Map<string, { color: [number, number, number]; position: number[]; normal: number[] }>();
    for (const mesh of result.meshes) {
      const p = mesh.attributes.position.array, q = mesh.attributes.normal?.array, index = mesh.index.array;
      for (const face of mesh.brep_faces) {
        const color = face.color ?? mesh.color ?? [0.3, 0.33, 0.36];
        const key = color.map((v) => v.toFixed(3)).join();
        let group = groups.get(key);
        if (!group) groups.set(key, (group = { color, position: [], normal: [] }));
        for (let i = face.first * 3; i < (face.last + 1) * 3; i++) {
          const v = index[i]! * 3;
          group.position.push(p[v]!, p[v + 1]!, p[v + 2]!);
          if (q) group.normal.push(q[v]!, q[v + 1]!, q[v + 2]!);
        }
      }
    }
    const out = [...groups.values()].map((g) => ({ color: g.color, position: new Float32Array(g.position), normal: new Float32Array(g.normal) }));
    post({ ok: true, groups: out }, out.flatMap((g) => [g.position.buffer, g.normal.buffer]));
  } catch {
    post({ ok: false });
  }
};
