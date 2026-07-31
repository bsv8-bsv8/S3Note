export type ProviderId = 'cloudflare-r2' | 'aws-s3' | 's3-compatible';

export interface AccessKeyAuth {
  kind: 'access-key';
  accessKeyId: string;
  secretAccessKey: string;
}

export interface R2Connection {
  accountId: string;
  endpointVariant: 'default' | 'eu' | 'fedramp';
  bucket: string;
  prefix: string;
}

export interface AwsS3Connection {
  region: string;
  bucket: string;
  prefix: string;
}

export interface CompatibleS3Connection {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  forcePathStyle: boolean;
}

export interface StorageProfileSummary {
  id: string;
  label: string;
  providerId: ProviderId;
  createdAt: number;
  updatedAt: number;
}

export interface StorageProfilePlain {
  v: 2;
  id: string;
  label: string;
  providerId: ProviderId;
  connection: R2Connection | AwsS3Connection | CompatibleS3Connection;
  auth: AccessKeyAuth;
  providerMetadata?: {
    r2TokenKind?: 'account-api-token' | 'user-api-token';
  };
  createdAt: number;
  updatedAt: number;
}

export interface StorageCatalogPlain {
  v: 2;
  activeProfileId: string | null;
  profiles: StorageProfileSummary[];
  updatedAt: number;
}

export interface DirectoryFileEntry {
  kind: 'file';
  key: string;
  name: string;
  size: number;
  lastModified: string | null;
  etag: string | null;
}

export interface DirectoryPrefixEntry {
  kind: 'directory';
  key: string;
  name: string;
}

export interface DirectoryListing {
  prefix: string;
  parentPrefix: string;
  directories: DirectoryPrefixEntry[];
  files: DirectoryFileEntry[];
  markerKey: string | null;
}

export interface TreeObjectEntry {
  kind: 'directory-marker' | 'file';
  key: string;
  relativeKey: string;
  name: string;
  size: number;
  lastModified: string | null;
  etag: string | null;
}

export interface ObjectReadStream {
  stream: ReadableStream<Uint8Array>;
  contentLength: number | null;
}

export interface PutObjectOptions {
  objectName?: string;
  overwrite?: boolean;
  onProgress?: (progress: { loaded: number; total: number | null; progress: number | null }) => void;
  abortSignal?: AbortSignal;
}

export interface ObjectStore {
  readonly display: { providerLabel: string; bucket: string; rootPrefix: string };
  dispose: () => void;
  listDirectory(prefix: string, options?: { abortSignal?: AbortSignal }): Promise<DirectoryListing>;
  hasAnyObject(prefix: string, options?: { abortSignal?: AbortSignal }): Promise<boolean>;
  hasObject(key: string, options?: { abortSignal?: AbortSignal }): Promise<boolean>;
  iterateDirectoryTree(prefix: string, options?: { abortSignal?: AbortSignal }): AsyncIterable<TreeObjectEntry>;
  createDirectory(prefix: string, name: string, options?: { overwrite?: boolean; abortSignal?: AbortSignal }): Promise<string>;
  putObject(prefix: string, file: File, options?: PutObjectOptions): Promise<string>;
  getObjectStream(key: string, options?: { abortSignal?: AbortSignal }): Promise<ObjectReadStream>;
  getObjectBlob(key: string, options?: { abortSignal?: AbortSignal }): Promise<Blob>;
  deleteObject(key: string, options?: { abortSignal?: AbortSignal }): Promise<void>;
  deleteDirectoryMarker(key: string, options?: { abortSignal?: AbortSignal }): Promise<void>;
  copyObject(sourceKey: string, targetKey: string, options?: { abortSignal?: AbortSignal }): Promise<void>;
  probe(options?: { abortSignal?: AbortSignal }): Promise<void>;
}
