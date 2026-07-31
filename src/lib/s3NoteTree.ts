import type { TreeObjectEntry } from './storageTypes';
import { assertValidName } from './objectPath';

export interface S3NoteFolderEntry { kind: 'folder'; id: string; parentId: string | null; title: string; }
export interface S3NoteListEntry { kind: 'note'; id: string; folderId: string | null; title: string; size: number; lastModified: string | null; }
export interface S3NoteTree { folders: S3NoteFolderEntry[]; notes: S3NoteListEntry[]; unknown: TreeObjectEntry[]; }

export function isS3NoteRelativeFolderKey(key: string): boolean {
  if (!key.endsWith('/') || key === '/') return false;
  try {
    key.slice(0, -1).split('/').forEach(assertValidName);
    return true;
  } catch {
    return false;
  }
}

export function isS3NoteRelativeKey(key: string): boolean {
  if (!key.endsWith('.s3note') || key.endsWith('/') || !key.split('/').every(Boolean)) return false;
  const parts = key.split('/');
  const title = parts.at(-1)!.slice(0, -'.s3note'.length);
  if (!title) return false;
  try {
    [...parts.slice(0, -1), title].forEach(assertValidName);
    return true;
  } catch {
    return false;
  }
}

export function buildS3NoteTree(entries: Iterable<TreeObjectEntry>): S3NoteTree {
  const folders = new Map<string, S3NoteFolderEntry>();
  const notes: S3NoteListEntry[] = [];
  const noteIds = new Set<string>();
  const unknown: TreeObjectEntry[] = [];
  const ensureFolder = (path: string) => {
    const normalized = path.endsWith('/') ? path : `${path}/`;
    if (!normalized || folders.has(normalized)) return;
    const parts = normalized.slice(0, -1).split('/');
    const title = parts.at(-1)!;
    const parentId = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : null;
    if (parentId) ensureFolder(parentId);
    folders.set(normalized, { kind: 'folder', id: normalized, parentId, title });
  };
  for (const entry of entries) {
    const key = entry.relativeKey;
    if (entry.kind === 'directory-marker' && entry.size === 0) { if (key !== '/' && isS3NoteRelativeFolderKey(key)) ensureFolder(key); else if (key !== '/') unknown.push(entry); continue; }
    if (isS3NoteRelativeKey(key)) {
      const parts = key.split('/'); const title = parts.pop()!.slice(0, -'.s3note'.length); const folderId = parts.length ? `${parts.join('/')}/` : null;
      if (folderId) ensureFolder(folderId);
      if (!noteIds.has(key)) {
        noteIds.add(key);
        notes.push({ kind: 'note', id: key, folderId, title, size: entry.size, lastModified: entry.lastModified });
      }
    } else unknown.push(entry);
  }
  return {
    folders: [...folders.values()].sort((a, b) => a.id.localeCompare(b.id)),
    notes: notes.sort((a, b) => a.id.localeCompare(b.id)),
    // Keep protected objects deterministic as well; this makes the tree
    // snapshot stable across S3 pages/providers without exposing them as notes.
    unknown: unknown.sort((a, b) => a.relativeKey.localeCompare(b.relativeKey))
  };
}
