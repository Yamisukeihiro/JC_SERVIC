import type { UnifiedEmailAccount } from './emailRegistry.ts';
import type { SharedAccountSeatRow } from './sharedAccounts.ts';
import {
  computePerSubscriberMonthlyCostXof,
  isPerSubscriberBillingMode,
  resolveEffectiveAccountMonthlyCost,
  resolveServiceSupplierCostEntry,
  resolveSubscriptionOfferName,
  type ServiceCostBillingMode,
  type ServiceSupplierCostMap,
} from './serviceSupplierCosts.ts';
import { isMailAccountExcluded } from './excludedMailAccounting.ts';

export interface AccountCataloguePrice {
  productId: string;
  productName: string;
  duration: string;
  months: number | null;
  unitPrice: number;
}

export type ProfitabilityStatus =
  | 'profitable'
  | 'breakeven'
  | 'loss'
  | 'reserve_idle'
  | 'cost_missing';

export interface AccountProfitability {
  key: string;
  email: string;
  serviceFamily: string;
  accountStatus: UnifiedEmailAccount['status'];
  committedCount: number;
  capacity: number;
  occupancyPercent: number;
  pricedSeats: number;
  unpricedSeats: number;
  monthlyRevenueXof: number;
  monthlyCostXof: number | null;
  costSource: 'account' | 'service' | 'none';
  netMarginXof: number | null;
  marginPercent: number | null;
  avgMonthlySeatPriceXof: number | null;
  costPerCapacitySeatXof: number | null;
  breakEvenSeats: number | null;
  potentialRevenueAtFullXof: number | null;
  profitabilityStatus: ProfitabilityStatus;
  underfilled: boolean;
  excludedFromAccounting?: boolean;
}

export interface ServiceProfitabilityRow {
  serviceFamily: string;
  accountCount: number;
  reserveCount: number;
  occupiedSeats: number;
  committedSeats: number;
  totalCapacity: number;
  occupancyPercent: number;
  monthlyRevenueXof: number;
  monthlyCostXof: number;
  costedAccountCount: number;
  missingCostCount: number;
  netMarginXof: number | null;
  marginPercent: number | null;
  deficitAccountCount: number;
  billingMode?: ServiceCostBillingMode;
  unitSupplierCostXof?: number | null;
  isDirectService?: boolean;
}

export interface PortfolioProfitabilitySummary {
  totalMonthlyRevenueXof: number;
  totalMonthlyCostXof: number;
  totalNetMarginXof: number | null;
  globalMarginPercent: number | null;
  costedAccountCount: number;
  missingCostCount: number;
  profitableCount: number;
  breakevenCount: number;
  deficitCount: number;
  underfilledCount: number;
  unpricedSeatCount: number;
  excludedAccountCount?: number;
  accounts: AccountProfitability[];
  byAccount: Map<string, AccountProfitability>;
  byService: ServiceProfitabilityRow[];
}

export const PROFITABILITY_STATUS_LABELS: Record<ProfitabilityStatus, string> = {
  profitable: 'Rentable',
  breakeven: 'À l’équilibre',
  loss: 'Déficitaire',
  reserve_idle: 'En réserve',
  cost_missing: 'Coût non saisi',
};

export const PROFITABILITY_STATUS_TONES: Record<
  ProfitabilityStatus,
  'ok' | 'info' | 'warn' | 'danger' | 'neutral'
> = {
  profitable: 'ok',
  breakeven: 'info',
  loss: 'danger',
  reserve_idle: 'neutral',
  cost_missing: 'warn',
};

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractFamily(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return '';
  return (cleaned.split(/\s+[—–-]\s+/)[0] || cleaned).trim();
}

function matchDurationMonthsText(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const norm = normalizeMatchText(raw);
  if (!norm) return null;
  if (/\b2\s*ans?\b|\b24\s*mois\b/.test(norm)) return 24;
  if (/\b(1\s*an|1\s*annee|12\s*mois|365\s*jours|annuel|annuelle)\b/.test(norm)) return 12;
  if (/\b6\s*mois\b/.test(norm)) return 6;
  if (/\b3\s*mois\b/.test(norm)) return 3;
  if (/\b1\s*mois\b/.test(norm)) return 1;
  return null;
}

