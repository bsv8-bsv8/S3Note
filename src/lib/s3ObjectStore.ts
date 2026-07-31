import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type ListObjectsV2CommandOutput
} from '@aws-sdk/client-s3';
import { assertValidName, buildPrefixFromSegments, getParentPrefix, normalizePrefix } from './objectPath';
import type { DirectoryListing, ObjectReadStream, ObjectStore, PutObjectOptions, TreeObjectEntry } from './storageTypes';

const MEBIBYTE = 1024 * 1024;
const SINGLE_UPLOAD_LIMIT = 100 * MEBIBYTE;
const MIN_MULTIPART_PART_SIZE = 16 * MEBIBYTE;
const MAX_MULTIPART_PARTS = 10_000;

export interface S3ObjectStoreParams {
  client: S3Client;
  providerLabel: string;
  bucket: string;
  rootPrefix: string;
}

export function createS3ObjectStore(params: S3ObjectStoreParams): ObjectStore {
  const rootPrefix = normalizePrefix(params.rootPrefix);
  let disposed = false;
  const display = {
    providerLabel: params.providerLabel,
    bucket: params.bucket,
    rootPrefix
  };

  return {
    display,

    dispose(): void {
      if (disposed) return;
      disposed = true;
      params.client.destroy();
    },

    async listDirectory(prefix: string, options = {}): Promise<DirectoryListing> {
      const safePrefix = normalizePrefix(prefix);
      const fullPrefix = `${rootPrefix}${safePrefix}`;
      const directories = new Map<string, { kind: 'directory'; key: string; name: string }>();
      const files = new Map<string, DirectoryListing['files'][number]>();
      let markerKey: string | null = null;
      let continuationToken: string | undefined;

      do {
        options.abortSignal?.throwIfAborted();
        const page = await params.client.send(
          new ListObjectsV2Command({
            Bucket: params.bucket,
            Prefix: fullPrefix,
            Delimiter: '/',
            ContinuationToken: continuationToken
          }),
          options.abortSignal ? { abortSignal: options.abortSignal } : undefined
        );
        mergeDirectoryListingPage(fullPrefix, page, directories, files, (value) => {
          markerKey = value;
        });
        continuationToken = page.NextContinuationToken ?? undefined;
      } while (continuationToken);

      return {
        prefix: safePrefix,
        parentPrefix: getParentPrefix(safePrefix),
        directories: [...directories.values()].sort((left, right) => left.name.localeCompare(right.name)),
        files: [...files.values()].sort((left, right) => left.name.localeCompare(right.name)),
        markerKey
      };
    },

    async hasAnyObject(prefix: string, options = {}): Promise<boolean> {
      const safePrefix = normalizePrefix(prefix);
      options.abortSignal?.throwIfAborted();
      const response = await params.client.send(
        new ListObjectsV2Command({
          Bucket: params.bucket,
          Prefix: `${rootPrefix}${safePrefix}`,
          MaxKeys: 1
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
      return Boolean((response.Contents?.length ?? 0) > 0 || (response.CommonPrefixes?.length ?? 0) > 0);
    },

    async hasObject(key: string, options = {}): Promise<boolean> {
      assertKeyInRoot(rootPrefix, key);
      options.abortSignal?.throwIfAborted();
      try {
        await params.client.send(
          new HeadObjectCommand({ Bucket: params.bucket, Key: key }),
          options.abortSignal ? { abortSignal: options.abortSignal } : undefined
        );
        return true;
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        const name = (error as { name?: string }).name;
        if (status === 404 || name === 'NotFound' || name === 'NoSuchKey') return false;
        throw error;
      }
    },

    async *iterateDirectoryTree(prefix: string, options = {}): AsyncIterable<TreeObjectEntry> {
      const safePrefix = normalizePrefix(prefix);
      const fullPrefix = `${rootPrefix}${safePrefix}`;
      let continuationToken: string | undefined;

      do {
        options.abortSignal?.throwIfAborted();
        const page = await params.client.send(
          new ListObjectsV2Command({
            Bucket: params.bucket,
            Prefix: fullPrefix,
            ContinuationToken: continuationToken
          }),
          options.abortSignal ? { abortSignal: options.abortSignal } : undefined
        );
        for (const entry of page.Contents ?? []) {
          const key = entry.Key ?? '';
          if (!key || !key.startsWith(fullPrefix)) {
            continue;
          }
          const local = key.slice(fullPrefix.length);
          if (!local) {
            continue;
          }
          yield {
            kind: local.endsWith('/') && (entry.Size ?? 0) === 0 ? 'directory-marker' : 'file',
            key,
            relativeKey: local,
            name: local.replace(/\/$/, ''),
            size: entry.Size ?? 0,
            lastModified: entry.LastModified?.toISOString() ?? null,
            etag: entry.ETag ?? null
          };
        }
        continuationToken = page.NextContinuationToken ?? undefined;
      } while (continuationToken);
    },

    async createDirectory(prefix: string, name: string, options = {}): Promise<string> {
      const safePrefix = normalizePrefix(prefix);
      const key = buildPrefixFromSegments(`${rootPrefix}${safePrefix}`, [name]);
      options.abortSignal?.throwIfAborted();
      await params.client.send(
        new PutObjectCommand({
          Bucket: params.bucket,
          Key: key,
          Body: new Uint8Array(0),
          ContentType: 'application/x-directory',
          ...(options.overwrite === false ? { IfNoneMatch: '*' } : {})
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
      return key;
    },

    async putObject(prefix: string, file: File, options: PutObjectOptions = {}): Promise<string> {
      const safePrefix = normalizePrefix(prefix);
      const objectName = assertValidName(options.objectName ?? file.name);
      const key = `${rootPrefix}${safePrefix}${objectName}`;
      options.abortSignal?.throwIfAborted();

      if (file.size <= SINGLE_UPLOAD_LIMIT) {
        const body = await blobToBytes(file);
        options.abortSignal?.throwIfAborted();
        await params.client.send(
          new PutObjectCommand({
          Bucket: params.bucket,
          Key: key,
          Body: body,
          ContentType: file.type || 'application/octet-stream',
          ...(options.overwrite === false ? { IfNoneMatch: '*' } : {})
          }),
          options.abortSignal ? { abortSignal: options.abortSignal } : undefined
        );
        options.onProgress?.({ loaded: file.size, total: file.size, progress: 1 });
        return key;
      }

      await uploadFileMultipart(params.client, params.bucket, key, file, options);
      return key;
    },

    async getObjectStream(key: string, options = {}): Promise<ObjectReadStream> {
      assertKeyInRoot(rootPrefix, key);
      options.abortSignal?.throwIfAborted();
      const response = await params.client.send(
        new GetObjectCommand({
          Bucket: params.bucket,
          Key: key
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
      const body = response.Body as unknown;
      if (!body) {
        throw new Error('object_body_unavailable');
      }
      if (body instanceof ReadableStream) {
        return { stream: body, contentLength: response.ContentLength ?? null };
      }
      const streamMethod = (body as { transformToWebStream?: unknown }).transformToWebStream;
      if (typeof streamMethod === 'function') {
        return { stream: streamMethod.call(body) as ReadableStream<Uint8Array>, contentLength: response.ContentLength ?? null };
      }
      throw new Error('object_body_unavailable');
    },

    async getObjectBlob(key: string, options = {}): Promise<Blob> {
      const { stream } = await this.getObjectStream(key, options);
      return readObjectStreamAsBlob(stream, options.abortSignal);
    },

    async deleteObject(key: string, options = {}): Promise<void> {
      assertKeyInRoot(rootPrefix, key);
      options.abortSignal?.throwIfAborted();
      await params.client.send(
        new DeleteObjectCommand({
          Bucket: params.bucket,
          Key: key
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
    },

    async deleteDirectoryMarker(key: string, options = {}): Promise<void> {
      await this.deleteObject(key, options);
    },

    async copyObject(sourceKey: string, targetKey: string, options = {}): Promise<void> {
      assertKeyInRoot(rootPrefix, sourceKey);
      assertKeyInRoot(rootPrefix, targetKey);
      options.abortSignal?.throwIfAborted();
      await params.client.send(new CopyObjectCommand({
        Bucket: params.bucket,
        CopySource: `${params.bucket}/${encodeURIComponent(sourceKey).replace(/%2F/g, '/')}`,
        Key: targetKey
      }), options.abortSignal ? { abortSignal: options.abortSignal } : undefined);
    },

    async probe(options = {}): Promise<void> {
      options.abortSignal?.throwIfAborted();
      await params.client.send(
        new ListObjectsV2Command({
          Bucket: params.bucket,
          Prefix: rootPrefix,
          MaxKeys: 1
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
    }
  };
}

function assertKeyInRoot(rootPrefix: string, key: string): void {
  if (!key || (rootPrefix && !key.startsWith(rootPrefix))) {
    throw new Error('object_key_outside_root');
  }
  const relative = rootPrefix ? key.slice(rootPrefix.length) : key;
  if (relative.includes('\\') || relative.split('/').some(segment => segment === '..' || segment === '.')) {
    throw new Error('object_key_outside_root');
  }
}

async function uploadFileMultipart(
  client: S3Client,
  bucket: string,
  key: string,
  file: File,
  options: PutObjectOptions
): Promise<void> {
  const partSize = Math.max(MIN_MULTIPART_PART_SIZE, Math.ceil(file.size / MAX_MULTIPART_PARTS));
  const created = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      ContentType: file.type || 'application/octet-stream'
    }),
    options.abortSignal ? { abortSignal: options.abortSignal } : undefined
  );
  if (!created.UploadId) {
    throw new Error('multipart_upload_id_missing');
  }

  const parts: Array<{ ETag: string; PartNumber: number }> = [];
  try {
    for (let offset = 0, partNumber = 1; offset < file.size; offset += partSize, partNumber += 1) {
      options.abortSignal?.throwIfAborted();
      const bytes = await blobToBytes(file.slice(offset, Math.min(offset + partSize, file.size)));
      options.abortSignal?.throwIfAborted();
      const result = await client.send(
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: created.UploadId,
          PartNumber: partNumber,
          Body: bytes,
          ContentLength: bytes.byteLength
        }),
        options.abortSignal ? { abortSignal: options.abortSignal } : undefined
      );
      if (!result.ETag) {
        throw new Error('multipart_part_etag_missing_check_bucket_cors');
      }
      parts.push({ ETag: result.ETag, PartNumber: partNumber });
      const loaded = Math.min(offset + bytes.byteLength, file.size);
      options.onProgress?.({ loaded, total: file.size, progress: loaded / file.size });
    }
    await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: created.UploadId,
        MultipartUpload: { Parts: parts },
        ...(options.overwrite === false ? { IfNoneMatch: '*' } : {})
      }),
      options.abortSignal ? { abortSignal: options.abortSignal } : undefined
    );
    options.onProgress?.({ loaded: file.size, total: file.size, progress: 1 });
  } catch (error) {
    try {
      await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: created.UploadId }));
    } catch {
      // Preserve the original upload error; aborting is only best effort.
    }
    throw error;
  }
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error('file_read_failed'));
      reader.onload = () => {
        if (!(reader.result instanceof ArrayBuffer)) {
          reject(new Error('file_read_failed'));
          return;
        }
        resolve(new Uint8Array(reader.result));
      };
      reader.readAsArrayBuffer(blob);
    });
  }
  throw new Error('file_array_buffer_unavailable');
}

