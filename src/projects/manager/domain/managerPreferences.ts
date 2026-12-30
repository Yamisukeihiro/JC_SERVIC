import type {
  ClientSortKey,
  EmailAccountSortKey,
  SubscriptionV2SortKey,
} from './managerSorting';
import type { ClientSegmentFilter } from '../../subscriptions/domain/clientSubscriptionInsights';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SubscriptionV2ViewMode = 'today' | 'list' | 'calendar' | 'followups' | 'accounts';

export type PersistableMailFilter =
  | 'all'
  | 'alerts'
  | 'underfilled'
  | 'reserve'
  | 'watch'
  | 'available'
  | 'unassigned';

export interface SubscriptionListPrefs {
  sortKey: SubscriptionV2SortKey;
  status: string;
  serviceFilter: string;
  viewMode: SubscriptionV2ViewMode;
}

export interface MailListPrefs {
  sortKey: EmailAccountSortKey;
  filter: PersistableMailFilter;
}

export interface ClientListPrefs {
  clientSort: ClientSortKey;
  searchField: 'name' | 'phone';
  clientSegment: ClientSegmentFilter;
}

const STORAGE_KEYS = {
  subscriptions: 'jc.manager.prefs.subscriptions.v1',
  mails: 'jc.manager.prefs.mails.v1',
  clients: 'jc.manager.prefs.clients.v1',
} as const;

const SUBSCRIPTION_SORT_KEYS = new Set<SubscriptionV2SortKey>([
  'start_desc',
  'default',
  'expiry_asc',
  'expiry_desc',
  'name_asc',
  'name_desc',
  'service_asc',
  'price_desc',
  'price_asc',
]);

// Exclude 'archived' and 'trash' so reopening the app never traps the user in archives/trash.
const PERSISTABLE_SUBSCRIPTION_STATUSES = new Set<string>([
  'all',
  'draft',
  'planned',
  'pending_activation',
  'active',
  'due_soon',
  'expired',
  'suspended',
  'cancelled',
]);

const SUBSCRIPTION_VIEW_MODES = new Set<SubscriptionV2ViewMode>([
  'today',
  'list',
  'calendar',
  'followups',
  'accounts',
]);

const MAIL_SORT_KEYS = new Set<EmailAccountSortKey>([
  'recent',
  'priority',
  'seats_desc',
  'email_asc',
]);

// Exclude 'retired' so reopening Mails never traps the user in retired addresses.
const PERSISTABLE_MAIL_FILTERS = new Set<PersistableMailFilter>([
  'all',
  'alerts',
  'underfilled',
  'reserve',
  'watch',
  'available',
  'unassigned',
]);

const CLIENT_SORT_KEYS = new Set<ClientSortKey>([
  'recent',
  'oldest',
  'name_asc',
  'name_desc',
  'phone_asc',
]);

const CLIENT_SEGMENTS = new Set<ClientSegmentFilter>([
  'all',
  'with_active',
  'attention',
  'no_subscription',
  'missing_phone',
]);

const DEFAULT_SUBSCRIPTION_PREFS: SubscriptionListPrefs = {
  sortKey: 'start_desc',
  status: 'all',
  serviceFilter: '',
  viewMode: 'list',
};

const DEFAULT_MAIL_PREFS: MailListPrefs = {
  sortKey: 'recent',
  filter: 'all',
};

const DEFAULT_CLIENT_PREFS: ClientListPrefs = {
  clientSort: 'recent',
  searchField: 'name',
  clientSegment: 'all',
};

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson(key: string, storage: StorageLike | null): Record<string, unknown> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown, storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function readSubscriptionListPrefs(
  storage: StorageLike | null = defaultStorage()
): SubscriptionListPrefs {
  const raw = readJson(STORAGE_KEYS.subscriptions, storage);
  if (!raw) return { ...DEFAULT_SUBSCRIPTION_PREFS };
  const sortKey =
    typeof raw.sortKey === 'string' && SUBSCRIPTION_SORT_KEYS.has(raw.sortKey as SubscriptionV2SortKey)
      ? (raw.sortKey as SubscriptionV2SortKey)
      : DEFAULT_SUBSCRIPTION_PREFS.sortKey;
  const status =
    typeof raw.status === 'string' && PERSISTABLE_SUBSCRIPTION_STATUSES.has(raw.status)
      ? raw.status
      : DEFAULT_SUBSCRIPTION_PREFS.status;
  const serviceFilter =
    typeof raw.serviceFilter === 'string' ? raw.serviceFilter.trim().slice(0, 120) : '';
  const viewMode =
    typeof raw.viewMode === 'string' &&
    SUBSCRIPTION_VIEW_MODES.has(raw.viewMode as SubscriptionV2ViewMode)
      ? (raw.viewMode as SubscriptionV2ViewMode)
      : DEFAULT_SUBSCRIPTION_PREFS.viewMode;
  return { sortKey, status, serviceFilter, viewMode };
}