export function inferSeatDurationMonths(
  row: Pick<
    SharedAccountSeatRow,
    'displayed_formula_label' | 'formula_label' | 'historical_label' | 'starts_on' | 'ends_on' | 'latest_ends_on'
  >
): number {
  const fromLabel =
    matchDurationMonthsText(row.displayed_formula_label) ??
    matchDurationMonthsText(row.formula_label) ??
    matchDurationMonthsText(row.historical_label);
  if (fromLabel !== null) return fromLabel;

  const startsOn = row.starts_on ?? null;
  const endsOn = row.ends_on ?? row.latest_ends_on ?? null;
  if (startsOn && endsOn) {
    const startMs = Date.parse(startsOn + 'T00:00:00Z');
    const endMs = Date.parse(endsOn + 'T00:00:00Z');
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      const days = (endMs - startMs) / 86_400_000;
      if (days >= 650) return 24;
      if (days >= 300) return 12;
      if (days >= 150) return 6;
      if (days >= 75) return 3;
      return 1;
    }
  }
  return 1;
}

/**
 * Resolves the normalized monthly recurring revenue (FCFA / mois) for a single committed seat.
 * Short multi-month plans (3 mois, 6 mois) are prorated by duration; annual and two-year
 * sales (>= 12 months) are one-time sales and never create recurring monthly revenue.
 */
export function resolveSeatMonthlyRevenueXof(
  row: SharedAccountSeatRow,
  cataloguePrices: readonly AccountCataloguePrice[] = []
): number | null {
  const durationMonths = Math.max(1, inferSeatDurationMonths(row));
  if (durationMonths >= 12) return 0;

  const direct = row.catalogue_price ?? row.latest_catalogue_price;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return Math.round(direct / durationMonths);
  }

  if (cataloguePrices.length === 0) return null;

  let candidates: AccountCataloguePrice[] = [];
  if (row.product_id) {
    candidates = cataloguePrices.filter(
      (p) => p.productId === row.product_id && p.unitPrice > 0
    );
  }

  if (candidates.length === 0) {
    const productNameById = new Map<string, string>();
    for (const p of cataloguePrices) {
      if (p.productId && p.productName && !productNameById.has(p.productId)) {
        productNameById.set(p.productId, p.productName);
      }
    }
    const serviceName = resolveSubscriptionOfferName(row, productNameById);
    const familyNorm = normalizeMatchText(serviceName);
    const fullNorm = normalizeMatchText(
      `${row.historical_label ?? ''} ${row.displayed_formula_label ?? ''} ${row.formula_label ?? ''}`
    );
    if (familyNorm) {
      candidates = cataloguePrices.filter((p) => {
        if (p.unitPrice <= 0) return false;
        const prodNorm = normalizeMatchText(p.productName);
        if (!prodNorm) return false;
        return (
          prodNorm === familyNorm ||
          fullNorm.includes(prodNorm) ||
          prodNorm.includes(familyNorm)
        );
      });
    }
  }

  if (candidates.length === 0) return null;

  const exact = candidates.find((c) => c.months === durationMonths);
  if (exact) {
    const months = exact.months && exact.months > 0 ? exact.months : durationMonths;
    return Math.round(exact.unitPrice / months);
  }

  const sorted = [...candidates].sort(
    (a, b) => (a.months ?? 999) - (b.months ?? 999) || a.unitPrice - b.unitPrice
  );
  const chosen = sorted[0];
  const chosenMonths = chosen.months && chosen.months > 0 ? chosen.months : 1;
  return Math.round(chosen.unitPrice / chosenMonths);
}

/**
 * Computes monthly revenue, supplier cost, net margin, break-even seats,
 * and service-level profitability across all active & reserve email accounts.
 */
