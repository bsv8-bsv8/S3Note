import { base64ToBytes, bytesToBase64, bytesToUtf8, safeParseJson, utf8ToBytes } from './binary';
import { encodeBinaryField } from './connectClient';
import { normalizeOwnerPublicKeyHex, normalizeProfileId, normalizeStorageCatalogPlain, normalizeStorageProfilePlain, summarizeStorageProfile } from './storageProfile';
import type { CipherDecryptParams, CipherDecryptResult, CipherEncryptParams, CipherEncryptResult } from './protocol';
import type { StorageCatalogPlain, StorageProfilePlain } from './storageTypes';

export const STORAGE_CATALOG_TEXT = 'S3Note storage catalog';
export const STORAGE_PROFILE_TEXT = 'S3Note storage profile';
export const STORAGE_CATALOG_CONTENT_TYPE = 'application/vnd.s3note.storage-catalog+json;v=2';
export const STORAGE_PROFILE_CONTENT_TYPE = 'application/vnd.s3note.storage-profile+json;v=2';

const STORAGE_CATALOG_PREFIX = 's3note:storage-catalog:';
const STORAGE_PROFILE_PREFIX = 's3note:storage-profile:';

export interface SealedStorageRecord {
  v: 2;
  text: typeof STORAGE_CATALOG_TEXT | typeof STORAGE_PROFILE_TEXT;
  nonceBase64: string;
  cipherbytesBase64: string;
  createdAt: number;
  updatedAt: number;
}

export interface SealedStorageCipher {
  encrypt(params: CipherEncryptParams): Promise<CipherEncryptResult>;
  decrypt(params: CipherDecryptParams): Promise<CipherDecryptResult>;
}

export function storageCatalogKey(ownerPublicKeyHex: string): string {
  return `${STORAGE_CATALOG_PREFIX}${normalizeOwnerPublicKeyHex(ownerPublicKeyHex)}`;
}

export function storageProfileKey(ownerPublicKeyHex: string, profileId: string): string {
  return `${STORAGE_PROFILE_PREFIX}${normalizeOwnerPublicKeyHex(ownerPublicKeyHex)}:${profileId.trim().toLowerCase()}`;
}

export function encodeSealedStorageRecord(record: SealedStorageRecord): string {
  return JSON.stringify(record);
}

export function parseSealedStorageRecord(raw: string, expectedText?: SealedStorageRecord['text']): SealedStorageRecord | null {
  const parsed = safeParseJson<Partial<SealedStorageRecord>>(raw);
  if (
    !parsed ||
    parsed.v !== 2 ||
    (parsed.text !== STORAGE_CATALOG_TEXT && parsed.text !== STORAGE_PROFILE_TEXT) ||
    typeof parsed.nonceBase64 !== 'string' ||
    typeof parsed.cipherbytesBase64 !== 'string' ||
    typeof parsed.createdAt !== 'number' ||
    typeof parsed.updatedAt !== 'number'
  ) {
    return null;
  }
  if (expectedText && parsed.text !== expectedText) {
    return null;
  }
  try {
    base64ToBytes(parsed.nonceBase64);
    base64ToBytes(parsed.cipherbytesBase64);
  } catch {
    return null;
  }
  return {
    v: 2,
    text: parsed.text,
    nonceBase64: parsed.nonceBase64,
    cipherbytesBase64: parsed.cipherbytesBase64,
    createdAt: parsed.createdAt,
    updatedAt: parsed.updatedAt
  };
}

export function recordCipherResult(text: SealedStorageRecord['text'], result: CipherEncryptResult, now = Date.now()): SealedStorageRecord {
  return {
    v: 2,
    text,
    nonceBase64: bytesToBase64(result.nonce.bytes),
    cipherbytesBase64: bytesToBase64(result.cipherbytes.bytes),
    createdAt: now,
    updatedAt: now
  };
}

export function buildStorageCatalogCipherParams(connectSessionId: string, catalog: StorageCatalogPlain): CipherEncryptParams {
  const normalized = normalizeStorageCatalogPlain(catalog);
  return {
    connectSessionId,
    text: STORAGE_CATALOG_TEXT,
    contentType: STORAGE_CATALOG_CONTENT_TYPE,
    content: encodeBinaryField(utf8ToBytes(JSON.stringify(normalized)), STORAGE_CATALOG_CONTENT_TYPE)
  };
}

export function buildStorageProfileCipherParams(connectSessionId: string, profile: StorageProfilePlain): CipherEncryptParams {
  const normalized = normalizeStorageProfilePlain(profile);
  return {
    connectSessionId,
    text: STORAGE_PROFILE_TEXT,
    contentType: STORAGE_PROFILE_CONTENT_TYPE,
    content: encodeBinaryField(utf8ToBytes(JSON.stringify(normalized)), STORAGE_PROFILE_CONTENT_TYPE)
  };
}

