import { hasLaterPeriod, type RenewalFields } from './subscriptionLifecycle.ts';

export type SupplierGap = { start: string; end: string };
export function intersectsGap(start: string, end: string, gaps: readonly SupplierGap[]): boolean {
  return Boolean(start && end && end > start && gaps.some(g => start < g.end && g.start < end));
}

export interface SharedAccountSeatRow extends RenewalFields {
  product_id?: string | null;
  account_key?: string | null;
  capacity?: number | null;
  supplier_expires_on?: string | null;
  supplier_renewed_from?: string | null;
  supplier_gaps?: SupplierGap[];
  supplier_gap?: boolean;
  id: string;
  customer_id: string;
  customer_name: string;
  phone: string;
  status: string;
  historical_label: string;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  catalogue_price?: number | null;
  latest_catalogue_price?: number | null;
  assigned_email: string;
  note?: string;
}

export type AccountHealthState = 'available' | 'full' | 'overloaded' | 'expired';
export type SupplierValidity = 'unknown' | 'expired' | 'soon' | 'valid';

// Both client and supplier ends are exclusive calendar dates. Matching ends are covered.
export function exceedsSupplierValidity(end?: string | null, supplierEnd?: string | null): boolean {
  return Boolean(end && supplierEnd && end > supplierEnd);
}

export function supplierValidity(expiresOn: string | null, today: string): SupplierValidity {
  if (!expiresOn || !today) return 'unknown';
  const remaining = (Date.parse(expiresOn) - Date.parse(today)) / 86400000;
  if (!Number.isFinite(remaining)) return 'unknown';
  return remaining <= 0 ? 'expired' : remaining <= 7 ? 'soon' : 'valid';
}

export function seatEnd(row: SharedAccountSeatRow): string | null {
  if (hasLaterPeriod(row)) return row.latest_ends_on!;
  return row.ends_on ?? (row.latest_activation_state === 'cancelled' ? null : row.latest_ends_on ?? null);
}

export interface SharedAccountGroup {
  key: string;
  email: string;
  serviceFamily: string;
  defaultCapacity: number;
  capacity: number;
  occupiedCount: number;
  reservedCount: number;
  committedCount: number;
  supplierEnd: string | null;
  supplierStart: string | null;
  gaps: SupplierGap[];
  interrupted: boolean;
  validity: SupplierValidity;
  uncoveredCount: number;
  needsAttention: boolean;
  dueSoonCount: number;
  availableSeats: number;
  occupancyPercent: number;
  health: AccountHealthState;
  nextExpiry: string | null;
  members: SharedAccountSeatRow[];
}

export interface SharedAccountsSummary {
  totalAccounts: number;
  totalOccupiedSeats: number;
  totalReservedSeats: number;
  totalAvailableSeats: number;
  attentionCount: number;
  overloadedAccounts: number;
  fullAccounts: number;
  availableAccounts: number;
  unassignedActiveCount: number;
  groups: SharedAccountGroup[];
  unassignedActive: SharedAccountSeatRow[];
  unassigned: SharedAccountSeatRow[];
}

const SERVICE_CAPACITY_RULES: readonly { pattern: RegExp; seats: number }[] = [
  { pattern: /\bnetflix\b/i, seats: 5 },
  { pattern: /\bspotify\b/i, seats: 6 },
  { pattern: /\byoutube\b/i, seats: 6 },
  { pattern: /\bprime\b/i, seats: 6 },
  { pattern: /\bdisney\b/i, seats: 4 },
  { pattern: /\bapple\b|\bicloud\b/i, seats: 6 },
  { pattern: /\bduolingo\b/i, seats: 6 },
  { pattern: /\bcanva\b/i, seats: 5 },
  { pattern: /\bchatgpt\b|\bopenai\b/i, seats: 5 },
  { pattern: /\bcapcut\b/i, seats: 5 },
  { pattern: /\bcrunchyroll\b/i, seats: 4 },
  { pattern: /\bcanal\b/i, seats: 2 },
  { pattern: /\biptv\b/i, seats: 1 },
];

export function extractAccountServiceFamily(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'Service';
  const parts = cleaned.split(/\s+[—–-]\s+/);
  return (parts[0] || cleaned).trim();
}

export function defaultCapacityForService(serviceFamily: string): number {
  for (const rule of SERVICE_CAPACITY_RULES) {
    if (rule.pattern.test(serviceFamily)) return rule.seats;
  }
  return 5;
}

