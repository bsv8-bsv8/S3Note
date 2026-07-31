import { describe, expect, it } from 'vitest';
import { normalizeAwsS3Profile } from './awsS3';
import type { StorageProfilePlain } from '../storageTypes';

const profile: StorageProfilePlain = { v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'AWS', providerId: 'aws-s3', connection: { region: ' us-east-1 ', bucket: 'bucket', prefix: 'notes' }, auth: { kind: 'access-key', accessKeyId: 'access', secretAccessKey: 'secret' }, createdAt: 1, updatedAt: 1 };

describe('AWS S3 provider', () => {
  it('normalizes region and prefix without changing the provider shape', () => {
    const normalized = normalizeAwsS3Profile(profile);
    expect(normalized.connection).toEqual({ region: 'us-east-1', bucket: 'bucket', prefix: 'notes/' });
  });
});
