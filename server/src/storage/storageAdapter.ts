import fs from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { SERVER_ROOT, type ServerEnv } from '../config/env.js';

export interface StorageAdapter {
  save(buffer: Buffer, filename: string, contentType: string): Promise<string>;
  delete(reference: string): Promise<void>;
}

/**
 * Stores photos on local disk under ./storage/photos (outside any static/public folder).
 * Returns a relative reference key, never a public URL.
 */
export class LocalDiskStorage implements StorageAdapter {
  private readonly photosDir: string;

  constructor(baseDir: string = path.resolve(SERVER_ROOT, 'storage/photos')) {
    this.photosDir = path.resolve(baseDir);
  }

  async save(buffer: Buffer, filename: string): Promise<string> {
    const safeName = path.basename(filename);
    await fs.mkdir(this.photosDir, { recursive: true });
    const targetPath = path.join(this.photosDir, safeName);
    await fs.writeFile(targetPath, buffer);
    return `photos/${safeName}`;
  }

  async delete(reference: string): Promise<void> {
    const safeName = path.basename(reference);
    const targetPath = path.join(this.photosDir, safeName);
    await fs.unlink(targetPath).catch(() => {});
  }
}

/**
 * Stores photos in a private S3-compatible bucket (AWS S3 / Cloudflare R2)
 * without public ACLs. Returns the object key, never a public URL.
 */
export class S3StorageAdapter implements StorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: NonNullable<ServerEnv['s3']>) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async save(buffer: Buffer, filename: string, contentType: string): Promise<string> {
    const safeName = path.basename(filename);
    const key = `photos/${safeName}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );
    return key;
  }

  async delete(reference: string): Promise<void> {
    const safeName = path.basename(reference);
    const key = `photos/${safeName}`;
    await this.client
      .send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      )
      .catch(() => {});
  }
}

export function createStorageAdapter(env: ServerEnv): StorageAdapter {
  if (env.storageDriver === 's3') {
    if (!env.s3) {
      throw new Error('S3 configuration is missing when STORAGE_DRIVER=s3');
    }
    return new S3StorageAdapter(env.s3);
  }
  return new LocalDiskStorage();
}
