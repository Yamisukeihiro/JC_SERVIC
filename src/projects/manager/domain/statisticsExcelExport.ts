import type {
  AnnualSummary,
  CustomerStatsMonth,
  SelectedMonthAnalysis,
  YearComparison,
} from './customerStatistics.ts';
import type {
  AnnualPricingSummary,
  MonthlyPricingPoint,
  PeriodClientRow,
  SelectedMonthPricingAnalysis,
  ServicePerformanceRow,
  ServicePerformanceSummary,
  SupplierCostSummary,
  TopCustomerRow,
} from './statisticsPricing.ts';
import {
  columnIndexToLetters,
  type ExcelCellInput,
  type ExcelCellTone,
  type ExcelRowSpec,
  type ExcelSheetSpec,
} from './excelWorkbook.ts';
import type { ServiceCostBillingMode } from '../../subscriptions/domain/serviceSupplierCosts.ts';

const STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Sous 7 j',
  expired: 'Expiré',
  pending_activation: 'À activer',
  planned: 'Planifié',
  suspended: 'Suspendu',
  archived: 'Archivé',
};

const BILLING_MODE_LABELS: Record<ServiceCostBillingMode, string> = {
  per_account: 'Par compte / mois',
  per_subscriber: 'Par abonné / mois',
  per_subscriber_annual: 'Par abonné / an',
};

function statusTone(status: string): ExcelCellTone | undefined {
  if (status === 'active') return 'ok';
  if (status === 'expired' || status === 'suspended') return 'danger';
  if (status === 'due_soon' || status === 'pending_activation') return 'warn';
  return undefined;
}

function amountTone(value: number | null | undefined): ExcelCellTone | undefined {
  if (value === null || value === undefined || !Number.isFinite(value)) return undefined;
  if (value > 0) return 'ok';
  if (value < 0) return 'danger';
  return undefined;
}

function serviceAlertTone(kind: ServicePerformanceRow['alertKind']): ExcelCellTone | undefined {
  if (kind === 'ok') return 'ok';
  if (kind === 'deficit') return 'danger';
  if (kind === 'free_seats' || kind === 'cost_missing') return 'warn';
  return undefined;
}

function costModeLabel(row: ServicePerformanceRow): string {
  if (row.costSource === 'none') return 'Non configuré';
  if (row.billingMode) return BILLING_MODE_LABELS[row.billingMode];
  if (row.costSource === 'accounts') return 'Par compte / mois';
  if (row.costSource === 'per_subscriber') return 'Par abonné / mois';
  if (row.costSource === 'mixed') return 'Mixte (comptes + service)';
  return 'Forfait service / mois';
}

