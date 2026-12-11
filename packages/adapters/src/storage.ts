import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand, CreateBucketCommand } from '@aws-sdk/client-s3';

/**
 * Private object storage. Files are never public: they are served only through
 * short-lived signed URLs issued by the API after a permission check.
 * Objects are immutable — a new upload is a new key.
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<{ sha256: string }>;
  get(key: string): Promise<{ body: Buffer; contentType: string }>;
  delete(key: string): Promise<void>;
}

const SAFE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,400}$/;
function assertKey(key: string) {
  if (!SAFE_KEY.test(key) || key.includes('..')) throw new Error('Invalid storage key');
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Local filesystem storage for development without MinIO. */
export class LocalFsStorage implements ObjectStorage {
  private readonly root: string;
  constructor(root: string) { this.root = resolve(root); }
  private path(key: string) {
    assertKey(key);
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return p;
  }
  async put(key: string, body: Buffer, contentType: string) {
    const p = this.path(key);
    try { await stat(p); throw new Error('Objects are immutable; use a new key'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    await mkdir(dirname(p), { recursive: true, mode: 0o700 });
    await writeFile(p, body, { mode: 0o600, flag: 'wx' });
    await writeFile(`${p}.meta`, JSON.stringify({ contentType }), { mode: 0o600 });
    return { sha256: sha(body) };
  }
  async get(key: string) {
    const p = this.path(key);
    const body = await readFile(p);
    const meta = JSON.parse(await readFile(`${p}.meta`, 'utf8').catch(() => '{}')) as { contentType?: string };
    return { body, contentType: meta.contentType ?? 'application/octet-stream' };
  }
  async delete(key: string) { const p = this.path(key); await rm(p, { force: true }); await rm(`${p}.meta`, { force: true }); }
}

/** S3-compatible storage (MinIO locally, any S3 provider in production). Server-side encryption requested. */
export class S3Storage implements ObjectStorage {
  private readonly s3: S3Client;
  constructor(private readonly bucket: string, cfg: { endpoint?: string; region: string; accessKeyId: string; secretAccessKey: string }) {
    this.s3 = new S3Client({
      endpoint: cfg.endpoint, region: cfg.region, forcePathStyle: true,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
  }
  private ready: Promise<void> | null = null;
  async ensureBucket() {
    try { await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket })); }
    catch { await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket })); }
  }
  async put(key: string, body: Buffer, contentType: string) {
    assertKey(key);
    this.ready ??= this.ensureBucket().catch((e) => { this.ready = null; throw e; });
    await this.ready;
    // Keys are random UUID paths, so an object is never overwritten (immutability)
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
    return { sha256: sha(body) };
  }
  async get(key: string) {
    assertKey(key);
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const body = Buffer.from(await r.Body!.transformToByteArray());
    return { body, contentType: r.ContentType ?? 'application/octet-stream' };
  }
  async delete(key: string) { assertKey(key); await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })); }
}

export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): ObjectStorage {
  const driver = (env.STORAGE_DRIVER ?? 's3').toLowerCase();
  if (driver === 'local') {
    if (env.NODE_ENV === 'production') throw new Error('STORAGE_DRIVER=local is not allowed in production');
    return new LocalFsStorage(env.STORAGE_LOCAL_DIR ?? './.storage');
  }
  const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`${k} is required for S3 storage`); return v; };
  return new S3Storage(need('S3_BUCKET'), { endpoint: env.S3_ENDPOINT, region: env.S3_REGION ?? 'us-east-1', accessKeyId: need('S3_ACCESS_KEY'), secretAccessKey: need('S3_SECRET_KEY') });
}
