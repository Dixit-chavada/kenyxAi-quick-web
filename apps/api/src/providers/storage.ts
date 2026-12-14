import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, resolve, sep } from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Config } from '../config.ts';
import type { ObjectStorage } from './types.ts';

/** Private files on disk. Nothing in this folder is ever served directly. */
export class LocalStorage implements ObjectStorage {
  readonly name = 'local';
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string): string {
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new Error('Storage key escapes the storage folder');
    return full;
  }
  async put(key: string, data: Buffer): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    await writeFile(temp, data);
    await rename(temp, target);
  }
  get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }
  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

/** Any S3-compatible private bucket (AWS S3, Cloudflare R2, MinIO). */
export class S3Storage implements ObjectStorage {
  readonly name = 's3';
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}
  async put(key: string, data: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: mimeType }),
    );
  }
  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error(`Empty object ${key}`);
    return Buffer.from(await res.Body.transformToByteArray());
  }
  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export function createStorage(c: Config, dataDir: string): ObjectStorage {
  if (c.OBJECT_STORAGE_PROVIDER === 'local') return new LocalStorage(resolve(dataDir, 'objects'));
  const client = new S3Client({
    region: c.OBJECT_STORAGE_REGION,
    endpoint: c.OBJECT_STORAGE_ENDPOINT,
    forcePathStyle: !!c.OBJECT_STORAGE_ENDPOINT,
    credentials: {
      accessKeyId: c.OBJECT_STORAGE_ACCESS_KEY!,
      secretAccessKey: c.OBJECT_STORAGE_SECRET_KEY ?? '',
    },
  });
  return new S3Storage(client, c.OBJECT_STORAGE_BUCKET!);
}
