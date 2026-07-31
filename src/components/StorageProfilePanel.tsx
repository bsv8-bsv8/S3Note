import type { ProviderId, StorageCatalogPlain, StorageProfileSummary } from '../lib/storageTypes';
import { listStorageProviders } from '../lib/storageProvider';
import { useI18n } from '../i18n/useI18n';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '../i18n/types';

export interface StorageProfileDraft {
  providerId: ProviderId;
  label: string;
  bucket: string;
  region: string;
  endpoint: string;
  accountId: string;
  r2TokenKind: 'account-api-token' | 'user-api-token';
  r2EndpointVariant: 'default' | 'eu' | 'fedramp';
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

interface StorageProfilePanelProps {
  catalog: StorageCatalogPlain | null;
  draft: StorageProfileDraft;
  editingProfileId: string | null;
  error: string;
  onDraftChange: (patch: Partial<StorageProfileDraft>) => void;
  onSelect: (profile: StorageProfileSummary) => void;
  onEdit: (profile: StorageProfileSummary) => void;
  onRemove: (profile: StorageProfileSummary) => void;
  onSave: () => void;
  onLogout: () => void;
  busy?: boolean;
  loading?: boolean;
}

export function StorageProfilePanel(props: StorageProfilePanelProps) {
  const { t, language, setLanguage } = useI18n();
  const update = (patch: Partial<StorageProfileDraft>) => props.onDraftChange(patch);
  const disabled = props.busy === true;
  return (
    <main className="shell">
      <label className="app-header__control app-header__control--language"><span>{t('header.language.label')}</span><select aria-label={t('header.language.aria')} value={language} onChange={(event) => setLanguage(event.target.value as SupportedLanguage)}>{SUPPORTED_LANGUAGES.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
      <h1>{t('profile.title')}</h1>
      <p>{t('profile.description')}</p>
      {props.loading && <p role="status">{t('profile.loading')}</p>}
      {props.catalog?.profiles.map((profile) => (
        <div className="profile-row" key={profile.id}>
          <button disabled={disabled} className="profile-choice" onClick={() => props.onSelect(profile)}>{profile.label} · {profile.providerId}</button>
          <button disabled={disabled} onClick={() => props.onEdit(profile)}>{t('profile.action.edit')}</button>
          <button disabled={disabled} onClick={() => props.onRemove(profile)}>{t('profile.action.remove')}</button>
        </div>
      ))}
      <label>{t('profile.field.provider')}<select disabled={disabled} value={props.draft.providerId} onChange={(event) => update({ providerId: event.target.value as ProviderId })}>
        {listStorageProviders().map((provider) => <option key={provider.providerId} value={provider.providerId}>{provider.label}</option>)}
      </select></label>
      <label>{t('profile.field.label')}<input disabled={disabled} placeholder={t('profile.field.label')} value={props.draft.label} onChange={(event) => update({ label: event.target.value })} /></label>
      <label>{t('profile.field.bucket')}<input disabled={disabled} placeholder={t('profile.field.bucket')} value={props.draft.bucket} onChange={(event) => update({ bucket: event.target.value })} /></label>
      {props.draft.providerId === 'cloudflare-r2' && <label>{t('profile.field.accountId')}<input disabled={disabled} placeholder={t('profile.field.accountId')} value={props.draft.accountId} onChange={(event) => update({ accountId: event.target.value })} /></label>}
      {props.draft.providerId === 'cloudflare-r2' && <label>{t('profile.field.endpointVariant')}<select disabled={disabled} value={props.draft.r2EndpointVariant} onChange={(event) => update({ r2EndpointVariant: event.target.value as StorageProfileDraft['r2EndpointVariant'] })}><option value="default">{t('profile.endpoint.default')}</option><option value="eu">{t('profile.endpoint.eu')}</option><option value="fedramp">{t('profile.endpoint.fedramp')}</option></select></label>}
      {props.draft.providerId === 'cloudflare-r2' && <label>{t('profile.field.tokenKind')}<select disabled={disabled} value={props.draft.r2TokenKind} onChange={(event) => update({ r2TokenKind: event.target.value as StorageProfileDraft['r2TokenKind'] })}><option value="account-api-token">{t('profile.token.account')}</option><option value="user-api-token">{t('profile.token.user')}</option></select></label>}
      {props.draft.providerId === 's3-compatible' && <>
        <label>{t('profile.field.endpoint')}<input disabled={disabled} placeholder={t('profile.field.endpoint')} value={props.draft.endpoint} onChange={(event) => update({ endpoint: event.target.value })} /></label>
        <label><input disabled={disabled} type="checkbox" checked={props.draft.forcePathStyle} onChange={(event) => update({ forcePathStyle: event.target.checked })} /> {t('profile.field.forcePathStyle')}</label>
      </>}
      {props.draft.providerId !== 'cloudflare-r2' && <label>{t('profile.field.region')}<input disabled={disabled} placeholder={t('profile.field.region')} value={props.draft.region} onChange={(event) => update({ region: event.target.value })} /></label>}
      <label>{t('profile.field.prefix')}<input disabled={disabled} placeholder={t('profile.field.prefix')} value={props.draft.prefix} onChange={(event) => update({ prefix: event.target.value })} /></label>
      <label>{t('profile.field.accessKeyId')}<input disabled={disabled} placeholder={t('profile.field.accessKeyId')} value={props.draft.accessKeyId} onChange={(event) => update({ accessKeyId: event.target.value })} /></label>
      <label>{t('profile.field.secretAccessKey')}<input disabled={disabled} placeholder={t('profile.field.secretAccessKey')} type="password" value={props.draft.secretAccessKey} onChange={(event) => update({ secretAccessKey: event.target.value })} /></label>
      <button disabled={disabled} onClick={props.onSave}>{props.editingProfileId ? t('profile.action.saveEdit') : t('profile.action.saveNew')}</button>
      <button disabled={disabled} onClick={props.onLogout}>{t('profile.action.logout')}</button>
      {props.error && <p className="error">{props.error}</p>}
    </main>
  );
}
