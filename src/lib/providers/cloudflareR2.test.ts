import { describe, expect, it } from 'vitest';
import { normalizeCloudflareR2Profile, normalizeR2Endpoint } from './cloudflareR2';
import type { StorageProfilePlain } from '../storageTypes';

describe('Cloudflare R2 provider', () => {
  it('derives the supported account endpoint variants', () => {
    expect(normalizeR2Endpoint('account', 'default')).toBe('https://account.r2.cloudflarestorage.com');
    expect(normalizeR2Endpoint('account', 'eu')).toBe('https://account.eu.r2.cloudflarestorage.com');
  });

  it('normalizes account, bucket and prefix', () => {
    const profile: StorageProfilePlain = { v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'R2', providerId: 'cloudflare-r2', connection: { accountId: ' account ', endpointVariant: 'default', bucket: 'bucket', prefix: 'notes' }, auth: { kind: 'access-key', accessKeyId: 'access', secretAccessKey: 'secret' }, createdAt: 1, updatedAt: 1 };
    expect(normalizeCloudflareR2Profile(profile).connection).toEqual({ accountId: 'account', endpointVariant: 'default', bucket: 'bucket', prefix: 'notes/' });
  });
});
