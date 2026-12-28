import { hasLaterPeriod, type RenewalFields } from './subscriptionLifecycle.ts';

export interface SharedAccountSeatRow extends RenewalFields {
  product_id?: string | null;
  account_key?: string | null;
  capacity?: number | null;
  id: string;
  customer_id: string;
  customer_name: string;
  phone: string;
  status: string;
  historical_label: string;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  assigned_email: string;
  note?: string;
}

export type AccountHealthState = 'available' | 'full' | 'overloaded';

export interface SharedAccountGroup {
  key: string;
  email: string;
  serviceFamily: string;
  defaultCapacity: number;
  capacity: number;
  occupiedCount: number;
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
  overloadedAccounts: number;
  fullAccounts: number;
  availableAccounts: number;
  unassignedActiveCount: number;
  groups: SharedAccountGroup[];
  unassignedActive: SharedAccountSeatRow[];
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
  capacityOverrides: Readonly<Record<string, number>> = {}
): SharedAccountsSummary {
  const activeStatuses = new Set(['active', 'due_soon', 'pending_activation', 'planned']);
  const relevantRows = rows.filter((r) => activeStatuses.has(r.status));

  const byKey = new Map<
    string,
    {
      email: string;
      serviceCounts: Map<string, number>;
      members: SharedAccountSeatRow[];
    }
  >();
  const unassignedActive: SharedAccountSeatRow[] = [];

  for (const row of relevantRows) {
    const email = normalizeAccountEmail(row.assigned_email);
    if (!email) {
      if (row.status === 'active' || row.status === 'due_soon') {
        unassignedActive.push(row);
      }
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
    bucket.members.push(hasLaterPeriod(row) ? {
      ...row, ends_on: row.latest_ends_on, displayed_formula_label: row.formula_label,
      status: row.latest_activation_state === 'pending' ? 'pending_activation' : 'planned',
    } : row);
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
      const aEnd = a.ends_on ?? a.latest_ends_on ?? '9999-12-31';
      const bEnd = b.ends_on ?? b.latest_ends_on ?? '9999-12-31';
      return aEnd.localeCompare(bEnd) || a.customer_name.localeCompare(b.customer_name, 'fr');
    });

    const occupiedCount = sortedMembers.length;
    const dueSoonCount = sortedMembers.filter((m) => m.status === 'due_soon').length;
    const availableSeats = Math.max(0, capacity - occupiedCount);
    const occupancyPercent = capacity > 0 ? Math.round((occupiedCount / capacity) * 100) : 100;

    let health: AccountHealthState = 'available';
    if (occupiedCount > capacity) health = 'overloaded';
    else if (occupiedCount === capacity) health = 'full';

    const nextExpiry =
      sortedMembers
        .map((m) => m.ends_on ?? m.latest_ends_on ?? null)
        .filter((d): d is string => Boolean(d))
        .sort()[0] ?? null;

    groups.push({
      key,
      email: bucket.email,
      serviceFamily,
      defaultCapacity: defaultCap,
      capacity,
      occupiedCount,
      dueSoonCount,
      availableSeats,
      occupancyPercent,
      health,
      nextExpiry,
      members: sortedMembers,
    });
  }

  const healthOrder: Record<AccountHealthState, number> = {
    overloaded: 0,
    full: 1,
    available: 2,
  };

  groups.sort(
    (a, b) =>
      healthOrder[a.health] - healthOrder[b.health] ||
      b.occupiedCount - a.occupiedCount ||
      a.email.localeCompare(b.email, 'fr')
  );

  unassignedActive.sort((a, b) => {
    const aEnd = a.ends_on ?? a.latest_ends_on ?? '9999-12-31';
    const bEnd = b.ends_on ?? b.latest_ends_on ?? '9999-12-31';
    return aEnd.localeCompare(bEnd) || a.customer_name.localeCompare(b.customer_name, 'fr');
  });

  return {
    totalAccounts: groups.length,
    totalOccupiedSeats: groups.reduce((acc, g) => acc + g.occupiedCount, 0),
    overloadedAccounts: groups.filter((g) => g.health === 'overloaded').length,
    fullAccounts: groups.filter((g) => g.health === 'full').length,
    availableAccounts: groups.filter((g) => g.health === 'available').length,
    unassignedActiveCount: unassignedActive.length,
    groups,
    unassignedActive,
  };
}
