import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';

export interface NameInputDialogProps {
  title: string;
  description?: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel?: string;
  validate?: (value: string) => string | null;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export function NameInputDialog(props: NameInputDialogProps) {
  const { t } = useI18n();
  const [value, setValue] = useState(props.initialValue);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.onCancel]);

  function confirm() {
    const next = value.trim();
    if (!next) {
      setError(t('nameDialog.error.empty'));
      return;
    }
    const validationError = props.validate?.(next);
    if (validationError) {
      setError(validationError);
      return;
    }
    props.onConfirm(next);
  }

  return <div className="name-dialog" role="dialog" aria-modal="true" aria-labelledby="name-dialog-title" onClick={event => { if (event.target === event.currentTarget) props.onCancel(); }}>
    <div className="name-dialog__box">
      <h3 id="name-dialog-title" className="name-dialog__title">{props.title}</h3>
      {props.description && <p className="name-dialog__description">{props.description}</p>}
      <input ref={inputRef} className="name-dialog__input" value={value} onChange={event => { setValue(event.target.value); setError(null); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); confirm(); } }} placeholder={props.placeholder} spellCheck={false} autoComplete="off" aria-invalid={error ? 'true' : undefined} />
      {error && <p className="name-dialog__error" role="alert">{error}</p>}
      <div className="name-dialog__actions"><button type="button" className="secondary-button" onClick={props.onCancel}>{t('action.cancel')}</button><button type="button" className="primary-button" onClick={confirm}>{props.confirmLabel ?? t('action.confirm')}</button></div>
    </div>
  </div>;
}
