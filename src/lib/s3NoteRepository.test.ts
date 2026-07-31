import { describe, expect, it } from 'vitest';
import { S3NoteRepository } from './s3NoteRepository';
import type { ObjectStore, TreeObjectEntry } from './storageTypes';

function fakeStore(entries: TreeObjectEntry[]): { store: ObjectStore; calls: string[] } {
  const calls: string[] = [];
  const store = {
    display: { providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' },
    async *iterateDirectoryTree() { yield* entries; },
    async hasAnyObject() { return false; },
    async hasObject() { return false; },
    async deleteDirectoryMarker(key: string) { calls.push(`delete-marker:${key}`); },
    async deleteObject(key: string) { calls.push(`delete:${key}`); },
    async copyObject(source: string, target: string) { calls.push(`copy:${source}->${target}`); },
    async listDirectory() { return { prefix: '', parentPrefix: '', directories: [], files: [], markerKey: null }; },
    async createDirectory() { throw new Error('unused'); },
    async putObject(prefix: string, file: File) { calls.push(`put:${prefix}${file.name}`); return `notes/${prefix}${file.name}`; },
    async getObjectStream() { throw new Error('unused'); },
    async getObjectBlob() { throw new Error('unused'); },
    async probe() { return undefined; }
  } as unknown as ObjectStore;
  return { store, calls };
}

describe('S3NoteRepository', () => {
  it('blocks destructive folder operations when unknown objects exist', async () => {
    const { store } = fakeStore([{ kind: 'file', key: 'notes/a/other.bin', relativeKey: 'a/other.bin', name: 'a/other.bin', size: 1, lastModified: null, etag: null }]);
    const repository = new S3NoteRepository(store);
    await expect(repository.deleteEmptyFolder('a/')).rejects.toThrow('s3note_folder_not_empty');
    await expect(repository.moveFolder('a/', 'b/')).rejects.toThrow('s3note_unknown_object_protected');
    await expect(repository.deleteEmptyFolder('')).rejects.toThrow('s3note_root_folder_protected');
    await expect(repository.moveFolder('a/', 'a/sub/')).rejects.toThrow('s3note_folder_target_invalid');
  });
  it('copies a note before deleting the source', async () => {
    const { store, calls } = fakeStore([]);
    await new S3NoteRepository(store).moveNote('notes/a.s3note', 'notes/b.s3note');
    expect(calls).toEqual(['copy:notes/a.s3note->notes/b.s3note', 'delete:notes/a.s3note']);
  });
  it('blocks note and folder target conflicts before writing', async () => {
    const { store, calls } = fakeStore([]);
    store.hasAnyObject = async () => true;
    store.hasObject = async () => true;
    const repository = new S3NoteRepository(store);
    await expect(repository.moveNote('notes/a.s3note', 'notes/b.s3note')).rejects.toThrow('s3note_target_exists');
    await expect(repository.createFolder(null, 'folder')).rejects.toThrow('s3note_folder_target_exists');
    expect(calls).toEqual([]);
  });
  it('rejects ordinary files at the S3Note repository boundary', async () => {
    const { store, calls } = fakeStore([]);
    const repository = new S3NoteRepository(store);
    await expect(repository.save(null, new File(['plain text'], 'readme.md', { type: 'text/markdown' }))).rejects.toThrow('s3note_file_type_invalid');
    expect(calls).toEqual([]);
  });
  it('rejects malformed S3Note JSON before uploading', async () => {
    const { store, calls } = fakeStore([]);
    const repository = new S3NoteRepository(store);
    await expect(repository.save(null, new File(['{}'], 'broken.s3note', { type: 'application/vnd.s3note+json' }))).rejects.toThrow('s3note_file_schema_invalid');
    expect(calls).toEqual([]);
  });
  it('allows updating the explicitly supplied existing key but blocks a new target', async () => {
    const { store, calls } = fakeStore([]);
    store.hasAnyObject = async () => true;
    store.hasObject = async () => true;
    const repository = new S3NoteRepository(store);
    const file = new File(['{"v":1,"format":"s3note","info":{"tags":[],"createdAt":1,"updatedAt":2,"encryptedByPublicKeyHex":"abcd"},"cipher":{"contentType":"keymaster.notes.markdown.v1","nonceBase64":"AQ==","cipherbytesBase64":"Ag=="}}'], 'note.s3note', { type: 'application/vnd.s3note+json' });
    await expect(repository.save(null, file, undefined, 'notes/note.s3note')).resolves.toBe('notes/note.s3note');
    expect(calls).toEqual(['put:note.s3note']);
  });
  it('rejects traversal and keys outside the configured prefix', async () => {
    const { store } = fakeStore([]);
    const repository = new S3NoteRepository(store);
    await expect(repository.delete('notes/../secret.s3note')).rejects.toThrow('s3note_key_outside_prefix');
    await expect(repository.delete('other/secret.s3note')).rejects.toThrow('s3note_key_outside_prefix');
    await expect(repository.delete('notes/other.bin')).rejects.toThrow('s3note_unknown_object_protected');
    await expect(repository.open('notes/.s3note')).rejects.toThrow('s3note_unknown_object_protected');
  });
  it('moves a folder marker and children only after the target preflight', async () => {
    const calls: string[] = [];
    const store = {
      display: { providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' },
      async *iterateDirectoryTree() { yield { kind: 'file', key: 'notes/a/n.s3note', relativeKey: 'n.s3note', name: 'n.s3note', size: 1, lastModified: null, etag: null }; },
      async hasAnyObject() { return false; },
      async hasObject() { return false; },
      async listDirectory() { return { prefix: '', parentPrefix: '', directories: [], files: [{ kind: 'file' as const, key: 'notes/a/', name: 'a', size: 0, lastModified: null, etag: null }], markerKey: null }; },
      async copyObject(source: string, target: string) { calls.push(`copy:${source}->${target}`); },
      async deleteObject(key: string) { calls.push(`delete:${key}`); },
      async deleteDirectoryMarker() {},
      async createDirectory() { throw new Error('unused'); },
      async putObject() { throw new Error('unused'); },
      async getObjectStream() { throw new Error('unused'); },
      async getObjectBlob() { throw new Error('unused'); },
      async probe() {}
    } as unknown as ObjectStore;
    await new S3NoteRepository(store).moveFolder('a/', 'b/');
    expect(calls).toEqual(['copy:notes/a/->notes/b/', 'copy:notes/a/n.s3note->notes/b/n.s3note', 'delete:notes/a/n.s3note', 'delete:notes/a/']);
  });
  it('does not enter the delete phase after a partial folder copy failure', async () => {
    const calls: string[] = [];
    const store = {
      display: { providerLabel: 'fake', bucket: 'bucket', rootPrefix: 'notes/' },
      async *iterateDirectoryTree() {
        yield { kind: 'file', key: 'notes/a/one.s3note', relativeKey: 'one.s3note', name: 'one.s3note', size: 1, lastModified: null, etag: null };
        yield { kind: 'file', key: 'notes/a/two.s3note', relativeKey: 'two.s3note', name: 'two.s3note', size: 1, lastModified: null, etag: null };
      },
      async hasAnyObject() { return false; },
      async hasObject() { return false; },
      async listDirectory() { return { prefix: 'a/', parentPrefix: '', directories: [], files: [], markerKey: null }; },
      async copyObject(source: string, target: string) { calls.push(`copy:${source}->${target}`); if (source.endsWith('two.s3note')) throw new Error('copy_failed'); },
      async deleteObject(key: string) { calls.push(`delete:${key}`); },
      async deleteDirectoryMarker() {},
      async createDirectory() { throw new Error('unused'); },
      async putObject() { throw new Error('unused'); },
      async getObjectStream() { throw new Error('unused'); },
      async getObjectBlob() { throw new Error('unused'); },
      async probe() {}
    } as unknown as ObjectStore;
    await expect(new S3NoteRepository(store).moveFolder('a/', 'b/')).rejects.toThrow('copy_failed');
    expect(calls).toEqual(['copy:notes/a/one.s3note->notes/b/one.s3note', 'copy:notes/a/two.s3note->notes/b/two.s3note']);
  });

  it('allows moving a folder to the configured prefix root', async () => {
    const calls: string[] = [];
    const { store } = fakeStore([{ kind: 'file', key: 'notes/a/n.s3note', relativeKey: 'n.s3note', name: 'n.s3note', size: 1, lastModified: null, etag: null }]);
    store.listDirectory = async () => ({ prefix: '', parentPrefix: '', directories: [], files: [{ kind: 'file', key: 'notes/a/', name: 'a', size: 0, lastModified: null, etag: null }], markerKey: null });
    store.copyObject = async (source, target) => { calls.push(`copy:${source}->${target}`); };
    store.deleteObject = async key => { calls.push(`delete:${key}`); };
    await new S3NoteRepository(store).moveFolder('a/', '');
    expect(calls).toEqual(['copy:notes/a/n.s3note->notes/n.s3note', 'delete:notes/a/n.s3note', 'delete:notes/a/']);
  });

  it('protects a non-zero-byte object at the source prefix itself', async () => {
    const { store, calls } = fakeStore([{ kind: 'file', key: 'notes/a/n.s3note', relativeKey: 'n.s3note', name: 'n.s3note', size: 1, lastModified: null, etag: null }]);
    store.listDirectory = async () => ({ prefix: '', parentPrefix: '', directories: [], files: [{ kind: 'file', key: 'notes/a/', name: 'a', size: 7, lastModified: null, etag: null }], markerKey: null });
    await expect(new S3NoteRepository(store).moveFolder('a/', 'b/')).rejects.toThrow('s3note_unknown_object_protected');
    expect(calls).toEqual([]);
  });

  it('protects a non-zero-byte object when deleting an empty-looking folder', async () => {
    const { store, calls } = fakeStore([]);
    store.listDirectory = async () => ({ prefix: '', parentPrefix: '', directories: [], files: [{ kind: 'file', key: 'notes/a/', name: 'a', size: 7, lastModified: null, etag: null }], markerKey: null });
    await expect(new S3NoteRepository(store).deleteEmptyFolder('a/')).rejects.toThrow('s3note_unknown_object_protected');
    expect(calls).toEqual([]);
  });
});
