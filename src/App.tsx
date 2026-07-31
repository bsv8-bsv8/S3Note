import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCipherDecryptRequest, buildCipherEncryptRequest, buildConnectLaunchRequest, buildConnectLoginRequest, buildConnectLogoutRequest, buildConnectResumeRequest, parseCipherDecryptResult, parseCipherEncryptResult, parseConnectLaunchResult, parseConnectSessionResult } from './lib/keymaster';
import { PopupSessionClient } from './lib/popupSessionClient';
import { S3NoteRepository } from './lib/s3NoteRepository';
import { S3NOTE_CIPHER_CONTENT_TYPE } from './lib/s3NoteFile';
import { encryptAndPutS3Note, openS3Note } from './lib/s3NoteWorkflow';
import { createObjectStore, getStorageProvider } from './lib/storageProvider';
import { NoteEditor } from './components/NoteEditor';
import { StorageProfilePanel, type StorageProfileDraft } from './components/StorageProfilePanel';
import { NotesSidebar } from './components/NotesSidebar';
import { DocumentToolbar } from './components/DocumentToolbar';
import { SaveOverlayDialog } from './components/SaveOverlayDialog';
import { DirtyActionDialog } from './components/DirtyActionDialog';
import { AppViewLaunchShell } from './components/AppViewLaunchShell';
import { normalizeOrigin, postReadyToOpener, readLaunchTokenFromUrl, readSessionWindowOriginFromUrl, stripLaunchTokenFromUrl, stripSessionWindowOriginFromUrl } from './lib/connectClient';
import { assertValidName, normalizePrefix, normalizeRelativeKeySegments } from './lib/objectPath';
import { loadConnectSessionHint, saveConnectSessionHint, clearConnectSessionHint, type StoredConnectSessionHint } from './lib/connectSessionStorage';
import { loadOwnerSidebarState, saveOwnerSidebarState } from './lib/sidebarState';
import { stableErrorCode } from './lib/errorCode';
import { applyResolvedAppTheme, getSystemThemeMediaQuery, loadAppThemePreference, resolveAppTheme, saveAppThemePreference, type AppThemePreference } from './lib/theme';
import { commitStorageCatalog, commitStorageProfileChange, listOwnerStorageProfileIds, readCatalogForOwner, readProfileForOwner, removeOwnerStorageProfile, type SealedStorageCipher } from './lib/sealedStorageConfig';
import { normalizeStorageCatalogPlain, normalizeStorageProfilePlain, summarizeStorageProfile } from './lib/storageProfile';
import { normalizeTags } from './lib/notes';
import type { ObjectStore, StorageCatalogPlain, StorageProfilePlain, StorageProfileSummary } from './lib/storageTypes';
import type { S3NoteTree } from './lib/s3NoteTree';
import { useI18n } from './i18n/useI18n';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from './i18n/types';
import { LockScreen, DEFAULT_TARGET_ORIGIN, type LockScreenMode } from './components/LockScreen';
import { NameInputDialog } from './components/NameInputDialog';
import { ConnectStatus } from './components/ConnectStatus';

const TARGET_ORIGIN = DEFAULT_TARGET_ORIGIN;
const launchToken = readLaunchTokenFromUrl();
const sessionWindowOrigin = launchToken ? readSessionWindowOriginFromUrl() : null;
let sessionClient = new PopupSessionClient({ targetOrigin: TARGET_ORIGIN, sessionWindowOrigin: sessionWindowOrigin ?? undefined, popupWidth: 520, popupHeight: 760, readyTimeoutMs: 10000, resultTimeoutMs: 60000 });
let sessionClientKey = `${TARGET_ORIGIN}|${sessionWindowOrigin ?? ''}`;

function ensureSessionClient(targetOrigin: string, targetSessionWindowOrigin: string | null = null): PopupSessionClient {
  const key = `${targetOrigin}|${targetSessionWindowOrigin ?? ''}`;
  if (key === sessionClientKey) return sessionClient;
  sessionClient.closeSession();
  sessionClient = new PopupSessionClient({ targetOrigin, sessionWindowOrigin: targetSessionWindowOrigin ?? undefined, popupWidth: 520, popupHeight: 760, readyTimeoutMs: 10000, resultTimeoutMs: 60000 });
  sessionClientKey = key;
  return sessionClient;
}
const id = () => crypto.randomUUID();
type Session = StoredConnectSessionHint;
type Editor = { key: string | null; folderId: string | null; title: string; tags: string; markdown: string; createdAt: number; updatedAt: number; dirty: boolean; loading: boolean; failed: boolean };
type PendingDirtyAction =
  | { kind: 'note'; noteKey: string }
  | { kind: 'profile'; summary: StorageProfileSummary }
  | { kind: 'new-note' }
  | { kind: 'move-note'; noteKey: string; target: string | null }
  | { kind: 'move-folder'; source: string; target: string | null }
  | { kind: 'manage-profiles' }
  | { kind: 'logout' };
type NameDialogState =
  | { kind: 'new-folder'; parent: string | null }
  | { kind: 'move-note'; noteKey: string; initialValue: string }
  | { kind: 'move-folder'; source: string; initialValue: string };
type AppStatusKey = 'app.status.disconnected' | 'app.status.connecting' | 'app.status.connectedProfiles' | 'app.status.probingBucket' | 'app.status.treeRefreshed' | 'app.status.relaunchAppView' | 'app.status.reconnect';
const emptyEditor = (): Editor => ({ key: null, folderId: null, title: '', tags: '', markdown: '', createdAt: Date.now(), updatedAt: Date.now(), dirty: false, loading: false, failed: false });
const emptyProfileForm = (): StorageProfileDraft => ({ providerId: 'aws-s3', label: 'S3Note', bucket: '', region: 'us-east-1', endpoint: '', accountId: '', r2TokenKind: 'account-api-token', r2EndpointVariant: 'default', prefix: '', accessKeyId: '', secretAccessKey: '', forcePathStyle: false });

function normalizeFolderTarget(value: string | null): string {
  if (!value || !value.trim()) return '';
  return `${normalizeRelativeKeySegments(value).join('/')}/`;
}

