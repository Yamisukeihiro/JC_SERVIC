export const STORE_SYNC_CHANNEL = 'jc-store-sync-v1';
export const STORE_SYNC_DOM_EVENT = 'jc:store-sync';

export type StoreSyncScope = 'catalogue' | 'promotions' | 'all';

export interface StoreSyncEvent {
  scope: StoreSyncScope;
  timestamp: number;
  source: 'manager';
  detail?: string;
}

export function isStoreSyncEvent(value: unknown): value is StoreSyncEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    (v.scope === 'catalogue' || v.scope === 'promotions' || v.scope === 'all') &&
    typeof v.timestamp === 'number' &&
    Number.isFinite(v.timestamp) &&
    v.source === 'manager' &&
    (v.detail === undefined || typeof v.detail === 'string')
  );
}

/**
 * Broadcasts a live refresh signal from JC Manager to any open JC Store tab.
 * Uses BroadcastChannel + in-window CustomEvent (zero unauthorized localStorage keys).
 */
export function publishStoreSync(
  scope: StoreSyncScope,
  detail?: string
): StoreSyncEvent {
  const event: StoreSyncEvent = {
    scope,
    timestamp: Date.now(),
    source: 'manager',
    ...(detail ? { detail } : {}),
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(STORE_SYNC_CHANNEL);
      channel.postMessage(event);
      channel.close();
    }
  } catch {
    // Ignore restricted contexts where BroadcastChannel is unavailable.
  }

  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(STORE_SYNC_DOM_EVENT, { detail: event }));
    }
  } catch {
    // Ignore non-browser environments.
  }

  return event;
}

/**
 * Subscribes JC Store (or another Manager tab) to live sync notifications from JC Manager.
 */
export function subscribeStoreSync(
  handler: (event: StoreSyncEvent) => void
): () => void {
  let channel: BroadcastChannel | null = null;
  const onChannelMessage = (msg: MessageEvent<unknown>) => {
    if (isStoreSyncEvent(msg.data)) handler(msg.data);
  };
  const onDomEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<unknown>).detail;
    if (isStoreSyncEvent(detail)) handler(detail);
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(STORE_SYNC_CHANNEL);
      channel.addEventListener('message', onChannelMessage);
    }
  } catch {
    channel = null;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener(STORE_SYNC_DOM_EVENT, onDomEvent);
  }

  return () => {
    if (channel) {
      channel.removeEventListener('message', onChannelMessage);
      channel.close();
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener(STORE_SYNC_DOM_EVENT, onDomEvent);
    }
  };
}

export function formatSyncTimestamp(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Africa/Ouagadougou',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(11, 19);
  }
}
