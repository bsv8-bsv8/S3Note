import { useI18n } from '../i18n/useI18n';

export type PopupUiState = 'idle' | 'opening' | 'connected' | 'disconnected';

export interface ConnectStatusProps {
  state: PopupUiState;
  isLoggingIn: boolean;
  onResume: () => void;
  onLogout: () => void;
}

export function ConnectStatus(props: ConnectStatusProps) {
  const { t } = useI18n();
  const canResume = props.state === 'idle' || props.state === 'disconnected';
  const stateLabel = props.state === 'opening'
    ? t('connect.state.opening')
    : props.state === 'connected'
      ? t('connect.state.connected')
      : t('connect.action.resume');
  return <div className="connect-status">
    <button type="button" className={`connect-status__pill connect-status__pill--${props.state === 'connected' ? 'success' : props.state === 'opening' ? 'pending' : 'danger'}`} onClick={canResume ? props.onResume : undefined} disabled={!canResume || props.isLoggingIn}>
      <span className="connect-status__pill-dot" aria-hidden="true" />
      <span>{stateLabel}</span>
    </button>
    <button type="button" className="connect-status__logout" onClick={props.onLogout} disabled={props.isLoggingIn || props.state === 'opening'}>{t('connect.action.logout')}</button>
  </div>;
}
