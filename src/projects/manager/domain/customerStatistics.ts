export type CustomerStatsMonth = {
  month: string;
  customers: number;
  new_customers: number;
  renewed: number;
  covered: number;
};

export type CustomerStatsSnapshot = {
  today: string;
  year: number;
  months: CustomerStatsMonth[];
};

export type CustomerMetricKey = 'customers' | 'new_customers' | 'renewed' | 'covered';

export interface MetricDelta {
  current: number;
  previous: number | null;
  diff: number | null;
  percent: number | null;
}

export interface SelectedMonthAnalysis {
  month: CustomerStatsMonth;
  previous: CustomerStatsMonth | null;
  deltas: Record<CustomerMetricKey, MetricDelta>;
  renewalRate: number | null;
  newShareRate: number | null;
}

export interface AnnualSummary {
  monthCount: number;
  totalCustomerMonths: number;
  totalNewCustomers: number;
  totalRenewed: number;
  avgCustomersPerMonth: number;
  avgCoveredPerMonth: number;
  avgRenewalRate: number | null;
  bestMonth: CustomerStatsMonth | null;
  lowestMonth: CustomerStatsMonth | null;
}

export interface QuarterSummary {
  quarter: 1 | 2 | 3 | 4;
  label: string;
  rangeLabel: string;
  monthCount: number;
  totalCustomerMonths: number;
  totalNewCustomers: number;
  totalRenewed: number;
  avgCustomers: number;
  avgCovered: number;
  renewalRate: number | null;
}

export interface MonthlyRatePoint {
  month: string;
  customers: number;
  new_customers: number;
  renewed: number;
  covered: number;
  renewalRate: number | null;
  newShareRate: number | null;
}

export interface DonutBreakdown {
  total: number;
  renewed: number;
  newCustomers: number;
  other: number;
  renewalPercent: number;
  newPercent: number;
  otherPercent: number;
  circumference: number;
  renewedLength: number;
  newLength: number;
  otherLength: number;
}

export interface YearComparison {
  previousYear: number;
  sameMonthPrevious: CustomerStatsMonth | null;
  sameMonthPercent: number | null;
  ytdCurrentCustomers: number;
  ytdPreviousCustomers: number;
  ytdPercent: number | null;
  ytdCurrentNew: number;
  ytdPreviousNew: number;
  ytdCurrentRenewed: number;
  ytdPreviousRenewed: number;
}

export function parseCustomerStatisticsSnapshot(
  data: unknown,
  year: number
): CustomerStatsSnapshot | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const s = data as CustomerStatsSnapshot;
  const ok =
    s.year === year &&
    typeof s.today === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s.today) &&
    Array.isArray(s.months) &&
    s.months.length >= 2 &&
    s.months.length <= 13 &&
    s.months.every(
      (m) =>
        m &&
        typeof m.month === 'string' &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) &&
        [m.customers, m.new_customers, m.renewed, m.covered].every(
          (n) => Number.isSafeInteger(n) && n >= 0
        )
    ) &&
    new Set(s.months.map((m) => m.month)).size === s.months.length;
  return ok ? s : null;
}

export function computeMetricDelta(
  current: number,
  previous: number | null | undefined
): MetricDelta {
  if (previous === null || previous === undefined) {
    return { current, previous: null, diff: null, percent: null };
  }
  const diff = current - previous;
  const percent = previous > 0 ? (diff / previous) * 100 : null;
  return { current, previous, diff, percent };
}

export function computeMonthMetrics(
  allSnapshotMonths: readonly CustomerStatsMonth[],
  selectedId: string
): SelectedMonthAnalysis | null {
  const index = allSnapshotMonths.findIndex((m) => m.month === selectedId);
  if (index === -1) return null;
  const month = allSnapshotMonths[index];
  const previous = index > 0 ? allSnapshotMonths[index - 1] : null;

  const deltas: Record<CustomerMetricKey, MetricDelta> = {
    customers: computeMetricDelta(month.customers, previous?.customers),
    new_customers: computeMetricDelta(month.new_customers, previous?.new_customers),
    renewed: computeMetricDelta(month.renewed, previous?.renewed),
    covered: computeMetricDelta(month.covered, previous?.covered),
  };

  const renewalRate = month.customers > 0 ? (month.renewed / month.customers) * 100 : null;
  const newShareRate = month.customers > 0 ? (month.new_customers / month.customers) * 100 : null;

  return {
    month,
    previous,
    deltas,
    renewalRate,
    newShareRate,
  };
}

