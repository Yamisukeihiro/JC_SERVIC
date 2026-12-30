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
  ServicePerformanceSummary,
  SupplierCostSummary,
  TopCustomerRow,
} from './statisticsPricing.ts';
import type {
  ExcelCellInput,
  ExcelRowSpec,
  ExcelSheetSpec,
} from './excelWorkbook.ts';

const STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  due_soon: 'Sous 7 j',
  expired: 'Expiré',
  pending_activation: 'À activer',
  planned: 'Planifié',
  suspended: 'Suspendu',
  archived: 'Archivé',
};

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
}

export function buildStatisticsExcelSheets(
  input: StatisticsExcelExportInput
): ExcelSheetSpec[] {
  const scopeLabel = input.serviceFilter ? input.serviceFilter : 'Tous les services';
  const capitalizedMonth =
    input.selectedMonthLabel.charAt(0).toUpperCase() + input.selectedMonthLabel.slice(1);

  // 1. Onglet Synthèse (2 tableaux distincts : Mois sélectionné + Bilan annuel)
  const summaryRows: ExcelRowSpec[] = [
    {
      kind: 'title',
      cells: [`Indicateurs clés · ${capitalizedMonth} ${input.year} (${scopeLabel})`],
    },
    { kind: 'header', cells: ['Indicateur', 'Valeur', 'Détail'] },
  ];

  if (input.analysis) {
    const sp = input.pricingReady ? input.selectedPricing : null;
    summaryRows.push(
      {
        kind: 'data',
        cells: [
          'Ventes du mois',
          sp ? { value: Math.round(sp.month.startedValue), format: 'fcfa' } : '—',
          sp
            ? `${sp.month.startedCount} abonnement${sp.month.startedCount > 1 ? 's' : ''} démarré${sp.month.startedCount > 1 ? 's' : ''}`
            : '',
        ],
      },
      {
        kind: 'data',
        cells: [
          'Coût fournisseurs / mois',
          input.pricingReady && input.supplierCostSummary.costedAccountCount > 0
            ? { value: Math.round(input.supplierCostSummary.totalMonthlyCostXof), format: 'fcfa' }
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
          sp && sp.month.hasSupplierCost && sp.month.netMargin !== null
            ? { value: Math.round(sp.month.netMargin), format: 'fcfa' }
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
          { value: input.excludedMailCount, format: 'int' },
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
        scopeLabel,
      ],
    },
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
        { value: Number(input.yoy.ytdPercent.toFixed(1)), format: 'percent' },
        '',
      ],
    });
  }

  // 2. Onglet Évolution mensuelle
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
    monthlyHeader.push('Ventes démarrées (FCFA)', 'Dont ventes annuelles (FCFA)', 'Revenu mensuel récurrent (FCFA)');
    if (hasSupplierCosts) {
      monthlyHeader.push('Coût fournisseurs (FCFA)', 'Bénéfice net (FCFA)');
    }
  }

  const monthlyRows: ExcelRowSpec[] = [{ kind: 'header', cells: monthlyHeader }];
  let totalCustomers = 0;
  let totalNew = 0;
  let totalRenewed = 0;
  let totalCovered = 0;
  let totalStartedVal = 0;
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
      const normRev = Math.round(p?.normalizedCoveredValue ?? 0);
      const annualSales = Math.round(p?.annualSales ?? 0);
      totalStartedVal += startedVal;
      totalAnnualSales += annualSales;
      totalNormalizedRev += normRev;
      rowCells.push(
        { value: startedVal, format: 'fcfa' },
        { value: annualSales, format: 'fcfa' },
        { value: normRev, format: 'fcfa' }
      );
      if (hasSupplierCosts) {
        const supCost = p?.hasSupplierCost ? Math.round(p.supplierCost) : null;
        const margin = p?.hasSupplierCost && p.netMargin !== null ? Math.round(p.netMargin) : null;
        if (supCost !== null) totalSupplierCost += supCost;
        if (margin !== null) totalNetMargin += margin;
        rowCells.push(
          supCost !== null ? { value: supCost, format: 'fcfa' } : '—',
          margin !== null ? { value: margin, format: 'fcfa' } : '—'
        );
      }
    }

    monthlyRows.push({ kind: 'data', cells: rowCells });
  }

  const totalRate =
    totalCustomers > 0 ? Number(((totalRenewed / totalCustomers) * 100).toFixed(1)) : null;
  const monthlyTotalCells: ExcelCellInput[] = [
    `Total ${input.year}`,
    { value: totalCustomers, format: 'int' },
    { value: totalNew, format: 'int' },
    { value: totalRenewed, format: 'int' },
    totalRate !== null ? { value: totalRate, format: 'percent' } : '—',
    { value: totalCovered, format: 'int' },
  ];
  if (input.pricingReady) {
    monthlyTotalCells.push(
      { value: totalStartedVal, format: 'fcfa' },
      { value: totalAnnualSales, format: 'fcfa' },
      { value: totalNormalizedRev, format: 'fcfa' }
    );
    if (hasSupplierCosts) {
      monthlyTotalCells.push(
        { value: totalSupplierCost, format: 'fcfa' },
        { value: totalNetMargin, format: 'fcfa' }
      );
    }
  }
  monthlyRows.push({ kind: 'total', cells: monthlyTotalCells });

  const sheets: ExcelSheetSpec[] = [
    { name: 'Synthèse', rows: summaryRows },
    {
      name: 'Évolution mensuelle',
      rows: monthlyRows,
      freezeRow: 1,
      autoFilter: true,
    },
  ];

  // 3. Onglet Performance services
  if (input.serviceTable.rows.length > 0) {
    const svcRows: ExcelRowSpec[] = [
      {
        kind: 'header',
        cells: [
          'Service',
          'Actifs',
          'Capacité',
          'Places libres',
          `Ventes ${input.year} (FCFA)`,
          'Revenu / mois (FCFA)',
          'Coût / mois (FCFA)',
          'Bénéfice / mois (FCFA)',
          'Marge (%)',
          'État',
        ],
      },
      ...input.serviceTable.rows.map((r): ExcelRowSpec => ({
        kind: 'data',
        cells: [
          r.service,
          { value: r.activeCount, format: 'int' },
          r.totalCapacity > 0 ? { value: r.totalCapacity, format: 'int' } : '—',
          r.totalCapacity > 0 ? { value: r.freeSeats, format: 'int' } : '—',
          { value: Math.round(r.yearSalesXof), format: 'fcfa' },
          { value: Math.round(r.monthlyRevenueXof), format: 'fcfa' },
          r.costedAccounts > 0 ? { value: Math.round(r.monthlyCostXof), format: 'fcfa' } : '—',
          r.monthlyProfitXof !== null
            ? { value: Math.round(r.monthlyProfitXof), format: 'fcfa' }
            : '—',
          r.marginPercent !== null
            ? { value: Number(r.marginPercent.toFixed(1)), format: 'percent' }
            : '—',
          r.alertLabel,
        ],
      })),
      {
        kind: 'total',
        cells: [
          'Total',
          { value: input.serviceTable.totals.activeCount, format: 'int' },
          input.serviceTable.totals.totalCapacity > 0
            ? { value: input.serviceTable.totals.totalCapacity, format: 'int' }
            : '—',
          input.serviceTable.totals.totalCapacity > 0
            ? { value: input.serviceTable.totalFreeSeats, format: 'int' }
            : '—',
          { value: Math.round(input.serviceTable.totals.yearSalesXof), format: 'fcfa' },
          { value: Math.round(input.serviceTable.totals.monthlyRevenueXof), format: 'fcfa' },
          input.serviceTable.totals.costedAccounts > 0
            ? { value: Math.round(input.serviceTable.totals.monthlyCostXof), format: 'fcfa' }
            : '—',
          input.serviceTable.totals.monthlyProfitXof !== null
            ? { value: Math.round(input.serviceTable.totals.monthlyProfitXof), format: 'fcfa' }
            : '—',
          input.serviceTable.totals.marginPercent !== null
            ? { value: Number(input.serviceTable.totals.marginPercent.toFixed(1)), format: 'percent' }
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

  // 4. Onglet Meilleurs clients
  if (input.topCustomers.length > 0) {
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
  const totalAmount = rows.reduce((sum, r) => sum + (r.amountXof ?? 0), 0);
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
        'Prix catalogue (FCFA)',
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
        STATUS_LABELS[r.status] ?? r.status,
        r.startsOn ?? '',
        r.endsOn ?? '',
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
        { value: Math.round(totalAmount), format: 'fcfa' },
        { value: Math.round(totalSales), format: 'fcfa' },
      ],
    },
  ];

  return [
    {
      name: 'Clients période',
      rows: sheetRows,
      freezeRow: 1,
      autoFilter: true,
    },
  ];
}
