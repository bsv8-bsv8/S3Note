// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => {
  const profileOne = {
    v: 2,
    id: '00000000-0000-4000-8000-000000000001',
    label: 'Primary bucket',
    providerId: 'aws-s3',
    connection: { region: 'us-east-1', bucket: 'bucket-one', prefix: 'notes/' },
    auth: { kind: 'access-key', accessKeyId: 'key-one', secretAccessKey: 'secret-one' },
    createdAt: 1,
    updatedAt: 1
  };
  const profileTwo = {
    v: 2,
    id: '00000000-0000-4000-8000-000000000002',
    label: 'Archive bucket',
    providerId: 'aws-s3',
    connection: { region: 'us-east-1', bucket: 'bucket-two', prefix: '' },
    auth: { kind: 'access-key', accessKeyId: 'key-two', secretAccessKey: 'secret-two' },
    createdAt: 2,
    updatedAt: 2
  };
  const initialCatalog = {
    v: 2,
    activeProfileId: profileOne.id,
    profiles: [
      { id: profileOne.id, label: profileOne.label, providerId: profileOne.providerId, createdAt: 1, updatedAt: 1 },
      { id: profileTwo.id, label: profileTwo.label, providerId: profileTwo.providerId, createdAt: 2, updatedAt: 2 }
    ],
    updatedAt: 1
  };
  const entries = {
    [profileOne.id]: [
      { kind: 'directory-marker', key: 'notes/projects/', relativeKey: 'projects/', name: 'projects', size: 0, lastModified: null, etag: null },
      { kind: 'file', key: 'notes/welcome.s3note', relativeKey: 'welcome.s3note', name: 'welcome.s3note', size: 100, lastModified: null, etag: null }
    ],
    [profileTwo.id]: [
      { kind: 'file', key: 'second.s3note', relativeKey: 'second.s3note', name: 'second.s3note', size: 100, lastModified: null, etag: null }
    ]
  };
  const value = {
    profileOne,
    profileTwo,
    profiles: { [profileOne.id]: profileOne, [profileTwo.id]: profileTwo },
    catalog: initialCatalog,
    entries,
    events: [] as string[],
    clientOptions: [] as unknown[],
    encryptCalls: [] as string[],
    createdStores: [] as any[],
    reset() {
      value.catalog = initialCatalog;
      value.events.length = 0;
      value.clientOptions.length = 0;
      value.encryptCalls.length = 0;
      value.createdStores.length = 0;
    },
    createStore(profile: any) {
      const store = {
        display: { providerLabel: 'AWS S3', bucket: profile.connection.bucket, rootPrefix: profile.connection.prefix },
        dispose: vi.fn(),
        probe: vi.fn(async () => undefined),
        async *iterateDirectoryTree() {
          for (const entry of value.entries[profile.id as keyof typeof value.entries] ?? []) yield entry;
        },
        listDirectory: vi.fn(async () => ({ prefix: '', parentPrefix: '', directories: [], files: [], markerKey: null })),
        hasAnyObject: vi.fn(async () => false),
        hasObject: vi.fn(async () => false),
        createDirectory: vi.fn(async () => `${profile.connection.prefix}new/`),
        putObject: vi.fn(async () => ''),
        getObjectStream: vi.fn(),
        getObjectBlob: vi.fn(),
        deleteObject: vi.fn(async () => undefined),
        deleteDirectoryMarker: vi.fn(async () => undefined),
        copyObject: vi.fn(async () => undefined)
      };
      value.createdStores.push(store);
      return store;
    }
  };
  return value;
});

