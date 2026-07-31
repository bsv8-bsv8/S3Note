import { useI18n } from '../i18n/useI18n';

export interface AppViewLaunchShellProps {
  failed: boolean;
  error?: string;
}

export function AppViewLaunchShell(props: AppViewLaunchShellProps) {
  const { t } = useI18n();
  return <main className="shell" role={props.failed ? 'alert' : 'status'} aria-live="polite">
    <h1>{props.failed ? t('appView.failed.title') : t('appView.launching.title')}</h1>
    <p>{props.failed ? t('appView.failed.description') : t('appView.launching.description')}</p>
    <p>{props.failed ? t('appView.failed.hint') : t('appView.launching.description')}</p>
    {props.error && <p className="error">{props.error}</p>}
  </main>;
}
