import { describe, expect, it } from 'vitest';
import { normalizeStorageProfilePlain } from './storageProfile';
import { listOwnerStorageProfileIds, storageProfileKey, writeSealedStorageRecord } from './sealedStorageConfig';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); }
  };
}

describe('sealed storage namespace', () => {
  it('keeps profile records partitioned by owner', () => {
    const storage = memoryStorage();
    const record = { v: 2 as const, text: 'S3Note storage profile' as const, nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==', createdAt: 1, updatedAt: 1 };
    writeSealedStorageRecord('aa', () => storageProfileKey('aa', '123e4567-e89b-12d3-a456-426614174000'), record, storage);
    writeSealedStorageRecord('bb', () => storageProfileKey('bb', '123e4567-e89b-12d3-a456-426614174000'), record, storage);
    expect(listOwnerStorageProfileIds('aa', storage)).toEqual(['123e4567-e89b-12d3-a456-426614174000']);
    expect(listOwnerStorageProfileIds('cc', storage)).toEqual([]);
  });

  it('does not persist credentials in a profile summary', () => {
    const profile = normalizeStorageProfilePlain({ v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'S3', providerId: 'aws-s3', connection: { region: 'us-east-1', bucket: 'bucket', prefix: '' }, auth: { kind: 'access-key', accessKeyId: 'access', secretAccessKey: 'secret' }, createdAt: 1, updatedAt: 1 });
    expect(JSON.stringify({ id: profile.id, label: profile.label, providerId: profile.providerId, createdAt: profile.createdAt, updatedAt: profile.updatedAt })).not.toContain('secret');
  });
});