vi.mock('./lib/popupSessionClient', () => ({
  PopupSessionClient: class {
    constructor(options: unknown) {
      state.clientOptions.push(options);
    }
    async adoptOpener() {
      state.events.push('adoptOpener');
    }
    async runRequest(request: { method: string }) {
      state.events.push(`request:${request.method}`);
      if (request.method === 'connect.launch' || request.method === 'connect.login' || request.method === 'connect.resume') {
        return { ok: true, result: { connectSessionId: 'session-one', ownerPublicKeyHex: 'a'.repeat(64), resolvedClaims: {}, resolvedAt: 10 } };
      }
      if (request.method === 'cipher.encrypt') return { ok: true, result: { nonceBase64: 'nonce', cipherbytesBase64: 'cipher' } };
      if (request.method === 'cipher.decrypt') return { ok: true, result: { content: 'markdown' } };
      return { ok: true, result: {} };
    }
    getConnectionState() { return 'connected'; }
    cancelRequest() { return undefined; }
    closeSession() { state.events.push('closeSession'); }
  }
}));

vi.mock('./lib/connectClient', async () => {
  const actual = await vi.importActual<typeof import('./lib/connectClient')>('./lib/connectClient');
  return {
    ...actual,
    postReadyToOpener: vi.fn(() => {
      state.events.push('ready');
      return true;
    })
  };
});

vi.mock('./lib/keymaster', () => ({
  buildConnectLaunchRequest: (options: any) => ({ id: options.requestId, method: 'connect.launch' }),
  buildConnectLoginRequest: (options: any) => ({ id: options.requestId, method: 'connect.login' }),
  buildConnectLogoutRequest: (options: any) => ({ id: options.requestId, method: 'connect.logout' }),
  buildConnectResumeRequest: (options: any) => ({ id: options.requestId, method: 'connect.resume' }),
  buildCipherEncryptRequest: (options: any) => ({ id: options.requestId, method: 'cipher.encrypt', params: options }),
  buildCipherDecryptRequest: (options: any) => ({ id: options.requestId, method: 'cipher.decrypt', params: options }),
  parseConnectLaunchResult: (result: any) => ({ connectSessionId: result.connectSessionId, ownerPublicKeyHex: result.ownerPublicKeyHex, claims: result.resolvedClaims, resolvedAt: result.resolvedAt }),
  parseConnectSessionResult: (result: any) => ({ connectSessionId: result.connectSessionId, ownerPublicKeyHex: result.ownerPublicKeyHex, claims: result.resolvedClaims, resolvedAt: result.resolvedAt }),
  parseCipherEncryptResult: (result: any) => result,
  parseCipherDecryptResult: (result: any) => result.content
}));

vi.mock('./lib/storageProvider', () => ({
  createObjectStore: vi.fn((profile: any) => state.createStore(profile)),
  getStorageProvider: vi.fn(() => ({ normalizeProfile: (profile: any) => profile }))
}));

vi.mock('./lib/sealedStorageConfig', () => ({
  commitStorageCatalog: vi.fn(async ({ catalog }: any) => { state.catalog = catalog; return catalog; }),
  commitStorageProfileChange: vi.fn(async ({ catalog }: any) => { state.catalog = catalog; return catalog; }),
  listOwnerStorageProfileIds: vi.fn(() => Object.keys(state.profiles)),
  readCatalogForOwner: vi.fn(async () => state.catalog),
  readProfileForOwner: vi.fn(async (_owner: string, profileId: string) => state.profiles[profileId as keyof typeof state.profiles] ?? null),
  removeOwnerStorageProfile: vi.fn()
}));

vi.mock('./lib/s3NoteWorkflow', () => ({
  openS3Note: vi.fn(async ({ noteKey }: { noteKey: string }) => ({ key: noteKey, folderId: null, title: noteKey.replace('.s3note', ''), tags: ['demo'], markdown: '# Loaded note', createdAt: 1, updatedAt: 2 })),
  encryptAndPutS3Note: vi.fn(async (params: any) => {
    state.encryptCalls.push(params.markdown);
    await params.encrypt(params.markdown);
    return { file: new File(['{}'], `${params.title}.s3note`), targetKey: `${params.folderId ?? ''}${params.title}.s3note`, updatedAt: 3 };
  })
}));

vi.mock('./components/NoteEditor', () => ({
  NoteEditor: (props: any) => <textarea aria-label="markdown" value={props.markdown} disabled={!props.editable} onChange={event => props.onChange(event.target.value)} />
}));

