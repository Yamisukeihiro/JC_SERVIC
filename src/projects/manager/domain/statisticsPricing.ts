import {
  computeMetricDelta,
  type CustomerStatsMonth,
  type MetricDelta,
} from './customerStatistics.ts';
import {
  computePerSubscriberMonthlyCostXof,
  formatSubscriptionDisplayFormula,
  isPerSubscriberBillingMode,
  resolveEffectiveAccountMonthlyCost,
  resolveServiceSupplierCostEntry,
  resolveSubscriptionOfferName,
  type ServiceCostBillingMode,
  type ServiceSupplierCostMap,
} from '../../subscriptions/domain/serviceSupplierCosts.ts';

export interface CataloguePriceRef {
  productId: string;
  productName: string;
  duration: string;
  months: number | null;
  unitPrice: number;
}

export interface PricedSubscriptionRow {
  id: string;
  customer_id?: string | null;
  customer_name?: string | null;
  phone?: string | null;
  status: string;
  historical_label: string;
  product_id?: string | null;
  period_id?: string | null;
  latest_period_id?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  latest_ends_on?: string | null;
  latest_catalogue_price?: number | null;
  catalogue_price?: number | null;
  assigned_email?: string | null;
}

export interface EmailAccountCostRef {
  id?: string;
  email?: string | null;
  service_family: string;
  status: string;
  monthly_cost_xof: number | null;
  capacity?: number | null;
}

export interface SupplierCostSummary {
  totalMonthlyCostXof: number;
  costedAccountCount: number;
  missingCostAccountCount: number;
  totalLiveAccounts: number;
  /** Fixed monthly cost from email accounts and flat per_account services (internal helper for series) */
  fixedMonthlyCostXof?: number;
  /** Configured per-service supplier costs so series can attribute annual purchases to start months */
  serviceDefaultCosts?: ServiceSupplierCostMap | null;
}

export interface MonthlyPricingPoint {
  month: string;
  startedValue: number;
  coveredValue: number;
  normalizedCoveredValue: number;
  annualSales: number;
  startedCount: number;
  coveredCount: number;
  avgTicket: number | null;
  supplierCost: number;
  netMargin: number | null;
  marginPercent: number | null;
  hasSupplierCost: boolean;
}

export interface ServiceValueRank {
  service: string;
  count: number;
  totalValue: number;
  avgPrice: number;
  sharePercent: number;
}

export interface PortfolioValuation {
  activeValue: number;
  activeCount: number;
  dueSoonValue: number;
  dueSoonCount: number;
  expiredValue: number;
  expiredCount: number;
  pendingValue: number;
  pendingCount: number;
  unpricedActiveCount: number;
  avgActivePrice: number | null;
  topServices: ServiceValueRank[];
}

export interface DurationBreakdownRow {
  months: number | null;
  label: string;
  count: number;
  totalValue: number;
  monthlyEquivalentValue: number;
  avgPrice: number | null;
  countSharePercent: number;
  valueSharePercent: number;
}

export interface DurationBreakdownSummary {
  rows: DurationBreakdownRow[];
  totalCount: number;
  totalValue: number;
  totalMonthlyEquivalentValue: number;
}

export interface AnnualPricingSummary {
  totalStartedValue: number;
  avgMonthlyStartedValue: number;
  avgMonthlyCoveredValue: number;
  totalNormalizedCoveredValue: number;
  avgMonthlyNormalizedRevenue: number;
  monthlySupplierCost: number;
  totalAnnualSupplierCost: number;
  totalNetMargin: number | null;
  avgMonthlyNetMargin: number | null;
  globalMarginPercent: number | null;
  hasSupplierCost: boolean;
  costedAccountCount: number;
  missingCostAccountCount: number;
  avgTicket: number | null;
  bestValueMonth: MonthlyPricingPoint | null;
  hasPricingData: boolean;
}

export interface SelectedMonthPricingAnalysis {
  month: MonthlyPricingPoint;
  previous: MonthlyPricingPoint | null;
  startedDelta: MetricDelta;
  coveredDelta: MetricDelta;
  netMarginDelta: MetricDelta;
}

function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractServiceFamily(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'Service personnalisé';
  const split = cleaned.split(/\s+[—–-]\s+/);
  return (split[0] || cleaned).trim();
}

export function matchesServiceFamily(labelOrFamily: string, selectedService: string): boolean {
  if (!selectedService || selectedService === 'all') return true;
  const target = normalizeMatchText(extractServiceFamily(selectedService));
  if (!target) return true;
  const candidateFamily = normalizeMatchText(extractServiceFamily(labelOrFamily));
  if (!candidateFamily) return false;
  return candidateFamily === target;
}

function buildProductNameMap(
  cataloguePrices?: readonly CataloguePriceRef[] | null
): Map<string, string> {
  const map = new Map<string, string>();
  if (!cataloguePrices) return map;
  for (const p of cataloguePrices) {
    if (p.productId && p.productName && !map.has(p.productId)) {
      map.set(p.productId, p.productName);
    }
  }
  return map;
}

export function extractAvailableServices(
  subscriptions: readonly PricedSubscriptionRow[],
  emailAccounts: readonly EmailAccountCostRef[] = [],
  cataloguePrices: readonly CataloguePriceRef[] = []
): string[] {
  const productNameById = buildProductNameMap(cataloguePrices);
  const canonicalByNorm = new Map<string, string>();

  const register = (raw: string) => {
    const family = extractServiceFamily(raw);
    const norm = normalizeMatchText(family);
    if (!norm) return;
    if (!canonicalByNorm.has(norm)) {
      canonicalByNorm.set(norm, family);
    }
  };

  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    register(resolveSubscriptionOfferName(sub, productNameById));
  }

  for (const acc of emailAccounts) {
    if (acc.status === 'retired') continue;
    register(acc.service_family);
  }

  return Array.from(canonicalByNorm.values()).sort((a, b) => a.localeCompare(b, 'fr'));
}

export function filterSubscriptionsByService<T extends PricedSubscriptionRow>(
  subscriptions: readonly T[],
  selectedService: string,
  cataloguePrices: readonly CataloguePriceRef[] = []
): T[] {
  if (!selectedService || selectedService === 'all') return [...subscriptions];
  const productNameById = buildProductNameMap(cataloguePrices);
  return subscriptions.filter((sub) =>
    matchesServiceFamily(resolveSubscriptionOfferName(sub, productNameById), selectedService)
  );
}

