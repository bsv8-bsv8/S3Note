import type { ObjectStore, TreeObjectEntry } from './storageTypes';
import { parseS3NoteFile, S3NOTE_CONTENT_TYPE } from './s3NoteFile';
import { assertValidName, getParentPrefix, normalizeRelativeKeySegments } from './objectPath';
import { buildS3NoteTree, isS3NoteRelativeFolderKey, isS3NoteRelativeKey, type S3NoteTree } from './s3NoteTree';

export class S3NoteRepository {
  constructor(private readonly store: ObjectStore) {}
  async listTree(signal?: AbortSignal): Promise<S3NoteTree> {
    const entries: TreeObjectEntry[] = [];
    for await (const entry of this.store.iterateDirectoryTree('', { abortSignal: signal })) entries.push(entry);
    return buildS3NoteTree(entries);
  }
  async open(key: string, signal?: AbortSignal): Promise<Blob> { this.assertNoteKey(key); return this.store.getObjectBlob(key, { abortSignal: signal }); }
  async save(folderId: string | null, file: File, signal?: AbortSignal, existingKey?: string): Promise<string> {
    if (!file.name.endsWith('.s3note') || file.type !== S3NOTE_CONTENT_TYPE) throw new Error('s3note_file_type_invalid');
    try {
      parseS3NoteFile(await file.text());
    } catch {
      throw new Error('s3note_file_schema_invalid');
    }
    const folder = this.normalizeFolder(folderId);
    const targetRelativeKey = `${folder}${file.name}`;
    const targetKey = `${this.store.display.rootPrefix}${targetRelativeKey}`;
    if (targetKey !== existingKey && await this.store.hasObject(targetKey, { abortSignal: signal })) throw new Error('s3note_target_exists');
    return this.store.putObject(folder, file, { abortSignal: signal });
  }
  async delete(key: string, signal?: AbortSignal): Promise<void> { this.assertNoteKey(key); return this.store.deleteObject(key, { abortSignal: signal }); }
  async createFolder(parentId: string | null, name: string, signal?: AbortSignal): Promise<string> {
    const parent = this.normalizeFolder(parentId);
    const safeName = assertValidName(name);
    const target = `${parent}${safeName}/`;
    if (await this.store.hasAnyObject(target, { abortSignal: signal })) throw new Error('s3note_folder_target_exists');
    return this.store.createDirectory(parent, safeName, { abortSignal: signal });
  }
  async deleteEmptyFolder(key: string, signal?: AbortSignal): Promise<void> {
    const folder = this.normalizeFolder(key);
    if (!folder) throw new Error('s3note_root_folder_protected');
    const parentListing = await this.store.listDirectory(getParentPrefix(folder), { abortSignal: signal });
    const folderMarker = parentListing.files.find(file => file.key === `${this.store.display.rootPrefix}${folder}`);
    if (folderMarker && folderMarker.size !== 0) throw new Error('s3note_unknown_object_protected');
    const tree = await this.listTree(signal);
    if (tree.notes.some(n => n.id.startsWith(folder)) || tree.folders.some(f => f.id !== folder && f.id.startsWith(folder)) || tree.unknown.some(o => o.relativeKey.startsWith(folder))) throw new Error('s3note_folder_not_empty');
    return this.store.deleteDirectoryMarker(`${this.store.display.rootPrefix}${folder}`, { abortSignal: signal });
  }
  async moveNote(sourceKey: string, targetKey: string, signal?: AbortSignal): Promise<void> {
    this.assertNoteKey(sourceKey);
    this.assertNoteKey(targetKey);
    if (await this.store.hasObject(targetKey, { abortSignal: signal })) throw new Error('s3note_target_exists');
    await this.store.copyObject(sourceKey, targetKey, { abortSignal: signal });
    await this.store.deleteObject(sourceKey, { abortSignal: signal });
  }
  async moveFolder(sourcePrefix: string, targetPrefix: string, signal?: AbortSignal): Promise<void> {
    const source = this.normalizeFolder(sourcePrefix); const target = this.normalizeFolder(targetPrefix); const entries: TreeObjectEntry[] = [];
    if (!source || source === target || target.startsWith(source)) throw new Error('s3note_folder_target_invalid');
    for await (const entry of this.store.iterateDirectoryTree(source, { abortSignal: signal })) entries.push(entry);
    if (entries.some(e => e.kind === 'file' ? !isS3NoteRelativeKey(e.relativeKey) : !isS3NoteRelativeFolderKey(e.relativeKey))) throw new Error('s3note_unknown_object_protected');
    const parentListing = await this.store.listDirectory(getParentPrefix(source), { abortSignal: signal });
    const sourceMarker = parentListing.files.find(file => file.key === `${this.store.display.rootPrefix}${source}`);
    if (sourceMarker && sourceMarker.size !== 0) throw new Error('s3note_unknown_object_protected');
    const markerKey = sourceMarker?.key ?? null;
    if (target && await this.store.hasAnyObject(target, { abortSignal: signal })) throw new Error('s3note_folder_target_exists');
    const targetKeys = [
      ...(markerKey && target ? [`${this.store.display.rootPrefix}${target}`] : []),
      ...entries.map(entry => `${this.store.display.rootPrefix}${target}${entry.relativeKey}`)
    ];
    // The configured prefix root is always logically present, so moving to it
    // cannot use hasAnyObject(). Check only the exact destination object keys.
    if (!target) for (const targetKey of targetKeys) {
      if (await this.store.hasObject(targetKey, { abortSignal: signal })) throw new Error('s3note_folder_target_exists');
    }
    if (markerKey && target) await this.store.copyObject(markerKey, `${this.store.display.rootPrefix}${target}`, { abortSignal: signal });
    for (const entry of entries) await this.store.copyObject(entry.key, `${this.store.display.rootPrefix}${target}${entry.relativeKey}`, { abortSignal: signal });
    for (const entry of entries) await this.store.deleteObject(entry.key, { abortSignal: signal });
    if (markerKey) await this.store.deleteObject(markerKey, { abortSignal: signal });
  }
  private normalizeFolder(value: string | null): string { if (!value) return ''; return `${normalizeRelativeKeySegments(value).join('/')}/`; }
  private assertManagedKey(key: string): void {
    const root = this.store.display.rootPrefix;
    if (!key.startsWith(root) || key.endsWith('/')) throw new Error('s3note_key_outside_prefix');
    const relative = key.slice(root.length);
    try {
      const normalized = normalizeRelativeKeySegments(relative).join('/');
      if (normalized !== relative) throw new Error('s3note_key_not_normalized');
    } catch {
      throw new Error('s3note_key_outside_prefix');
    }
  }
  private assertNoteKey(key: string): void {
    this.assertManagedKey(key);
    if (!isS3NoteRelativeKey(key.slice(this.store.display.rootPrefix.length))) throw new Error('s3note_unknown_object_protected');
  }
}
