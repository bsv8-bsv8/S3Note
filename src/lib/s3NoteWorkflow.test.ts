import { describe, expect, it } from 'vitest';
import { openS3Note } from './s3NoteWorkflow';
import type { ObjectStore } from './storageTypes';
import { S3NoteRepository } from './s3NoteRepository';

function makeStore(blob: Blob): ObjectStore {
  return {
    display: { providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' },
    dispose: () => undefined,
    listDirectory: async () => ({ prefix: '', parentPrefix: '', directories: [], files: [], markerKey: null }),
    hasAnyObject: async () => false,
    hasObject: async () => false,
    async *iterateDirectoryTree() {},
    createDirectory: async () => 'notes/folder/',
    putObject: async () => 'notes/note.s3note',
    getObjectStream: async () => ({ stream: new Response(blob).body!, contentLength: blob.size }),
    getObjectBlob: async () => blob,
    deleteObject: async () => undefined,
    deleteDirectoryMarker: async () => undefined,
    copyObject: async () => undefined,
    probe: async () => undefined
  };
}

const validRaw = JSON.stringify({
  v: 1,
  format: 's3note',
  info: { tags: ['Work'], createdAt: 1, updatedAt: 2, encryptedByPublicKeyHex: 'abcd' },
  cipher: { contentType: 'keymaster.notes.markdown.v1', nonceBase64: 'AQ==', cipherbytesBase64: 'Ag==' }
});

describe('S3Note open workflow', () => {
  it('performs GET, owner validation, then decrypt and returns editor state', async () => {
    const store = makeStore(new Blob([validRaw], { type: 'application/vnd.s3note+json' }));
    const calls: string[] = [];
    const result = await openS3Note({
      repository: new S3NoteRepository(store),
      store,
      noteKey: 'folder/note.s3note',
      ownerPublicKeyHex: 'abcd',
      decrypt: async cipher => { calls.push(`${cipher.nonceBase64}:${cipher.cipherbytesBase64}`); return '# body'; }
    });
    expect(result).toMatchObject({ key: 'folder/note.s3note', folderId: 'folder/', title: 'note', tags: ['work'], markdown: '# body', createdAt: 1, updatedAt: 2 });
    expect(calls).toEqual(['AQ==:Ag==']);
  });

  it('rejects owner mismatch before invoking decrypt', async () => {
    const store = makeStore(new Blob([validRaw], { type: 'application/vnd.s3note+json' }));
    let decryptCalled = false;
    await expect(openS3Note({
      repository: new S3NoteRepository(store),
      store,
      noteKey: 'note.s3note',
      ownerPublicKeyHex: 'different',
      decrypt: async () => { decryptCalled = true; return 'must not happen'; }
    })).rejects.toThrow('s3note_owner_mismatch');
    expect(decryptCalled).toBe(false);
  });

  it('does not decrypt after an open request is aborted', async () => {
    const store = makeStore(new Blob([validRaw], { type: 'application/vnd.s3note+json' }));
    const controller = new AbortController();
    controller.abort();
    let decryptCalled = false;
    await expect(openS3Note({
      repository: new S3NoteRepository(store),
      store,
      noteKey: 'note.s3note',
      ownerPublicKeyHex: 'abcd',
      signal: controller.signal,
      decrypt: async () => { decryptCalled = true; return ''; }
    })).rejects.toThrow();
    expect(decryptCalled).toBe(false);
  });
});