export function computeSupplierMonthlyCost(
  emailAccounts: readonly EmailAccountCostRef[],
  selectedService = 'all',
  serviceDefaultCosts?: ServiceSupplierCostMap | null,
  subscriptions?: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = []
): SupplierCostSummary {
  const productNameById = buildProductNameMap(cataloguePrices);
  let totalMonthlyCostXof = 0;
  let fixedMonthlyCostXof = 0;
  let costedAccountCount = 0;
  let missingCostAccountCount = 0;
  let totalLiveAccounts = 0;
  const accountedFamilies = new Set<string>();

  const activeByFamily = new Map<
    string,
    { family: string; count: number; recurringCount: number }
  >();
  if (subscriptions && subscriptions.length > 0) {
    for (const sub of subscriptions) {
      if (sub.status !== 'active' && sub.status !== 'due_soon') continue;
      const family = resolveSubscriptionOfferName(sub, productNameById);
      if (
        selectedService &&
        selectedService !== 'all' &&
        !matchesServiceFamily(family, selectedService)
      ) {
        continue;
      }
      const norm = normalizeMatchText(family);
      if (!norm) continue;
      const isRecurring = (inferSubscriptionDurationMonths(sub) ?? 1) < 12;
      const prev = activeByFamily.get(norm);
      if (prev) {
        prev.count += 1;
        if (isRecurring) prev.recurringCount += 1;
      } else {
        activeByFamily.set(norm, {
          family,
          count: 1,
          recurringCount: isRecurring ? 1 : 0,
        });
      }
    }
  }

  for (const acc of emailAccounts) {
    if (acc.status === 'retired') continue;
    if (
      selectedService &&
      selectedService !== 'all' &&
      !matchesServiceFamily(acc.service_family, selectedService)
    ) {
      continue;
    }
    totalLiveAccounts += 1;
    const norm = normalizeMatchText(extractServiceFamily(acc.service_family));
    const svcEntry = resolveServiceSupplierCostEntry(serviceDefaultCosts, acc.service_family);
    if (isPerSubscriberBillingMode(svcEntry?.billingMode)) {
      // Handled per recurring active subscriber below to match the user's chosen billing mode
      continue;
    }
    accountedFamilies.add(norm);
    const resolved = resolveEffectiveAccountMonthlyCost(
      acc.monthly_cost_xof,
      acc.service_family,
      serviceDefaultCosts
    );
    if (resolved.costXof !== null) {
      totalMonthlyCostXof += resolved.costXof;
      fixedMonthlyCostXof += resolved.costXof;
      costedAccountCount += 1;
    } else {
      missingCostAccountCount += 1;
    }
  }

  // Account for services configured in per_subscriber / per_subscriber_annual mode
  // (recurring subscribers incur recurring monthly charges; annual subscribers incur a one-time
  // purchase in their start/renewal month) and flat per_account services without email accounts.
  if (serviceDefaultCosts && activeByFamily.size > 0) {
    for (const [norm, { family, recurringCount }] of activeByFamily.entries()) {
      const svcEntry = resolveServiceSupplierCostEntry(serviceDefaultCosts, family);
      if (!svcEntry) continue;
      if (isPerSubscriberBillingMode(svcEntry.billingMode)) {
        if (recurringCount > 0) {
          totalMonthlyCostXof += computePerSubscriberMonthlyCostXof(
            svcEntry.monthlyCostXof,
            svcEntry.billingMode,
            recurringCount
          );
        }
        costedAccountCount += 1;
      } else if (!accountedFamilies.has(norm)) {
        totalMonthlyCostXof += svcEntry.monthlyCostXof;
        fixedMonthlyCostXof += svcEntry.monthlyCostXof;
        costedAccountCount += 1;
      }
    }
  }

  return {
    totalMonthlyCostXof,
    costedAccountCount,
    missingCostAccountCount,
    totalLiveAccounts,
    fixedMonthlyCostXof,
    serviceDefaultCosts: serviceDefaultCosts ?? null,
  };
}

function inferMonthsFromRange(startsOn?: string | null, endsOn?: string | null): number | null {
  if (!startsOn || !endsOn) return null;
  const start = new Date(startsOn + 'T00:00:00Z');
  const end = new Date(endsOn + 'T00:00:00Z');
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  const days = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
  if (days >= 650) return 24;
  if (days >= 300) return 12;
  if (days >= 150) return 6;
  if (days >= 75) return 3;
  return 1;
}

function inferMonthsFromLabel(label: string | null | undefined): number | null {
  if (!label) return null;
  const norm = normalizeMatchText(label);
  if (!norm) return null;
  if (/\b(2\s*ans?|24\s*mois)\b/.test(norm)) return 24;
  if (/\b(1\s*an|1\s*annee|12\s*mois|365\s*jours|annuel|annuelle)\b/.test(norm)) return 12;
  if (/\b6\s*mois\b/.test(norm)) return 6;
  if (/\b3\s*mois\b/.test(norm)) return 3;
  if (/\b1\s*mois\b/.test(norm)) return 1;
  return null;
}

export function inferSubscriptionDurationMonths(
  row: Pick<
    PricedSubscriptionRow,
    'displayed_formula_label' | 'formula_label' | 'historical_label' | 'starts_on' | 'ends_on' | 'latest_ends_on'
  >
): number | null {
  return (
    inferMonthsFromLabel(row.displayed_formula_label) ??
    inferMonthsFromLabel(row.formula_label) ??
    inferMonthsFromLabel(row.historical_label) ??
    inferMonthsFromRange(row.starts_on, row.ends_on ?? row.latest_ends_on)
  );
}

