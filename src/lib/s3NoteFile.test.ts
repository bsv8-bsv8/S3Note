import { describe, expect, it } from 'vitest';
import { encodeS3NoteFile, parseS3NoteFile, S3NOTE_CIPHER_CONTENT_TYPE, type S3NoteFileV1 } from './s3NoteFile';

describe('s3note file', () => {
  const file: S3NoteFileV1 = { v: 1, format: 's3note', info: { tags: [' Work ', 'work'], createdAt: 1, updatedAt: 2, encryptedByPublicKeyHex: 'ABCD' }, cipher: { contentType: S3NOTE_CIPHER_CONTENT_TYPE, nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==' } };
  it('round trips and normalizes tags/owner', () => { expect(parseS3NoteFile(encodeS3NoteFile(file), 'abcd').info.tags).toEqual(['work']); });
  it('rejects fields outside the v1 self-contained schema', () => {
    expect(() => parseS3NoteFile(JSON.stringify({ ...file, title: 'not-in-file' }))).toThrow('s3note_schema_invalid');
  });
  it('rejects malformed content', () => { expect(() => parseS3NoteFile('{}')).toThrow(); });
  it('rejects a different owner before decrypt', () => { expect(() => parseS3NoteFile(encodeS3NoteFile(file), 'ffff')).toThrow('s3note_owner_mismatch'); });
});
