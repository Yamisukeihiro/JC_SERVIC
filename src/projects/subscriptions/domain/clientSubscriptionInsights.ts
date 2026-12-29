import { sanitizeInternationalPhone, subscriptionWhatsAppLink } from '../../manager/domain/phase4Helpers.ts';
import { expiryCaption, hasLaterPeriod, subscriptionFollowUp } from './subscriptionLifecycle.ts';

export interface InsightSubscriptionRow {
  id: string;
  customer_id: string;
  customer_name: string;
  phone: string;
  historical_label: string;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  state: string;
  status: string;
  source?: string;
  period_id: string | null;
  starts_on: string | null;
  ends_on: string | null;
  activation_state: string | null;
  latest_period_id: string | null;
  latest_ends_on: string | null;
  latest_activation_state: string | null;
}

export interface InsightCustomerRow {
  id: string;
  name: string;
  phone: string;
  archived_at?: string | null;
}

export type ClientHealthStatus = 'attention' | 'pending' | 'active' | 'inactive';

export type ClientSegmentFilter =
  | 'all'
  | 'with_active'
  | 'attention'
  | 'no_subscription'
  | 'missing_phone';

export interface ClientSubscriptionSummary {
  customerId: string;
  totalCount: number;
  activeCount: number;
  dueSoonCount: number;
  expiredCount: number;
  pendingCount: number;
  plannedCount: number;
  suspendedCount: number;
  nearestEndsOn: string | null;
  nearestCaption: string;
  services: string[];
  health: ClientHealthStatus;
}

export interface ClientPortfolioMetrics {
  totalActiveClients: number;
  clientsWithActiveSub: number;
  activeCoverageRate: number;
  clientsNeedingAttention: number;
  clientsMissingPhone: number;
}

