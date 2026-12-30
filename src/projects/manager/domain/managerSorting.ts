export type ClientSortKey =
  | 'recent'
  | 'oldest'
  | 'name_asc'
  | 'name_desc'
  | 'phone_asc';

export type SubscriptionV2SortKey =
  | 'default'
  | 'expiry_asc'
  | 'expiry_desc'
  | 'start_desc'
  | 'name_asc'
  | 'name_desc'
  | 'service_asc'
  | 'price_desc'
  | 'price_asc';

export type LegacySubscriptionSortKey =
  | 'expiry_asc'
  | 'expiry_desc'
  | 'start_desc'
  | 'name_asc'
  | 'name_desc'
  | 'service_asc';

export type EmailAccountSortKey =
  | 'recent'
  | 'priority'
  | 'seats_desc'
  | 'email_asc';

export const CLIENT_SORT_OPTIONS: readonly { value: ClientSortKey; label: string }[] = [
  { value: 'recent', label: 'Plus récents' },
  { value: 'oldest', label: 'Plus anciens' },
  { value: 'name_asc', label: 'Nom (A → Z)' },
  { value: 'name_desc', label: 'Nom (Z → A)' },
  { value: 'phone_asc', label: 'Téléphone (croissant)' },
];

export const SUBSCRIPTION_V2_SORT_OPTIONS: readonly {
  value: SubscriptionV2SortKey;
  label: string;
}[] = [
  { value: 'start_desc', label: 'Plus récents (début)' },
  { value: 'default', label: 'Priorité par défaut' },
  { value: 'expiry_asc', label: 'Échéance la plus proche' },
  { value: 'expiry_desc', label: 'Échéance la plus lointaine' },
  { value: 'name_asc', label: 'Client (A → Z)' },
  { value: 'name_desc', label: 'Client (Z → A)' },
  { value: 'service_asc', label: 'Service (A → Z)' },
  { value: 'price_desc', label: 'Prix (du + élevé au + bas)' },
  { value: 'price_asc', label: 'Prix (du + bas au + élevé)' },
];

export const LEGACY_SUBSCRIPTION_SORT_OPTIONS: readonly {
  value: LegacySubscriptionSortKey;
  label: string;
}[] = [
  { value: 'start_desc', label: 'Plus récents (début)' },
  { value: 'expiry_asc', label: 'Échéance la plus proche' },
  { value: 'expiry_desc', label: 'Échéance la plus lointaine' },
  { value: 'name_asc', label: 'Client (A → Z)' },
  { value: 'name_desc', label: 'Client (Z → A)' },
  { value: 'service_asc', label: 'Service (A → Z)' },
];

export const EMAIL_ACCOUNT_SORT_OPTIONS: readonly {
  value: EmailAccountSortKey;
  label: string;
}[] = [
  { value: 'recent', label: 'Plus récents' },
  { value: 'priority', label: 'Priorité / alertes' },
  { value: 'seats_desc', label: 'Places libres' },
  { value: 'email_asc', label: 'Adresse (A → Z)' },
];

export interface SortableSubscriptionV2Row {
  id: string;
  customer_name: string;
  historical_label: string;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  latest_ends_on?: string | null;
  latest_catalogue_price?: number | null;
  catalogue_price?: number | null;
}

export interface SortableRegisterRow {
  id: string;
  last_name: string;
  first_name?: string | null;
  service: string;
  starts_on: string;
  expires_on: string;
}

export interface SortableLegacySubscriptionRow {
  id: string;
  starts_on: string;
  expires_on: string;
  jc_order_items?: {
    product_name?: string;
    jc_orders?: {
      jc_customers?: { name?: string } | null;
    } | null;
  } | null;
}

const compareText = (a: string, b: string) =>
  a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true });

const compareNullableDateAsc = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b);
};

const compareNullableDateDesc = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return b.localeCompare(a);
};

export function effectiveRowPrice(row: Pick<SortableSubscriptionV2Row, 'latest_catalogue_price' | 'catalogue_price'>): number | null {
  const val = row.latest_catalogue_price ?? row.catalogue_price;
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : null;
}

