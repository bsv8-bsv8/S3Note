import { describe, expect, it } from 'vitest';
import { getStorageProvider, listStorageProviders } from './storageProvider';

describe('storage provider registry', () => {
  it('registers all supported providers', () => {
    expect(listStorageProviders().map(provider => provider.providerId).sort()).toEqual(['aws-s3', 'cloudflare-r2', 's3-compatible']);
  });

  it('exposes provider-specific required fields', () => {
    expect(getStorageProvider('cloudflare-r2').fields.map(field => field.key)).toContain('accountId');
    expect(getStorageProvider('s3-compatible').fields.map(field => field.key)).toContain('endpoint');
    expect(getStorageProvider('aws-s3').fields.map(field => field.key)).toContain('region');
  });
});