export function subscriptionRowPrice(
  row: Pick<
    PricedSubscriptionRow,
    | 'period_id'
    | 'latest_period_id'
    | 'latest_catalogue_price'
    | 'catalogue_price'
    | 'product_id'
    | 'displayed_formula_label'
    | 'formula_label'
    | 'historical_label'
    | 'starts_on'
    | 'ends_on'
    | 'latest_ends_on'
  >,
  cataloguePrices: readonly CataloguePriceRef[] = []
): number | null {
  const hasSeparateLatestPeriod = Boolean(
    row.period_id && row.latest_period_id && row.period_id !== row.latest_period_id
  );
  const direct =
    typeof row.catalogue_price === 'number' && Number.isFinite(row.catalogue_price) && row.catalogue_price > 0
      ? row.catalogue_price
      : !hasSeparateLatestPeriod
        ? row.latest_catalogue_price
        : null;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return Math.round(direct);
  }

  if (cataloguePrices.length === 0) return null;

  const productNameById = buildProductNameMap(cataloguePrices);
  const serviceName = resolveSubscriptionOfferName(row, productNameById);
  const targetMonths = inferSubscriptionDurationMonths(row);

  let candidates: CataloguePriceRef[] = [];

  if (row.product_id) {
    candidates = cataloguePrices.filter((p) => p.productId === row.product_id && p.unitPrice > 0);
  }

  if (candidates.length === 0) {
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

  if (targetMonths !== null) {
    const exactMonth = candidates.find((c) => c.months === targetMonths);
    if (exactMonth) return Math.round(exactMonth.unitPrice);
    // An annual/multi-year plan must never borrow a monthly (< 12 months) catalogue rate
    if (targetMonths >= 12) {
      const annualCandidate = candidates.find(
        (c) => (c.months !== null && c.months >= 12) || (inferMonthsFromLabel(c.duration) ?? 0) >= 12
      );
      return annualCandidate ? Math.round(annualCandidate.unitPrice) : null;
    }
  }

  // Fallback to shortest active duration
  const sorted = [...candidates].sort(
    (a, b) => (a.months ?? 999) - (b.months ?? 999) || a.unitPrice - b.unitPrice
  );
  return Math.round(sorted[0].unitPrice);
}

function nextMonthIso(monthId: string): string {
  const year = Number(monthId.slice(0, 4));
  const month = Number(monthId.slice(5, 7));
  const next = new Date(Date.UTC(year, month, 1));
  return next.toISOString().slice(0, 10);
}

export function buildFilteredCustomerMonths(
  templateMonths: readonly CustomerStatsMonth[],
  filteredSubscriptions: readonly PricedSubscriptionRow[]
): CustomerStatsMonth[] {
  const validSubs = filteredSubscriptions.filter(
    (sub) => sub.status !== 'cancelled' && sub.status !== 'draft'
  );

  // Earliest known start month per customer within this filtered service
  const earliestMonthByCustomer = new Map<string, string>();
  for (const sub of validSubs) {
    const key = sub.customer_id || sub.id;
    const startMonth = sub.starts_on ? sub.starts_on.slice(0, 7) : null;
    if (!startMonth) continue;
    const existing = earliestMonthByCustomer.get(key);
    if (!existing || startMonth < existing) {
      earliestMonthByCustomer.set(key, startMonth);
    }
  }

  return templateMonths.map((m) => {
    const monthStart = `${m.month}-01`;
    const monthEnd = nextMonthIso(m.month);

    const startedKeys = new Set<string>();
    const newKeys = new Set<string>();
    const renewedKeys = new Set<string>();
    const coveredKeys = new Set<string>();

    for (const sub of validSubs) {
      const key = sub.customer_id || sub.id;
      const startsOn = sub.starts_on ?? null;
      const endsOn = sub.ends_on ?? sub.latest_ends_on ?? null;

      if (startsOn && startsOn.startsWith(m.month)) {
        startedKeys.add(key);
        const earliest = earliestMonthByCustomer.get(key);
        if (earliest && earliest < m.month) {
          renewedKeys.add(key);
        } else {
          newKeys.add(key);
        }
      }

      if (startsOn && endsOn && startsOn < monthEnd && endsOn > monthStart) {
        coveredKeys.add(key);
      }
    }

    // Ensure a customer counted as renewed isn't also counted as new in the same month
    for (const k of renewedKeys) {
      newKeys.delete(k);
    }

    return {
      month: m.month,
      customers: startedKeys.size,
      new_customers: newKeys.size,
      renewed: renewedKeys.size,
      covered: coveredKeys.size,
    };
  });
}

