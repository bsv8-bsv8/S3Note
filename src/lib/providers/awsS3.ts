import { S3Client } from '@aws-sdk/client-s3';
import { createS3ObjectStore } from '../s3ObjectStore';
import { normalizePrefix } from '../objectPath';
import { normalizeProviderId, normalizeStorageProfilePlain } from '../storageProfile';
import type { ObjectStore, StorageProfilePlain } from '../storageTypes';

export function normalizeAwsS3Profile(input: StorageProfilePlain): StorageProfilePlain {
  const profile = normalizeStorageProfilePlain(input);
  if (normalizeProviderId(profile.providerId) !== 'aws-s3') {
    throw new Error('storage_provider_id_invalid');
  }
  const connection = profile.connection as { region: string; bucket: string; prefix: string };
  return {
    ...profile,
    connection: {
      region: normalizeNonEmpty(connection.region, 'storage_region_required'),
      bucket: normalizeNonEmpty(connection.bucket, 'storage_bucket_required'),
      prefix: normalizePrefix(connection.prefix)
    }
  };
}

export function createAwsS3ObjectStore(profile: StorageProfilePlain): ObjectStore {
  const normalized = normalizeAwsS3Profile(profile);
  const connection = normalized.connection as { region: string; bucket: string; prefix: string };
  const client = new S3Client({
    region: connection.region,
    credentials: {
      accessKeyId: normalized.auth.accessKeyId,
      secretAccessKey: normalized.auth.secretAccessKey
    }
  });
  return createS3ObjectStore({
    client,
    providerLabel: 'AWS S3',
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