export interface PeriodProgress {
  percentElapsed: number;
  daysTotal: number;
  daysRemaining: number;
  tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral';
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseUtcDay(iso: string | null | undefined): number | null {
  if (!iso || !ISO_DATE.test(iso)) return null;
  const ms = Date.parse(iso + 'T00:00:00Z');
  if (!Number.isFinite(ms)) return null;
  if (new Date(ms).toISOString().slice(0, 10) !== iso) return null;
  return ms;
}

/**
 * Extracts a concise service family name from a historical subscription label
 * (e.g. "Netflix 4K — 1 mois" -> "Netflix 4K").
 */
export function extractServiceFamily(label: string | null | undefined): string {
  const raw = (label ?? '').trim();
  if (!raw) return 'Autre';
  const split = raw.split(/\s+[—–-]\s+|\s+·\s+|\s+\(/)[0]?.trim();
  return split || raw;
}

/**
 * Returns sorted distinct service families present in a subscription list.
 */
export function extractServiceFamilies(rows: readonly Pick<InsightSubscriptionRow, 'historical_label'>[]): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    const family = extractServiceFamily(row.historical_label);
    if (family) set.add(family);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
}

/**
 * Builds a fast lookup index mapping each customer_id to their live subscription health,
 * counts, service list, and nearest renewal date.
 */
export function buildClientSubscriptionIndex(
  subscriptions: readonly InsightSubscriptionRow[],
  todayIso: string
): Map<string, ClientSubscriptionSummary> {
  const map = new Map<string, ClientSubscriptionSummary>();

  for (const sub of subscriptions) {
    if (!sub.customer_id || sub.state === 'archived' || sub.state === 'trash') continue;
    let entry = map.get(sub.customer_id);
    if (!entry) {
      entry = {
        customerId: sub.customer_id,
        totalCount: 0,
        activeCount: 0,
        dueSoonCount: 0,
        expiredCount: 0,
        pendingCount: 0,
        plannedCount: 0,
        suspendedCount: 0,
        nearestEndsOn: null,
        nearestCaption: '',
        services: [],
        health: 'inactive',
      };
      map.set(sub.customer_id, entry);
    }

    entry.totalCount += 1;
    const later = sub.state === 'open' && hasLaterPeriod(sub);

    if (sub.status === 'active' || (sub.status === 'due_soon' && later)) {
      entry.activeCount += 1;
    } else if (sub.status === 'due_soon') {
      entry.dueSoonCount += 1;
    } else if (sub.status === 'expired') {
      entry.expiredCount += 1;
    } else if (sub.status === 'pending_activation') {
      entry.pendingCount += 1;
    } else if (sub.status === 'planned') {
      entry.plannedCount += 1;
    } else if (sub.status === 'suspended') {
      entry.suspendedCount += 1;
    }

    const family = extractServiceFamily(sub.historical_label);
    if (family && !entry.services.includes(family)) {
      entry.services.push(family);
    }

    const effectiveEnd = later ? sub.latest_ends_on : sub.ends_on;
    if (
      sub.state === 'open' &&
      effectiveEnd &&
      parseUtcDay(effectiveEnd) !== null &&
      (!entry.nearestEndsOn || effectiveEnd < entry.nearestEndsOn)
    ) {
      entry.nearestEndsOn = effectiveEnd;
      entry.nearestCaption = expiryCaption(effectiveEnd, todayIso);
    }
  }

  for (const entry of map.values()) {
    if (entry.expiredCount > 0 || entry.dueSoonCount > 0) {
      entry.health = 'attention';
    } else if (entry.pendingCount > 0) {
      entry.health = 'pending';
    } else if (entry.activeCount > 0 || entry.plannedCount > 0) {
      entry.health = 'active';
    } else {
      entry.health = 'inactive';
    }
  }

  return map;
}

/**
 * Computes portfolio-level KPIs for active (non-archived) customers.
 */
export function computeClientPortfolioMetrics(
  customers: readonly InsightCustomerRow[],
  index: ReadonlyMap<string, ClientSubscriptionSummary>
): ClientPortfolioMetrics {
  const activeClients = customers.filter((c) => !c.archived_at);
  let clientsWithActiveSub = 0;
  let clientsNeedingAttention = 0;
  let clientsMissingPhone = 0;

  for (const c of activeClients) {
    const summary = index.get(c.id);
    if (summary) {
      if (summary.activeCount > 0 || summary.dueSoonCount > 0 || summary.plannedCount > 0) {
        clientsWithActiveSub += 1;
      }
      if (summary.health === 'attention' || summary.health === 'pending') {
        clientsNeedingAttention += 1;
      }
    }
    if (!sanitizeInternationalPhone(c.phone)) {
      clientsMissingPhone += 1;
    }
  }

  const totalActiveClients = activeClients.length;
  const activeCoverageRate =
    totalActiveClients > 0 ? Math.round((clientsWithActiveSub / totalActiveClients) * 100) : 0;

  return {
    totalActiveClients,
    clientsWithActiveSub,
    activeCoverageRate,
    clientsNeedingAttention,
    clientsMissingPhone,
  };
}

/**
 * Filters a list of customers according to the chosen operational segment.
 */
export function filterClientsBySegment<T extends InsightCustomerRow>(
  customers: readonly T[],
  index: ReadonlyMap<string, ClientSubscriptionSummary>,
  segment: ClientSegmentFilter
): T[] {
  if (segment === 'all') return [...customers];
  return customers.filter((c) => {
    const summary = index.get(c.id);
    if (segment === 'with_active') {
      return Boolean(
        summary && (summary.activeCount > 0 || summary.dueSoonCount > 0 || summary.plannedCount > 0)
      );
    }
    if (segment === 'attention') {
      return Boolean(summary && (summary.health === 'attention' || summary.health === 'pending'));
    }
    if (segment === 'no_subscription') {
      return !summary || summary.totalCount === 0;
    }
    if (segment === 'missing_phone') {
      return !sanitizeInternationalPhone(c.phone);
    }
    return true;
  });
}

/**
 * Computes elapsed progress and visual urgency for a subscription period.
 * Period end date is exclusive (UTC calendar day).
 */
export function computePeriodProgress(
  startsOn: string | null | undefined,
  endsOn: string | null | undefined,
  todayIso: string,
  status?: string
): PeriodProgress | null {
  const startMs = parseUtcDay(startsOn);
  const endMs = parseUtcDay(endsOn);
  const todayMs = parseUtcDay(todayIso);
  if (startMs === null || endMs === null || todayMs === null || endMs <= startMs) {
    return null;
  }

  const dayMs = 86_400_000;
  const daysTotal = Math.max(1, Math.round((endMs - startMs) / dayMs));
  const daysRemaining = Math.round((endMs - todayMs) / dayMs);

  if (todayMs < startMs) {
    const startsIn = Math.round((startMs - todayMs) / dayMs);
    return {
      percentElapsed: 0,
      daysTotal,
      daysRemaining,
      tone: 'info',
      label: startsIn === 1 ? 'Débute demain' : `Débute dans ${startsIn} j`,
    };
  }

  const elapsed = Math.min(daysTotal, Math.max(0, Math.round((todayMs - startMs) / dayMs)));
  const percentElapsed = Math.min(100, Math.max(0, Math.round((elapsed / daysTotal) * 100)));

  if (status === 'suspended' || status === 'cancelled' || status === 'archived') {
    return {
      percentElapsed,
      daysTotal,
      daysRemaining,
      tone: 'neutral',
      label: status === 'suspended' ? 'Suivi suspendu' : status === 'cancelled' ? 'Annulé' : 'Archivé',
    };
  }

  if (daysRemaining <= 0) {
    return {
      percentElapsed: 100,
      daysTotal,
      daysRemaining,
      tone: 'danger',
      label: expiryCaption(endsOn!, todayIso),
    };
  }

  if (daysRemaining <= 7) {
    return {
      percentElapsed,
      daysTotal,
      daysRemaining,
      tone: daysRemaining <= 2 ? 'danger' : 'warn',
      label: expiryCaption(endsOn!, todayIso),
    };
  }

  return {
    percentElapsed,
    daysTotal,
    daysRemaining,
    tone: 'ok',
    label: `${daysRemaining} j restants`,
  };
}

export type BulkActionKind = 'activate' | 'trash' | 'whatsapp';

/**
 * Returns the subset of selected rows eligible for a given bulk operation.
 */
export function selectActionableRows<T extends InsightSubscriptionRow>(
  rows: readonly T[],
  selectedIds: ReadonlySet<string>,
  action: BulkActionKind,
  todayIso: string
): T[] {
  const chosen = rows.filter((r) => selectedIds.has(r.id));
  if (action === 'activate') {
    return chosen.filter(
      (r) =>
        r.state === 'open' &&
        Boolean(r.period_id) &&
        r.activation_state === 'pending' &&
        Boolean(r.ends_on && r.ends_on > todayIso)
    );
  }
  if (action === 'trash') {
    return chosen.filter((r) => r.state !== 'trash');
  }
  if (action === 'whatsapp') {
    return chosen.filter((r) => {
      const followUp = subscriptionFollowUp(r, todayIso);
      return Boolean(followUp.canRemind || sanitizeInternationalPhone(r.phone));
    });
  }
  return [];
}

/**
 * Builds a clean multi-client reminder summary text ready to paste or review.
 */
export function buildBulkWhatsAppDigest(
  rows: readonly InsightSubscriptionRow[],
  todayIso: string
): string {
  const lines: string[] = [];
  for (const r of rows) {
    const phone = sanitizeInternationalPhone(r.phone) ?? (r.phone || 'Sans numéro');
    const waUrl = subscriptionWhatsAppLink(
      r.phone,
      r.customer_name,
      r.historical_label,
      r.ends_on,
      todayIso
    );
    const caption = expiryCaption(r.ends_on, todayIso);
    const msg = `Bonjour ${r.customer_name}, votre abonnement ${r.historical_label}${
      r.ends_on
        ? r.ends_on <= todayIso
          ? ` a expiré le ${r.ends_on}`
          : ` arrive à échéance le ${r.ends_on}`
        : ''
    }. Souhaitez-vous le renouveler ? JC Services.`;
    lines.push(
      `${r.customer_name} (${phone}) — ${r.historical_label}${caption ? ` · ${caption}` : ''}\n${msg}${
        waUrl ? `\n${waUrl}` : ''
      }`
    );
  }
  return lines.join('\n\n---\n\n');
}
