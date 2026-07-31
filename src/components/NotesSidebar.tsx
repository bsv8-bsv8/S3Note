import type { S3NoteTree } from '../lib/s3NoteTree';
import { useI18n } from '../i18n/useI18n';

export interface NotesSidebarProps {
  tree: S3NoteTree;
  selectedNoteId: string | null;
  selectedFolderId: string | null;
  expandedFolderIds: ReadonlySet<string>;
  query: string;
  onQueryChange: (value: string) => void;
  onToggleFolder: (id: string) => void;
  onOpenNote: (id: string) => void;
  onSelectFolder: (id: string | null) => void;
  onMoveNote?: (id: string, targetFolderId: string | null) => void;
  onMoveFolder?: (id: string, targetFolderId: string | null) => void;
  onRequestMoveNote?: (id: string, initialTarget: string) => void;
  onRequestMoveFolder?: (id: string, initialTarget: string) => void;
  directoryLoaded?: boolean;
  directoryError?: boolean;
  disabled?: boolean;
}

export function NotesSidebar(props: NotesSidebarProps) {
  const { t } = useI18n();
  const visibleFolders = props.tree.folders.filter(folder => !folder.parentId || props.expandedFolderIds.has(folder.parentId));
  const visibleNotes = props.tree.notes.filter(note => {
    if (props.query && !note.id.toLowerCase().includes(props.query.toLowerCase())) return false;
    if (props.query) return true;
    if (!note.folderId) return true;
    if (!props.expandedFolderIds.has(note.folderId)) return false;
    let parent = props.tree.folders.find(folder => folder.id === note.folderId)?.parentId ?? null;
    while (parent) {
      if (!props.expandedFolderIds.has(parent)) return false;
      parent = props.tree.folders.find(folder => folder.id === parent)?.parentId ?? null;
    }
    return true;
  });
  return <aside className="sidebar">
    <div className="sidebar-header"><div className="sidebar-title"><span className="sidebar-eyebrow">S3Note</span><strong>{t('sidebar.tree.title')}</strong></div></div>
    <div className="sidebar-search"><input disabled={props.disabled} aria-label={t('sidebar.search.placeholder')} placeholder={t('sidebar.search.placeholder')} value={props.query} onChange={event => props.onQueryChange(event.target.value)} /></div>
    <div className="sidebar-tree">
      <button disabled={props.disabled} className={props.selectedFolderId === null ? 'tree-item is-selected' : 'tree-item'} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const kind = event.dataTransfer.getData('application/x-s3note-kind'); const id = event.dataTransfer.getData('text/plain'); if (kind === 'note') props.onMoveNote?.(id, null); if (kind === 'folder') { const name = id.split('/').filter(Boolean).at(-1); if (name) props.onMoveFolder?.(id, `${name}/`); } }} onClick={() => props.onSelectFolder(null)}>⌂ {t('sidebar.root.name')}</button>
      {visibleFolders.map(folder => {
        const depth = folder.id.split('/').filter(Boolean).length - 1;
        const folderName = folder.id.split('/').filter(Boolean).at(-1)!;
        const destinationForParent = (sourceId: string, parentId: string | null) => `${parentId ? `${parentId.replace(/\/$/, '')}/` : ''}${sourceId.split('/').filter(Boolean).at(-1)!}/`;
        return <button disabled={props.disabled} draggable={!props.disabled} className={props.selectedFolderId === folder.id ? 'tree-item is-selected' : 'tree-item'} style={{ paddingLeft: `${8 + depth * 16}px` }} key={folder.id} onDragStart={event => { event.dataTransfer.setData('application/x-s3note-kind', 'folder'); event.dataTransfer.setData('text/plain', folder.id); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const kind = event.dataTransfer.getData('application/x-s3note-kind'); const id = event.dataTransfer.getData('text/plain'); if (kind === 'note') props.onMoveNote?.(id, folder.id); if (kind === 'folder') props.onMoveFolder?.(id, destinationForParent(id, folder.id)); }} onContextMenu={event => { event.preventDefault(); props.onRequestMoveFolder?.(folder.id, folder.parentId ?? ''); }} onClick={() => { props.onSelectFolder(folder.id); props.onToggleFolder(folder.id); }}>{props.expandedFolderIds.has(folder.id) ? '▾' : '▸'} 📁 {folderName}</button>;
      })}
      {visibleNotes.map(note => {
        const depth = note.folderId ? note.folderId.split('/').filter(Boolean).length : 0;
        return <button disabled={props.disabled} draggable={!props.disabled} className={props.selectedNoteId === note.id ? 'tree-item is-selected' : 'tree-item'} style={{ paddingLeft: `${16 + depth * 16}px` }} key={note.id} onDragStart={event => { event.dataTransfer.setData('application/x-s3note-kind', 'note'); event.dataTransfer.setData('text/plain', note.id); }} onContextMenu={event => { event.preventDefault(); props.onRequestMoveNote?.(note.id, note.folderId ?? ''); }} onClick={() => props.onOpenNote(note.id)}>📝 {note.title}</button>;
      })}
      {props.tree.unknown.length > 0 && <small className="sidebar-empty">{t('sidebar.unknownProtected', { count: props.tree.unknown.length })}</small>}
      {props.directoryError && <small className="sidebar-empty">{t('sidebar.directoryStale')}</small>}
      {!visibleFolders.length && !visibleNotes.length && !props.directoryLoaded && <small className="sidebar-empty">{props.directoryError ? t('sidebar.empty.loadFailed') : t('sidebar.empty.loading')}</small>}
      {!visibleFolders.length && !visibleNotes.length && props.directoryLoaded && <small className="sidebar-empty">{t('sidebar.empty.noContent')}</small>}
    </div>
  </aside>;
}
