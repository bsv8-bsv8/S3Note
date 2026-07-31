import { useI18n } from '../i18n/useI18n';

export interface SaveOverlayDialogProps {
  onCancel: () => void;
  mode?: 'save' | 'saveAndSwitch';
}

export function SaveOverlayDialog(props: SaveOverlayDialogProps) {
  const { t } = useI18n();
  return <div className="save-overlay" role="dialog" aria-modal="true" aria-labelledby="save-overlay-title">
    <div className="save-overlay__box" aria-live="polite">
      <div className="save-overlay__spinner" aria-hidden="true" />
      <h3 id="save-overlay-title" className="save-overlay__title">{t(props.mode === 'saveAndSwitch' ? 'saveOverlay.title.saveAndSwitch' : 'saveOverlay.title.save')}</h3>
      <p className="save-overlay__description">{t(props.mode === 'saveAndSwitch' ? 'saveOverlay.description.saveAndSwitch' : 'saveOverlay.description.save')}</p>
      <div className="save-overlay__actions"><button type="button" className="secondary-button" onClick={props.onCancel}>{t('saveOverlay.action.cancel')}</button></div>
    </div>
  </div>;
}
