import { base64ToBytes, bytesToBase64 } from './encoding';
import { normalizeTags } from './notes';

export const S3NOTE_CONTENT_TYPE = 'application/vnd.s3note+json';
export const S3NOTE_CIPHER_CONTENT_TYPE = 'keymaster.notes.markdown.v1';

export interface S3NoteFileV1 {
  v: 1;
  format: 's3note';
  info: { tags: string[]; createdAt: number; updatedAt: number; encryptedByPublicKeyHex: string };
  cipher: { contentType: typeof S3NOTE_CIPHER_CONTENT_TYPE; nonceBase64: string; cipherbytesBase64: string };
}

function isBase64(value: string): boolean {
  try { return bytesToBase64(base64ToBytes(value)) === value; } catch { return false; }
}

export function parseS3NoteFile(raw: string, ownerPublicKeyHex?: string): S3NoteFileV1 {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('s3note_json_invalid'); }
  if (!value || typeof value !== 'object') throw new Error('s3note_schema_invalid');
  const candidate = value as Partial<S3NoteFileV1>;
  const info = candidate.info;
  const cipher = candidate.cipher;
  if (Object.keys(candidate).sort().join(',') !== 'cipher,format,info,v') throw new Error('s3note_schema_invalid');
  if (candidate.v !== 1 || candidate.format !== 's3note' || !info || !cipher) throw new Error('s3note_version_or_format_invalid');
  if (Object.keys(info).sort().join(',') !== 'createdAt,encryptedByPublicKeyHex,tags,updatedAt' || Object.keys(cipher).sort().join(',') !== 'cipherbytesBase64,contentType,nonceBase64') throw new Error('s3note_schema_invalid');
  if (!Array.isArray(info.tags) || !info.tags.every((tag) => typeof tag === 'string') ||
      !Number.isFinite(info.createdAt) || !Number.isFinite(info.updatedAt) ||
      typeof info.encryptedByPublicKeyHex !== 'string' || !/^[0-9a-f]+$/i.test(info.encryptedByPublicKeyHex)) throw new Error('s3note_info_invalid');
  if (cipher.contentType !== S3NOTE_CIPHER_CONTENT_TYPE || typeof cipher.nonceBase64 !== 'string' || typeof cipher.cipherbytesBase64 !== 'string' ||
      !isBase64(cipher.nonceBase64) || !isBase64(cipher.cipherbytesBase64)) throw new Error('s3note_cipher_invalid');
  if (ownerPublicKeyHex && info.encryptedByPublicKeyHex.toLowerCase() !== ownerPublicKeyHex.toLowerCase()) throw new Error('s3note_owner_mismatch');
  return { v: 1, format: 's3note', info: { tags: normalizeTags(info.tags), createdAt: info.createdAt, updatedAt: info.updatedAt, encryptedByPublicKeyHex: info.encryptedByPublicKeyHex.toLowerCase() }, cipher: { contentType: S3NOTE_CIPHER_CONTENT_TYPE, nonceBase64: cipher.nonceBase64, cipherbytesBase64: cipher.cipherbytesBase64 } };
}

export function encodeS3NoteFile(file: S3NoteFileV1): string {
  return JSON.stringify(parseS3NoteFile(JSON.stringify(file)));
}

export function makeS3NoteFile(params: Omit<S3NoteFileV1, 'v' | 'format'>, name = 'note.s3note'): File {
  return new File([encodeS3NoteFile({ v: 1, format: 's3note', ...params })], name.endsWith('.s3note') ? name : `${name}.s3note`, { type: S3NOTE_CONTENT_TYPE });
}
