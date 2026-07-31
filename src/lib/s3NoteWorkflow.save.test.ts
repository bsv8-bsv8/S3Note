import { describe, expect, it } from 'vitest';
import { encryptAndPutS3Note } from './s3NoteWorkflow';
import type { S3NoteRepository } from './s3NoteRepository';

function fakeRepository(calls: string[]): S3NoteRepository {
  return {
    save: async (folder: string | null, file: File) => { calls.push(`put:${folder ?? ''}${file.name}`); return `notes/${folder ?? ''}${file.name}`; }
  } as unknown as S3NoteRepository;
}

describe('S3Note save workflow', () => {
  it('encrypts before PUT and writes one self-contained file', async () => {
    const calls: string[] = [];
    const result = await encryptAndPutS3Note({
      repository: fakeRepository(calls),
      folderId: 'folder/',
      title: 'Title',
      tags: ['Work', 'work'],
      markdown: '# body',
      createdAt: 1,
      ownerPublicKeyHex: 'abcd',
      encrypt: async markdown => { calls.push(`encrypt:${markdown}`); return { nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==' }; },
      now: () => 2
    });
    expect(calls).toEqual(['encrypt:# body', 'put:folder/Title.s3note']);
    expect(result?.targetKey).toBe('notes/folder/Title.s3note');
    expect(result?.updatedAt).toBe(2);
    expect(await result!.file.text()).toContain('keymaster.notes.markdown.v1');
    expect(await result!.file.text()).not.toContain('# body');
  });

  it('does not PUT when cancellation arrives after encryption', async () => {
    const calls: string[] = [];
    const result = await encryptAndPutS3Note({
      repository: fakeRepository(calls),
      folderId: null,
      title: 'Title',
      tags: [],
      markdown: 'body',
      createdAt: 1,
      ownerPublicKeyHex: 'abcd',
      encrypt: async () => { calls.push('encrypt'); return { nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==' }; },
      isCancelled: () => true
    });
    expect(result).toBeNull();
    expect(calls).toEqual(['encrypt']);
  });

  it('does not encrypt an already-aborted save', async () => {
    const calls: string[] = [];
    const controller = new AbortController();
    controller.abort();
    await expect(encryptAndPutS3Note({
      repository: fakeRepository(calls),
      folderId: null,
      title: 'Title',
      tags: [],
      markdown: 'body',
      createdAt: 1,
      ownerPublicKeyHex: 'abcd',
      signal: controller.signal,
      encrypt: async () => { calls.push('encrypt'); return { nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==' }; }
    })).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
