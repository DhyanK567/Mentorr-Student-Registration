import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { ServerEnv } from '../src/config/env.js';
import { createStorageAdapter, S3StorageAdapter } from '../src/storage/storageAdapter.js';

describe('S3StorageAdapter and STORAGE_DRIVER=s3', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws if STORAGE_DRIVER=s3 is missing S3 config', () => {
    const badEnv = { storageDriver: 's3' } as ServerEnv;
    expect(() => createStorageAdapter(badEnv)).toThrow(/S3 configuration is missing/);
  });

  it('saves private objects under photos/<uuid> and deletes them on rollback without public ACLs', async () => {
    const sendSpy = vi
      .spyOn(S3Client.prototype, 'send')
      .mockResolvedValue({} as never);

    const env = {
      storageDriver: 's3',
      s3: {
        bucket: 'mentorr-private-photos',
        region: 'auto',
        endpoint: 'https://example.r2.cloudflarestorage.com',
        accessKeyId: 'test-key-id',
        secretAccessKey: 'test-secret-key',
      },
    } as ServerEnv;

    const adapter = createStorageAdapter(env);
    expect(adapter).toBeInstanceOf(S3StorageAdapter);

    const key = await adapter.save(Buffer.from('jpeg-bytes'), '../evil/avatar.jpg', 'image/jpeg');
    expect(key).toBe('photos/avatar.jpg');
    expect(sendSpy).toHaveBeenCalledTimes(1);

    const putCmd = sendSpy.mock.calls[0][0] as PutObjectCommand;
    expect(putCmd).toBeInstanceOf(PutObjectCommand);
    expect(putCmd.input).toEqual({
      Bucket: 'mentorr-private-photos',
      Key: 'photos/avatar.jpg',
      Body: Buffer.from('jpeg-bytes'),
      ContentType: 'image/jpeg',
    });
    expect('ACL' in putCmd.input).toBe(false);

    await adapter.delete(key);
    expect(sendSpy).toHaveBeenCalledTimes(2);
    const delCmd = sendSpy.mock.calls[1][0] as DeleteObjectCommand;
    expect(delCmd).toBeInstanceOf(DeleteObjectCommand);
    expect(delCmd.input).toEqual({
      Bucket: 'mentorr-private-photos',
      Key: 'photos/avatar.jpg',
    });
  });
});
