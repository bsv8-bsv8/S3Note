import { useI18n } from '../i18n/useI18n';

export interface DirtyActionDialogProps {
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export function DirtyActionDialog(props: DirtyActionDialogProps) {
  const { t } = useI18n();
  return <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="dirty-action-title">
    <div className="confirm-dialog__box">
      <h3 id="dirty-action-title">{t('dirty.title')}</h3>
      <p>{t('dirty.description')}</p>
      <div className="confirm-dialog__actions">
        <button type="button" className="secondary-button" onClick={props.onCancel}>{t('action.cancel')}</button>
        <button type="button" className="secondary-button" onClick={props.onDiscard}>{t('dirty.action.discard')}</button>
        <button type="button" className="primary-button" onClick={props.onSave}>{t('saveOverlay.action.saveAndSwitch')}</button>
      </div>
    </div>
  </div>;
}