export function computeAnnualSummary(months: readonly CustomerStatsMonth[]): AnnualSummary {
  if (!months.length) {
    return {
      monthCount: 0,
      totalCustomerMonths: 0,
      totalNewCustomers: 0,
      totalRenewed: 0,
      avgCustomersPerMonth: 0,
      avgCoveredPerMonth: 0,
      avgRenewalRate: null,
      bestMonth: null,
      lowestMonth: null,
    };
  }

  let totalCustomerMonths = 0;
  let totalNewCustomers = 0;
  let totalRenewed = 0;
  let totalCovered = 0;
  let bestMonth = months[0];
  let lowestMonth = months[0];

  for (const m of months) {
    totalCustomerMonths += m.customers;
    totalNewCustomers += m.new_customers;
    totalRenewed += m.renewed;
    totalCovered += m.covered;
    if (m.customers > bestMonth.customers) bestMonth = m;
    if (m.customers < lowestMonth.customers) lowestMonth = m;
  }

  return {
    monthCount: months.length,
    totalCustomerMonths,
    totalNewCustomers,
    totalRenewed,
    avgCustomersPerMonth: totalCustomerMonths / months.length,
    avgCoveredPerMonth: totalCovered / months.length,
    avgRenewalRate:
      totalCustomerMonths > 0 ? (totalRenewed / totalCustomerMonths) * 100 : null,
    bestMonth,
    lowestMonth,
  };
}

const QUARTER_RANGES: Record<1 | 2 | 3 | 4, string> = {
  1: 'Jan – Mar',
  2: 'Avr – Juin',
  3: 'Juil – Sep',
  4: 'Oct – Déc',
};

export function computeQuarterlyBreakdown(
  months: readonly CustomerStatsMonth[]
): QuarterSummary[] {
  const buckets = new Map<1 | 2 | 3 | 4, CustomerStatsMonth[]>();
  for (const m of months) {
    const monthNum = Number(m.month.slice(5, 7));
    const q = (Math.floor((monthNum - 1) / 3) + 1) as 1 | 2 | 3 | 4;
    const list = buckets.get(q);
    if (list) list.push(m);
    else buckets.set(q, [m]);
  }

  const quarters: QuarterSummary[] = [];
  for (const q of [1, 2, 3, 4] as const) {
    const list = buckets.get(q);
    if (!list || list.length === 0) continue;
    const totalCustomerMonths = list.reduce((s, x) => s + x.customers, 0);
    const totalNewCustomers = list.reduce((s, x) => s + x.new_customers, 0);
    const totalRenewed = list.reduce((s, x) => s + x.renewed, 0);
    const totalCovered = list.reduce((s, x) => s + x.covered, 0);
    quarters.push({
      quarter: q,
      label: `T${q}`,
      rangeLabel: QUARTER_RANGES[q],
      monthCount: list.length,
      totalCustomerMonths,
      totalNewCustomers,
      totalRenewed,
      avgCustomers: totalCustomerMonths / list.length,
      avgCovered: totalCovered / list.length,
      renewalRate:
        totalCustomerMonths > 0 ? (totalRenewed / totalCustomerMonths) * 100 : null,
    });
  }
  return quarters;
}

