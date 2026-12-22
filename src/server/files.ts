import { randomUUID } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { AppError, type ModelRef } from '../core/types.js';

export const MAX_IMAGE = 8 * 1024 * 1024, MAX_MODEL = 40 * 1024 * 1024;
const KEY = /^[a-z0-9][a-z0-9/._-]*$/;
export const validKey = (k: string) => k.length <= 200 && KEY.test(k) && !k.includes('..') && !k.includes('//');

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  glb: 'model/gltf-binary', stl: 'model/stl', obj: 'model/obj', step: 'model/step', wrl: 'model/vrml', '3mf': 'model/3mf',
};
/** Decided by our own extension, never by what the file store or the uploader says. */
export const typeOf = (key: string) => TYPES[key.slice(key.lastIndexOf('.') + 1)] ?? 'application/octet-stream';

const at = (d: Uint8Array, i: number, s: string) => { for (let k = 0; k < s.length; k++) if (d[i + k] !== s.charCodeAt(k)) return false; return true; };
export function imageExt(d: Uint8Array): 'jpg' | 'png' | 'webp' | 'gif' | null {
  if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return 'jpg';
  if (d[0] === 0x89 && at(d, 1, 'PNG\r\n\x1a\n')) return 'png';
  if (at(d, 0, 'GIF87a') || at(d, 0, 'GIF89a')) return 'gif';
  if (at(d, 0, 'RIFF') && at(d, 8, 'WEBP')) return 'webp';
  return null;
}
export function checkImage(d: Uint8Array, declared = ''): 'jpg' | 'png' | 'webp' | 'gif' {
  if (d.length > MAX_IMAGE) throw tooBig(MAX_IMAGE);
  const ext = imageExt(d), type = declared.split(';')[0]!.trim().toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!ext) throw new AppError('invalid', 'That is not a photo Partwall can use. Pick a JPEG, PNG, WebP or GIF.');
  if (type.startsWith('image/') && type !== TYPES[ext]) throw new AppError('invalid', `That file says it is ${type} but it is really ${TYPES[ext]}. Save it again and retry.`);
  return ext;
}

export const MODEL_FORMATS = ['obj', 'step', 'wrl', 'stl', 'glb', '3mf'] as const satisfies readonly ModelRef['format'][];
export function modelFormat(s: string): ModelRef['format'] | null {
  const f = s.toLowerCase().replace(/^\./, '').replace(/^stp$/, 'step').replace(/^vrml$/, 'wrl');
  return (MODEL_FORMATS as readonly string[]).includes(f) ? (f as ModelRef['format']) : null;
}
export function checkModel(d: Uint8Array, format: ModelRef['format']) {
  if (d.length > MAX_MODEL) throw tooBig(MAX_MODEL);
  const head = new TextDecoder('latin1').decode(d.subarray(0, 4096)).replace(/^\u00ef\u00bb\u00bf/, '').trimStart();
  const ok = {
    glb: () => at(d, 0, 'glTF'),
    '3mf': () => at(d, 0, 'PK\x03\x04'),
    step: () => head.startsWith('ISO-10303-21'),
    wrl: () => head.startsWith('#VRML'),
    stl: () => (d.length >= 84 && 84 + 50 * new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(80, true) === d.length) || /^solid\b[\s\S]*?\bfacet\b/.test(head),
    obj: () => !head.includes('\0') && /^(v|vn|vt|f|o|g|usemtl|mtllib|newmtl|endmtl)\s/m.test(head) && !head.startsWith('<'),
  }[format]();
  if (!ok) throw new AppError('invalid', `That does not look like a ${format.toUpperCase()} file.`);
}
export const newKey = (kind: 'images' | 'models', ext: string) => `${kind}/${randomUUID()}.${ext}`;
const tooBig = (max: number) => new AppError('invalid', `That file is too big. The limit is ${Math.floor(max / 1024 / 1024)} MB.`);

/** Reads a body but stops as soon as it is over the limit. */
export async function readCapped(r: Request | Response, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(r.headers.get('content-length') ?? 0) > max) throw tooBig(max);
  const chunks: Uint8Array[] = []; let n = 0;
  if (r.body) for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { n += c.length; if (n > max) throw tooBig(max); chunks.push(c); }
  const out = new Uint8Array(n); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
/** Raw body, or multipart with a "file" field. */
export async function readUpload(req: Request, max: number): Promise<{ data: Uint8Array; type: string; name: string }> {
  const type = req.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('multipart/form-data')) return { data: await readCapped(req, max), type, name: '' };
  const body = await readCapped(req, max + 64 * 1024);
  let file: FormDataEntryValue | null;
  try { file = (await new Response(body, { headers: { 'content-type': type } }).formData()).get('file'); } catch { throw new AppError('invalid', 'The upload was cut off. Try again.'); }
  if (!file || typeof file === 'string') throw new AppError('invalid', 'Send the file in a form field called "file".');
  if (file.size > max) throw tooBig(max);
  return { data: new Uint8Array(await file.arrayBuffer()), type: file.type, name: file.name };
}

const PRIVATE = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) PRIVATE.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(ip, bits, 'ipv6');
export const isPrivateIp = (ip: string) => PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** Fetch a product photo. Only real images come back, and catalog links may not point into the home network. */
export async function fetchImage(url: string, o: { allowPrivate?: boolean } = {}): Promise<{ data: Uint8Array; ext: string }> {
  const signal = AbortSignal.timeout(10_000);
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (!/^https?:$/.test(u.protocol)) throw new AppError('invalid', 'Pictures can only be fetched over http or https.');
    if (!o.allowPrivate) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      const ips = isIP(host) ? [host] : (await dnsLookup(host, { all: true })).map((a) => a.address);
      if (ips.some(isPrivateIp)) throw new AppError('invalid', 'That picture link points inside your own network.');
    }
    const r = await fetch(u, { redirect: 'manual', signal, headers: { accept: 'image/*' } });
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (next) { await r.body?.cancel(); u = new URL(next, u); continue; }
    if (!r.ok) throw new AppError('unavailable', `The picture could not be fetched (${r.status}).`);
    const data = await readCapped(r, MAX_IMAGE);
    return { data, ext: checkImage(data) };
  }
  throw new AppError('unavailable', 'The picture link redirects too many times.');
}
