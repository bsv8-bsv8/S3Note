import { useMemo } from 'react';
import { useI18n } from '../i18n/useI18n';
import { normalizeTags } from '../lib/notes';
import { TagInput } from './TagInput';

export interface DocumentToolbarProps {
  title: string;
  tags: string;
  createdAt: number;
  updatedAt: number;
  dirty: boolean;
  failed: boolean;
  busy?: boolean;
  onTitleChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onSave: () => void;
  onDiscard: () => void;
  onDelete: () => void;
}

export function DocumentToolbar(props: DocumentToolbarProps) {
  const { t, language } = useI18n();
  const tags = useMemo(() => normalizeTags(props.tags), [props.tags]);
  const created = new Date(props.createdAt).toLocaleString(language);
  const updated = new Date(props.updatedAt).toLocaleString(language);
  return <>
    <div className="document-toolbar">
      <div className="document-toolbar__row document-toolbar__row--tags">
        <TagInput disabled={props.busy || props.failed} value={tags} onChange={next => props.onTagsChange(next.join(', '))} placeholder={t('toolbar.hint.tags')} />
      </div>
      <div className="document-toolbar__row document-toolbar__row--actions">
        <span className="document-toolbar__status">{props.failed ? t('toolbar.meta.status.value.decryptFailed') : props.dirty ? t('toolbar.meta.modified.value') : t('toolbar.meta.cipher.empty')}</span>
        <span className="document-toolbar__timestamps">{t('toolbar.meta.created')}: {created} · {t('toolbar.meta.updated')}: {updated}</span>
        <div className="document-toolbar__actions">
          <button className="secondary-button" disabled={props.busy || !props.dirty || props.failed} onClick={props.onSave}>{t('toolbar.action.save')}</button>
          <button className="secondary-button" disabled={props.busy || !props.dirty} onClick={props.onDiscard}>{t('toolbar.action.reset')}</button>
          <button className="secondary-button document-toolbar__danger" disabled={props.busy || (props.failed === false && !props.title)} onClick={props.onDelete}>{t('toolbar.action.delete')}</button>
        </div>
      </div>
    </div>
    <div className="document-head">
      <input disabled={props.busy || props.failed} className="document-head__title" placeholder={t('note.title.placeholder')} value={props.title} onChange={event => props.onTitleChange(event.target.value)} />
      {props.dirty && <span className="document-head__hint">{t('toolbar.meta.modified.value')}</span>}
    </div>
  </>;
}
