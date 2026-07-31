import type { S3NoteListEntry } from '../lib/s3NoteTree';
import { useI18n } from '../i18n/useI18n';

export interface SearchResultsPanelProps {
  notes: S3NoteListEntry[];
  query: string;
  onOpen: (id: string) => void;
}

export function SearchResultsPanel(props: SearchResultsPanelProps) {
  const { t } = useI18n();
  const query = props.query.trim().toLowerCase();
  if (!query) return null;
  const results = props.notes.filter(note => note.id.toLowerCase().includes(query));
  return <section className="search-results" aria-label={t('search.eyebrow')}>
    {results.map(note => <button key={note.id} onClick={() => props.onOpen(note.id)}>{note.id}</button>)}
    {results.length === 0 && <p>{t('search.empty.description')}</p>}
  </section>;
}