export function parseStorageCatalogPlain(raw: string): StorageCatalogPlain {
  const parsed = safeParseJson<unknown>(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('storage_catalog_schema_invalid');
  }
  return normalizeStorageCatalogPlain(parsed as StorageCatalogPlain);
}

export function parseStorageProfilePlain(raw: string): StorageProfilePlain {
  const parsed = safeParseJson<unknown>(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('storage_profile_schema_invalid');
  }
  return normalizeStorageProfilePlain(parsed as StorageProfilePlain);
}

/**
 * The catalog only contains profile labels, provider types, timestamps, and the
 * active profile id. It deliberately stays plaintext so startup can select and
 * mount a profile with one cipher.decrypt call. Profile credentials remain
 * sealed in their individual records.
 *
 * A legacy sealed catalog at this key is not migrated: it fails this parser and
 * callers fall back to the first locally available profile record.
 */
export function readStorageCatalogPlain(ownerPublicKeyHex: string, storage: Storage = localStorage): StorageCatalogPlain | null {
  const raw = storage.getItem(storageCatalogKey(ownerPublicKeyHex));
  if (!raw) {
    return null;
  }
  try {
    return parseStorageCatalogPlain(raw);
  } catch {
    return null;
  }
}

export function writeStorageCatalogPlain(ownerPublicKeyHex: string, catalog: StorageCatalogPlain, storage: Storage = localStorage): StorageCatalogPlain {
  const normalized = normalizeStorageCatalogPlain(catalog);
  storage.setItem(storageCatalogKey(ownerPublicKeyHex), JSON.stringify(normalized));
  return normalized;
}

export function listOwnerStorageProfileIds(ownerPublicKeyHex: string, storage: Storage = localStorage): string[] {
  const owner = normalizeOwnerPublicKeyHex(ownerPublicKeyHex);
  const prefix = `${STORAGE_PROFILE_PREFIX}${owner}:`;
  const ids: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || !key.startsWith(prefix)) {
      continue;
    }
    const id = key.slice(prefix.length);
    try {
      const normalizedId = normalizeProfileId(id);
      const record = parseSealedStorageRecord(storage.getItem(key) ?? '', STORAGE_PROFILE_TEXT);
      if (record) {
        ids.push(normalizedId);
      }
    } catch {
      // Ignore unrelated or malformed localStorage entries.
    }
  }
  return ids.sort((left, right) => left.localeCompare(right));
}

export function readSealedStorageRecord(ownerPublicKeyHex: string, keyBuilder: (owner: string) => string, storage: Storage = localStorage): SealedStorageRecord | null {
  const raw = storage.getItem(keyBuilder(ownerPublicKeyHex));
  if (!raw) {
    return null;
  }
  return parseSealedStorageRecord(raw);
}

export function writeSealedStorageRecord(ownerPublicKeyHex: string, keyBuilder: (owner: string) => string, record: SealedStorageRecord, storage: Storage = localStorage): void {
  storage.setItem(keyBuilder(ownerPublicKeyHex), encodeSealedStorageRecord(record));
}

export function removeSealedStorageRecord(ownerPublicKeyHex: string, keyBuilder: (owner: string) => string, storage: Storage = localStorage): void {
  storage.removeItem(keyBuilder(ownerPublicKeyHex));
}

export async function decryptSealedStorageCatalog(
  decrypt: SealedStorageCipher['decrypt'],
  connectSessionId: string,
  record: SealedStorageRecord
): Promise<StorageCatalogPlain> {
  if (record.text !== STORAGE_CATALOG_TEXT) {
    throw new Error('cipher_text_mismatch');
  }
  const result = await decrypt({
    connectSessionId,
    text: record.text,
    nonce: encodeBinaryField(base64ToBytes(record.nonceBase64)),
    cipherbytes: encodeBinaryField(base64ToBytes(record.cipherbytesBase64))
  });
  assertContentType(result, STORAGE_CATALOG_TEXT, STORAGE_CATALOG_CONTENT_TYPE);
  return parseStorageCatalogPlain(bytesToUtf8(result.content.bytes));
}

