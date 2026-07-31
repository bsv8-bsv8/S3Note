import { normalizePrefix } from './objectPath';
import type {
  ProviderId,
  StorageCatalogPlain,
  StorageProfilePlain,
  StorageProfileSummary
} from './storageTypes';

const PROFILE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeProfileId(id: string): string {
  const trimmed = id.trim();
  if (!PROFILE_ID_PATTERN.test(trimmed)) {
    throw new Error('storage_profile_id_invalid');
  }
  return trimmed.toLowerCase();
}

export function normalizeProfileLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) {
    throw new Error('storage_profile_label_required');
  }
  if (trimmed.length > 120) {
    throw new Error('storage_profile_label_too_long');
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('storage_profile_label_control_character');
  }
  return trimmed;
}

export function normalizeProviderId(providerId: string): ProviderId {
  if (providerId === 'cloudflare-r2' || providerId === 'aws-s3' || providerId === 's3-compatible') {
    return providerId;
  }
  throw new Error('storage_provider_id_invalid');
}

export function normalizeOwnerPublicKeyHex(ownerPublicKeyHex: string): string {
  const trimmed = ownerPublicKeyHex.trim();
  if (!/^[0-9a-f]+$/i.test(trimmed)) {
    throw new Error('owner_public_key_hex_invalid');
  }
  return trimmed.toLowerCase();
}

export function normalizeStorageProfileSummary(summary: StorageProfileSummary): StorageProfileSummary {
  return {
    id: normalizeProfileId(summary.id),
    label: normalizeProfileLabel(summary.label),
    providerId: normalizeProviderId(summary.providerId),
    createdAt: assertTimestamp(summary.createdAt, 'createdAt'),
    updatedAt: assertTimestamp(summary.updatedAt, 'updatedAt')
  };
}

export function normalizeStorageCatalogPlain(input: StorageCatalogPlain): StorageCatalogPlain {
  if (input.v !== 2) {
    throw new Error('storage_catalog_version_invalid');
  }
  const profiles = input.profiles.map((summary) => normalizeStorageProfileSummary(summary));
  const activeProfileId = input.activeProfileId ? normalizeProfileId(input.activeProfileId) : null;
  if (activeProfileId && !profiles.some((profile) => profile.id === activeProfileId)) {
    throw new Error('storage_catalog_active_profile_missing');
  }
  profiles.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  return {
    v: 2,
    activeProfileId,
    profiles,
    updatedAt: assertTimestamp(input.updatedAt, 'updatedAt')
  };
}

export function normalizeStorageProfilePlain(input: StorageProfilePlain): StorageProfilePlain {
  if (input.v !== 2) {
    throw new Error('storage_profile_version_invalid');
  }
  const id = normalizeProfileId(input.id);
  const label = normalizeProfileLabel(input.label);
  const providerId = normalizeProviderId(input.providerId);
  const auth = normalizeAccessKeyAuth(input.auth);
  const createdAt = assertTimestamp(input.createdAt, 'createdAt');
  const updatedAt = assertTimestamp(input.updatedAt, 'updatedAt');
  const connection = normalizeConnection(providerId, input.connection);
  const normalized: StorageProfilePlain = {
    v: 2,
    id,
    label,
    providerId,
    connection,
    auth,
    createdAt,
    updatedAt
  };
  if (input.providerMetadata && input.providerMetadata.r2TokenKind) {
    if (input.providerMetadata.r2TokenKind !== 'account-api-token' && input.providerMetadata.r2TokenKind !== 'user-api-token') {
      throw new Error('storage_r2_token_kind_invalid');
    }
    normalized.providerMetadata = {
      r2TokenKind: input.providerMetadata.r2TokenKind
    };
  }
  return normalized;
}

export function summarizeStorageProfile(profile: StorageProfilePlain): StorageProfileSummary {
  return {
    id: profile.id,
    label: profile.label,
    providerId: profile.providerId,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt
  };
}

export function normalizeRootPrefix(prefix: string): string {
  return normalizePrefix(prefix);
}