export function writeSubscriptionListPrefs(
  prefs: Partial<SubscriptionListPrefs>,
  storage: StorageLike | null = defaultStorage()
): void {
  const current = readSubscriptionListPrefs(storage);
  const next: SubscriptionListPrefs = {
    sortKey:
      prefs.sortKey && SUBSCRIPTION_SORT_KEYS.has(prefs.sortKey)
        ? prefs.sortKey
        : current.sortKey,
    status:
      typeof prefs.status === 'string' && PERSISTABLE_SUBSCRIPTION_STATUSES.has(prefs.status)
        ? prefs.status
        : current.status,
    serviceFilter:
      typeof prefs.serviceFilter === 'string'
        ? prefs.serviceFilter.trim().slice(0, 120)
        : current.serviceFilter,
    viewMode:
      prefs.viewMode && SUBSCRIPTION_VIEW_MODES.has(prefs.viewMode)
        ? prefs.viewMode
        : current.viewMode,
  };
  writeJson(STORAGE_KEYS.subscriptions, next, storage);
}

export function readMailListPrefs(
  storage: StorageLike | null = defaultStorage()
): MailListPrefs {
  const raw = readJson(STORAGE_KEYS.mails, storage);
  if (!raw) return { ...DEFAULT_MAIL_PREFS };
  const sortKey =
    typeof raw.sortKey === 'string' && MAIL_SORT_KEYS.has(raw.sortKey as EmailAccountSortKey)
      ? (raw.sortKey as EmailAccountSortKey)
      : DEFAULT_MAIL_PREFS.sortKey;
  const filter =
    typeof raw.filter === 'string' &&
    PERSISTABLE_MAIL_FILTERS.has(raw.filter as PersistableMailFilter)
      ? (raw.filter as PersistableMailFilter)
      : DEFAULT_MAIL_PREFS.filter;
  return { sortKey, filter };
}

export function writeMailListPrefs(
  prefs: { sortKey?: EmailAccountSortKey; filter?: string },
  storage: StorageLike | null = defaultStorage()
): void {
  const current = readMailListPrefs(storage);
  const next: MailListPrefs = {
    sortKey:
      prefs.sortKey && MAIL_SORT_KEYS.has(prefs.sortKey) ? prefs.sortKey : current.sortKey,
    filter:
      typeof prefs.filter === 'string' &&
      PERSISTABLE_MAIL_FILTERS.has(prefs.filter as PersistableMailFilter)
        ? (prefs.filter as PersistableMailFilter)
        : current.filter,
  };
  writeJson(STORAGE_KEYS.mails, next, storage);
}

export function readClientListPrefs(
  storage: StorageLike | null = defaultStorage()
): ClientListPrefs {
  const raw = readJson(STORAGE_KEYS.clients, storage);
  if (!raw) return { ...DEFAULT_CLIENT_PREFS };
  const clientSort =
    typeof raw.clientSort === 'string' && CLIENT_SORT_KEYS.has(raw.clientSort as ClientSortKey)
      ? (raw.clientSort as ClientSortKey)
      : DEFAULT_CLIENT_PREFS.clientSort;
  const searchField = raw.searchField === 'phone' ? 'phone' : 'name';
  const clientSegment =
    typeof raw.clientSegment === 'string' &&
    CLIENT_SEGMENTS.has(raw.clientSegment as ClientSegmentFilter)
      ? (raw.clientSegment as ClientSegmentFilter)
      : DEFAULT_CLIENT_PREFS.clientSegment;
  return { clientSort, searchField, clientSegment };
}

export function writeClientListPrefs(
  prefs: {
    clientSort?: ClientSortKey;
    searchField?: string;
    clientSegment?: ClientSegmentFilter;
  },
  storage: StorageLike | null = defaultStorage()
): void {
  const current = readClientListPrefs(storage);
  const next: ClientListPrefs = {
    clientSort:
      prefs.clientSort && CLIENT_SORT_KEYS.has(prefs.clientSort)
        ? prefs.clientSort
        : current.clientSort,
    searchField:
      prefs.searchField === 'phone' || prefs.searchField === 'name'
        ? prefs.searchField
        : current.searchField,
    clientSegment:
      prefs.clientSegment && CLIENT_SEGMENTS.has(prefs.clientSegment)
        ? prefs.clientSegment
        : current.clientSegment,
  };
  writeJson(STORAGE_KEYS.clients, next, storage);
}
