import { AppError } from '../core/types.js';

/** Keys are made by the server, but this is what stands between a bad key and the rest of the disk. */
export function checkKey(key: string): string {
  if (key.length > 200 || !/^[a-z0-9][a-z0-9/._-]*$/.test(key) || key.includes('..') || key.split('/').some((s) => s === '' || s === '.')) throw new AppError('invalid', 'That is not a valid file name.');
  return key;
}

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  glb: 'model/gltf-binary', stl: 'model/stl', obj: 'model/obj', step: 'model/step', wrl: 'model/vrml', '3mf': 'model/3mf', json: 'application/json',
};
/** Folders have no place for a content type. It follows from the extension; when it does not, it is kept in `<key>~type` (~ cannot occur in a key). */
export const typeFor = (key: string): string => TYPES[key.slice(key.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
export const TYPE_SUFFIX = '~type';
export const PROBE = 'partwall-check.txt';