function formatMonthLabel(monthId: string): string {
  try {
    const label = new Intl.DateTimeFormat('fr-FR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(monthId + '-01T00:00:00Z'));
    return label.charAt(0).toUpperCase() + label.slice(1);
  } catch {
    return monthId;
  }
}

export interface SupplierCostExcelRow {
  service: string;
  billingMode: ServiceCostBillingMode;
  unitCostXof: number | null;
  liveAccountCount: number;
  excludedAccountCount: number;
  activeSubscribers: number;
  monthlyAppliedCostXof: number | null;
  configured: boolean;
}

export interface StatisticsExcelExportInput {
  year: number;
  selectedId: string;
  selectedMonthLabel: string;
  serviceFilter: string | null;
  excludedMailCount: number;
  analysis: SelectedMonthAnalysis | null;
  annual: AnnualSummary;
  yoy: YearComparison | null;
  months: readonly CustomerStatsMonth[];
  pricingReady: boolean;
  pricingByMonth: ReadonlyMap<string, MonthlyPricingPoint>;
  selectedPricing: SelectedMonthPricingAnalysis | null;
  annualPricing: AnnualPricingSummary;
  supplierCostSummary: SupplierCostSummary;
  serviceTable: ServicePerformanceSummary;
  topCustomers: readonly TopCustomerRow[];
  supplierCostRows?: readonly SupplierCostExcelRow[];
  exportedAtIso?: string;
}

function sumRangeFormula(colIdx: number, startRow: number, endRow: number): string | undefined {
  if (endRow < startRow) return undefined;
  const col = columnIndexToLetters(colIdx);
  return `SUM(${col}${startRow}:${col}${endRow})`;
}

export function buildStatisticsExcelSheets(
  input: StatisticsExcelExportInput
): ExcelSheetSpec[] {
  const scopeLabel = input.serviceFilter ? input.serviceFilter : 'Tous les services';
  const capitalizedMonth =
    input.selectedMonthLabel.charAt(0).toUpperCase() + input.selectedMonthLabel.slice(1);
  const exportDateIso = (input.exportedAtIso ?? new Date().toISOString()).slice(0, 10);

  // Pre-compute annual totals across months for Synthèse
  let annualTotalAnnualSales = 0;
  let annualTotalSupplierCost = 0;
  let annualTotalNetMargin = 0;
  let annualHasCosts = false;
  let annualTotalRevenueForMargin = 0;

  for (const m of input.months) {
    const p = input.pricingByMonth.get(m.month);
    if (!p) continue;
    annualTotalAnnualSales += Math.round(p.annualSales ?? 0);
    if (p.hasSupplierCost) {
      annualHasCosts = true;
      annualTotalSupplierCost += Math.round(p.supplierCost);
      if (p.netMargin !== null) {
        annualTotalNetMargin += Math.round(p.netMargin);
        annualTotalRevenueForMargin += Math.round(p.normalizedCoveredValue + (p.annualSales ?? 0));
      }
    }
  }
  const annualMarginPct =
    annualHasCosts && annualTotalRevenueForMargin > 0
      ? Number(((annualTotalNetMargin / annualTotalRevenueForMargin) * 100).toFixed(1))
      : null;

  // 1. Onglet Synthèse (Mois sélectionné + Bilan annuel enrichi)
  const summaryRows: ExcelRowSpec[] = [
    {
      kind: 'title',
      cells: [`Indicateurs clés · ${capitalizedMonth} ${input.year} (${scopeLabel})`],
    },
    { kind: 'header', cells: ['Indicateur', 'Valeur', 'Détail'] },
    {
      kind: 'data',
      cells: ['Date d’export', { value: exportDateIso, format: 'date' }, `Périmètre : ${scopeLabel}`],
    },
  ];

  if (input.analysis) {
    const sp = input.pricingReady ? input.selectedPricing : null;
    const monthAnnualSales = Math.round(sp?.month.annualSales ?? 0);
    const monthMargin =
      sp && sp.month.hasSupplierCost && sp.month.netMargin !== null
        ? Math.round(sp.month.netMargin)
        : null;

    summaryRows.push(
      {
        kind: 'data',
        cells: [
          'Ventes du mois',
          sp ? { value: Math.round(sp.month.startedValue), format: 'fcfa' } : '—',
          sp
            ? `${sp.month.startedCount} abonnement${sp.month.startedCount > 1 ? 's' : ''} démarré${sp.month.startedCount > 1 ? 's' : ''}${monthAnnualSales > 0 ? ` · dont ${monthAnnualSales.toLocaleString('fr-FR')} FCFA annuel` : ''}`
            : '',
        ],
      },
      {
        kind: 'data',
        cells: [
          'Coûts fournisseurs du mois',
          sp && input.supplierCostSummary.costedAccountCount > 0
            ? { value: Math.round(sp.month.supplierCost), format: 'fcfa' }
            : 'Non saisi',
          input.pricingReady
            ? `${input.supplierCostSummary.costedAccountCount} source${input.supplierCostSummary.costedAccountCount > 1 ? 's' : ''} renseignée${input.supplierCostSummary.costedAccountCount > 1 ? 's' : ''}`
            : '',
        ],
      },
      {
        kind: 'data',
        cells: [
          'Bénéfice net du mois',
          monthMargin !== null
            ? { value: monthMargin, format: 'fcfa', tone: amountTone(monthMargin) }
            : '—',
          sp && sp.month.hasSupplierCost && sp.month.marginPercent !== null
            ? `${sp.month.marginPercent.toFixed(1).replace('.', ',')} % de marge`
            : '',
        ],
      },
      {
        kind: 'data',
        cells: [
          'Clients du mois',
          { value: input.analysis.month.customers, format: 'int' },
          `${input.analysis.month.new_customers} nouveaux · ${input.analysis.month.renewed} renouvellements`,
        ],
      },
      {
        kind: 'data',
        cells: [
          'Taux de renouvellement',
          input.analysis.renewalRate !== null
            ? { value: Number(input.analysis.renewalRate.toFixed(1)), format: 'percent' }
            : '—',
          '',
        ],
      }
    );

    if (input.excludedMailCount > 0) {
      summaryRows.push({
        kind: 'data',
        cells: [
          'Mails exclus des calculs',
          { value: input.excludedMailCount, format: 'int', tone: 'warn' },
          'Coûts fournisseurs et revenus associés non comptabilisés',
        ],
      });
    }
  }

  summaryRows.push(
    { kind: 'spacer', cells: [] },
    { kind: 'title', cells: [`Bilan annuel · ${input.year}`] },
    { kind: 'header', cells: ['Indicateur annuel', 'Valeur', 'Détail'] },
    {
      kind: 'data',
      cells: [
        `Ventes cumulées (${input.year})`,
        input.pricingReady
          ? { value: Math.round(input.annualPricing.totalStartedValue), format: 'fcfa' }
          : '—',
        annualTotalAnnualSales > 0
          ? `${scopeLabel} · dont ${annualTotalAnnualSales.toLocaleString('fr-FR')} FCFA d’offres annuelles`
          : scopeLabel,
      ],
    },
    ...(input.pricingReady && annualHasCosts
      ? [
          {
            kind: 'data' as const,
            cells: [
              `Coûts fournisseurs cumulés (${input.year})`,
              { value: annualTotalSupplierCost, format: 'fcfa' as const },
              'Somme des charges mensuelles et achats annuels',
            ],
          },
          {
            kind: 'data' as const,
            cells: [
              `Bénéfice net cumulé (${input.year})`,
              {
                value: annualTotalNetMargin,
                format: 'fcfa' as const,
                tone: amountTone(annualTotalNetMargin),
              },
              annualMarginPct !== null
                ? `Marge globale : ${annualMarginPct.toFixed(1).replace('.', ',')} %`
                : '',
            ],
          },
        ]
      : []),
    {
      kind: 'data',
      cells: [
        `Clients cumulés (${input.year})`,
        { value: input.annual.totalCustomerMonths, format: 'int' },
        `${input.annual.totalNewCustomers} nouveaux clients`,
      ],
    },
    {
      kind: 'data',
      cells: [
        'Taux de renouvellement moyen',
        input.annual.avgRenewalRate !== null
          ? { value: Number(input.annual.avgRenewalRate.toFixed(1)), format: 'percent' }
          : '—',
        '',
      ],
    },
    {
      kind: 'data',
      cells: [
        'Meilleur mois',
        input.annual.bestMonth ? formatMonthLabel(input.annual.bestMonth.month) : '—',
        input.annual.bestMonth ? `${input.annual.bestMonth.customers} clients` : '',
      ],
    }
  );

  if (input.yoy && input.yoy.ytdPreviousCustomers > 0 && input.yoy.ytdPercent !== null) {
    summaryRows.push({
      kind: 'data',
      cells: [
        `Évolution vs ${input.yoy.previousYear}`,
        {
          value: Number(input.yoy.ytdPercent.toFixed(1)),
          format: 'percent',
          tone: amountTone(input.yoy.ytdPercent),
        },
        '',
      ],
    });
  }

  // 2. Onglet Évolution mensuelle (avec Panier moyen, Marge nette % et formules SUM)
  const hasSupplierCosts =
    input.pricingReady &&
    input.months.some((m) => input.pricingByMonth.get(m.month)?.hasSupplierCost);

  const monthlyHeader: string[] = [
    'Mois',
    'Clients',
    'Nouveaux clients',
    'Renouvellements',
    'Taux renouv. (%)',
    'Abonnements couverts',
  ];
  if (input.pricingReady) {
    monthlyHeader.push(
      'Ventes démarrées (FCFA)',
      'Dont ventes annuelles (FCFA)',
      'Revenu mensuel récurrent (FCFA)',
      'Panier moyen (FCFA)'
    );
    if (hasSupplierCosts) {
      monthlyHeader.push('Coût fournisseurs (FCFA)', 'Bénéfice net (FCFA)', 'Marge nette (%)');
    }
  }

  const monthlyRows: ExcelRowSpec[] = [{ kind: 'header', cells: monthlyHeader }];
  let totalCustomers = 0;
  let totalNew = 0;
  let totalRenewed = 0;
  let totalCovered = 0;
  let totalStartedVal = 0;
  let totalStartedCount = 0;
  let totalAnnualSales = 0;
  let totalNormalizedRev = 0;
  let totalSupplierCost = 0;
  let totalNetMargin = 0;

  for (const m of input.months) {
    const rate = m.customers > 0 ? Number(((m.renewed / m.customers) * 100).toFixed(1)) : null;
    const p = input.pricingByMonth.get(m.month);

    totalCustomers += m.customers;
    totalNew += m.new_customers;
    totalRenewed += m.renewed;
    totalCovered += m.covered;

    const rowCells: ExcelCellInput[] = [
      formatMonthLabel(m.month),
      { value: m.customers, format: 'int' },
      { value: m.new_customers, format: 'int' },
      { value: m.renewed, format: 'int' },
      rate !== null ? { value: rate, format: 'percent' } : '—',
      { value: m.covered, format: 'int' },
    ];

    if (input.pricingReady) {
      const startedVal = Math.round(p?.startedValue ?? 0);
      const startedCnt = p?.startedCount ?? 0;
      const normRev = Math.round(p?.normalizedCoveredValue ?? 0);
      const annualSales = Math.round(p?.annualSales ?? 0);
      const avgTicket =
        p?.avgTicket !== null && p?.avgTicket !== undefined
          ? Math.round(p.avgTicket)
          : startedCnt > 0
            ? Math.round(startedVal / startedCnt)
            : null;
      totalStartedVal += startedVal;
      totalStartedCount += startedCnt;
      totalAnnualSales += annualSales;
      totalNormalizedRev += normRev;
      rowCells.push(
        { value: startedVal, format: 'fcfa' },
        { value: annualSales, format: 'fcfa' },
        { value: normRev, format: 'fcfa' },
        avgTicket !== null ? { value: avgTicket, format: 'fcfa' } : '—'
      );
      if (hasSupplierCosts) {
        const supCost = p?.hasSupplierCost ? Math.round(p.supplierCost) : null;
        const margin = p?.hasSupplierCost && p.netMargin !== null ? Math.round(p.netMargin) : null;
        const marginPct =
          p?.hasSupplierCost && p.marginPercent !== null && p.marginPercent !== undefined
            ? Number(p.marginPercent.toFixed(1))
            : null;
        if (supCost !== null) totalSupplierCost += supCost;
        if (margin !== null) totalNetMargin += margin;
        rowCells.push(
          supCost !== null ? { value: supCost, format: 'fcfa' } : '—',
          margin !== null ? { value: margin, format: 'fcfa', tone: amountTone(margin) } : '—',
          marginPct !== null
            ? { value: marginPct, format: 'percent', tone: amountTone(marginPct) }
            : '—'
        );
      }
    }

    monthlyRows.push({ kind: 'data', cells: rowCells });
  }

  const mStart = 2;
  const mEnd = 1 + input.months.length;
  const totalRate =
    totalCustomers > 0 ? Number(((totalRenewed / totalCustomers) * 100).toFixed(1)) : null;
  const totalAvgTicket =
    totalStartedCount > 0 ? Math.round(totalStartedVal / totalStartedCount) : null;
  const monthlyTotalCells: ExcelCellInput[] = [
    `Total ${input.year}`,
    { value: totalCustomers, format: 'int', formula: sumRangeFormula(1, mStart, mEnd) },
    { value: totalNew, format: 'int', formula: sumRangeFormula(2, mStart, mEnd) },
    { value: totalRenewed, format: 'int', formula: sumRangeFormula(3, mStart, mEnd) },
    totalRate !== null
      ? {
          value: totalRate,
          format: 'percent',
          formula: mEnd >= mStart ? `IF(B${mEnd + 1}>0,ROUND(D${mEnd + 1}/B${mEnd + 1}*100,1),0)` : undefined,
        }
      : '—',
    { value: totalCovered, format: 'int', formula: sumRangeFormula(5, mStart, mEnd) },
  ];
  if (input.pricingReady) {
    monthlyTotalCells.push(
      { value: totalStartedVal, format: 'fcfa', formula: sumRangeFormula(6, mStart, mEnd) },
      { value: totalAnnualSales, format: 'fcfa', formula: sumRangeFormula(7, mStart, mEnd) },
      { value: totalNormalizedRev, format: 'fcfa', formula: sumRangeFormula(8, mStart, mEnd) },
      totalAvgTicket !== null ? { value: totalAvgTicket, format: 'fcfa' } : '—'
    );
    if (hasSupplierCosts) {
      monthlyTotalCells.push(
        { value: totalSupplierCost, format: 'fcfa', formula: sumRangeFormula(10, mStart, mEnd) },
        {
          value: totalNetMargin,
          format: 'fcfa',
          tone: amountTone(totalNetMargin),
          formula: sumRangeFormula(11, mStart, mEnd),
        },
        annualMarginPct !== null
          ? { value: annualMarginPct, format: 'percent', tone: amountTone(annualMarginPct) }
          : '—'
      );
    }
  }
  monthlyRows.push({ kind: 'total', cells: monthlyTotalCells });

  const sheets: ExcelSheetSpec[] = [
    { name: 'Synthèse', rows: summaryRows, titleSpanCols: 3 },
    {
      name: 'Évolution mensuelle',
      rows: monthlyRows,
      freezeRow: 1,
      autoFilter: true,
    },
  ];

  // 3. Onglet Performance services (enrichi : mensuels vs annuels, remplissage %, mode coût, coût unitaire, formules SUM)
  if (input.serviceTable.rows.length > 0) {
    const sStart = 2;
    const sEnd = 1 + input.serviceTable.rows.length;
    const totalAnnualActive = input.serviceTable.rows.reduce(
      (sum, r) => sum + (r.annualActiveCount ?? 0),
      0
    );
    const totalMonthlyActive = Math.max(0, input.serviceTable.totals.activeCount - totalAnnualActive);
    const totalFillPct =
      input.serviceTable.totals.totalCapacity > 0
        ? Number(
            (
              ((input.serviceTable.totals.totalCapacity - input.serviceTable.totalFreeSeats) /
                input.serviceTable.totals.totalCapacity) *
              100
            ).toFixed(1)
          )
        : null;

    const svcRows: ExcelRowSpec[] = [
      {
        kind: 'header',
        cells: [
          'Service',
          'Actifs total',
          'Dont mensuels',
          'Dont annuels',
          'Capacité',
          'Places libres',
          'Remplissage (%)',
          `Ventes ${input.year} (FCFA)`,
          'Revenu / mois (FCFA)',
          'Mode de coût',
          'Coût unitaire (FCFA)',
          'Coût / mois (FCFA)',
          'Bénéfice / mois (FCFA)',
          'Marge (%)',
          'État',
        ],
      },
      ...input.serviceTable.rows.map((r): ExcelRowSpec => {
        const annualCnt = r.annualActiveCount ?? 0;
        const monthlyCnt = Math.max(0, r.activeCount - annualCnt);
        const fillPct =
          r.totalCapacity > 0
            ? Number((((r.totalCapacity - r.freeSeats) / r.totalCapacity) * 100).toFixed(1))
            : null;
        return {
          kind: 'data',
          cells: [
            r.service,
            { value: r.activeCount, format: 'int' },
            { value: monthlyCnt, format: 'int' },
            { value: annualCnt, format: 'int' },
            r.totalCapacity > 0 ? { value: r.totalCapacity, format: 'int' } : '—',
            r.totalCapacity > 0 ? { value: r.freeSeats, format: 'int' } : '—',
            fillPct !== null ? { value: fillPct, format: 'percent' } : '—',
            { value: Math.round(r.yearSalesXof), format: 'fcfa' },
            { value: Math.round(r.monthlyRevenueXof), format: 'fcfa' },
            costModeLabel(r),
            r.unitSupplierCostXof !== null && r.unitSupplierCostXof !== undefined
              ? { value: Math.round(r.unitSupplierCostXof), format: 'fcfa' }
              : '—',
            r.costedAccounts > 0 ? { value: Math.round(r.monthlyCostXof), format: 'fcfa' } : '—',
            r.monthlyProfitXof !== null
              ? {
                  value: Math.round(r.monthlyProfitXof),
                  format: 'fcfa',
                  tone: amountTone(r.monthlyProfitXof),
                }
              : '—',
            r.marginPercent !== null
              ? {
                  value: Number(r.marginPercent.toFixed(1)),
                  format: 'percent',
                  tone: amountTone(r.marginPercent),
                }
              : '—',
            { value: r.alertLabel, format: 'text', tone: serviceAlertTone(r.alertKind) },
          ],
        };
      }),
      {
        kind: 'total',
        cells: [
          'Total',
          {
            value: input.serviceTable.totals.activeCount,
            format: 'int',
            formula: sumRangeFormula(1, sStart, sEnd),
          },
          {
            value: totalMonthlyActive,
            format: 'int',
            formula: sumRangeFormula(2, sStart, sEnd),
          },
          {
            value: totalAnnualActive,
            format: 'int',
            formula: sumRangeFormula(3, sStart, sEnd),
          },
          input.serviceTable.totals.totalCapacity > 0
            ? {
                value: input.serviceTable.totals.totalCapacity,
                format: 'int',
                formula: sumRangeFormula(4, sStart, sEnd),
              }
            : '—',
          input.serviceTable.totals.totalCapacity > 0
            ? {
                value: input.serviceTable.totalFreeSeats,
                format: 'int',
                formula: sumRangeFormula(5, sStart, sEnd),
              }
            : '—',
          totalFillPct !== null ? { value: totalFillPct, format: 'percent' } : '—',
          {
            value: Math.round(input.serviceTable.totals.yearSalesXof),
            format: 'fcfa',
            formula: sumRangeFormula(7, sStart, sEnd),
          },
          {
            value: Math.round(input.serviceTable.totals.monthlyRevenueXof),
            format: 'fcfa',
            formula: sumRangeFormula(8, sStart, sEnd),
          },
          '',
          '',
          input.serviceTable.totals.costedAccounts > 0
            ? {
                value: Math.round(input.serviceTable.totals.monthlyCostXof),
                format: 'fcfa',
                formula: sumRangeFormula(11, sStart, sEnd),
              }
            : '—',
          input.serviceTable.totals.monthlyProfitXof !== null
            ? {
                value: Math.round(input.serviceTable.totals.monthlyProfitXof),
                format: 'fcfa',
                tone: amountTone(input.serviceTable.totals.monthlyProfitXof),
                formula: sumRangeFormula(12, sStart, sEnd),
              }
            : '—',
          input.serviceTable.totals.marginPercent !== null
            ? {
                value: Number(input.serviceTable.totals.marginPercent.toFixed(1)),
                format: 'percent',
                tone: amountTone(input.serviceTable.totals.marginPercent),
              }
            : '—',
          '',
        ],
      },
    ];

    sheets.push({
      name: 'Performance services',
      rows: svcRows,
      freezeRow: 1,
      autoFilter: true,
    });
  }

  // 4. Nouvel onglet Coûts fournisseurs (récapitulatif complet des coûts configurés / manquants)
  const resolvedCostRows: SupplierCostExcelRow[] =
    input.supplierCostRows && input.supplierCostRows.length > 0
      ? [...input.supplierCostRows]
      : input.serviceTable.rows.map((r) => ({
          service: r.service,
          billingMode:
            r.billingMode ??
            (r.costSource === 'per_subscriber' ? 'per_subscriber' : 'per_account'),
          unitCostXof: r.unitSupplierCostXof ?? null,
          liveAccountCount: r.totalAccounts ?? 0,
          excludedAccountCount: 0,
          activeSubscribers: r.activeCount,
          monthlyAppliedCostXof: r.costedAccounts > 0 ? Math.round(r.monthlyCostXof) : null,
          configured: r.costSource !== 'none',
        }));

  if (resolvedCostRows.length > 0) {
    const cStart = 2;
    const cEnd = 1 + resolvedCostRows.length;
    const totalLiveAcc = resolvedCostRows.reduce((s, r) => s + r.liveAccountCount, 0);
    const totalExclAcc = resolvedCostRows.reduce((s, r) => s + r.excludedAccountCount, 0);
    const totalActSubs = resolvedCostRows.reduce((s, r) => s + r.activeSubscribers, 0);
    const totalMonthlyApplied = resolvedCostRows.reduce(
      (s, r) => s + (r.monthlyAppliedCostXof ?? 0),
      0
    );
    const configuredCount = resolvedCostRows.filter((r) => r.configured).length;

    const costSheetRows: ExcelRowSpec[] = [
      {
        kind: 'header',
        cells: [
          'Offre / Service',
          'Mode de facturation',
          'Coût unitaire (FCFA)',
          'Comptes mail actifs',
          'Comptes exclus',
          'Abonnés actifs',
          'Coût mensuel appliqué (FCFA)',
          'Statut coût',
        ],
      },
      ...resolvedCostRows.map((r): ExcelRowSpec => ({
        kind: 'data',
        cells: [
          r.service,
          BILLING_MODE_LABELS[r.billingMode] ?? r.billingMode,
          r.unitCostXof !== null ? { value: Math.round(r.unitCostXof), format: 'fcfa' } : '—',
          { value: r.liveAccountCount, format: 'int' },
          {
            value: r.excludedAccountCount,
            format: 'int',
            tone: r.excludedAccountCount > 0 ? 'warn' : undefined,
          },
          { value: r.activeSubscribers, format: 'int' },
          r.monthlyAppliedCostXof !== null
            ? { value: Math.round(r.monthlyAppliedCostXof), format: 'fcfa' }
            : '—',
          {
            value: r.configured ? 'Configuré' : 'À renseigner',
            format: 'text',
            tone: r.configured ? 'ok' : 'warn',
          },
        ],
      })),
      {
        kind: 'total',
        cells: [
          `Total (${configuredCount}/${resolvedCostRows.length} configurés)`,
          '',
          '',
          { value: totalLiveAcc, format: 'int', formula: sumRangeFormula(3, cStart, cEnd) },
          { value: totalExclAcc, format: 'int', formula: sumRangeFormula(4, cStart, cEnd) },
          { value: totalActSubs, format: 'int', formula: sumRangeFormula(5, cStart, cEnd) },
          {
            value: totalMonthlyApplied,
            format: 'fcfa',
            formula: sumRangeFormula(6, cStart, cEnd),
          },
          '',
        ],
      },
    ];

    sheets.push({
      name: 'Coûts fournisseurs',
      rows: costSheetRows,
      freezeRow: 1,
      autoFilter: true,
    });
  }

  // 5. Onglet Meilleurs clients (avec ligne Total SUM)
  if (input.topCustomers.length > 0) {
    const tStart = 2;
    const tEnd = 1 + input.topCustomers.length;
    const sumActive = input.topCustomers.reduce((s, c) => s + c.activeCount, 0);
    const sumTotal = input.topCustomers.reduce((s, c) => s + c.totalCount, 0);
    const sumValue = input.topCustomers.reduce((s, c) => s + Math.round(c.totalValueXof), 0);

    const topRows: ExcelRowSpec[] = [
      {
        kind: 'header',
        cells: [
          'Client',
          'Téléphone',
          'Services',
          'Abonnements actifs',
          'Total abonnements',
          'Valeur cumulée (FCFA)',
        ],
      },
      ...input.topCustomers.map((c): ExcelRowSpec => ({
        kind: 'data',
        cells: [
          c.name,
          { value: c.phone || '', format: 'text' },
          c.services.join(', '),
          { value: c.activeCount, format: 'int' },
          { value: c.totalCount, format: 'int' },
          { value: Math.round(c.totalValueXof), format: 'fcfa' },
        ],
      })),
      {
        kind: 'total',
        cells: [
          `Total (${input.topCustomers.length} clients)`,
          '',
          '',
          { value: sumActive, format: 'int', formula: sumRangeFormula(3, tStart, tEnd) },
          { value: sumTotal, format: 'int', formula: sumRangeFormula(4, tStart, tEnd) },
          { value: sumValue, format: 'fcfa', formula: sumRangeFormula(5, tStart, tEnd) },
        ],
      },
    ];

    sheets.push({
      name: 'Meilleurs clients',
      rows: topRows,
      freezeRow: 1,
      autoFilter: true,
    });
  }

  return sheets;
}

export function buildPeriodClientsExcelSheets(
  rows: readonly PeriodClientRow[],
  periodLabel: string
): ExcelSheetSpec[] {
  const totalSales = rows.reduce((sum, r) => sum + (r.saleXof ?? 0), 0);
  const uniqueClients = new Set(rows.map((r) => r.customerKey)).size;

  const sheetRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Période',
        'Client',
        'Téléphone',
        'Service',
        'Formule',
        'Statut',
        'Début',
        'Fin',
        'Prix catalogue indicatif (FCFA)',
        'Vente sur la période (FCFA)',
      ],
    },
    ...rows.map((r): ExcelRowSpec => ({
      kind: 'data',
      cells: [
        periodLabel,
        r.name,
        { value: r.phone || '', format: 'text' },
        r.service,
        r.formula,
        {
          value: STATUS_LABELS[r.status] ?? r.status,
          format: 'text',
          tone: statusTone(r.status),
        },
        r.startsOn ? { value: r.startsOn, format: 'date' } : '',
        r.endsOn ? { value: r.endsOn, format: 'date' } : '',
        r.amountXof !== null ? { value: Math.round(r.amountXof), format: 'fcfa' } : '',
        r.saleXof != null ? { value: Math.round(r.saleXof), format: 'fcfa' } : '',
      ],
    })),
    {
      kind: 'total',
      cells: [
        'Total',
        `${uniqueClients} client${uniqueClients > 1 ? 's' : ''}`,
        '',
        `${rows.length} abonnement${rows.length > 1 ? 's' : ''}`,
        '',
        '',
        '',
        '',
        '',
        { value: Math.round(totalSales), format: 'fcfa' },
      ],
    },
  ];

  // Récapitulatif par service sur la période en 2e onglet
  const byService = new Map<string, { count: number; clients: Set<string>; sales: number }>();
  for (const r of rows) {
    const key = r.service || 'Autre';
    const entry = byService.get(key) ?? { count: 0, clients: new Set<string>(), sales: 0 };
    entry.count += 1;
    entry.clients.add(r.customerKey);
    entry.sales += Math.round(r.saleXof ?? 0);
    byService.set(key, entry);
  }
  const serviceSummaryList = Array.from(byService.entries()).sort((a, b) => b[1].sales - a[1].sales || b[1].count - a[1].count);
  const sumStart = 2;
  const sumEnd = 1 + serviceSummaryList.length;

  const summarySheet: ExcelSheetSpec = {
    name: 'Synthèse période',
    freezeRow: 1,
    autoFilter: true,
    rows: [
      {
        kind: 'header',
        cells: ['Service', 'Abonnements', 'Clients uniques', 'Ventes sur la période (FCFA)'],
      },
      ...serviceSummaryList.map(([service, stats]): ExcelRowSpec => ({
        kind: 'data',
        cells: [
          service,
          { value: stats.count, format: 'int' },
          { value: stats.clients.size, format: 'int' },
          { value: stats.sales, format: 'fcfa' },
        ],
      })),
      {
        kind: 'total',
        cells: [
          `Total (${periodLabel})`,
          { value: rows.length, format: 'int', formula: sumRangeFormula(1, sumStart, sumEnd) },
          { value: uniqueClients, format: 'int' },
          {
            value: Math.round(totalSales),
            format: 'fcfa',
            formula: sumRangeFormula(3, sumStart, sumEnd),
          },
        ],
      },
    ],
  };

  return [
    {
      name: 'Clients période',
      rows: sheetRows,
      freezeRow: 1,
      autoFilter: true,
    },
    ...(serviceSummaryList.length > 0 ? [summarySheet] : []),
  ];
}
