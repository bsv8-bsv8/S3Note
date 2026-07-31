import { describe, expect, it } from 'vitest';
import { normalizeStorageCatalogPlain, normalizeStorageProfilePlain } from './storageProfile';
import { commitStorageProfileChange, readCatalogForOwner, storageProfileKey, writeStorageCatalogPlain } from './sealedStorageConfig';

describe('storage profiles', () => {
  it('keeps credentials out of catalog summaries', () => {
    const profile = normalizeStorageProfilePlain({ v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'Test', providerId: 'aws-s3', connection: { region: 'us-east-1', bucket: 'bucket', prefix: '' }, auth: { kind: 'access-key', accessKeyId: 'AKIA', secretAccessKey: 'secret' }, createdAt: 1, updatedAt: 2 });
    const catalog = normalizeStorageCatalogPlain({ v: 2, activeProfileId: profile.id, profiles: [{ id: profile.id, label: profile.label, providerId: profile.providerId, createdAt: profile.createdAt, updatedAt: profile.updatedAt }], updatedAt: 2 });
    expect(JSON.stringify(catalog)).not.toContain('secret');
    expect(catalog.activeProfileId).toBe(profile.id);
  });
  it('round trips the plaintext catalog independently from sealed profiles', async () => {
    const storage = new Map<string, string>();
    const adapter: Storage = { get length() { return storage.size; }, clear: () => storage.clear(), getItem: key => storage.get(key) ?? null, key: index => [...storage.keys()][index] ?? null, removeItem: key => { storage.delete(key); }, setItem: (key, value) => { storage.set(key, value); } };
    const catalog = { v: 2 as const, activeProfileId: null, profiles: [], updatedAt: 5 };
    writeStorageCatalogPlain('abcd', catalog, adapter);
    await expect(readCatalogForOwner('abcd', 'session', { encrypt: async () => { throw new Error('unused'); }, decrypt: async () => { throw new Error('unused'); } }, adapter)).resolves.toEqual(catalog);
  });
  it('keeps the previous sealed profile when catalog persistence fails', async () => {
    const values = new Map<string, string>();
    const adapter: Storage = {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: key => values.get(key) ?? null,
      key: index => [...values.keys()][index] ?? null,
      removeItem: key => { values.delete(key); },
      setItem: (key, value) => { if (key.startsWith('s3note:storage-catalog:')) throw new Error('catalog_write_failed'); values.set(key, value); }
    };
    const oldRecord = JSON.stringify({ v: 2, text: 'S3Note storage profile', nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==', createdAt: 1, updatedAt: 1 });
    values.set(storageProfileKey('abcd', '123e4567-e89b-12d3-a456-426614174000'), oldRecord);
    const profile = normalizeStorageProfilePlain({ v: 2, id: '123e4567-e89b-12d3-a456-426614174000', label: 'Updated', providerId: 'aws-s3', connection: { region: 'us-east-1', bucket: 'bucket', prefix: '' }, auth: { kind: 'access-key', accessKeyId: 'AKIA', secretAccessKey: 'new-secret' }, createdAt: 1, updatedAt: 2 });
    const catalog = normalizeStorageCatalogPlain({ v: 2, activeProfileId: profile.id, profiles: [{ id: profile.id, label: profile.label, providerId: profile.providerId, createdAt: 1, updatedAt: 2 }], updatedAt: 2 });
    const binary = (value: number) => ({ $type: 'binary' as const, bytes: new Uint8Array([value]).buffer });
    const cipher = { encrypt: async () => ({ nonce: binary(3), cipherbytes: binary(4) }), decrypt: async () => { throw new Error('unused'); } };
    await expect(commitStorageProfileChange({ ownerPublicKeyHex: 'abcd', connectSessionId: 'session', cipher, profile, catalog, storage: adapter })).rejects.toThrow('catalog_write_failed');
    expect(values.get(storageProfileKey('abcd', profile.id))).toBe(oldRecord);
  });
});
