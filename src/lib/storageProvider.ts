import { createAwsS3ObjectStore, normalizeAwsS3Profile } from './providers/awsS3';
import { createCloudflareR2ObjectStore, normalizeCloudflareR2Profile } from './providers/cloudflareR2';
import { createCompatibleS3ObjectStore, normalizeCompatibleS3Profile } from './providers/s3Compatible';
import { normalizeProviderId } from './storageProfile';
import type { ObjectStore, ProviderId, StorageProfilePlain } from './storageTypes';

export interface ProviderFieldOption {
  value: string;
  label: string;
}

export interface ProviderFieldDescriptor {
  key: string;
  label: string;
  kind: 'text' | 'password' | 'select' | 'checkbox';
  required?: boolean;
  placeholder?: string;
  options?: ProviderFieldOption[];
}

export interface StorageProviderDescriptor {
  providerId: ProviderId;
  label: string;
  description: string;
  fields: ProviderFieldDescriptor[];
  normalizeProfile(input: StorageProfilePlain): StorageProfilePlain;
  createObjectStore(profile: StorageProfilePlain): ObjectStore;
}

export const STORAGE_PROVIDER_REGISTRY: Record<ProviderId, StorageProviderDescriptor> = {
  'cloudflare-r2': {
    providerId: 'cloudflare-r2',
    label: 'Cloudflare R2',
    description: 'R2 access key based storage with account id derived endpoint.',
    fields: [
      { key: 'label', label: 'Profile label', kind: 'text', required: true },
      { key: 'r2TokenKind', label: 'Token source', kind: 'select', required: true, options: [
        { value: 'account-api-token', label: 'Account API token' },
        { value: 'user-api-token', label: 'User API token' }
      ] },
      { key: 'accountId', label: 'Account ID', kind: 'text', required: true },
      { key: 'bucket', label: 'Bucket', kind: 'text', required: true },
      { key: 'prefix', label: 'Prefix', kind: 'text', placeholder: 'optional/', required: false },
      { key: 'accessKeyId', label: 'Access Key ID', kind: 'text', required: true },
      { key: 'secretAccessKey', label: 'Secret Access Key', kind: 'password', required: true }
    ],
    normalizeProfile: normalizeCloudflareR2Profile,
    createObjectStore: createCloudflareR2ObjectStore
  },
  'aws-s3': {
    providerId: 'aws-s3',
    label: 'AWS S3',
    description: 'Standard AWS S3 access with region scoped endpoint resolution.',
    fields: [
      { key: 'label', label: 'Profile label', kind: 'text', required: true },
      { key: 'region', label: 'Region', kind: 'text', required: true },
      { key: 'bucket', label: 'Bucket', kind: 'text', required: true },
      { key: 'prefix', label: 'Prefix', kind: 'text', placeholder: 'optional/', required: false },
      { key: 'accessKeyId', label: 'Access Key ID', kind: 'text', required: true },
      { key: 'secretAccessKey', label: 'Secret Access Key', kind: 'password', required: true }
    ],
    normalizeProfile: normalizeAwsS3Profile,
    createObjectStore: createAwsS3ObjectStore
  },
  's3-compatible': {
    providerId: 's3-compatible',
    label: 'S3 Compatible',
    description: 'HTTPS S3 compatible services with explicit endpoint and path style.',
    fields: [
      { key: 'label', label: 'Profile label', kind: 'text', required: true },
      { key: 'endpoint', label: 'Endpoint', kind: 'text', required: true, placeholder: 'https://storage.example.com' },
      { key: 'region', label: 'Region', kind: 'text', required: true },
      { key: 'bucket', label: 'Bucket', kind: 'text', required: true },
      { key: 'prefix', label: 'Prefix', kind: 'text', placeholder: 'optional/', required: false },
      { key: 'forcePathStyle', label: 'Force path style', kind: 'checkbox' },
      { key: 'accessKeyId', label: 'Access Key ID', kind: 'text', required: true },
      { key: 'secretAccessKey', label: 'Secret Access Key', kind: 'password', required: true }
    ],
    normalizeProfile: normalizeCompatibleS3Profile,
    createObjectStore: createCompatibleS3ObjectStore
  }
};

export function listStorageProviders(): StorageProviderDescriptor[] {
  return Object.values(STORAGE_PROVIDER_REGISTRY);
}

export function getStorageProvider(providerId: ProviderId): StorageProviderDescriptor {
  const provider = STORAGE_PROVIDER_REGISTRY[normalizeProviderId(providerId)];
  if (!provider) {
    throw new Error('storage_provider_id_invalid');
  }
  return provider;
}

export function createObjectStore(profile: StorageProfilePlain): ObjectStore {
  return getStorageProvider(profile.providerId).createObjectStore(profile);
}