export function buildMonthlyPricingSeries(
  yearMonths: readonly CustomerStatsMonth[],
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = [],
  supplierCostSummary?: SupplierCostSummary | null
): MonthlyPricingPoint[] {
  const productNameById = buildProductNameMap(cataloguePrices);
  const serviceDefaultCosts = supplierCostSummary?.serviceDefaultCosts ?? null;

  const activeOrHistorical = subscriptions
    .filter((sub) => sub.status !== 'cancelled' && sub.status !== 'draft')
    .map((sub) => {
      const price = subscriptionRowPrice(sub, cataloguePrices);
      const durationMonths = inferSubscriptionDurationMonths(sub) ?? 1;
      const isAnnual = durationMonths >= 12;
      const offerName = resolveSubscriptionOfferName(sub, productNameById);
      const perSubEntry = serviceDefaultCosts
        ? resolveServiceSupplierCostEntry(serviceDefaultCosts, offerName)
        : null;
      const perSubUnitCost =
        perSubEntry && isPerSubscriberBillingMode(perSubEntry.billingMode)
          ? perSubEntry.monthlyCostXof
          : null;
      return {
        sub,
        price,
        isAnnual,
        monthlyPrice:
          price !== null ? (isAnnual ? 0 : Math.round(price / Math.max(1, durationMonths))) : null,
        perSubUnitCost,
        startsOn: sub.starts_on ?? null,
        endsOn: sub.ends_on ?? sub.latest_ends_on ?? null,
      };
    })
    .filter(
      (
        item
      ): item is {
        sub: PricedSubscriptionRow;
        price: number;
        isAnnual: boolean;
        monthlyPrice: number;
        perSubUnitCost: number | null;
        startsOn: string | null;
        endsOn: string | null;
      } => item.price !== null && item.monthlyPrice !== null
    );

  const hasDynamicPerSub = Boolean(
    serviceDefaultCosts &&
      Object.values(serviceDefaultCosts).some((entry) =>
        isPerSubscriberBillingMode(entry?.billingMode)
      )
  );
  const hasSupplierCost = Boolean(
    supplierCostSummary && supplierCostSummary.costedAccountCount > 0
  );
  const fixedMonthlySupplierCost = hasSupplierCost
    ? Math.max(
        0,
        Math.round(
          supplierCostSummary!.fixedMonthlyCostXof !== undefined
            ? supplierCostSummary!.fixedMonthlyCostXof
            : supplierCostSummary!.totalMonthlyCostXof
        )
      )
    : 0;

  return yearMonths.map((m) => {
    const monthStart = `${m.month}-01`;
    const monthEnd = nextMonthIso(m.month);

    let startedValue = 0;
    let annualSales = 0;
    let startedCount = 0;
    let coveredValue = 0;
    let normalizedCoveredValue = 0;
    let coveredCount = 0;
    let recurringCoveredCount = 0;
    let dynamicSupplierCost = 0;

    for (const item of activeOrHistorical) {
      const startedThisMonth = Boolean(item.startsOn && item.startsOn.startsWith(m.month));
      const coveredThisMonth = Boolean(
        item.startsOn && item.endsOn && item.startsOn < monthEnd && item.endsOn > monthStart
      );

      if (startedThisMonth) {
        startedValue += item.price;
        startedCount += 1;
        if (item.isAnnual) {
          annualSales += item.price;
          if (item.perSubUnitCost !== null) {
            dynamicSupplierCost += item.perSubUnitCost;
          }
        }
      }

      if (coveredThisMonth) {
        coveredCount += 1;
        if (item.isAnnual) {
          if (startedThisMonth) {
            coveredValue += item.price;
          }
        } else {
          recurringCoveredCount += 1;
          coveredValue += item.price;
          normalizedCoveredValue += item.monthlyPrice;
          if (item.perSubUnitCost !== null) {
            dynamicSupplierCost += item.perSubUnitCost;
          }
        }
      }
    }

    let avgTicket: number | null = null;
    if (startedCount > 0) {
      avgTicket = startedValue / startedCount;
    } else if (recurringCoveredCount > 0 && coveredValue > 0) {
      avgTicket = coveredValue / recurringCoveredCount;
    }

    const hasMonthActivity = startedCount > 0 || coveredCount > 0;
    const monthRevenue = normalizedCoveredValue + annualSales;

    let monthHasSupplierCost = false;
    let monthSupplierCost = 0;
    if (hasSupplierCost) {
      if (fixedMonthlySupplierCost > 0) {
        if (hasMonthActivity) {
          monthHasSupplierCost = true;
          monthSupplierCost = fixedMonthlySupplierCost + dynamicSupplierCost;
        }
      } else if (hasDynamicPerSub) {
        monthHasSupplierCost = true;
        monthSupplierCost = dynamicSupplierCost;
      } else if (hasMonthActivity) {
        monthHasSupplierCost = true;
        monthSupplierCost = 0;
      }
    }

    const netMargin = monthHasSupplierCost ? monthRevenue - monthSupplierCost : null;
    const marginPercent =
      monthHasSupplierCost && netMargin !== null && monthRevenue > 0
        ? Math.round((netMargin / monthRevenue) * 100)
        : null;

    return {
      month: m.month,
      startedValue,
      coveredValue,
      normalizedCoveredValue,
      annualSales,
      startedCount,
      coveredCount,
      avgTicket,
      supplierCost: monthSupplierCost,
      netMargin,
      marginPercent,
      hasSupplierCost: monthHasSupplierCost,
    };
  });
}

export function computeSelectedMonthPricing(
  series: readonly MonthlyPricingPoint[],
  selectedId: string
): SelectedMonthPricingAnalysis | null {
  const idx = series.findIndex((m) => m.month === selectedId);
  if (idx === -1) return null;
  const current = series[idx];
  const previous = idx > 0 ? series[idx - 1] : null;
  return {
    month: current,
    previous,
    startedDelta: computeMetricDelta(current.startedValue, previous?.startedValue),
    coveredDelta: computeMetricDelta(current.coveredValue, previous?.coveredValue),
    netMarginDelta:
      current.netMargin !== null
        ? computeMetricDelta(current.netMargin, previous?.netMargin ?? null)
        : { current: 0, previous: null, diff: null, percent: null },
  };
}

export function computeAnnualPricingSummary(
  series: readonly MonthlyPricingPoint[],
  supplierCostSummary?: SupplierCostSummary | null
): AnnualPricingSummary {
  const hasSupplierCost = Boolean(
    supplierCostSummary
      ? supplierCostSummary.costedAccountCount > 0
      : series.some((p) => p.hasSupplierCost)
  );
  const monthlySupplierCost = hasSupplierCost
    ? Math.max(
        0,
        Math.round(
          supplierCostSummary
            ? supplierCostSummary.totalMonthlyCostXof
            : (series[0]?.supplierCost ?? 0)
        )
      )
    : 0;
  const costedAccountCount = supplierCostSummary?.costedAccountCount ?? (hasSupplierCost ? 1 : 0);
  const missingCostAccountCount = supplierCostSummary?.missingCostAccountCount ?? 0;

  if (!series.length) {
    return {
      totalStartedValue: 0,
      avgMonthlyStartedValue: 0,
      avgMonthlyCoveredValue: 0,
      totalNormalizedCoveredValue: 0,
      avgMonthlyNormalizedRevenue: 0,
      monthlySupplierCost,
      totalAnnualSupplierCost: 0,
      totalNetMargin: null,
      avgMonthlyNetMargin: null,
      globalMarginPercent: null,
      hasSupplierCost,
      costedAccountCount,
      missingCostAccountCount,
      avgTicket: null,
      bestValueMonth: null,
      hasPricingData: false,
    };
  }

  let totalStartedValue = 0;
  let totalCoveredValue = 0;
  let totalNormalizedCoveredValue = 0;
  let totalAnnualSales = 0;
  let totalStartedCount = 0;
  let totalCoveredCount = 0;
  let totalAnnualSupplierCost = 0;
  let totalNetMarginSum = 0;
  let bestValueMonth = series[0];

  const metricForBest = (p: MonthlyPricingPoint) =>
    p.startedValue > 0 ? p.startedValue : p.coveredValue;

  let activeCostMonths = 0;
  for (const p of series) {
    totalStartedValue += p.startedValue;
    totalCoveredValue += p.coveredValue;
    totalNormalizedCoveredValue += p.normalizedCoveredValue;
    totalAnnualSales += p.annualSales ?? 0;
    totalStartedCount += p.startedCount;
    totalCoveredCount += p.coveredCount;
    if (p.hasSupplierCost) {
      totalAnnualSupplierCost += p.supplierCost;
      if (p.netMargin !== null) {
        totalNetMarginSum += p.netMargin;
      }
      activeCostMonths += 1;
    }
    if (metricForBest(p) > metricForBest(bestValueMonth)) {
      bestValueMonth = p;
    }
  }

  const avgTicket =
    totalStartedCount > 0
      ? totalStartedValue / totalStartedCount
      : totalCoveredCount > 0
        ? totalCoveredValue / totalCoveredCount
        : null;

  const totalMarginRevenue = totalNormalizedCoveredValue + totalAnnualSales;
  const totalNetMargin =
    hasSupplierCost && activeCostMonths > 0 ? totalNetMarginSum : null;
  const avgMonthlyNetMargin =
    totalNetMargin !== null && activeCostMonths > 0
      ? Math.round(totalNetMargin / activeCostMonths)
      : null;
  const globalMarginPercent =
    totalNetMargin !== null && totalMarginRevenue > 0
      ? Math.round((totalNetMargin / totalMarginRevenue) * 100)
      : null;

  return {
    totalStartedValue,
    avgMonthlyStartedValue: totalStartedValue / series.length,
    avgMonthlyCoveredValue: totalCoveredValue / series.length,
    totalNormalizedCoveredValue,
    avgMonthlyNormalizedRevenue: totalNormalizedCoveredValue / series.length,
    monthlySupplierCost,
    totalAnnualSupplierCost,
    totalNetMargin,
    avgMonthlyNetMargin,
    globalMarginPercent,
    hasSupplierCost,
    costedAccountCount,
    missingCostAccountCount,
    avgTicket,
    bestValueMonth: metricForBest(bestValueMonth) > 0 ? bestValueMonth : null,
    hasPricingData: totalStartedValue > 0 || totalCoveredValue > 0,
  };
}

