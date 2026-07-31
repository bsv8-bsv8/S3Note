import { describe, expect, it } from 'vitest';
import { normalizeCompatibleS3Profile } from './s3Compatible';
import type { StorageProfilePlain } from '../storageTypes';

const makeProfile = (endpoint: string): StorageProfilePlain => ({ v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'Compatible', providerId: 's3-compatible', connection: { endpoint, region: 'us-east-1', bucket: 'bucket', prefix: '', forcePathStyle: true }, auth: { kind: 'access-key', accessKeyId: 'access', secretAccessKey: 'secret' }, createdAt: 1, updatedAt: 1 });

describe('S3-compatible provider', () => {
  it('normalizes an HTTPS endpoint while preserving path style', () => {
    expect(normalizeCompatibleS3Profile(makeProfile('https://storage.example.com/api/')).connection).toEqual({ endpoint: 'https://storage.example.com/api', region: 'us-east-1', bucket: 'bucket', prefix: '', forcePathStyle: true });
  });

  it('rejects endpoint credentials and non-HTTPS endpoints', () => {
    expect(() => normalizeCompatibleS3Profile(makeProfile('http://storage.example.com'))).toThrow('storage_endpoint_https_required');
    expect(() => normalizeCompatibleS3Profile(makeProfile('https://user:pass@storage.example.com'))).toThrow('storage_endpoint_credentials_not_allowed');
  });
});