function editorContentIsDirty(editor: Editor, baseline: Editor): boolean {
  return editor.title !== baseline.title ||
    normalizeTags(editor.tags).join('\u0000') !== normalizeTags(baseline.tags).join('\u0000') ||
    editor.markdown !== baseline.markdown;
}

function asCipher(session: Session): SealedStorageCipher {
  return {
    encrypt: async params => { const result = await sessionClient.runRequest({ v: 1, type: 'request', id: id(), method: 'cipher.encrypt', params }); if (!result.ok) throw new Error(result.error.code); return result.result as never; },
    decrypt: async params => { const result = await sessionClient.runRequest({ v: 1, type: 'request', id: id(), method: 'cipher.decrypt', params }); if (!result.ok) throw new Error(result.error.code); return result.result as never; }
  };
}

export default function App() {
  const { t, language, setLanguage } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [session, setSession] = useState<Session | null>(null);
  const [lockTargetOrigin, setLockTargetOrigin] = useState(DEFAULT_TARGET_ORIGIN);
  const [catalog, setCatalog] = useState<StorageCatalogPlain | null>(null);
  const [profileCatalogLoading, setProfileCatalogLoading] = useState(false);
  const [profile, setProfile] = useState<StorageProfilePlain | null>(null);
  const [store, setStore] = useState<ObjectStore | null>(null);
  const [tree, setTree] = useState<S3NoteTree>({ notes: [], folders: [], unknown: [] });
  const [directoryLoaded, setDirectoryLoaded] = useState(false);
  const [directoryError, setDirectoryError] = useState(false);
  const [editor, setEditor] = useState<Editor>(emptyEditor);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [sidebarOpenOnMobile, setSidebarOpenOnMobile] = useState(false);
  const [appViewLaunchFailed, setAppViewLaunchFailed] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<AppStatusKey>('app.status.disconnected');
  const [lockScreenMode, setLockScreenMode] = useState<LockScreenMode>('login');
  const [themePreference, setThemePreference] = useState<AppThemePreference>(() => loadAppThemePreference());
  const [profileForm, setProfileForm] = useState<StorageProfileDraft>(emptyProfileForm);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [saveOverlay, setSaveOverlay] = useState(false);
  const [saveOverlayMode, setSaveOverlayMode] = useState<'save' | 'saveAndSwitch'>('save');
  const [pendingDirtyAction, setPendingDirtyAction] = useState<PendingDirtyAction | null>(null);
  const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
  const repository = useMemo(() => store ? new S3NoteRepository(store) : null, [store]);
  const storeRef = useRef<ObjectStore | null>(null);
  storeRef.current = store;
  const listAbortRef = useRef<AbortController | null>(null);
  const mountAbortRef = useRef<AbortController | null>(null);
  const openAbortRef = useRef<AbortController | null>(null);
  const openGenerationRef = useRef(0);
  const decryptRequestIdRef = useRef<string | null>(null);
  const saveRequestIdRef = useRef<string | null>(null);
  const saveAbortRef = useRef<AbortController | null>(null);
  const saveCancelledRef = useRef(false);
  const baselineRef = useRef<Editor>(emptyEditor());
  const mutationRef = useRef(false);
  const [mutating, setMutating] = useState(false);
  const sessionGenerationRef = useRef(0);
  const startupAttemptedRef = useRef(false);

  useEffect(() => {
    if (themePreference !== 'system') return;
    const mediaQuery = getSystemThemeMediaQuery();
    if (!mediaQuery) return;
    const applySystemTheme = () => applyResolvedAppTheme(resolveAppTheme('system'));
    applySystemTheme();
    mediaQuery.addEventListener?.('change', applySystemTheme);
    return () => mediaQuery.removeEventListener?.('change', applySystemTheme);
  }, [themePreference]);

  function abortCurrentOpenRequest(): void {
    openGenerationRef.current += 1;
    openAbortRef.current?.abort();
    openAbortRef.current = null;
    if (decryptRequestIdRef.current) sessionClient.cancelRequest(decryptRequestIdRef.current);
    decryptRequestIdRef.current = null;
  }

  function abortCurrentDataRequests(): void {
    abortCurrentOpenRequest();
    listAbortRef.current?.abort();
    listAbortRef.current = null;
    mountAbortRef.current?.abort();
    mountAbortRef.current = null;
  }

  function clearMountedData(): void {
    storeRef.current?.dispose();
    storeRef.current = null;
    setProfile(null);
    setStore(null);
    setTree({ notes: [], folders: [], unknown: [] });
    setDirectoryLoaded(false);
    setDirectoryError(false);
    setSelectedFolder(null);
    setProfileForm(emptyProfileForm());
    setEditingProfileId(null);
    const nextEditor = emptyEditor();
    baselineRef.current = nextEditor;
    setEditor(nextEditor);
  }

  async function runMutation<T>(operation: () => Promise<T>): Promise<T | undefined> {
    if (mutationRef.current) return undefined;
    mutationRef.current = true;
    setMutating(true);
    try {
      return await operation();
    } finally {
      mutationRef.current = false;
      setMutating(false);
    }
  }

  function operationError(error: unknown, fallback: string): string {
    return t('app.error.operationFailure', { code: stableErrorCode(error, fallback) });
  }

  function updateEditorDraft(patch: Partial<Pick<Editor, 'title' | 'tags' | 'markdown'>>): void {
    setEditor(old => {
      const next = { ...old, ...patch };
      return { ...next, dirty: editorContentIsDirty(next, baselineRef.current) };
    });
  }

  function runPendingDirtyAction(action: PendingDirtyAction): void {
    switch (action.kind) {
      case 'note': void openNote(action.noteKey, true); break;
      case 'profile': void switchProfile(action.summary, true); break;
      case 'new-note': newNote(true); break;
      // A dirty note may have been renamed while it was being saved. Use the
      // post-save baseline key so the follow-up move targets the new object,
      // not the old key that was captured when the drag started.
      case 'move-note': void moveNoteToFolder(baselineRef.current.key ?? action.noteKey, action.target, true); break;
      case 'move-folder': void moveFolderTo(action.source, action.target, true); break;
      case 'manage-profiles': manageProfiles(true); break;
      case 'logout': void logout(true); break;
    }
  }

  function savePendingDirtyAction(): void {
    const action = pendingDirtyAction;
    if (!action) return;
    setSaveOverlayMode('saveAndSwitch');
    void saveNote(() => {
      setPendingDirtyAction(null);
      // saveNote is still inside runMutation when this callback fires; defer
      // the follow-up until the mutation lock has been released.
      queueMicrotask(() => runPendingDirtyAction(action));
    });
  }

  function discardPendingDirtyAction(): void {
    const action = pendingDirtyAction;
    if (!action) return;
    setPendingDirtyAction(null);
    discardChanges();
    runPendingDirtyAction(action);
  }

  const refresh = useCallback(async (target = store): Promise<boolean> => {
    if (!target) return false;
    listAbortRef.current?.abort(); const controller = new AbortController(); listAbortRef.current = controller;
    try { const result = await new S3NoteRepository(target).listTree(controller.signal); if (controller.signal.aborted) return false; setTree(result); setDirectoryLoaded(true); setDirectoryError(false); setExpandedFolders(previous => new Set([...previous].filter(folderId => result.folders.some(folder => folder.id === folderId)))); setStatus('app.status.treeRefreshed'); setError(''); return true; }
    catch (err) { if (controller.signal.aborted) return false; setDirectoryError(true); setError(operationError(err, 'directory_read_failed')); return false; }
  }, [store, t]);

  const mount = useCallback(async (nextProfile: StorageProfilePlain, expectedGeneration = sessionGenerationRef.current, validatedStore?: ObjectStore): Promise<boolean> => {
    abortCurrentDataRequests();
    clearMountedData();
    setStatus('app.status.probingBucket');
    setError('');
    const nextStore = validatedStore ?? createObjectStore(nextProfile);
    const controller = new AbortController();
    mountAbortRef.current = controller;
    try {
      if (!validatedStore) await nextStore.probe({ abortSignal: controller.signal });
    } catch (error) {
      if (mountAbortRef.current === controller) mountAbortRef.current = null;
      if (!validatedStore) nextStore.dispose();
      if (controller.signal.aborted) return false;
      throw error;
    }
    if (mountAbortRef.current === controller) mountAbortRef.current = null;
    if (controller.signal.aborted || expectedGeneration !== sessionGenerationRef.current) {
      if (!validatedStore) nextStore.dispose();
      return false;
    }
    // Keep the ref in sync before scheduling React state updates so a
    // synchronous pagehide can dispose this client even before the next
    // render has committed `store`.
    storeRef.current = nextStore;
    setProfile(nextProfile);
    setStore(nextStore);
    await refresh(nextStore);
    return true;
  }, [refresh]);

  const restoreProfiles = useCallback(async (nextSession: Session, expectedGeneration: number) => {
    const storedCatalog = await readCatalogForOwner(nextSession.ownerPublicKeyHex, nextSession.sessionId, asCipher(nextSession));
    if (expectedGeneration !== sessionGenerationRef.current) return;
    // Keep the non-secret catalog visible even when decrypting the active
    // profile fails. The user must still be able to remove or edit a broken
    // sealed profile instead of losing the only recovery control.
    setCatalog(storedCatalog ?? { v: 2, activeProfileId: null, profiles: [], updatedAt: Date.now() });
    const availableProfileIds = listOwnerStorageProfileIds(nextSession.ownerPublicKeyHex);
    const catalogProfileIds = storedCatalog?.profiles.map(profile => profile.id) ?? [];
    // A valid-but-empty catalog can still be stale after a previous catalog
    // write failure. Prefer its ordering when it has entries, otherwise use
    // the sealed records that are actually present for this owner.
    const candidateProfileIds = catalogProfileIds.length > 0 ? catalogProfileIds : availableProfileIds;
    if ((!storedCatalog || storedCatalog.profiles.length === 0) && availableProfileIds.length > 0) {
      const recoveredProfiles = (await Promise.all(availableProfileIds.map(async profileId => {
        try {
          return await readProfileForOwner(nextSession.ownerPublicKeyHex, profileId, nextSession.sessionId, asCipher(nextSession));
        } catch {
          return null;
        }
      }))).filter((profile): profile is StorageProfilePlain => profile !== null);
      if (expectedGeneration !== sessionGenerationRef.current) return;
      const activeProfile = recoveredProfiles[0];
      if (!activeProfile) throw new Error('profile_catalog_decrypt_failed');
      const recoveredCatalog = normalizeStorageCatalogPlain({
        v: 2,
        activeProfileId: activeProfile.id,
        profiles: recoveredProfiles.map(summarizeStorageProfile),
        updatedAt: Date.now()
      });
      setCatalog(recoveredCatalog);
      await mount(activeProfile, expectedGeneration);
      if (expectedGeneration !== sessionGenerationRef.current) return;
      await commitStorageCatalog({
        ownerPublicKeyHex: nextSession.ownerPublicKeyHex,
        connectSessionId: nextSession.sessionId,
        cipher: asCipher(nextSession),
        catalog: recoveredCatalog
      });
      return;
    }
    const activeProfileId = storedCatalog?.activeProfileId && availableProfileIds.includes(storedCatalog.activeProfileId)
      ? storedCatalog.activeProfileId
      : candidateProfileIds.find(profileId => availableProfileIds.includes(profileId)) ?? null;
    if (!activeProfileId) {
      return;
    }
    const next = await readProfileForOwner(nextSession.ownerPublicKeyHex, activeProfileId, nextSession.sessionId, asCipher(nextSession));
    if (expectedGeneration !== sessionGenerationRef.current) return;
    if (!next) {
      return;
    }
    const summary = summarizeStorageProfile(next);
    const recoveredCatalog = normalizeStorageCatalogPlain({
      v: 2,
      activeProfileId: summary.id,
      profiles: storedCatalog
        ? [...storedCatalog.profiles.filter(profile => availableProfileIds.includes(profile.id) && profile.id !== summary.id), summary]
        : [summary],
      updatedAt: Date.now()
    });
    setCatalog(recoveredCatalog);
    await mount(next, expectedGeneration);
    if (expectedGeneration !== sessionGenerationRef.current) return;
    await commitStorageCatalog({
      ownerPublicKeyHex: nextSession.ownerPublicKeyHex,
      connectSessionId: nextSession.sessionId,
      cipher: asCipher(nextSession),
      catalog: recoveredCatalog
    });
  }, [mount]);

  const acceptSession = useCallback(async (value: Session) => { const expectedGeneration = ++sessionGenerationRef.current; abortCurrentDataRequests(); clearMountedData(); setCatalog(null); saveConnectSessionHint(value); setSession(value); setProfileCatalogLoading(true); setStatus('app.status.connectedProfiles'); try { await restoreProfiles(value, expectedGeneration); } catch (err) { if (expectedGeneration === sessionGenerationRef.current) setError(tRef.current('app.error.operationFailure', { code: stableErrorCode(err, 'profile_catalog_read_failed') })); } finally { if (expectedGeneration === sessionGenerationRef.current) setProfileCatalogLoading(false); } }, [restoreProfiles]);

  useEffect(() => { if (!session) { setExpandedFolders(new Set()); return; } setExpandedFolders(new Set(loadOwnerSidebarState(session.ownerPublicKeyHex) ?? [])); }, [session]);

  useEffect(() => {
    const handlePageHide = () => {
      ++sessionGenerationRef.current;
      abortCurrentDataRequests();
      saveCancelledRef.current = true;
      saveAbortRef.current?.abort();
      if (saveRequestIdRef.current) sessionClient.cancelRequest(saveRequestIdRef.current);
      clearMountedData();
      setProfileForm(emptyProfileForm());
      setEditingProfileId(null);
      sessionClient.closeSession();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, []);

  useEffect(() => { if (startupAttemptedRef.current) return; startupAttemptedRef.current = true; (async () => { try { if (launchToken) { if (!sessionWindowOrigin) throw new Error('appview_launch_unavailable'); await sessionClient.adoptOpener(); if (!postReadyToOpener(sessionWindowOrigin)) throw new Error('appview_launch_unavailable'); const result = await sessionClient.runRequest(buildConnectLaunchRequest({ launchToken, requestId: id() })); if (!result.ok) throw new Error(result.error.code); const parsed = parseConnectLaunchResult(result.result as never); stripLaunchTokenFromUrl(); stripSessionWindowOriginFromUrl(); await acceptSession({ v: 1, sessionId: parsed.connectSessionId, ownerPublicKeyHex: parsed.ownerPublicKeyHex, targetOrigin: sessionWindowOrigin, claimsSnapshot: parsed.claims, resolvedAt: parsed.resolvedAt }); return; } const hint = loadConnectSessionHint(); if (!hint) return; setLockTargetOrigin(hint.targetOrigin); setLockScreenMode('resume'); const result = await ensureSessionClient(hint.targetOrigin).runRequest(buildConnectResumeRequest({ connectSessionId: hint.sessionId, requestId: id() })); if (result.ok) { const parsed = parseConnectSessionResult(result.result as never); await acceptSession({ ...hint, sessionId: parsed.connectSessionId, ownerPublicKeyHex: parsed.ownerPublicKeyHex, claimsSnapshot: parsed.claims, resolvedAt: parsed.resolvedAt }); } else { clearConnectSessionHint(); setLockScreenMode('resumeFailed'); } } catch (err) { setStatus(launchToken ? 'app.status.relaunchAppView' : 'app.status.reconnect'); if (launchToken) { setAppViewLaunchFailed(true); setError(tRef.current('app.error.launchFailure', { code: stableErrorCode(err, 'appview_launch_failed') })); } else setLockScreenMode('resumeFailed'); } })(); }, []);

  async function login() {
    setError('');
    setLockScreenMode('login');
    setStatus('app.status.connecting');
    try {
      const normalizedTargetOrigin = normalizeOrigin(lockTargetOrigin);
      const result = await ensureSessionClient(normalizedTargetOrigin).runRequest(buildConnectLoginRequest({ origin: location.origin, text: t('app.connect.loginText'), ttlSeconds: 300, requestId: id() }));
      if (!result.ok) throw new Error(result.error.code);
      const parsed = parseConnectSessionResult(result.result as never);
      await acceptSession({ v: 1, sessionId: parsed.connectSessionId, ownerPublicKeyHex: parsed.ownerPublicKeyHex, targetOrigin: normalizedTargetOrigin, claimsSnapshot: parsed.claims, resolvedAt: parsed.resolvedAt });
    } catch (err) {
      setError(operationError(err, 'connect_failed'));
    }
  }

  async function resumeSession() {
    const hint = loadConnectSessionHint();
    if (!hint) return;
    setError('');
    setLockScreenMode('resume');
    setStatus('app.status.connecting');
    try {
      const result = await ensureSessionClient(hint.targetOrigin).runRequest(buildConnectResumeRequest({ connectSessionId: hint.sessionId, requestId: id() }));
      if (!result.ok) {
        clearConnectSessionHint();
        throw new Error(result.error.code);
      }
      const parsed = parseConnectSessionResult(result.result as never);
      await acceptSession({ ...hint, sessionId: parsed.connectSessionId, ownerPublicKeyHex: parsed.ownerPublicKeyHex, claimsSnapshot: parsed.claims, resolvedAt: parsed.resolvedAt });
    } catch (err) {
      setLockScreenMode('resumeFailed');
      setError(operationError(err, 'resume_failed'));
    }
  }

  async function saveProfile() {
    if (!session || mutationRef.current) return;
    const expectedGeneration = sessionGenerationRef.current;
    await runMutation(async () => {
      setError('');
      let validationStore: ObjectStore | null = null;
      try {
      const now = Date.now(); const previous = editingProfileId ? catalog?.profiles.find(item => item.id === editingProfileId) : undefined; const draftProfile = normalizeStorageProfilePlain({ v: 2, id: editingProfileId ?? id(), label: profileForm.label, providerId: profileForm.providerId, auth: { kind: 'access-key', accessKeyId: profileForm.accessKeyId, secretAccessKey: profileForm.secretAccessKey }, providerMetadata: profileForm.providerId === 'cloudflare-r2' ? { r2TokenKind: profileForm.r2TokenKind } : undefined, connection: profileForm.providerId === 'aws-s3' ? { region: profileForm.region, bucket: profileForm.bucket, prefix: normalizePrefix(profileForm.prefix) } : profileForm.providerId === 'cloudflare-r2' ? { accountId: profileForm.accountId, endpointVariant: profileForm.r2EndpointVariant, bucket: profileForm.bucket, prefix: normalizePrefix(profileForm.prefix) } : { endpoint: profileForm.endpoint, region: profileForm.region, bucket: profileForm.bucket, prefix: normalizePrefix(profileForm.prefix), forcePathStyle: profileForm.forcePathStyle }, createdAt: previous?.createdAt ?? now, updatedAt: now });
      const next = getStorageProvider(draftProfile.providerId).normalizeProfile(draftProfile);
      // Validate the connection before replacing a usable local profile. This
      // mirrors S3Disk: bad credentials, bucket, permissions, or CORS must not
      // become the new active configuration.
      validationStore = createObjectStore(next);
      await validationStore.probe();
      if (expectedGeneration !== sessionGenerationRef.current) return;
      const summary = summarizeStorageProfile(next);
      const currentActiveProfileId = catalog?.activeProfileId ?? null;
      const shouldActivate = !currentActiveProfileId || currentActiveProfileId === editingProfileId;
      const nextCatalog = normalizeStorageCatalogPlain({ v: 2, activeProfileId: shouldActivate ? next.id : currentActiveProfileId, profiles: previous ? (catalog?.profiles ?? []).map(item => item.id === next.id ? summary : item) : [...(catalog?.profiles ?? []), summary], updatedAt: now });
      const committedCatalog = await commitStorageProfileChange({ ownerPublicKeyHex: session.ownerPublicKeyHex, connectSessionId: session.sessionId, cipher: asCipher(session), profile: next, catalog: nextCatalog }); setEditingProfileId(null); setProfileForm(emptyProfileForm()); setCatalog(committedCatalog); if (shouldActivate) { const mounted = await mount(next, expectedGeneration, validationStore); if (mounted) validationStore = null; }
      } catch (err) { if (expectedGeneration === sessionGenerationRef.current) setError(operationError(err, 'profile_save_failed')); }
      finally { validationStore?.dispose(); }
    });
  }

  async function switchProfile(summary: StorageProfileSummary, skipDirty = false) { if (!session || mutationRef.current) return; if (editor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'profile', summary }); return; } abortCurrentDataRequests(); clearMountedData(); await runMutation(async () => { const expectedGeneration = sessionGenerationRef.current; let validatedStore: ObjectStore | null = null; try { const next = await readProfileForOwner(session.ownerPublicKeyHex, summary.id, session.sessionId, asCipher(session)); if (!next) throw new Error('profile_cipher_missing'); validatedStore = createObjectStore(next); await validatedStore.probe(); if (expectedGeneration !== sessionGenerationRef.current) return; const nextCatalog = catalog ? normalizeStorageCatalogPlain({ ...catalog, activeProfileId: summary.id, updatedAt: Date.now() }) : null; const committedCatalog = nextCatalog ? await commitStorageCatalog({ ownerPublicKeyHex: session.ownerPublicKeyHex, connectSessionId: session.sessionId, cipher: asCipher(session), catalog: nextCatalog }) : null; setCatalog(committedCatalog); setProfileForm(emptyProfileForm()); const mounted = await mount(next, expectedGeneration, validatedStore); if (mounted) validatedStore = null; } catch (err) { if (expectedGeneration === sessionGenerationRef.current) setError(operationError(err, 'profile_switch_failed')); } finally { validatedStore?.dispose(); } }); }
  async function editProfile(summary: StorageProfileSummary) { if (!session || mutationRef.current) return; try { const next = await readProfileForOwner(session.ownerPublicKeyHex, summary.id, session.sessionId, asCipher(session)); if (!next) throw new Error('profile_cipher_missing'); const c = next.connection; setEditingProfileId(next.id); setProfileForm({ providerId: next.providerId, label: next.label, bucket: c.bucket, region: 'region' in c ? c.region : 'us-east-1', endpoint: 'endpoint' in c ? c.endpoint : '', accountId: 'accountId' in c ? c.accountId : '', r2TokenKind: next.providerMetadata?.r2TokenKind ?? 'account-api-token', r2EndpointVariant: 'endpointVariant' in c ? c.endpointVariant : 'default', prefix: c.prefix, accessKeyId: next.auth.accessKeyId, secretAccessKey: next.auth.secretAccessKey, forcePathStyle: 'forcePathStyle' in c ? c.forcePathStyle : false }); } catch (err) { setEditingProfileId(summary.id); setProfileForm({ ...emptyProfileForm(), providerId: summary.providerId, label: summary.label }); setError(operationError(err, 'profile_read_failed')); } }
  async function removeProfile(summary: StorageProfileSummary) { if (!session || mutationRef.current || !window.confirm(t('app.confirm.removeProfile', { label: summary.label }))) return; const removingActive = profile?.id === summary.id; if (removingActive) { abortCurrentDataRequests(); clearMountedData(); } await runMutation(async () => { try { const nextCatalog: StorageCatalogPlain = { v: 2, activeProfileId: catalog?.activeProfileId === summary.id ? null : catalog?.activeProfileId ?? null, profiles: (catalog?.profiles ?? []).filter(item => item.id !== summary.id), updatedAt: Date.now() }; await commitStorageCatalog({ ownerPublicKeyHex: session.ownerPublicKeyHex, connectSessionId: session.sessionId, cipher: asCipher(session), catalog: nextCatalog }); removeOwnerStorageProfile(session.ownerPublicKeyHex, summary.id); setCatalog(nextCatalog); setProfileForm(emptyProfileForm()); setEditingProfileId(null); } catch (err) { setError(operationError(err, 'profile_remove_failed')); } }); }

  async function openNote(noteKey: string, skipDirty = false) { if (!directoryLoaded || !repository || !session || !store) return; if (editor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'note', noteKey }); return; } abortCurrentOpenRequest(); const generation = openGenerationRef.current; const controller = new AbortController(); openAbortRef.current = controller; let decryptRequestId: string | null = null; setEditor(old => ({ ...old, loading: true, failed: false })); try { const opened = await openS3Note({ repository, store, noteKey, ownerPublicKeyHex: session.ownerPublicKeyHex, signal: controller.signal, decrypt: async cipher => { decryptRequestId = id(); decryptRequestIdRef.current = decryptRequestId; const result = await sessionClient.runRequest(buildCipherDecryptRequest({ connectSessionId: session.sessionId, text: 'S3Note Markdown', nonceBase64: cipher.nonceBase64, cipherbytesBase64: cipher.cipherbytesBase64, requestId: decryptRequestId })); if (decryptRequestIdRef.current === decryptRequestId) decryptRequestIdRef.current = null; if (!result.ok) throw new Error(result.error.code); return parseCipherDecryptResult(result.result as never); } }); if (generation !== openGenerationRef.current || controller.signal.aborted) return; setSelectedFolder(opened.folderId); const nextEditor = { ...opened, tags: opened.tags.join(', '), dirty: false, loading: false, failed: false }; baselineRef.current = nextEditor; setEditor(nextEditor); setError(''); } catch (err) { if (decryptRequestId && decryptRequestIdRef.current === decryptRequestId) decryptRequestIdRef.current = null; if (controller.signal.aborted || generation !== openGenerationRef.current) return; const parts = noteKey.split('/'); const folderId = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : null; const title = parts.at(-1)!.replace(/\.s3note$/, ''); const failedEditor = { ...emptyEditor(), key: noteKey, folderId, title, failed: true }; baselineRef.current = failedEditor; setEditor(failedEditor); setError(operationError(err, 's3note_open_failed')); } }

  function newNote(skipDirty = false) { if (!directoryLoaded) return; if (editor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'new-note' }); return; } abortCurrentOpenRequest(); const nextEditor = { ...emptyEditor(), folderId: selectedFolder }; baselineRef.current = nextEditor; setEditor(nextEditor); }
  async function saveNote(onSaved?: () => void): Promise<void> {
    if (!directoryLoaded || !repository || !session || !store || editor.loading || editor.failed || mutationRef.current || saveOverlay) return;
    let title: string;
    try {
      title = assertValidName(editor.title);
    } catch (err) {
      setError(operationError(err, 'invalid_note_title'));
      return;
    }
    const folder = editor.folderId ?? '';
    const nextKey = `${folder}${title}.s3note`;
    if (tree.notes.some(note => note.id === nextKey && note.id !== editor.key)) {
      setError(t('app.error.sameFolderConflict', { name: title }));
      return;
    }
    const draft = editor;
    const activeSession = session;
    const activeStore = store;
    const activeRepository = repository;
    saveCancelledRef.current = false;
    const saveController = new AbortController();
    saveAbortRef.current = saveController;
    if (!onSaved) setSaveOverlayMode('save');
    setSaveOverlay(true);
    await runMutation(async () => {
      let requestId: string | null = null;
      let putCompleted = false;
      try {
        const saved = await encryptAndPutS3Note({
          repository: activeRepository,
          folderId: folder,
          title,
          tags: draft.tags.split(/[,，\s]+/).filter(Boolean),
          markdown: draft.markdown,
          createdAt: draft.createdAt,
          ownerPublicKeyHex: activeSession.ownerPublicKeyHex,
          existingKey: draft.key ? `${activeStore.display.rootPrefix}${draft.key}` : undefined,
          signal: saveController.signal,
          encrypt: async markdown => {
            requestId = id();
            saveRequestIdRef.current = requestId;
            const result = await sessionClient.runRequest(buildCipherEncryptRequest({ connectSessionId: activeSession.sessionId, text: 'S3Note Markdown', contentType: S3NOTE_CIPHER_CONTENT_TYPE, markdown, requestId }));
            if (saveRequestIdRef.current === requestId) saveRequestIdRef.current = null;
            if (!result.ok) throw new Error(result.error.code);
            return parseCipherEncryptResult(result.result as never);
          },
          isCancelled: () => saveCancelledRef.current
        });
        if (!saved) return;
        putCompleted = true;
        let deleteWarning = '';
        if (saveCancelledRef.current && draft.key && draft.key !== nextKey) {
          deleteWarning = t('app.warning.oldFileKept');
        } else if (draft.key && draft.key !== nextKey) {
          try { await activeRepository.delete(`${activeStore.display.rootPrefix}${draft.key}`); } catch { deleteWarning = t('app.warning.oldFileDeleteFailed'); }
        }
        const nextEditor = { ...draft, key: nextKey, title, updatedAt: saved.updatedAt, dirty: false };
        baselineRef.current = nextEditor;
        setEditor(nextEditor);
        const refreshed = await refresh(activeStore);
        if (!refreshed) setError(t('app.error.savedButRefreshFailed'));
        if (deleteWarning) setError(deleteWarning);
        if (!saveCancelledRef.current) onSaved?.();
      } catch (err) {
        if (!saveCancelledRef.current || putCompleted) setError(operationError(err, 's3note_save_failed'));
      } finally {
        if (requestId && saveRequestIdRef.current === requestId) saveRequestIdRef.current = null;
        if (saveAbortRef.current === saveController) saveAbortRef.current = null;
        setSaveOverlay(false);
      }
    });
  }
  function cancelSave() {
    if (!saveOverlay) return;
    saveCancelledRef.current = true;
    saveAbortRef.current?.abort();
    if (saveRequestIdRef.current) sessionClient.cancelRequest(saveRequestIdRef.current);
    saveRequestIdRef.current = null;
    sessionClient.closeSession();
    setSaveOverlay(false);
  }
  async function deleteNote() { if (!directoryLoaded || !repository || !editor.key || !window.confirm(t('app.confirm.deleteNote'))) return; await runMutation(async () => { try { await repository.delete(`${store!.display.rootPrefix}${editor.key}`); const nextEditor = emptyEditor(); baselineRef.current = nextEditor; setEditor(nextEditor); await refresh(); } catch (err) { setError(operationError(err, 's3note_delete_failed')); } }); }
  async function moveNoteToFolder(noteKey: string, target: string | null, skipDirty = false) { if (!directoryLoaded || !repository || !store || !noteKey) return; const activeEditor = skipDirty ? baselineRef.current : editor; if (activeEditor.key === noteKey && activeEditor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'move-note', noteKey, target }); return; } await runMutation(async () => { try { const targetFolder = normalizeFolderTarget(target); const targetKey = `${targetFolder}${noteKey.split('/').at(-1)}`; if (targetKey === noteKey) throw new Error('s3note_folder_target_invalid'); if (tree.notes.some(note => note.id === targetKey)) throw new Error('s3note_target_exists'); await repository.moveNote(`${store.display.rootPrefix}${noteKey}`, `${store.display.rootPrefix}${targetKey}`); if (activeEditor.key === noteKey) { const nextEditor = { ...activeEditor, key: targetKey, folderId: targetFolder || null, dirty: false }; baselineRef.current = nextEditor; setEditor(nextEditor); } await refresh(); } catch (err) { await refresh(); setError(operationError(err, 's3note_move_failed')); } }); }
  async function moveCurrentNote() { if (!directoryLoaded || !editor.key) return; setNameDialog({ kind: 'move-note', noteKey: editor.key, initialValue: editor.folderId ?? '' }); }
  async function deleteFolder() { if (!directoryLoaded || !repository || !selectedFolder || !window.confirm(t('app.confirm.deleteFolder'))) return; await runMutation(async () => { try { await repository.deleteEmptyFolder(selectedFolder); setSelectedFolder(null); await refresh(); } catch (err) { setError(operationError(err, 's3note_folder_delete_failed')); } }); }
  async function moveFolderTo(source: string, target: string | null, skipDirty = false) { if (!directoryLoaded || !repository) return; let normalizedSource: string; let normalizedTarget: string; try { normalizedSource = normalizeFolderTarget(source); normalizedTarget = normalizeFolderTarget(target); } catch (err) { setError(operationError(err, 's3note_folder_move_failed')); return; } const activeEditor = skipDirty ? baselineRef.current : editor; if (activeEditor.key?.startsWith(normalizedSource) && activeEditor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'move-folder', source, target }); return; } await runMutation(async () => { try { await repository.moveFolder(normalizedSource, normalizedTarget); setSelectedFolder(normalizedTarget || null); if (activeEditor.key?.startsWith(normalizedSource)) { const nextKey = `${normalizedTarget}${activeEditor.key.slice(normalizedSource.length)}`; const nextFolder = nextKey.includes('/') ? `${nextKey.slice(0, nextKey.lastIndexOf('/') + 1)}` : null; const nextEditor = { ...activeEditor, key: nextKey, folderId: nextFolder, dirty: false }; baselineRef.current = nextEditor; setEditor(nextEditor); } await refresh(); } catch (err) { await refresh(); setError(operationError(err, 's3note_folder_move_failed')); } }); }
  async function moveFolder() { if (!selectedFolder) return; setNameDialog({ kind: 'move-folder', source: selectedFolder, initialValue: selectedFolder }); }
  async function createFolder(name?: string) { if (!directoryLoaded || !repository) return; if (!name) { setNameDialog({ kind: 'new-folder', parent: selectedFolder }); return; } await runMutation(async () => { try { await repository.createFolder(selectedFolder, name); await refresh(); } catch (err) { setError(operationError(err, 's3note_folder_create_failed')); } }); }
  async function logout(skipDirty = false) { if (editor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'logout' }); return; } ++sessionGenerationRef.current; abortCurrentDataRequests(); clearMountedData(); try { if (session) await sessionClient.runRequest(buildConnectLogoutRequest({ connectSessionId: session.sessionId, requestId: id() })); } catch { /* remote logout best effort, local state still clears */ } finally { sessionClient.closeSession(); } clearConnectSessionHint(); setSession(null); setProfileCatalogLoading(false); setCatalog(null); setProfileForm(emptyProfileForm()); setEditingProfileId(null); }
  function discardChanges() { const nextEditor = { ...baselineRef.current, dirty: false }; setEditor(nextEditor); }
  function changeTheme(preference: AppThemePreference) { setThemePreference(preference); saveAppThemePreference(preference); applyResolvedAppTheme(resolveAppTheme(preference)); }
  function manageProfiles(skipDirty = false) { if (editor.dirty && !skipDirty) { setPendingDirtyAction({ kind: 'manage-profiles' }); return; } abortCurrentDataRequests(); clearMountedData(); setProfileForm(emptyProfileForm()); setEditingProfileId(null); }
  function toggleFolder(folderId: string) { setExpandedFolders(previous => { const next = new Set(previous); if (next.has(folderId)) next.delete(folderId); else next.add(folderId); if (session) saveOwnerSidebarState(session.ownerPublicKeyHex, [...next]); return next; }); setSelectedFolder(folderId); setSidebarOpenOnMobile(false); }

  if (!session) {
    const storedHint = loadConnectSessionHint();
    if (launchToken) return <AppViewLaunchShell failed={appViewLaunchFailed} error={error} />;
    return <LockScreen mode={lockScreenMode} targetInput={lockTargetOrigin} defaultTargetOrigin={TARGET_ORIGIN} lastError={error || null} isLoggingIn={status === 'app.status.connecting'} storedSession={storedHint} onTargetInputChange={setLockTargetOrigin} onUseDefault={() => setLockTargetOrigin(TARGET_ORIGIN)} onLogin={() => { void login(); }} onResume={() => { void resumeSession(); }} />;
  }
  if (!profile) return <StorageProfilePanel catalog={catalog} draft={profileForm} editingProfileId={editingProfileId} error={error} loading={profileCatalogLoading} busy={mutating || profileCatalogLoading} onDraftChange={(patch) => setProfileForm((current) => ({ ...current, ...patch }))} onSelect={switchProfile} onEdit={editProfile} onRemove={removeProfile} onSave={saveProfile} onLogout={logout} />;
  return <main className="app-shell">
    <header className="app-header">
      <div className="app-header__brand"><h1>S3Note</h1><span className="app-header__status">{t(status)} · {profile.label} · {profile.providerId} · {profile.connection.bucket} · {profile.connection.prefix || '/'}</span></div>
      <div className="app-header__tools">
        <button type="button" className={`app-header__sidebar-toggle ${sidebarOpenOnMobile ? 'is-open' : 'is-closed'}`} aria-label={sidebarOpenOnMobile ? t('header.sidebar.toggle.close') : t('header.sidebar.toggle.open')} title={sidebarOpenOnMobile ? t('header.sidebar.toggle.close') : t('header.sidebar.toggle.open')} onClick={() => setSidebarOpenOnMobile(value => !value)}>
          <span className="app-header__sidebar-toggle-pane" aria-hidden="true"><span /><span /></span>
          <span>{sidebarOpenOnMobile ? t('header.sidebar.toggle.close') : t('header.sidebar.toggle.open')}</span>
          <span className="app-header__sidebar-toggle-arrow" aria-hidden="true" />
        </button>
        <label className="app-header__control app-header__control--language"><span>{t('header.language.label')}</span><select aria-label={t('header.language.aria')} value={language} onChange={event => setLanguage(event.target.value as SupportedLanguage)}>{SUPPORTED_LANGUAGES.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
        <label className="app-header__control app-header__control--theme"><span>{t('header.theme.label')}</span><select aria-label={t('header.theme.aria')} value={themePreference} onChange={event => changeTheme(event.target.value as AppThemePreference)}><option value="system">{t('header.theme.system')}</option><option value="light">{t('header.theme.light')}</option><option value="dark">{t('header.theme.dark')}</option></select></label>
        <button className="secondary-button" disabled={mutating} onClick={() => refresh()}>{t('app.action.refreshS3')}</button>
        <button className="secondary-button" disabled={mutating} onClick={() => manageProfiles()}>{t('app.action.manageProfiles')}</button>
        <button className="primary-button" disabled={mutating || !directoryLoaded} onClick={() => newNote()}>{t('app.action.newNote')}</button>
        <button className="secondary-button" disabled={mutating || !directoryLoaded} onClick={() => { void createFolder(); }}>{t('app.action.newFolder')}</button>
        <button className="secondary-button" disabled={mutating || !directoryLoaded || !selectedFolder} onClick={moveFolder}>{t('app.action.moveFolder')}</button>
        <button className="secondary-button" disabled={mutating || !directoryLoaded || !selectedFolder} onClick={deleteFolder}>{t('app.action.deleteFolder')}</button>
        <button className="secondary-button" disabled={mutating || !directoryLoaded || !editor.key || editor.loading} onClick={moveCurrentNote}>{t('app.action.moveNote')}</button>
        <ConnectStatus state={sessionClient.getConnectionState() === 'connected' ? 'connected' : sessionClient.getConnectionState() === 'opening' ? 'opening' : 'disconnected'} isLoggingIn={mutating} onResume={() => { void resumeSession(); }} onLogout={() => { void logout(); }} />
      </div>
    </header>
    {error && <div className="app-banner app-banner--error" role="alert"><span className="app-banner__text">{error}</span></div>}
    <div className={`workspace ${sidebarOpenOnMobile ? 'is-sidebar-open' : 'is-sidebar-collapsed'}`}>
      <NotesSidebar tree={tree} directoryLoaded={directoryLoaded} directoryError={directoryError} selectedNoteId={editor.key} selectedFolderId={selectedFolder} expandedFolderIds={expandedFolders} query={query} onQueryChange={setQuery} onToggleFolder={toggleFolder} onOpenNote={(noteKey) => { setSidebarOpenOnMobile(false); void openNote(noteKey); }} onSelectFolder={(folderId) => { setSelectedFolder(folderId); setSidebarOpenOnMobile(false); }} onMoveNote={moveNoteToFolder} onMoveFolder={moveFolderTo} onRequestMoveNote={(noteKey, initialTarget) => setNameDialog({ kind: 'move-note', noteKey, initialValue: initialTarget })} onRequestMoveFolder={(source, initialTarget) => setNameDialog({ kind: 'move-folder', source, initialValue: initialTarget })} disabled={mutating || !directoryLoaded} />
      <section className="document-panel">
        <DocumentToolbar title={editor.title} tags={editor.tags} createdAt={editor.createdAt} updatedAt={editor.updatedAt} dirty={editor.dirty} failed={editor.failed} busy={mutating || !directoryLoaded || editor.loading} onTitleChange={title => updateEditorDraft({ title })} onTagsChange={tags => updateEditorDraft({ tags })} onSave={saveNote} onDiscard={discardChanges} onDelete={deleteNote} />
        <div className="document-editor"><NoteEditor markdown={editor.markdown} editable={directoryLoaded && !editor.loading && !editor.failed && !mutating} saveDisabled={!directoryLoaded || !editor.dirty || editor.loading || editor.failed || mutating} saveTitle={t('app.editor.saveToS3')} loading={editor.loading} decryptFailed={editor.failed} theme={resolveAppTheme(themePreference)} onChange={markdown => updateEditorDraft({ markdown })} onSave={saveNote}/>{editor.failed && <span className="error">{t('app.editor.decryptFailed')}</span>}</div>
      </section>
    </div>
    {pendingDirtyAction && <DirtyActionDialog onSave={savePendingDirtyAction} onDiscard={discardPendingDirtyAction} onCancel={() => setPendingDirtyAction(null)} />}
    {nameDialog && <NameInputDialog
      title={nameDialog.kind === 'new-folder' ? t('app.newFolderDialog.title') : nameDialog.kind === 'move-note' ? t('app.prompt.moveNote') : t('app.prompt.moveFolder')}
      description={nameDialog.kind === 'new-folder' ? t('app.newFolderDialog.description') : undefined}
      initialValue={nameDialog.kind === 'new-folder' ? '' : nameDialog.initialValue}
      placeholder={nameDialog.kind === 'new-folder' ? t('app.newFolderDialog.placeholder') : undefined}
      confirmLabel={nameDialog.kind === 'new-folder' ? t('app.newFolderDialog.confirmLabel') : t('action.confirm')}
      onCancel={() => setNameDialog(null)}
      onConfirm={value => { const request = nameDialog; setNameDialog(null); if (request.kind === 'new-folder') void createFolder(value); else if (request.kind === 'move-note') void moveNoteToFolder(request.noteKey, value || null); else void moveFolderTo(request.source, value || null); }}
    />}
    {saveOverlay && <SaveOverlayDialog mode={saveOverlayMode} onCancel={cancelSave} />}
  </main>;
}
