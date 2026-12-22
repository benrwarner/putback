import type { BlobDef, BlobStore, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { bool, explainNetwork, need, str } from '../storage/util.js';
import { checkKey, PROBE } from './common.js';

async function create(o: Options): Promise<BlobStore> {
  const endpoint = str(o, 'endpoint').replace(/\/+$/, '');
  if (endpoint && !(/^https?:\/\//i.test(endpoint) && URL.canParse(endpoint))) throw new AppError('invalid', 'The S3 address must start with http:// or https://.');
  const bucket = need(o, 'bucket', 'Bucket');
  const region = str(o, 'region', 'us-east-1');
  const accessKeyId = str(o, 'accessKeyId'), secretAccessKey = str(o, 'secretAccessKey');
  if (!accessKeyId !== !secretAccessKey) throw new AppError('invalid', 'Fill in both the access key and the secret key.');
  if (endpoint && !accessKeyId) throw new AppError('invalid', 'Fill in the access key and the secret key.');
  const prefix = str(o, 'prefix').replace(/^\/+|\/+$/g, '');
  const Key = (key: string) => (prefix ? `${prefix}/` : '') + checkKey(key);
  const at = endpoint || `Amazon S3 (${region})`;

  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region, forcePathStyle: bool(o, 'pathStyle', true), ...(endpoint && { endpoint }), ...(accessKeyId && { credentials: { accessKeyId, secretAccessKey } }),
    maxAttempts: 2, requestHandler: { connectionTimeout: 5000, requestTimeout: 60_000, throwOnRequestTimeout: true },
    // The newer default checksums are refused by B2, Garage and older MinIO
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });

  const explain = (e: unknown): unknown => {
    if (e instanceof AppError) return e;
    const { name = '', $metadata } = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    const status = $metadata?.httpStatusCode;
    const say = (m: string) => new AppError('unavailable', m);
    if (name === 'NoSuchBucket') return say(`There is no bucket called "${bucket}" at ${at}. Create it first, or check the name.`);
    if (name === 'InvalidAccessKeyId') return say(`${at} does not know that access key. Check it, or create a new one.`);
    if (name === 'SignatureDoesNotMatch') return say(`${at} did not accept the secret key. Check it for missing characters, and check that the region "${region}" is right.`);
    if (name === 'RequestTimeTooSkewed') return say('This machine\'s clock is wrong, so S3 refuses its requests. Turn on time sync (NTP).');
    if (name === 'AuthorizationHeaderMalformed' || name === 'PermanentRedirect' || status === 301) return say(`Bucket "${bucket}" is not in region "${region}". Set the region it was created in (R2 uses "auto", Garage uses "garage").`);
    if (status === 403) return say(`The access key may not read and write in bucket "${bucket}". Give it read, write and delete rights there.`);
    if (status === 507 || name === 'QuotaExceeded') return say(`Bucket "${bucket}" is full.`);
    if (status && status >= 500) return say(`${at} had a problem (HTTP ${status}). Try again in a moment.`);
    const net = explainNetwork(e, { name: 'the S3 server', at });
    if (net) return net;
    if (status === 404) return say(`${at} answered, but not like an S3 server. Check the address and port (MinIO's web console uses a different port).`);
    return e;
  };
  const wrap = <T>(p: Promise<T>) => p.catch((e) => { throw explain(e); });

  const store: BlobStore = {
    async put(key, data, contentType) { await wrap(s3.send(new PutObjectCommand({ Bucket: bucket, Key: Key(key), Body: data, ContentType: contentType, ContentLength: data.byteLength }))); },
    async get(key) {
      const cmd = new GetObjectCommand({ Bucket: bucket, Key: Key(key) });
      try {
        const r = await s3.send(cmd);
        return { data: await r.Body!.transformToByteArray(), contentType: r.ContentType ?? 'application/octet-stream' };
      } catch (e) {
        if ((e as Error).name === 'NoSuchKey') return null;
        throw explain(e);
      }
    },
    async delete(key) { await wrap(s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: Key(key) }))); },
    async ping() { await store.put(PROBE, new Uint8Array([111, 107]), 'text/plain'); await store.delete(PROBE); },
    async close() { s3.destroy(); },
  };
  return store;
}

export const s3: BlobDef = {
  id: 's3', label: 'S3 bucket', runs: 'cloud',
  description: 'MinIO, Garage, Cloudflare R2, Backblaze B2, Amazon S3 and others.',
  options: [
    { key: 'endpoint', label: 'Address', type: 'url', placeholder: 'http://192.168.1.5:9000', help: 'The S3 address, not the web console. Leave empty for Amazon.' },
    { key: 'bucket', label: 'Bucket', type: 'text', required: true, placeholder: 'partwall', help: 'It must already exist.' },
    { key: 'accessKeyId', label: 'Access key', type: 'text' },
    { key: 'secretAccessKey', label: 'Secret key', type: 'secret', help: 'Leave both keys empty only on Amazon, to use the machine\'s own role.' },
    { key: 'region', label: 'Region', type: 'text', default: 'us-east-1', help: 'R2 uses "auto", Garage uses "garage". MinIO accepts the default.' },
    { key: 'pathStyle', label: 'Bucket name in the path', type: 'boolean', default: true, help: 'Leave on for self-hosted servers. Turn off if your provider only accepts bucket.address.' },
    { key: 'prefix', label: 'Folder in the bucket', type: 'text', placeholder: 'partwall', help: 'Only needed when the bucket is shared with other things.' },
  ],
  create,
};