vi.mock('./components/DocumentToolbar', () => ({
  DocumentToolbar: (props: any) => <div data-testid="document-toolbar">
    <input aria-label="title" value={props.title} onChange={event => props.onTitleChange(event.target.value)} />
    <input aria-label="tags" value={props.tags} onChange={event => props.onTagsChange(event.target.value)} />
    <button type="button" onClick={props.onSave}>Save note</button>
  </div>
}));

vi.mock('./components/NotesSidebar', () => ({
  NotesSidebar: (props: any) => <aside data-testid="notes-sidebar">
    {props.tree.notes.map((note: any) => <button key={note.id} type="button" onClick={() => props.onOpenNote(note.id)}>{note.title}</button>)}
  </aside>
}));

vi.mock('./components/StorageProfilePanel', () => ({
  StorageProfilePanel: (props: any) => <main data-testid="profile-panel">
    {props.catalog?.profiles.map((profile: any) => <button key={profile.id} type="button" onClick={() => props.onSelect(profile)}>{profile.label}</button>)}
    <button type="button" onClick={props.onSave}>Save profile</button>
  </main>
}));

let mountedRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

beforeEach(() => {
  state.reset();
  window.history.replaceState({}, '', '/');
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  localStorage.clear();
});

afterEach(async () => {
  await act(async () => {
    for (const { root } of mountedRoots) root.unmount();
  });
  mountedRoots = [];
  vi.unstubAllGlobals();
});

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

function findButton(label: string): HTMLButtonElement {
  const button = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === label);
  if (!(button instanceof HTMLButtonElement)) throw new Error(`button not found: ${label}`);
  return button;
}

function setFormValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

async function renderApp() {
  vi.resetModules();
  const { default: App } = await import('./App');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mountedRoots.push({ root, host });
  await act(async () => root.render(<App />));
  await settle();
  return host;
}

describe('S3Note application shell', () => {
  it('shows the complete LockScreen before any S3 profile is mounted', async () => {
    await renderApp();
    expect(document.querySelector('.lock-screen')).not.toBeNull();
    expect(document.querySelector('.lock-screen__capabilities')).not.toBeNull();
    expect(document.querySelector('.lock-screen__input')).not.toBeNull();
    expect(document.body.textContent).toContain('Sign in');
    expect(document.body.textContent).not.toContain('S3 tree refreshed');
  });

  it('covers login, profile mount, S3 tree load, open, save and profile switching', async () => {
    await renderApp();
    await act(async () => findButton('Sign in').click());
    await settle();

    expect(document.body.textContent).toContain('bucket-one');
    expect(document.body.textContent).toContain('welcome');
    expect(document.querySelector('[data-testid="notes-sidebar"]')).not.toBeNull();

    await act(async () => findButton('welcome').click());
    await settle();
    const title = document.querySelector<HTMLInputElement>('input[aria-label="title"]');
    const markdown = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="markdown"]');
    expect(title?.value).toBe('welcome');
    expect(markdown?.value).toBe('# Loaded note');

    await act(async () => {
      if (!title || !markdown) throw new Error('editor controls missing');
      setFormValue(title, 'renamed');
      setFormValue(markdown, '# Saved from App');
    });
    await settle();
    await act(async () => findButton('Save note').click());
    await settle();
    expect(state.encryptCalls).toEqual(['# Saved from App']);

    await act(async () => findButton('Manage Profiles').click());
    await settle();
    expect(document.querySelector('[data-testid="profile-panel"]')).not.toBeNull();
    await act(async () => findButton('Archive bucket').click());
    await settle();
    expect(document.body.textContent).toContain('bucket-two');
    expect(document.body.textContent).toContain('second');
  });

  it('adopts the appView opener before sending ready and connect.launch', async () => {
    window.history.replaceState({}, '', '/?launchToken=one-shot&sessionWindowOrigin=https%3A%2F%2Fkeymaster.cc');
    await renderApp();
    await settle();
    expect(state.events.slice(0, 3)).toEqual(['adoptOpener', 'ready', 'request:connect.launch']);
    expect(window.location.search).toBe('');
    expect(document.body.textContent).toContain('bucket-one');
  });
});