export function computePortfolioValuation(
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = [],
  maxServices = 6
): PortfolioValuation {
  let activeValue = 0;
  let activeCount = 0;
  let dueSoonValue = 0;
  let dueSoonCount = 0;
  let expiredValue = 0;
  let expiredCount = 0;
  let pendingValue = 0;
  let pendingCount = 0;
  let unpricedActiveCount = 0;

  const productNameById = buildProductNameMap(cataloguePrices);
  const byService = new Map<string, { count: number; totalValue: number }>();

  for (const sub of subscriptions) {
    const isActive = sub.status === 'active' || sub.status === 'due_soon';
    const price = subscriptionRowPrice(sub, cataloguePrices);

    if (price === null) {
      if (isActive) unpricedActiveCount += 1;
      continue;
    }

    if (isActive) {
      activeValue += price;
      activeCount += 1;

      const family = resolveSubscriptionOfferName(sub, productNameById);
      const entry = byService.get(family) ?? { count: 0, totalValue: 0 };
      entry.count += 1;
      entry.totalValue += price;
      byService.set(family, entry);
    }

    if (sub.status === 'due_soon') {
      dueSoonValue += price;
      dueSoonCount += 1;
    }

    if (sub.status === 'expired') {
      expiredValue += price;
      expiredCount += 1;
    }

    if (sub.status === 'pending_activation' || sub.status === 'planned') {
      pendingValue += price;
      pendingCount += 1;
    }
  }

  const topServices: ServiceValueRank[] = Array.from(byService.entries())
    .map(([service, stats]) => ({
      service,
      count: stats.count,
      totalValue: stats.totalValue,
      avgPrice: stats.count > 0 ? stats.totalValue / stats.count : 0,
      sharePercent: activeValue > 0 ? (stats.totalValue / activeValue) * 100 : 0,
    }))
    .sort(
      (a, b) =>
        b.totalValue - a.totalValue || b.count - a.count || a.service.localeCompare(b.service, 'fr')
    )
    .slice(0, maxServices);

  return {
    activeValue,
    activeCount,
    dueSoonValue,
    dueSoonCount,
    expiredValue,
    expiredCount,
    pendingValue,
    pendingCount,
    unpricedActiveCount,
    avgActivePrice: activeCount > 0 ? activeValue / activeCount : null,
    topServices,
  };
}

const DURATION_BUCKET_LABELS: Record<number, string> = {
  1: '1 mois',
  3: '3 mois',
  6: '6 mois',
  12: '12 mois',
  24: '24 mois',
};

const DURATION_ORDER: Array<number | null> = [1, 3, 6, 12, 24, null];

export function computeDurationBreakdown(
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = []
): DurationBreakdownSummary {
  const buckets = new Map<
    number | null,
    { count: number; pricedCount: number; totalValue: number; monthlyEquivalentValue: number }
  >();

  let totalCount = 0;
  let totalValue = 0;
  let totalMonthlyEquivalentValue = 0;

  for (const sub of subscriptions) {
    const isActive =
      sub.status === 'active' ||
      sub.status === 'due_soon' ||
      sub.status === 'pending_activation' ||
      sub.status === 'planned';
    if (!isActive) continue;

    const months = inferSubscriptionDurationMonths(sub);
    const key: number | null =
      months === 1 || months === 3 || months === 6 || months === 12 || months === 24
        ? months
        : null;
    const price = subscriptionRowPrice(sub, cataloguePrices);
    const divisor = months && months > 0 ? months : 1;
    const monthlyEq =
      price !== null ? (divisor >= 12 ? 0 : Math.round(price / divisor)) : 0;

    const bucket = buckets.get(key) ?? {
      count: 0,
      pricedCount: 0,
      totalValue: 0,
      monthlyEquivalentValue: 0,
    };
    bucket.count += 1;
    if (price !== null) {
      bucket.pricedCount += 1;
      bucket.totalValue += price;
      bucket.monthlyEquivalentValue += monthlyEq;
      totalValue += price;
      totalMonthlyEquivalentValue += monthlyEq;
    }
    buckets.set(key, bucket);
    totalCount += 1;
  }

  const rows: DurationBreakdownRow[] = [];
  for (const key of DURATION_ORDER) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.count === 0) continue;
    rows.push({
      months: key,
      label: key !== null ? DURATION_BUCKET_LABELS[key] : 'Autre durée',
      count: bucket.count,
      totalValue: bucket.totalValue,
      monthlyEquivalentValue: bucket.monthlyEquivalentValue,
      avgPrice: bucket.pricedCount > 0 ? Math.round(bucket.totalValue / bucket.pricedCount) : null,
      countSharePercent: totalCount > 0 ? (bucket.count / totalCount) * 100 : 0,
      valueSharePercent: totalValue > 0 ? (bucket.totalValue / totalValue) * 100 : 0,
    });
  }

  return {
    rows,
    totalCount,
    totalValue,
    totalMonthlyEquivalentValue,
  };
}

export type ServiceAlertKind = 'deficit' | 'free_seats' | 'cost_missing' | 'ok' | 'idle';

