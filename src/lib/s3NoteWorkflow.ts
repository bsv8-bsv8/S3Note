import type { ObjectStore } from './storageTypes';
import type { S3NoteFileV1 } from './s3NoteFile';
import { makeS3NoteFile, parseS3NoteFile } from './s3NoteFile';
import { S3NoteRepository } from './s3NoteRepository';

export interface OpenS3NoteResult {
  key: string;
  folderId: string | null;
  title: string;
  tags: string[];
  markdown: string;
  createdAt: number;
  updatedAt: number;
}

export type DecryptS3NoteMarkdown = (cipher: S3NoteFileV1['cipher']) => Promise<string>;
export interface EncryptedS3NoteMarkdown {
  nonceBase64: string;
  cipherbytesBase64: string;
}

/**
 * The storage/editor boundary for opening a note.
 *
 * It deliberately owns the order GET -> parse/owner check -> decrypt. The
 * repository remains unaware of Keymaster, while App remains unaware of the
 * file parsing details. A caller can still apply its own generation check
 * around this promise to discard late results.
 */
export async function openS3Note(params: {
  repository: S3NoteRepository;
  store: ObjectStore;
  noteKey: string;
  ownerPublicKeyHex: string;
  signal?: AbortSignal;
  decrypt: DecryptS3NoteMarkdown;
}): Promise<OpenS3NoteResult> {
  const blob = await params.repository.open(`${params.store.display.rootPrefix}${params.noteKey}`, params.signal);
  const file = parseS3NoteFile(await blob.text(), params.ownerPublicKeyHex);
  params.signal?.throwIfAborted();
  const markdown = await params.decrypt(file.cipher);
  const parts = params.noteKey.split('/');
  const folderId = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : null;
  const title = parts.at(-1)!.replace(/\.s3note$/, '');
  return {
    key: params.noteKey,
    folderId,
    title,
    tags: file.info.tags,
    markdown,
    createdAt: file.info.createdAt,
    updatedAt: file.info.updatedAt
  };
}

export interface SaveS3NoteResult {
  file: File;
  targetKey: string;
  updatedAt: number;
}

/** Encrypt and PUT one complete .s3note file, with no delete side effects. */
export async function encryptAndPutS3Note(params: {
  repository: S3NoteRepository;
  folderId: string | null;
  title: string;
  tags: string[];
  markdown: string;
  createdAt: number;
  ownerPublicKeyHex: string;
  existingKey?: string;
  signal?: AbortSignal;
  encrypt: (markdown: string) => Promise<EncryptedS3NoteMarkdown>;
  isCancelled?: () => boolean;
  now?: () => number;
}): Promise<SaveS3NoteResult | null> {
  params.signal?.throwIfAborted();
  const encrypted = await params.encrypt(params.markdown);
  params.signal?.throwIfAborted();
  if (params.isCancelled?.()) return null;
  const updatedAt = (params.now ?? Date.now)();
  const file = makeS3NoteFile({
    info: {
      tags: params.tags,
      createdAt: params.createdAt,
      updatedAt,
      encryptedByPublicKeyHex: params.ownerPublicKeyHex
    },
    cipher: {
      contentType: 'keymaster.notes.markdown.v1',
      nonceBase64: encrypted.nonceBase64,
      cipherbytesBase64: encrypted.cipherbytesBase64
    }
  }, `${params.title}.s3note`);
  const targetKey = await params.repository.save(params.folderId, file, params.signal, params.existingKey);
  return { file, targetKey, updatedAt };
}
