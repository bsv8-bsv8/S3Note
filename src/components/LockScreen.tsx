import { useEffect, useMemo, useState } from 'react';
import { normalizeOrigin } from '../lib/connectClient';
import { useI18n } from '../i18n/useI18n';

export const DEFAULT_TARGET_ORIGIN = 'https://keymaster.cc';
export type LockScreenMode = 'login' | 'resume' | 'resumeFailed';

export interface LockScreenStoredSession {
  sessionId: string;
  ownerPublicKeyHex: string;
  targetOrigin: string;
  resolvedAt: number;
}

export interface LockScreenProps {
  mode: LockScreenMode;
  targetInput: string;
  defaultTargetOrigin: string;
  lastError: string | null;
  isLoggingIn: boolean;
  storedSession: LockScreenStoredSession | null;
  onTargetInputChange: (value: string) => void;
  onUseDefault: () => void;
  onLogin: () => void;
  onResume: () => void;
}

export function LockScreen(props: LockScreenProps) {
  const { t } = useI18n();
  const [localInput, setLocalInput] = useState(props.targetInput);

  useEffect(() => setLocalInput(props.targetInput), [props.targetInput]);

  const normalized = useMemo(() => {
    if (!localInput.trim()) return null;
    try {
      return normalizeOrigin(localInput.trim());
    } catch {
      return null;
    }
  }, [localInput]);
  const trimmed = localInput.trim();
  const invalid = trimmed.length > 0 && normalized === null;
  const canSubmit = trimmed.length > 0 && normalized !== null && !props.isLoggingIn;
  const showResume = props.storedSession !== null && props.mode !== 'resumeFailed' && normalized === props.storedSession.targetOrigin;
  const relogin = props.storedSession !== null;

  function updateInput(value: string) {
    setLocalInput(value);
    props.onTargetInputChange(value);
  }

  return <div className="lock-screen">
    <div className="lock-screen__panel">
      <header className="lock-screen__header">
        <span className="lock-screen__eyebrow">{t('app.brand')}</span>
        <h1 className="lock-screen__title">{t('app.title')}</h1>
        <p className="lock-screen__subtitle">{t('lock.subtitle')}</p>
      </header>

      <section className="lock-screen__capabilities" aria-label={t('lock.highlights.title')}>
        <h2>{t('lock.highlights.title')}</h2>
        <ul>
          <li><strong>{t('lock.highlights.thresholdless.label')}</strong><span>{t('lock.highlights.thresholdless.desc')}</span></li>
          <li><strong>{t('lock.highlights.secure.label')}</strong><span>{t('lock.highlights.secure.desc')}</span></li>
          <li><strong>{t('lock.highlights.local.label')}</strong><span>{t('lock.highlights.local.desc')}</span></li>
          <li><strong>{t('lock.highlights.browserBound.label')}</strong><span>{t('lock.highlights.browserBound.desc')}</span></li>
          <li><strong>{t('lock.highlights.recovery.label')}</strong><span>{t('lock.highlights.recovery.desc')}</span></li>
        </ul>
      </section>

      {props.mode === 'resume' && <section className="lock-screen__status" role="status" aria-live="polite"><h3>{t('lock.status.resuming')}</h3><p>{t('lock.status.resuming.description')}</p></section>}
      {props.mode === 'resumeFailed' && <section className="lock-screen__status lock-screen__status--failed" role="alert"><h3>{t('lock.status.resumeFailed')}</h3><p>{t('lock.status.resumeFailed.description')}</p></section>}

      <form className="lock-screen__form" onSubmit={event => { event.preventDefault(); if (canSubmit) props.onLogin(); }}>
        <label className="lock-screen__field">
          <span className="lock-screen__field-label">{t('lock.field.target.label')}</span>
          <input className="lock-screen__input" value={localInput} onChange={event => updateInput(event.target.value)} placeholder={t('lock.field.target.placeholder', { defaultOrigin: props.defaultTargetOrigin })} spellCheck={false} autoComplete="off" aria-invalid={invalid} disabled={props.isLoggingIn} />
          <span className="lock-screen__field-hint">{invalid ? t('lock.field.target.hint.invalid') : normalized ? t('lock.field.target.hint.normalized', { origin: normalized }) : t('lock.field.target.hint.partial')}</span>
        </label>
        <div className="lock-screen__actions">
          <button type="button" className="secondary-button" onClick={() => { updateInput(props.defaultTargetOrigin); props.onUseDefault(); }} disabled={props.isLoggingIn || localInput === props.defaultTargetOrigin}>{t('lock.action.useDefault')}</button>
          <button type="submit" className="primary-button lock-screen__login" disabled={!canSubmit}>{props.isLoggingIn ? (relogin ? t('lock.action.relogin.opening') : t('lock.action.login.opening')) : relogin ? t('lock.action.relogin') : t('lock.action.login')}</button>
        </div>
      </form>

      {showResume && props.storedSession && <section className="lock-screen__resume" aria-label={t('lock.action.resume')}>
        <div className="lock-screen__resume-meta"><div><strong>{t('connect.row.sessionId')}:</strong> <code>{shortenId(props.storedSession.sessionId, 12)}</code></div><div><strong>{t('connect.row.publicKey')}:</strong> <code>{shortenId(props.storedSession.ownerPublicKeyHex, 8)}</code></div></div>
        <div className="lock-screen__actions"><button type="button" className="primary-button" onClick={props.onResume} disabled={props.isLoggingIn}>{props.isLoggingIn && props.mode === 'resume' ? t('lock.action.resume.opening') : t('lock.action.resume')}</button></div>
      </section>}

      {props.lastError && <div className="lock-screen__error" role="alert">{props.lastError}</div>}
      <footer className="lock-screen__footer"><p>{t('lock.footer')}</p></footer>
    </div>
  </div>;
}

function shortenId(value: string, head: number): string {
  return value.length <= head + 4 ? value : `${value.slice(0, head)}…${value.slice(-4)}`;
}