function normalizeAccessKeyAuth(auth: StorageProfilePlain['auth']): StorageProfilePlain['auth'] {
  if (!auth || auth.kind !== 'access-key') {
    throw new Error('storage_access_key_auth_required');
  }
  const accessKeyId = normalizeSecretField(auth.accessKeyId, 'storage_access_key_id_required');
  const secretAccessKey = normalizeSecretField(auth.secretAccessKey, 'storage_secret_access_key_required');
  return {
    kind: 'access-key',
    accessKeyId,
    secretAccessKey
  };
}

function normalizeConnection(providerId: ProviderId, connection: StorageProfilePlain['connection']): StorageProfilePlain['connection'] {
  switch (providerId) {
    case 'cloudflare-r2':
      return normalizeR2Connection(connection);
    case 'aws-s3':
      return normalizeAwsConnection(connection);
    case 's3-compatible':
      return normalizeCompatibleConnection(connection);
    default:
      throw new Error('storage_provider_id_invalid');
  }
}

function normalizeR2Connection(connection: StorageProfilePlain['connection']): StorageProfilePlain['connection'] {
  const candidate = connection as { accountId?: unknown; endpointVariant?: unknown; bucket?: unknown; prefix?: unknown };
  if (typeof candidate.accountId !== 'string' || typeof candidate.bucket !== 'string' || typeof candidate.prefix !== 'string') {
    throw new Error('storage_r2_connection_invalid');
  }
  if (candidate.endpointVariant !== 'default' && candidate.endpointVariant !== 'eu' && candidate.endpointVariant !== 'fedramp') {
    throw new Error('storage_r2_endpoint_variant_invalid');
  }
  return {
    accountId: normalizeNonEmpty(candidate.accountId, 'storage_r2_account_id_required'),
    endpointVariant: candidate.endpointVariant,
    bucket: normalizeNonEmpty(candidate.bucket, 'storage_bucket_required'),
    prefix: normalizePrefix(candidate.prefix)
  };
}

function normalizeAwsConnection(connection: StorageProfilePlain['connection']): StorageProfilePlain['connection'] {
  const candidate = connection as { region?: unknown; bucket?: unknown; prefix?: unknown };
  if (typeof candidate.region !== 'string' || typeof candidate.bucket !== 'string' || typeof candidate.prefix !== 'string') {
    throw new Error('storage_aws_connection_invalid');
  }
  return {
    region: normalizeNonEmpty(candidate.region, 'storage_region_required'),
    bucket: normalizeNonEmpty(candidate.bucket, 'storage_bucket_required'),
    prefix: normalizePrefix(candidate.prefix)
  };
}

function normalizeCompatibleConnection(connection: StorageProfilePlain['connection']): StorageProfilePlain['connection'] {
  const candidate = connection as {
    endpoint?: unknown;
    region?: unknown;
    bucket?: unknown;
    prefix?: unknown;
    forcePathStyle?: unknown;
  };
  if (
    typeof candidate.endpoint !== 'string' ||
    typeof candidate.region !== 'string' ||
    typeof candidate.bucket !== 'string' ||
    typeof candidate.prefix !== 'string' ||
    typeof candidate.forcePathStyle !== 'boolean'
  ) {
    throw new Error('storage_compatible_connection_invalid');
  }
  return {
    endpoint: normalizeNonEmpty(candidate.endpoint, 'storage_endpoint_required'),
    region: normalizeNonEmpty(candidate.region, 'storage_region_required'),
    bucket: normalizeNonEmpty(candidate.bucket, 'storage_bucket_required'),
    prefix: normalizePrefix(candidate.prefix),
    forcePathStyle: candidate.forcePathStyle
  };
}

function normalizeSecretField(value: string, errorCode: string): string {
  if (typeof value !== 'string') {
    throw new Error(errorCode);
  }
  if (!value.trim()) {
    throw new Error(errorCode);
  }
  if (value !== value.trim()) {
    throw new Error(errorCode);
  }
  return value;
}

function normalizeNonEmpty(value: string, errorCode: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(errorCode);
  }
  return trimmed;
}

function assertTimestamp(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`storage_${field}_invalid`);
  }
  return value;
}