export function compareYears(
  yearMonths: readonly CustomerStatsMonth[],
  previousYearMonths: readonly CustomerStatsMonth[],
  selectedMonthNumber: number,
  previousYear: number
): YearComparison | null {
  if (!previousYearMonths.length || !yearMonths.length) return null;
  const prevByNum = new Map(
    previousYearMonths.map((m) => [Number(m.month.slice(5, 7)), m])
  );
  const currByNum = new Map(yearMonths.map((m) => [Number(m.month.slice(5, 7)), m]));

  const sameCurr = currByNum.get(selectedMonthNumber) ?? null;
  const samePrev = prevByNum.get(selectedMonthNumber) ?? null;
  const sameMonthPercent =
    sameCurr && samePrev && samePrev.customers > 0
      ? ((sameCurr.customers - samePrev.customers) / samePrev.customers) * 100
      : null;

  const comparableMonthNums = yearMonths.map((m) => Number(m.month.slice(5, 7)));
  let ytdCurrentCustomers = 0;
  let ytdPreviousCustomers = 0;
  let ytdCurrentNew = 0;
  let ytdPreviousNew = 0;
  let ytdCurrentRenewed = 0;
  let ytdPreviousRenewed = 0;

  for (const num of comparableMonthNums) {
    const c = currByNum.get(num);
    const p = prevByNum.get(num);
    if (c) {
      ytdCurrentCustomers += c.customers;
      ytdCurrentNew += c.new_customers;
      ytdCurrentRenewed += c.renewed;
    }
    if (p) {
      ytdPreviousCustomers += p.customers;
      ytdPreviousNew += p.new_customers;
      ytdPreviousRenewed += p.renewed;
    }
  }

  const ytdPercent =
    ytdPreviousCustomers > 0
      ? ((ytdCurrentCustomers - ytdPreviousCustomers) / ytdPreviousCustomers) * 100
      : null;

  return {
    previousYear,
    sameMonthPrevious: samePrev,
    sameMonthPercent,
    ytdCurrentCustomers,
    ytdPreviousCustomers,
    ytdPercent,
    ytdCurrentNew,
    ytdPreviousNew,
    ytdCurrentRenewed,
    ytdPreviousRenewed,
  };
}

function escapeCsvCell(value: string | number): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const cleaned = String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  const neutralized = /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/u.test(cleaned)
    ? `'${cleaned}`
    : cleaned;
  return /[;"\r\n]/.test(neutralized)
    ? `"${neutralized.replace(/"/g, '""')}"`
    : neutralized;
}

export interface CsvPricingColumns {
  startedValue: number;
  coveredValue: number;
  startedCount: number;
  avgTicket: number | null;
  annualSales?: number;
  normalizedCoveredValue?: number;
  supplierCost?: number;
  netMargin?: number | null;
  hasSupplierCost?: boolean;
}