export function sortSubscriptionsV2<T extends SortableSubscriptionV2Row>(
  rows: readonly T[],
  sortKey: SubscriptionV2SortKey
): T[] {
  if (sortKey === 'default') return [...rows];
  return [...rows].sort((a, b) => {
    const aEnd = a.ends_on ?? a.latest_ends_on;
    const bEnd = b.ends_on ?? b.latest_ends_on;
    const aService = a.displayed_formula_label || a.formula_label || a.historical_label;
    const bService = b.displayed_formula_label || b.formula_label || b.historical_label;
    const aPrice = effectiveRowPrice(a);
    const bPrice = effectiveRowPrice(b);

    let cmp = 0;
    switch (sortKey) {
      case 'expiry_asc':
        cmp = compareNullableDateAsc(aEnd, bEnd);
        break;
      case 'expiry_desc':
        cmp = compareNullableDateDesc(aEnd, bEnd);
        break;
      case 'start_desc':
        cmp = compareNullableDateDesc(a.starts_on, b.starts_on);
        break;
      case 'name_asc':
        cmp = compareText(a.customer_name, b.customer_name);
        break;
      case 'name_desc':
        cmp = compareText(b.customer_name, a.customer_name);
        break;
      case 'service_asc':
        cmp = compareText(aService, bService);
        break;
      case 'price_desc':
        if (aPrice === null && bPrice === null) cmp = 0;
        else if (aPrice === null) cmp = 1;
        else if (bPrice === null) cmp = -1;
        else cmp = bPrice - aPrice;
        break;
      case 'price_asc':
        if (aPrice === null && bPrice === null) cmp = 0;
        else if (aPrice === null) cmp = 1;
        else if (bPrice === null) cmp = -1;
        else cmp = aPrice - bPrice;
        break;
    }
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });
}

export function sortRegisterSubscriptions<T extends SortableRegisterRow>(
  rows: readonly T[],
  sortKey: LegacySubscriptionSortKey
): T[] {
  return [...rows].sort((a, b) => {
    const aName = [a.last_name, a.first_name].filter(Boolean).join(' ').trim();
    const bName = [b.last_name, b.first_name].filter(Boolean).join(' ').trim();
    let cmp = 0;
    switch (sortKey) {
      case 'expiry_asc':
        cmp = compareNullableDateAsc(a.expires_on, b.expires_on);
        break;
      case 'expiry_desc':
        cmp = compareNullableDateDesc(a.expires_on, b.expires_on);
        break;
      case 'start_desc':
        cmp = compareNullableDateDesc(a.starts_on, b.starts_on);
        break;
      case 'name_asc':
        cmp = compareText(aName, bName);
        break;
      case 'name_desc':
        cmp = compareText(bName, aName);
        break;
      case 'service_asc':
        cmp = compareText(a.service, b.service);
        break;
    }
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });
}

export function sortLegacySubscriptions<T extends SortableLegacySubscriptionRow>(
  rows: readonly T[],
  sortKey: LegacySubscriptionSortKey
): T[] {
  return [...rows].sort((a, b) => {
    const aName = a.jc_order_items?.jc_orders?.jc_customers?.name ?? '';
    const bName = b.jc_order_items?.jc_orders?.jc_customers?.name ?? '';
    const aService = a.jc_order_items?.product_name ?? '';
    const bService = b.jc_order_items?.product_name ?? '';
    let cmp = 0;
    switch (sortKey) {
      case 'expiry_asc':
        cmp = compareNullableDateAsc(a.expires_on, b.expires_on);
        break;
      case 'expiry_desc':
        cmp = compareNullableDateDesc(a.expires_on, b.expires_on);
        break;
      case 'start_desc':
        cmp = compareNullableDateDesc(a.starts_on, b.starts_on);
        break;
      case 'name_asc':
        cmp = compareText(aName, bName);
        break;
      case 'name_desc':
        cmp = compareText(bName, aName);
        break;
      case 'service_asc':
        cmp = compareText(aService, bService);
        break;
    }
    return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
  });
}

export function clientOrderColumn(sortKey: ClientSortKey): {
  column: 'created_at' | 'name' | 'phone';
  ascending: boolean;
} {
  switch (sortKey) {
    case 'oldest':
      return { column: 'created_at', ascending: true };
    case 'name_asc':
      return { column: 'name', ascending: true };
    case 'name_desc':
      return { column: 'name', ascending: false };
    case 'phone_asc':
      return { column: 'phone', ascending: true };
    case 'recent':
    default:
      return { column: 'created_at', ascending: false };
  }
}

export interface SortableEmailAccount {
  key: string;
  email: string;
  availableSeats: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  supplierStart?: string | null;
}

const recentAccountStamp = (acc: SortableEmailAccount): string | null =>
  acc.createdAt || acc.updatedAt || acc.supplierStart || null;

export function sortEmailAccounts<T extends SortableEmailAccount>(
  accounts: readonly T[],
  sortKey: EmailAccountSortKey
): T[] {
  if (sortKey === 'priority') return [...accounts];
  return [...accounts].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'recent':
        cmp = compareNullableDateDesc(recentAccountStamp(a), recentAccountStamp(b));
        break;
      case 'seats_desc':
        cmp = b.availableSeats - a.availableSeats;
        break;
      case 'email_asc':
        cmp = compareText(a.email, b.email);
        break;
    }
    return cmp !== 0 ? cmp : compareText(a.email, b.email);
  });
}