async function readObjectStreamAsBlob(stream: ReadableStream<Uint8Array>, abortSignal?: AbortSignal): Promise<Blob> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  const cancelReader = (): void => {
    void reader.cancel(abortSignal?.reason).catch(() => undefined);
  };
  abortSignal?.addEventListener('abort', cancelReader, { once: true });
  try {
    while (true) {
      abortSignal?.throwIfAborted();
      const result = await reader.read();
      if (result.done) break;
      if (result.value) chunks.push(result.value);
    }
    abortSignal?.throwIfAborted();
    return new Blob(chunks.map(chunk => chunk.slice().buffer as ArrayBuffer));
  } catch (error) {
    if (abortSignal?.aborted) {
      try { await reader.cancel(abortSignal.reason); } catch { /* preserve cancellation */ }
    }
    throw error;
  } finally {
    abortSignal?.removeEventListener('abort', cancelReader);
    reader.releaseLock();
  }
}

function mergeDirectoryListingPage(
  fullPrefix: string,
  page: ListObjectsV2CommandOutput,
  directories: Map<string, { kind: 'directory'; key: string; name: string }>,
  files: Map<string, DirectoryListing['files'][number]>,
  setMarkerKey: (value: string | null) => void
): void {
  for (const prefix of page.CommonPrefixes ?? []) {
    const key = prefix.Prefix ?? '';
    if (!key || !key.startsWith(fullPrefix)) {
      continue;
    }
    const local = key.slice(fullPrefix.length).replace(/\/$/, '');
    if (!local) {
      continue;
    }
    directories.set(key, {
      kind: 'directory',
      key,
      name: local
    });
  }
  for (const entry of page.Contents ?? []) {
    const key = entry.Key ?? '';
    if (!key || !key.startsWith(fullPrefix)) {
      continue;
    }
    const local = key.slice(fullPrefix.length);
    if (!local) {
      setMarkerKey(key);
      continue;
    }
    files.set(key, {
      kind: 'file',
      key,
      name: local.replace(/\/$/, ''),
      size: entry.Size ?? 0,
      lastModified: entry.LastModified?.toISOString() ?? null,
      etag: entry.ETag ?? null
    });
  }
}