export function buildStatisticsCsv(
  year: number,
  months: readonly CustomerStatsMonth[],
  pricingByMonth?: ReadonlyMap<string, CsvPricingColumns>
): string {
  const includePricing = Boolean(pricingByMonth && pricingByMonth.size > 0);
  const includeRevenue = includePricing &&
    Array.from(pricingByMonth!.values()).some((p) => p.normalizedCoveredValue !== undefined || p.hasSupplierCost);
  const includeMargin =
    includePricing &&
    Array.from(pricingByMonth!.values()).some((p) => Boolean(p.hasSupplierCost));

  const header = [
    'Mois',
    'Clients du mois',
    'Nouveaux clients',
    'Renouvellements',
    'Taux de renouvellement (%)',
    'Clients couverts (estim.)',
    ...(includePricing
      ? [
          'Valeur démarrée (FCFA)',
          'Valeur active du mois (FCFA)',
          'Panier moyen (FCFA)',
          'Abonnements tarifés',
        ]
      : []),
    ...(includeRevenue ? ['Dont ventes annuelles (FCFA)', 'Revenu mensuel récurrent (FCFA)'] : []),
    ...(includeMargin
      ? [
          'Coût fournisseurs / mois (FCFA)',
          'Marge nette estimée (FCFA)',
        ]
      : []),
  ];

  const lines = [header.map(escapeCsvCell).join(';')];
  let totalStartedValue = 0;
  let totalCoveredValue = 0;
  let totalStartedCount = 0;
  let totalAnnualSales = 0;
  let totalNormalizedRevenue = 0;
  let totalSupplierCost = 0;
  let totalNetMargin = 0;

  for (const m of months) {
    const renewalRate =
      m.customers > 0 ? ((m.renewed / m.customers) * 100).toFixed(1).replace('.', ',') : '';
    const p = includePricing ? pricingByMonth?.get(m.month) : undefined;
    if (p) {
      totalStartedValue += p.startedValue;
      totalCoveredValue += p.coveredValue;
      totalStartedCount += p.startedCount;
      totalAnnualSales += p.annualSales ?? 0;
      totalNormalizedRevenue += p.normalizedCoveredValue ?? 0;
      if (includeMargin) {
        totalSupplierCost += p.supplierCost ?? 0;
        totalNetMargin += p.netMargin ?? 0;
      }
    }
    const row: (string | number)[] = [
      m.month,
      m.customers,
      m.new_customers,
      m.renewed,
      renewalRate,
      m.covered,
      ...(includePricing
        ? [
            p ? Math.round(p.startedValue) : 0,
            p ? Math.round(p.coveredValue) : 0,
            p && p.avgTicket !== null ? Math.round(p.avgTicket) : '',
            p ? p.startedCount : 0,
          ]
        : []),
      ...(includeRevenue
        ? [Math.round(p?.annualSales ?? 0), Math.round(p?.normalizedCoveredValue ?? 0)]
        : []),
      ...(includeMargin
        ? [
            p ? Math.round(p.supplierCost ?? 0) : 0,
            p && p.netMargin !== null && p.netMargin !== undefined ? Math.round(p.netMargin) : '',
          ]
        : []),
    ];
    lines.push(row.map(escapeCsvCell).join(';'));
  }

  const summary = computeAnnualSummary(months);
  const avgMonthlyCovered = months.length > 0 ? Math.round(totalCoveredValue / months.length) : 0;
  const avgAnnualTicket =
    includePricing && totalStartedCount > 0
      ? Math.round(totalStartedValue / totalStartedCount)
      : '';

  lines.push(
    [
      `Total / Moy. ${year}`,
      summary.totalCustomerMonths,
      summary.totalNewCustomers,
      summary.totalRenewed,
      summary.avgRenewalRate !== null
        ? summary.avgRenewalRate.toFixed(1).replace('.', ',')
        : '',
      Math.round(summary.avgCoveredPerMonth),
      ...(includePricing
        ? [
            Math.round(totalStartedValue),
            avgMonthlyCovered,
            avgAnnualTicket,
            totalStartedCount,
          ]
        : []),
      ...(includeRevenue ? [Math.round(totalAnnualSales), Math.round(totalNormalizedRevenue)] : []),
      ...(includeMargin
        ? [
            Math.round(totalSupplierCost),
            Math.round(totalNetMargin),
          ]
        : []),
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function computeNiceAxisTicks(maxValue: number, steps = 4): number[] {
  const safeSteps = Math.max(2, Math.floor(steps));
  const safeMax = Math.max(0, maxValue);
  if (safeMax === 0) {
    return Array.from({ length: safeSteps + 1 }, (_, i) => i);
  }
  const rawStep = safeMax / safeSteps;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  const niceNorm =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const niceStep = Math.max(1, Math.ceil(niceNorm * magnitude));
  return Array.from({ length: safeSteps + 1 }, (_, i) => i * niceStep);
}

export function computeMonthlyRatesSeries(
  months: readonly CustomerStatsMonth[]
): MonthlyRatePoint[] {
  return months.map((m) => ({
    month: m.month,
    customers: m.customers,
    new_customers: m.new_customers,
    renewed: m.renewed,
    covered: m.covered,
    renewalRate: m.customers > 0 ? (m.renewed / m.customers) * 100 : null,
    newShareRate: m.customers > 0 ? (m.new_customers / m.customers) * 100 : null,
  }));
}

export function computeDonutBreakdown(
  month: Pick<CustomerStatsMonth, 'customers' | 'new_customers' | 'renewed'>,
  radius = 44
): DonutBreakdown {
  const circumference = 2 * Math.PI * radius;
  const total = Math.max(0, month.customers);
  if (total === 0) {
    return {
      total: 0,
      renewed: 0,
      newCustomers: 0,
      other: 0,
      renewalPercent: 0,
      newPercent: 0,
      otherPercent: 0,
      circumference,
      renewedLength: 0,
      newLength: 0,
      otherLength: 0,
    };
  }

  const renewed = Math.min(total, Math.max(0, month.renewed));
  const remainingAfterRenewed = Math.max(0, total - renewed);
  const newCustomers = Math.min(remainingAfterRenewed, Math.max(0, month.new_customers));
  const other = Math.max(0, total - renewed - newCustomers);

  const renewalPercent = (renewed / total) * 100;
  const newPercent = (newCustomers / total) * 100;
  const otherPercent = (other / total) * 100;

  return {
    total,
    renewed,
    newCustomers,
    other,
    renewalPercent,
    newPercent,
    otherPercent,
    circumference,
    renewedLength: (renewed / total) * circumference,
    newLength: (newCustomers / total) * circumference,
    otherLength: (other / total) * circumference,
  };
}
