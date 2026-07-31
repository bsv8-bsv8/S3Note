import { S3Client } from '@aws-sdk/client-s3';
import { createS3ObjectStore } from '../s3ObjectStore';
import { normalizePrefix } from '../objectPath';
import { normalizeProviderId, normalizeStorageProfilePlain } from '../storageProfile';
import type { ObjectStore, StorageProfilePlain } from '../storageTypes';

export type R2TokenKind = 'account-api-token' | 'user-api-token';

export function normalizeR2Endpoint(accountId: string, variant: 'default' | 'eu' | 'fedramp'): string {
  const suffix = variant === 'default' ? 'r2.cloudflarestorage.com' : `${variant}.r2.cloudflarestorage.com`;
  return `https://${accountId}.${suffix}`;
}

export function normalizeCloudflareR2Profile(input: StorageProfilePlain): StorageProfilePlain {
  const profile = normalizeStorageProfilePlain(input);
  if (normalizeProviderId(profile.providerId) !== 'cloudflare-r2') {
    throw new Error('storage_provider_id_invalid');
  }
  const connection = profile.connection as {
    accountId: string;
    endpointVariant: 'default' | 'eu' | 'fedramp';
    bucket: string;
    prefix: string;
  };
  return {
    ...profile,
    connection: {
      accountId: normalizeNonEmpty(connection.accountId, 'storage_r2_account_id_required'),
      endpointVariant: connection.endpointVariant,
      bucket: normalizeNonEmpty(connection.bucket, 'storage_bucket_required'),
      prefix: normalizePrefix(connection.prefix)
    }
  };
}

export function createCloudflareR2ObjectStore(profile: StorageProfilePlain): ObjectStore {
  const normalized = normalizeCloudflareR2Profile(profile);
  const connection = normalized.connection as {
    accountId: string;
    endpointVariant: 'default' | 'eu' | 'fedramp';
    bucket: string;
    prefix: string;
  };
  const client = new S3Client({
    region: 'auto',
    endpoint: normalizeR2Endpoint(connection.accountId, connection.endpointVariant),
    forcePathStyle: false,
    credentials: {
      accessKeyId: normalized.auth.accessKeyId,
      secretAccessKey: normalized.auth.secretAccessKey
    }
  });
  return createS3ObjectStore({
    client,
    providerLabel: `Cloudflare R2 (${normalized.providerMetadata?.r2TokenKind ?? 'access-key'})`,
    bucket: connection.bucket,
    rootPrefix: connection.prefix
  });
}

function normalizeNonEmpty(value: string, errorCode: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(errorCode);
  }
  return trimmed;
}
