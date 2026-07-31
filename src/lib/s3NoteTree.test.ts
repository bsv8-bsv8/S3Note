import { describe, expect, it } from 'vitest';
import { buildS3NoteTree, isS3NoteRelativeFolderKey, isS3NoteRelativeKey } from './s3NoteTree';

describe('s3note tree', () => {
  it('derives implicit folders and protects unknown objects', () => {
    const tree = buildS3NoteTree([
      { kind: 'file', key: 'root/a/b.s3note', relativeKey: 'root/a/b.s3note', name: 'root/a/b.s3note', size: 1, lastModified: null, etag: null },
      { kind: 'directory-marker', key: 'empty/', relativeKey: 'empty/', name: 'empty', size: 0, lastModified: null, etag: null },
      { kind: 'file', key: 'root/other.bin', relativeKey: 'root/other.bin', name: 'root/other.bin', size: 1, lastModified: null, etag: null }
    ]);
    expect(tree.notes[0]!.id).toBe('root/a/b.s3note');
    expect(tree.folders.map(folder => folder.id)).toEqual(['empty/', 'root/', 'root/a/']);
    expect(tree.unknown).toHaveLength(1);
  });
  it('sorts paths and rejects invalid or empty note names', () => {
    const tree = buildS3NoteTree([
      { kind: 'file', key: 'z.s3note', relativeKey: 'z.s3note', name: 'z.s3note', size: 1, lastModified: null, etag: null },
      { kind: 'file', key: 'a.s3note', relativeKey: 'a.s3note', name: 'a.s3note', size: 1, lastModified: null, etag: null },
      { kind: 'file', key: 'a.s3note', relativeKey: 'a.s3note', name: 'a.s3note', size: 2, lastModified: 'later', etag: null },
      { kind: 'file', key: '../bad.s3note', relativeKey: '../bad.s3note', name: '../bad.s3note', size: 1, lastModified: null, etag: null },
      { kind: 'file', key: 'folder/.s3note', relativeKey: 'folder/.s3note', name: 'folder/.s3note', size: 1, lastModified: null, etag: null }
    ]);
    expect(tree.notes.map(note => note.id)).toEqual(['a.s3note', 'z.s3note']);
    expect(tree.unknown).toHaveLength(2);
    expect(tree.unknown.map(item => item.relativeKey)).toEqual(['../bad.s3note', 'folder/.s3note']);
  });
  it('shares strict note-key validation with repository operations', () => {
    expect(isS3NoteRelativeKey('folder/note.s3note')).toBe(true);
    expect(isS3NoteRelativeKey('folder/.s3note')).toBe(false);
    expect(isS3NoteRelativeKey('../note.s3note')).toBe(false);
    expect(isS3NoteRelativeFolderKey('folder/sub/')).toBe(true);
    expect(isS3NoteRelativeFolderKey('../bad/')).toBe(false);
  });
  it('does not treat a non-zero trailing-slash object as a directory marker', () => {
    const tree = buildS3NoteTree([{ kind: 'directory-marker', key: 'folder/', relativeKey: 'folder/', name: 'folder', size: 4, lastModified: null, etag: null }]);
    expect(tree.folders).toEqual([]);
    expect(tree.unknown.map(item => item.relativeKey)).toEqual(['folder/']);
  });
});
