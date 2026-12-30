import type { UnifiedEmailAccount } from './emailRegistry.ts';
import type { SharedAccountSeatRow } from './sharedAccounts.ts';
import {
  resolveEffectiveAccountMonthlyCost,
  type ServiceSupplierCostMap,
} from './serviceSupplierCosts.ts';

import {
  catalogueMonthlyRevenue,
  inferSubscriptionDurationMonths,
  normalizeMatchText,
  resolvePeriodPricing,
  type CataloguePriceRef,
  type PricedPeriod,
} from './subscriptionPricing.ts';

export type AccountCataloguePrice = CataloguePriceRef;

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

export function inferSeatDurationMonths(row: PricedPeriod): number {
  return inferSubscriptionDurationMonths(row) ?? 1;
}

export function resolveSeatMonthlyRevenueXof(
  row: SharedAccountSeatRow,
  cataloguePrices: readonly AccountCataloguePrice[] = []
): number | null {
  return resolvePeriodPricing(row, cataloguePrices).monthlyRevenue;
}

/**
 * Computes monthly revenue, supplier cost, net margin, break-even seats,
 * and service-level profitability across all active & reserve email accounts.
 */
export function computeAccountProfitability(
  accounts: readonly UnifiedEmailAccount[],
  cataloguePrices: readonly AccountCataloguePrice[] = [],
  serviceDefaultCosts?: ServiceSupplierCostMap | null
): PortfolioProfitabilitySummary {
  const liveAccounts = accounts.filter((a) => a.status !== 'retired');

  // Pre-compute fallback average monthly seat price per service family from catalogue
  const fallbackMonthlySeatByFamily = new Map<string, number>();
  for (const p of cataloguePrices) {
    if (p.unitPrice <= 0) continue;
    const monthly = catalogueMonthlyRevenue(p);
    if (monthly <= 0) continue;
    const key = normalizeMatchText(p.productName);
    const prev = fallbackMonthlySeatByFamily.get(key);
    // Prefer 1-month standard price when available
    if (prev === undefined || p.months === 1) {
      fallbackMonthlySeatByFamily.set(key, monthly);
    }
  }

  const accountResults: AccountProfitability[] = [];
  const byAccount = new Map<string, AccountProfitability>();

  for (const account of liveAccounts) {
    let monthlyRevenueXof = 0;
    let pricedSeats = 0;
    let unpricedSeats = 0;

    for (const member of account.members) {
      const rev = resolveSeatMonthlyRevenueXof(member, cataloguePrices);
      if (rev !== null) {
        monthlyRevenueXof += rev;
        pricedSeats += 1;
      } else {
        unpricedSeats += 1;
      }
    }

    const effectiveCost = resolveEffectiveAccountMonthlyCost(
      account.monthlyCostXof,
      account.serviceFamily,
      serviceDefaultCosts
    );
    const monthlyCostXof = effectiveCost.costXof;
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
      costSource: effectiveCost.source,
      netMarginXof,
      marginPercent,
      avgMonthlySeatPriceXof,
      costPerCapacitySeatXof,
      breakEvenSeats,
      potentialRevenueAtFullXof,
      profitabilityStatus,
      underfilled,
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
    }
  >();

  for (const account of liveAccounts) {
    const prof = byAccount.get(account.key)!;
    const familyKey = normalizeMatchText(account.serviceFamily) || 'service';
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

  const totalMonthlyRevenueXof = accountResults.reduce((sum, a) => sum + a.monthlyRevenueXof, 0);
  const totalMonthlyCostXof = accountResults.reduce(
    (sum, a) => sum + (a.monthlyCostXof ?? 0),
    0
  );
  const costedAccountCount = accountResults.filter((a) => a.monthlyCostXof !== null).length;
  const missingCostCount = accountResults.filter((a) => a.monthlyCostXof === null).length;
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
    profitableCount: accountResults.filter((a) => a.profitabilityStatus === 'profitable').length,
    breakevenCount: accountResults.filter((a) => a.profitabilityStatus === 'breakeven').length,
    deficitCount: accountResults.filter((a) => a.profitabilityStatus === 'loss').length,
    underfilledCount: accountResults.filter((a) => a.underfilled).length,
    unpricedSeatCount: accountResults.reduce((sum, a) => sum + a.unpricedSeats, 0),
    accounts: accountResults,
    byAccount,
    byService,
  };
}