export function normalizeAccountEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function buildSharedAccountsSummary(
  rows: readonly SharedAccountSeatRow[],
  capacityOverrides: Readonly<Record<string, number>> = {},
  today = '',
): SharedAccountsSummary {
  const activeStatuses = new Set(['active', 'due_soon', 'pending_activation', 'planned']);
  const relevantRows = rows.filter((r) => activeStatuses.has(r.status) &&
    (!r.state || r.state === 'open') && r.activation_state !== 'cancelled');

  const byKey = new Map<
    string,
    {
      email: string;
      serviceCounts: Map<string, number>;
      members: SharedAccountSeatRow[];
    }
  >();
  const unassigned: SharedAccountSeatRow[] = [];

  for (const row of relevantRows) {
    const email = normalizeAccountEmail(row.assigned_email);
    if (!email) {
      unassigned.push(row);
      continue;
    }

    const family = extractAccountServiceFamily(row.historical_label || row.product_id || '');
    const identity = (row.product_id?.trim() || family).toLowerCase();
    const key = row.account_key || email + '::' + identity;
    const bucket = byKey.get(key) ?? {
      email,
      serviceCounts: new Map<string, number>(),
      members: [],
    };
    // The current status determines occupancy. An extension is not another seat.
    bucket.members.push(row);
    bucket.serviceCounts.set(family, (bucket.serviceCounts.get(family) ?? 0) + 1);
    byKey.set(key, bucket);
  }

  const groups: SharedAccountGroup[] = [];

  for (const [key, bucket] of byKey.entries()) {
    let serviceFamily = 'Service';
    let bestCount = -1;
    for (const [fam, count] of bucket.serviceCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        serviceFamily = fam;
      }
    }

    const defaultCap = defaultCapacityForService(serviceFamily);
    const override = capacityOverrides[key] ?? bucket.members[0]?.capacity;
    const capacity =
      typeof override === 'number' && Number.isFinite(override) && override >= 1
        ? Math.min(50, Math.round(override))
        : defaultCap;

    const sortedMembers = [...bucket.members].sort((a, b) => {
      const aEnd = seatEnd(a) ?? '9999-12-31';
      const bEnd = seatEnd(b) ?? '9999-12-31';
      return aEnd.localeCompare(bEnd) || a.customer_name.localeCompare(b.customer_name, 'fr');
    });

    const committedCount = sortedMembers.length;
    const occupiedCount = sortedMembers.filter(m => m.status === 'active' || m.status === 'due_soon').length;
    const reservedCount = committedCount - occupiedCount;
    const dueSoonCount = sortedMembers.filter(m => m.status === 'due_soon' && !hasLaterPeriod(m)).length;
    const supplierEnd = sortedMembers[0].supplier_expires_on ?? null;
    const validity = supplierValidity(supplierEnd, today);
    const uncoveredCount = sortedMembers.filter(m => exceedsSupplierValidity(seatEnd(m), supplierEnd)).length;
    const gaps = sortedMembers[0].supplier_gaps ?? [];
    const interrupted = gaps.some(g => g.start <= today && today < g.end);
    const availableSeats = interrupted || validity === 'expired' ? 0 : Math.max(0, capacity - committedCount);
    const occupancyPercent = Math.round((committedCount / capacity) * 100);
    const health: AccountHealthState = committedCount > capacity ? 'overloaded'
      : interrupted || validity === 'expired' ? 'expired' : committedCount === capacity ? 'full' : 'available';
    const needsAttention = gaps.some(g => g.end > today) || uncoveredCount > 0 || validity === 'expired' || validity === 'soon' || health === 'overloaded';
    const nextExpiry = seatEnd(sortedMembers[0]);

    groups.push({
      key,
      email: bucket.email,
      serviceFamily,
      defaultCapacity: defaultCap,
      capacity,
      occupiedCount,
      reservedCount,
      committedCount,
      supplierEnd,
      supplierStart: sortedMembers[0].supplier_renewed_from ?? null,
      gaps,
      interrupted,
      validity,
      uncoveredCount,
      needsAttention,
      dueSoonCount,
      availableSeats,
      occupancyPercent,
      health,
      nextExpiry,
      members: sortedMembers,
    });
  }

  const healthOrder: Record<AccountHealthState, number> = {
    expired: -1,
    overloaded: 0,
    full: 1,
    available: 2,
  };

  groups.sort(
    (a, b) =>
      Number(b.needsAttention) - Number(a.needsAttention) ||
      healthOrder[a.health] - healthOrder[b.health] ||
      b.uncoveredCount - a.uncoveredCount ||
      b.occupiedCount - a.occupiedCount ||
      a.email.localeCompare(b.email, 'fr')
  );

  unassigned.sort((a, b) => {
    const aEnd = a.ends_on ?? a.latest_ends_on ?? '9999-12-31';
    const bEnd = b.ends_on ?? b.latest_ends_on ?? '9999-12-31';
    return aEnd.localeCompare(bEnd) || a.customer_name.localeCompare(b.customer_name, 'fr');
  });

  const unassignedActive = unassigned.filter(r => r.status === 'active' || r.status === 'due_soon');
  return {
    totalAccounts: groups.length,
    totalOccupiedSeats: groups.reduce((acc, g) => acc + g.occupiedCount, 0),
    totalReservedSeats: groups.reduce((acc, g) => acc + g.reservedCount, 0),
    totalAvailableSeats: groups.reduce((acc, g) => acc + g.availableSeats, 0),
    attentionCount: groups.filter(g => g.needsAttention).length,
    overloadedAccounts: groups.filter((g) => g.health === 'overloaded').length,
    fullAccounts: groups.filter((g) => g.health === 'full').length,
    availableAccounts: groups.filter((g) => g.health === 'available').length,
    unassignedActiveCount: unassignedActive.length,
    groups,
    unassignedActive,
    unassigned,
  };
}
