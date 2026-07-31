/** String-path helpers used by the S3-backed tree. */
export const ROOT_PATH = '';

export function parentFolderId(folderId: string): string | null {
  const normalized = folderId.endsWith('/') ? folderId.slice(0, -1) : folderId;
  const index = normalized.lastIndexOf('/');
  return index < 0 ? null : `${normalized.slice(0, index + 1)}`;
}

export function isPathDescendant(ancestor: string, candidate: string): boolean {
  const root = ancestor.endsWith('/') ? ancestor : `${ancestor}/`;
  return candidate !== ancestor && candidate.startsWith(root);
}

export function noteTitleFromKey(key: string): string {
  const name = key.split('/').at(-1) ?? key;
  return name.endsWith('.s3note') ? name.slice(0, -'.s3note'.length) : name;
}