export interface ServicePerformanceRow {
  service: string;
  activeCount: number;
  annualActiveCount: number;
  dueSoonCount: number;
  expiredCount: number;
  totalCapacity: number;
  freeSeats: number;
  monthlyRevenueXof: number;
  yearSalesXof: number;
  monthlyCostXof: number;
  costedAccounts: number;
  totalAccounts: number;
  costSource: 'accounts' | 'service_default' | 'per_subscriber' | 'mixed' | 'none';
  billingMode?: ServiceCostBillingMode;
  unitSupplierCostXof?: number | null;
  monthlyProfitXof: number | null;
  marginPercent: number | null;
  alertKind: ServiceAlertKind;
  alertLabel: string;
}

export interface ServicePerformanceSummary {
  rows: ServicePerformanceRow[];
  deficitServiceCount: number;
  totalFreeSeats: number;
  totals: {
    activeCount: number;
    dueSoonCount: number;
    expiredCount: number;
    totalCapacity: number;
    freeSeats: number;
    monthlyRevenueXof: number;
    yearSalesXof: number;
    monthlyCostXof: number;
    costedAccounts: number;
    totalAccounts: number;
    monthlyProfitXof: number | null;
    marginPercent: number | null;
  };
}

export function computeServicePerformanceTable(
  subscriptions: readonly PricedSubscriptionRow[],
  emailAccounts: readonly EmailAccountCostRef[],
  cataloguePrices: readonly CataloguePriceRef[] = [],
  year?: number,
  serviceDefaultCosts?: ServiceSupplierCostMap | null
): ServicePerformanceSummary {
  const productNameById = buildProductNameMap(cataloguePrices);
  const yearPrefix = typeof year === 'number' ? `${year}-` : null;
  const byNorm = new Map<
    string,
    {
      service: string;
      activeCount: number;
      annualActiveCount: number;
      recurringActiveCount: number;
      dueSoonCount: number;
      expiredCount: number;
      totalCapacity: number;
      monthlyRevenueXof: number;
      yearSalesXof: number;
      monthlyCostXof: number;
      costedAccounts: number;
      accountCostedCount: number;
      serviceDefaultCostedCount: number;
      perSubscriberCosted: boolean;
      unitSupplierCostXof: number | null;
      billingMode?: ServiceCostBillingMode;
      totalAccounts: number;
    }
  >();

  const ensureEntry = (rawLabel: string, allowPrefixMatch = false) => {
    const family = extractServiceFamily(rawLabel);
    const norm = normalizeMatchText(family) || 'service';
    let entry = byNorm.get(norm);
    if (!entry && allowPrefixMatch && norm !== 'service') {
      const prefixMatches = Array.from(byNorm.entries()).filter(
        ([existingNorm]) => existingNorm.startsWith(norm + ' ') || norm.startsWith(existingNorm + ' ')
      );
      if (prefixMatches.length === 1) {
        entry = prefixMatches[0][1];
      } else if (prefixMatches.length > 1) {
        const sharedMatch = prefixMatches.find(([existingNorm]) =>
          /\bpartage\b/.test(existingNorm)
        );
        if (sharedMatch) entry = sharedMatch[1];
      }
    }
    if (!entry) {
      entry = {
        service: family,
        activeCount: 0,
        annualActiveCount: 0,
        recurringActiveCount: 0,
        dueSoonCount: 0,
        expiredCount: 0,
        totalCapacity: 0,
        monthlyRevenueXof: 0,
        yearSalesXof: 0,
        monthlyCostXof: 0,
        costedAccounts: 0,
        accountCostedCount: 0,
        serviceDefaultCostedCount: 0,
        perSubscriberCosted: false,
        unitSupplierCostXof: null,
        totalAccounts: 0,
      };
      byNorm.set(norm, entry);
    }
    return entry;
  };

  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    const offerName = resolveSubscriptionOfferName(sub, productNameById);
    const entry = ensureEntry(offerName);
    const price = subscriptionRowPrice(sub, cataloguePrices);
    const durationMonths = inferSubscriptionDurationMonths(sub) ?? 1;
    const isAnnual = durationMonths >= 12;
    const monthlyEq =
      price !== null ? (isAnnual ? 0 : Math.round(price / Math.max(1, durationMonths))) : 0;

    if (sub.status === 'active' || sub.status === 'due_soon') {
      entry.activeCount += 1;
      if (isAnnual) {
        entry.annualActiveCount += 1;
      } else {
        entry.recurringActiveCount += 1;
        entry.monthlyRevenueXof += monthlyEq;
      }
    }
    if (sub.status === 'due_soon') {
      entry.dueSoonCount += 1;
    }
    if (sub.status === 'expired') {
      entry.expiredCount += 1;
    }
    if (price !== null && sub.starts_on && (!yearPrefix || sub.starts_on.startsWith(yearPrefix))) {
      entry.yearSalesXof += price;
    }
  }

  for (const acc of emailAccounts) {
    if (acc.status === 'retired') continue;
    const entry = ensureEntry(acc.service_family, true);
    entry.totalAccounts += 1;
    if (typeof acc.capacity === 'number' && Number.isFinite(acc.capacity) && acc.capacity > 0) {
      entry.totalCapacity += Math.round(acc.capacity);
    }
    const svcEntry =
      resolveServiceSupplierCostEntry(serviceDefaultCosts, acc.service_family) ??
      resolveServiceSupplierCostEntry(serviceDefaultCosts, entry.service);
    if (isPerSubscriberBillingMode(svcEntry?.billingMode)) {
      continue;
    }
    const resolved = resolveEffectiveAccountMonthlyCost(
      acc.monthly_cost_xof,
      acc.service_family,
      serviceDefaultCosts
    );
    const fallbackResolved =
      resolved.costXof === null
        ? resolveEffectiveAccountMonthlyCost(null, entry.service, serviceDefaultCosts)
        : resolved;
    if (fallbackResolved.costXof !== null) {
      entry.monthlyCostXof += fallbackResolved.costXof;
      entry.costedAccounts += 1;
      if (fallbackResolved.source === 'account') entry.accountCostedCount += 1;
      if (fallbackResolved.source === 'service') entry.serviceDefaultCostedCount += 1;
    }
  }

  // Apply configured per-service supplier costs:
  // - per_subscriber / per_subscriber_annual: recurring subscribers incur recurring monthly charges
  //   (annual subscribers incur a one-time purchase at start in the monthly series)
  // - per_account: flat monthly cost when the service has active subscribers and no email accounts
  if (serviceDefaultCosts) {
    for (const entry of byNorm.values()) {
      const svcEntry = resolveServiceSupplierCostEntry(serviceDefaultCosts, entry.service);
      if (!svcEntry) continue;
      entry.billingMode = svcEntry.billingMode;
      entry.unitSupplierCostXof = svcEntry.monthlyCostXof;
      if (isPerSubscriberBillingMode(svcEntry.billingMode)) {
        if (entry.activeCount > 0) {
          entry.monthlyCostXof = computePerSubscriberMonthlyCostXof(
            svcEntry.monthlyCostXof,
            svcEntry.billingMode,
            entry.recurringActiveCount
          );
          entry.costedAccounts = Math.max(1, entry.activeCount);
          entry.perSubscriberCosted = true;
        }
      } else if (entry.totalAccounts === 0 && entry.activeCount > 0) {
        entry.monthlyCostXof += svcEntry.monthlyCostXof;
        entry.costedAccounts += 1;
        entry.serviceDefaultCostedCount += 1;
      }
    }
  }

  const rows: ServicePerformanceRow[] = Array.from(byNorm.values())
    .map((entry) => {
      const hasCost = entry.costedAccounts > 0;
      const monthlyProfitXof = hasCost ? entry.monthlyRevenueXof - entry.monthlyCostXof : null;
      const marginPercent =
        monthlyProfitXof !== null && entry.monthlyRevenueXof > 0
          ? Math.round((monthlyProfitXof / entry.monthlyRevenueXof) * 100)
          : null;
      const freeSeats = entry.totalCapacity > 0 ? Math.max(0, entry.totalCapacity - entry.activeCount) : 0;

      const costSource: ServicePerformanceRow['costSource'] = entry.perSubscriberCosted
        ? 'per_subscriber'
        : entry.accountCostedCount > 0 && entry.serviceDefaultCostedCount > 0
          ? 'mixed'
          : entry.accountCostedCount > 0
            ? 'accounts'
            : entry.serviceDefaultCostedCount > 0
              ? 'service_default'
              : 'none';

      let alertKind: ServiceAlertKind = 'ok';
      let alertLabel = 'Rentable';
      if (monthlyProfitXof !== null && monthlyProfitXof < 0) {
        alertKind = 'deficit';
        alertLabel = freeSeats > 0 ? `Déficitaire · ${freeSeats} libre${freeSeats > 1 ? 's' : ''}` : 'Déficitaire';
      } else if (entry.activeCount === 0 && entry.totalAccounts === 0) {
        alertKind = 'idle';
        alertLabel = 'Inactif';
      } else if (!hasCost && (entry.activeCount > 0 || entry.totalAccounts > 0)) {
        alertKind = 'cost_missing';
        alertLabel = freeSeats > 0 ? `Coût à saisir · ${freeSeats} libre${freeSeats > 1 ? 's' : ''}` : 'Coût à saisir';
      } else if (freeSeats > 0) {
        alertKind = 'free_seats';
        alertLabel = `${freeSeats} place${freeSeats > 1 ? 's' : ''} libre${freeSeats > 1 ? 's' : ''}`;
      }

      return {
        service: entry.service,
        activeCount: entry.activeCount,
        annualActiveCount: entry.annualActiveCount,
        dueSoonCount: entry.dueSoonCount,
        expiredCount: entry.expiredCount,
        totalCapacity: entry.totalCapacity,
        freeSeats,
        monthlyRevenueXof: entry.monthlyRevenueXof,
        yearSalesXof: entry.yearSalesXof,
        monthlyCostXof: entry.monthlyCostXof,
        costedAccounts: entry.costedAccounts,
        totalAccounts: entry.totalAccounts,
        costSource,
        billingMode: entry.billingMode,
        unitSupplierCostXof: entry.unitSupplierCostXof,
        monthlyProfitXof,
        marginPercent,
        alertKind,
        alertLabel,
      };
    })
    .sort(
      (a, b) =>
        b.activeCount - a.activeCount ||
        b.monthlyRevenueXof - a.monthlyRevenueXof ||
        b.yearSalesXof - a.yearSalesXof ||
        a.service.localeCompare(b.service, 'fr')
    );

  const totalsBase = rows.reduce(
    (acc, r) => ({
      activeCount: acc.activeCount + r.activeCount,
      dueSoonCount: acc.dueSoonCount + r.dueSoonCount,
      expiredCount: acc.expiredCount + r.expiredCount,
      totalCapacity: acc.totalCapacity + r.totalCapacity,
      freeSeats: acc.freeSeats + r.freeSeats,
      monthlyRevenueXof: acc.monthlyRevenueXof + r.monthlyRevenueXof,
      yearSalesXof: acc.yearSalesXof + r.yearSalesXof,
      monthlyCostXof: acc.monthlyCostXof + r.monthlyCostXof,
      costedAccounts: acc.costedAccounts + r.costedAccounts,
      totalAccounts: acc.totalAccounts + r.totalAccounts,
    }),
    {
      activeCount: 0,
      dueSoonCount: 0,
      expiredCount: 0,
      totalCapacity: 0,
      freeSeats: 0,
      monthlyRevenueXof: 0,
      yearSalesXof: 0,
      monthlyCostXof: 0,
      costedAccounts: 0,
      totalAccounts: 0,
    }
  );

  const totalProfit =
    totalsBase.costedAccounts > 0
      ? totalsBase.monthlyRevenueXof - totalsBase.monthlyCostXof
      : null;
  const totalMarginPct =
    totalProfit !== null && totalsBase.monthlyRevenueXof > 0
      ? Math.round((totalProfit / totalsBase.monthlyRevenueXof) * 100)
      : null;

  return {
    rows,
    deficitServiceCount: rows.filter((r) => r.alertKind === 'deficit').length,
    totalFreeSeats: totalsBase.freeSeats,
    totals: {
      ...totalsBase,
      monthlyProfitXof: totalProfit,
      marginPercent: totalMarginPct,
    },
  };
}

