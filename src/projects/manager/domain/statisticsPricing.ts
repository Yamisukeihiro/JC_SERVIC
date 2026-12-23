import {
  computeMetricDelta,
  type CustomerStatsMonth,
  type MetricDelta,
} from './customerStatistics.ts';

export interface CataloguePriceRef {
  productId: string;
  productName: string;
  duration: string;
  months: number | null;
  unitPrice: number;
}

export interface PricedSubscriptionRow {
  id: string;
  status: string;
  historical_label: string;
  product_id?: string | null;
  displayed_formula_label?: string | null;
  formula_label?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  latest_ends_on?: string | null;
  latest_catalogue_price?: number | null;
  catalogue_price?: number | null;
}

export interface MonthlyPricingPoint {
  month: string;
  startedValue: number;
  coveredValue: number;
  startedCount: number;
  coveredCount: number;
  avgTicket: number | null;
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

export interface AnnualPricingSummary {
  totalStartedValue: number;
  avgMonthlyStartedValue: number;
  avgMonthlyCoveredValue: number;
  avgTicket: number | null;
  bestValueMonth: MonthlyPricingPoint | null;
  hasPricingData: boolean;
}

export interface SelectedMonthPricingAnalysis {
  month: MonthlyPricingPoint;
  previous: MonthlyPricingPoint | null;
  startedDelta: MetricDelta;
  coveredDelta: MetricDelta;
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

function inferMonthsFromLabel(label: string): number | null {
  const norm = normalizeMatchText(label);
  if (/\b2\s*ans?\b/.test(norm)) return 24;
  if (/\b(1\s*an|12\s*mois|365\s*jours)\b/.test(norm)) return 12;
  if (/\b6\s*mois\b/.test(norm)) return 6;
  if (/\b3\s*mois\b/.test(norm)) return 3;
  if (/\b1\s*mois\b/.test(norm)) return 1;
  return null;
}

export function subscriptionRowPrice(
  row: Pick<
    PricedSubscriptionRow,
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
  const direct = row.catalogue_price ?? row.latest_catalogue_price;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return Math.round(direct);
  }

  if (cataloguePrices.length === 0) return null;

  const fullLabel = row.displayed_formula_label || row.formula_label || row.historical_label || '';
  const targetMonths =
    inferMonthsFromLabel(fullLabel) ??
    inferMonthsFromRange(row.starts_on, row.ends_on ?? row.latest_ends_on);

  let candidates: CataloguePriceRef[] = [];

  if (row.product_id) {
    candidates = cataloguePrices.filter((p) => p.productId === row.product_id && p.unitPrice > 0);
  }

  if (candidates.length === 0) {
    const familyNorm = normalizeMatchText(extractServiceFamily(fullLabel));
    const fullNorm = normalizeMatchText(fullLabel);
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
  }

  // Fallback to shortest active duration (usually 1 mois or 1 an)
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

export function buildMonthlyPricingSeries(
  yearMonths: readonly CustomerStatsMonth[],
  subscriptions: readonly PricedSubscriptionRow[],
  cataloguePrices: readonly CataloguePriceRef[] = []
): MonthlyPricingPoint[] {
  const activeOrHistorical = subscriptions
    .filter((sub) => sub.status !== 'cancelled' && sub.status !== 'draft')
    .map((sub) => ({
      sub,
      price: subscriptionRowPrice(sub, cataloguePrices),
      startsOn: sub.starts_on ?? null,
      endsOn: sub.ends_on ?? sub.latest_ends_on ?? null,
    }))
    .filter((item): item is { sub: PricedSubscriptionRow; price: number; startsOn: string | null; endsOn: string | null } => item.price !== null);

  return yearMonths.map((m) => {
    const monthStart = `${m.month}-01`;
    const monthEnd = nextMonthIso(m.month);

    let startedValue = 0;
    let startedCount = 0;
    let coveredValue = 0;
    let coveredCount = 0;

    for (const item of activeOrHistorical) {
      if (item.startsOn && item.startsOn.startsWith(m.month)) {
        startedValue += item.price;
        startedCount += 1;
      }

      if (
        item.startsOn &&
        item.endsOn &&
        item.startsOn < monthEnd &&
        item.endsOn > monthStart
      ) {
        coveredValue += item.price;
        coveredCount += 1;
      }
    }

    let avgTicket: number | null = null;
    if (startedCount > 0) {
      avgTicket = startedValue / startedCount;
    } else if (coveredCount > 0) {
      avgTicket = coveredValue / coveredCount;
    }

    return {
      month: m.month,
      startedValue,
      coveredValue,
      startedCount,
      coveredCount,
      avgTicket,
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
  };
}

export function computeAnnualPricingSummary(
  series: readonly MonthlyPricingPoint[]
): AnnualPricingSummary {
  if (!series.length) {
    return {
      totalStartedValue: 0,
      avgMonthlyStartedValue: 0,
      avgMonthlyCoveredValue: 0,
      avgTicket: null,
      bestValueMonth: null,
      hasPricingData: false,
    };
  }

  let totalStartedValue = 0;
  let totalCoveredValue = 0;
  let totalStartedCount = 0;
  let totalCoveredCount = 0;
  let bestValueMonth = series[0];

  const metricForBest = (p: MonthlyPricingPoint) =>
    p.startedValue > 0 ? p.startedValue : p.coveredValue;

  for (const p of series) {
    totalStartedValue += p.startedValue;
    totalCoveredValue += p.coveredValue;
    totalStartedCount += p.startedCount;
    totalCoveredCount += p.coveredCount;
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

  return {
    totalStartedValue,
    avgMonthlyStartedValue: totalStartedValue / series.length,
    avgMonthlyCoveredValue: totalCoveredValue / series.length,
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

      const label = sub.displayed_formula_label || sub.formula_label || sub.historical_label;
      const family = extractServiceFamily(label);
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