export async function decryptSealedStorageProfile(
  decrypt: SealedStorageCipher['decrypt'],
  connectSessionId: string,
  record: SealedStorageRecord
): Promise<StorageProfilePlain> {
  if (record.text !== STORAGE_PROFILE_TEXT) {
    throw new Error('cipher_text_mismatch');
  }
  const result = await decrypt({
    connectSessionId,
    text: record.text,
    nonce: encodeBinaryField(base64ToBytes(record.nonceBase64)),
    cipherbytes: encodeBinaryField(base64ToBytes(record.cipherbytesBase64))
  });
  assertContentType(result, STORAGE_PROFILE_TEXT, STORAGE_PROFILE_CONTENT_TYPE);
  return parseStorageProfilePlain(bytesToUtf8(result.content.bytes));
}

export async function readCatalogForOwner(
  ownerPublicKeyHex: string,
  connectSessionId: string,
  cipher: SealedStorageCipher,
  storage: Storage = localStorage
): Promise<StorageCatalogPlain | null> {
  // The catalog is intentionally plaintext metadata: it contains only profile
  // ids/labels/provider kinds and the active id. Credentials remain in the
  // per-profile sealed records below.
  return readStorageCatalogPlain(ownerPublicKeyHex, storage);
}

export async function readProfileForOwner(
  ownerPublicKeyHex: string,
  profileId: string,
  connectSessionId: string,
  cipher: SealedStorageCipher,
  storage: Storage = localStorage
): Promise<StorageProfilePlain | null> {
  const raw = storage.getItem(storageProfileKey(ownerPublicKeyHex, profileId));
  if (!raw) {
    return null;
  }
  const record = parseSealedStorageRecord(raw, STORAGE_PROFILE_TEXT);
  if (!record) {
    return null;
  }
  return decryptSealedStorageProfile(cipher.decrypt, connectSessionId, record);
}

export async function commitStorageProfileChange(params: {
  ownerPublicKeyHex: string;
  connectSessionId: string;
  cipher: SealedStorageCipher;
  profile: StorageProfilePlain;
  catalog: StorageCatalogPlain;
  previousProfileId?: string | null;
  storage?: Storage;
}): Promise<StorageCatalogPlain> {
  const storage = params.storage ?? localStorage;
  const profileRecord = recordCipherResult(
    STORAGE_PROFILE_TEXT,
    await params.cipher.encrypt(buildStorageProfileCipherParams(params.connectSessionId, params.profile))
  );
  const catalog = normalizeStorageCatalogPlain(params.catalog);
  const profileKey = storageProfileKey(params.ownerPublicKeyHex, params.profile.id);
  const previousRaw = storage.getItem(profileKey);
  writeSealedStorageRecord(params.ownerPublicKeyHex, () => profileKey, profileRecord, storage);
  try {
    writeStorageCatalogPlain(params.ownerPublicKeyHex, catalog, storage);
  } catch (error) {
    if (previousRaw === null) storage.removeItem(profileKey);
    else storage.setItem(profileKey, previousRaw);
    throw error;
  }
  if (params.previousProfileId && params.previousProfileId !== params.profile.id) {
    try {
      storage.removeItem(storageProfileKey(params.ownerPublicKeyHex, params.previousProfileId));
    } catch {
      // Best effort cleanup only. Never roll back the newly committed profile here.
    }
  }
  return catalog;
}

export async function commitStorageCatalog(params: {
  ownerPublicKeyHex: string;
  connectSessionId: string;
  cipher: SealedStorageCipher;
  catalog: StorageCatalogPlain;
  storage?: Storage;
}): Promise<StorageCatalogPlain> {
  const storage = params.storage ?? localStorage;
  const catalog = normalizeStorageCatalogPlain(params.catalog);
  return writeStorageCatalogPlain(params.ownerPublicKeyHex, catalog, storage);
}

export function clearOwnerStorageCatalog(ownerPublicKeyHex: string, storage: Storage = localStorage): void {
  storage.removeItem(storageCatalogKey(ownerPublicKeyHex));
}

export function removeOwnerStorageProfile(ownerPublicKeyHex: string, profileId: string, storage: Storage = localStorage): void {
  storage.removeItem(storageProfileKey(ownerPublicKeyHex, profileId));
}

export function clearCatalogReferencedProfiles(
  ownerPublicKeyHex: string,
  catalog: StorageCatalogPlain | null,
  storage: Storage = localStorage
): void {
  if (!catalog) {
    clearOwnerStorageCatalog(ownerPublicKeyHex, storage);
    return;
  }
  clearOwnerStorageCatalog(ownerPublicKeyHex, storage);
  for (const profile of catalog.profiles) {
    storage.removeItem(storageProfileKey(ownerPublicKeyHex, profile.id));
  }
}

function assertContentType(result: CipherDecryptResult, expectedText: string, expectedContentType: string): void {
  if (result.contentType !== expectedContentType) {
    throw new Error('cipher_content_type_mismatch');
  }
  if (!expectedText) {
    throw new Error('cipher_text_missing');
  }
}