export interface TopCustomerRow {
  customerKey: string;
  name: string;
  phone: string;
  activeCount: number;
  totalCount: number;
  services: string[];
  totalValueXof: number;
  latestStart: string | null;
}

export function computeTopCustomers(
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = [],
  maxCount = 6
): TopCustomerRow[] {
  const byCustomer = new Map<
    string,
    {
      customerKey: string;
      name: string;
      phone: string;
      activeCount: number;
      totalCount: number;
      serviceSet: Set<string>;
      totalValueXof: number;
      latestStart: string | null;
    }
  >();

  const productNameById = buildProductNameMap(cataloguePrices);
  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    const customerKey = sub.customer_id || sub.customer_name?.trim() || sub.id;
    const name = sub.customer_name?.trim() || 'Client';
    const phone = sub.phone?.trim() || '';
    const service = resolveSubscriptionOfferName(sub, productNameById);
    const price = subscriptionRowPrice(sub, cataloguePrices) ?? 0;

    let entry = byCustomer.get(customerKey);
    if (!entry) {
      entry = {
        customerKey,
        name,
        phone,
        activeCount: 0,
        totalCount: 0,
        serviceSet: new Set<string>(),
        totalValueXof: 0,
        latestStart: null,
      };
      byCustomer.set(customerKey, entry);
    }

    if (entry.name === 'Client' && name !== 'Client') entry.name = name;
    if (!entry.phone && phone) entry.phone = phone;
    entry.totalCount += 1;
    if (sub.status === 'active' || sub.status === 'due_soon') {
      entry.activeCount += 1;
    }
    if (service) entry.serviceSet.add(service);
    entry.totalValueXof += price;
    if (sub.starts_on && (!entry.latestStart || sub.starts_on > entry.latestStart)) {
      entry.latestStart = sub.starts_on;
    }
  }

  return Array.from(byCustomer.values())
    .map((entry) => ({
      customerKey: entry.customerKey,
      name: entry.name,
      phone: entry.phone,
      activeCount: entry.activeCount,
      totalCount: entry.totalCount,
      services: Array.from(entry.serviceSet).sort((a, b) => a.localeCompare(b, 'fr')),
      totalValueXof: entry.totalValueXof,
      latestStart: entry.latestStart,
    }))
    .sort(
      (a, b) =>
        b.totalValueXof - a.totalValueXof ||
        b.activeCount - a.activeCount ||
        b.totalCount - a.totalCount ||
        a.name.localeCompare(b.name, 'fr')
    )
    .slice(0, maxCount);
}

