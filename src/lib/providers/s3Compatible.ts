import { S3Client } from '@aws-sdk/client-s3';
import { createS3ObjectStore } from '../s3ObjectStore';
import { normalizePrefix } from '../objectPath';
import { normalizeProviderId, normalizeStorageProfilePlain } from '../storageProfile';
import type { ObjectStore, StorageProfilePlain } from '../storageTypes';

export function normalizeCompatibleS3Profile(input: StorageProfilePlain): StorageProfilePlain {
  const profile = normalizeStorageProfilePlain(input);
  if (normalizeProviderId(profile.providerId) !== 's3-compatible') {
    throw new Error('storage_provider_id_invalid');
  }
  const connection = profile.connection as {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    forcePathStyle: boolean;
  };
  const endpoint = normalizeHttpsEndpoint(connection.endpoint);
  return {
    ...profile,
    connection: {
      endpoint,
      region: normalizeNonEmpty(connection.region, 'storage_region_required'),
      bucket: normalizeNonEmpty(connection.bucket, 'storage_bucket_required'),
      prefix: normalizePrefix(connection.prefix),
      forcePathStyle: connection.forcePathStyle
    }
  };
}

export function createCompatibleS3ObjectStore(profile: StorageProfilePlain): ObjectStore {
  const normalized = normalizeCompatibleS3Profile(profile);
  const connection = normalized.connection as {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    forcePathStyle: boolean;
  };
  const client = new S3Client({
    region: connection.region,
    endpoint: connection.endpoint,
    forcePathStyle: connection.forcePathStyle,
    credentials: {
      accessKeyId: normalized.auth.accessKeyId,
      secretAccessKey: normalized.auth.secretAccessKey
    }
  });
  return createS3ObjectStore({
    client,
    providerLabel: 'S3 Compatible',
    bucket: connection.bucket,
    rootPrefix: connection.prefix
  });
}

function normalizeHttpsEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('storage_endpoint_invalid');
  }
  if (url.protocol !== 'https:') {
    throw new Error('storage_endpoint_https_required');
  }
  if (url.username || url.password) {
    throw new Error('storage_endpoint_credentials_not_allowed');
  }
  if (!url.hostname) {
    throw new Error('storage_endpoint_invalid');
  }
  return url.origin + url.pathname.replace(/\/$/, '');
}

function normalizeNonEmpty(value: string, errorCode: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(errorCode);
  }
  return trimmed;
}
