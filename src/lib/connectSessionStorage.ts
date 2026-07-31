export interface StoredConnectSessionHint {
  v: 1;
  sessionId: string;
  ownerPublicKeyHex: string;
  targetOrigin: string;
  claimsSnapshot: Record<string, unknown>;
  resolvedAt: number;
}

const KEY = 's3note:connect-session';

export function loadConnectSessionHint(storage: Storage = localStorage): StoredConnectSessionHint | null {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? 'null') as Partial<StoredConnectSessionHint> | null;
    if (!value || value.v !== 1 || typeof value.sessionId !== 'string' || typeof value.ownerPublicKeyHex !== 'string' || typeof value.targetOrigin !== 'string' || !value.claimsSnapshot || typeof value.claimsSnapshot !== 'object') return null;
    return value as StoredConnectSessionHint;
  } catch { return null; }
}

export function saveConnectSessionHint(value: StoredConnectSessionHint, storage: Storage = localStorage): void { storage.setItem(KEY, JSON.stringify(value)); }
export function clearConnectSessionHint(storage: Storage = localStorage): void { storage.removeItem(KEY); }