export interface PeriodClientRow {
  subscriptionId: string;
  customerKey: string;
  name: string;
  phone: string;
  service: string;
  formula: string;
  status: string;
  startsOn: string | null;
  endsOn: string | null;
  amountXof: number | null;
  saleXof?: number | null;
}

export type PeriodClientMatchMode = 'covered' | 'started';

export function listPeriodClients(
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[],
  fromMonthId: string,
  toMonthId: string,
  mode: PeriodClientMatchMode = 'covered'
): PeriodClientRow[] {
  const startMonth = fromMonthId <= toMonthId ? fromMonthId : toMonthId;
  const endMonth = fromMonthId <= toMonthId ? toMonthId : fromMonthId;
  const rangeStart = `${startMonth}-01`;
  const rangeEnd = nextMonthIso(endMonth);

  const rows: PeriodClientRow[] = [];

  const productNameById = buildProductNameMap(cataloguePrices);
  for (const sub of subscriptions) {
    if (sub.status === 'cancelled' || sub.status === 'draft') continue;
    const startsOn = sub.starts_on ?? null;
    const endsOn = sub.ends_on ?? sub.latest_ends_on ?? null;
    if (!startsOn) continue;

    const startedInRange = startsOn >= rangeStart && startsOn < rangeEnd;
    const coveredInRange =
      startedInRange || (Boolean(endsOn) && startsOn < rangeEnd && endsOn! > rangeStart);

    const matched = mode === 'started' ? startedInRange : coveredInRange;
    if (!matched) continue;

    const service = resolveSubscriptionOfferName(sub, productNameById);
    const formula = formatSubscriptionDisplayFormula(sub, productNameById);
    const amountXof = subscriptionRowPrice(sub, cataloguePrices);
    rows.push({
      subscriptionId: sub.id,
      customerKey: sub.customer_id || sub.customer_name?.trim() || sub.id,
      name: sub.customer_name?.trim() || 'Client',
      phone: sub.phone?.trim() || '',
      service,
      formula,
      status: sub.status,
      startsOn,
      endsOn,
      amountXof,
      saleXof: startedInRange ? (amountXof ?? 0) : 0,
    });
  }

  return rows.sort(
    (a, b) =>
      (b.startsOn ?? '').localeCompare(a.startsOn ?? '') ||
      a.name.localeCompare(b.name, 'fr') ||
      a.service.localeCompare(b.service, 'fr')
  );
}

const CLIENT_STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Échéance proche',
  expired: 'Expiré',
  pending_activation: 'À activer',
  planned: 'Planifié',
  suspended: 'Suspendu',
  archived: 'Archivé',
};

function escapeClientCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[;"\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildPeriodClientsCsv(
  rows: readonly PeriodClientRow[],
  periodLabel: string
): string {
  const header = [
    'Période',
    'Client',
    'Téléphone',
    'Service',
    'Formule',
    'Statut',
    'Début',
    'Fin',
    'Montant catalogue (FCFA)',
    'Vente sur la période (FCFA)',
  ].join(';');

  const lines = rows.map((r) =>
    [
      periodLabel,
      r.name,
      r.phone,
      r.service,
      r.formula,
      CLIENT_STATUS_LABELS[r.status] ?? r.status,
      r.startsOn ?? '',
      r.endsOn ?? '',
      r.amountXof ?? '',
      r.saleXof ?? 0,
    ]
      .map(escapeClientCsvCell)
      .join(';')
  );

  return '\uFEFF' + [header, ...lines].join('\r\n');
}

export function formatCompactFcfa(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 10_000) {
    return `${sign}${Math.round(abs / 1_000).toLocaleString('fr-FR')} k`;
  }
  return `${sign}${Math.round(abs).toLocaleString('fr-FR')}`;
}

export function resolveNetMarginChartValue(
  point: {
    normalizedCoveredValue: number;
    annualSales?: number;
    netMargin: number | null;
    hasSupplierCost: boolean;
  },
  hasCosts: boolean
): { value: number; hasValue: boolean; totalRevenue: number } {
  const totalRevenue = point.normalizedCoveredValue + (point.annualSales ?? 0);
  if (hasCosts) {
    return {
      value: point.netMargin ?? 0,
      hasValue: point.netMargin !== null,
      totalRevenue,
    };
  }
  return {
    value: totalRevenue,
    hasValue: totalRevenue > 0,
    totalRevenue,
  };
}