export function computeAccountProfitability(
  accounts: readonly UnifiedEmailAccount[],
  cataloguePrices: readonly AccountCataloguePrice[] = [],
  serviceDefaultCosts?: ServiceSupplierCostMap | null,
  excludedMailKeys?: ReadonlySet<string> | null,
  unassignedSeats?: readonly SharedAccountSeatRow[] | null
): PortfolioProfitabilitySummary {
  const liveAccounts = accounts.filter((a) => a.status !== 'retired');

  // Pre-compute fallback average monthly seat price per service family from catalogue
  // (excluding annual / two-year offers which are one-time sales, never recurring monthly income)
  const fallbackMonthlySeatByFamily = new Map<string, number>();
  for (const p of cataloguePrices) {
    if (p.unitPrice <= 0) continue;
    const months =
      p.months && p.months > 0 ? p.months : (matchDurationMonthsText(p.duration) ?? 1);
    if (months >= 12) continue;
    const monthly = Math.round(p.unitPrice / months);
    const key = normalizeMatchText(p.productName);
    const prev = fallbackMonthlySeatByFamily.get(key);
    // Prefer 1-month standard price when available
    if (prev === undefined || months === 1) {
      fallbackMonthlySeatByFamily.set(key, monthly);
    }
  }

  const accountResults: AccountProfitability[] = [];
  const byAccount = new Map<string, AccountProfitability>();

  for (const account of liveAccounts) {
    let monthlyRevenueXof = 0;
    let pricedSeats = 0;
    let unpricedSeats = 0;
    let recurringMemberCount = 0;

    for (const member of account.members) {
      if (inferSeatDurationMonths(member) < 12) {
        recurringMemberCount += 1;
      }
      const rev = resolveSeatMonthlyRevenueXof(member, cataloguePrices);
      if (rev !== null) {
        monthlyRevenueXof += rev;
        pricedSeats += 1;
      } else {
        unpricedSeats += 1;
      }
    }

    const serviceCostEntry = resolveServiceSupplierCostEntry(
      serviceDefaultCosts,
      account.serviceFamily
    );
    let monthlyCostXof: number | null;
    let costSource: 'account' | 'service' | 'none';
    if (serviceCostEntry && isPerSubscriberBillingMode(serviceCostEntry.billingMode)) {
      const recurringBillableCount =
        account.members.length > 0 ? recurringMemberCount : account.committedCount;
      monthlyCostXof =
        recurringBillableCount > 0
          ? computePerSubscriberMonthlyCostXof(
              serviceCostEntry.monthlyCostXof,
              serviceCostEntry.billingMode,
              recurringBillableCount
            )
          : 0;
      costSource = 'service';
    } else {
      const effectiveCost = resolveEffectiveAccountMonthlyCost(
        account.monthlyCostXof,
        account.serviceFamily,
        serviceDefaultCosts
      );
      monthlyCostXof = effectiveCost.costXof;
      costSource = effectiveCost.source;
    }
    const avgMonthlySeatPriceXof =
      pricedSeats > 0
        ? Math.round(monthlyRevenueXof / pricedSeats)
        : fallbackMonthlySeatByFamily.get(normalizeMatchText(account.serviceFamily)) ?? null;

    const costPerCapacitySeatXof =
      monthlyCostXof !== null && account.capacity > 0
        ? Math.round(monthlyCostXof / account.capacity)
        : null;

    const breakEvenSeats =
      monthlyCostXof !== null &&
      monthlyCostXof > 0 &&
      avgMonthlySeatPriceXof !== null &&
      avgMonthlySeatPriceXof > 0
        ? Math.ceil(monthlyCostXof / avgMonthlySeatPriceXof)
        : monthlyCostXof === 0
          ? 0
          : null;

    const netMarginXof =
      monthlyCostXof !== null ? monthlyRevenueXof - monthlyCostXof : null;

    const marginPercent =
      netMarginXof !== null && monthlyRevenueXof > 0
        ? Math.round((netMarginXof / monthlyRevenueXof) * 100)
        : null;

    const potentialRevenueAtFullXof =
      avgMonthlySeatPriceXof !== null
        ? monthlyRevenueXof + Math.max(0, account.capacity - account.committedCount) * avgMonthlySeatPriceXof
        : null;

    let profitabilityStatus: ProfitabilityStatus;
    if (account.committedCount === 0 && (account.status === 'reserve' || account.isReserveEmpty)) {
      profitabilityStatus = 'reserve_idle';
    } else if (monthlyCostXof === null) {
      profitabilityStatus = 'cost_missing';
    } else if (netMarginXof !== null && netMarginXof > 0) {
      profitabilityStatus = 'profitable';
    } else if (netMarginXof === 0) {
      profitabilityStatus = 'breakeven';
    } else {
      profitabilityStatus = 'loss';
    }

    const underfilled =
      profitabilityStatus === 'loss' ||
      (account.committedCount > 0 && account.occupancyPercent < 50);

    const excludedFromAccounting = isMailAccountExcluded(
      account.email,
      account.serviceFamily,
      excludedMailKeys
    );

    const result: AccountProfitability = {
      key: account.key,
      email: account.email,
      serviceFamily: account.serviceFamily,
      accountStatus: account.status,
      committedCount: account.committedCount,
      capacity: account.capacity,
      occupancyPercent: account.occupancyPercent,
      pricedSeats,
      unpricedSeats,
      monthlyRevenueXof,
      monthlyCostXof,
      costSource,
      netMarginXof,
      marginPercent,
      avgMonthlySeatPriceXof,
      costPerCapacitySeatXof,
      breakEvenSeats,
      potentialRevenueAtFullXof,
      profitabilityStatus,
      underfilled,
      excludedFromAccounting,
    };

    accountResults.push(result);
    byAccount.set(account.key, result);
  }

  // Sort accounts so deficit & underfilled accounts stand out first in profitability view
  const statusRank: Record<ProfitabilityStatus, number> = {
    loss: 0,
    cost_missing: 1,
    breakeven: 2,
    reserve_idle: 3,
    profitable: 4,
  };

  accountResults.sort((a, b) => {
    if (statusRank[a.profitabilityStatus] !== statusRank[b.profitabilityStatus]) {
      return statusRank[a.profitabilityStatus] - statusRank[b.profitabilityStatus];
    }
    const aMargin = a.netMarginXof ?? 0;
    const bMargin = b.netMarginXof ?? 0;
    if (a.profitabilityStatus === 'loss' && b.profitabilityStatus === 'loss') {
      return aMargin - bMargin;
    }
    if (bMargin !== aMargin) return bMargin - aMargin;
    return b.monthlyRevenueXof - a.monthlyRevenueXof || a.email.localeCompare(b.email, 'fr');
  });

  // Group by service family
  const serviceMap = new Map<
    string,
    {
      serviceFamily: string;
      accountCount: number;
      reserveCount: number;
      occupiedSeats: number;
      committedSeats: number;
      totalCapacity: number;
      monthlyRevenueXof: number;
      monthlyCostXof: number;
      costedAccountCount: number;
      missingCostCount: number;
      deficitAccountCount: number;
      billingMode?: ServiceCostBillingMode;
      unitSupplierCostXof?: number | null;
      isDirectService?: boolean;
    }
  >();

  for (const account of liveAccounts) {
    const prof = byAccount.get(account.key)!;
    if (prof.excludedFromAccounting) continue;
    const familyKey = normalizeMatchText(account.serviceFamily) || 'service';
    const svcEntry = resolveServiceSupplierCostEntry(serviceDefaultCosts, account.serviceFamily);
    const entry = serviceMap.get(familyKey) ?? {
      serviceFamily: account.serviceFamily,
      accountCount: 0,
      reserveCount: 0,
      occupiedSeats: 0,
      committedSeats: 0,
      totalCapacity: 0,
      monthlyRevenueXof: 0,
      monthlyCostXof: 0,
      costedAccountCount: 0,
      missingCostCount: 0,
      deficitAccountCount: 0,
      billingMode: svcEntry?.billingMode,
      unitSupplierCostXof: svcEntry?.monthlyCostXof ?? null,
      isDirectService: false,
    };

    entry.accountCount += 1;
    if (account.status === 'reserve' || account.isReserveEmpty) entry.reserveCount += 1;
    entry.occupiedSeats += account.occupiedCount;
    entry.committedSeats += account.committedCount;
    entry.totalCapacity += account.capacity;
    entry.monthlyRevenueXof += prof.monthlyRevenueXof;
    if (prof.monthlyCostXof !== null) {
      entry.monthlyCostXof += prof.monthlyCostXof;
      entry.costedAccountCount += 1;
    } else {
      entry.missingCostCount += 1;
    }
    if (prof.profitabilityStatus === 'loss') {
      entry.deficitAccountCount += 1;
    }

    serviceMap.set(familyKey, entry);
  }

  // Merge active/committed subscriptions that do NOT use a shared email account
  // (e.g. Snapchat L, Snapchat+, individual licenses, direct activations)
  let directRevenueTotal = 0;
  let directCostTotal = 0;
  let directCostedServices = 0;
  let directMissingCostServices = 0;
  let directProfitableServices = 0;
  let directBreakevenServices = 0;
  let directDeficitServices = 0;
  let directUnpricedSeats = 0;

  if (unassignedSeats && unassignedSeats.length > 0) {
    const productNameById = new Map<string, string>();
    for (const p of cataloguePrices) {
      if (p.productId && p.productName && !productNameById.has(p.productId)) {
        productNameById.set(p.productId, p.productName);
      }
    }
    const directByFamily = new Map<
      string,
      {
        serviceFamily: string;
        committedSeats: number;
        recurringSeats: number;
        monthlyRevenueXof: number;
        unpricedSeats: number;
      }
    >();

    for (const seat of unassignedSeats) {
      const serviceFamily =
        resolveSubscriptionOfferName(seat, productNameById) || 'Service personnalisé';
      const familyKey = normalizeMatchText(serviceFamily) || 'service';
      const isRecurring = inferSeatDurationMonths(seat) < 12;
      const rev = resolveSeatMonthlyRevenueXof(seat, cataloguePrices);
      const group = directByFamily.get(familyKey) ?? {
        serviceFamily,
        committedSeats: 0,
        recurringSeats: 0,
        monthlyRevenueXof: 0,
        unpricedSeats: 0,
      };
      group.committedSeats += 1;
      if (isRecurring) group.recurringSeats += 1;
      if (rev !== null) {
        group.monthlyRevenueXof += rev;
      } else {
        group.unpricedSeats += 1;
      }
      directByFamily.set(familyKey, group);
    }

    for (const [familyKey, group] of directByFamily.entries()) {
      directUnpricedSeats += group.unpricedSeats;
      directRevenueTotal += group.monthlyRevenueXof;
      const svcEntry = resolveServiceSupplierCostEntry(serviceDefaultCosts, group.serviceFamily);
      const existing = serviceMap.get(familyKey);

      if (existing) {
        existing.occupiedSeats += group.committedSeats;
        existing.committedSeats += group.committedSeats;
        existing.monthlyRevenueXof += group.monthlyRevenueXof;
        if (svcEntry && isPerSubscriberBillingMode(svcEntry.billingMode)) {
          const addedCost = computePerSubscriberMonthlyCostXof(
            svcEntry.monthlyCostXof,
            svcEntry.billingMode,
            group.recurringSeats
          );
          existing.monthlyCostXof += addedCost;
          existing.billingMode = svcEntry.billingMode;
          existing.unitSupplierCostXof = svcEntry.monthlyCostXof;
          if (existing.costedAccountCount === 0) existing.costedAccountCount = 1;
          directCostTotal += addedCost;
        }
      } else {
        let monthlyCostXof = 0;
        let costedCount = 0;
        let missingCount = 0;
        if (svcEntry) {
          monthlyCostXof = isPerSubscriberBillingMode(svcEntry.billingMode)
            ? computePerSubscriberMonthlyCostXof(
                svcEntry.monthlyCostXof,
                svcEntry.billingMode,
                group.recurringSeats
              )
            : svcEntry.monthlyCostXof;
          costedCount = 1;
          directCostTotal += monthlyCostXof;
          directCostedServices += 1;
          const margin = group.monthlyRevenueXof - monthlyCostXof;
          if (margin > 0) directProfitableServices += 1;
          else if (margin === 0) directBreakevenServices += 1;
          else directDeficitServices += 1;
        } else {
          missingCount = 1;
          directMissingCostServices += 1;
        }

        serviceMap.set(familyKey, {
          serviceFamily: group.serviceFamily,
          accountCount: 0,
          reserveCount: 0,
          occupiedSeats: group.committedSeats,
          committedSeats: group.committedSeats,
          totalCapacity: 0,
          monthlyRevenueXof: group.monthlyRevenueXof,
          monthlyCostXof,
          costedAccountCount: costedCount,
          missingCostCount: missingCount,
          deficitAccountCount: costedCount > 0 && group.monthlyRevenueXof - monthlyCostXof < 0 ? 1 : 0,
          billingMode: svcEntry?.billingMode,
          unitSupplierCostXof: svcEntry?.monthlyCostXof ?? null,
          isDirectService: true,
        });
      }
    }
  }

  const byService: ServiceProfitabilityRow[] = Array.from(serviceMap.values())
    .map((s) => {
      const occupancyPercent =
        s.totalCapacity > 0 ? Math.min(100, Math.round((s.committedSeats / s.totalCapacity) * 100)) : 0;
      const netMarginXof = s.costedAccountCount > 0 ? s.monthlyRevenueXof - s.monthlyCostXof : null;
      const marginPercent =
        netMarginXof !== null && s.monthlyRevenueXof > 0
          ? Math.round((netMarginXof / s.monthlyRevenueXof) * 100)
          : null;
      return {
        ...s,
        occupancyPercent,
        netMarginXof,
        marginPercent,
      };
    })
    .sort((a, b) => {
      const aM = a.netMarginXof ?? -Infinity;
      const bM = b.netMarginXof ?? -Infinity;
      if (aM !== bM) return bM - aM;
      return b.monthlyRevenueXof - a.monthlyRevenueXof || a.serviceFamily.localeCompare(b.serviceFamily, 'fr');
    });

  const includedResults = accountResults.filter((a) => !a.excludedFromAccounting);
  const excludedAccountCount = accountResults.length - includedResults.length;

  const totalMonthlyRevenueXof =
    includedResults.reduce((sum, a) => sum + a.monthlyRevenueXof, 0) + directRevenueTotal;
  const totalMonthlyCostXof =
    includedResults.reduce((sum, a) => sum + (a.monthlyCostXof ?? 0), 0) + directCostTotal;
  const costedAccountCount =
    includedResults.filter((a) => a.monthlyCostXof !== null).length + directCostedServices;
  const missingCostCount =
    includedResults.filter((a) => a.monthlyCostXof === null).length + directMissingCostServices;
  const totalNetMarginXof =
    costedAccountCount > 0 ? totalMonthlyRevenueXof - totalMonthlyCostXof : null;
  const globalMarginPercent =
    totalNetMarginXof !== null && totalMonthlyRevenueXof > 0
      ? Math.round((totalNetMarginXof / totalMonthlyRevenueXof) * 100)
      : null;

  return {
    totalMonthlyRevenueXof,
    totalMonthlyCostXof,
    totalNetMarginXof,
    globalMarginPercent,
    costedAccountCount,
    missingCostCount,
    profitableCount:
      includedResults.filter((a) => a.profitabilityStatus === 'profitable').length +
      directProfitableServices,
    breakevenCount:
      includedResults.filter((a) => a.profitabilityStatus === 'breakeven').length +
      directBreakevenServices,
    deficitCount:
      includedResults.filter((a) => a.profitabilityStatus === 'loss').length +
      directDeficitServices,
    underfilledCount:
      includedResults.filter((a) => a.underfilled).length + directDeficitServices,
    unpricedSeatCount:
      includedResults.reduce((sum, a) => sum + a.unpricedSeats, 0) + directUnpricedSeats,
    excludedAccountCount,
    accounts: accountResults,
    byAccount,
    byService,
  };
}
