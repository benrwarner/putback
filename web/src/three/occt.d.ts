declare module 'occt-import-js' {
  interface Mesh {
    color?: [number, number, number];
    brep_faces: { first: number; last: number; color: [number, number, number] | null }[];
    attributes: { position: { array: number[] }; normal?: { array: number[] } };
    index: { array: number[] };
  }
  interface Reader { ReadStepFile(content: Uint8Array, params: Record<string, string | number> | null): { success: boolean; meshes: Mesh[] } }
  export default function occt(options: { locateFile: (path: string) => string }): Promise<Reader>;
}
